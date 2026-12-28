"use client";
import * as React from "react";
import { toast } from "sonner";
import { EditorialDashboard } from "@/components/portal/shared/editorial-dashboard";
import { IS_DEVELOPMENT } from "@/lib/runtime";
import { Button } from "@/components/ui/button";
import { ChevronDown, Copy, Printer, QrCode } from "lucide-react";

/** Supervisor's personal invite link content. A student who opens the link
 * can register (request sent automatically) or, if already registered, sign
 * in and send a request from the Connect page. */
function InviteMyStudentsBody() {
  const [invite, setInvite] = React.useState<{
    code: string;
    url: string;
    qr: string;
    linkHostIsLocal?: boolean;
  } | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/supervisor-invite", {
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload?.error ?? "Could not load your invite link.");
        setInvite(payload);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load your invite link.");
      }
    })();
  }, []);

  if (error) return null; // The dashboard stays clean when link creation fails.
  if (!invite) return null;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <img
        src={invite.qr}
        alt="QR code for your student invite link"
        className="size-36 shrink-0 rounded-lg border border-border bg-white p-2"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="break-all rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs">
          {invite.url}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              void navigator.clipboard.writeText(invite.url);
              toast.success("Invite link copied");
            }}
          >
            <Copy className="size-4" />
            Copy link
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.print()}
          >
            <Printer className="size-4" />
            Print QR
          </Button>
        </div>
        {IS_DEVELOPMENT && invite.linkHostIsLocal && (
          <p className="rounded-md bg-amber-500/10 px-2 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            Warning: this link points to this machine (localhost). Set
            APP_ORIGIN to your school&apos;s address so students can open it.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Short code for students who prefer typing:{" "}
          <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
            <QrCode className="size-3.5" aria-hidden />
            {invite.code}
          </span>
        </p>
      </div>
    </div>
  );
}

export function SupervisorDashboard() {
  return (
    <div className="space-y-6">
      <EditorialDashboard role="supervisor" />
      {/* Below the pending tasks, collapsed by default. */}
      <details className="editorial-sheet group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-5 text-sm font-semibold">
          Invite my students
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-5 pb-5">
          <InviteMyStudentsBody />
        </div>
      </details>
    </div>
  );
}
