import type { TimeLog } from "@/lib/types";

/**
 * The single source of truth for practicum hours. Everything that displays,
 * sums or buckets attendance — student dashboard, supervisor views,
 * coordinator progress, journal cumulative hours, the attendance summary and
 * the Word export — reads from these pure functions. Minutes are stored and
 * summed as integers only; no floating hours.
 */
export const PORTAL_TIMEZONE = "Asia/Manila";

const MS_PER_MINUTE = 60000;

export type CompletedLog = Pick<TimeLog, "clockInAt" | "clockOutAt" | "breaks">;

/** Wall-clock span of a completed session (epoch ms), null when invalid. */
function completedRange(
  log: CompletedLog,
  options: { until?: number } = {},
): [number, number] | null {
  if (!log.clockOutAt) return null;
  const start = Date.parse(log.clockInAt);
  const end = Date.parse(log.clockOutAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return null;
  const clipped = Math.min(end, options.until ?? end);
  return clipped > start ? [start, clipped] : null;
}

/**
 * The ONE definition of work time: session wall time minus breaks. Breaks
 * are unpaid; a break that is still open at clock-out (or "now" for an
 * active session) is counted up to that instant.
 */
export function sessionWorkMs(
  log: CompletedLog,
  now: number = Date.now(),
): number {
  const start = Date.parse(log.clockInAt);
  const end = log.clockOutAt ? Date.parse(log.clockOutAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  const breaks = (log.breaks ?? [])
    .map((b) => {
      const bs = Date.parse(b.startAt);
      const be = b.endAt ? Date.parse(b.endAt) : now;
      return [Math.max(bs, start), Math.min(be, end)] as [number, number];
    })
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  let work = 0;
  let cursor = start;
  for (const [a, b] of breaks) {
    if (a > cursor) work += a - cursor;
    cursor = Math.max(cursor, b);
  }
  work += Math.max(0, end - cursor);
  return Math.max(0, work);
}

/**
 * Exact completed WORK minutes across logs — breaks excluded, overlapping
 * intervals (and overlapping breaks across sessions) counted once, and each
 * log clipped to the optional [from, until] window (weekly/monthly and
 * journal cutoffs). Whole minutes only; no floating hours.
 */
export function totalMinutes(
  logs: CompletedLog[],
  options: { from?: number; until?: number } = {},
): number {
  const pieces = logs
    .flatMap((log) => {
      const range = completedRange(log, options);
      if (!range) return [];
      const [start, end] = range;
      const now = options.until ?? Date.now();
      const breaks = (log.breaks ?? [])
        .map((b) => {
          const bs = Date.parse(b.startAt);
          const be = b.endAt ? Date.parse(b.endAt) : now;
          return [Math.max(bs, start), Math.min(be, end)] as [number, number];
        })
        .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
        .sort((x, y) => x[0] - y[0]);
      const out: [number, number][] = [];
      let cursor = start;
      for (const [a, b] of breaks) {
        if (a > cursor) out.push([cursor, a]);
        cursor = Math.max(cursor, b);
      }
      if (end > cursor) out.push([cursor, end]);
      return out;
    })
    .filter(([start, end]) => end > start && end > (options.from ?? -Infinity))
    .map(([start, end]) => [Math.max(start, options.from ?? start), end] as [number, number])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let start = 0;
  let end = 0;
  for (const [a, b] of pieces) {
    if (a <= end) {
      end = Math.max(end, b);
    } else {
      total += Math.max(0, end - start);
      start = a;
      end = b;
    }
  }
  return Math.floor((total + Math.max(0, end - start)) / MS_PER_MINUTE);
}

/**
 * @deprecated wall-clock minutes between two instants (ignores breaks).
 * Only for displaying the raw length of one specific span; never for hours
 * that count toward the requirement — use totalMinutes/sessionWorkMs.
 */
export function minutesBetween(inIso: string, outIso: string): number {
  const start = Date.parse(inIso);
  const end = Date.parse(outIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return 0;
  return Math.floor((end - start) / MS_PER_MINUTE);
}

/** "36 h and 44m" — the hours display used by journals, summaries and the report. */
export function formatHM(minutes: number): string {
  const safe = Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0;
  return `${Math.floor(safe / 60)} h and ${safe % 60}m`;
}

/** Manila-local calendar parts for an ISO timestamp. */
function manilaParts(iso: string): {
  date: string;
  time: string;
  weekday: string;
  month: string;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: PORTAL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`,
    weekday: parts.weekday ?? "",
    month: `${parts.year}-${parts.month}`,
  };
}

export interface DailyRow {
  date: string;
  weekday: string;
  timeIn: string;
  timeOut: string | null;
  minutes: number;
}

/** One row per completed session, bucketed in Manila time, oldest first. */
export function dailyRows(logs: (CompletedLog & { clockOutAt: string | null })[]): DailyRow[] {
  return logs
    .filter((log) => log.clockOutAt)
    .map((log) => {
      const inParts = manilaParts(log.clockInAt);
      const outParts = manilaParts(log.clockOutAt!);
      return {
        date: inParts.date,
        weekday: inParts.weekday,
        timeIn: inParts.time,
        timeOut: outParts.time,
        minutes: Math.floor(sessionWorkMs(log) / MS_PER_MINUTE),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.timeIn.localeCompare(b.timeIn));
}

export interface MonthlyTotal {
  month: string;
  minutes: number;
}

/** Completed WORK minutes per Manila calendar month, oldest first.
 *  Overlapping sessions within a month count once (same rule as totals). */
export function monthlyTotals(
  logs: (CompletedLog & { clockInAt: string; clockOutAt: string | null })[],
): MonthlyTotal[] {
  const byMonth = new Map<string, CompletedLog[]>();
  for (const log of logs) {
    if (!log.clockOutAt) continue;
    const month = manilaParts(log.clockInAt).month;
    const list = byMonth.get(month) ?? [];
    list.push(log);
    byMonth.set(month, list);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, monthLogs]) => ({
      month,
      minutes: totalMinutes(monthLogs),
    }));
}

/**
 * Monday–Sunday week containing `date`, clipped to the student's placement
 * window (either bound may be empty). Dates are YYYY-MM-DD.
 */
export function weekRange(
  date: string,
  studentStart?: string | null,
  studentEnd?: string | null,
): { start: string; end: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error("Choose a valid journal date.");
  const parsed = new Date(date + "T12:00:00Z");
  const weekday = (parsed.getUTCDay() + 6) % 7;
  const shift = (base: Date, days: number) => {
    const next = new Date(base);
    next.setUTCDate(next.getUTCDate() + days);
    return next.toISOString().slice(0, 10);
  };
  let start = shift(parsed, -weekday);
  let end = shift(parsed, 6 - weekday);
  if (studentStart && start < studentStart) start = studentStart;
  if (studentEnd && end > studentEnd) end = studentEnd;
  if (start > end) end = start;
  return { start, end };
}
