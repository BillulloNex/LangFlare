#!/usr/bin/env python3
"""
Compares one project's hourly usage between the self-hosted Langfuse (ClickHouse, over ssh)
and BeeTrace, per hour and model: LLM calls, token types and cost.

Used while the Claude Code proxy mirrors traffic to both. Only complete hours at or after
--since are compared (an hour that started before mirroring would be partial in BeeTrace).

  BEETRACE_ADMIN_PASSWORD=... python3 scripts/compare-with-langfuse.py \
      --since 2026-12-03T02:00:00Z \
      --langfuse-project cmw8j8buo00qml907xopk94c9 --beetrace-project-name "Claude Code Org"

Environment / flags (defaults match the current setup):
  --ssh prime                       ssh host running the Langfuse stack
  --clickhouse-container ...        Langfuse ClickHouse container name
  --beetrace https://trace.beenex.company
"""
import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import urllib.request

HOUR_MS = 3_600_000
FIELDS = ["calls", "input", "output", "cache_read", "cache_write", "cost"]


def langfuse_rows(args, since_iso: str, until_iso: str) -> dict:
    sql = f"""
SELECT toUnixTimestamp(toStartOfHour(start_time)) * 1000 AS hour, provided_model_name AS model,
  count() AS calls,
  sum(usage_details['input']) AS input, sum(usage_details['output']) AS output,
  sum(usage_details['cache_read_input_tokens']) AS cache_read,
  sum(usage_details['cache_creation_input_tokens']) AS cache_write,
  sum(total_cost) AS cost
FROM events_core FINAL
WHERE project_id = '{args.langfuse_project}' AND is_deleted = 0 AND type = 'GENERATION'
  AND start_time >= parseDateTime64BestEffort('{since_iso}') AND start_time < parseDateTime64BestEffort('{until_iso}')
GROUP BY hour, model FORMAT JSONEachRow"""
    cmd = [
        "ssh", "-o", "BatchMode=yes", args.ssh,
        f'docker exec -i {args.clickhouse_container} sh -c "clickhouse-client --readonly 1 '
        f'--user \\"\\$CLICKHOUSE_USER\\" --password \\"\\$CLICKHOUSE_PASSWORD\\""',
    ]
    out = subprocess.run(cmd, input=sql, capture_output=True, text=True, check=True).stdout
    rows = {}
    for line in out.splitlines():
        r = json.loads(line)
        rows[(int(r["hour"]), r["model"])] = {f: float(r[f] or 0) for f in FIELDS}
    return rows


def beetrace_rows(args, since_ms: int, until_ms: int) -> dict:
    def get(path):
        req = urllib.request.Request(
            args.beetrace + path,
            headers={"Authorization": f"Bearer {os.environ['BEETRACE_ADMIN_PASSWORD']}", "user-agent": "beetrace-compare"},
        )
        return json.load(urllib.request.urlopen(req))

    projects = get("/api/projects")["data"]
    pid = next(p["id"] for p in projects if p["name"] == args.beetrace_project_name)
    data = get(f"/api/overview?projectId={pid}&from={since_ms}&to={until_ms}&bucket=hour&groupBy=model")
    rows = {}
    for r in data["series"]:
        if not r["key"] or not r["generations"]:
            continue
        rows[(int(r["bucket"]), r["key"])] = {
            "calls": r["generations"],
            "input": r["input_tokens"],
            "output": r["output_tokens"],
            "cache_read": r["cache_read_tokens"],
            "cache_write": r["cache_write_tokens"],
            "cost": r["cost"],
        }
    return rows


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", required=True, help="ISO time; rounded up to the next full hour")
    ap.add_argument("--langfuse-project", default="cmw8j8buo00qml907xopk94c9")
    ap.add_argument("--beetrace-project-name", default="Claude Code Org")
    ap.add_argument("--ssh", default="prime")
    ap.add_argument("--clickhouse-container", default="clickhouse-xxgiq6tchzbdo2bfdvjnb1gg")
    ap.add_argument("--beetrace", default="https://trace.beenex.company")
    ap.add_argument("--settle-minutes", type=int, default=10, help="skip the most recent minutes (still arriving)")
    args = ap.parse_args()

    since = dt.datetime.fromisoformat(args.since.replace("Z", "+00:00"))
    since_ms = -(-int(since.timestamp() * 1000) // HOUR_MS) * HOUR_MS  # round up to a full hour
    now_ms = int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000) - args.settle_minutes * 60_000
    until_ms = now_ms // HOUR_MS * HOUR_MS  # complete hours only
    if until_ms <= since_ms:
        print("No complete hour to compare yet.")
        return 0
    iso = lambda ms: dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    lf = langfuse_rows(args, iso(since_ms), iso(until_ms))
    bt = beetrace_rows(args, since_ms, until_ms)
    keys = sorted(set(lf) | set(bt))
    totals = {"langfuse": dict.fromkeys(FIELDS, 0.0), "beetrace": dict.fromkeys(FIELDS, 0.0)}
    mismatches = []
    for k in keys:
        a, b = lf.get(k, dict.fromkeys(FIELDS, 0.0)), bt.get(k, dict.fromkeys(FIELDS, 0.0))
        for f in FIELDS:
            totals["langfuse"][f] += a[f]
            totals["beetrace"][f] += b[f]
        diffs = [f for f in FIELDS if abs(a[f] - b[f]) > (0.000001 if f == "cost" else 0)]
        if diffs:
            mismatches.append((k, diffs, a, b))

    print(f"Window: {iso(since_ms)} -> {iso(until_ms)} ({(until_ms - since_ms) // HOUR_MS} complete hours, {len(keys)} hour x model rows)")
    print(f"{'':10}" + "".join(f"{f:>16}" for f in FIELDS))
    for name in ("langfuse", "beetrace"):
        print(f"{name:10}" + "".join(f"{totals[name][f]:>16,.4f}" if f == "cost" else f"{totals[name][f]:>16,.0f}" for f in FIELDS))
    if not mismatches:
        print("MATCH: every hour x model row is identical.")
        return 0
    print(f"MISMATCH in {len(mismatches)} rows:")
    for (hour, model), diffs, a, b in mismatches[:20]:
        print(f"  {iso(hour)} {model}: " + ", ".join(f"{f} langfuse={a[f]:g} beetrace={b[f]:g}" for f in diffs))
    return 1


if __name__ == "__main__":
    sys.exit(main())
