import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { ProjectSelect, useProjectNames } from "../components/ProjectSelect";
import { Empty, ErrorBox, Loading, Segmented, TypeBadge } from "../components/ui";
import { fmtRelative, fmtTime, fmtUsd, shortId } from "../format";

/** Turns the «match» markers from FTS snippets into <mark> elements. */
function highlight(snippet: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /«([^»]*)»/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(snippet))) {
    if (m.index > last) out.push(snippet.slice(last, m.index));
    out.push(<mark key={i++}>{m[1]}</mark>);
    last = m.index + m[0].length;
  }
  if (last < snippet.length) out.push(snippet.slice(last));
  return out;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const mode = (params.get("mode") === "semantic" ? "semantic" : "keyword") as "keyword" | "semantic";
  const projectId = params.get("projectId") ?? "";
  const [draft, setDraft] = useState(q);
  const projectNames = useProjectNames();

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const results = useQuery({
    queryKey: ["search", q, mode, projectId],
    queryFn: () => api.search({ q, mode, projectId: projectId || undefined }),
    enabled: q.trim().length > 0,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    set({ q: draft.trim() });
  };

  return (
    <>
      <div className="page-head">
        <h1>Search</h1>
      </div>
      <form className="row" onSubmit={submit} style={{ marginBottom: 16 }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={mode === "semantic" ? "Describe what you're looking for…" : "Words in prompts, outputs, errors…"}
          style={{ flex: "1 1 260px" }}
          autoFocus
        />
        <Segmented
          value={mode}
          options={[
            { value: "keyword", label: "Keyword" },
            { value: "semantic", label: "Semantic" },
          ]}
          onChange={(v) => set({ mode: v === "semantic" ? "semantic" : "" })}
        />
        <ProjectSelect value={projectId} onChange={(v) => set({ projectId: v })} />
        <button className="primary" type="submit" disabled={!draft.trim()}>
          Search
        </button>
      </form>

      <div className="card">
        {!q ? (
          <Empty>
            Keyword search covers recent LLM calls, tools and errors. Semantic search finds LLM calls by meaning.
          </Empty>
        ) : results.isLoading ? (
          <Loading />
        ) : results.error ? (
          <ErrorBox error={results.error} />
        ) : results.data?.error ? (
          <ErrorBox error={results.data.error} />
        ) : (results.data?.data.length ?? 0) === 0 ? (
          <Empty>No matches.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Project</th>
                  <th>Observation</th>
                  <th>{mode === "semantic" ? "Score" : "Match"}</th>
                  <th className="num">Cost</th>
                </tr>
              </thead>
              <tbody>
                {results.data!.data.map((r) => (
                  <tr key={`${r.project_id}:${r.span_id}`}>
                    <td title={fmtTime(r.start_ms)} style={{ whiteSpace: "nowrap" }}>
                      {fmtRelative(r.start_ms)}
                    </td>
                    <td className="truncate">{projectNames.get(r.project_id) ?? shortId(r.project_id)}</td>
                    <td>
                      <Link
                        className="link"
                        to={`/projects/${encodeURIComponent(r.project_id)}/traces/${encodeURIComponent(r.trace_id)}`}
                      >
                        <TypeBadge type={r.type} /> {r.name}
                      </Link>
                      {r.model && <span className="chip" style={{ marginLeft: 6 }}>{r.model}</span>}
                      {r.level === "ERROR" && <span className="badge err">error</span>}
                    </td>
                    <td style={{ maxWidth: 560 }}>
                      {mode === "semantic" ? (
                        <span className="mono">{(r.score ?? 0).toFixed(3)}</span>
                      ) : (
                        <span className="muted">{highlight(r.snippet ?? "")}</span>
                      )}
                    </td>
                    <td className="num">{fmtUsd(r.total_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
