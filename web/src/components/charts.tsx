import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtDay, fmtNum, fmtUsd, seriesColor } from "../format";
import { Empty } from "./ui";

export interface StackPoint {
  bucket: number;
  [key: string]: number;
}

/** Pivots long rows (bucket, key, value) into chart points with one column per key, top-N keys kept. */
export function pivot<R extends { bucket: number | string; key: string }>(
  rows: R[],
  value: (r: R) => number,
  maxKeys = 8,
  bucketToMs: (b: R["bucket"]) => number = (b) => Number(b),
): { points: StackPoint[]; keys: string[] } {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.key || "(none)", (totals.get(r.key || "(none)") ?? 0) + value(r));
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const keep = new Set(ranked.slice(0, maxKeys));
  const hasOther = ranked.length > maxKeys;
  const byBucket = new Map<number, StackPoint>();
  for (const r of rows) {
    const b = bucketToMs(r.bucket);
    const point = byBucket.get(b) ?? { bucket: b };
    const k0 = r.key || "(none)";
    const k = keep.has(k0) ? k0 : "Other";
    point[k] = (point[k] ?? 0) + value(r);
    byBucket.set(b, point);
  }
  const keys = ranked.slice(0, maxKeys);
  if (hasOther) keys.push("Other");
  const points = [...byBucket.values()].sort((a, b) => a.bucket - b.bucket);
  for (const p of points) for (const k of keys) p[k] ??= 0;
  return { points, keys };
}

const axisStyle = { fontSize: 11 };

export function StackedBars(props: {
  points: StackPoint[];
  keys: string[];
  labelFor?: (key: string) => string;
  bucket: "hour" | "day";
  format: "usd" | "num";
  height?: number;
}) {
  if (props.points.length === 0) return <Empty>No data in this range.</Empty>;
  const fmt = props.format === "usd" ? fmtUsd : fmtNum;
  const label = props.labelFor ?? ((k: string) => k);
  return (
    <ResponsiveContainer width="100%" height={props.height ?? 260}>
      <BarChart data={props.points} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis
          dataKey="bucket"
          tickFormatter={(v: number) => fmtDay(v, props.bucket)}
          tick={axisStyle}
          stroke="var(--border)"
          minTickGap={16}
        />
        <YAxis tickFormatter={(v: number) => fmt(v)} tick={axisStyle} stroke="var(--border)" width={56} />
        <Tooltip
          formatter={(v, name) => [fmt(Number(v)), label(String(name))]}
          labelFormatter={(v) => fmtDay(Number(v), props.bucket)}
          cursor={{ fill: "var(--surface-2)" }}
        />
        <Legend formatter={(v: string) => label(v)} wrapperStyle={{ fontSize: 12 }} />
        {props.keys.map((k, i) => (
          <Bar key={k} dataKey={k} stackId="a" fill={seriesColor(i)} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function StackedArea(props: {
  points: StackPoint[];
  keys: { key: string; label: string }[];
  bucket: "hour" | "day";
  height?: number;
}) {
  if (props.points.length === 0) return <Empty>No data in this range.</Empty>;
  const labels = new Map(props.keys.map((k) => [k.key, k.label]));
  return (
    <ResponsiveContainer width="100%" height={props.height ?? 260}>
      <AreaChart data={props.points} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis
          dataKey="bucket"
          tickFormatter={(v: number) => fmtDay(v, props.bucket)}
          tick={axisStyle}
          stroke="var(--border)"
          minTickGap={16}
        />
        <YAxis tickFormatter={(v: number) => fmtNum(v)} tick={axisStyle} stroke="var(--border)" width={56} />
        <Tooltip
          formatter={(v, name) => [fmtNum(Number(v)), labels.get(String(name)) ?? String(name)]}
          labelFormatter={(v) => fmtDay(Number(v), props.bucket)}
        />
        <Legend formatter={(v: string) => labels.get(v) ?? v} wrapperStyle={{ fontSize: 12 }} />
        {props.keys.map((k, i) => (
          <Area
            key={k.key}
            type="monotone"
            dataKey={k.key}
            stackId="a"
            stroke={seriesColor(i)}
            fill={seriesColor(i)}
            fillOpacity={0.35}
            isAnimationActive={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
