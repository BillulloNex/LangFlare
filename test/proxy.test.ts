import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain JS Worker module
import proxy from "../proxy/claude-code/src/index.js";

const env = {
  INGEST_TOKEN: "tok",
  LANGFUSE_PUBLIC_KEY: "pk-lf-x",
  LANGFUSE_SECRET_KEY: "sk-lf-y",
  LANGFUSE_BASE_URL: "https://fuse.example",
  MIRROR_BASE_URL: "https://trace.example",
};

const payload = {
  resourceSpans: [
    {
      resource: { attributes: [{ key: "service.name", value: { stringValue: "claude-code" } }] },
      scopeSpans: [
        {
          scope: { name: "com.anthropic.claude_code.tracing" },
          spans: [
            {
              traceId: "0af7651916cd43dd8448eb211c80319c",
              spanId: "b7ad6b7169203331",
              name: "claude_code.llm_request",
              attributes: [
                { key: "span.type", value: { stringValue: "llm_request" } },
                { key: "model", value: { stringValue: "claude-opus-5-5" } },
                { key: "input_tokens", value: { intValue: "12" } },
                { key: "output_tokens", value: { intValue: "34" } },
              ],
            },
          ],
        },
      ],
    },
  ],
};

function request() {
  return new Request("https://proxy.example/v1/traces", {
    method: "POST",
    headers: { authorization: "Bearer tok", "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Claude Code proxy mirror", () => {
  it("forwards to Langfuse and mirrors the same transformed body to BeeTrace", async () => {
    const calls: { url: string; body: string; auth: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, body: String(init.body), auth: (init.headers as Record<string, string>).authorization ?? "" });
        return new Response(url.includes("fuse") ? '{"from":"langfuse"}' : "{}", { status: 200 });
      }),
    );
    const waits: Promise<unknown>[] = [];
    const res = await proxy.fetch(request(), env, { waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);

    expect(await res.text()).toBe('{"from":"langfuse"}');
    expect(calls.map((c) => c.url).sort()).toEqual([
      "https://fuse.example/api/public/otel/v1/traces",
      "https://trace.example/api/public/otel/v1/traces",
    ]);
    expect(calls[0]!.body).toBe(calls[1]!.body);
    expect(calls[0]!.auth).toBe(calls[1]!.auth);
    expect(calls[0]!.body).toContain("langfuse.observation.usage_details");
  });

  it("returns Langfuse's response even when the mirror fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("trace.example")) throw new Error("network down");
        return new Response("{}", { status: 200 });
      }),
    );
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const waits: Promise<unknown>[] = [];
    const res = await proxy.fetch(request(), env, { waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(res.status).toBe(200);
    expect(errors).toHaveBeenCalled();
  });

  it("does not mirror when MIRROR_BASE_URL is unset", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const waits: Promise<unknown>[] = [];
    await proxy.fetch(request(), { ...env, MIRROR_BASE_URL: "" }, { waitUntil: (p: Promise<unknown>) => waits.push(p) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
