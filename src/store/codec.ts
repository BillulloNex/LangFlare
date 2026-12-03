/** Small helpers shared by the Durable Object store. */

/** Values above this size are stored gzip-compressed. */
export const COMPRESS_THRESHOLD = 2048;

export async function gzipText(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

export async function gunzipText(buf: ArrayBuffer | Uint8Array): Promise<string> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

/** Stored form of a possibly large text: inline when small, gzip blob otherwise. */
export interface PackedText {
  text: string | null;
  gz: ArrayBuffer | null;
}

export async function pack(text: string | null): Promise<PackedText> {
  if (text === null) return { text: null, gz: null };
  if (text.length <= COMPRESS_THRESHOLD) return { text, gz: null };
  return { text: null, gz: await gzipText(text) };
}

export async function unpack(text: unknown, gz: unknown): Promise<string | null> {
  if (typeof text === "string") return text;
  if (gz instanceof ArrayBuffer || gz instanceof Uint8Array) return gunzipText(gz);
  return null;
}

/** FNV-1a 32-bit; used to detect retried (identical) span deliveries cheaply. */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Plain text for search/embeddings: string leaves of a JSON document, or the text itself. */
export function readableText(serialized: string | null, maxChars: number, fromEnd = false): string {
  if (!serialized) return "";
  let text = serialized;
  const t = serialized.trim();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      const parts: string[] = [];
      const walk = (v: unknown, key?: string) => {
        if (typeof v === "string") {
          if (key !== "role" && key !== "type" && key !== "id" && v.length > 0) parts.push(v);
        } else if (Array.isArray(v)) v.forEach((x) => walk(x));
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
      };
      walk(JSON.parse(t));
      text = parts.join("\n");
    } catch {
      // not JSON after all
    }
  }
  if (text.length <= maxChars) return text;
  return fromEnd ? text.slice(text.length - maxChars) : text.slice(0, maxChars);
}
