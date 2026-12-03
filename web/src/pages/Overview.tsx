import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { StackedArea, StackedBars, pivot } from "../components/charts";
import {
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
import { fmtNum, fmtUsd } from "../format";

export function OverviewPage() {
  const [rangeId, setRangeId] = useStoredState<RangeId>("overview.range", "7d");
  const [groupBy, setGroupBy] = useStoredState<"project" | "model">("overview.groupBy", "project");
  const range = useMemo(() => rangeFor(rangeId), [rangeId]);

  const overview = useQuery({
    queryKey: ["overview", range.from, range.to, range.bucket, groupBy],
    queryFn: () => api.overview({ from: range.from, to: range.to, bucket: range.bucket, groupBy }),
  });
  const top = (dim: string) => ({
    queryKey: ["top", dim, range.from, range.to],
    queryFn: () => api.top({ from: range.from, to: range.to, dim, limit: 15 }),
  });
  const users = useQuery(top("user"));
  const names = useQuery(top("name"));
  const services = useQuery(top("service"));

  const projectNames = useMemo(
    () => new Map((overview.data?.projects ?? []).map((p) => [p.id, p.name])),
    [overview.data],
  );

  const costChart = useMemo(() => pivot(overview.data?.series ?? [], (r) => Number(r.cost)), [overview.data]);
  const tokenChart = useMemo(() => {
    const byBucket = new Map<number, Record<string, number>>();
    for (const r of overview.data?.series ?? []) {
      const p = byBucket.get(r.bucket) ?? { bucket: r.bucket, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      p.input! += Number(r.input_tokens) + Number(r.other_tokens ?? 0);
      p.output! += Number(r.output_tokens) + Number(r.reasoning_tokens ?? 0);
      p.cacheRead! += Number(r.cache_read_tokens);
      p.cacheWrite! += Number(r.cache_write_tokens);
      byBucket.set(r.bucket, p);
    }
    return [...byBucket.values()].sort((a, b) => a.bucket! - b.bucket!) as { bucket: number; [k: string]: number }[];
  }, [overview.data]);

  const t = overview.data?.totals;

  return (
    <>
      <div className="page-head">
        <h1>Overview</h1>
        <RangePicker value={rangeId} onChange={setRangeId} />
      </div>

      {overview.error ? <ErrorBox error={overview.error} /> : null}

      <div className="tiles">
        <Tile label="Cost" value={t ? fmtUsd(t.cost) : "…"} sub={t ? `${fmtNum(t.generations)} LLM calls` : ""} />
        <Tile
          label="Tokens"
          value={t ? fmtNum(t.total_tokens) : "…"}
          sub={t ? `${fmtNum(t.cache_read_tokens)} cache read` : ""}
        />
        <Tile label="LLM calls" value={t ? fmtNum(t.generations) : "…"} />
        <Tile label="Observations" value={t ? fmtNum(t.observations) : "…"} />
        <Tile
          label="Errors"
          value={t ? fmtNum(t.errors) : "…"}
          sub={t && t.observations > 0 ? `${((t.errors / t.observations) * 100).toFixed(2)}% of observations` : ""}
        />
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <h2>
            Cost per {range.bucket}
            <Segmented
              value={groupBy}
              options={[
                { value: "project", label: "By project" },
                { value: "model", label: "By model" },
              ]}
              onChange={setGroupBy}
            />
          </h2>
          {overview.isLoading ? (
            <Loading />
          ) : (
            <StackedBars
              points={costChart.points}
              keys={costChart.keys}
              bucket={range.bucket}
              format="usd"
              labelFor={(k) => (groupBy === "project" ? (projectNames.get(k) ?? k) : k)}
            />
          )}
        </div>
        <div className="card">
          <h2>Tokens per {range.bucket}</h2>
          {overview.isLoading ? (
            <Loading />
          ) : (
            <StackedArea
              points={tokenChart}
              bucket={range.bucket}
              keys={[
                { key: "input", label: "Input" },
                { key: "output", label: "Output" },
                { key: "cacheRead", label: "Cache read" },
                { key: "cacheWrite", label: "Cache write" },
              ]}
            />
          )}
        </div>
      </div>

      <div className="grid grid-3">
        <div className="card">
          <h2>Top users</h2>
          {users.error ? <ErrorBox error={users.error} /> : <TopTable rows={users.data?.data} label="User" showGenerations />}
        </div>
        <div className="card">
          <h2>Top tools &amp; calls</h2>
          {names.error ? (
            <ErrorBox error={names.error} />
          ) : (
            <TopTable
              rows={names.data?.data}
              label="Name"
              render={(v) => {
                const i = v.indexOf(":");
                return i > 0 ? (
                  <>
                    <span className={`badge t-${v.slice(0, i)}`}>{v.slice(0, i).toLowerCase()}</span> {v.slice(i + 1)}
                  </>
                ) : (
                  v
                );
              }}
            />
          )}
        </div>
        <div className="card">
          <h2>Top services</h2>
          {services.error ? (
            <ErrorBox error={services.error} />
          ) : (
            <TopTable rows={services.data?.data} label="Service" showGenerations />
          )}
        </div>
      </div>
    </>
  );
}
