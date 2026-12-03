/**
 * Model price lookup and cost calculation. Prices come from Langfuse's MIT-licensed
 * default model price list (see NOTICE); the tier-matching and cost rules follow
 * Langfuse's pricing-tier matcher so totals line up with what Langfuse reported.
 */
import rawPrices from "./model-prices.json";
import type { TokenBuckets } from "../types";

type AttributeCondition = { source: "model_parameters" | "metadata"; key: string; operator: "in"; values: string[] };
type UsageCondition = {
  usageDetailPattern: string;
  operator: "gt" | "gte" | "lt" | "lte" | "eq" | "neq";
  value: number;
  caseSensitive?: boolean;
};
type Condition = AttributeCondition | UsageCondition;

interface Tier {
  name: string;
  isDefault: boolean;
  priority: number;
  conditions: Condition[];
  prices: Record<string, number>;
}

export interface ModelPrice {
  modelName: string;
  matchPattern: string;
  pricingTiers: Tier[];
}

interface CompiledModel extends ModelPrice {
  regex: RegExp;
}

let compiled: CompiledModel[] | null = null;
const matchCache = new Map<string, CompiledModel | null>();

/** Langfuse patterns use a PCRE-style leading "(?i)"; JS needs it as a flag. */
function compilePattern(pattern: string): RegExp {
  let flags = "";
  let source = pattern;
  if (source.startsWith("(?i)")) {
    flags = "i";
    source = source.slice(4);
  }
  return new RegExp(source, flags);
}

function models(): CompiledModel[] {
  if (!compiled) {
    compiled = [];
    for (const m of rawPrices as ModelPrice[]) {
      try {
        compiled.push({ ...m, regex: compilePattern(m.matchPattern) });
      } catch {
        // Skip patterns JS cannot compile.
      }
    }
  }
  return compiled;
}

const customCompiled = new WeakMap<ModelPrice[], CompiledModel[]>();

function compileCustom(custom: ModelPrice[]): CompiledModel[] {
  let c = customCompiled.get(custom);
  if (!c) {
    c = [];
    for (const m of custom) {
      try {
        c.push({ ...m, regex: compilePattern(m.matchPattern) });
      } catch {
        // invalid custom pattern: ignore
      }
    }
    customCompiled.set(custom, c);
  }
  return c;
}

