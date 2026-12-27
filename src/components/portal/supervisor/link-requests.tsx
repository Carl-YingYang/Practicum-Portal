"use client";
import { fetchLinkRequests, invalidateLinkRequests } from "@/client/link-requests-cache";

import * as React from "react";
import { useActionRunner } from "@/components/portal/shared/action-feedback";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { EmptyState } from "@/components/portal/shared/empty-state";
import { Check, X, Users } from "lucide-react";

interface RequestRow {
  id: string;
  status: string;
  createdAt: string;
  studentName: string;
}

/** Supervisor page: one-tap Accept / Decline for student link requests. */
export function LinkRequests() {
  const [rows, setRows] = React.useState<RequestRow[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const runAction = useActionRunner();
  const [loaded, setLoaded] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const requests = await fetchLinkRequests<RequestRow[]>();
      setRows(requests);
    } catch {
      // Keep the previous list on a network hiccup.
    } finally {
      setLoaded(true);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function decide(
    id: string,
    action: "accept" | "decline",
    studentName: string,
  ) {
    setBusyId(id);
    const ok = await runAction({
      confirm:
        action === "decline"
          ? {
              title: `Decline ${studentName}'s request?`,
              description:
                "They stay unassigned and can send a new request later.",
              confirmLabel: "Decline request",
              destructive: true,
            }
          : undefined,
      working:
        action === "accept"
          ? `Adding ${studentName} to your intern list...`
          : `Declining ${studentName}'s request...`,
      success:
        action === "accept"
          ? `${studentName} is now on your intern list.`
          : `${studentName}'s request was declined.`,
      errorHint:
        "The decision was not saved. Check your connection, then try again.",
      action: async () => {
        const response = await fetch("/api/link-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, requestId: id }),
        });
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload?.error ?? "Could not save the decision.");
        invalidateLinkRequests();
      },
    });
    if (ok) void load();
    setBusyId(null);
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-4 @container">
      <PageHeader showBack breadcrumb="Dashboard" />
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
        Student requests
      </h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Students who asked to join your intern list. Accepting adds them and
        frees up automatically when they complete.
      </p>
      <div className="mt-5">
        {!loaded ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No requests right now"
            description="Share your personal code with students — find it on your profile."
          />
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.studentName}</p>
                  <p className="text-xs text-muted-foreground">
                    asked {new Date(r.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    disabled={busyId === r.id}
                    onClick={() => void decide(r.id, "accept", r.studentName)}
                    className="h-10"
                  >
                    <Check className="size-4" />
                    {busyId === r.id ? "Saving…" : "Accept"}
                  </Button>
                  <Button
                    disabled={busyId === r.id}
                    variant="outline"
                    onClick={() => void decide(r.id, "decline", r.studentName)}
                    className="h-10"
                  >
                    <X className="size-4" />
                    {busyId === r.id ? "Saving…" : "Decline"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
