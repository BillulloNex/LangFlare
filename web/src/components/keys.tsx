import type { NewKeys } from "../api";
import { Button } from "../catalyst/button";
import { Dialog, DialogActions, DialogBody, DialogDescription, DialogTitle } from "../catalyst/dialog";
import { Subheading } from "../catalyst/heading";
import { Text } from "../catalyst/text";
import { CodeBlock } from "./ui";

export function setupSnippets(keys: { publicKey: string; secretKey: string }) {
  const origin = window.location.origin;
  const basic = btoa(`${keys.publicKey}:${keys.secretKey}`);
  return {
    langfuse: `LANGFUSE_PUBLIC_KEY="${keys.publicKey}"\nLANGFUSE_SECRET_KEY="${keys.secretKey}"\nLANGFUSE_HOST="${origin}"`,
    otel: `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT="${origin}/api/public/otel/v1/traces"\nOTEL_EXPORTER_OTLP_TRACES_HEADERS="Authorization=Basic ${basic}"`,
    claudeCode: JSON.stringify(
      {
        env: {
          CLAUDE_CODE_ENABLE_TELEMETRY: "1",
          OTEL_TRACES_EXPORTER: "otlp",
          OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
          OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${origin}/api/public/otel/v1/traces`,
          OTEL_EXPORTER_OTLP_TRACES_HEADERS: `Authorization=Basic ${basic}`,
        },
      },
      null,
      2,
    ),
  };
}

export function SetupInstructions({ keys }: { keys: { publicKey: string; secretKey: string } }) {
  const s = setupSnippets(keys);
  return (
    <div className="space-y-6">
      <div>
        <Subheading level={3}>Langfuse SDKs</Subheading>
        <Text>Python and JS/TS SDKs, and anything built on them.</Text>
        <div className="mt-3">
          <CodeBlock code={s.langfuse} />
        </div>
      </div>
      <div>
        <Subheading level={3}>Claude Code</Subheading>
        <Text>
          Add to <code>~/.claude/settings.json</code>.
        </Text>
        <div className="mt-3">
          <CodeBlock code={s.claudeCode} />
        </div>
      </div>
      <div>
        <Subheading level={3}>Any OpenTelemetry exporter</Subheading>
        <Text>OTLP/HTTP, protobuf or JSON.</Text>
        <div className="mt-3">
          <CodeBlock code={s.otel} />
        </div>
      </div>
    </div>
  );
}

export function NewKeysDialog({
  keys,
  title,
  onClose,
}: {
  keys: NewKeys | null;
  title: string;
  onClose: () => void;
}) {
  return (
    <Dialog open={keys !== null} onClose={onClose} size="3xl">
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>
        Copy the secret key now. It is stored hashed and cannot be shown again.
      </DialogDescription>
      <DialogBody>{keys ? <SetupInstructions keys={keys} /> : null}</DialogBody>
      <DialogActions>
        <Button onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
