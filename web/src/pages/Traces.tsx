import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, parseJsonSafe } from "../api";
import { ProjectSelect, useProjectNames } from "../components/ProjectSelect";
import { Empty, ErrorBox, Loading } from "../components/ui";
import { fmtDuration, fmtNum, fmtRelative, fmtTime, fmtUsd, shortId } from "../format";

function useDebounced<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function TracesPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const projectNames = useProjectNames();
  const projectId = params.get("projectId") ?? "";
  const errorsOnly = params.get("errorsOnly") === "true";
  const [userId, setUserId] = useState(params.get("userId") ?? "");
  const [sessionId, setSessionId] = useState(params.get("sessionId") ?? "");
  const user = useDebounced(userId.trim());
  const session = useDebounced(sessionId.trim());

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const next = new URLSearchParams(params);
    for (const [k, v] of [
      ["userId", user],
      ["sessionId", session],
    ] as const) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, session]);

  const q = useInfiniteQuery({
    queryKey: ["traces", projectId, errorsOnly, user, session],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) =>
      api.traces({
        projectId: projectId || undefined,
        errorsOnly,
        userId: user || undefined,
        sessionId: session || undefined,
        before: pageParam,
        limit: 50,
      }),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });

  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <>
      <div className="page-head">
        <h1>Traces</h1>
        <div className="row">
          <ProjectSelect value={projectId} onChange={(v) => setParam("projectId", v)} />
          <input placeholder="User id" value={userId} onChange={(e) => setUserId(e.target.value)} style={{ width: 160 }} />
          <input
            placeholder="Session id"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            style={{ width: 160 }}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={errorsOnly}
              onChange={(e) => setParam("errorsOnly", e.target.checked ? "true" : "")}
            />
            Errors only
          </label>
        </div>
      </div>

      <div className="card">
        {q.isLoading ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} />
        ) : rows.length === 0 ? (
          <Empty>No traces match. Traces older than the hot window are only in the archive.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Project</th>
                  <th>Name</th>
                  <th>User</th>
                  <th>Session</th>
                  <th className="num">Obs.</th>
                  <th className="num">LLM calls</th>
                  <th className="num">Tokens</th>
                  <th className="num">Cost</th>
                  <th className="num">Latency</th>
                  <th>Models</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const models = parseJsonSafe<string[]>(t.models, []);
                  return (
                    <tr
                      key={`${t.project_id}:${t.trace_id}`}
                      className="clickable"
                      onClick={() =>
                        navigate(`/projects/${encodeURIComponent(t.project_id)}/traces/${encodeURIComponent(t.trace_id)}`)
                      }
                    >
                      <td title={fmtTime(t.start_ms)} style={{ whiteSpace: "nowrap" }}>
                        {fmtRelative(t.start_ms)}
                      </td>
                      <td className="truncate">{projectNames.get(t.project_id) ?? shortId(t.project_id)}</td>
                      <td className="truncate" title={t.name ?? ""}>
                        {t.name ?? <span className="muted">{shortId(t.trace_id, 12)}</span>}
                        {t.error_count > 0 && (
                          <>
                            {" "}
                            <span className="badge err">{t.error_count} err</span>
                          </>
                        )}
                      </td>
                      <td className="truncate" title={t.user_id ?? ""}>
                        {t.user_id ?? <span className="muted">–</span>}
                      </td>
                      <td className="truncate mono" title={t.session_id ?? ""}>
                        {t.session_id ? shortId(t.session_id, 10) : <span className="muted">–</span>}
                      </td>
                      <td className="num">{fmtNum(t.observation_count)}</td>
                      <td className="num">{fmtNum(t.generation_count)}</td>
                      <td className="num">{fmtNum(t.total_tokens)}</td>
                      <td className="num">{fmtUsd(t.total_cost)}</td>
                      <td className="num">{fmtDuration(t.end_ms - t.start_ms)}</td>
                      <td className="truncate" title={models.join(", ")}>
                        {models.slice(0, 2).map((m) => (
                          <span className="chip" key={m}>
                            {m}
                          </span>
                        ))}
                        {models.length > 2 && <span className="muted">+{models.length - 2}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {q.hasNextPage && (
          <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
            <button onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
              {q.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
