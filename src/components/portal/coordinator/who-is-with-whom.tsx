"use client";

import * as React from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { EmptyState } from "@/components/portal/shared/empty-state";
import { Badge } from "@/components/portal/shared/badges";
import { Users } from "lucide-react";
import { UnassignedBadge } from "@/components/portal/shared/badges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppStore } from "@/store/use-app-store";
import { flushChanges } from "@/client/portal-client";
import {
  runQueuedAction,
  useActionRunner,
} from "@/components/portal/shared/action-feedback";
import { Search, UserRoundCog } from "lucide-react";
import type { Student, Supervisor } from "@/lib/types";

const ATTENTION_AFTER_DAYS = 7;

function lastLogDaysAgo(studentId: string, timeLogs: { userId: string; clockInAt: string }[]) {
  const times = timeLogs
    .filter((t) => t.userId === studentId)
    .map((t) => Date.parse(t.clockInAt))
    .filter((n) => !Number.isNaN(n));
  if (!times.length) return null;
  return Math.floor((Date.now() - Math.max(...times)) / 86_400_000);
}

/** B3.1: "Students & Supervisors" — one card per supervisor with a plain row
 * per intern, plus a "No supervisor yet" group on top. No combined totals. */
export function WhoIsWithWhom() {
  const students = useAppStore((s) => s.students);
  const supervisors = useAppStore((s) => s.supervisors);
  const companies = useAppStore((s) => s.companies);
  const journals = useAppStore((s) => s.journals);
  const timeLogs = useAppStore((s) => s.timeLogs);
  const formSubmissions = useAppStore((s) => s.formSubmissions);
  const updateStudent = useAppStore((s) => s.updateStudent);
  const navigate = useAppStore((s) => s.navigate);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | "active" | "inactive" | "unassigned"
  >("all");
  const [assignTarget, setAssignTarget] = React.useState<Student | null>(null);
  const [assignChoice, setAssignChoice] = React.useState("");

  const runAction = useActionRunner();  const [busy, setBusy] = React.useState(false);

  const matches = React.useCallback(
    (s: Student) => {
      if (
        search &&
        ![s.name, s.email, s.studentNumber, s.course, s.section]
          .filter(Boolean)
          .some((field) =>
            String(field).toLowerCase().includes(search.toLowerCase()),
          )
      )
        return false;
      if (statusFilter === "unassigned") return !s.supervisorId;
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      return true;
    },
    [search, statusFilter],
  );

  const needsAttention = React.useCallback(
    (s: Student) => {
      const reasons: string[] = [];
      if (!s.supervisorId) reasons.push("No supervisor yet");
      const days = lastLogDaysAgo(s.id, timeLogs);
      if (days === null)
        reasons.push("No time logged yet");
      else if (days >= ATTENTION_AFTER_DAYS)
        reasons.push(`No time log for ${days} days`);
      const waiting = journals.filter(
        (j) => j.studentId === s.id && j.status === "pending",
      ).length;
      if (waiting > 0) reasons.push(`${waiting} journal${waiting === 1 ? "" : "s"} waiting for review`);
      return reasons;
    },
    [journals, timeLogs],
  );

  const formsDone = React.useCallback(
    (studentId: string) =>
      formSubmissions.filter(
        (f) =>
          (f.targetStudentId === studentId || f.userId === studentId) &&
          ["submitted", "under_review", "approved"].includes(f.status),
      ).length,
    [formSubmissions],
  );

  const unassigned = students.filter(
    (s) => !s.supervisorId && s.status === "active" && matches(s),
  );
  const activeSupervisors = supervisors.filter(
    (sup) => sup.status === "active",
  );

  const submitAssign = async () => {
    if (!assignTarget || !assignChoice) return;
    const supervisor = supervisors.find((sup) => sup.id === assignChoice);
    if (!supervisor) return;
    setBusy(true);
    const ok = await runQueuedAction(
      runAction,
      {
        working: `Moving ${assignTarget.name} to ${supervisor.name}...`,
        success: `${assignTarget.name} moved to ${supervisor.name}.`,
        errorHint:
          "The assignment was not saved. Check your connection, then try again.",
      },
      () =>
        updateStudent(assignTarget.id, {
          supervisorId: supervisor.id,
          companyId: supervisor.companyId,
          position: assignTarget.position || "To be assigned",
        }),
    );
    if (ok) setAssignTarget(null);
    setBusy(false);
  };

  const studentRow = (s: Student) => {
    const attention = needsAttention(s);
    const days = lastLogDaysAgo(s.id, timeLogs);
    return (
      <li
        key={s.id}
        className="rounded-lg border border-border/60 bg-card p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              navigate("coordinator.student-view", { studentId: s.id })
            }
            className="min-w-0 text-left"
          >
            <span className="truncate font-medium">{s.name}</span>
            <span className="ml-2 text-xs text-muted-foreground">
              {s.course}
              {s.section ? ` · ${s.section}` : ""}
            </span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {s.status === "active" ? (
              <Badge tone={attention.length ? "amber" : "teal"}>
                {s.status === "active" ? "Active" : "Inactive"}
              </Badge>
            ) : (
              <Badge tone="slate">Inactive</Badge>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => {
                setAssignTarget(s);
                setAssignChoice(s.supervisorId ?? "");
              }}
            >
              <UserRoundCog className="size-3.5" />
              {s.supervisorId ? "Move" : "Assign"}
            </Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>
            <span className="font-medium text-foreground">
              {Math.round(s.loggedHours * 10) / 10} / {s.requiredHours} h
            </span>{" "}
            done
          </span>
          <span>
            Last time in:{" "}
            <span className="font-medium text-foreground">
              {days === null
                ? "never"
                : days === 0
                  ? "today"
                  : `${days} day${days === 1 ? "" : "s"} ago`}
            </span>
          </span>
          <span>
            Forms done:{" "}
            <span className="font-medium text-foreground">{formsDone(s.id)}</span>
          </span>
        </div>
        {attention.length > 0 && s.status === "active" && (
          <p className="mt-2 rounded-md bg-amber-500/10 px-2 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            Needs attention: {attention.join(" · ")}
          </p>
        )}
      </li>
    );
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 pb-24 pt-4 @container">
      <PageHeader showBack breadcrumb="Students" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
          Students &amp; Supervisors
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Students without a supervisor come first. Each supervisor card shows
          one row per intern — hours, last time in, journals and forms.
        </p>
      </div>

      {students.length === 0 ? (
        <SectionCard>
          <EmptyState
            icon={Users}
            title="No students yet"
            description="Add students first — open Accounts, or use the Add Student button on the Students page. Once a student has a supervisor, their placement shows here."
            actionLabel="Go to Students"
            onAction={() => navigate("coordinator.students")}
          />
        </SectionCard>
      ) : (
        <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, number, course…"
            className="h-10 pl-9"
            aria-label="Search students"
          />
        </div>
        <Select
          value={statusFilter}
          onValueChange={(value) =>
            setStatusFilter(value as typeof statusFilter)
          }
        >
          <SelectTrigger className="h-10 w-full sm:w-[190px]" aria-label="Filter students">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All students</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
            <SelectItem value="unassigned">No supervisor yet</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <SectionCard
        title={`No supervisor yet (${unassigned.length})`}
        description="Assign a supervisor so their hours can count."
      >
        {unassigned.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Every student in this view has a supervisor.
          </p>
        ) : (
          <ul className="grid gap-2">{unassigned.map(studentRow)}</ul>
        )}
      </SectionCard>

      {activeSupervisors.map((sup: Supervisor) => {
        const interns = students.filter(
          (s) => s.supervisorId === sup.id && matches(s),
        );
        const company = companies.find((c) => c.id === sup.companyId);
        return (
          <SectionCard
            key={sup.id}
            title={sup.name}
            description={`${company?.name ?? "No company"} · ${
              interns.length
            } ${interns.length === 1 ? "intern" : "interns"}`}
          >
            {interns.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No interns in this view.
              </p>
            ) : (
              <ul className="grid gap-2">{interns.map(studentRow)}</ul>
            )}
          </SectionCard>
        );
      })}
        </>
      )}

      {/* Assign / Move dialog: one obvious action. */}
      {assignTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={`Assign ${assignTarget.name}`}
          onClick={() => setAssignTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-border bg-card p-5 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold">
              {assignTarget.supervisorId ? "Move" : "Assign"}{" "}
              {assignTarget.name}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose the company supervisor who will verify their hours.
            </p>
            <div className="mt-4 space-y-2">
              <Label htmlFor="assign-supervisor">Supervisor</Label>
              <select
                id="assign-supervisor"
                value={assignChoice}
                onChange={(e) => setAssignChoice(e.target.value)}
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="" disabled>
                  Choose a supervisor…
                </option>
                {activeSupervisors.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name} ·{" "}
                    {companies.find((c) => c.id === sup.companyId)?.name ??
                      "No company"}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-4 flex gap-2">
              <Button
                className="h-11 flex-1"
                disabled={!assignChoice || busy}
                onClick={() => void submitAssign()}
              >
                {busy ? "Saving…" : "Save"}
              </Button>
              <Button
                variant="outline"
                className="h-11"
                onClick={() => setAssignTarget(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
