"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/portal/shared/section-card";
import { Copy, KeyRound, Printer, RefreshCw } from "lucide-react";

interface SupervisorCodeRow {
  supervisorId: string;
  email: string;
  code: string;
  url: string;
  qr: string;
}

interface LinksPayload {
  joinCode: string;
  joinUrl: string;
  joinQr: string;
  supervisorCodes: SupervisorCodeRow[];
  coordinatorSignupEnabled: boolean;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success(`${label} copied`);
        } catch {
          toast.error("Copy failed — select the text and copy manually.");
        }
      }}
    >
      <Copy className="size-4" />
      Copy
    </Button>
  );
}

/** Coordinator panel: school join code + QR (printable) and every approved
 * supervisor's personal code. Codes are created automatically and stay the
 * same unless explicitly regenerated. */
export function CoordinatorLinks() {
  const [data, setData] = React.useState<LinksPayload | null>(null);
  const [error, setError] = React.useState("");
  const [regenBusy, setRegenBusy] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const response = await fetch("/api/school-links", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload?.error ?? "Could not load the join links. Check your connection, then try again.");
      setData(payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the join links. Check your connection, then try again.");
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function regenerate(supervisorId: string) {
    setRegenBusy(supervisorId);
    try {
      const response = await fetch("/api/school-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ supervisorId }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload?.error ?? "Could not regenerate the code.");
      toast.success("New code created. Old stops working.");
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not make a new code. Check your connection, then try again.");
    } finally {
      setRegenBusy(null);
    }
  }

  if (error)
    return (
      <SectionCard title="Join links & codes" description={error}>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Try again
        </Button>
      </SectionCard>
    );
  if (!data)
    return (
      <SectionCard title="Join links & codes" description="Loading…">
        <span />
      </SectionCard>
    );

  return (
    <div className="grid gap-4">
      <SectionCard
        title="School join code"
        description="Students and supervisors register with this code or the link. It never changes unless you ask for a new one."
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <img
            src={data.joinQr}
            alt="QR code for the registration page"
            className="size-40 shrink-0 rounded-lg border border-border bg-white p-2"
          />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Code</Label>
              <Input
                readOnly
                value={data.joinCode}
                className="h-11 font-mono text-lg tracking-widest"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <CopyButton value={data.joinCode} label="Code" />
              <CopyButton value={data.joinUrl} label="Link" />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer className="size-4" />
                Print
              </Button>
            </div>
            {data.coordinatorSignupEnabled && (
              <p className="text-xs text-muted-foreground">
                Coordinator sign-up is enabled with your school&apos;s sign-up
                code.
              </p>
            )}
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Supervisor codes"
        description="Give each supervisor their personal code. Students type it to ask to join their intern list."
      >
        {data.supervisorCodes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No approved supervisors yet.
          </p>
        ) : (
          <ul className="grid gap-3">
            {data.supervisorCodes.map((row) => (
              <li
                key={row.supervisorId}
                className="flex flex-col gap-3 rounded-xl border border-border p-3 sm:flex-row sm:items-center"
              >
                <img
                  src={row.qr}
                  alt={`QR code for ${row.email}`}
                  className="size-24 shrink-0 rounded-lg border border-border bg-white p-1"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.email}</p>
                  <p className="font-mono text-lg tracking-widest">{row.code}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <CopyButton value={row.code} label="Code" />
                  <CopyButton value={row.url} label="Link" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={regenBusy === row.supervisorId}
                    onClick={() => void regenerate(row.supervisorId)}
                  >
                    <RefreshCw className="size-4" />
                    New code
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

/** Shared dialog-free helper: creates a single-use reset link and copies it. */
export async function createResetLink(accountId: string, label: string) {
  const response = await fetch("/api/password-reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accountId }),
  });
  const payload = await response.json();
  if (!response.ok)
    throw new Error(payload?.error ?? "Could not create the reset link.");
  try {
    await navigator.clipboard.writeText(payload.url);
    toast.success("Reset link copied", {
      description: `Give it to ${label}. It works once and expires in 24 hours.`,
    });
  } catch {
    toast.success("Reset link created", { description: payload.url });
  }
}

/** Dropdown item: coordinator creates a single-use reset link for a person. */
export function ResetLinkMenuItem({
  accountId,
  label,
}: {
  accountId: string;
  label: string;
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-2 px-2 py-1.5 text-sm hover:bg-accent"
      onClick={(event) => {
        event.stopPropagation();
        void createResetLink(accountId, label).catch((e: unknown) =>
          toast.error(e instanceof Error ? e.message : "Could not create the link. Check your connection, then try again."),
        );
      }}
    >
      <KeyRound className="size-4" />
      Create password reset link
    </button>
  );
}
