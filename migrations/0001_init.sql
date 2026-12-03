-- Projects and their ingestion keys.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Secret keys are never stored in plain text.
--   hash_scheme 'sha256'   : secret_hash = sha256(secret)
--   hash_scheme 'langfuse' : secret_hash = sha256(secret || sha256hex(LANGFUSE_SALT)), imported from Langfuse
CREATE TABLE api_keys (
  public_key TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL,
  hash_scheme TEXT NOT NULL DEFAULT 'sha256',
  display_secret TEXT,
  note TEXT,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX api_keys_project ON api_keys(project_id);

-- Anthropic organization usage, synced from the Usage and Cost Analytics API.
-- Dimension columns use '' for "not grouped / null" so they can be part of the primary key.
CREATE TABLE anthropic_usage (
  bucket_start TEXT NOT NULL,
  bucket_end TEXT NOT NULL,
  model TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  api_key_id TEXT NOT NULL,
  product TEXT NOT NULL,
  actor TEXT NOT NULL,
  uncached_input_tokens INTEGER NOT NULL,
  cache_read_input_tokens INTEGER NOT NULL,
  cache_creation_5m_tokens INTEGER NOT NULL,
  cache_creation_1h_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  total_tokens INTEGER NOT NULL,
  requests INTEGER,
  web_search_requests INTEGER,
  PRIMARY KEY (bucket_start, model, workspace_id, api_key_id, product, actor)
);

CREATE TABLE anthropic_cost (
  bucket_start TEXT NOT NULL,
  bucket_end TEXT NOT NULL,
  model TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  api_key_id TEXT NOT NULL,
  product TEXT NOT NULL,
  actor TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  list_amount_usd REAL NOT NULL,
  requests INTEGER,
  PRIMARY KEY (bucket_start, model, workspace_id, api_key_id, product, actor)
);

CREATE TABLE sync_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at INTEGER NOT NULL
);
