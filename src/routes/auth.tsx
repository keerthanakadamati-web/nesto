import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { Eyebrow, Field, Notice, Panel, PrimaryButton, QuietButton } from "@/components/app-ui";
import { supabase } from "@/integrations/supabase/client";
import { isCommittee, primaryRole } from "@/lib/permissions";
import { PasswordField } from "@/components/password-field";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in — NestLedger" },
      {
        name: "description",
        content: "Sign in to see your flat's maintenance dues or to open the committee dashboard.",
      },
      { property: "og:title", content: "Sign in — NestLedger" },
      { property: "og:description", content: "Sign in to Labanya Enclave maintenance accounts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  async function routeByRole(userId: string) {
    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    const isAdmin = isCommittee(primaryRole(roles ?? []));
    navigate({ to: isAdmin ? "/dashboard" : "/my-flat", replace: true });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setOk("");
    try {
      if (mode === "forgot") {
        const result = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (result.error) throw result.error;
        setOk("If this email is registered, you’ll receive a password-reset link. Please check your inbox and spam folder.");
        return;
      }
      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setOk("Account created. Please sign in.");
          setMode("signin");
          return;
        }
        const { data: claimed } = await supabase.rpc("claim_first_admin");
        if (!claimed) {
          setError(
            "A committee account already exists. Ask the secretary to create your resident login.",
          );
          await supabase.auth.signOut();
          return;
        }
        await routeByRole(data.session.user.id);
        return;
      }

      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInError) throw signInError;
      await routeByRole(data.user.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <Eyebrow>NestLedger</Eyebrow>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">
          {mode === "forgot" ? "Forgot password" : mode === "signin" ? "Sign in" : "Create committee account"}
        </h1>
        <Panel className="mt-6">
          <form onSubmit={submit} className="space-y-4">
            <Field
              label="Email"
              type="email"
              value={email}
              autoComplete="email"
              required
              onChange={(e) => setEmail(e.target.value)}
            />
            {mode !== "forgot" && <PasswordField
              label="Password"
              value={password}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              required
              minLength={6}
              onChange={(e) => setPassword(e.target.value)}
            />}
            {mode === "signin" && <Button type="button" variant="link" className="h-auto px-0" onClick={() => { setMode("forgot"); setPassword(""); setError(""); setOk(""); }}>Forgot password?</Button>}
            {error ? <Notice tone="error">{error}</Notice> : null}
            {ok ? <Notice tone="ok">{ok}</Notice> : null}
            <PrimaryButton type="submit" className="w-full" disabled={busy}>
              {busy ? "Please wait…" : mode === "forgot" ? "Send reset email" : mode === "signin" ? "Sign in" : "Create account"}
            </PrimaryButton>
          </form>
          <div className="mt-5 flex flex-col gap-2 text-sm text-muted-foreground">
            {mode === "forgot" ? <QuietButton onClick={() => { setMode("signin"); setError(""); setOk(""); }}>Back to Login</QuietButton> : mode === "signin" ? (
              <>
                <p>Residents: use the email and password given by the committee.</p>
                <QuietButton onClick={() => setMode("signup")}>
                  First time setup — create committee account
                </QuietButton>
              </>
            ) : (
              <>
                <p>Only the first committee account can be created here.</p>
                <QuietButton onClick={() => setMode("signin")}>Back to sign in</QuietButton>
              </>
            )}
          </div>
        </Panel>
      </div>
    </main>
  );
}
