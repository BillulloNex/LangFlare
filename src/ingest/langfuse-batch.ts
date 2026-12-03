/**
 * Langfuse batch ingestion API (POST /api/public/ingestion), used by older SDKs and
 * hand-written integrations. Events are converted to partial observation / trace patches;
 * the project store merges them with what it already has (create + later update events).
 */
import { MAX_IO_CHARS } from "./map";
import { OBSERVATION_TYPES, type Level, type ObservationType } from "../types";

export interface ObservationPatch {
  spanId: string;
  traceId: string;
  /** Only fields present in the event are set. */
  fields: {
    parentSpanId?: string | null;
    name?: string;
    type?: ObservationType;
    startTime?: number;
    endTime?: number | null;
    completionStartTime?: number | null;
    environment?: string;
    version?: string | null;
    level?: Level;
    statusMessage?: string | null;
    model?: string | null;
    modelParameters?: Record<string, unknown> | null;
    usage?: Record<string, number>;
    providedCost?: Record<string, number> | null;
    input?: string | null;
    output?: string | null;
    metadata?: Record<string, unknown>;
    userId?: string | null;
    sessionId?: string | null;
  };
}

export interface TracePatch {
  traceId: string;
  timestamp?: number;
  name?: string | null;
  userId?: string | null;
  sessionId?: string | null;
  tags?: string[];
  input?: string | null;
  output?: string | null;
  environment?: string;
  release?: string | null;
}

export interface ConvertedBatch {
  observations: ObservationPatch[];
  traces: TracePatch[];
  /** Event ids accepted (including ignored event kinds such as scores). */
  accepted: string[];
  errors: { id: string; status: number; message: string }[];
}

type Json = Record<string, unknown>;

const LEVELS = new Set(["DEBUG", "DEFAULT", "WARNING", "ERROR"]);

function time(v: unknown): number | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const t = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(t) ? t : undefined;
}

function str(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return typeof v === "string" ? v : String(v);
}

function serialize(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > MAX_IO_CHARS ? s.slice(0, MAX_IO_CHARS) : s;
}

function numbers(v: unknown): Record<string, number> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v as Json)) {
    const n = typeof x === "number" ? x : typeof x === "string" ? Number(x) : NaN;
    if (Number.isFinite(n)) out[k] = n;
  }
  return out;
}

/** Legacy `usage` objects: {input, output, total, unit, inputCost, ...} or OpenAI-style token names. */
function legacyUsage(v: unknown): { usage?: Record<string, number>; cost?: Record<string, number> } {
  const u = numbers(v);
  if (!u) return {};
  const usage: Record<string, number> = {};
  const cost: Record<string, number> = {};
  if (u.input !== undefined || u.promptTokens !== undefined) usage.input = u.input ?? u.promptTokens!;
  if (u.output !== undefined || u.completionTokens !== undefined) usage.output = u.output ?? u.completionTokens!;
  if (u.total !== undefined || u.totalTokens !== undefined) usage.total = u.total ?? u.totalTokens!;
  if (u.inputCost !== undefined) cost.input = u.inputCost;
  if (u.outputCost !== undefined) cost.output = u.outputCost;
  if (u.totalCost !== undefined) cost.total = u.totalCost;
  return { usage: Object.keys(usage).length ? usage : undefined, cost: Object.keys(cost).length ? cost : undefined };
}

function metadataOf(v: unknown): Record<string, unknown> | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "object" || Array.isArray(v)) return { metadata: v };
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Json)) {
    const s = typeof x === "string" ? x : JSON.stringify(x);
    out[k] = s && s.length > 4000 ? `${s.slice(0, 4000)}…` : x;
  }
  return out;
}

function observationType(eventType: string, body: Json): ObservationType | undefined {
  if (eventType.startsWith("generation-")) return "GENERATION";
  if (eventType.startsWith("span-")) return "SPAN";
  if (eventType === "event-create") return "EVENT";
  const t = typeof body.type === "string" ? body.type.toUpperCase() : undefined;
  return t && OBSERVATION_TYPES.has(t) ? (t as ObservationType) : undefined;
}

