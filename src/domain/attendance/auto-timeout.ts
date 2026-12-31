import type { PortalData } from "@/domain/portal/snapshot";
import { recalculateHours } from "@/lib/prototype";

/**
 * Automatic time out (similar to Jibble's auto clock-out).
 *
 * The SERVER is the authority: whenever school data is next read or changed,
 * any session still open past its scheduled time out is closed here — even if
 * the browser was closed the whole time. The recorded time out is the
 * scheduled time, never "now". Running this twice is safe (idempotent).
 */
/** No session may be longer than 16 hours. */
export const MAX_SESSION_MS = 16 * 3600000;
/** Default "Automatically time me out at" — 8:00 PM in the app timezone. */
export const DEFAULT_AUTO_OUT_TIME = "20:00";

/**
 * The scheduled time out for a session that starts at `clockInAt`.
 *
 * `requested` is "HH:MM" from the time-in form. When the requested time is
 * not after the time in, the session is scheduled for time in + 8 hours.
 * `schoolDefault` is the coordinator's configured default ("HH:MM"); it
 * replaces the built-in 8:00 PM default when valid.
 * The result is capped at time in + 16 hours (never longer than that).
 */
export function scheduledAutoTimeOut(
  clockInAt: string,
  requested?: string | null,
  schoolDefault?: string | null,
): string {
  const inMs = Date.parse(clockInAt);
  const day = new Date(inMs).toLocaleDateString("en-CA", {
    timeZone: "Asia/Manila",
  });
  const defaultTime = /^\d{2}:\d{2}$/.test(schoolDefault ?? "")
    ? (schoolDefault as string)
    : DEFAULT_AUTO_OUT_TIME;
  let out = Date.parse(`${day}T${defaultTime}:00+08:00`);
  if (/^\d{2}:\d{2}$/.test(requested ?? "")) {
    const parsed = Date.parse(`${day}T${requested}:00+08:00`);
    if (Number.isFinite(parsed)) out = parsed;
  }
  if (out <= inMs) out = inMs + 8 * 3600000;
  return new Date(Math.min(out, inMs + MAX_SESSION_MS)).toISOString();
}

function manilaClock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Close every overdue session and flag over-limit history, IN PLACE, on the
 * freshly decoded school data. Safe to run on every read/write:
 *  - an open session past its scheduled time out (or past 16 h when it has
 *    no schedule — data from before this feature) is closed AT the scheduled
 *    time, its open breaks are closed at the same instant, student hours are
 *    recalculated and an "auto timed out" marker + activity note is added;
 *  - a COMPLETED session longer than 16 hours is flagged `overLimit` for the
 *    student and supervisor to correct — its times are never edited here.
 * Returns what happened so the caller knows whether to persist.
 */
export function closeOverdueSessions(
  data: PortalData,
  now: number = Date.now(),
): { changed: boolean; closed: number; flagged: number } {
  let changed = false,
    closed = 0,
    flagged = 0;
  const logs = Array.isArray(data.timeLogs) ? data.timeLogs : [];
  for (const log of logs) {
    if (!log.clockOutAt) {
      const inMs = Date.parse(log.clockInAt);
      const deadlineMs = log.autoTimeOutAt
        ? Date.parse(log.autoTimeOutAt)
        : inMs + MAX_SESSION_MS;
      if (!Number.isFinite(inMs) || !Number.isFinite(deadlineMs)) continue;
      if (now <= deadlineMs) continue;
      const deadline = new Date(deadlineMs).toISOString();
      log.clockOutAt = deadline;
      log.durationMs = Math.max(0, deadlineMs - inMs);
      // Close open breaks at the same scheduled instant — a break that
      // started after the deadline (impossible in practice) stays zero-length.
      log.breaks = (log.breaks ?? []).map((b) =>
        b.endAt
          ? b
          : {
              ...b,
              endAt:
                deadlineMs > Date.parse(b.startAt)
                  ? deadline
                  : new Date(Date.parse(b.startAt)).toISOString(),
            },
      );
      log.autoTimedOut = true;
      changed = true;
      closed++;
      const name =
        data.students.find((s) => s.id === log.userId)?.name ??
        data.supervisors.find((s) => s.id === log.userId)?.name ??
        "Someone";
      data.activity = [
        {
          id: `auto-out-${log.id}`,
          type: "time_clock_out" as const,
          message: `${name} was automatically timed out at ${manilaClock(deadline)} — the session was still open past its limit. They can request a correction if the times are wrong.`,
          actorId: log.userId,
          timestamp: deadline,
        },
        ...(data.activity ?? []),
      ].slice(0, 100);
    } else if (!log.autoTimedOut && !log.overLimit) {
      // Existing completed sessions longer than 16 hours are flagged for
      // correction, not edited.
      const span =
        Date.parse(log.clockOutAt) - Date.parse(log.clockInAt);
      if (Number.isFinite(span) && span > MAX_SESSION_MS) {
        log.overLimit = true;
        changed = true;
        flagged++;
      }
    }
  }
  if (changed)
    data.students = recalculateHours(data.students ?? [], data.timeLogs ?? []);
  return { changed, closed, flagged };
}
