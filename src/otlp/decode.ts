import { decodeTraceRequestJson } from "./json";
import { decodeTraceRequest } from "./proto";
import type { OtlpResourceSpans } from "./types";

async function decompress(bytes: Uint8Array, encoding: string | null): Promise<Uint8Array> {
  const enc = (encoding ?? "").toLowerCase().trim();
  if (!enc || enc === "identity") return bytes;
  if (enc !== "gzip" && enc !== "deflate") throw new Error(`unsupported content-encoding: ${enc}`);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(enc));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function isJsonContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes("json");
}

/** Decodes an OTLP/HTTP trace export body (protobuf or JSON, optionally gzip/deflate). */
export async function decodeOtlpBody(
  body: Uint8Array,
  contentType: string,
  contentEncoding: string | null,
): Promise<OtlpResourceSpans[]> {
  const bytes = await decompress(body, contentEncoding);
  if (isJsonContentType(contentType)) {
    return decodeTraceRequestJson(JSON.parse(new TextDecoder().decode(bytes)));
  }
  return decodeTraceRequest(bytes);
}
