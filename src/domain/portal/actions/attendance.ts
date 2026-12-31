import { DomainError } from "@/domain/errors";
import { recalculateHours, validateTimeEntry } from "@/lib/prototype";
import { scheduledAutoTimeOut } from "@/domain/attendance/auto-timeout";
import { type TimeLog } from "@/lib/types";
import type { StoreApi } from "zustand/vanilla";
import { createHelpers } from "../helpers";
import type { AppState } from "../types";
export function createAttendanceActions(
  set: StoreApi<AppState>["setState"],
  get: StoreApi<AppState>["getState"],
  uuid: () => string,
): Pick<
  AppState,
  | "clockIn"
  | "clockOut"
  | "startBreak"
  | "endBreak"
  | "discardOwnSession"
  | "deleteTimeLog"
  | "addManualTimeLog"
  | "requestTimeCorrection"
  | "reviewTimeCorrection"
> {
  const { logActivity } = createHelpers(uuid);
  return {
    requestTimeCorrection: (logId, clockOutAt, reason) => {
      const state = get();
      const log = state.timeLogs.find((t) => t.id === logId);
      if (!log || log.role !== "student")
        throw new DomainError("Student session not found.");
      if (log.corrections?.some((c) => c.status === "pending"))
        throw new DomainError("A correction is already awaiting review.");
      if (reason.trim().length < 5)
        throw new DomainError("Explain the correction in at least 5 characters.");
      const invalid = validateTimeEntry(
        state.timeLogs.filter((t) => t.id !== logId),
        log.userId,
        log.clockInAt,
        clockOutAt,
      );
      if (invalid) throw new DomainError(invalid);
      const id = uuid();
      const correction = {
        id,
        requestedClockOutAt: clockOutAt,
        originalClockOutAt: log.clockOutAt,
        reason: reason.trim(),
        requestedAt: new Date().toISOString(),
        requestedBy: state.currentUser?.id ?? "",
        status: "pending" as const,
      };
      set((s) => ({
        timeLogs: s.timeLogs.map((t) =>
          t.id === logId
            ? { ...t, corrections: [...(t.corrections ?? []), correction] }
            : t,
        ),
        activity: logActivity(
          s.activity,
          "time_correction_requested",
          `${state.students.find((s) => s.id === log.userId)?.name ?? "Student"}: clock-out correction requested`,
          s.currentUser?.id ?? "",
        ),
      }));
      return id;
    },
    reviewTimeCorrection: (logId, correctionId, decision, note) => {
      const state = get();
      const log = state.timeLogs.find((t) => t.id === logId);
      const correction = log?.corrections?.find((c) => c.id === correctionId);
      if (!log || !correction || correction.status !== "pending")
        throw new DomainError("This request is no longer pending.");
      if (decision === "rejected" && !note?.trim())
        throw new DomainError("Explain why this correction was rejected.");
      if (decision === "approved") {
        const invalid = validateTimeEntry(
          state.timeLogs.filter((t) => t.id !== logId),
          log.userId,
          log.clockInAt,
          correction.requestedClockOutAt,
        );
        if (invalid) throw new DomainError(invalid);
      }
      const timeLogs = state.timeLogs.map((t) =>
        t.id !== logId
          ? t
          : {
              ...t,
              ...(decision === "approved"
                ? {
                    clockOutAt: correction.requestedClockOutAt,
                    durationMs:
                      Date.parse(correction.requestedClockOutAt) -
                      Date.parse(t.clockInAt),
                  }
                : {}),
              corrections: t.corrections?.map((c) =>
                c.id !== correctionId
                  ? c
                  : {
                      ...c,
                      status: decision,
                      reviewedAt: new Date().toISOString(),
                      reviewedBy: state.currentUser?.id,
                      reviewNote: note?.trim(),
                    },
              ),
            },
      );
      set((s) => ({
        timeLogs,
        students: recalculateHours(s.students, timeLogs),
        activity: logActivity(
          s.activity,
          "time_correction_reviewed",
          `${state.students.find((s) => s.id === log.userId)?.name ?? "Student"}: clock-out correction ${decision}`,
          s.currentUser?.id ?? "",
        ),
      }));
    },
    clockIn: (userId, role, note, autoTimeOutAt) => {
      const person = get().students.find((st) => st.id === userId);
      if (person && person.status !== "active")
        throw new DomainError(
          person.status === "completed"
            ? "This internship is completed — the time clock is read-only."
            : person.status === "withdrawn"
              ? "This internship was withdrawn — the time clock is read-only."
              : "This account is inactive. Ask your coordinator to re-enable it.",
        );
      const active = get().timeLogs.find(
        (t) => t.userId === userId && t.clockOutAt === null,
      );
      if (active) return active.id;
      const id = uuid();
      const now = new Date().toISOString();
      const log: TimeLog = {
        id,
        userId,
        role,
        clockInAt: now,
        clockOutAt: null,
        durationMs: null,
        note,
        // Scheduled automatic time out (school default, capped at 16 h).
        // The server closes the session at this time even if the browser
        // never comes back.
        autoTimeOutAt: scheduledAutoTimeOut(
          now,
          autoTimeOutAt,
          get().schoolIdentity.autoOutTime,
        ),
        createdAt: now,
      };
      const actorName =
        role === "student"
          ? get().students.find((x) => x.id === userId)?.name
          : role === "supervisor"
            ? get().supervisors.find((x) => x.id === userId)?.name
            : get().currentUser?.name;
      set((s) => ({
        timeLogs: [log, ...s.timeLogs],
        activity: logActivity(
          s.activity,
          "time_clock_in",
          `${actorName ?? "Someone"} clocked in`,
          s.currentUser?.id ?? "",
        ),
      }));
      return id;
    },
    clockOut: (userId, note) =>
      set((s) => {
        const active = s.timeLogs.find(
          (t) => t.userId === userId && t.clockOutAt === null,
        );
        if (!active) return s;
        const now = new Date();
        const inD = new Date(active.clockInAt);
        const durationMs = Math.max(0, now.getTime() - inD.getTime());
        const hours = durationMs / 3600000;
        // Only students accumulate practicum hours toward their requirement.
        const st =
          active.role === "student"
            ? s.students.find((x) => x.id === userId)
            : undefined;
        const actorName = st
          ? st.name
          : active.role === "supervisor"
            ? s.supervisors.find((x) => x.id === userId)?.name
            : s.currentUser?.name;
        return {
          timeLogs: s.timeLogs.map((t) =>
            t.id === active.id
              ? {
                  ...t,
                  clockOutAt: now.toISOString(),
                  durationMs,
                  // Ending the day while on break closes the break here —
                  // the record stays honest and work time is unchanged.
                  breaks: (t.breaks ?? []).map((b) =>
                    b.endAt ? b : { ...b, endAt: now.toISOString() },
                  ),
                  note: note ?? t.note,
                }
              : t,
          ),
          students: recalculateHours(
            s.students,
            s.timeLogs.map((t) =>
              t.id === active.id
                ? { ...t, clockOutAt: now.toISOString(), durationMs }
                : t,
            ),
          ),
          activity: logActivity(
            s.activity,
            "time_clock_out",
            `${actorName ?? "Someone"} clocked out (${hours.toFixed(1)}h session)`,
            s.currentUser?.id ?? "",
          ),
        };
      }),
    startBreak: (userId) => {
      const active = get().timeLogs.find(
        (t) => t.userId === userId && t.clockOutAt === null,
      );
      if (!active) throw new DomainError("No active session to pause.");
      if ((active.breaks ?? []).some((b) => !b.endAt))
        throw new DomainError("You are already on a break.");
      const breakId = uuid();
      set((s) => ({
        timeLogs: s.timeLogs.map((t) =>
          t.id === active.id
            ? {
                ...t,
                breaks: [
                  ...(t.breaks ?? []),
                  { id: breakId, startAt: new Date().toISOString(), endAt: null },
                ],
              }
            : t,
        ),
        activity: logActivity(
          s.activity,
          "time_break_start",
          `${s.students.find((x) => x.id === userId)?.name ?? s.currentUser?.name ?? "Someone"} started a break`,
          s.currentUser?.id ?? "",
        ),
      }));
      return breakId;
    },
    endBreak: (userId) =>
      set((s) => {
        const active = s.timeLogs.find(
          (t) => t.userId === userId && t.clockOutAt === null,
        );
        if (!active) return s;
        const now = new Date().toISOString();
        const broke = (active.breaks ?? []).filter((b) => !b.endAt);
        if (!broke.length) return s;
        const minutes = broke.reduce(
          (sum, b) => sum + (Date.parse(now) - Date.parse(b.startAt)) / 60000,
          0,
        );
        return {
          timeLogs: s.timeLogs.map((t) =>
            t.id === active.id
              ? {
                  ...t,
                  breaks: (t.breaks ?? []).map((b) =>
                    b.endAt ? b : { ...b, endAt: now },
                  ),
                }
              : t,
          ),
          activity: logActivity(
            s.activity,
            "time_break_end",
            `${s.students.find((x) => x.id === userId)?.name ?? s.currentUser?.name ?? "Someone"} resumed work`,
            s.currentUser?.id ?? "",
          ),
        };
      }),
    discardOwnSession: (logId) =>
      set((s) => {
        const log = s.timeLogs.find((t) => t.id === logId);
        if (!log) return s;
        const start = Date.parse(log.clockInAt);
        const end = log.clockOutAt ? Date.parse(log.clockOutAt) : Date.now();
        if (end - start >= 60000)
          throw new DomainError(
            "Only sessions under one minute can be discarded. Ask your supervisor for a correction instead.",
          );
        const actorName =
          s.students.find((x) => x.id === log.userId)?.name ??
          s.supervisors.find((x) => x.id === log.userId)?.name ??
          s.currentUser?.name ??
          "Someone";
        return {
          timeLogs: s.timeLogs.filter((t) => t.id !== logId),
          students: recalculateHours(
            s.students,
            s.timeLogs.filter((t) => t.id !== logId),
          ),
          activity: logActivity(
            s.activity,
            "time_session_discarded",
            `${actorName} discarded an accidental session (under 1 minute)`,
            s.currentUser?.id ?? "",
          ),
        };
      }),
    deleteTimeLog: (id) =>
      set((s) => {
        const timeLogs = s.timeLogs.filter((t) => t.id !== id);
        return { timeLogs, students: recalculateHours(s.students, timeLogs) };
      }),
    addManualTimeLog: ({ userId, role, clockInAt, clockOutAt, note }) => {
      const error = validateTimeEntry(
        get().timeLogs,
        userId,
        clockInAt,
        clockOutAt,
      );
      if (error) throw new DomainError(error);
      const id = uuid();
      const inD = new Date(clockInAt);
      const outD = new Date(clockOutAt);
      const durationMs = Math.max(0, outD.getTime() - inD.getTime());
      const hours = durationMs / 3600000;
      const log: TimeLog = {
        id,
        userId,
        role,
        clockInAt: inD.toISOString(),
        clockOutAt: outD.toISOString(),
        durationMs,
        note,
        createdAt: new Date().toISOString(),
      };
      set((s) => {
        // Accumulate hours for students only (mirrors clockOut logic).
        const isStudent = role === "student";
        const actorName = isStudent
          ? s.students.find((x) => x.id === userId)?.name
          : role === "supervisor"
            ? s.supervisors.find((x) => x.id === userId)?.name
            : s.currentUser?.name;
        return {
          timeLogs: [log, ...s.timeLogs],
          students: recalculateHours(s.students, [log, ...s.timeLogs]),
          activity: logActivity(
            s.activity,
            "time_clock_out",
            `${actorName ?? "Someone"} added a manual ${hours.toFixed(1)}h entry`,
            s.currentUser?.id ?? "",
          ),
        };
      });
      return id;
    },
  };
}
