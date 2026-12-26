"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, ArrowUpRight, CheckCircle2 } from "lucide-react";

/** Public password reset page. The coordinator creates a single-use link;
 * the person opens it here and sets a new password. */
export default function ResetPasswordPage() {
  const [token, setToken] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") ?? "");
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError("Use at least 8 characters, one capital letter and one number.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/password-reset", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload?.error ?? "The reset link is not valid.");
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Password reset failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-svh bg-background text-foreground">
      <header className="flex h-16 items-center justify-between border-b border-border px-5 md:px-8">
        <span className="text-2xl font-black tracking-[-.07em]">
          Practo<span className="text-primary">.</span>
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[.2em] text-muted-foreground">
          Password reset
        </span>
      </header>
      <div className="mx-auto w-full max-w-lg px-5 py-10">
        {done ? (
          <div className="rounded-xl border border-border bg-card p-6 text-center">
            <CheckCircle2 className="mx-auto size-10 text-primary" />
            <h1 className="mt-3 text-xl font-semibold">Password saved</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Your new password is ready. You can sign in with it now.
            </p>
            <Button asChild className="mt-4 h-11 w-full justify-between">
              <Link href="/">
                Go to sign in <ArrowUpRight className="size-4" />
              </Link>
            </Button>
          </div>
        ) : (
          <form aria-busy={busy} onSubmit={submit} className="space-y-4">
            <button
              type="button"
              onClick={() => (window.location.href = "/")}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              Back to sign in
            </button>
            <h1 className="text-2xl font-semibold tracking-tight">
              Choose a new password
            </h1>
            <p className="text-sm leading-6 text-muted-foreground">
              This link works once. Pick a password with at least 8
              characters, one capital letter and one number.
            </p>
            <div className="space-y-2">
              <Label htmlFor="reset-password">New password</Label>
              <Input
                id="reset-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                className="h-11"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reset-confirm">Confirm new password</Label>
              <Input
                id="reset-confirm"
                type="password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className="h-11"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button
              disabled={busy || !token}
              type="submit"
              className="h-11 w-full justify-between"
            >
              {busy ? "Saving…" : "Save new password"}{" "}
              <ArrowUpRight className="size-4" />
            </Button>
            {!token && (
              <p role="alert" className="text-sm text-destructive">
                This page needs a reset link from your coordinator.
              </p>
            )}
          </form>
        )}
      </div>
    </main>
  );
}
