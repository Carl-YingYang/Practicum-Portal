"use client";
import * as React from "react";
import { toast } from "sonner";
import { EditorialDashboard } from "@/components/portal/shared/editorial-dashboard";
import { SectionCard } from "../shared/section-card";
import { Button } from "@/components/ui/button";
import { Copy, Printer, QrCode } from "lucide-react";

/** Supervisor home: "Invite my students" — the supervisor's own personal
 * link. A student who opens it can register (request sent automatically) or,
 * if already registered, sign in and send a request from the Connect page. */
function InviteMyStudentsCard() {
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
    <SectionCard
      title="Invite my students"
      description="Share your personal link. Students who open it can register — or, if they already have an account, sign in and send you a request. You tap Accept."
    >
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
          {invite.linkHostIsLocal && (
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
    </SectionCard>
  );
}

export function SupervisorDashboard() {
  return (
    <div className="space-y-6">
      <InviteMyStudentsCard />
      <EditorialDashboard role="supervisor" />
    </div>
  );
}
