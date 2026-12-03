/**
 * The four prices people actually set (input, output, cache read, cache write) and the
 * provider-specific usage keys each one covers. Langfuse's built-in list repeats a price
 * under every alias for the same reason: usage keys differ between SDKs and providers.
 */

export const PRICE_ALIASES = {
  input: ["input", "input_tokens", "prompt_tokens", "input_text"],
  output: ["output", "output_tokens", "completion_tokens", "output_text", "output_reasoning_tokens", "reasoning_tokens"],
  cache_read: ["cache_read_input_tokens", "input_cache_read", "input_cached_tokens", "cache_read", "cached_tokens"],
  cache_write: ["cache_creation_input_tokens", "input_cache_creation", "cache_write_tokens", "input_cache_write_tokens", "cache_write"],
} as const;

export type SimplePriceKey = keyof typeof PRICE_ALIASES;
export type SimplePrices = Partial<Record<SimplePriceKey, number>>;

/** Expands simple per-token prices into a usage-key -> price map. `extra` keys are kept as given. */
export function expandPrices(simple: SimplePrices, extra: Record<string, number> = {}): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, aliases] of Object.entries(PRICE_ALIASES) as [SimplePriceKey, readonly string[]][]) {
    const v = simple[k];
    if (v === undefined || v === null || !Number.isFinite(v)) continue;
    for (const a of aliases) out[a] = v;
  }
  for (const [k, v] of Object.entries(extra)) if (Number.isFinite(v)) out[k] = v;
  return out;
}

/** Reads the four simple prices back out of a usage-key -> price map. */
export function summarizePrices(prices: Record<string, number>): SimplePrices {
  const out: SimplePrices = {};
  for (const [k, aliases] of Object.entries(PRICE_ALIASES) as [SimplePriceKey, readonly string[]][]) {
    const hit = aliases.find((a) => prices[a] !== undefined);
    if (hit) out[k] = prices[hit];
  }
  return out;
}

/** Usage keys that are not one of the simple prices' aliases. */
export function extraPrices(prices: Record<string, number>): Record<string, number> {
  const known = new Set<string>(Object.values(PRICE_ALIASES).flat());
  return Object.fromEntries(Object.entries(prices).filter(([k]) => !known.has(k)));
}

export function defaultPattern(modelName: string): string {
  return `(?i)^${modelName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
}

/** Returns an error message, or null when the pattern compiles (Langfuse-style leading "(?i)" allowed). */
export function validatePattern(pattern: string): string | null {
  try {
    new RegExp(pattern.startsWith("(?i)") ? pattern.slice(4) : pattern, "i");
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "invalid pattern";
  }
}
