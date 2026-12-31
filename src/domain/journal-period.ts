import type { Journal, TimeLog } from "@/lib/types";
import { totalMinutes } from "@/domain/attendance/hours";
export type JournalCadence = "daily" | "weekly" | "twice-weekly";
export const cadenceLabels: Record<JournalCadence, string> = {
  daily: "Daily",
  weekly: "Weekly",
  "twice-weekly": "Twice a week",
};
export function journalPeriodLabel(journal: Pick<Journal, "date" | "cadence">) {
  const cadence = journal.cadence ?? "weekly";
  const period = journalPeriod(journal.date, cadence);
  return `${cadenceLabels[cadence]} · ${period.start} – ${period.end}`;
}
export function calendarDay(date: string, offset: number) {
  const day = new Date(date + "T12:00:00Z");
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

/** Monday of the week containing `date` (UTC-safe, YYYY-MM-DD). */
export function weekMonday(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)))
    throw new Error("Choose a valid journal date.");
  const weekday = (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
  return calendarDay(date, -weekday);
}

/**
 * Internship week number for forms: 1 during the placement's first week,
 * counted in whole weeks since the start date. "" when there is no start
 * date (the form field then stays blank instead of guessing).
 */
export function internshipWeekNumber(
  startDate: string | null | undefined,
  today: string,
): string {
  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return "";
  const start = Date.parse(startDate + "T00:00:00+08:00");
  const now = Date.parse(today + "T00:00:00+08:00");
  if (!Number.isFinite(start) || !Number.isFinite(now)) return "";
  const days = Math.floor((now - start) / 86400000);
  if (days < 0) return "";
  return String(Math.floor(days / 7) + 1);
}

/**
 * With weekly cadence a journal always belongs to exactly one week, so its
 * date IS the Monday of that week. Any other weekday input snaps here.
 */
export function snapDateToCadence(
  date: string,
  cadence: JournalCadence = "weekly",
) {
  if (cadence !== "weekly") return date;
  return weekMonday(date);
}

/** "Week of Mon, Dec 28, 2026 – Sun, Jan 3, 2027" — plain words, no math. */
export function weekLabel(start: string, end: string) {
  const fmt = (iso: string, weekday: string) =>
    `${weekday}, ` +
    new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  return `Week of ${fmt(start, "Mon")} – ${fmt(end, "Sun")}`;
}

/**
 * The journal (any status) that already covers `date`'s period, or undefined.
 * With weekly cadence this is the one-journal-per-week rule.
 */
export function journalForPeriod(
  journals: Journal[],
  studentId: string,
  date: string,
  cadence: JournalCadence = "weekly",
  statuses?: Journal["status"][],
) {
  const period = journalPeriod(date, cadence);
  return journals.find((j) => {
    if (j.studentId !== studentId) return false;
    if (statuses && !statuses.includes(j.status)) return false;
    const own = journalPeriod(j.date, j.cadence ?? cadence);
    return own.start <= period.end && own.end >= period.start;
  });
}

/**
 * Week picker rows (newest first): every week that has completed attendance,
 * plus the current week. Label follows weekLabel; `journal` marks a week that
 * already has an entry so the picker can say so.
 */
export function weekPickerOptions(
  logs: TimeLog[],
  journals: Journal[],
  studentId: string,
  today: string,
  cadence: JournalCadence = "weekly",
) {
  const monday = weekMonday(today);
  const days = new Set<string>([today]);
  for (const log of logs) {
    if (log.userId !== studentId || log.role !== "student") continue;
    if (!log.clockOutAt) continue;
    let day = new Date(log.clockInAt).toLocaleDateString("en-CA", {
      timeZone: "Asia/Manila",
    });
    const end = new Date(Date.parse(log.clockOutAt) - 1).toLocaleDateString(
      "en-CA",
      { timeZone: "Asia/Manila" },
    );
    for (
      let i = 0;
      day <= end && day <= today && i < 366;
      day = calendarDay(day, 1), i++
    )
      days.add(day);
  }
  const mondays = new Set<string>([monday]);
  for (const day of days) mondays.add(weekMonday(day));
  return [...mondays]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 30)
    .map((start) => {
      const end = calendarDay(start, 6);
      const journal = journalForPeriod(journals, studentId, start, cadence);
      return {
        date: start,
        end,
        label: weekLabel(start, end),
        journal,
      };
    });
}
export function journalPeriod(
  date: string,
  cadence: JournalCadence = "weekly",
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)))
    throw new Error("Choose a valid journal date.");
  const weekday = (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
  const monday = calendarDay(date, -weekday);
  const start =
    cadence === "daily"
      ? date
      : cadence === "twice-weekly" && weekday > 2
        ? calendarDay(monday, 3)
        : monday;
  const end =
    cadence === "daily"
      ? date
      : cadence === "twice-weekly" && weekday < 3
        ? calendarDay(monday, 2)
        : calendarDay(monday, 6);
  return {
    start,
    end,
    startMs: Date.parse(start + "T00:00:00+08:00"),
    endMs: Date.parse(calendarDay(end, 1) + "T00:00:00+08:00"),
  };
}
export function journalHours(
  logs: TimeLog[],
  studentId: string,
  date: string,
  cadence: JournalCadence = "weekly",
) {
  const period = journalPeriod(date, cadence);
  const studentLogs = logs.filter(
    (log) => log.userId === studentId && log.role === "student",
  );
  // Hours inside the period: WORK minutes only (breaks excluded), each log
  // clipped at both period bounds, overlapping sessions merged once.
  const periodMinutes = totalMinutes(studentLogs, {
    from: period.startMs,
    until: period.endMs,
  });
  const cumulativeMinutes = totalMinutes(studentLogs, { until: period.endMs });
  const hours = (minutes: number) => Math.round(minutes / 6) / 10;
  return {
    ...period,
    hours: hours(periodMinutes),
    cumulativeHours: hours(cumulativeMinutes),
  };
}
export function nextJournalDate(
  logs: TimeLog[],
  journals: Journal[],
  studentId: string,
  today: string,
  cadence: JournalCadence = "weekly",
) {
  // One journal per period in ANY status — a draft also occupies its week,
  // so "New Journal" proposes the first week that has no entry at all.
  const occupied = journals
    .filter((journal) => journal.studentId === studentId)
    .map((journal) => journalPeriod(journal.date, journal.cadence ?? cadence));
  const dates = logs
    .filter(
      (log) =>
        log.userId === studentId && log.role === "student" && log.clockOutAt,
    )
    .flatMap((log) => {
      const start = new Date(log.clockInAt).toLocaleDateString("en-CA", {
        timeZone: "Asia/Manila",
      });
      const end = new Date(Date.parse(log.clockOutAt!) - 1).toLocaleDateString(
        "en-CA",
        { timeZone: "Asia/Manila" },
      );
      const days: string[] = [];
      for (
        let day = start;
        day <= end && day <= today && days.length < 366;
        day = calendarDay(day, 1)
      )
        days.push(day);
      return days;
    })
    .sort();
  return (
    dates.find((date) => {
      const period = journalPeriod(date, cadence);
      return !occupied.some(
        (previous) =>
          period.start <= previous.end && period.end >= previous.start,
      );
    }) ?? today
  );
}
