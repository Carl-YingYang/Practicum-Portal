"use client";
import {
  fetchLinkRequests,
  invalidateLinkRequests,
} from "@/client/link-requests-cache";

import * as React from "react";
import { useActionRunner } from "@/components/portal/shared/action-feedback";
import { ConfirmDialog } from "@/components/portal/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { Badge } from "@/components/portal/shared/badges";
import { Link2, Send, X } from "lucide-react";
import { useAppStore } from "@/store/use-app-store";

interface RequestRow {
  id: string;
  status?: string;
  createdAt: string;
  supervisorName?: string;
}

const STATUS_LABELS: Record<
  string,
  { label: string; tone: "emerald" | "red" | "amber" | "slate" }
> = {
  accepted: { label: "Accepted", tone: "emerald" },
  declined: { label: "Declined", tone: "red" },
  pending: { label: "Waiting", tone: "amber" },
  cancelled: { label: "Cancelled", tone: "slate" },
};

/** Student page: connect to a supervisor with their personal code. Works
 * whether or not the student already has a supervisor (one at a time). */
export function StudentConnect() {
  // Opening the supervisor's invite link pre-fills their personal code.
  const [inviteCode] = React.useState(
    () => new URLSearchParams(window.location.search).get("supervisor") ?? "",
  );
  const currentUser = useAppStore((s) => s.currentUser);
  const students = useAppStore((s) => s.students);
  const supervisors = useAppStore((s) => s.supervisors);
  const [code, setCode] = React.useState(inviteCode);
  const [busy, setBusy] = React.useState(false);
  // One idempotency id per compose-and-send: a "Try again" after a failure
  // re-sends the SAME id so the server can never create two requests.
  const joinRequestId = React.useRef(crypto.randomUUID());
  const runAction = useActionRunner();
  const [requests, setRequests] = React.useState<RequestRow[]>([]);
  const [error, setError] = React.useState("");
  const [cancelTarget, setCancelTarget] = React.useState<RequestRow | null>(
    null,
  );

  const me = students.find((s) => s.id === currentUser?.studentId);
  const mySupervisor = supervisors.find((s) => s.id === me?.supervisorId);

  const load = React.useCallback(async () => {
    try {
      const requests = await fetchLinkRequests<RequestRow[]>();
      setRequests(requests);
    } catch {
      // The page still works without the request list.
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function join(event: React.FormEvent) {
    event.preventDefault();
    if (!code.trim()) {
      setError("Type the code from your supervisor first.");
      return;
    }
    setBusy(true);
    setError("");
    const ok = await runAction({
      working: "Sending your request...",
      success: "Request sent. Your supervisor will confirm it soon.",
      errorHint:
        "Your request was not sent. Check the code with your supervisor, then try again.",
      action: async () => {
        const response = await fetch("/api/link-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "join",
            code: code.trim(),
            requestId: joinRequestId.current,
          }),
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data?.error ?? "Could not send the request.");
      },
    });
    if (ok) {
      setCode("");
      joinRequestId.current = crypto.randomUUID();
      void load();
    } else {
      setError("Request not sent. Use Try again in the message.");
    }
    setBusy(false);
  }

  async function cancelRequest(row: RequestRow) {
    setCancelTarget(null);
    const ok = await runAction({
      working: "Cancelling your request...",
      success: "Request cancelled. You can send a new one any time.",
      errorHint:
        "The request was not cancelled. Check your connection, then try again.",
      action: async () => {
        const response = await fetch("/api/link-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel", requestId: row.id }),
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data?.error ?? "Could not cancel the request.");
        invalidateLinkRequests();
      },
    });
    if (ok) void load();
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-4 @container">
      <PageHeader showBack breadcrumb="My Profile" />
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
        Connect to supervisor
      </h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Ask your company supervisor for their personal code. They confirm your
        request and you appear on their intern list.
      </p>

      {mySupervisor ? (
        <SectionCard
          className="mt-5"
          title="Your supervisor"
          description="Your coordinator can move you to another supervisor at any time."
        >
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="emerald">Connected</Badge>
            <span className="font-medium">{mySupervisor.name}</span>
          </div>
        </SectionCard>
      ) : (
        <SectionCard
          className="mt-5"
          title="Send a request"
          description="Type the supervisor code — it looks like SUP-ABC123."
        >
          <form className="space-y-3" onSubmit={join}>
            <div className="space-y-2">
              <Label htmlFor="sup-code">Supervisor code</Label>
              <Input
                id="sup-code"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setError("");
                }}
                placeholder="SUP-ABC123"
                autoCapitalize="characters"
                className="h-11"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button disabled={busy} type="submit" className="h-11 w-full justify-between sm:w-auto">
              {busy ? "Sending…" : "Send request"} <Send className="size-4" />
            </Button>
          </form>
        </SectionCard>
      )}

      {requests.length > 0 && (
        <SectionCard className="mt-5" title="Your requests">
          <ul className="space-y-2 text-sm">
            {requests.map((r) => {
              const meta = STATUS_LABELS[r.status ?? ""] ?? {
                label: r.status ?? "Unknown",
                tone: "slate" as const,
              };
              const waiting = (r.status ?? "") === "pending";
              return (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-card px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {r.supervisorName ?? "Supervisor"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      asked {new Date(r.createdAt).toLocaleDateString()}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    {waiting && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={() => setCancelTarget(r)}
                      >
                        <X className="size-3.5" /> Cancel
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}

      <ConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(v) => !v && setCancelTarget(null)}
        title="Cancel this request?"
        description={`Your ask to join ${cancelTarget?.supervisorName ?? "the supervisor"} stays unanswered and you can send a new request right away.`}
        confirmLabel="Cancel request"
        destructive
        onConfirm={() => {
          if (cancelTarget) return cancelRequest(cancelTarget);
        }}
      />

      {!mySupervisor && (
        <p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
          <Link2 className="size-3.5" />
          No supervisor yet? You can still use Forms and your time clock.
        </p>
      )}
    </div>
  );
}
