import { PlusIcon } from "@heroicons/react/16/solid";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type ApiKey, type NewKeys } from "../api";
import { Badge } from "../catalyst/badge";
import { Button } from "../catalyst/button";
import { DescriptionDetails, DescriptionList, DescriptionTerm } from "../catalyst/description-list";
import { Dialog, DialogActions, DialogDescription, DialogTitle } from "../catalyst/dialog";
import { Divider } from "../catalyst/divider";
import { Heading, Subheading } from "../catalyst/heading";
import { Input } from "../catalyst/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../catalyst/table";
import { Text } from "../catalyst/text";
import { NewKeysDialog } from "../components/keys";
import { useProject } from "../components/layout";
import { CopyButton, LoadingState } from "../components/ui";
import { fmtBytes, fmtNum, fmtRelative } from "../format";

function perMillion(v: number | undefined): string {
  if (v === undefined) return "–";
  const m = v * 1e6;
  return `$${m.toFixed(m < 1 ? 3 : 2)}`;
}

export function SettingsPage() {
  const { projectId, project } = useProject();
  const qc = useQueryClient();
  const [name, setName] = useState(project?.name ?? "");
  const [newKeys, setNewKeys] = useState<NewKeys | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  useEffect(() => setName(project?.name ?? ""), [project?.name]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["projects"] });
  const rename = useMutation({ mutationFn: () => api.renameProject(projectId, name.trim()), onSuccess: refresh });
  const createKey = useMutation({
    mutationFn: () => api.createKey(projectId),
    onSuccess: async (k) => {
      await refresh();
      setNewKeys(k);
    },
  });
  const revoke = useMutation({
    mutationFn: (k: ApiKey) => api.revokeKey(projectId, k.public_key),
    onSuccess: async () => {
      await refresh();
      setRevoking(null);
    },
  });

  const models = useQuery({ queryKey: ["models", projectId], queryFn: () => api.models(projectId) });
  const deleteModel = useMutation({
    mutationFn: (modelId: string) => api.deleteModel(projectId, modelId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["models", projectId] }),
  });

  if (!project) return <LoadingState />;
  const origin = window.location.origin;

  return (
    <>
      <Heading>Settings</Heading>

      <section className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        <div className="space-y-1">
          <Subheading>Project name</Subheading>
          <Text>Shown in the project switcher and on the projects page.</Text>
        </div>
        <form
          className="flex gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && name.trim() !== project.name) rename.mutate();
          }}
        >
          <Input aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" disabled={!name.trim() || name.trim() === project.name || rename.isPending}>
            Save
          </Button>
        </form>
      </section>

      <Divider className="my-10" soft />

      <section>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <Subheading>API keys</Subheading>
            <Text>Clients authenticate with HTTP Basic auth: public key as the user, secret key as the password.</Text>
          </div>
          <Button onClick={() => createKey.mutate()} disabled={createKey.isPending}>
            <PlusIcon />
            Create new API key
          </Button>
        </div>
        <Table dense className="mt-4">
          <TableHead>
            <TableRow>
              <TableHeader>Public key</TableHeader>
              <TableHeader>Origin</TableHeader>
              <TableHeader>Created</TableHeader>
              <TableHeader className="text-right">
                <span className="sr-only">Actions</span>
              </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {project.keys.map((k) => (
              <TableRow key={k.public_key}>
                <TableCell className="font-mono text-xs">{k.public_key}</TableCell>
                <TableCell>{k.hash_scheme === "langfuse" ? <Badge color="blue">Imported from Langfuse</Badge> : <Badge>BeeTrace</Badge>}</TableCell>
                <TableCell className="text-zinc-500">{fmtRelative(k.created_at)}</TableCell>
                <TableCell className="text-right">
                  <Button plain onClick={() => setRevoking(k)}>
                    Revoke
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <Divider className="my-10" soft />

      <section>
        <div className="space-y-1">
          <Subheading>Model prices</Subheading>
          <Text>
            Prices for models this project uses that aren't in the built-in list, or that override it. Shown per 1M
            tokens.
          </Text>
        </div>
        {models.data && models.data.data.length === 0 ? (
          <Text className="mt-4">
            No custom model prices. Built-in prices cover Anthropic, OpenAI, Google and most other providers.
          </Text>
        ) : (
          <Table dense className="mt-4">
            <TableHead>
              <TableRow>
                <TableHeader>Model</TableHeader>
                <TableHeader>Match pattern</TableHeader>
                <TableHeader className="text-right">Input</TableHeader>
                <TableHeader className="text-right">Output</TableHeader>
                <TableHeader className="text-right">Cache read</TableHeader>
                <TableHeader className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {(models.data?.data ?? []).map((m) => {
                const prices = (m.tiers.find((t) => t.isDefault) ?? m.tiers[0])?.prices ?? {};
                return (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">
                      {m.model_name}
                      {m.tiers.length > 1 ? <Badge className="ml-2">{m.tiers.length} tiers</Badge> : null}
                    </TableCell>
                    <TableCell className="max-w-64 truncate font-mono text-xs text-zinc-500">{m.match_pattern}</TableCell>
                    <TableCell className="text-right">{perMillion(prices.input ?? prices.input_tokens)}</TableCell>
                    <TableCell className="text-right">{perMillion(prices.output ?? prices.output_tokens)}</TableCell>
                    <TableCell className="text-right">
                      {perMillion(prices.cache_read_input_tokens ?? prices.input_cache_read)}
                    </TableCell>
                    <TableCell className="text-right">
                      {m.project_id ? (
                        <Button plain onClick={() => deleteModel.mutate(m.id)} disabled={deleteModel.isPending}>
                          Delete
                        </Button>
                      ) : (
                        <Badge>Global</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <Divider className="my-10" soft />

      <section className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        <div className="space-y-1">
          <Subheading>Endpoints</Subheading>
          <Text>
            Langfuse SDKs only need the host. Claude Code and other OpenTelemetry exporters use the traces endpoint.
            Creating a key shows ready-to-paste config.
          </Text>
        </div>
        <DescriptionList>
          <DescriptionTerm>Host</DescriptionTerm>
          <DescriptionDetails className="flex items-center justify-between gap-2 font-mono text-xs">
            {origin}
            <CopyButton value={origin} />
          </DescriptionDetails>
          <DescriptionTerm>OTLP traces</DescriptionTerm>
          <DescriptionDetails className="flex items-center justify-between gap-2 font-mono text-xs break-all">
            {origin}/api/public/otel/v1/traces
            <CopyButton value={`${origin}/api/public/otel/v1/traces`} />
          </DescriptionDetails>
        </DescriptionList>
      </section>

      <Divider className="my-10" soft />

      <section className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        <div className="space-y-1">
          <Subheading>Storage</Subheading>
          <Text>Full traces are kept for 14 days. Usage and cost totals are kept forever.</Text>
        </div>
        <DescriptionList>
          <DescriptionTerm>Recent traces</DescriptionTerm>
          <DescriptionDetails>{fmtNum(project.stats?.traces ?? 0)}</DescriptionDetails>
          <DescriptionTerm>Recent observations</DescriptionTerm>
          <DescriptionDetails>{fmtNum(project.stats?.observations ?? 0)}</DescriptionDetails>
          <DescriptionTerm>Database size</DescriptionTerm>
          <DescriptionDetails>{fmtBytes(project.stats?.databaseBytes ?? 0)} of 10 GB</DescriptionDetails>
          <DescriptionTerm>Project ID</DescriptionTerm>
          <DescriptionDetails className="font-mono text-xs">{project.id}</DescriptionDetails>
        </DescriptionList>
      </section>

      <NewKeysDialog keys={newKeys} title="New API key" onClose={() => setNewKeys(null)} />

      <Dialog open={revoking !== null} onClose={() => setRevoking(null)}>
        <DialogTitle>Revoke this API key?</DialogTitle>
        <DialogDescription>
          Clients using <span className="font-mono">{revoking?.public_key}</span> will be rejected immediately. This
          cannot be undone.
        </DialogDescription>
        <DialogActions>
          <Button plain onClick={() => setRevoking(null)}>
            Cancel
          </Button>
          <Button color="red" onClick={() => revoking && revoke.mutate(revoking)} disabled={revoke.isPending}>
            Revoke key
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
