import type {
  FormAssignment,
  FormDocument,
  FormSubmission,
  Company,
  Evaluation,
  Journal,
  Role,
  Student,
  Supervisor,
  TimeLog,
  User,
} from "./types";
import { currentAcademicTerm, PORTAL_TIME_ZONE } from "./prototype";
import { sessionWorkMs, totalMinutes } from "@/domain/attendance/hours";

// ============================================================
// Pure selectors & formatting helpers.
// Components pass the relevant arrays from the store.
// ============================================================

export function getCompany(
  companies: Company[],
  id: string,
): Company | undefined {
  return companies.find((c) => c.id === id);
}

export function getStudent(
  students: Student[],
  id: string | undefined,
): Student | undefined {
  if (!id) return undefined;
  return students.find((s) => s.id === id);
}

export function getSupervisor(
  supervisors: Supervisor[],
  id: string | null | undefined,
): Supervisor | undefined {
  if (!id) return undefined;
  return supervisors.find((s) => s.id === id);
}

export function getEvaluation(
  evals: Evaluation[],
  id: string | undefined,
): Evaluation | undefined {
  if (!id) return undefined;
  return evals.find((e) => e.id === id);
}

export function getJournal(
  journals: Journal[],
  id: string | undefined,
): Journal | undefined {
  if (!id) return undefined;
  return journals.find((j) => j.id === id);
}

export function studentsForSupervisor(
  students: Student[],
  supervisorId: string,
): Student[] {
  return students.filter((s) => s.supervisorId === supervisorId);
}

/** Number of active students currently assigned to a supervisor. */
export function supervisorLoad(
  students: Student[],
  supervisorId: string,
): number {
  return students.filter(
    (s) => s.supervisorId === supervisorId && s.status === "active",
  ).length;
}

/** Load ratio as a percentage (0-100). Returns 0 if capacity is 0. */
export function supervisorLoadPct(
  students: Student[],
  supervisor: Supervisor,
): number {
  if (!supervisor.capacity || supervisor.capacity <= 0) return 0;
  return Math.min(
    100,
    Math.round(
      (supervisorLoad(students, supervisor.id) / supervisor.capacity) * 100,
    ),
  );
}

export type CapacityStatus = "available" | "near-limit" | "full";

/** Capacity bucket — used by the SupervisorPicker for color coding. */
export function capacityStatus(
  students: Student[],
  supervisor: Supervisor,
): CapacityStatus {
  if (supervisor.status !== "active") return "full";
  const load = supervisorLoad(students, supervisor.id);
  if (load >= supervisor.capacity) return "full";
  if (load / supervisor.capacity >= 0.8) return "near-limit";
  return "available";
}

