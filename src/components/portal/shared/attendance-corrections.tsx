"use client";
import * as React from "react";
import { useAppStore } from "@/store/use-app-store";
import {
  runQueuedAction,
  useActionRunner,
} from "@/components/portal/shared/action-feedback";
import { formatDate, formatTime } from "@/lib/selectors";
import { SectionCard } from "./section-card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Pencil } from "lucide-react";
import type { TimeLog } from "@/lib/types";

function localDateTime(iso: string) {
  const date = new Date(iso);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 19);
}

/**
 * Centered "fix my clock-out" modal — one tapped log, one form. Replaces the
 * old bottom-of-page form so nothing needs scrolling to reach.
 */
export function CorrectionRequestModal({
  log,
  open,
  onOpenChange,
}: {
  log: TimeLog | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const requestCorrection = useAppStore((s) => s.requestTimeCorrection);
  const runAction = useActionRunner();
  // Seeded from the opened log; the parent re-keys this component per log so
  // a different session always starts from its recorded times.
  const [end, setEnd] = React.useState(() =>
    log ? localDateTime(log.clockOutAt ?? new Date().toISOString()) : "",
  );
  const [reason, setReason] = React.useState("");
  const pending = log?.corrections?.some((c) => c.status === "pending") ?? false;

  async function submit() {
    if (!log || !end) return;
    const ok = await runQueuedAction(runAction, {
      working: "Saving your correction request...",
      success: "Correction request saved. Your supervisor will review it.",
      errorHint:
        "The request was not saved. Check your connection, then try again.",
    }, () => requestCorrection(log.id, new Date(end).toISOString(), reason));
    if (ok) {
      setReason("");
      onOpenChange(false);
    }
  }

  return (
    <Dialog open={open && !!log} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Request a clock-out correction</DialogTitle>
          <DialogDescription>
            {log
              ? `${formatDate(log.clockInAt)} · ${formatTime(log.clockInAt)}${
                  log.clockOutAt ? ` → ${formatTime(log.clockOutAt)}` : " · still open"
                }`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="correction-end">Actual clock-out time</Label>
            <Input
              id="correction-end"
              type="datetime-local"
              step="1"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              required
              className="min-w-0 w-full"
            />
            <p className="text-xs text-muted-foreground">
              Enter the time in your device's local timezone.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="correction-reason">Reason for correction</Label>
            <Textarea
              id="correction-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={5}
              maxLength={1000}
              required
              placeholder="Explain when your work ended and why the recorded time needs correction."
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!end || reason.trim().length < 5 || pending}
            >
              {pending ? "Pending review" : "Send request"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Students propose a clock-out; only their assigned supervisor can apply it. */
export function AttendanceCorrections({
  userId,
  review = false,
}: {
  userId: string;
  review?: boolean;
}) {
  const allLogs = useAppStore((s) => s.timeLogs);
  const reviewCorrection = useAppStore((s) => s.reviewTimeCorrection);
  const logs = React.useMemo(
    () =>
      allLogs
        .filter((t) => t.userId === userId && t.role === "student")
        .sort((a, b) => b.clockInAt.localeCompare(a.clockInAt)),
    [allLogs, userId],
  );
  const [modalOpen, setModalOpen] = React.useState(false);
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const locked = React.useRef(false);
  const runAction = useActionRunner();
  const id = React.useId();
  const requests = logs
    .flatMap((log) =>
      (log.corrections ?? []).map((correction) => ({ log, correction })),
    )
    .sort(
      (a, b) =>
        Number(b.correction.status === "pending") -
          Number(a.correction.status === "pending") ||
        b.correction.requestedAt.localeCompare(a.correction.requestedAt),
    );
  async function save(action: () => void, message: string, working: string) {
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    const ok = await runQueuedAction(runAction, { working, success: message }, action);
    locked.current = false;
    setSaving(false);
    void ok;
  }
  if (!logs.length || (review && !requests.length)) return null;
  const latest = logs[0];
  return (
    <>
      <SectionCard
        className="mb-4 mt-4"
        title={review ? "Clock-out correction review" : "Clock-out corrections"}
        description={
          review
            ? "Check the requested time and reason before approving. The original record remains in the request history."
            : "Forgot to clock out? Tap the pencil icon next to a session above — or use the button here. A pending request does not stop the timer or change credited hours."
        }
      >
        {!review && (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setModalOpen(true)}
          >
            <Pencil className="h-3.5 w-3.5" />
            Request a correction
          </Button>
        )}
        {requests.length > 0 && (
          <ul className={review ? "space-y-3" : "mt-4 space-y-3"}>
            {requests.map(({ log, correction }) => (
              <li
                key={correction.id}
                className="min-w-0 rounded-lg border border-border p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    {formatDate(log.clockInAt)} · {formatTime(log.clockInAt)}
                  </p>
                  <span className="rounded-md bg-muted px-2 py-1 text-xs capitalize">
                    {correction.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Original end:{" "}
                  {correction.originalClockOutAt
                    ? `${formatDate(correction.originalClockOutAt)} ${formatTime(correction.originalClockOutAt)}`
                    : "Still running at request time"}
                </p>
                <p className="mt-1 text-sm">
                  Requested end: {formatDate(correction.requestedClockOutAt)} ·{" "}
                  {formatTime(correction.requestedClockOutAt)}
                </p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                  {correction.reason}
                </p>
                {correction.reviewNote && (
                  <p className="mt-2 break-words text-sm">
                    Review note: {correction.reviewNote}
                  </p>
                )}
                {review && correction.status === "pending" && (
                  <div className="mt-3 space-y-2">
                    <Label htmlFor={`${id}-${correction.id}`}>
                      Review note (required when rejecting)
                    </Label>
                    <Textarea
                      id={`${id}-${correction.id}`}
                      value={notes[correction.id] ?? ""}
                      maxLength={1000}
                      disabled={saving}
                      onChange={(event) =>
                        setNotes({
                          ...notes,
                          [correction.id]: event.target.value,
                        })
                      }
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={saving}
                        onClick={() =>
                          void save(
                            () =>
                              reviewCorrection(
                                log.id,
                                correction.id,
                                "approved",
                                notes[correction.id] ?? "",
                              ),
                            "Correction approved",
                            "Approving the correction...",
                          )
                        }
                      >
                        Approve correction
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={saving || !notes[correction.id]?.trim()}
                        onClick={() =>
                          void save(
                            () =>
                              reviewCorrection(
                                log.id,
                                correction.id,
                                "rejected",
                                notes[correction.id],
                              ),
                            "Correction rejected",
                            "Rejecting the correction...",
                          )
                        }
                      >
                        Reject correction
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      {!review && (
        <CorrectionRequestModal
          key={latest?.id ?? "none"}
          log={latest ?? null}
          open={modalOpen}
          onOpenChange={setModalOpen}
        />
      )}
    </>
  );
}
