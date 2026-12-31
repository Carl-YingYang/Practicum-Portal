"use client";
import * as React from "react";
import { useActionRunner } from "@/components/portal/shared/action-feedback";
import { PageHeader } from "@/components/portal/layout/page-header";
import { ActionBar } from "@/components/portal/shared/action-bar";
import { JournalEditor } from "@/components/portal/shared/journal-editor";
import { JournalListRail } from "./journal-list-rail";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAppStore } from "@/store/use-app-store";
import { flushChanges } from "@/client/portal-client";
import { useJournalDraft } from "@/hooks/use-journal-draft";
import {
  cadenceLabels,
  journalForPeriod,
  journalHours,
  nextJournalDate,
  snapDateToCadence,
  weekPickerOptions,
  weekLabel as journalWeekLabel,
  type JournalCadence,
} from "@/domain/journal-period";
import {
  getJournal,
  getStudent,
  journalsForStudent,
  todayISODate,
  formatDate,
  getCompany,
  getSupervisor,
} from "@/lib/selectors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/portal/shared/confirm-dialog";
import { List, Save, Send, Trash2 } from "lucide-react";
import type { Journal } from "@/lib/types";
/** Attendance-derived periods, real server saves, and a compact writing surface. */
export function JournalForm() {
  const state = useAppStore();
  const student = getStudent(state.students, state.currentUser?.studentId);
  const existing = getJournal(state.journals, state.viewParams.journalId);
  const [cadence, setCadence] = React.useState(
    existing?.cadence ?? state.schoolIdentity.journalCadence ?? "weekly",
  );
  const today = todayISODate();
  const initial = {
    date:
      existing?.date ??
      nextJournalDate(
        state.timeLogs,
        state.journals,
        student?.id ?? "",
        today,
        cadence,
      ),
    tasks: existing?.tasks ?? "",
    learnings: existing?.learnings ?? "",
    // A saved draft keeps the hours it was saved with; a new entry follows
    // the attendance auto-fill until the student corrects it.
    hours: existing ? String(existing.hours) : undefined,
  };
  const {
    form,
    update,
    save,
    reset,
    activeId,
    draftId,
    edited,
    saving,
    error,
    setError,
    recovered,
    clearLocalDraft,
  } = useJournalDraft(student?.id ?? "", cadence, initial, existing);
  const [railOpen, setRailOpen] = React.useState(false),
    [busy, setBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const runAction = useActionRunner();
  const context = journalHours(
    state.timeLogs,
    student?.id ?? "",
    form.date || today,
    cadence,
  );
  // Attendance stays the default; a typed correction (missed clock-in,
  // forgotten break) wins. Same rule the server applies.
  const manual = form.hours?.trim() ?? "";
  const effectiveHours =
    manual && Number.isFinite(Number(manual)) ? Number(manual) : context.hours;
  const payload = { ...form, hours: effectiveHours };
  if (!student) return null;
  const myJournals = journalsForStudent(state.journals, student.id).sort(
    (a, b) => b.date.localeCompare(a.date),
  );
  const company = getCompany(state.companies, student.companyId),
    supervisor = getSupervisor(state.supervisors, student.supervisorId);
  async function saveAndNotify() {
    setBusy(true);
    try {
      await save();
      setError("");
    } catch (e) {
      // Show the real reason (server verdict or engine rule) — never a
      // vague "use Try again" note. The text stays editable either way.
      setError(
        e instanceof Error && e.message
          ? e.message
          : "Draft could not be saved. Check your connection and retry — nothing you typed is lost.",
      );
    }
    setBusy(false);
  }
  async function submit() {
    setBusy(true);
    const ok = await runAction({
      confirm: {
        title: "Submit journal for approval?",
        description:
          "Your supervisor will review this entry. Submitted journals are locked until a revision is requested.",
        confirmLabel: "Submit for approval",
      },
      working: "Submitting your journal...",
      success: "Journal submitted for review.",
      errorHint:
        "Your entry is safe on this device. Try again — nothing you typed is lost.",
      action: async () => {
        await save();
        state.submitJournal(draftId.current!);
        await flushChanges();
      },
    });
    if (ok) {
      clearLocalDraft();
      state.navigate("student.journals");
    } else
      setError(
        state.syncError ||
          "Journal not submitted. Check the message, fix what it says, then use Try again.",
      );
    setBusy(false);
  }
  async function select(journal: Journal) {
    if (edited || saving) {
      try {
        await save();
      } catch {
        return;
      }
    }
    state.navigate(
      ["draft", "rejected"].includes(journal.status)
        ? "student.journal-new"
        : "student.journal-view",
      { journalId: journal.id },
    );
  }
  async function startNew() {
    if (edited || saving) {
      try {
        await save();
      } catch {
        return;
      }
    }
    const nextCadence = (state.schoolIdentity.journalCadence ??
      "weekly") as JournalCadence;
    setCadence(nextCadence);
    // One journal per period: if any entry already covers the proposed
    // week, open THAT journal instead of creating a second one. A pending
    // or approved entry opens read-only with an explanation.
    const proposed = nextJournalDate(
      state.timeLogs,
      state.journals,
      student!.id,
      today,
      nextCadence,
    );
    const monday = snapDateToCadence(proposed, nextCadence);
    const occupied = journalForPeriod(
      state.journals,
      student!.id,
      monday,
      nextCadence,
    );
    if (occupied) {
      setRailOpen(false);
      state.navigate(
        ["draft", "rejected"].includes(occupied.status)
          ? "student.journal-new"
          : "student.journal-view",
        { journalId: occupied.id },
      );
      return;
    }
    reset({
      date: monday,
      tasks: "",
      learnings: "",
    });
    clearLocalDraft();
    setRailOpen(false);
    if (state.viewParams.journalId) state.navigate("student.journal-new");
  }
  async function deleteDuplicateDraft() {
    if (!activeId) return;
    const ok = await runAction({
      working: "Deleting the extra draft...",
      success: "Extra draft deleted.",
      errorHint:
        "The draft was not deleted. Check your connection, then try again.",
      action: async () => {
        state.deleteJournal(activeId);
        await flushChanges();
      },
    });
    if (ok) {
      clearLocalDraft();
      state.navigate("student.journals");
    }
    setConfirmDelete(false);
  }
  async function download() {
    const { exportJournalToDocx } = await import("@/lib/docx-export");
    await exportJournalToDocx({
      cadenceLabel: cadenceLabels[cadence],
      studentName: student!.name,
      studentNumber: student!.studentNumber,
      course: student!.course,
      companyName: company?.name ?? "",
      supervisorName: supervisor?.name ?? "",
      weekLabel: `${formatDate(context.start)} – ${formatDate(context.end)}`,
      dateLabel: formatDate(form.date),
      tasks: form.tasks,
      learnings: form.learnings,
      status: existing?.status,
      schoolName: state.schoolIdentity.name,
    });
  }
  const saveState =
    error || state.syncStatus === "error"
      ? "error"
      : saving || state.syncStatus === "saving"
        ? "saving"
        : edited
          ? "unsaved"
        : activeId
          ? "saved"
          : "idle";
  const locked = existing && !["draft", "rejected"].includes(existing.status);
  const activeJournal = myJournals.find((j) => j.id === activeId);
  // A legacy duplicate: another journal already covers this entry's period.
  const duplicateOf = activeJournal
    ? myJournals.find(
        (j) =>
          j.id !== activeJournal.id &&
          journalForPeriod([j], student.id, activeJournal.date, cadence),
      )
    : undefined;
  const ordered = [...myJournals].sort(
    (a, b) =>
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  const entryNumber = activeId
    ? ordered.findIndex((j) => j.id === activeId) + 1
    : myJournals.length + 1;
  return (
    <>
      <PageHeader
        breadcrumb="Journals"
        title={existing ? "Edit Journal" : "New Journal"}
        description="Write your entry. Attendance and account details are filled in for you."
        showBack
        actions={
          <Button
            variant="outline"
            className="lg:hidden"
            onClick={() => setRailOpen(true)}
          >
            <List className="size-4" />
            My Journals
          </Button>
        }
      />
      <div className="flex items-start gap-4">
        <aside className="hidden w-56 shrink-0 lg:block">
          <JournalListRail
            journals={myJournals}
            activeId={activeId}
            onSelect={(journal) => void select(journal)}
            onNew={() => void startNew()}
            schoolCadence={cadence}
            onDeleted={(id) => {
              if (id === activeId) {
                clearLocalDraft();
                state.navigate("student.journals");
              }
            }}
          />
        </aside>
        <div className="grid min-w-0 flex-1 gap-3">
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <div>
                <strong>{student.name}</strong>
                <span className="ml-2 text-xs text-muted-foreground">
                  Journal #{entryNumber || myJournals.length + 1}
                </span>
                <p className="mt-1 text-xs text-muted-foreground">
                  {student.studentNumber} · {student.course}
                </p>
              </div>
              <div className="text-xs text-muted-foreground">
                {company?.name ?? "Company pending"}
                <p className="mt-1">
                  Supervisor: {supervisor?.name ?? "Unassigned"}
                </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                {cadence === "weekly" ? (
                  <>
                    <Label htmlFor="jrnl-week">Which week?</Label>
                    <select
                      id="jrnl-week"
                      className="mt-1.5 min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={form.date}
                      disabled={Boolean(locked) || busy}
                      onChange={(event) => {
                        const picked = weekPickerOptions(
                          state.timeLogs,
                          state.journals,
                          student.id,
                          today,
                          cadence,
                        ).find((w) => w.date === event.target.value);
                        if (!picked) return;
                        // A week that already has a journal opens that
                        // journal — a second entry for the same week is
                        // never created.
                        if (
                          picked.journal &&
                          picked.journal.id !== activeId
                        ) {
                          state.navigate(
                            ["draft", "rejected"].includes(picked.journal.status)
                              ? "student.journal-new"
                              : "student.journal-view",
                            { journalId: picked.journal.id },
                          );
                          return;
                        }
                        update({ date: picked.date });
                      }}
                    >
                      {weekPickerOptions(
                        state.timeLogs,
                        state.journals,
                        student.id,
                        today,
                        cadence,
                      ).map((week) => (
                        <option key={week.date} value={week.date}>
                          {week.label}
                          {week.journal
                            ? week.journal.id === activeId
                              ? " — this entry"
                              : ` — ${week.journal.status === "draft" ? "draft saved" : week.journal.status === "rejected" ? "needs revision" : week.journal.status === "pending" ? "submitted" : "approved"}`
                            : ""}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {cadenceLabels[cadence]} ·{" "}
                      {journalWeekLabel(context.start, context.end)}
                    </p>
                  </>
                ) : (
                  <>
                    <Label htmlFor="jrnl-date">Period date</Label>
                    <Input
                      className="mt-1.5 min-h-11"
                      id="jrnl-date"
                      type="date"
                      value={form.date}
                      max={today}
                      disabled={Boolean(locked) || busy}
                      onChange={(event) =>
                        update({ date: event.target.value })
                      }
                    />
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {cadenceLabels[cadence]} · {formatDate(context.start)} –{" "}
                      {formatDate(context.end)}
                    </p>
                  </>
                )}
              </div>
              <div>
                <Label htmlFor="jrnl-hours">Rendered hours</Label>
                <Input
                  className="mt-1.5 min-h-11"
                  id="jrnl-hours"
                  type="number"
                  min={0}
                  step={0.25}
                  value={form.hours ?? String(context.hours)}
                  disabled={Boolean(locked) || busy}
                  onChange={(event) => update({ hours: event.target.value })}
                />
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Auto-filled from completed attendance — type the correct
                  number if it doesn't match.
                </p>
              </div>
              <div className="rounded-lg bg-primary/5 p-3">
                <p className="text-xs text-muted-foreground">
                  Cumulative through this period
                </p>
                <p className="mt-1 text-xl font-semibold">
                  {context.cumulativeHours - context.hours + effectiveHours}
                  <span className="text-sm font-normal text-muted-foreground">
                    {" "}
                    / {student.requiredHours}h
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Previous periods:{" "}
                  {Math.max(
                    0,
                    Math.round(
                      (context.cumulativeHours - context.hours) * 100,
                    ) / 100,
                  )}
                  h. Running clocks count after clock-out.
                </p>
              </div>
            </div>
            {effectiveHours === 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                No completed attendance for this period yet. You can type your
                rendered hours yourself, or choose a period with attendance.
              </p>
            )}
            {existing?.status === "rejected" && (
              <p className="mt-3 text-sm text-destructive">
                Revision requested: {existing.rejectionReason}
              </p>
            )}
            {locked && (
              <p className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                {existing?.status === "pending"
                  ? "This journal was submitted and is waiting for your supervisor's review. It is read-only for now."
                  : "This journal was approved by your supervisor. It is read-only."}
              </p>
            )}
            {duplicateOf && (
              <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                This entry shares its week with another journal (opened from
                My Journals). Only one journal per week is needed — you can
                delete this extra draft.
              </p>
            )}
          </section>
          {recovered && (
            <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
              We restored the text from your last visit — it had not reached
              the server yet. Nothing was lost.
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-destructive p-3 text-sm text-destructive"
            >
              {error}{" "}
              <button
                type="button"
                className="ml-2 min-h-11 underline"
                disabled={busy || saving}
                onClick={() => void saveAndNotify()}
              >
                Retry saving
              </button>
            </p>
          )}
          <JournalEditor
            title={`${cadenceLabels[cadence]} Journal`}
            subtitle={`${formatDate(context.start)} – ${formatDate(context.end)} · ${payload.hours}h rendered`}
            docUrl={
              existing?.docUrl ||
              "" ||
              undefined
            }
            tasks={form.tasks}
            learnings={form.learnings}
            onChangeTasks={(tasks) => update({ tasks })}
            onChangeLearnings={(learnings) => update({ learnings })}
            saveState={saveState}
            readOnly={Boolean(locked)}
            disabled={busy}
            onDownloadWord={download}
          />
        </div>
      </div>
      <ActionBar className="static lg:sticky">
        <Button
          variant="ghost"
          disabled={busy || Boolean(locked)}
          onClick={async () => {
            if (edited) {
              try {
                await save();
              } catch {
                return;
              }
            }
            state.navigate("student.journals");
          }}
        >
          Back to journals
        </Button>
        {duplicateOf && !locked && (
          <Button
            variant="outline"
            className="text-destructive hover:text-destructive"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="size-4" />
            Delete this extra draft
          </Button>
        )}
        <Button
          variant="outline"
          disabled={busy || Boolean(locked)}
          onClick={() => void saveAndNotify()}
        >
          <Save className="size-4" />
          {busy ? "Saving…" : "Save Draft"}
        </Button>
        <Button
          disabled={busy || Boolean(locked) || !form.date || effectiveHours <= 0}
          onClick={() => {
            if (!form.tasks.trim() || !form.learnings.trim()) {
              setError(
                "Complete Tasks Performed and Learnings & Reflections before submitting.",
              );
              return;
            }
            void submit();
          }}
        >
          <Send className="size-4" />
          Submit for Approval
        </Button>
      </ActionBar>
      <Sheet open={railOpen} onOpenChange={setRailOpen}>
        <SheetContent side="left" className="overflow-y-auto px-4">
          <SheetHeader>
            <SheetTitle>My Journals</SheetTitle>
          </SheetHeader>
          <JournalListRail
            journals={myJournals}
            activeId={activeId}
            onSelect={(journal) => void select(journal)}
            onNew={() => void startNew()}
            schoolCadence={cadence}
            onDeleted={(id) => {
              if (id === activeId) {
                clearLocalDraft();
                state.navigate("student.journals");
              }
            }}
          />
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this extra draft?"
        description="This week only needs one journal. The draft's text will be removed. Submitted journals cannot be deleted here."
        confirmLabel="Delete draft"
        destructive
        onConfirm={() => void deleteDuplicateDraft()}
      />
    </>
  );
}
export default JournalForm;
