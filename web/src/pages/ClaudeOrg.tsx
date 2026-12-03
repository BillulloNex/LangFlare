import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, parseJsonSafe } from "../api";
import { StackedBars, pivot } from "../components/charts";
import { useProjects } from "../components/ProjectSelect";
import {
  Empty,
  ErrorBox,
  Loading,
  RangePicker,
  Segmented,
  Tile,
  TopTable,
  rangeFor,
  useStoredState,
  type RangeId,
} from "../components/ui";
import { fmtNum, fmtRelative, fmtUsd } from "../format";

export function ClaudeOrgPage() {
  const [rangeId, setRangeId] = useStoredState<RangeId>("claude.range", "30d");
  const range = useMemo(() => rangeFor(rangeId), [rangeId]);
  const status = useQuery({ queryKey: ["anthropic-status"], queryFn: () => api.anthropicStatus() });

  return (
    <>
      <div className="page-head">
        <h1>Claude Org</h1>
        <RangePicker value={rangeId} onChange={setRangeId} />
      </div>
      {status.error ? <ErrorBox error={status.error} /> : null}
      {status.data && !status.data.configured && (
        <div className="notice">
          <strong>Anthropic usage sync is not configured.</strong> Claude Team plans have no Admin API, so seat usage
          comes from Claude Code&apos;s own OpenTelemetry traces (the Claude Code project below). For Claude Console
          (API) or Enterprise organizations, set the <code>ANTHROPIC_ADMIN_KEY</code> secret on the Worker to sync
          billed usage and cost every hour.
        </div>
      )}
      {status.data?.configured && <AnthropicUsage range={range} lastSync={status.data.lastSync} />}
      <ClaudeCodeFromTraces range={range} />
    </>
  );
}