export function convertLangfuseBatch(payload: unknown): ConvertedBatch {
  const out: ConvertedBatch = { observations: [], traces: [], accepted: [], errors: [] };
  const batch = (payload as { batch?: unknown })?.batch;
  if (!Array.isArray(batch)) return out;

  for (const raw of batch as Json[]) {
    const eventId = typeof raw?.id === "string" ? raw.id : crypto.randomUUID();
    const type = typeof raw?.type === "string" ? raw.type : "";
    const body = (raw?.body ?? {}) as Json;
    const eventTime = time(raw?.timestamp);

    if (type === "trace-create") {
      const id = str(body.id);
      if (!id) {
        out.errors.push({ id: eventId, status: 400, message: "trace-create requires body.id" });
        continue;
      }
      out.traces.push({
        traceId: id,
        timestamp: time(body.timestamp) ?? eventTime,
        name: str(body.name),
        userId: str(body.userId),
        sessionId: str(body.sessionId),
        tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
        input: serialize(body.input),
        output: serialize(body.output),
        environment: typeof body.environment === "string" ? body.environment : undefined,
        release: str(body.release),
      });
      out.accepted.push(eventId);
      continue;
    }

    const isObservation =
      type.startsWith("span-") ||
      type.startsWith("generation-") ||
      type === "event-create" ||
      type === "observation-create" ||
      type === "observation-update";
    if (!isObservation) {
      // score-create, sdk-log, ... are accepted but not stored.
      out.accepted.push(eventId);
      continue;
    }

    const id = str(body.id);
    if (!id) {
      out.errors.push({ id: eventId, status: 400, message: `${type} requires body.id` });
      continue;
    }
    const creating = type.endsWith("-create");
    const fields: ObservationPatch["fields"] = {};
    const obsType = observationType(type, body);
    if (obsType) fields.type = obsType;
    if (body.name !== undefined) fields.name = String(body.name);
    const start = time(body.startTime) ?? (creating ? eventTime : undefined);
    if (start !== undefined) fields.startTime = start;
    if (body.endTime !== undefined) fields.endTime = time(body.endTime) ?? null;
    else if (type === "event-create" && start !== undefined) fields.endTime = start;
    if (body.completionStartTime !== undefined) fields.completionStartTime = time(body.completionStartTime) ?? null;
    if (body.parentObservationId !== undefined) fields.parentSpanId = str(body.parentObservationId);
    if (typeof body.environment === "string") fields.environment = body.environment;
    if (body.version !== undefined) fields.version = str(body.version);
    if (typeof body.level === "string" && LEVELS.has(body.level.toUpperCase())) fields.level = body.level.toUpperCase() as Level;
    if (body.statusMessage !== undefined) fields.statusMessage = str(body.statusMessage);
    if (body.model !== undefined) fields.model = str(body.model);
    if (body.modelParameters !== undefined) {
      fields.modelParameters =
        body.modelParameters && typeof body.modelParameters === "object" ? (body.modelParameters as Json) : null;
    }
    if (body.input !== undefined) fields.input = serialize(body.input);
    if (body.output !== undefined) fields.output = serialize(body.output);
    const md = metadataOf(body.metadata);
    if (md) fields.metadata = md;

    const details = numbers(body.usageDetails);
    const legacy = legacyUsage(body.usage);
    if (details && Object.keys(details).length) fields.usage = details;
    else if (legacy.usage) fields.usage = legacy.usage;
    const costs = numbers(body.costDetails);
    if (costs && Object.keys(costs).length) fields.providedCost = costs;
    else if (legacy.cost) fields.providedCost = legacy.cost;

    out.observations.push({ spanId: id, traceId: str(body.traceId) ?? id, fields });
    out.accepted.push(eventId);
  }
  return out;
}
