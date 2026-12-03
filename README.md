# BeeTrace

LLM observability that runs entirely on Cloudflare. It tracks every token and dollar across your projects, plus your Claude organization's usage, and it accepts the same OTLP traffic Langfuse does. Existing Langfuse SDKs, Claude Code tracing and any OpenTelemetry exporter work after changing one URL.

## How it works

```
SDK / Claude Code ──OTLP/HTTP──▶ Worker ──▶ R2 (raw payload, 30 days)
                                   │
                                   └──▶ Queue ──▶ consumer
                                                  ├─▶ ProjectStore Durable Object (one per project)
                                                  │     • recent spans and traces (HOT_DAYS, default 14)
                                                  │     • exact hourly/daily token and cost rollups (kept forever)
                                                  │     • keyword search (SQLite FTS5)
                                                  ├─▶ Workers AI embeddings ─▶ Vectorize (semantic search, VECTOR_DAYS)
                                                  └─▶ Pipelines ─▶ Iceberg in R2 (long-term archive, optional)
Cron (hourly) ──▶ Anthropic Usage & Cost Analytics API ──▶ D1
Dashboard (React, static assets) ──▶ /api/* on the same Worker
```

- **Exact totals.** Each span is deduplicated by span id and a content hash inside its project's Durable Object. If a span changes, its old contribution is subtracted before the new one is added, all in one SQLite transaction. Retries never double count.
- **Pricing.** A cost the client sends with the span is used as is. Otherwise the model name is matched against:
  - the project's own prices first (**Settings → Model prices**, where you can add, edit and delete them; models seen with no price are listed there);
  - then the built-in list, which is Langfuse's model price list (MIT, see `NOTICE`) and includes tiered prices such as Claude fast mode.

  The built-in list refreshes weekly from Langfuse (`.github/workflows/refresh-model-prices.yml`, or run `node scripts/sync-model-prices.mjs`). Cost is fixed when a call is ingested, so a price change applies to new calls only.
- **Attribute mapping.** Follows Langfuse's OTel ingestion: `langfuse.*` attributes, GenAI semantic conventions (`gen_ai.*`), OpenLLMetry, OpenInference, the Vercel AI SDK and Claude Code (`com.anthropic.claude_code.tracing`).

## Sending data

Create a project in the dashboard (**Projects → New project**). You get a public key and a secret key. The ingest endpoint is `https://trace.beenex.company/api/public/otel/v1/traces`, authenticated with HTTP Basic `public:secret`.

**Langfuse SDKs**: set `LANGFUSE_HOST=https://trace.beenex.company` and keep the rest.

**Claude Code** (`~/.claude/settings.json` → `env`):

```json
{
  "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
  "OTEL_TRACES_EXPORTER": "otlp",
  "OTEL_EXPORTER_OTLP_PROTOCOL": "http/protobuf",
  "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT": "https://trace.beenex.company/api/public/otel/v1/traces",
  "OTEL_EXPORTER_OTLP_TRACES_HEADERS": "Authorization=Basic <base64(public:secret)>"
}
```

**Any OpenTelemetry exporter**: use the same endpoint and header. Protobuf and JSON are both accepted, as are gzip and deflate. `/v1/traces` also works.

## Claude organization usage

- **Claude Console (API) and Claude Enterprise orgs**: set `ANTHROPIC_ADMIN_KEY`. Use an Admin API key for Console orgs, or a `read:analytics` key for Enterprise. A cron job syncs hourly buckets by model, workspace, API key, product and actor from the Usage and Cost Analytics API.
- **Claude Team orgs** have no Admin API. Their Claude Code usage comes from Claude Code's own OTLP traces, sent to a BeeTrace project as shown above.

## Configuration

| Name | Kind | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | secret | Dashboard login. Also accepted as `Authorization: Bearer` for scripts. |
| `ANTHROPIC_ADMIN_KEY` | secret | Optional. Enables the Claude org usage sync. |
| `LANGFUSE_SALT` | secret | Optional. Accepts API keys imported from a Langfuse instance (`POST /api/projects/:id/import-langfuse-key`). |
| `HOT_DAYS` | var | Days of full traces kept in Durable Objects (default 14). Rollups are kept forever. |
| `VECTOR_DAYS` | var | Days search vectors are kept (default 30). |
| `EMBED_MODEL`, `EMBED_DIMS` | var | Embedding model and dimensions (`@cf/google/embeddinggemma-2`, 256). |

## Development

```sh
pnpm install
pnpm test              # unit tests (OTLP decoding, mapping, pricing)
pnpm run typecheck
pnpm dev               # wrangler dev on :8787
pnpm --filter web dev  # dashboard on Vite, proxied to :8787
```

## Deploying

The Cloudflare resources (Worker, D1 database, R2 bucket, queues and Vectorize index) still use the original `langflare` names.


Pushes to `main` run tests and deploy through GitHub Actions. This needs the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets. One-time resources (already created for the production account):

```sh
wrangler d1 create langflare && wrangler d1 migrations apply langflare --remote
wrangler r2 bucket create langflare-raw
wrangler r2 bucket lifecycle add langflare-raw expire-raw raw/ --expire-days 30
wrangler queues create langflare-ingest && wrangler queues create langflare-ingest-dlq
wrangler vectorize create langflare-search --dimensions 256 --metric cosine
wrangler vectorize create-metadata-index langflare-search --property-name project --type string
wrangler vectorize create-metadata-index langflare-search --property-name type --type string
wrangler vectorize create-metadata-index langflare-search --property-name day --type number
wrangler secret put ADMIN_PASSWORD
```

The long-term Iceberg archive is optional. Create a Basin Pipelines stream from `schema/archive-stream.json` with an R2 Data Catalog sink, then add `"pipelines": [{ "binding": "ARCHIVE", "stream": "<stream-id>" }]` to `wrangler.jsonc`.

## Running alongside Langfuse (Claude Code Org)

The Claude Team's Claude Code sends traces to the proxy in `proxy/claude-code` (its address is set in the team's managed settings on claude.ai). The proxy forwards to Langfuse (`LANGFUSE_BASE_URL`) and mirrors every request to BeeTrace (`MIRROR_BASE_URL`) in the background; Claude Code only sees Langfuse's response.

1. Compare the two (complete hours since mirroring began, per model: calls, token types, cost):
   `BEETRACE_ADMIN_PASSWORD=... python3 scripts/compare-with-langfuse.py --since 2026-12-03T02:00:00Z`
2. When it prints `MATCH` for a few days, switch the proxy to BeeTrace only: in `proxy/claude-code/wrangler.jsonc` set `LANGFUSE_BASE_URL` to `https://trace.beenex.company`, delete `MIRROR_BASE_URL`, push to `main`.
3. To stop mirroring instead, delete `MIRROR_BASE_URL` and push.

## Not yet supported

- Langfuse's legacy batch ingestion API (`/api/public/ingestion`). Current Langfuse SDKs use OTLP.
- Prompt management, datasets, evals and annotation queues.
- Trace detail older than `HOT_DAYS` (it is in the archive; rollups and charts cover all history).