function AnthropicUsage({
  range,
  lastSync,
}: {
  range: { from: number; to: number; bucket: "hour" | "day" };
  lastSync: { value: string; updated_at: number } | null;
}) {
  const qc = useQueryClient();
  const [groupBy, setGroupBy] = useState<"model" | "product" | "actor">("model");
  const usage = useQuery({
    queryKey: ["anthropic-usage", range.from, range.to, groupBy],
    queryFn: () => api.anthropicUsage({ from: range.from, to: range.to, groupBy, bucket: "day" }),
  });
  const sync = useMutation({
    mutationFn: () => api.anthropicSync(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["anthropic-usage"] });
      void qc.invalidateQueries({ queryKey: ["anthropic-status"] });
    },
  });

  const toMs = (b: string) => Date.parse(b.length <= 10 ? `${b}T00:00:00Z` : b);
  const costChart = useMemo(() => pivot(usage.data?.cost ?? [], (r) => Number(r.cost), 8, toMs), [usage.data]);
  const tokenChart = useMemo(() => pivot(usage.data?.usage ?? [], (r) => Number(r.total_tokens), 8, toMs), [usage.data]);
  const totals = useMemo(() => {
    const u = usage.data?.usage ?? [];
    const c = usage.data?.cost ?? [];
    return {
      cost: c.reduce((s, r) => s + Number(r.cost), 0),
      tokens: u.reduce((s, r) => s + Number(r.total_tokens), 0),
      requests: u.reduce((s, r) => s + Number(r.requests ?? 0), 0),
      output: u.reduce((s, r) => s + Number(r.output_tokens), 0),
    };
  }, [usage.data]);

  const last = lastSync ? parseJsonSafe<{ usageRows?: number; costRows?: number }>(lastSync.value, {}) : null;

  return (
    <div style={{ marginBottom: 24 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Anthropic billing data</h2>
        <div className="row">
          <span className="muted">
            {lastSync ? `Last sync ${fmtRelative(lastSync.updated_at)} (${fmtNum(last?.usageRows ?? 0)} rows)` : "Never synced"}
          </span>
          <Segmented
            value={groupBy}
            options={[
              { value: "model", label: "Model" },
              { value: "product", label: "Product" },
              { value: "actor", label: "User / key" },
            ]}
            onChange={setGroupBy}
          />
          <button onClick={() => sync.mutate()} disabled={sync.isPending}>
            {sync.isPending ? "Syncing…" : "Sync now"}
          </button>
        </div>
      </div>
      {sync.error ? <ErrorBox error={sync.error} /> : null}
      {usage.error ? <ErrorBox error={usage.error} /> : null}
      <div className="tiles">
        <Tile label="Billed cost" value={fmtUsd(totals.cost)} />
        <Tile label="Tokens" value={fmtNum(totals.tokens)} sub={`${fmtNum(totals.output)} output`} />
        <Tile label="Requests" value={fmtNum(totals.requests)} />
      </div>
      <div className="grid grid-2">
        <div className="card">
          <h2>Cost per day</h2>
          {usage.isLoading ? <Loading /> : <StackedBars points={costChart.points} keys={costChart.keys} bucket="day" format="usd" />}
        </div>
        <div className="card">
          <h2>Tokens per day</h2>
          {usage.isLoading ? <Loading /> : <StackedBars points={tokenChart.points} keys={tokenChart.keys} bucket="day" format="num" />}
        </div>
      </div>
    </div>
  );
}

function ClaudeCodeFromTraces({ range }: { range: { from: number; to: number; bucket: "hour" | "day" } }) {
  const projects = useProjects();
  const candidates = (projects.data?.data ?? []).filter((p) => /claude\s*code/i.test(p.name));
  const [chosen, setChosen] = useState<string>("");
  const projectId = chosen || candidates[0]?.id || "";

  const overview = useQuery({
    queryKey: ["overview", "claude", projectId, range.from, range.to],
    queryFn: () => api.overview({ from: range.from, to: range.to, bucket: range.bucket, groupBy: "model", projectId }),
    enabled: Boolean(projectId),
  });
  const users = useQuery({
    queryKey: ["top", "claude-user", projectId, range.from, range.to],
    queryFn: () => api.top({ from: range.from, to: range.to, dim: "user", projectId, limit: 50 }),
    enabled: Boolean(projectId),
  });
  const chart = useMemo(() => pivot(overview.data?.series ?? [], (r) => Number(r.cost)), [overview.data]);
  const t = overview.data?.totals;

  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Claude Code usage from traces</h2>
        {candidates.length > 1 && (
          <select value={projectId} onChange={(e) => setChosen(e.target.value)}>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {projects.isLoading ? (
        <Loading />
      ) : !projectId ? (
        <div className="card">
          <Empty>
            No project named &ldquo;Claude Code&rdquo; yet. <Link className="link" to="/projects">Create one</Link> and
            point Claude Code&apos;s OTLP traces exporter at it.
          </Empty>
        </div>
      ) : (
        <>
          <div className="tiles">
            <Tile label="Cost (list price)" value={t ? fmtUsd(t.cost) : "…"} />
            <Tile label="Tokens" value={t ? fmtNum(t.total_tokens) : "…"} sub={t ? `${fmtNum(t.cache_read_tokens)} cache read` : ""} />
            <Tile label="LLM requests" value={t ? fmtNum(t.generations) : "…"} />
            <Tile label="Users" value={users.data ? fmtNum(users.data.data.length) : "…"} />
          </div>
          <div className="grid grid-2">
            <div className="card">
              <h2>Cost by model</h2>
              {overview.isLoading ? (
                <Loading />
              ) : overview.error ? (
                <ErrorBox error={overview.error} />
              ) : (
                <StackedBars points={chart.points} keys={chart.keys} bucket={range.bucket} format="usd" />
              )}
            </div>
            <div className="card">
              <h2>By user</h2>
              {users.error ? <ErrorBox error={users.error} /> : <TopTable rows={users.data?.data} label="User" showGenerations />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
