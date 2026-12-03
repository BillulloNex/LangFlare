import { useState } from "react";

function tryParse(text: string): unknown {
  const t = text.trim();
  if (!(t.startsWith("{") || t.startsWith("[") || t.startsWith('"'))) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

interface ChatMessage {
  role: string;
  content: unknown;
}

function isChat(v: unknown): v is ChatMessage[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((m) => m && typeof m === "object" && typeof (m as { role?: unknown }).role === "string")
  );
}

/** Pulls displayable text out of message content (string, content parts, nested parts). */
function contentText(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content.map((p) => {
      if (typeof p === "string") return p;
      if (p && typeof p === "object") {
        const o = p as Record<string, unknown>;
        if (typeof o.text === "string") return o.text;
        if (typeof o.content === "string") return o.content;
      }
      return null;
    });
    if (parts.every((p) => p !== null)) return parts.join("\n");
  }
  return null;
}

function Pretty({ value }: { value: unknown }) {
  return <pre className="code">{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre>;
}

/** Renders an input/output field: chat transcript, pretty JSON, or raw text. */
export function IOView({ text, chars }: { text: string | null; chars?: number }) {
  const [raw, setRaw] = useState(false);
  if (text === null || text === "") return <div className="muted">None</div>;
  const parsed = tryParse(text);
  const truncated = chars !== undefined && chars >= 1_000_000;

  let body;
  if (raw || parsed === undefined) body = <Pretty value={text} />;
  else if (isChat(parsed))
    body = (
      <div>
        {parsed.map((m, i) => {
          const t = contentText(m.content);
          const rest = Object.fromEntries(Object.entries(m).filter(([k]) => k !== "role" && k !== "content"));
          return (
            <div className="msg" key={i}>
              <div className={`msg-role ${m.role}`}>{m.role}</div>
              {t !== null ? (
                <div className="msg-body">{t}</div>
              ) : m.content !== undefined ? (
                <div className="msg-body">
                  <Pretty value={m.content} />
                </div>
              ) : null}
              {Object.keys(rest).length > 0 && (
                <div className="msg-body">
                  <Pretty value={rest} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  else body = <Pretty value={parsed} />;

  return (
    <div>
      <div className="row" style={{ justifyContent: "flex-end", marginBottom: 4 }}>
        {truncated && <span className="badge">truncated at 1M chars</span>}
        {parsed !== undefined && (
          <button className="small" onClick={() => setRaw((r) => !r)}>
            {raw ? "Formatted" : "Raw"}
          </button>
        )}
      </div>
      {body}
    </div>
  );
}
