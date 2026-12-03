import { useEffect, useState, type ReactNode } from "react";
import { fmtNum, fmtUsd } from "../format";

export const RANGES = [
  { id: "24h", label: "24h", ms: 86_400_000, bucket: "hour" as const },
  { id: "7d", label: "7d", ms: 7 * 86_400_000, bucket: "day" as const },
  { id: "30d", label: "30d", ms: 30 * 86_400_000, bucket: "day" as const },
  { id: "90d", label: "90d", ms: 90 * 86_400_000, bucket: "day" as const },
];

export type RangeId = (typeof RANGES)[number]["id"];

/** Stable range: `to` is rounded to the minute so query keys don't change every render. */
export function rangeFor(id: RangeId): { from: number; to: number; bucket: "hour" | "day" } {
  const r = RANGES.find((x) => x.id === id) ?? RANGES[1]!;
  const to = Math.ceil(Date.now() / 60_000) * 60_000;
  return { from: to - r.ms, to, bucket: r.bucket };
}

export function useStoredState<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      return (localStorage.getItem(`lf:${key}`) as T | null) ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(`lf:${key}`, value);
    } catch {
      // ignore
    }
  }, [key, value]);
  return [value, setValue];
}

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="group">
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={o.value === props.value ? "on" : ""}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function RangePicker(props: { value: RangeId; onChange: (v: RangeId) => void }) {
  return (
    <Segmented
      value={props.value}
      options={RANGES.map((r) => ({ value: r.id, label: r.label }))}
      onChange={props.onChange}
    />
  );
}

export function Tile(props: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="tile">
      <div className="label">{props.label}</div>
      <div className="value">{props.value}</div>
      {props.sub !== undefined && <div className="sub">{props.sub}</div>}
    </div>
  );
}

export function TypeBadge({ type }: { type: string }) {
  return <span className={`badge t-${type}`}>{type.toLowerCase()}</span>;
}

export function Loading() {
  return <div className="loading">Loading…</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  return <div className="error-box">{error instanceof Error ? error.message : String(error)}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export interface TopTableRow {
  value: string;
  observations: number;
  generations: number;
  errors: number;
  total_tokens: number;
  cost: number;
}

export function TopTable(props: {
  rows: TopTableRow[] | undefined;
  label: string;
  render?: (value: string) => ReactNode;
  showGenerations?: boolean;
}) {
  if (!props.rows) return <Loading />;
  if (props.rows.length === 0) return <Empty>No data in this range.</Empty>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{props.label}</th>
            <th className="num">{props.showGenerations ? "LLM calls" : "Count"}</th>
            <th className="num">Tokens</th>
            <th className="num">Cost</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r) => (
            <tr key={r.value}>
              <td className="truncate" title={r.value}>
                {props.render ? props.render(r.value) : r.value}
                {r.errors > 0 && (
                  <>
                    {" "}
                    <span className="badge err">{fmtNum(r.errors)} err</span>
                  </>
                )}
              </td>
              <td className="num">{fmtNum(props.showGenerations ? r.generations : r.observations)}</td>
              <td className="num">{fmtNum(r.total_tokens)}</td>
              <td className="num">{fmtUsd(r.cost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          // clipboard unavailable
        }
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}
