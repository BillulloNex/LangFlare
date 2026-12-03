#!/usr/bin/env node
/**
 * Refreshes src/pricing/model-prices.json from Langfuse's MIT-licensed default model price list.
 * Keeps only the fields BeeTrace uses, in Langfuse's order, so diffs stay small.
 *
 *   node scripts/sync-model-prices.mjs           # write the file if it changed
 *   node scripts/sync-model-prices.mjs --check   # exit 1 if it would change
 *
 * Prints a summary of added / removed / re-priced models. Writes nothing if the download looks wrong.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE =
  process.env.MODEL_PRICES_URL ??
  "https://raw.githubusercontent.com/langfuse/langfuse/main/worker/src/constants/default-model-prices.json";
const TARGET = fileURLToPath(new URL("../src/pricing/model-prices.json", import.meta.url));
const MIN_MODELS = 100;
const check = process.argv.includes("--check");

function compiles(pattern) {
  try {
    new RegExp(pattern.startsWith("(?i)") ? pattern.slice(4) : pattern, "i");
    return true;
  } catch {
    return false;
  }
}

function slim(models) {
  return models.map((m) => ({
    modelName: m.modelName,
    matchPattern: m.matchPattern,
    pricingTiers: (m.pricingTiers ?? []).map((t) => ({
      name: t.name,
      isDefault: t.isDefault,
      priority: t.priority,
      conditions: t.conditions ?? [],
      prices: t.prices ?? {},
    })),
  }));
}

const res = await fetch(SOURCE, { headers: { "user-agent": "beetrace-price-sync" } });
if (!res.ok) throw new Error(`download failed: ${res.status} ${res.statusText}`);
const upstream = await res.json();
if (!Array.isArray(upstream) || upstream.length < MIN_MODELS) {
  throw new Error(`unexpected upstream list (${Array.isArray(upstream) ? upstream.length : typeof upstream} entries)`);
}
const bad = upstream.filter(
  (m) => typeof m?.modelName !== "string" || typeof m?.matchPattern !== "string" || !Array.isArray(m?.pricingTiers),
);
if (bad.length > 0) throw new Error(`${bad.length} upstream entries are missing modelName / matchPattern / pricingTiers`);

const next = slim(upstream);
const uncompilable = next.filter((m) => !compiles(m.matchPattern)).map((m) => m.modelName);
const current = JSON.parse(readFileSync(TARGET, "utf8"));

const byName = (list) => new Map(list.map((m) => [m.modelName, JSON.stringify(m)]));
const before = byName(current);
const after = byName(next);
const added = [...after.keys()].filter((k) => !before.has(k));
const removed = [...before.keys()].filter((k) => !after.has(k));
const changed = [...after.keys()].filter((k) => before.has(k) && before.get(k) !== after.get(k));

const text = JSON.stringify(next);
const unchanged = text === JSON.stringify(current);
console.log(
  JSON.stringify({ models: next.length, added, removed, changed, uncompilable, unchanged }, null, 2),
);
if (unchanged) process.exit(0);
if (check) process.exit(1);
writeFileSync(TARGET, text);
console.log(`wrote ${TARGET}`);
