"use client";
import * as React from "react";
import { updateOwnPassword } from "@/client/portal-client";
import { useActionRunner } from "./action-feedback";
import { SectionCard } from "./section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, KeyRound } from "lucide-react";

export function ChangePasswordCard() {
  const id = React.useId();
  const runAction = useActionRunner();
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [visible, setVisible] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const locked = React.useRef(false);
  // One idempotency id per password change attempt: retries reuse it.
  const requestId = React.useRef(crypto.randomUUID());
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (locked.current) return;
    setError("");
    if (!current || !next || !confirm) {
      setError("Complete all password fields.");
      return;
    }
    if (next.length < 8 || !/[A-Z]/.test(next) || !/[0-9]/.test(next)) {
      setError("Use at least 8 characters, one capital letter and one number.");
      return;
    }
    if (next === current) {
      setError("Choose a different password.");
      return;
    }
    if (next !== confirm) {
      setError("New passwords do not match.");
      return;
    }
    locked.current = true;
    setSaving(true);
    const ok = await runAction({
      working: "Updating your password...",
      success: "Password updated. Your other sessions have been signed out.",
      errorHint:
        "Your password has not changed yet. Check your current password, then try again.",
      action: async () => {
        await updateOwnPassword(current, next, requestId.current);
      },
    });
    if (ok) {
      setCurrent("");
      setNext("");
      setConfirm("");
      requestId.current = crypto.randomUUID();
    } else {
      setError("Password not changed. Use Try again in the message.");
    }
    locked.current = false;
    setSaving(false);
  }
  return (
    <SectionCard
      title="Change password"
      description="Update your personal password. Your coordinator still manages account access."
    >
      <form onSubmit={save} className="space-y-4" aria-busy={saving}>
        <fieldset disabled={saving} className="min-w-0 space-y-3">
          {[
            {
              key: "current",
              label: "Current password",
              value: current,
              change: setCurrent,
              autocomplete: "current-password",
            },
            {
              key: "new",
              label: "New password",
              value: next,
              change: setNext,
              autocomplete: "new-password",
            },
            {
              key: "confirm",
              label: "Confirm new password",
              value: confirm,
              change: setConfirm,
              autocomplete: "new-password",
            },
          ].map((field) => (
            <div key={field.key} className="space-y-1.5">
              <Label htmlFor={`${id}-${field.key}`}>{field.label}</Label>
              <Input
                id={`${id}-${field.key}`}
                type={visible ? "text" : "password"}
                autoComplete={field.autocomplete}
                value={field.value}
                onChange={(event) => field.change(event.target.value)}
                maxLength={field.key === "current" ? 256 : 128}
                aria-describedby={`${id}-requirements`}
                required
              />
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setVisible(!visible)}
            aria-pressed={visible}
          >
            {visible ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
            {visible ? "Hide passwords" : "Show passwords"}
          </Button>
        </fieldset>
        <p id={`${id}-requirements`} className="text-xs text-muted-foreground">
          At least 8 characters, one capital letter and one number.
        </p>
        {error && (
          <p role="alert" className="break-words text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={saving} className="w-full">
          <KeyRound className="h-4 w-4" />
          {saving ? "Saving password…" : "Update password"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Forgot your password? Ask your coordinator to reset access.
        </p>
      </form>
    </SectionCard>
  );
}
