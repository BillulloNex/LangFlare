/**
 * Flat record written to the long-term archive (Pipelines stream -> Iceberg table in R2).
 * Keep field names in sync with schema/archive-stream.json.
 */
import { tokenBuckets } from "../pricing/prices";
import type { Observation } from "../types";

export function toArchiveRecord(o: Observation): Record<string, unknown> {
  const b = tokenBuckets(o.usage);
  return {
    project_id: o.projectId,
    trace_id: o.traceId,
    span_id: o.spanId,
    parent_span_id: o.parentSpanId ?? "",
    name: o.name,
    type: o.type,
    start_time: new Date(o.startTime).toISOString(),
    end_time: o.endTime === null ? null : new Date(o.endTime).toISOString(),
    environment: o.environment,
    release: o.release ?? "",
    trace_name: o.traceName ?? "",
    user_id: o.userId ?? "",
    session_id: o.sessionId ?? "",
    tags: JSON.stringify(o.tags),
    level: o.level,
    status_message: o.statusMessage ?? "",
    model: o.model ?? "",
    model_parameters: o.modelParameters ? JSON.stringify(o.modelParameters) : "",
    usage: JSON.stringify(o.usage),
    cost: JSON.stringify(o.cost),
    cost_source: o.costSource ?? "",
    input_tokens: b.input,
    output_tokens: b.output,
    cache_read_tokens: b.cacheRead,
    cache_write_tokens: b.cacheWrite,
    reasoning_tokens: b.reasoning,
    total_tokens: b.total,
    total_cost: o.totalCost,
    input: o.input ?? "",
    output: o.output ?? "",
    metadata: JSON.stringify(o.metadata),
    service_name: o.serviceName ?? "",
    scope_name: o.scopeName ?? "",
    ingested_at: new Date(o.ingestedAt).toISOString(),
  };
}
