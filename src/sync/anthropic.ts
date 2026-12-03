/**
 * Syncs Anthropic organization usage and cost (Usage and Cost Analytics API, beta) into D1.
 *
 * Works for Claude Console (API) organizations with an Admin API key, and Claude Enterprise
 * organizations with a `read:analytics` key. Claude Team organizations have no Admin API;
 * their Claude Code usage arrives through Claude Code's own OTLP traces instead.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Env } from "../env";

const HOUR = 3_600_000;
const GROUP_BY = ["model", "workspace_id", "api_key_id", "product", "actor"] as const;
/** Data can be revised for up to ~24h after the fact, so each run re-reads this window. */
const LOOKBACK_HOURS = 48;

function actorKey(actor: unknown): string {
  if (!actor || typeof actor !== "object") return "";
  const a = actor as Record<string, unknown>;
  const id = a.email_address ?? a.user_id ?? a.api_key_id ?? a.service_account_id ?? a.subject ?? null;
  const type = typeof a.type === "string" ? a.type.replace(/_actor$/, "") : "actor";
  return id ? `${type}:${String(id)}` : JSON.stringify(a).slice(0, 200);
}

function dims(group: Record<string, unknown>): [string, string, string, string, string] {
  return [
    String(group.model ?? ""),
    String(group.workspace_id ?? ""),
    String(group.api_key_id ?? ""),
    String(group.product ?? ""),
    actorKey(group.actor),
  ];
}

function floorHour(ms: number): number {
  return Math.floor(ms / HOUR) * HOUR;
}

export async function syncAnthropicUsage(env: Env, now = Date.now()): Promise<{ usageRows: number; costRows: number }> {
  if (!env.ANTHROPIC_ADMIN_KEY) return { usageRows: 0, costRows: 0 };
  const client = new Anthropic({ apiKey: env.ANTHROPIC_ADMIN_KEY });
  const endingAt = new Date(floorHour(now)).toISOString();
  const startingAt = new Date(floorHour(now) - LOOKBACK_HOURS * HOUR).toISOString();

  const usageStatements: D1PreparedStatement[] = [
    env.DB.prepare(`DELETE FROM anthropic_usage WHERE bucket_start >= ? AND bucket_start < ?`).bind(startingAt, endingAt),
  ];
  for await (const item of client.beta.organization.analytics.usage.list({
    starting_at: startingAt,
    ending_at: endingAt,
    time_bucket_width: "1h",
    group_by: [...GROUP_BY],
    order_by: "time",
    limit: 1000,
  })) {
    const u = item.usage;
    usageStatements.push(
      env.DB.prepare(
        `INSERT OR REPLACE INTO anthropic_usage (bucket_start, bucket_end, model, workspace_id, api_key_id, product, actor,
           uncached_input_tokens, cache_read_input_tokens, cache_creation_5m_tokens, cache_creation_1h_tokens,
           output_tokens, total_tokens, requests, web_search_requests)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        item.starting_at,
        item.ending_at,
        ...dims(item.group as unknown as Record<string, unknown>),
        u.uncached_input_tokens ?? 0,
        u.cache_read_input_tokens ?? 0,
        u.cache_creation?.ephemeral_5m_input_tokens ?? 0,
        u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
        u.output_tokens ?? 0,
        u.total_tokens ?? 0,
        u.requests ?? null,
        (u.server_tool_use as { web_search_requests?: number } | undefined)?.web_search_requests ?? null,
      ),
    );
  }

  const costStatements: D1PreparedStatement[] = [
    env.DB.prepare(`DELETE FROM anthropic_cost WHERE bucket_start >= ? AND bucket_start < ?`).bind(startingAt, endingAt),
  ];
  for await (const item of client.beta.organization.analytics.cost.list({
    starting_at: startingAt,
    ending_at: endingAt,
    time_bucket_width: "1h",
    group_by: [...GROUP_BY],
    order_by: "time",
    limit: 1000,
  })) {
    costStatements.push(
      env.DB.prepare(
        `INSERT OR REPLACE INTO anthropic_cost (bucket_start, bucket_end, model, workspace_id, api_key_id, product, actor,
           amount_usd, list_amount_usd, requests)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        item.starting_at,
        item.ending_at,
        ...dims(item.group as unknown as Record<string, unknown>),
        // Amounts are decimal strings in cents.
        Number(item.cost.amount) / 100,
        Number(item.cost.list_amount) / 100,
        item.cost.requests ?? null,
      ),
    );
  }

  // D1 batches run atomically; keep each under the statement limit.
  for (const statements of [usageStatements, costStatements]) {
    for (let i = 0; i < statements.length; i += 500) await env.DB.batch(statements.slice(i, i + 500));
  }
  await env.DB.prepare(`INSERT OR REPLACE INTO sync_state (key, value, updated_at) VALUES ('anthropic_usage', ?, ?)`)
    .bind(JSON.stringify({ startingAt, endingAt, usageRows: usageStatements.length - 1, costRows: costStatements.length - 1 }), now)
    .run();
  return { usageRows: usageStatements.length - 1, costRows: costStatements.length - 1 };
}