export function journalsForStudent(
  journals: Journal[],
  studentId: string,
): Journal[] {
  return journals
    .filter((j) => j.studentId === studentId)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function evaluationsForStudent(
  evals: Evaluation[],
  studentId: string,
): Evaluation[] {
  return evals
    .filter((e) => e.studentId === studentId)
    .sort((a, b) =>
      (a.submittedAt ?? a.createdAt) < (b.submittedAt ?? b.createdAt) ? 1 : -1,
    );
}

export function evaluationsForSupervisor(
  evals: Evaluation[],
  supervisorId: string,
): Evaluation[] {
  return evals
    .filter((e) => e.supervisorId === supervisorId)
    .sort((a, b) =>
      (a.submittedAt ?? a.createdAt) < (b.submittedAt ?? b.createdAt) ? 1 : -1,
    );
}

/** Journals pending approval for a given supervisor (across their interns). */
export function pendingJournalsForSupervisor(
  journals: Journal[],
  students: Student[],
  supervisorId: string,
): Journal[] {
  const internIds = new Set(
    studentsForSupervisor(students, supervisorId).map((s) => s.id),
  );
  return journals
    .filter((j) => j.status === "pending" && internIds.has(j.studentId))
    .sort((a, b) =>
      (a.submittedAt ?? a.createdAt) < (b.submittedAt ?? b.createdAt) ? 1 : -1,
    );
}

/** Interns without a submitted evaluation; optionally scope to an explicit term. */
export function unevaluatedInterns(
  students: Student[],
  evals: Evaluation[],
  supervisorId: string,
  term?: string,
): Student[] {
  const interns = studentsForSupervisor(students, supervisorId);
  return interns.filter(
    (s) =>
      !evals.some(
        (e) =>
          e.studentId === s.id &&
          e.supervisorId === supervisorId &&
          e.status === "submitted" &&
          (!term || e.term === term),
      ),
  );
}

/**
 * Days since a student's most recent journal (draft/pending/approved/rejected).
 * Returns Infinity if the student has no journals at all.
 */
export function daysSinceLastJournal(
  journals: Journal[],
  studentId: string,
): number {
  const stu = journals
    .filter((j) => j.studentId === studentId)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  if (stu.length === 0) return Infinity;
  const last = new Date(stu[0].date);
  if (Number.isNaN(last.getTime())) return Infinity;
  return Math.floor((Date.now() - last.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Active students whose most recent journal is older than `thresholdDays`
 * (default 10). Excludes students who have already completed their required
 * hours (they're done) and unassigned students (no supervisor to chase).
 * Used by the coordinator "overdue journals" attention list.
 */
export function studentsWithOverdueJournals(
  students: Student[],
  journals: Journal[],
  thresholdDays = 10,
): Array<{ student: Student; daysOverdue: number }> {
  return students
    .filter(
      (s) => s.status === "active" && s.supervisorId && hoursPercent(s) < 100,
    )
    .map((s) => ({
      student: s,
      daysOverdue: daysSinceLastJournal(journals, s.id),
    }))
    .filter((x) => x.daysOverdue > thresholdDays || x.daysOverdue === Infinity)
    .sort((a, b) => b.daysOverdue - a.daysOverdue);
}

export function averageScore(e: Evaluation): number {
  if (
    e.status === "draft" ||
    e.qualityOfWork + e.jobKnowledge + e.dependability === 0
  )
    return 0;
  return (e.qualityOfWork + e.jobKnowledge + e.dependability) / 3;
}

export function hoursPercent(
  s: Pick<Student, "loggedHours" | "requiredHours">,
): number {
  if (s.requiredHours === 0) return 0;
  return Math.min(100, Math.round((s.loggedHours / s.requiredHours) * 100));
}

/** Color band by score (1-2 red, 3 amber, 4-5 emerald). */
export function scoreBand(score: number): "danger" | "warning" | "success" {
  if (score === 0) return "warning";
  if (score <= 2) return "danger";
  if (score <= 3) return "warning";
  return "success";
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ============================================================
// Date / time formatting
// ============================================================

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    timeZone: PORTAL_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    timeZone: PORTAL_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function relativeTime(iso: string): string {
  const d = new Date(iso);
  const now = Date.now();
  const diff = now - d.getTime();
  const sec = Math.round(diff / 1000);
  const min = Math.round(sec / 60);
  const hr = Math.round(min / 60);
  const day = Math.round(hr / 24);
  if (sec < 60) return "just now";
  if (min < 60) return `${min}m ago`;
  if (hr < 24) return `${hr}h ago`;
  if (day < 7) return `${day}d ago`;
  return formatDate(iso);
}

export function weekLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const monday = new Date(d);
  const day = d.getDay(); // 0 sun .. 6 sat
  const diff = day === 0 ? -6 : 1 - day;
  monday.setDate(d.getDate() + diff);
  return `Week of ${monday.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })}`;
}

export function todayISODate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PORTAL_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function greeting(): string {
  const h = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: PORTAL_TIME_ZONE,
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

// ============================================================
// Avatar color
// ============================================================
const AVATAR_COLORS = [
  "#0f766e",
  "#d97706",
  "#475569",
  "#059669",
  "#dc2626",
  "#0891b2",
  "#c2410c",
  "#7c3aed",
];

export function avatarColorFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++)
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function userInitials(u: User): string {
  return initials(u.name);
}

// ============================================================
// Time clock (clock-in / clock-out) selectors & helpers
// ============================================================

/** The active (open) time log for a user, or undefined if clocked out. */
export function activeTimeLog(
  timeLogs: TimeLog[],
  userId: string,
): TimeLog | undefined {
  return timeLogs.find((t) => t.userId === userId && t.clockOutAt === null);
}

/** All currently-active (open) time logs across the system, newest clock-in first. */
export function allActiveTimeLogs(timeLogs: TimeLog[]): TimeLog[] {
  return timeLogs
    .filter((t) => t.clockOutAt === null)
    .sort((a, b) => (a.clockInAt < b.clockInAt ? 1 : -1));
}

/** All currently-active time logs for a given role. */
export function activeTimeLogsForRole(
  timeLogs: TimeLog[],
  role: Role,
): TimeLog[] {
  return allActiveTimeLogs(timeLogs).filter((t) => t.role === role);
}

/** Sum of completed session durations for ALL students in the last 7 days (ms), plus live active sessions. */
export function cohortWeeklyTimeMs(
  timeLogs: TimeLog[],
  now = Date.now(),
): number {
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const byStudent = new Map<string, TimeLog[]>();
  for (const t of timeLogs) {
    if (t.role !== "student") continue;
    if (new Date(t.clockInAt).getTime() > now) continue;
    const list = byStudent.get(t.userId) ?? [];
    list.push(t);
    byStudent.set(t.userId, list);
  }
  let total = 0;
  for (const logs of byStudent.values())
    total += totalMinutes(logs, { from: weekAgo, until: now }) * 60000;
  return total;
}

/** Total completed WORK hours across ALL students (for cohort KPIs). */
export function cohortTotalHours(timeLogs: TimeLog[]): number {
  const byStudent = new Map<string, TimeLog[]>();
  for (const t of timeLogs) {
    if (t.role !== "student") continue;
    const list = byStudent.get(t.userId) ?? [];
    list.push(t);
    byStudent.set(t.userId, list);
  }
  let minutes = 0;
  for (const logs of byStudent.values()) minutes += totalMinutes(logs);
  return minutes / 60;
}

/** All time logs for a user, newest first. */
export function timeLogsForUser(
  timeLogs: TimeLog[],
  userId: string,
): TimeLog[] {
  return timeLogs
    .filter((t) => t.userId === userId)
    .sort((a, b) => (a.clockInAt < b.clockInAt ? 1 : -1));
}

/** Whether a user is currently on the clock. */
export function isClockedIn(timeLogs: TimeLog[], userId: string): boolean {
  return activeTimeLog(timeLogs, userId) !== undefined;
}

/** Completed (closed) time logs for a user. */
export function completedTimeLogsForUser(
  timeLogs: TimeLog[],
  userId: string,
): TimeLog[] {
  return timeLogsForUser(timeLogs, userId).filter((t) => t.clockOutAt !== null);
}

/** @deprecated alias kept for student-monitoring views. Use timeLogsForUser. */
export const timeLogsForStudent = timeLogsForUser;
/** @deprecated alias kept for student-monitoring views. Use completedTimeLogsForUser. */
export const completedTimeLogsForStudent = completedTimeLogsForUser;

function isSameDay(a: Date, b: Date): boolean {
  const dateKey = (date: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: PORTAL_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  return dateKey(a) === dateKey(b);
}

/** Sessions that started today (includes an active one if present). */
export function todaysTimeLogs(timeLogs: TimeLog[], userId: string): TimeLog[] {
  const now = new Date();
  return timeLogsForUser(timeLogs, userId).filter((t) =>
    isSameDay(new Date(t.clockInAt), now),
  );
}

/** Sum of completed session durations in the last 7 days (ms), plus the live active session if open. */
export function weeklyTimeMs(
  timeLogs: TimeLog[],
  userId: string,
  now = Date.now(),
): number {
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const userLogs = timeLogsForUser(timeLogs, userId).filter(
    (t) =>
      new Date(t.clockInAt).getTime() >= weekAgo &&
      new Date(t.clockInAt).getTime() <= now,
  );
  return totalMinutes(userLogs, { from: weekAgo, until: now }) * 60000;
}

/** Sum of completed WORK time for a user (ms; breaks excluded). */
export function totalCompletedTimeMs(
  timeLogs: TimeLog[],
  userId: string,
): number {
  return totalMinutes(completedTimeLogsForUser(timeLogs, userId)) * 60000;
}

/** WORK ms of a log (finalised, or live elapsed with open breaks paused). */
export function elapsedMs(t: TimeLog, now = Date.now()): number {
  return sessionWorkMs(t, now);
}

/** Format a duration in ms as `Hh Mm` (e.g. 7h 30m) or `Mm` when under an hour. */
export function formatDuration(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}

/** Format ms as a decimal hours string, e.g. "7.50h". */
export function formatHoursDecimal(ms: number): string {
  return `${(ms / 3600_000).toFixed(2)}h`;
}

/** Format an ISO timestamp as a short time, e.g. "9:05 AM". */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", {
    timeZone: PORTAL_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Format ms as `HH:MM:SS` for a live timer display. */
export function formatTimer(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h.toString().padStart(2, "0")}:${m
    .toString()
    .padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

// ============================================================
// Custom forms — assignments & submissions selectors
// ============================================================

/**
 * Does a given assignment apply to `user`?
 *  - all_supervisors → any user with role "supervisor"
 *  - all_students    → any user with role "student"
 *  - specific_users  → user.id is in targetUserIds
 * Coordinators never receive form assignments.
 */
export function assignmentAppliesTo(
  assignment: FormAssignment,
  user: User,
): boolean {
  if (user.role === "coordinator") return false;
  if (assignment.retired) return false;
  if (assignment.target === "all_supervisors")
    return user.role === "supervisor";
  if (assignment.target === "all_students") return user.role === "student";
  return assignment.targetUserIds.includes(user.id);
}

/**
 * Published forms assigned to `user`, one row per form per person.
 * Plain (non-report) assignments collapse to the single best row for that
 * form — earliest non-empty due date wins, an empty date never sorts first —
 * so a form assigned both to everyone and to specific people shows ONE card.
 * Report assignments (`reportId`) stay separate: every report requirement is
 * its own card.
 */
export function assignedFormsForUser(
  forms: FormDocument[],
  assignments: FormAssignment[],
  user: User,
): { form: FormDocument; assignment: FormAssignment }[] {
  return forms
    .filter((f) => f.status === "published")
    .flatMap((form) => {
      const matches = assignments
        .filter((a) => a.formId === form.id && assignmentAppliesTo(a, user));
      const plain = matches
        .filter((a) => !a.reportId)
        .sort(
          (a, b) =>
            dueDateOrder(a.dueDate) - dueDateOrder(b.dueDate) ||
            (a.dueDate ?? "").localeCompare(b.dueDate ?? "") ||
            a.createdAt.localeCompare(b.createdAt),
        );
      return [...plain.slice(0, 1), ...matches.filter((a) => a.reportId)].map(
        (assignment) => ({ form, assignment }),
      );
    });
}

/** Empty due dates sort last so a dated assignment always wins. */
function dueDateOrder(due: string | null | undefined): number {
  return due ? 0 : 1;
}

/** All submissions belonging to a user, newest first. */
export function submissionsForUser(
  submissions: FormSubmission[],
  userId: string,
): FormSubmission[] {
  return submissions
    .filter((s) => s.userId === userId)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

/** All submissions for a form, newest first. */
export function submissionsForForm(
  submissions: FormSubmission[],
  formId: string,
): FormSubmission[] {
  return submissions
    .filter((s) => s.formId === formId)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

/**
 * The submission for (formId, userId, targetStudentId?).
 * For self-reflective forms (no targetStudentId), match on userId only.
 * For evaluation/ojt forms, match on userId + targetStudentId.
 */
export function submissionFor(
  submissions: FormSubmission[],
  formId: string,
  userId: string,
  targetStudentId?: string,
  assignmentId?: string,
): FormSubmission | undefined {
  return submissions.find(
    (s) =>
      s.formId === formId &&
      s.userId === userId &&
      s.assignmentId === assignmentId &&
      (targetStudentId
        ? s.targetStudentId === targetStudentId
        : !s.targetStudentId),
  );
}

/** All assignments targeting a given form. */
export function assignmentsForForm(
  assignments: FormAssignment[],
  formId: string,
): FormAssignment[] {
  return assignments.filter((a) => a.formId === formId);
}

/** Submissions awaiting coordinator review (submitted or under_review). */
export function pendingSubmissionsForCoordinator(
  submissions: FormSubmission[],
): FormSubmission[] {
  return submissions
    .filter((s) => s.status === "submitted" || s.status === "under_review")
    .sort((a, b) =>
      (a.submittedAt ?? a.updatedAt) < (b.submittedAt ?? b.updatedAt) ? 1 : -1,
    );
}

/**
 * Response stats for a single form: how many responses are expected vs
 * received / approved / sent back. Used by the coordinator Forms hub cards.
 *
 * Expected (`assigned`) is derived from the assignments + the live cohort as
 * the UNION of recipients — a form assigned to everyone AND to specific
 * people counts each person once. Pass `users` (the account users) so
 * specific-user ids resolve to the same person the bulk targets cover:
 *  - all_students   → active students count
 *  - all_supervisors → for evaluation/ojt forms (supervisor fills one per
 *    intern), the count of active students with a supervisor; otherwise the
 *    active supervisors count
 *  - specific_users → targetUserIds length
 */
export function formResponseStats(
  form: FormDocument,
  assignments: FormAssignment[],
  submissions: FormSubmission[],
  supervisors: Supervisor[],
  students: Student[],
  users: User[] = [],
): {
  assigned: number;
  submitted: number;
  approved: number;
  needsRevision: number;
} {
  const formAssignments = assignmentsForForm(assignments, form.id);
  const activeStudents = students.filter((s) => s.status === "active");
  const activeSupervisors = supervisors.filter((s) => s.status === "active");
  const isPerIntern = form.category === "evaluation" || form.category === "ojt";

  // One key per person. With the account users list, specific-user ids
  // resolve to the same key the bulk targets use, so overlaps never inflate
  // the expected count. Without it, bulk recipients key on profile ids and
  // specific ids stand alone (best effort).
  const profileKeyOf = (accountId: string): string => {
    const u = users.find((x) => x.id === accountId);
    if (u?.studentId) return `student:${u.studentId}`;
    if (u?.supervisorId) return `supervisor:${u.supervisorId}`;
    if (u?.coordinatorId) return `coordinator:${u.coordinatorId}`;
    return `user:${accountId}`;
  };
  const recipients = new Set<string>();
  for (const a of formAssignments) {
    if (a.target === "all_students")
      for (const s of activeStudents) recipients.add(`student:${s.id}`);
    else if (a.target === "all_supervisors") {
      const group = isPerIntern
        ? activeStudents.filter((s) => s.supervisorId)
        : activeSupervisors;
      for (const p of group)
        recipients.add(
          isPerIntern ? `student:${p.id}` : `supervisor:${p.id}`,
        );
    } else for (const id of a.targetUserIds) recipients.add(profileKeyOf(id));
  }
  const assigned = recipients.size;

  const formSubs = submissionsForForm(submissions, form.id);
  const submitted = formSubs.filter(
    (s) =>
      s.status === "submitted" ||
      s.status === "under_review" ||
      s.status === "approved" ||
      s.status === "needs_revision",
  ).length;
  const approved = formSubs.filter((s) => s.status === "approved").length;
  const needsRevision = formSubs.filter(
    (s) => s.status === "needs_revision",
  ).length;

  return { assigned, submitted, approved, needsRevision };
}

// ============================================================
// Cohort option lists — derived from live student/supervisor/
// company data so coordinators get a free-text→option combobox
// for Course, Section, School Year, and Company. New values typed
// by the coordinator automatically appear as options next time.
// ============================================================

/** Distinct course strings currently in use across the student roster (sorted). */
export function courseOptions(students: { course: string }[]): string[] {
  const set = new Set<string>();
  for (const s of students) if (s.course?.trim()) set.add(s.course.trim());
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/** Distinct section strings currently in use across the student roster (sorted). */
export function sectionOptions(students: { section?: string }[]): string[] {
  const set = new Set<string>();
  for (const s of students) if (s.section?.trim()) set.add(s.section.trim());
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Distinct school-year / batch strings across students, supervisors,
 * and companies (sorted, most-recent first by leading year parse).
 * e.g. ["2025-2026 2nd Semester", "2024-2025 Summer"].
 */
export function schoolYearOptions(
  sources: { schoolYear?: string }[][],
): string[] {
  const set = new Set<string>();
  for (const arr of sources) {
    for (const s of arr) if (s.schoolYear?.trim()) set.add(s.schoolYear.trim());
  }
  const arr = Array.from(set);
  // Sort by the leading 4-digit year descending (most recent first);
  // fall back to localeCompare for non-numeric values.
  arr.sort((a, b) => {
    const ya = parseInt(a.slice(0, 4), 10);
    const yb = parseInt(b.slice(0, 4), 10);
    if (Number.isFinite(ya) && Number.isFinite(yb) && ya !== yb) return yb - ya;
    return b.localeCompare(a);
  });
  return arr;
}

/**
 * Build an auto-fill context map for Form info-field blocks.
 * Given a label, returns the matching value (or undefined) so the
 * supervisor/coordinator doesn't re-type student/company/supervisor
 * header info on every evaluation form.
 *
 * Matching is case-insensitive and tolerant: a label like
 * "Student Name", "Name of Intern", "Company", "Supervisor",
 * "Date", "Term", "School Year", "Section", "Student No." etc.
 * resolves to the right value.
 */
export function buildFormAutoFillContext(ctx: {
  studentName?: string;
  department?: string;
  position?: string;
  studentNumber?: string;
  course?: string;
  section?: string;
  schoolYear?: string;
  companyName?: string;
  companyAddress?: string;
  supervisorName?: string;
  supervisorTitle?: string;
  requiredHours?: number;
  /** Real logged work hours (breaks excluded) for "Cumulative No. of Hours". */
  cumulativeHours?: number;
  /** Work hours (breaks excluded) of the CURRENT week only. */
  weekHours?: number;
  /** Internship week number (1-based), blank when the start date is unknown. */
  weekNumber?: string;
  /** Monday of the current week, YYYY-MM-DD. */
  weekStart?: string;
  /** Sunday of the current week, YYYY-MM-DD. */
  weekEnd?: string;
  term?: string;
  today?: string; // pre-formatted date string
}): Record<string, string> {
  const today =
    ctx.today ??
    new Date().toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  // Each key maps to a list of label-fragments that should match it.
  const map: { key: string; fragments: string[]; value: string }[] = [
    {
      key: "studentName",
      fragments: [
        "student name",
        "name of intern",
        "intern name",
        "name of student",
        "name of student teacher",
        "trainee name",
        "name of trainee",
        "full name",
        "name of respondent",
      ],
      value: ctx.studentName ?? "",
    },
    {
      // MUST stay ahead of the cumulative entry: "Total Hours Rendered This
      // Week" is THIS week's hours, not the running total.
      key: "weekHours",
      fragments: [
        "total hours rendered this week",
        "hours rendered this week",
        "no. of hours this week",
        "hours this week",
      ],
      value:
        ctx.weekHours !== undefined && ctx.weekHours !== null
          ? String(ctx.weekHours)
          : "",
    },
    {
      key: "cumulativeHours",
      fragments: [
        "cumulative no. of hours",
        "cumulative number of hours",
        "total hours rendered",
        "cumulative hours",
        "hours rendered",
        "total hours",
      ],
      value:
        ctx.cumulativeHours !== undefined && ctx.cumulativeHours !== null
          ? String(ctx.cumulativeHours)
          : "",
    },
    {
      key: "weekNumber",
      fragments: ["week number", "week no", "week #"],
      value: ctx.weekNumber ?? "",
    },
    {
      key: "weekStart",
      fragments: ["week start", "week starting", "week of", "week from"],
      value: ctx.weekStart ?? "",
    },
    {
      key: "weekEnd",
      fragments: ["week end", "week ending", "week to"],
      value: ctx.weekEnd ?? "",
    },
    {
      key: "requiredHours",
      fragments: ["required hours", "hours required", "number of hours required"],
      value:
        ctx.requiredHours !== undefined && ctx.requiredHours !== null
          ? String(ctx.requiredHours)
          : "",
    },
    {
      key: "studentNumber",
      fragments: [
        "student no",
        "student number",
        "id number",
        "student id",
        "registration no",
      ],
      value: ctx.studentNumber ?? "",
    },
    {
      key: "course",
      fragments: ["course", "program", "degree"],
      value: ctx.course ?? "",
    },
    {
      key: "section",
      fragments: ["section", "block", "year & section", "year and section"],
      value: ctx.section ?? "",
    },
    {
      key: "schoolYear",
      fragments: ["school year", "sy", "academic year", "batch", "school yr"],
      value: ctx.schoolYear ?? "",
    },
    {
      key: "companyName",
      fragments: [
        "company",
        "establishment",
        "firm",
        "organization",
        "organisation",
        "practicum site",
        "host company",
        "agency",
      ],
      value: ctx.companyName ?? "",
    },
    {
      key: "supervisorName",
      fragments: [
        "supervisor",
        "immediate supervisor",
        "company supervisor",
        "mentor",
      ],
      value: ctx.supervisorName ?? "",
    },
    {
      key: "supervisorTitle",
      fragments: [
        "supervisor title",
        "supervisor position",
        "position of supervisor",
      ],
      value: ctx.supervisorTitle ?? "",
    },
    {
      key: "term",
      fragments: ["term", "semester", "school term"],
      value: ctx.term ?? "",
    },
    {
      key: "date",
      fragments: ["date", "date accomplished", "date submitted", "date filled"],
      value: today,
    },
  ];
  const out: Record<string, string> = {};
  if (ctx.department) out.department = ctx.department;
  if (ctx.position) out.position = ctx.position;
  for (const m of map) {
    if (m.value) out[m.key] = m.value;
  }
  if (ctx.companyAddress) out.companyAddress = ctx.companyAddress;
  if (ctx.requiredHours) out.requiredHours = String(ctx.requiredHours);
  return out;
}

/**
 * Resolve what a block should pre-fill with. An explicit autoFill key from
 * the builder wins; label matching stays as the fallback for old forms.
 */
export function resolveAutoFillForBlock(
  block: { label?: string; autoFill?: string },
  ctx: Record<string, string>,
): string {
  if (block.autoFill) return ctx[block.autoFill] ?? "";
  return block.label ? resolveAutoFillValue(block.label, ctx) : "";
}

/**
 * Resolve an info-field block label to an auto-fill value.
 * Returns "" if no match (so the field stays editable/empty).
 */
export function resolveAutoFillValue(
  label: string,
  ctx: Record<string, string>,
): string {
  const l = label.toLowerCase().trim();
  if (!l) return "";
  // An unknown identity label must remain blank, never inherit a student's name.
  if (/department/.test(l)) return ctx.department ?? "";
  if (/supervisor.*(title|position)|(title|position).*supervisor/.test(l))
    return ctx.supervisorTitle ?? "";
  if (/position|job title/.test(l)) return ctx.position ?? "";
  // Ordered fragments → value. Longer/more-specific fragments first.
  const entries: { fragments: string[]; value: string }[] = [
    {
      fragments: ["supervisor title", "supervisor position"],
      value: ctx.supervisorTitle ?? "",
    },
    {
      fragments: [
        "supervisor",
        "immediate supervisor",
        "company supervisor",
        "mentor",
      ],
      value: ctx.supervisorName ?? "",
    },
    {
      fragments: [
        "student no",
        "student number",
        "id number",
        "student id",
        "registration no",
      ],
      value: ctx.studentNumber ?? "",
    },
    {
      fragments: [
        "student name",
        "name of intern",
        "intern name",
        "name of student",
        "name of student teacher",
        "trainee name",
        "name of trainee",
        "full name",
      ],
      value: ctx.studentName ?? "",
    },
    {
      // Must be tested before the cumulative entry: a label that says
      // "this week" is the WEEK total, not the running total.
      fragments: [
        "total hours rendered this week",
        "hours rendered this week",
        "no. of hours this week",
        "hours this week",
      ],
      value: ctx.weekHours ?? "",
    },
    {
      fragments: [
        "cumulative no. of hours",
        "cumulative number of hours",
        "total hours rendered",
        "cumulative hours",
        "hours rendered",
        "total hours",
      ],
      value: ctx.cumulativeHours ?? "",
    },
    {
      fragments: ["week number", "week no"],
      value: ctx.weekNumber ?? "",
    },
    {
      // Before the generic "date" entry so "week start date" stays a week
      // bound instead of collapsing into today's date.
      fragments: ["week start", "week starting", "week of", "week from"],
      value: ctx.weekStart ?? "",
    },
    {
      fragments: ["week end", "week ending", "week to"],
      value: ctx.weekEnd ?? "",
    },
    {
      fragments: ["required hours", "hours required", "number of hours required"],
      value: ctx.requiredHours ?? "",
    },
    {
      fragments: ["school year", "school yr", "academic year", "batch", "sy"],
      value: ctx.schoolYear ?? "",
    },
    {
      fragments: ["year & section", "year and section", "section", "block"],
      value: ctx.section ?? "",
    },
    {
      fragments: [
        "company name",
        "name of company",
        "company",
        "establishment",
        "firm",
        "practicum site",
        "host company",
        "agency",
        "organization",
        "organisation",
      ],
      value: ctx.companyName ?? "",
    },
    { fragments: ["course", "program", "degree"], value: ctx.course ?? "" },
    { fragments: ["term", "semester", "school term"], value: ctx.term ?? "" },
    {
      fragments: ["date accomplished", "date submitted", "date filled", "date"],
      value: ctx.date ?? "",
    },
  ];
  for (const e of entries) {
    if (!e.value) continue;
    for (const f of e.fragments) {
      if (
        new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(l)
      )
        return e.value;
    }
  }
  return /^(name|full name|name of respondent|student teacher)\s*:?$/.test(l)
    ? (ctx.studentName ?? "")
    : "";
}
