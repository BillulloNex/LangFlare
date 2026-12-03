import { CheckIcon, ClipboardDocumentIcon } from "@heroicons/react/16/solid";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "../catalyst/badge";
import { Button } from "../catalyst/button";
import { Divider } from "../catalyst/divider";
import { Select } from "../catalyst/select";
import { Text } from "../catalyst/text";

export function Stat({ title, value, detail }: { title: string; value: string; detail?: React.ReactNode }) {
  return (
    <div>
      <Divider />
      <div className="mt-6 text-lg/6 font-medium sm:text-sm/6">{title}</div>
      <div className="mt-3 text-3xl/8 font-semibold sm:text-2xl/8">{value}</div>
      {detail ? <div className="mt-3 text-sm/6 text-zinc-500 sm:text-xs/6 dark:text-zinc-400">{detail}</div> : null}
    </div>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return <Text className="py-10 text-center">{label}</Text>;
}

export function ErrorState({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div className="my-6 rounded-lg bg-red-500/10 px-4 py-3 text-sm/6 text-red-700 dark:text-red-400">{message}</div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="my-6 rounded-lg border border-dashed border-zinc-950/10 px-6 py-10 text-center dark:border-white/10">
      <div className="text-sm/6 font-medium">{title}</div>
      {children ? <div className="mt-1 text-sm/6 text-zinc-500 dark:text-zinc-400">{children}</div> : null}
    </div>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      plain
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <CheckIcon /> : <ClipboardDocumentIcon />}
      {copied ? "Copied" : label}
    </Button>
  );
}

export function CodeBlock({ code }: { code: string }) {
  return (
    <div className="relative rounded-lg bg-zinc-950/5 dark:bg-white/5">
      <div className="absolute top-1 right-1">
        <CopyButton value={code} />
      </div>
      <pre className="overflow-x-auto p-4 pr-24 font-mono text-xs/5 text-zinc-800 dark:text-zinc-200">{code}</pre>
    </div>
  );
}

const TYPE_COLORS: Record<string, React.ComponentProps<typeof Badge>["color"]> = {
  GENERATION: "orange",
  AGENT: "violet",
  TOOL: "sky",
  SPAN: "zinc",
  EVENT: "zinc",
  CHAIN: "teal",
  RETRIEVER: "emerald",
  EMBEDDING: "pink",
  EVALUATOR: "lime",
  GUARDRAIL: "amber",
};

export function TypeBadge({ type }: { type: string }) {
  return <Badge color={TYPE_COLORS[type] ?? "zinc"}>{type.charAt(0) + type.slice(1).toLowerCase()}</Badge>;
}

export function LevelBadge({ level }: { level: string }) {
  if (level === "ERROR") return <Badge color="red">Error</Badge>;
  if (level === "WARNING") return <Badge color="amber">Warning</Badge>;
  return null;
}

// ------------------------------------------------------------------ time range (kept in the URL)

export const RANGES = {
  "24h": { label: "Past 24 hours", ms: 86_400_000, bucket: "hour" as const },
  "7d": { label: "Past 7 days", ms: 7 * 86_400_000, bucket: "day" as const },
  "30d": { label: "Past 30 days", ms: 30 * 86_400_000, bucket: "day" as const },
  "90d": { label: "Past 90 days", ms: 90 * 86_400_000, bucket: "day" as const },
};
export type RangeKey = keyof typeof RANGES;

export function useRange(defaultKey: RangeKey = "7d") {
  const [params, setParams] = useSearchParams();
  const raw = params.get("range");
  const key: RangeKey = raw && raw in RANGES ? (raw as RangeKey) : defaultKey;
  const range = RANGES[key];
  // Round "now" to the minute so the query key is stable across renders.
  const to = Math.ceil(Date.now() / 60_000) * 60_000;
  return {
    key,
    from: to - range.ms,
    to,
    bucket: range.bucket,
    setKey: (k: RangeKey) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("range", k);
          return next;
        },
        { replace: true },
      ),
  };
}

export function RangeSelect({ value, onChange }: { value: RangeKey; onChange: (k: RangeKey) => void }) {
  return (
    <Select aria-label="Time range" value={value} onChange={(e) => onChange(e.target.value as RangeKey)}>
      {Object.entries(RANGES).map(([k, r]) => (
        <option key={k} value={k}>
          {r.label}
        </option>
      ))}
    </Select>
  );
}
