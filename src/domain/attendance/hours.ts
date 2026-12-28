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

type CompletedLog = Pick<TimeLog, "clockInAt" | "clockOutAt" | "breaks">;

function completedRange(log: CompletedLog): [number, number] | null {
  if (!log.clockOutAt) return null;
  const start = Date.parse(log.clockInAt);
  const end = Date.parse(log.clockOutAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return null;
  return [start, end];
}

/** Whole minutes between two ISO timestamps; 0 when the range is invalid. */
export function minutesBetween(inIso: string, outIso: string): number {
  const range = completedRange({ clockInAt: inIso, clockOutAt: outIso });
  if (!range) return 0;
  return Math.floor((range[1] - range[0]) / MS_PER_MINUTE);
}

/**
 * Exact completed minutes across logs. Overlapping intervals count once.
 * `until` (epoch ms) clips every interval at that instant, which yields the
 * cumulative hours as of a given week's end.
 */
export function totalMinutes(
  logs: CompletedLog[],
  options: { until?: number } = {},
): number {
  const ranges = logs
    .map((log) => completedRange(log))
    .filter((range): range is [number, number] => range !== null)
    .map(([start, end]) => [start, Math.min(end, options.until ?? end)] as [number, number])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let start = 0;
  let end = 0;
  for (const [a, b] of ranges) {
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
        minutes: minutesBetween(log.clockInAt, log.clockOutAt!),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.timeIn.localeCompare(b.timeIn));
}

export interface MonthlyTotal {
  month: string;
  minutes: number;
}

/** Completed minutes per Manila calendar month, oldest first. */
export function monthlyTotals(
  logs: (CompletedLog & { clockOutAt: string | null })[],
): MonthlyTotal[] {
  const totals = new Map<string, number>();
  for (const row of dailyRows(logs)) {
    const month = row.date.slice(0, 7);
    totals.set(month, (totals.get(month) ?? 0) + row.minutes);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, minutes]) => ({ month, minutes }));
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
