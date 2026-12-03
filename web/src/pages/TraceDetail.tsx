import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { api, parseJsonSafe, type ObservationLight } from "../api";
import { IOView } from "../components/IOView";
import { useProjectNames } from "../components/ProjectSelect";
import { ErrorBox, Loading, Tile, TypeBadge } from "../components/ui";
import { fmtDuration, fmtNum, fmtTime, fmtUsd, shortId } from "../format";

interface Node {
  obs: ObservationLight;
  children: Node[];
  depth: number;
}

function buildTree(observations: ObservationLight[]): Node[] {
  const byId = new Map<string, Node>();
  for (const o of observations) byId.set(o.span_id, { obs: o, children: [], depth: 0 });
  const roots: Node[] = [];
  for (const node of byId.values()) {
    const parent = node.obs.parent_span_id ? byId.get(node.obs.parent_span_id) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (nodes: Node[], depth: number) => {
    nodes.sort((a, b) => a.obs.start_ms - b.obs.start_ms);
    for (const n of nodes) {
      n.depth = depth;
      sort(n.children, depth + 1);
    }
  };
  sort(roots, 0);
  return roots;
}

function flatten(nodes: Node[], collapsed: Set<string>, out: Node[] = []): Node[] {
  for (const n of nodes) {
    out.push(n);
    if (!collapsed.has(n.obs.span_id)) flatten(n.children, collapsed, out);
  }
  return out;
}

export function TraceDetailPage() {
  const { projectId = "", traceId = "" } = useParams();
  const projectNames = useProjectNames();
  const [selected, setSelected] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const q = useQuery({ queryKey: ["trace", projectId, traceId], queryFn: () => api.trace(projectId, traceId) });
  const observations = q.data?.observations ?? [];
  const tree = useMemo(() => buildTree(observations), [observations]);
  const rows = useMemo(() => flatten(tree, collapsed), [tree, collapsed]);

  const bounds = useMemo(() => {
    let start = Infinity;
    let end = 0;
    for (const o of observations) {
      start = Math.min(start, o.start_ms);
      end = Math.max(end, o.end_ms ?? o.start_ms);
    }
    return { start, span: Math.max(end - start, 1) };
  }, [observations]);

  const selectedId = selected ?? q.data?.trace?.root_span_id ?? rows[0]?.obs.span_id ?? null;

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const trace = q.data?.trace;

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <div className="page-head">
        <div>
          <div className="muted" style={{ fontSize: 12 }}>
            <Link className="link" to={`/traces?projectId=${encodeURIComponent(projectId)}`}>
              {projectNames.get(projectId) ?? projectId}
            </Link>{" "}
            / trace <span className="mono">{traceId}</span>
          </div>
          <h1>{trace?.name ?? shortId(traceId, 16)}</h1>
        </div>
        <div className="row muted">
          {trace?.user_id && (
            <Link className="link" to={`/traces?userId=${encodeURIComponent(trace.user_id)}`}>
              user: {trace.user_id}
            </Link>
          )}
          {trace?.session_id && (
            <Link className="link" to={`/traces?sessionId=${encodeURIComponent(trace.session_id)}`}>
              session: {shortId(trace.session_id, 14)}
            </Link>
          )}
          {parseJsonSafe<string[]>(trace?.tags, []).map((t) => (
            <span className="chip" key={t}>
              {t}
            </span>
          ))}
        </div>
      </div>

      {trace && (
        <div className="tiles">
          <Tile label="Cost" value={fmtUsd(trace.total_cost)} />
          <Tile label="Tokens" value={fmtNum(trace.total_tokens)} />
          <Tile label="LLM calls" value={fmtNum(trace.generation_count)} sub={`${fmtNum(trace.observation_count)} observations`} />
          <Tile label="Latency" value={fmtDuration(trace.end_ms - trace.start_ms)} sub={fmtTime(trace.start_ms)} />
          <Tile label="Errors" value={fmtNum(trace.error_count)} sub={trace.environment ?? ""} />
        </div>
      )}

      <div className="trace-layout">
        <div className="card">
          <h2>
            Observations <span className="muted">{observations.length}</span>
          </h2>
          <div className="tree">
            {rows.map(({ obs, children, depth }) => {
              const left = ((obs.start_ms - bounds.start) / bounds.span) * 100;
              const width = (((obs.end_ms ?? obs.start_ms) - obs.start_ms) / bounds.span) * 100;
              const err = obs.level === "ERROR";
              return (
                <div
                  key={obs.span_id}
                  className={`tree-row ${obs.span_id === selectedId ? "selected" : ""}`}
                  onClick={() => setSelected(obs.span_id)}
                >
                  <div className="tree-label" style={{ paddingLeft: Math.min(depth, 12) * 14 }}>
                    <span
                      className="toggle"
                      onClick={(e) => {
                        if (children.length === 0) return;
                        e.stopPropagation();
                        toggle(obs.span_id);
                      }}
                    >
                      {children.length > 0 ? (collapsed.has(obs.span_id) ? "▶" : "▼") : ""}
                    </span>
                    <TypeBadge type={obs.type} />
                    <span className="name" title={obs.name}>
                      {obs.name}
                    </span>
                    {err && <span className="badge err">error</span>}
                    <span className="tree-meta">
                      {fmtDuration(obs.end_ms !== null ? obs.end_ms - obs.start_ms : null)}
                      {obs.total_tokens > 0 && ` · ${fmtNum(obs.total_tokens)} tok`}
                      {obs.total_cost > 0 && ` · ${fmtUsd(obs.total_cost)}`}
                    </span>
                  </div>
                  <div className="bar-track">
                    <div
                      className={`bar t-${obs.type} ${err ? "err" : ""}`}
                      style={{ left: `${Math.min(left, 99.5)}%`, width: `${Math.max(width, 0.3)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="card detail">
          {selectedId ? <ObservationDetail projectId={projectId} spanId={selectedId} /> : <div className="muted">Select an observation.</div>}
        </div>
      </div>
    </>
  );
}

function NumberTable({ title, data, money }: { title: string; data: Record<string, number>; money?: boolean }) {
  const entries = Object.entries(data).filter(([, v]) => typeof v === "number");
  if (entries.length === 0) return null;
  return (
    <section>
      <h3>{title}</h3>
      <table>
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k}>
              <td className="mono">{k}</td>
              <td className="num">{money ? fmtUsd(v) : fmtNum(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ObservationDetail({ projectId, spanId }: { projectId: string; spanId: string }) {
  const [showMeta, setShowMeta] = useState(false);
  const q = useQuery({
    queryKey: ["observation", projectId, spanId],
    queryFn: () => api.observation(projectId, spanId),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const o = q.data!;
  const usage = parseJsonSafe<Record<string, number>>(o.usage, {});
  const cost = parseJsonSafe<Record<string, number>>(o.cost, {});
  const params = parseJsonSafe<Record<string, unknown> | null>(o.model_parameters, null);
  const metadata = parseJsonSafe<Record<string, unknown>>(o.metadata, {});

  return (
    <>
      <h2>
        <span className="row" style={{ gap: 6, minWidth: 0 }}>
          <TypeBadge type={o.type} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{o.name}</span>
        </span>
        {o.level === "ERROR" && <span className="badge err">error</span>}
      </h2>
      <section>
        <dl className="kv">
          <dt>Start</dt>
          <dd>{fmtTime(o.start_ms)}</dd>
          <dt>Duration</dt>
          <dd>
            {fmtDuration(o.end_ms !== null ? o.end_ms - o.start_ms : null)}
            {o.completion_start_ms !== null && (
              <span className="muted"> · first token {fmtDuration(o.completion_start_ms - o.start_ms)}</span>
            )}
          </dd>
          {o.model && (
            <>
              <dt>Model</dt>
              <dd>
                {o.model}
                {o.pricing_tier && <span className="muted"> · {o.pricing_tier}</span>}
              </dd>
            </>
          )}
          {o.total_tokens > 0 && (
            <>
              <dt>Tokens</dt>
              <dd className="mono">{fmtNum(o.total_tokens)}</dd>
            </>
          )}
          {(o.total_cost > 0 || o.cost_source) && (
            <>
              <dt>Cost</dt>
              <dd>
                {fmtUsd(o.total_cost)} {o.cost_source && <span className="muted">({o.cost_source})</span>}
              </dd>
            </>
          )}
          {o.service_name && (
            <>
              <dt>Service</dt>
              <dd>{o.service_name}</dd>
            </>
          )}
          <dt>Span id</dt>
          <dd className="mono">{o.span_id}</dd>
        </dl>
      </section>
      {o.status_message && (
        <section>
          <h3>Status</h3>
          <pre className="code">{o.status_message}</pre>
        </section>
      )}
      <section>
        <h3>Input</h3>
        <IOView text={o.input} chars={o.input_chars} />
      </section>
      <section>
        <h3>Output</h3>
        <IOView text={o.output} chars={o.output_chars} />
      </section>
      <div className="grid grid-2">
        <NumberTable title="Usage" data={usage} />
        <NumberTable title="Cost (USD)" data={cost} money />
      </div>
      {params && Object.keys(params).length > 0 && (
        <section>
          <h3>Model parameters</h3>
          <pre className="code">{JSON.stringify(params, null, 2)}</pre>
        </section>
      )}
      <section>
        <h3>
          <button className="small" onClick={() => setShowMeta((s) => !s)}>
            {showMeta ? "Hide" : "Show"} metadata ({Object.keys(metadata).length})
          </button>
        </h3>
        {showMeta && <pre className="code">{JSON.stringify(metadata, null, 2)}</pre>}
      </section>
    </>
  );
}
