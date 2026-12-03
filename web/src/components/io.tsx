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
  let list: unknown[] | null = null;
  if (Array.isArray(v)) list = v;
  else if (v && typeof v === "object" && Array.isArray((v as { messages?: unknown }).messages)) {
    list = (v as { messages: unknown[] }).messages;
  } else if (v && typeof v === "object" && "role" in (v as object)) list = [v]; // a single message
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

/** OpenAI-style `tool_calls` ({ function: { name, arguments } }) and plain { name, input } calls. */
function ToolCalls({ calls }: { calls: unknown[] }) {
  return (
    <>
      {calls.map((c, i) => {
        const call = (c ?? {}) as Record<string, unknown>;
        const fn = (call.function ?? {}) as Record<string, unknown>;
        const name = String(fn.name ?? call.name ?? "");
        let args: unknown = fn.arguments ?? call.arguments ?? call.input ?? call.args;
        if (typeof args === "string") {
          try {
            args = JSON.parse(args);
          } catch {
            // keep the raw string
          }
        }
        return (
          <div key={i} className="rounded-md bg-sky-500/10 p-2">
            <div className="mb-1 text-xs font-medium text-sky-700 dark:text-sky-400">Tool call · {name}</div>
            {args !== undefined && args !== null && !(typeof args === "object" && Object.keys(args as object).length === 0) ? (
              <Json value={args} />
            ) : null}
          </div>
        );
      })}
    </>
  );
}

/** Reasoning blocks: [{ type: "thinking", content | thinking | text }] or a string. */
function Thinking({ value }: { value: unknown }) {
  const items = Array.isArray(value) ? value : [value];
  const text = items
    .map((t) =>
      typeof t === "string" ? t : String((t as Record<string, unknown>)?.content ?? (t as Record<string, unknown>)?.thinking ?? (t as Record<string, unknown>)?.text ?? ""),
    )
    .filter(Boolean)
    .join("\n\n");
  if (!text) return null;
  return (
    <details className="rounded-md bg-zinc-950/[2.5%] p-2 dark:bg-white/5">
      <summary className="cursor-pointer text-xs font-medium text-zinc-500">Thinking</summary>
      <p className="mt-2 text-sm/6 whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">{text}</p>
    </details>
  );
}

function MessageBody({ m }: { m: Message }) {
  const known = new Set(["role", "content", "tool_calls", "tool_results", "thinking", "reasoning", "name", "tool_call_id", "id"]);
  const results = Array.isArray(m.tool_results) ? (m.tool_results as Record<string, unknown>[]) : [];
  const extra = Object.fromEntries(Object.entries(m).filter(([k]) => !known.has(k)));
  return (
    <div className="space-y-2 pl-1">
      {m.thinking !== undefined || m.reasoning !== undefined ? <Thinking value={m.thinking ?? m.reasoning} /> : null}
      {Array.isArray(m.content) ? (
        (m.content as unknown[]).map((c, j) => <Part key={j} part={c} />)
      ) : m.content !== undefined && m.content !== null && m.content !== "" ? (
        <Part part={m.content} />
      ) : null}
      {Array.isArray(m.tool_calls) ? <ToolCalls calls={m.tool_calls} /> : null}
      {results.map((r, i) => (
        <div key={i} className="rounded-md bg-zinc-950/5 p-2 dark:bg-white/5">
          <div className="mb-1 text-xs font-medium text-zinc-500">
            Tool result{r.tool_name || r.name ? ` · ${String(r.tool_name ?? r.name)}` : ""}
            {r.is_error ? " · error" : ""}
          </div>
          <Part part={r.content ?? r.output ?? r.result ?? ""} />
        </div>
      ))}
      {Object.keys(extra).length > 0 ? <Json value={extra} /> : null}
    </div>
  );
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
                <MessageBody m={m} />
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
