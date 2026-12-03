import { describe, expect, it } from "vitest";
import { convertLangfuseBatch } from "../src/ingest/langfuse-batch";

describe("Langfuse batch ingestion", () => {
  it("converts the Pi extension's trace-create + generation-create batch", () => {
    const out = convertLangfuseBatch({
      batch: [
        {
          id: "e1",
          timestamp: "2026-12-03T01:00:00.000Z",
          type: "trace-create",
          body: {
            id: "trace-1",
            timestamp: "2026-12-03T00:59:58.000Z",
            name: "Pi Turn",
            sessionId: "sess-1",
            tags: ["t3code", "pi"],
            input: "hello",
            output: "hi there",
            metadata: { provider: "anthropic" },
          },
        },
        {
          id: "e2",
          timestamp: "2026-12-03T01:00:00.000Z",
          type: "generation-create",
          body: {
            id: "gen-1",
            traceId: "trace-1",
            name: "anthropic/claude-opus-5-5",
            startTime: "2026-12-03T00:59:58.000Z",
            endTime: "2026-12-03T00:59:59.500Z",
            model: "anthropic/claude-opus-5-5",
            input: "hello",
            output: "hi there",
            usageDetails: { input: 10, output: 5, total: 15, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 },
            costDetails: { input: 0.00004, output: 0.0001, cache_read: 0.00002, cache_write: 0, total: 0.00016 },
            level: "DEFAULT",
            metadata: { stopReason: "stop", provider: "anthropic" },
          },
        },
        { id: "e3", type: "score-create", body: { id: "s1", traceId: "trace-1", name: "x", value: 1 } },
      ],
    });
    expect(out.accepted).toEqual(["e1", "e2", "e3"]);
    expect(out.errors).toEqual([]);
    expect(out.traces[0]).toMatchObject({ traceId: "trace-1", name: "Pi Turn", sessionId: "sess-1", tags: ["t3code", "pi"] });
    const g = out.observations[0]!;
    expect(g.spanId).toBe("gen-1");
    expect(g.traceId).toBe("trace-1");
    expect(g.fields.type).toBe("GENERATION");
    expect(g.fields.model).toBe("anthropic/claude-opus-5-5");
    expect(g.fields.startTime).toBe(Date.parse("2026-12-03T00:59:58.000Z"));
    expect(g.fields.endTime).toBe(Date.parse("2026-12-03T00:59:59.500Z"));
    expect(g.fields.usage).toMatchObject({ input: 10, output: 5, total: 15 });
    expect(g.fields.providedCost?.total).toBe(0.00016);
    expect(g.fields.level).toBe("DEFAULT");
  });

  it("keeps update events partial and maps legacy usage", () => {
    const out = convertLangfuseBatch({
      batch: [
        {
          id: "u1",
          type: "generation-update",
          body: { id: "gen-1", traceId: "t", endTime: "2026-12-03T01:00:00Z", usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 } },
        },
        { id: "u2", type: "span-create", body: { traceId: "t" } },
      ],
    });
    const u = out.observations[0]!;
    expect(u.fields.name).toBeUndefined();
    expect(u.fields.startTime).toBeUndefined();
    expect(u.fields.usage).toEqual({ input: 7, output: 3, total: 10 });
    expect(out.errors).toEqual([{ id: "u2", status: 400, message: "span-create requires body.id" }]);
  });
});
