-- Custom model prices (per project, or global when project_id is NULL). Checked before the
-- built-in price list, like Langfuse's project-level model definitions.
CREATE TABLE model_prices (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  model_name TEXT NOT NULL,
  match_pattern TEXT NOT NULL,
  -- JSON array of { name, isDefault, priority, conditions, prices: { usageType: usdPerUnit } }
  tiers TEXT NOT NULL,
  source TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX model_prices_project ON model_prices(project_id);
