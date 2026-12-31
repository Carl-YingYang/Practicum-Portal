"use client";
import * as React from "react";
import {
  runQueuedAction,
  useActionRunner,
} from "@/components/portal/shared/action-feedback";
import { AttendanceCorrections, CorrectionRequestModal } from "./attendance-corrections";
import { useAppStore } from "@/store/use-app-store";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { StatCard } from "@/components/portal/shared/stat-card";
import { DataTable, type Column } from "@/components/portal/shared/data-table";
import { EmptyState } from "@/components/portal/shared/empty-state";
import { WeeklyGroupedSessions } from "@/components/portal/shared/weekly-grouped-sessions";
import { JibbleTimesheetGrid } from "@/components/portal/shared/jibble-timesheet-grid";
import { CentralizedTimesheetLauncher } from "@/components/portal/shared/centralized-timesheet-launcher";
import { CentralizedTimesheetDocument } from "@/components/portal/shared/centralized-timesheet-document";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Timer,
  LogIn,
  LogOut,
  Trash2,
  CalendarDays,
  Clock,
  Hourglass,
  TrendingUp,
  Play,
  Square,
  FileSpreadsheet,
  FileType2,
  Coffee,
  Pencil,
} from "lucide-react";
import {
  activeTimeLog,
  completedTimeLogsForUser,
  elapsedMs,
  formatDate,
  formatDuration,
  formatTime,
  formatTimer,
  getCompany,
  getStudent,
  getSupervisor,
  hoursPercent,
  todaysTimeLogs,
  totalCompletedTimeMs,
  weeklyTimeMs,
} from "@/lib/selectors";
import {
  ROLE_LABELS,
  sessionWorkMs,
  type Role,
  type TimeLog,
} from "@/lib/types";
import { toast } from "sonner";
import { downloadCsv, downloadPdfReport } from "@/lib/client-pdf";
import { cn } from "@/lib/utils";
/** Hook that re-renders every `intervalMs` (default 1s) — used for the live timer. */
function useTicker(intervalMs = 1000): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
/**
 * Resolve the clocking entity id + role for the currently logged-in user.
 *   - student     → userId = student record id (e.g. "s1"), role = "student"
 *   - supervisor  → userId = supervisor record id (e.g. "sup1"), role = "supervisor"
 *   - coordinator → userId = user id (e.g. "u-coord"), role = "coordinator"
 */
