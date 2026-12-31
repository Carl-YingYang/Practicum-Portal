"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Clock, Play, Square } from "lucide-react";
import {
  runQueuedAction,
  useActionRunner,
} from "@/components/portal/shared/action-feedback";
import { Button } from "@/components/ui/button";
import { configuredTerm } from "@/lib/academic-term";
import { useAppStore } from "@/store/use-app-store";
import {
  activeTimeLog,
  elapsedMs,
  formatTimer,
  assignedFormsForUser,
  submissionFor,
} from "@/lib/selectors";
import { ROLE_LABELS, type Role, type ViewKey } from "@/lib/types";
import { FirstUseChecklist } from "./first-use-checklist";

export function EditorialDashboard({ role }: { role: Role }) {
  const state = useAppStore();
  const runAction = useActionRunner();
  const {
    currentUser: user,
    students,
    journals,
    evaluations,
    timeLogs,
    formDocuments,
    formAssignments,
    formSubmissions,
    schoolIdentity,
    navigate,
  } = state;
  const [now, setNow] = useState(() => Date.now());
  const [linkRequests, setLinkRequests] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // Supervisors: number of students waiting to be accepted/declined.
  useEffect(() => {
    if (role !== "supervisor") return;
    let alive = true;
    void (async () => {
      try {
        const response = await fetch("/api/link-requests", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        if (alive) setLinkRequests((payload.requests ?? []).length);
      } catch {
        // The task card simply does not appear when the request fails.
      }
    })();
    return () => {
      alive = false;
    };
  }, [role]);
  if (!user) return null;
  const student = students.find((s) => s.id === user.studentId);
  const cohort = students.filter((s) =>
    role === "student"
      ? s.id === user.studentId
      : role === "supervisor"
        ? s.supervisorId === user.supervisorId
        : true,
  );
  const ids = new Set(cohort.map((s) => s.id));
  const myJournals = journals.filter((j) => ids.has(j.studentId));
  const pending = myJournals.filter((j) => j.status === "pending");
  const revisions = myJournals.filter((j) => j.status === "rejected");
  const approved = myJournals.filter((j) => j.status === "approved");
  const myEvals = evaluations.filter(
    (e) => ids.has(e.studentId) && e.status === "submitted",
  );
  const assigned = assignedFormsForUser(formDocuments, formAssignments, user);
  const outstandingForms = assigned.filter(
    ({ form }) =>
      !["approved", "submitted", "under_review"].includes(
        submissionFor(formSubmissions, form.id, user.id)?.status ??
          "not_started",
      ),
  );
  const totalHours = cohort.reduce((sum, s) => sum + s.loggedHours, 0);
  const required = cohort.reduce((sum, s) => sum + s.requiredHours, 0);
  const pct = required
    ? Math.min(100, Math.round((totalHours / required) * 100))
    : 0;
  const session = student ? activeTimeLog(timeLogs, student.id) : undefined;
  const visible = schoolIdentity.visibleCards;
  const stats =
    role === "student"
      ? [
          {
            label: "Attendance hours",
            value: `${totalHours.toFixed(1)}`,
            detail: `of ${required} required`,
          },
          {
            label: "Approved journals",
            value: `${approved.length}`,
            detail: "reviewed by your supervisor",
          },
          {
            label: "Forms to complete",
            value: `${outstandingForms.length}`,
            detail: "assigned to your account",
          },
        ]
      : [
          {
            label:
              role === "supervisor" ? "Assigned interns" : "Active students",
            value: `${cohort.filter((s) => s.status === "active").length}`,
            detail: "in your workspace",
          },
          {
            label: "Pending journals",
            value: `${pending.length}`,
            detail: "awaiting supervisor review",
          },
          {
            label: "Total student hours",
            value: `${totalHours.toFixed(1)}`,
            detail: "from completed attendance",
          },
        ];
  // ------------------------------------------------------------------
  // "What do I do now?" — the role's pending tasks, one button each.
  // ------------------------------------------------------------------
  const unassignedStudents = students.filter((s) => !s.supervisorId);
  const pendingAccounts = [
    ...students,
    ...state.supervisors,
    ...state.coordinators,
  ].filter((a) => a.accountStatus === "pending").length;
  const missingForms = formAssignments.filter(
    (a) =>
      !a.retired &&
      !formSubmissions.some(
        (s) =>
          s.assignmentId === a.id &&
          ["submitted", "under_review", "approved"].includes(s.status),
      ),
  ).length;
  const internsNeedingEval = cohort.filter(
    (s) => !myEvals.some((e) => e.studentId === s.id),
  ).length;
  const tasks: {
    label: string;
    detail: string;
    view: ViewKey;
    params?: Record<string, string>;
  }[] = [];
  if (role === "student") {
    tasks.push({
      label: session ? "Clock out" : "Clock in",
      detail: session
        ? "Your session is running right now."
        : "Start today's work session.",
      view: "student.time-clock",
    });
    tasks.push({
      label: "Write your journal",
      detail: myJournals.some((j) => j.status === "draft")
        ? "You have a saved draft to continue."
        : "A short entry for today's work.",
      view: "student.journal-new",
    });
    if (outstandingForms.length)
      tasks.push({
        label: "Answer your forms",
        detail: `${outstandingForms.length} form${outstandingForms.length === 1 ? "" : "s"} waiting for your answers.`,
        view: "student.forms",
      });
    for (const j of revisions.slice(0, 2))
      tasks.push({
        label: "Fix your journal",
        detail: j.rejectionReason || j.date,
        view: "student.journal-new",
        params: { journalId: j.id },
      });
  } else if (role === "supervisor") {
    if (linkRequests)
      tasks.push({
        label: "Review student requests",
        detail: `${linkRequests} student${linkRequests === 1 ? "" : "s"} waiting for your answer.`,
        view: "supervisor.requests",
      });
    if (pending.length)
      tasks.push({
        label: "Review journals",
        detail: `${pending.length} journal${pending.length === 1 ? "" : "s"} waiting for your approval.`,
        view: "supervisor.journals",
      });
    if (outstandingForms.length)
      tasks.push({
        label: "Answer your forms",
        detail: `${outstandingForms.length} form${outstandingForms.length === 1 ? "" : "s"} assigned to you.`,
        view: "supervisor.forms",
      });
    if (internsNeedingEval)
      tasks.push({
        label: "Write evaluations",
        detail: `${internsNeedingEval} intern${internsNeedingEval === 1 ? "" : "s"} without one.`,
        view: "supervisor.evaluations",
      });
  } else {
    if (pendingAccounts)
      tasks.push({
        label: "Approve new accounts",
        detail: `${pendingAccounts} sign-up${pendingAccounts === 1 ? "" : "s"} waiting for your approval.`,
        view: "coordinator.user-management",
      });
    if (unassignedStudents.length)
      tasks.push({
        label: "Place students with a supervisor",
        detail: `${unassignedStudents.length} student${unassignedStudents.length === 1 ? "" : "s"} without one.`,
        view: "coordinator.students",
      });
    if (missingForms)
      tasks.push({
        label: "Follow up on forms without answers",
        detail: `${missingForms} form${missingForms === 1 ? "" : "s"} still waiting.`,
        view: "coordinator.forms",
      });
  }

  return (
    <div className="space-y-7">
      {/* Student cover — the coordinator-assigned school banner, applied
          automatically. No per-user configuration, so nothing conflicts. */}
      {role === "student" && schoolIdentity.heroImage && (
        <div className="relative overflow-hidden rounded-xl border border-border">
          <img
            src={schoolIdentity.heroImage}
            alt=""
            className="h-36 w-full object-cover sm:h-44"
          />
          <div className="absolute inset-0 bg-slate-950/30" />
          <div className="absolute bottom-0 left-0 flex items-center gap-2 p-3">
            {schoolIdentity.logoDataUrl && (
              <img
                src={schoolIdentity.logoDataUrl}
                alt=""
                className="h-9 w-9 rounded-lg bg-white/90 object-contain p-1"
              />
            )}
            <div>
              <p className="text-sm font-semibold text-white">
                {schoolIdentity.name}
              </p>
              {schoolIdentity.tagline && (
                <p className="text-[11px] text-white/80">
                  {schoolIdentity.tagline}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      <section className="flex flex-col justify-between gap-5 border-b border-border pb-7 sm:flex-row sm:items-end">
        <div>
          <p className="editorial-eyebrow">{ROLE_LABELS[role]} / Overview</p>
          <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-[-.05em] md:text-5xl">
            Hello,{" "}
            {
              user.name
                .replace(/^(Prof\.|Dr\.|Engr\.|Mr\.|Ms\.|Mrs\.)\s*/i, "")
                .split(" ")[0]
            }
            <span className="text-[var(--brand-accent)]">.</span>
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            {role === "student"
              ? "Small steps today. A stronger career tomorrow."
              : "A clear view of the work, and what comes next."}
          </p>
        </div>
      </section>
      <section className="editorial-sheet">
        <div className="editorial-section-heading">
          <h2>What do I do now?</h2>
          <span>01 / To-do</span>
        </div>
        {tasks.length ? (
          tasks.map((t, i) => (
            <button
              key={`${t.label}-${i}`}
              className="editorial-item"
              onClick={() => navigate(t.view, t.params)}
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{t.label}</p>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {t.detail}
                </p>
              </div>
              <ArrowUpRight className="size-4 shrink-0" />
            </button>
          ))
        ) : (
          <div className="p-6">
            <p className="text-sm font-medium">You're all caught up.</p>
            <p className="mt-2 text-xs text-muted-foreground">
              New tasks will appear here.
            </p>
          </div>
        )}
      </section>
      <FirstUseChecklist role={role} />
      <div className="grid border-y border-border sm:grid-cols-3">
        {stats.map((s) => (
          <div
            key={s.label}
            className="border-b border-border py-5 sm:border-b-0 sm:border-r sm:px-5 first:sm:pl-0 last:border-0"
          >
            <p className="editorial-eyebrow">{s.label}</p>
            <p className="mt-2 text-4xl font-medium tracking-[-.04em] tabular-nums">
              {s.value}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{s.detail}</p>
          </div>
        ))}
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-6">
          {(role !== "student" || visible?.timesheet !== false) && (
            <section className="editorial-sheet">
              <div className="editorial-section-heading">
                <h2>
                  {role === "student" ? "Your progress" : "Intern progress"}
                </h2>
                <button
                  onClick={() =>
                    navigate(
                      role === "student"
                        ? "student.time-clock"
                        : role === "supervisor"
                          ? "supervisor.interns"
                          : "coordinator.timesheets",
                    )
                  }
                  className="inline-flex items-center gap-1"
                >
                  View all <ArrowUpRight className="size-3" />
                </button>
              </div>
              <div className="p-5">
                <div className="flex items-end justify-between">
                  <p className="text-sm">Completed attendance</p>
                  <p className="text-3xl font-medium tracking-tight tabular-nums">
                    {pct}%
                  </p>
                </div>
                <div
                  role="progressbar"
                  aria-label="Attendance progress"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-4 h-2 bg-muted"
                >
                  <div
                    className="h-full bg-[var(--brand-accent)]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  {Math.max(0, required - totalHours).toFixed(1)} hours
                  remaining. Journal approval records feedback; hours come from
                  attendance.
                </p>
              </div>
              {role !== "student" &&
                cohort.slice(0, 4).map((s) => (
                  <button
                    key={s.id}
                    className="editorial-item"
                    onClick={() =>
                      navigate(
                        role === "supervisor"
                          ? "supervisor.intern-view"
                          : "coordinator.student-view",
                        { studentId: s.id },
                      )
                    }
                  >
                    <div>
                      <p className="text-sm font-medium">{s.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {s.course} ·{" "}
                        {s.supervisorId ? "Assigned" : "Awaiting deployment"}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums">
                      {s.loggedHours.toFixed(1)} / {s.requiredHours} h
                    </span>
                  </button>
                ))}
            </section>
          )}
          {(role !== "student" || visible?.evaluations !== false) && (
            <section className="flex flex-col items-start justify-between gap-4 border-y border-border py-5 sm:flex-row sm:items-center">
              <div>
                <p className="editorial-eyebrow">Performance / Feedback</p>
                <p className="mt-2 text-sm">
                  {myEvals.length} submitted{" "}
                  {myEvals.length === 1 ? "evaluation" : "evaluations"}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => navigate(`${role}.evaluations` as ViewKey)}
              >
                Open evaluations <ArrowUpRight className="size-4" />
              </Button>
            </section>
          )}
        </div>
        <aside className="min-w-0 space-y-6">
          <section className="editorial-sheet">
            {schoolIdentity.heroImage && (
              <img
                src={schoolIdentity.heroImage}
                alt=""
                className="h-36 w-full object-cover"
              />
            )}
            <div className="p-5">
              <p className="editorial-eyebrow">Your school</p>
              <h2 className="mt-3 text-xl font-semibold tracking-tight">
                {schoolIdentity.name}
              </h2>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">
                {schoolIdentity.address ||
                  "A shared space for your practicum community."}
              </p>
            </div>
          </section>
          {student && visible?.timeClock !== false && (
            <section className="editorial-sheet">
              <div className="editorial-section-heading">
                <h2>Time clock</h2>
                <Clock className="size-3" />
              </div>
              <div className="p-5">
                <p className="editorial-eyebrow">
                  {session ? "Session in progress" : "Ready when you are"}
                </p>
                <p className="mt-3 font-mono text-3xl tabular-nums">
                  {session ? formatTimer(elapsedMs(session, now)) : "00:00:00"}
                </p>
                <Button
                  className="mt-5 w-full"
                  onClick={() => {
                    if (session) {
                      void runQueuedAction(
                        runAction,
                        {
                          working: "Ending your session...",
                          success: "Clocked out. Attendance saved.",
                          errorHint:
                            "You are still clocked in on this device. Check your connection, then try again.",
                        },
                        () => state.clockOut(student.id),
                      );
                    } else {
                      void runQueuedAction(
                        runAction,
                        {
                          working: "Starting your clock-in...",
                          success: "Clocked in. Attendance is recorded.",
                          errorHint:
                            "You are not clocked in yet. Check your connection, then try again.",
                        },
                        () => state.clockIn(student.id, "student"),
                      );
                    }
                  }}
                >
                  {session ? (
                    <Square className="size-4" />
                  ) : (
                    <Play className="size-4" />
                  )}
                  {session ? "Clock out" : "Clock in"}
                </Button>
              </div>
            </section>
          )}
          <div className="border-t border-border pt-5">
            <p className="editorial-eyebrow">Academic term</p>
            <p className="mt-3 text-xs leading-6">
              {configuredTerm()}
            </p>
            <p className="mt-4 text-xs leading-6 text-muted-foreground">
              Your changes are saved automatically.
              {state.demoAccounts.length > 0 &&
                " Use the profile menu to try another demo role."}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
