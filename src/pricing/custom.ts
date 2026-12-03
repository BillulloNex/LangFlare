/** Loads custom model prices from D1 (project-specific plus global), cached briefly per isolate. */
import type { Env } from "../env";
import type { ModelPrice } from "./prices";

const TTL_MS = 60_000;
const cache = new Map<string, { models: ModelPrice[]; expires: number }>();

export async function loadCustomModels(env: Env, projectId: string): Promise<ModelPrice[]> {
  const hit = cache.get(projectId);
  if (hit && hit.expires > Date.now()) return hit.models;
  const { results } = await env.DB.prepare(
    `SELECT model_name, match_pattern, tiers FROM model_prices
     WHERE project_id = ? OR project_id IS NULL
     ORDER BY CASE WHEN project_id IS NULL THEN 1 ELSE 0 END, created_at DESC`,
  )
    .bind(projectId)
    .all<{ model_name: string; match_pattern: string; tiers: string }>();
  const models: ModelPrice[] = results.map((r) => ({
    modelName: r.model_name,
    matchPattern: r.match_pattern,
    pricingTiers: JSON.parse(r.tiers),
  }));
  cache.set(projectId, { models, expires: Date.now() + TTL_MS });
  return models;
}

export function forgetCustomModels(projectId?: string): void {
  if (projectId) cache.delete(projectId);
  else cache.clear();
}
