"use client";

import * as React from "react";
import {
  formatDate,
  formatDuration,
  formatTime,
} from "@/lib/selectors";
import { sessionWorkMs, type TimeLog } from "@/lib/types";
import { Coffee, Play, CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";

/** Returns the ISO date (yyyy-mm-dd) of the Monday of the week containing `iso`. */
function weekKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "1970-01-05";
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  return monday.toISOString().slice(0, 10);
}

function weekLabelFromKey(key: string): string {
  const d = new Date(key);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Local (not UTC) yyyy-mm-dd so a day never splits at midnight UTC. */
function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "1970-01-01";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface WeeklyGroupedSessionsProps {
  sessions: TimeLog[];
  /** Per-period action (e.g. delete/discard) rendered inside the day card. */
  renderRowAction?: (session: TimeLog) => React.ReactNode;
  /** Called when a work period is clicked. */
  onRowClick?: (session: TimeLog) => void;
  /** Empty-state element when there are no sessions. */
  emptyState?: React.ReactNode;
  className?: string;
}

interface DayGroup {
  key: string;
  logs: TimeLog[]; // one or more work periods of the same calendar day
  workMs: number; // sum of work periods, breaks excluded
}

interface WeekGroup {
  key: string;
  label: string;
  days: DayGroup[];
  subtotalMs: number;
  periodCount: number;
}

/**
 * ONE entry per day: each day card shows its work periods and breaks inside;
 * the day's hours are the sum of the work periods (break time excluded).
 * Older single-session records render naturally as a one-period day.
 */
export function WeeklyGroupedSessions({
  sessions,
  renderRowAction,
  onRowClick,
  emptyState,
  className,
}: WeeklyGroupedSessionsProps) {
  const groups: WeekGroup[] = React.useMemo(() => {
    const completed = sessions
      .filter((t) => t.clockOutAt !== null)
      .sort((a, b) => (a.clockInAt < b.clockInAt ? 1 : -1)); // newest first
    const weeks = new Map<string, Map<string, TimeLog[]>>();
    for (const t of completed) {
      const wk = weekKey(t.clockInAt);
      if (!weeks.has(wk)) weeks.set(wk, new Map());
      const days = weeks.get(wk)!;
      const dk = dayKey(t.clockInAt);
      if (!days.has(dk)) days.set(dk, []);
      days.get(dk)!.push(t);
    }
    return Array.from(weeks.entries()).map(([key, days]) => {
      const dayGroups: DayGroup[] = Array.from(days.entries()).map(
        ([dk, logs]) => ({
          key: dk,
          logs,
          workMs: logs.reduce((s, t) => s + sessionWorkMs(t), 0),
        }),
      );
      return {
        key,
        label: weekLabelFromKey(key),
        days: dayGroups,
        subtotalMs: dayGroups.reduce((s, d) => s + d.workMs, 0),
        periodCount: dayGroups.reduce((s, d) => s + d.logs.length, 0),
      };
    });
  }, [sessions]);

  if (groups.length === 0) {
    return <>{emptyState ?? null}</>;
  }

  return (
    <div className={cn("divide-y divide-border", className)}>
      {groups.map((group) => (
        <div key={group.key} className="bg-card">
          {/* Week header */}
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-4 py-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
                Week of {group.label}
              </span>
              <span className="text-[11px] text-muted-foreground">
                · {group.periodCount} work period
                {group.periodCount === 1 ? "" : "s"}
              </span>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
              {formatDuration(group.subtotalMs)} work
            </span>
          </div>
          {/* One card per day */}
          <ul className="divide-y divide-border/50">
            {group.days.map((day) => (
              <li key={day.key} className="px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {formatDate(day.logs[0].clockInAt)}
                  </span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {formatDuration(day.workMs)} work
                  </span>
                </div>
                {/* Work periods inside the day */}
                <ul className="mt-1.5 space-y-1">
                  {day.logs.map((t) => {
                    const breaks = t.breaks ?? [];
                    return (
                      <li key={t.id}>
                        <div
                          className={cn(
                            "flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/30 px-2.5 py-1.5",
                            onRowClick && "cursor-pointer hover:bg-muted/60",
                          )}
                          onClick={onRowClick ? () => onRowClick(t) : undefined}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="font-mono tabular-nums">
                              {formatTime(t.clockInAt)} → {formatTime(t.clockOutAt!)}
                            </span>
                            {breaks.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px]">
                                <Coffee className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {breaks.length} break{breaks.length === 1 ? "" : "s"}
                              </span>
                            )}
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                              {formatDuration(sessionWorkMs(t))} work
                            </span>
                            {renderRowAction && (
                              <span
                                className="inline-flex"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {renderRowAction(t)}
                              </span>
                            )}
                          </span>
                        </div>
                        {/* Breaks of this period */}
                        {breaks.length > 0 && (
                          <ul className="ml-4 mt-0.5 space-y-0.5">
                            {breaks.map((b) => (
                              <li
                                key={b.id}
                                className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
                              >
                                <Coffee className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span className="font-mono tabular-nums">
                                  {formatTime(b.startAt)} →{" "}
                                  {b.endAt ? formatTime(b.endAt) : "ongoing"}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {t.note && (
                          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                            {t.note}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export default WeeklyGroupedSessions;
