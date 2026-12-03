import { useState } from "react";
import { Badge } from "../catalyst/badge";
import { Button } from "../catalyst/button";

type Message = { role?: string; content?: unknown; [k: string]: unknown };

function parse(text: string | null): unknown {
  if (text === null) return null;
  const t = text.trim();
  if (t.startsWith("{") || t.startsWith("[") || t.startsWith('"')) {
    try {
      return JSON.parse(t);
    } catch {
      return text;
    }
  }
  return text;
}

function asMessages(v: unknown): Message[] | null {
  const list = Array.isArray(v) ? v : v && typeof v === "object" && Array.isArray((v as { messages?: unknown }).messages) ? (v as { messages: unknown[] }).messages : null;
  if (!list || list.length === 0) return null;
  return list.every((m) => m && typeof m === "object" && "role" in (m as object)) ? (list as Message[]) : null;
}

const ROLE_COLOR: Record<string, React.ComponentProps<typeof Badge>["color"]> = {
  system: "zinc",
  user: "blue",
  assistant: "orange",
  tool: "sky",
};

function Part({ part }: { part: unknown }) {
  if (typeof part === "string") return <p className="whitespace-pre-wrap">{part}</p>;
  if (part && typeof part === "object") {
    const p = part as Record<string, unknown>;
    if (p.type === "text" && typeof p.text === "string") return <p className="whitespace-pre-wrap">{p.text}</p>;
    if (p.type === "tool_use" || p.type === "tool-call" || p.type === "function") {
      return (
        <div className="rounded-md bg-sky-500/10 p-2">
          <div className="mb-1 text-xs font-medium text-sky-700 dark:text-sky-400">Tool call · {String(p.name ?? p.toolName ?? "")}</div>
          <Json value={p.input ?? p.args ?? p.arguments ?? p} />
        </div>
      );
    }
    if (p.type === "tool_result" || p.type === "tool-result") {
      return (
        <div className="rounded-md bg-zinc-950/5 p-2 dark:bg-white/5">
          <div className="mb-1 text-xs font-medium text-zinc-500">Tool result</div>
          {Array.isArray(p.content) ? (p.content as unknown[]).map((c, i) => <Part key={i} part={c} />) : <Part part={p.content ?? p.output} />}
        </div>
      );
    }
  }
  return <Json value={part} />;
}

function Json({ value }: { value: unknown }) {
  return (
    <pre className="overflow-x-auto font-mono text-xs/5 whitespace-pre-wrap text-zinc-800 dark:text-zinc-200">
      {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
    </pre>
  );
}

const COLLAPSE_AT = 12;

export function IOView({ label, text, truncated }: { label: string; text: string | null; truncated?: boolean }) {
  const [raw, setRaw] = useState(false);
  const [all, setAll] = useState(false);
  if (text === null || text === "") return null;
  const value = parse(text);
  const messages = asMessages(value);
  const shown = messages && !all && messages.length > COLLAPSE_AT ? messages.slice(-COLLAPSE_AT) : messages;

  return (
    <section className="rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
      <div className="flex items-center justify-between border-b border-zinc-950/5 px-3 py-1.5 dark:border-white/5">
        <span className="text-sm/6 font-medium">{label}</span>
        <div className="flex items-center gap-1">
          {truncated ? <Badge color="amber">truncated</Badge> : null}
          {messages ? (
            <Button plain onClick={() => setRaw(!raw)}>
              {raw ? "Formatted" : "JSON"}
            </Button>
          ) : null}
        </div>
      </div>
      <div className="max-h-[36rem] overflow-y-auto p-3 text-sm/6">
        {messages && !raw ? (
          <div className="space-y-3">
            {messages.length > (shown?.length ?? 0) ? (
              <Button plain onClick={() => setAll(true)}>
                Show {messages.length - (shown?.length ?? 0)} earlier messages
              </Button>
            ) : null}
            {shown!.map((m, i) => (
              <div key={i} className="space-y-1.5">
                <Badge color={ROLE_COLOR[String(m.role)] ?? "zinc"}>{String(m.role)}</Badge>
                <div className="space-y-2 pl-1">
                  {Array.isArray(m.content) ? (
                    (m.content as unknown[]).map((c, j) => <Part key={j} part={c} />)
                  ) : m.content !== undefined ? (
                    <Part part={m.content} />
                  ) : (
                    <Json value={m} />
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : typeof value === "string" ? (
          <p className="whitespace-pre-wrap">{value}</p>
        ) : (
          <Json value={value} />
        )}
      </div>
    </section>
  );
}