function resolveClockEntity(
  currentUser: {
    id: string;
    role: Role;
    studentId?: string;
    supervisorId?: string;
    coordinatorId?: string;
  } | null,
): {
  userId: string;
  role: Role;
} | null {
  if (!currentUser) return null;
  if (currentUser.role === "student" && currentUser.studentId) {
    return { userId: currentUser.studentId, role: "student" };
  }
  if (currentUser.role === "supervisor" && currentUser.supervisorId) {
    return { userId: currentUser.supervisorId, role: "supervisor" };
  }
  return {
    userId: currentUser.coordinatorId ?? currentUser.id,
    role: currentUser.role,
  };
}
interface TimeClockViewProps {
  /** Override the page breadcrumb + description. Defaults are role-aware. */
  breadcrumb?: string;
  description?: string;
}
export function TimeClockView({ breadcrumb, description }: TimeClockViewProps) {
  const currentUser = useAppStore((s) => s.currentUser);
  const students = useAppStore((s) => s.students);
  const companies = useAppStore((s) => s.companies);
  const supervisors = useAppStore((s) => s.supervisors);
  const timeLogs = useAppStore((s) => s.timeLogs);
  const schoolAutoOut = useAppStore((s) => s.schoolIdentity.autoOutTime);
  const clockIn = useAppStore((s) => s.clockIn);
  const clockOut = useAppStore((s) => s.clockOut);
  const deleteTimeLog = useAppStore((s) => s.deleteTimeLog);
  const startBreak = useAppStore((s) => s.startBreak);
  const endBreak = useAppStore((s) => s.endBreak);
  const discardOwnSession = useAppStore((s) => s.discardOwnSession);
  const entity = resolveClockEntity(currentUser);
  const now = useTicker(1000);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState("");
  const saveLock = React.useRef(false);
  const [note, setNote] = React.useState("");
  const [outNote, setOutNote] = React.useState("");
  const [tab, setTab] = React.useState<"clock" | "timesheet">("clock");
  // "Automatically time me out at" — the coordinator's school default; the
  // server also enforces a hard stop if the browser never comes back.
  const [autoOut, setAutoOut] = React.useState(schoolAutoOut ?? "20:00");
  // A tapped log opens the centered clock-out correction modal.
  const [correctionTarget, setCorrectionTarget] = React.useState<TimeLog | null>(
    null,
  );
  // Hooks must run on EVERY render — declared before the early returns below.
  const runAction = useActionRunner();
  if (!entity) {
    return (
      <EmptyState
        icon={Timer}
        title="Unable to load time clock"
        description="We couldn't resolve your user record."
      />
    );
  }
  const { userId, role } = entity;
  const student = role === "student" ? getStudent(students, userId) : undefined;
  // Resolve company + supervisor for the centralized timesheet header.
  const studentCompany = student
    ? getCompany(companies, student.companyId)
    : undefined;
  const studentSupervisor = student?.supervisorId
    ? getSupervisor(supervisors, student.supervisorId)
    : undefined;
  const active = activeTimeLog(timeLogs, userId);
  const allLogs = completedTimeLogsForUser(timeLogs, userId);
  const today = todaysTimeLogs(timeLogs, userId);
  const weekMs = weeklyTimeMs(timeLogs, userId, now);
  const todayMs = today.reduce(
    (sum, t) => sum + sessionWorkMs(t, now),
    0,
  );
  const totalMs = totalCompletedTimeMs(timeLogs, userId);
  const pct = student ? hoursPercent(student) : null;
  const isStudent = role === "student";
  const roleLabel = ROLE_LABELS[role];
  const defaultDescription = isStudent
    ? "Track your practicum hours with clock-in and clock-out sessions."
    : `Track your ${roleLabel.toLowerCase()} work hours with clock-in and clock-out sessions.`;
  async function saveClock(action: () => void, success: string, working: string) {
    if (saveLock.current) return false;
    saveLock.current = true;
    setSaveError("");
    const ok = await runQueuedAction(runAction, { working, success }, action);
    if (!ok)
      setSaveError(
        "The session could not be saved. Use Try again in the message, or check your connection.",
      );
    saveLock.current = false;
    setSaving(false);
    return ok;
  }
  const handleClockIn = () =>
    void saveClock(() => {
      clockIn(userId, role, note.trim() || undefined, autoOut);
    }, "Clocked in. Your attendance is saved.", "Starting your clock-in...").then((ok) => {
      if (ok) setNote("");
    });
  const handleClockOut = () =>
    void saveClock(() => {
      clockOut(userId, outNote.trim() || undefined);
    }, "Clocked out. Your attendance is saved.", "Ending your session...").then((ok) => {
      if (ok) setOutNote("");
    });
  const onBreak = !!active && (active.breaks ?? []).some((b) => !b.endAt);
  // "Continue" after an accidental stop earlier the same day.
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const hasSessionToday = allLogs.some(
    (t) => Date.parse(t.clockInAt) >= dayStart.getTime(),
  );
  const handleStartBreak = () =>
    void saveClock(() => {
      startBreak(userId);
    }, "Break started. Your timer is paused.", "Starting your break...");
  const handleEndBreak = () =>
    void saveClock(() => {
      endBreak(userId);
    }, "Welcome back. Your timer is running again.", "Resuming work...");
  const handleDiscard = async (log: TimeLog) => {
    const ok = await runQueuedAction(
      runAction,
      {
        confirm: {
          title: "Discard this accidental session?",
          description: `It lasted under a minute (${formatDate(log.clockInAt)}). Removing it keeps your hours honest. This is recorded in the activity log.`,
          confirmLabel: "Discard session",
          destructive: true,
        },
        working: "Discarding the session...",
        success: "Session discarded.",
        errorHint:
          "Nothing was removed yet. Check your connection and try again.",
      },
      () => discardOwnSession(log.id),
    );
    if (!ok)
      setSaveError(
        "The session was not discarded. Anything you typed is still here.",
      );
  };
  const handleDelete = async (log: TimeLog) => {
    const ok = await runQueuedAction(
      runAction,
      {
        confirm: {
          title: "Delete this session?",
          description: `This will permanently remove the session from ${formatDate(log.clockInAt)} (${formatDuration(sessionWorkMs(log))} work). This action cannot be undone.`,
          confirmLabel: "Delete session",
          destructive: true,
        },
        working: "Deleting the session...",
        success: "Session deleted.",
        errorHint:
          "Nothing was deleted yet. Check your connection and try again.",
      },
      () => deleteTimeLog(log.id),
    );
    if (!ok)
      setSaveError(
        "The session was not deleted. Anything you typed is still here.",
      );
  };
  const columns: Column<TimeLog>[] = [
    {
      key: "date",
      header: "Date",
      cell: (t) => (
        <div className="flex flex-col">
          <span className="text-sm font-medium text-foreground">
            {formatDate(t.clockInAt)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {formatTime(t.clockInAt)} → {formatTime(t.clockOutAt)}
          </span>
          {t.autoTimedOut && (
            <span className="mt-0.5 w-fit rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              Auto timed out
            </span>
          )}
          {t.overLimit && (
            <span className="mt-0.5 w-fit rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-900 dark:bg-red-950/50 dark:text-red-200">
              Over 16 h — needs correction
            </span>
          )}
        </div>
      ),
      sortValue: (t) => t.clockInAt,
    },
    {
      key: "duration",
      header: "Duration",
      cell: (t) => (
        <span className="font-mono text-sm font-medium tabular-nums text-foreground">
          {formatDuration(sessionWorkMs(t))}
        </span>
      ),
      sortValue: (t) => sessionWorkMs(t),
      align: "right",
    },
    {
      key: "note",
      header: "Note",
      hideOnMobile: true,
      cell: (t) =>
        t.note ? (
          <span className="line-clamp-1 text-sm text-muted-foreground">
            {t.note}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground/50">—</span>
        ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (t) => {
        const tiny =
          !!t.clockOutAt &&
          sessionWorkMs(t, Date.parse(t.clockOutAt)) < 60000;
        const canDelete = role !== "student";
        if (!canDelete && !tiny) return null;
        return (
          <div className="flex justify-end gap-1">
            {tiny && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                disabled={saving}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDiscard(t);
                }}
                aria-label="Discard accidental session"
              >
                Discard
              </Button>
            )}
            {canDelete && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                disabled={!!t.corrections?.length || saving}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDelete(t);
                }}
                aria-label="Delete session"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];
  return (
    <>
      <PageHeader
        breadcrumb={breadcrumb ?? "Time Clock"}
        description={description ?? defaultDescription}
        actions={
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5 shadow-sm">
            <button
              type="button"
              onClick={() => setTab("clock")}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                tab === "clock"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Clock
            </button>
            <button
              type="button"
              onClick={() => setTab("timesheet")}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                tab === "timesheet"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Timesheet
            </button>
          </div>
        }
      />

      {tab === "timesheet" ? (
        <div className="space-y-4">
          {/* Action bar — centralized timesheet launcher + CSV quick-export */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">
                Centralized Intern Timesheet
              </h2>
              <p className="text-xs text-muted-foreground">
                Auto-generated from your clock-in/out sessions. Clean format
                ready for download and submission.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const head = [
                    "Date",
                    "Day",
                    "Time In",
                    "Time Out",
                    "Hours Rendered",
                  ];
                  const body = allLogs
                    .filter((l) => l.clockOutAt)
                    .sort((a, b) => a.clockInAt.localeCompare(b.clockInAt))
                    .map((log) => {
                      const d = new Date(log.clockInAt);
                      const ms = sessionWorkMs(log);
                      const min = Math.round(ms / 60000);
                      return [
                        d.toLocaleDateString("en-US", {
                          month: "short",
                          day: "2-digit",
                          year: "numeric",
                        }),
                        d.toLocaleDateString("en-US", { weekday: "long" }),
                        formatTime(log.clockInAt),
                        log.clockOutAt ? formatTime(log.clockOutAt) : "—",
                        `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`,
                      ];
                    });
                  const file = downloadCsv(
                    `timesheet-${new Date().toISOString().slice(0, 10)}`,
                    head,
                    body,
                  );
                  toast.success("Quick CSV exported", {
                    description: `${allLogs.length} sessions → ${file}`,
                  });
                }}
                disabled={allLogs.length === 0}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Quick CSV
              </Button>
              {isStudent && student && (
                <CentralizedTimesheetLauncher
                  trigger={
                    <Button size="sm" className="gap-1.5">
                      <FileType2 className="h-4 w-4" />
                      Generate Timesheet
                    </Button>
                  }
                  companyName={studentCompany?.name ?? "Practicum Host Company"}
                  student={student}
                  supervisorName={studentSupervisor?.name}
                  sessions={allLogs}
                  institutionName="Practicum Evaluation Portal"
                />
              )}
            </div>
          </div>

          {/* Inline preview of the centralized timesheet document */}
          {isStudent && student ? (
            <div className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
              <div className="border-b border-border bg-muted/30 px-4 py-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Live preview · auto-built from your time clock data
                </p>
              </div>
              <div className="max-h-[70vh] overflow-auto p-4 sm:p-6">
                <CentralizedTimesheetDocument
                  companyName={studentCompany?.name ?? "Practicum Host Company"}
                  student={student}
                  supervisorName={studentSupervisor?.name}
                  sessions={allLogs}
                  institutionName="Practicum Evaluation Portal"
                />
              </div>
            </div>
          ) : (
            <JibbleTimesheetGrid
              sessions={allLogs}
              entityLabel={`${roleLabel} time tracking`}
              ownerUserId={userId}
              ownerRole={role}
            />
          )}

          <p className="rounded-lg border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground">
            <Clock className="mr-1 inline h-3 w-3" />
            This timesheet auto-populates from your clock-in/out sessions — no
            manual entry needed. Click “Generate Timesheet” to pick a date range
            and download a clean PDF or CSV for submission.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* HERO: Clock-in / clock-out widget */}
          <SectionCard noPadding contentClassName="p-0">
            <div
              className={cn(
                "relative overflow-hidden rounded-t-xl border-b border-border/60 p-6 transition-colors sm:p-8",
                active
                  ? "bg-gradient-to-br from-teal-50 to-emerald-50/40 dark:from-teal-950/30 dark:to-emerald-950/20"
                  : "bg-muted/30",
              )}
            >
              {/* status pill */}
              <div className="flex items-center justify-between gap-3">
                <span
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset",
                    active
                      ? "bg-emerald-100 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900/60"
                      : "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:ring-slate-700",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      active ? "animate-pulse bg-emerald-500" : "bg-slate-400",
                    )}
                  />
                  {active ? "On the clock" : "Clocked out"}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {new Date().toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>

              {/* big timer / status */}
              <div className="mt-5 flex flex-col items-center text-center sm:mt-6">
                {active ? (
                  <>
                    <p className="font-mono break-all text-4xl font-bold tabular-nums tracking-tight text-foreground sm:text-6xl">
                      {formatTimer(elapsedMs(active, now))}
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Clocked in at {formatTime(active.clockInAt)}
                      {active.note ? ` · ${active.note}` : ""}
                    </p>
                    {active.autoTimeOutAt && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Automatically times out at{" "}
                        {formatTime(active.autoTimeOutAt)} — you can keep
                        working past it by clocking out normally before then.
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="font-heading text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                      Ready to start?
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {isStudent
                        ? "Clock in to begin tracking your practicum hours for today."
                        : `Clock in to begin tracking your ${roleLabel.toLowerCase()} work hours for today.`}
                    </p>
                  </>
                )}
              </div>

              {active && elapsedMs(active, now) >= 12 * 3600000 && (
                <p
                  role="status"
                  className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  This session has been running for over 12 hours. If you forgot
                  to stop it, request a clock-out correction below. Time keeps
                  counting until clock-out or an approved correction.
                </p>
              )}
              {saveError && (
                <p
                  role="alert"
                  className="mt-3 break-words text-sm text-destructive"
                >
                  {saveError}
                </p>
              )}
              {/* action + note */}
              <div className="mt-6 flex flex-col gap-3 sm:mx-auto sm:max-w-md">
                {!active && (
                  <>
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="in-note"
                        className="text-[13px] font-medium"
                      >
                        What are you working on?{" "}
                        <span className="text-muted-foreground/60">
                          (optional)
                        </span>
                      </Label>
                      <Input
                        id="in-note"
                        placeholder={
                          isStudent
                            ? "e.g. Feature development, onboarding…"
                            : "e.g. Intern mentoring, evaluation review…"
                        }
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="h-10"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="auto-out"
                        className="text-[13px] font-medium"
                      >
                        Automatically time me out at
                      </Label>
                      <Input
                        id="auto-out"
                        type="time"
                        value={autoOut}
                        onChange={(e) => setAutoOut(e.target.value)}
                        className="h-10"
                      />
                      <p className="text-xs text-muted-foreground">
                        Forgot to clock out? The portal ends the session at
                        this time for you, so hours stay honest. Sessions can
                        never run longer than 16 hours.
                      </p>
                    </div>
                  </>
                )}
                {active && (
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="out-note"
                      className="text-[13px] font-medium"
                    >
                      Add a note to this session{" "}
                      <span className="text-muted-foreground/60">
                        (optional)
                      </span>
                    </Label>
                    <Textarea
                      id="out-note"
                      placeholder="Summary of what you accomplished…"
                      value={outNote}
                      onChange={(e) => setOutNote(e.target.value)}
                      rows={2}
                      className="resize-none"
                    />
                  </div>
                )}
                {active && onBreak ? (
                  <Button
                    size="lg"
                    className="h-14 w-full text-lg"
                    disabled={saving}
                    onClick={handleEndBreak}
                  >
                    <Play className="h-5 w-5" fill="currentColor" />
                    {saving ? "Saving…" : "Resume work"}
                  </Button>
                ) : active ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      className="h-12 text-base"
                      disabled={saving}
                      onClick={handleStartBreak}
                    >
                      <Coffee className="h-4 w-4" />
                      {saving ? "Saving…" : "Take a break"}
                    </Button>
                    <Button
                      size="lg"
                      variant="destructive"
                      className="h-12 text-base"
                      disabled={saving}
                      onClick={handleClockOut}
                    >
                      <Square className="h-4 w-4" fill="currentColor" />
                      {saving ? "Saving…" : "End my day"}
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="lg"
                    className="h-14 w-full text-lg"
                    disabled={saving}
                    onClick={handleClockIn}
                  >
                    <Play className="h-5 w-5" fill="currentColor" />
                    {saving ? "Saving…" : hasSessionToday ? "Continue" : "Clock In"}
                  </Button>
                )}
              </div>
            </div>

            {/* mini quick-stats strip */}
            <div className="grid grid-cols-3 divide-x divide-border/60">
              <QuickStat
                icon={Clock}
                label="Today"
                value={formatDuration(todayMs)}
                sub={`${today.length} session${today.length === 1 ? "" : "s"}`}
              />
              <QuickStat
                icon={CalendarDays}
                label="This week"
                value={formatDuration(weekMs)}
                sub="Last 7 days"
              />
              <QuickStat
                icon={Hourglass}
                label={isStudent ? "Total logged" : "All-time"}
                value={
                  isStudent
                    ? `${student?.loggedHours ?? 0}h`
                    : formatDuration(totalMs)
                }
                sub={
                  isStudent
                    ? `${pct}% of ${student?.requiredHours ?? 0}h required`
                    : `${allLogs.length} session${allLogs.length === 1 ? "" : "s"}`
                }
              />
            </div>
          </SectionCard>

          {/* Stat cards row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Today"
              value={formatDuration(todayMs)}
              icon={Clock}
              tone="teal"
              hint={`${today.length} session${today.length === 1 ? "" : "s"} today`}
            />
            <StatCard
              label="This Week"
              value={formatDuration(weekMs)}
              icon={TrendingUp}
              tone="emerald"
              hint="Rolling 7-day total"
            />
            {isStudent ? (
              <StatCard
                label="Progress"
                value={`${pct}%`}
                icon={Hourglass}
                tone="amber"
                hint={`${student?.loggedHours ?? 0}h / ${student?.requiredHours ?? 0}h required`}
              />
            ) : (
              <StatCard
                label="All-Time Total"
                value={formatDuration(totalMs)}
                icon={Hourglass}
                tone="amber"
                hint={`${allLogs.length} completed session${allLogs.length === 1 ? "" : "s"}`}
              />
            )}
          </div>

          {/* Today's sessions */}
          <SectionCard
            title="Today's Sessions"
            description={new Date().toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
            noPadding
          >
            {today.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={LogIn}
                  title="No sessions today"
                  description="Clock in above to start your first session of the day."
                />
              </div>
            ) : (
              <DataTable
                columns={columns.filter((c) => c.key !== "note")}
                rows={today}
                getRowId={(t) => t.id}
                defaultSortKey="date"
                defaultSortDir="desc"
                mobileCard={(t) => (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">
                        {formatDate(t.clockInAt)}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {formatTime(t.clockInAt)} → {formatTime(t.clockOutAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm font-bold tabular-nums text-foreground">
                        {formatDuration(sessionWorkMs(t))}
                      </p>
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Duration
                      </p>
                    </div>
                  </div>
                )}
                emptyState={
                  <div className="p-5">
                    <EmptyState icon={LogIn} title="No sessions today" />
                  </div>
                }
              />
            )}
          </SectionCard>

          {/* Full history — grouped by week with subtotals */}
          <SectionCard
            title="Session History"
            description={`${allLogs.length} completed session${allLogs.length === 1 ? "" : "s"} · grouped by week`}
            noPadding
            contentClassName="p-0"
          >
            <WeeklyGroupedSessions
              sessions={allLogs}
              renderRowAction={(t) => (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    disabled={!!t.corrections?.some(
                      (c) => c.status === "pending",
                    )}
                    onClick={() => setCorrectionTarget(t)}
                    aria-label="Request clock-out correction"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    disabled={!!t.corrections?.length || saving}
                    onClick={() => void handleDelete(t)}
                    aria-label="Delete session"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
              emptyState={
                <div className="p-5">
                  <EmptyState
                    icon={Timer}
                    title="No sessions yet"
                    description="Your completed clock-in/out sessions will appear here, grouped by week."
                  />
                </div>
              }
            />
          </SectionCard>
        </div>
      )}

      {isStudent && <AttendanceCorrections userId={userId} />}

      {isStudent && (
        <CorrectionRequestModal
          key={correctionTarget?.id ?? "none"}
          log={correctionTarget}
          open={correctionTarget !== null}
          onOpenChange={(open) => {
            if (!open) setCorrectionTarget(null);
          }}
        />
      )}
    </>
  );
}
function QuickStat({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Clock;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1 px-3 py-4 text-center">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="font-mono text-lg font-bold tabular-nums text-foreground">
        {value}
      </p>
      <p className="text-[11px] text-muted-foreground">{sub}</p>
    </div>
  );
}
export default TimeClockView;
