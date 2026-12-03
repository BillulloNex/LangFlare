import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { AuthLayout } from "../catalyst/auth-layout";
import { Button } from "../catalyst/button";
import { ErrorMessage, Field, Label } from "../catalyst/fieldset";
import { Heading } from "../catalyst/heading";
import { Input } from "../catalyst/input";
import { Logo } from "../components/Logo";

export function Login() {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      qc.setQueryData(["me"], true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={submit} className="grid w-full max-w-sm grid-cols-1 gap-8">
        <Logo className="size-9" />
        <Heading>Sign in to LangFlare</Heading>
        <Field>
          <Label>Admin password</Label>
          <Input
            type="password"
            name="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            invalid={Boolean(error)}
          />
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        </Field>
        <Button type="submit" className="w-full" disabled={busy || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