/** Custom (project) models win over the built-in list, as in Langfuse. */
export function findModel(modelName: string | null | undefined, custom?: ModelPrice[]): CompiledModel | null {
  if (!modelName) return null;
  if (custom && custom.length > 0) {
    const hit = compileCustom(custom).find((m) => m.regex.test(modelName));
    if (hit) return hit;
  }
  const cached = matchCache.get(modelName);
  if (cached !== undefined) return cached;
  const found = models().find((m) => m.regex.test(modelName)) ?? null;
  if (matchCache.size > 5000) matchCache.clear();
  matchCache.set(modelName, found);
  return found;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

function evaluateCondition(
  c: Condition,
  usage: Record<string, number>,
  modelParameters: Record<string, string>,
  metadata: Record<string, string>,
): boolean {
  try {
    if ("source" in c) {
      const values = c.source === "model_parameters" ? modelParameters : metadata;
      if (!Object.prototype.hasOwnProperty.call(values, c.key)) return false;
      return c.values.includes(values[c.key] ?? "");
    }
    const regex = new RegExp(c.usageDetailPattern, c.caseSensitive ? "" : "i");
    const sum = Object.entries(usage)
      .filter(([k]) => regex.test(k))
      .reduce((acc, [, v]) => acc + (v || 0), 0);
    switch (c.operator) {
      case "gt":
        return sum > c.value;
      case "gte":
        return sum >= c.value;
      case "lt":
        return sum < c.value;
      case "lte":
        return sum <= c.value;
      case "eq":
        return sum === c.value;
      case "neq":
        return sum !== c.value;
      default:
        return false;
    }
  } catch {
    return false;
  }
}

export function matchTier(
  model: ModelPrice,
  usage: Record<string, number>,
  modelParameters: Record<string, unknown> | null,
  metadata: Record<string, unknown> | null,
): Tier | null {
  if (Object.keys(usage).length === 0) return null;
  const mp = stringRecord(modelParameters);
  const md = stringRecord(metadata);
  const candidates = model.pricingTiers.filter((t) => !t.isDefault).sort((a, b) => a.priority - b.priority);
  for (const tier of candidates) {
    if (tier.conditions.length > 0 && tier.conditions.every((c) => evaluateCondition(c, usage, mp, md))) return tier;
  }
  return model.pricingTiers.find((t) => t.isDefault) ?? null;
}

const TTL_CACHE_CREATION = new Set(["input_cache_creation_5m", "input_cache_creation_1h"]);
const AGGREGATE_CACHE_CREATION = ["cache_creation_input_tokens", "input_cache_creation"];

export interface CostResult {
  cost: Record<string, number>;
  total: number;
  source: "provided" | "calculated" | null;
  tier: string | null;
}

/**
 * Provided cost wins; otherwise each usage key is multiplied by the matching price
 * of the selected tier and summed.
 */
export function calculateCost(params: {
  model: string | null;
  usage: Record<string, number>;
  providedCost: Record<string, number> | null;
  modelParameters: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  custom?: ModelPrice[];
}): CostResult {
  const provided = params.providedCost ?? {};
  const providedKeys = Object.keys(provided).filter((k) => Number.isFinite(provided[k]));
  if (providedKeys.length > 0) {
    const cost = { ...provided };
    let total = provided.total;
    if (total === undefined) total = providedKeys.reduce((s, k) => s + (provided[k] ?? 0), 0);
    cost.total = total;
    return { cost, total, source: "provided", tier: null };
  }

  const model = findModel(params.model, params.custom);
  if (!model) return { cost: {}, total: 0, source: null, tier: null };
  const tier = matchTier(model, params.usage, params.modelParameters, params.metadata);
  if (!tier) return { cost: {}, total: 0, source: null, tier: null };

  const cost: Record<string, number> = {};
  let total = 0;
  let any = false;
  for (const [usageType, units] of Object.entries(params.usage)) {
    if (usageType === "total") continue;
    let price = tier.prices[usageType];
    if (price == null && TTL_CACHE_CREATION.has(usageType)) {
      price = AGGREGATE_CACHE_CREATION.map((k) => tier.prices[k]).find((v) => v != null);
    }
    if (price != null && Number.isFinite(units)) {
      const c = price * units;
      cost[usageType] = c;
      total += c;
      any = true;
    }
  }
  if (!any) return { cost: {}, total: 0, source: null, tier: tier.name };
  cost.total = total;
  return { cost, total, source: "calculated", tier: tier.name };
}

const REASONING_RE = /reasoning|thought/i;
const CACHE_READ_RE = /cache_read|cached|cache_hit/i;
const CACHE_WRITE_RE = /cache_creation|cache_write/i;
const INPUT_RE = /^(input|input_tokens|prompt|prompt_tokens|input_text|prompt_token_count|prompttokencount|uncached_input_tokens)$/i;
const OUTPUT_RE = /^(output|output_tokens|completion|completion_tokens|output_text|candidates_token_count|candidatestokencount)$/i;

/** Folds provider-specific usage keys into canonical buckets for rollups. */
export function tokenBuckets(usage: Record<string, number>): TokenBuckets {
  const b: TokenBuckets = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, other: 0, total: 0 };
  const hasAggregateCacheWrite = AGGREGATE_CACHE_CREATION.some((k) => k in usage);
  let sum = 0;
  for (const [key, raw] of Object.entries(usage)) {
    if (key === "total") continue;
    const v = Number.isFinite(raw) ? raw : 0;
    if (TTL_CACHE_CREATION.has(key) && hasAggregateCacheWrite) continue; // avoid double counting
    sum += v;
    if (REASONING_RE.test(key)) b.reasoning += v;
    else if (CACHE_READ_RE.test(key)) b.cacheRead += v;
    else if (CACHE_WRITE_RE.test(key)) b.cacheWrite += v;
    else if (INPUT_RE.test(key)) b.input += v;
    else if (OUTPUT_RE.test(key)) b.output += v;
    else b.other += v;
  }
  b.total = Number.isFinite(usage.total) && usage.total! > 0 ? usage.total! : sum;
  return b;
}
