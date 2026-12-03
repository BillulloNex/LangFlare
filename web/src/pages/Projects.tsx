import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type NewKeys, type Project } from "../api";
import { useProjects } from "../components/ProjectSelect";
import { CopyButton, Empty, ErrorBox, Loading } from "../components/ui";
import { fmtBytes, fmtNum, fmtRelative, fmtTime } from "../format";

function snippets(keys: NewKeys) {
  const origin = window.location.origin;
  const endpoint = `${origin}/api/public/otel/v1/traces`;
  const basic = btoa(`${keys.publicKey}:${keys.secretKey}`);
  return [
    {
      title: "Langfuse SDKs (Python / JS)",
      text: `LANGFUSE_PUBLIC_KEY=${keys.publicKey}\nLANGFUSE_SECRET_KEY=${keys.secretKey}\nLANGFUSE_HOST=${origin}`,
    },
    {
      title: "Any OpenTelemetry exporter",
      text: `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=${endpoint}\nOTEL_EXPORTER_OTLP_TRACES_HEADERS=Authorization=Basic ${basic}`,
    },
    {
      title: "Claude Code (env in ~/.claude/settings.json)",
      text: JSON.stringify(
        {
          env: {
            CLAUDE_CODE_ENABLE_TELEMETRY: "1",
            OTEL_TRACES_EXPORTER: "otlp",
            OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
            OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: endpoint,
            OTEL_EXPORTER_OTLP_TRACES_HEADERS: `Authorization=Basic ${basic}`,
          },
        },
        null,
        2,
      ),
    },
  ];
}

function NewKeyBox({ keys, title, onClose }: { keys: NewKeys; title: string; onClose: () => void }) {
  return (
    <div className="secret-box">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>{title}</strong>
        <button className="small" onClick={onClose}>
          Done
        </button>
      </div>
      <p className="muted" style={{ margin: "6px 0 10px" }}>
        Copy the secret key now. It is stored hashed and cannot be shown again.
      </p>
      <dl className="kv">
        <dt>Public key</dt>
        <dd className="mono">
          {keys.publicKey} <CopyButton text={keys.publicKey} />
        </dd>
        <dt>Secret key</dt>
        <dd className="mono">
          {keys.secretKey} <CopyButton text={keys.secretKey} />
        </dd>
      </dl>
      {snippets(keys).map((s) => (
        <div key={s.title} className="snippet">
          <div className="muted" style={{ fontSize: 12, margin: "10px 0 4px" }}>
            {s.title}
          </div>
          <pre className="code">{s.text}</pre>
          <CopyButton text={s.text} />
        </div>
      ))}
    </div>
  );
}

export function ProjectsPage() {
  const qc = useQueryClient();
  const projects = useProjects();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<{ title: string; keys: NewKeys } | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["projects"] });

  const create = useMutation({
    mutationFn: (n: string) => api.createProject(n),
    onSuccess: (res) => {
      setCreated({ title: `Project “${res.project.name}” created`, keys: res });
      setName("");
      void refresh();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) create.mutate(name.trim());
  };

  return (
    <>
      <div className="page-head">
        <h1>Projects</h1>
        <form className="row" onSubmit={submit}>
          <input placeholder="New project name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="primary" type="submit" disabled={!name.trim() || create.isPending}>
            {create.isPending ? "Creating…" : "Create project"}
          </button>
        </form>
      </div>
      {create.error ? <ErrorBox error={create.error} /> : null}
      {created && <NewKeyBox title={created.title} keys={created.keys} onClose={() => setCreated(null)} />}

      {projects.isLoading ? (
        <Loading />
      ) : projects.error ? (
        <ErrorBox error={projects.error} />
      ) : (projects.data?.data.length ?? 0) === 0 ? (
        <div className="card">
          <Empty>No projects yet. Create one to get ingestion keys.</Empty>
        </div>
      ) : (
        <div className="grid">
          {projects.data!.data.map((p) => (
            <ProjectCard key={p.id} project={p} onKeys={(title, keys) => setCreated({ title, keys })} onChange={refresh} />
          ))}
        </div>
      )}
    </>
  );
}

function ProjectCard({
  project,
  onKeys,
  onChange,
}: {
  project: Project;
  onKeys: (title: string, keys: NewKeys) => void;
  onChange: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);

  const rename = useMutation({
    mutationFn: () => api.renameProject(project.id, name.trim()),
    onSuccess: () => {
      setEditing(false);
      onChange();
    },
  });
  const addKey = useMutation({
    mutationFn: () => api.createKey(project.id),
    onSuccess: (keys) => {
      onKeys(`New key for “${project.name}”`, keys);
      window.scrollTo({ top: 0, behavior: "smooth" });
      onChange();
    },
  });
  const revoke = useMutation({
    mutationFn: (publicKey: string) => api.revokeKey(project.id, publicKey),
    onSuccess: onChange,
  });

  const s = project.stats;
  return (
    <div className="card">
      <h2>
        {editing ? (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) rename.mutate();
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <button type="submit" className="small primary" disabled={rename.isPending}>
              Save
            </button>
            <button type="button" className="small" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <span className="row">
            {project.name}
            <span className="muted mono" style={{ fontWeight: 400, fontSize: 12 }}>
              {project.id}
            </span>
          </span>
        )}
        {!editing && (
          <span className="row">
            <button className="small" onClick={() => setEditing(true)}>
              Rename
            </button>
            <button className="small" onClick={() => addKey.mutate()} disabled={addKey.isPending}>
              New key
            </button>
          </span>
        )}
      </h2>
      {(rename.error || addKey.error || revoke.error) && <ErrorBox error={rename.error ?? addKey.error ?? revoke.error} />}
      <div className="row muted" style={{ gap: 18, marginBottom: 10 }}>
        <span>
          <strong className="num">{s ? fmtNum(s.traces) : "–"}</strong> traces
        </span>
        <span>
          <strong className="num">{s ? fmtNum(s.observations) : "–"}</strong> observations (hot window)
        </span>
        <span>
          <strong className="num">{s ? fmtBytes(s.databaseBytes) : "–"}</strong> stored
        </span>
        {s?.oldestObservationMs && <span>oldest {fmtRelative(s.oldestObservationMs)}</span>}
        <span>created {fmtTime(project.created_at)}</span>
      </div>
      {project.keys.length === 0 ? (
        <div className="muted">No keys. Create one to start sending traces.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Public key</th>
                <th>Type</th>
                <th>Created</th>
                <th>Last used</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {project.keys.map((k) => (
                <tr key={k.public_key}>
                  <td className="mono">
                    {k.public_key} <CopyButton text={k.public_key} />
                  </td>
                  <td>
                    {k.hash_scheme === "langfuse" ? <span className="badge">imported from Langfuse</span> : <span className="badge">native</span>}
                    {k.note && <span className="muted"> {k.note}</span>}
                  </td>
                  <td>{fmtRelative(k.created_at)}</td>
                  <td>{k.last_used_at ? fmtRelative(k.last_used_at) : <span className="muted">–</span>}</td>
                  <td className="num">
                    <button
                      className="small danger"
                      disabled={revoke.isPending}
                      onClick={() => {
                        if (confirm(`Revoke ${k.public_key}? Clients using it will stop being able to send traces.`)) {
                          revoke.mutate(k.public_key);
                        }
                      }}
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
