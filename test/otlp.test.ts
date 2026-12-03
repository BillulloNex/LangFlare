import { describe, expect, it } from "vitest";
import { SpanStatusCode, context, trace } from "@opentelemetry/api";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { JsonTraceSerializer, ProtobufTraceSerializer } from "@opentelemetry/otlp-transformer";
import { decodeOtlpBody } from "../src/otlp/decode";
import type { OtlpResourceSpans } from "../src/otlp/types";

function makeSpans() {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({ "service.name": "test-svc", "deployment.environment.name": "prod" }),
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });
  const tracer = provider.getTracer("test-scope", "1.2.3");
  const root = tracer.startSpan("root-op", { attributes: { "langfuse.trace.name": "my trace", "user.id": "u1" } });
  const ctx = trace.setSpan(context.active(), root);
  const child = tracer.startSpan(
    "llm",
    {
      attributes: {
        "gen_ai.operation.name": "chat",
        "gen_ai.request.model": "claude-opus-5-5",
        "gen_ai.usage.input_tokens": 1200,
        "gen_ai.usage.output_tokens": 345,
        "gen_ai.request.temperature": 0.25,
        "llm.stream": true,
        tags: ["a", "b"],
        big: 2 ** 40,
        negative: -7,
      },
    },
    ctx,
  );
  child.addEvent("gen_ai.choice", { "gen_ai.event.content": '{"text":"hi"}' });
  child.setStatus({ code: SpanStatusCode.ERROR, message: "boom" });
  child.end();
  root.end();
  return exporter.getFinishedSpans();
}

function flatten(rs: OtlpResourceSpans[]) {
  return rs.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans.map((span) => ({ resource: r.resource, scope: s.scope, span }))));
}

describe("OTLP decoding", () => {
  const spans = makeSpans();

  for (const [label, serialize, contentType] of [
    ["protobuf", (s: typeof spans) => ProtobufTraceSerializer.serializeRequest(s)!, "application/x-protobuf"],
    ["json", (s: typeof spans) => JsonTraceSerializer.serializeRequest(s)!, "application/json"],
  ] as const) {
    it(`decodes ${label} exports from the official serializer`, async () => {
      const decoded = flatten(await decodeOtlpBody(serialize(spans), contentType, null));
      expect(decoded).toHaveLength(2);
      const llm = decoded.find((d) => d.span.name === "llm")!;
      const root = decoded.find((d) => d.span.name === "root-op")!;
      const original = spans.find((s) => s.name === "llm")!;

      expect(llm.span.traceId).toBe(original.spanContext().traceId);
      expect(llm.span.spanId).toBe(original.spanContext().spanId);
      expect(llm.span.parentSpanId).toBe(root.span.spanId);
      expect(root.span.parentSpanId).toBe("");
      expect(llm.resource.attributes["service.name"]).toBe("test-svc");
      expect(llm.scope.name).toBe("test-scope");
      expect(llm.scope.version).toBe("1.2.3");
      expect(llm.span.attributes["gen_ai.usage.input_tokens"]).toBe(1200);
      expect(llm.span.attributes["gen_ai.request.temperature"]).toBe(0.25);
      expect(llm.span.attributes["llm.stream"]).toBe(true);
      expect(llm.span.attributes.tags).toEqual(["a", "b"]);
      expect(llm.span.attributes.big).toBe(2 ** 40);
      expect(llm.span.attributes.negative).toBe(-7);
      expect(llm.span.status).toEqual({ code: 2, message: "boom" });
      expect(llm.span.events[0]!.name).toBe("gen_ai.choice");

      const [sec, nanos] = original.startTime;
      expect(llm.span.startTimeUnixNano).toBe(BigInt(sec) * 1_000_000_000n + BigInt(nanos));
    });
  }

  it("handles gzip-compressed bodies", async () => {
    const raw = ProtobufTraceSerializer.serializeRequest(spans)!;
    const gz = new Uint8Array(
      await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
    );
    const decoded = flatten(await decodeOtlpBody(gz, "application/x-protobuf", "gzip"));
    expect(decoded).toHaveLength(2);
  });
});
