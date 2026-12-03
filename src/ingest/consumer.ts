/**
 * Queue consumer: raw OTLP payload in R2 -> observations -> archive + project store + search vectors.
 *
 * Order matters for exactly-once rollups:
 *  1. archive (Iceberg via Pipelines) first: duplicates there are removed at read time;
 *  2. project store: dedupes by span id + content hash and owns the rollups;
 *  3. embeddings last, only for spans the store reports as new or changed.
 */
import type { Env } from "../env";
import { decodeOtlpBody } from "../otlp/decode";
import type { IngestMessage, Observation } from "../types";
import { loadCustomModels } from "../pricing/custom";
import { convertLangfuseBatch } from "./langfuse-batch";
import { mapResourceSpans } from "./map";
import { toArchiveRecord } from "./archive";
import { embedAndIndex } from "../search/vectors";
import type { EmbedCandidate } from "../store/project";

/** Keep Durable Object RPC payloads well below the serialization limit. */
const MAX_RPC_CHARS = 8_000_000;
/** Pipelines accepts up to 5 MB per send. */
const MAX_ARCHIVE_CHARS = 4_000_000;

function chunkBySize<T>(items: T[], size: (t: T) => number, max: number): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let currentSize = 0;
  for (const item of items) {
    const s = size(item);
    if (current.length > 0 && currentSize + s > max) {
      chunks.push(current);
      current = [];
      currentSize = 0;
    }
    current.push(item);
    currentSize += s;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

const obsSize = (o: Observation) => (o.input?.length ?? 0) + (o.output?.length ?? 0) + 4_000;

async function embedCandidates(env: Env, projectId: string, toEmbed: EmbedCandidate[]): Promise<number> {
  if (toEmbed.length === 0 || !env.AI || !env.VECTORS) return 0;
  try {
    const done = await embedAndIndex(env, projectId, toEmbed);
    if (done.length > 0) await env.PROJECT.get(env.PROJECT.idFromName(projectId)).markEmbedded(done);
    return done.length;
  } catch (err) {
    // Search is best effort; never fail ingestion because of it.
    console.error("embedding failed", err);
    return 0;
  }
}

async function processLangfuseBatch(env: Env, msg: IngestMessage, text: string): Promise<{ spans: number; embedded: number }> {
  const converted = convertLangfuseBatch(JSON.parse(text));
  if (converted.observations.length === 0 && converted.traces.length === 0) return { spans: 0, embedded: 0 };
  const store = env.PROJECT.get(env.PROJECT.idFromName(msg.projectId));
  const custom = await loadCustomModels(env, msg.projectId);
  const result = await store.applyLangfuseBatch(msg.projectId, converted.observations, converted.traces, custom);
  return { spans: converted.observations.length, embedded: await embedCandidates(env, msg.projectId, result.embed) };
}

export async function processIngestMessage(env: Env, msg: IngestMessage): Promise<{ spans: number; embedded: number }> {
  const object = await env.RAW.get(msg.key);
  if (!object) {
    console.warn(`raw object missing: ${msg.key}`);
    return { spans: 0, embedded: 0 };
  }
  if (msg.kind === "langfuse-batch") return processLangfuseBatch(env, msg, await object.text());
  const body = new Uint8Array(await object.arrayBuffer());
  const resourceSpans = await decodeOtlpBody(body, msg.contentType, msg.contentEncoding);
  const observations = mapResourceSpans(resourceSpans, {
    customModels: await loadCustomModels(env, msg.projectId),
    projectId: msg.projectId,
    rawKey: msg.key,
    ingestedAt: msg.receivedAt,
  });
  if (observations.length === 0) return { spans: 0, embedded: 0 };

  if (env.ARCHIVE) {
    const records = observations.map(toArchiveRecord);
    for (const chunk of chunkBySize(records, (r) => JSON.stringify(r).length, MAX_ARCHIVE_CHARS)) {
      await env.ARCHIVE.send(chunk);
    }
  }

  const store = env.PROJECT.get(env.PROJECT.idFromName(msg.projectId));
  const toEmbed: EmbedCandidate[] = [];
  for (const chunk of chunkBySize(observations, obsSize, MAX_RPC_CHARS)) {
    const result = await store.ingest(msg.projectId, chunk);
    toEmbed.push(...result.embed);
  }

  return { spans: observations.length, embedded: await embedCandidates(env, msg.projectId, toEmbed) };
}

export async function handleQueue(batch: MessageBatch<IngestMessage>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      const r = await processIngestMessage(env, message.body);
      console.log(JSON.stringify({ event: "ingested", project: message.body.projectId, ...r }));
      message.ack();
    } catch (err) {
      console.error(`ingest failed for ${message.body.key} (attempt ${message.attempts})`, err);
      message.retry({ delaySeconds: Math.min(300, 10 * message.attempts) });
    }
  }
}
