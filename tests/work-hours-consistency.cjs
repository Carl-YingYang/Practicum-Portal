/* Breaks must NOT count as work hours anywhere.
 *
 * One crafted Manila day (2026-03-02, Monday) with the same logs, compared
 * across EVERY place hours are computed or displayed:
 *   - student.loggedHours          (recalculateHours → totalMinutes)
 *   - time clock day card          (sessionWorkMs per log)
 *   - timesheet / report rows      (dailyRows minutes)
 *   - monthly totals               (monthlyTotals)
 *   - journal cumulative hours     (journalHours → minutesBetween/totalMinutes)
 *   - weekly / cohort selectors    (weeklyTimeMs, totalCompletedTimeMs,
 *                                   cohortTotalHours, elapsedMs)
 * plus the edge cases: several breaks, ending the day while on break,
 * weekly/monthly cutoffs during a break and mid-work, overlapping sessions
 * with overlapping breaks, and an approved time correction.
 *
 * Fails first (wall-time math counts the break), then passes after the fix.
 * Run: node tests/work-hours-consistency.cjs
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");

const hours = load("src/domain/attendance/hours.ts");
const prototype = load("src/lib/prototype.ts");
const selectors = load("src/lib/selectors.ts");
const journalPeriod = load("src/domain/journal-period.ts");

const MIN = 60000;
// Manila day 2026-03-02; +08:00 keeps the labels local.
const T = (hm) => `2026-03-02T${hm}:00+08:00`;

const log = (id, inAt, outAt, breaks) => ({
  id,
  userId: "s1",
  role: "student",
  clockInAt: T(inAt),
  clockOutAt: outAt ? T(outAt) : null,
  durationMs: null,
  breaks: (breaks ?? []).map(([a, b], i) => ({
    id: `${id}-b${i}`,
    startAt: T(a),
    endAt: b ? T(b) : null,
  })),
  createdAt: T("06:00"),
});

// The crafted day:
//  L4 07:00→08:00, two breaks (07:10-07:20, 07:30-07:40)  → work 40m
//  L1 08:00→17:00, lunch break 12:00-13:00                → work 480m
//  L3 09:00→10:00, break from session start (09:00-09:45) → work 15m (inside L1)
//  L2 16:00→18:00, break 16:30-17:30                      → work 60m (overlaps L1)
//  L5 19:00→20:00, ended WHILE on break (19:30→open)      → work 30m
//  Merged day work (overlaps/breaks deduped): 40+480+30+30 → 580m
//  Wall time (wrong): 60+540+60+120+60                    → 840m
const logs = [
  log("L4", "07:00", "08:00", [["07:10", "07:20"], ["07:30", "07:40"]]),
  log("L1", "08:00", "17:00", [["12:00", "13:00"]]),
  log("L3", "09:00", "10:00", [["09:00", "09:45"]]),
  log("L2", "16:00", "18:00", [["16:30", "17:30"]]),
  log("L5", "19:00", "20:00", [["19:30", null]]),
];
const DAY_WORK_MIN = 580; // merged: 40 + 480 + 30 (L2 tail) + 30 (L5)
const DAY_WALL_MIN = 840;

const students = [
  {
    id: "s1",
    name: "Test Student",
    role: "student",
    status: "active",
    requiredHours: 500,
    loggedHours: 0,
  },
];

test("per-log work time excludes breaks (several breaks, start-break, end-on-break)", () => {
  assert.equal(hours.sessionWorkMs(logs[1]) / MIN, 480, "L1 8h work");
  assert.equal(hours.sessionWorkMs(logs[0]) / MIN, 40, "L4 two breaks");
  assert.equal(hours.sessionWorkMs(logs[2]) / MIN, 15, "L3 break from start");
  assert.equal(hours.sessionWorkMs(logs[4]) / MIN, 30, "L5 ended on break");
});

test("merged day total dedupes overlapping sessions AND overlapping breaks", () => {
  assert.equal(hours.totalMinutes(logs), DAY_WORK_MIN, "work total");
  assert.notEqual(hours.totalMinutes(logs), DAY_WALL_MIN, "not wall time");
});

test("every place agrees for the same day", () => {
  const recalced = prototype.recalculateHours(students, logs);
  const loggedMin = recalced[0].loggedHours * 60;
  const months = hours.monthlyTotals(logs);
  const monthSum = months.reduce((s, m) => s + m.minutes, 0);
  const weekMs = selectors.weeklyTimeMs(logs, "s1", Date.parse(T("23:59")));
  const totalMs = selectors.totalCompletedTimeMs(logs, "s1");
  const cohortH = selectors.cohortTotalHours(logs);
  const cohortWeekMs = selectors.cohortWeeklyTimeMs(logs, Date.parse(T("23:59")));

  // Authoritative aggregates all show the merged WORK total.
  assert.equal(Math.round(loggedMin), DAY_WORK_MIN, "student.loggedHours");
  assert.equal(monthSum, DAY_WORK_MIN, "monthlyTotals");
  assert.equal(Math.round(weekMs / MIN), DAY_WORK_MIN, "weeklyTimeMs");
  assert.equal(Math.round(cohortWeekMs / MIN), DAY_WORK_MIN, "cohortWeeklyTimeMs");
  assert.equal(Math.round(totalMs / MIN), DAY_WORK_MIN, "totalCompletedTimeMs");
  assert.equal(Math.round(cohortH * 60), DAY_WORK_MIN, "cohortTotalHours");

  // Per-SESSION rows show each session's own work time (breaks excluded):
  const rows = hours.dailyRows(logs);
  assert.deepEqual(
    rows.map((r) => r.minutes),
    logs.map((t) => Math.round(hours.sessionWorkMs(t) / MIN)),
    "dailyRows minutes == per-session work time",
  );

  // Journal hours for that week use the same work minutes (journal hours
  // are DISPLAYED rounded to 0.1h, so allow ±6 minutes).
  const jh = journalPeriod.journalHours(logs, "s1", "2026-03-02", "weekly");
  assert.ok(
    Math.abs(jh.hours * 60 - DAY_WORK_MIN) <= 6,
    `journalHours.period ${jh.hours}h vs ${DAY_WORK_MIN}m`,
  );
  assert.ok(
    Math.abs(jh.cumulativeHours * 60 - DAY_WORK_MIN) <= 6,
    `journalHours.cumulative ${jh.cumulativeHours}h vs ${DAY_WORK_MIN}m`,
  );
});

test("cutoffs during a break and mid-work clip work time only", () => {
  // until 12:30 (inside lunch break): only 08:00-12:00 work counts → 240m
  assert.equal(hours.totalMinutes([logs[1]], { until: Date.parse(T("12:30")) }), 240);
  // until 13:30 (just after the break): 240 + 30 → 270m
  assert.equal(hours.totalMinutes([logs[1]], { until: Date.parse(T("13:30")) }), 270);
  // until 16:45 (inside L2's break): L1 work to 17:00 is past 16:45? no —
  // L1 work piece [13:00-17:00] clips to [13:00-16:45] = 225; L2 [16:00-16:30]
  // is inside it (dedupe) → 240 + 225 = 465m
  assert.equal(
    hours.totalMinutes([logs[1], logs[3]], { until: Date.parse(T("16:45")) }),
    465,
  );
});

test("an approved time correction keeps work totals consistent", () => {
  // Extend L1's clock-out 17:00 → 18:00 (approved correction): wall 10h,
  // work 9h (break still excluded). Every place must agree on 9h + the rest.
  const corrected = logs.map((t) =>
    t.id === "L1" ? { ...t, clockOutAt: T("18:00"), durationMs: 10 * 60 * MIN } : t,
  );
  const recalced = prototype.recalculateHours(students, corrected);
  const loggedMin = recalced[0].loggedHours * 60;
  const expected = hours.totalMinutes(corrected); // single source of truth
  assert.equal(expected, 610, "merged work after correction (40+540+30)");
  assert.equal(Math.round(loggedMin), expected, "loggedHours follows totalMinutes");
  assert.deepEqual(
    hours.dailyRows(corrected).map((r) => r.minutes),
    corrected.map((t) => Math.round(hours.sessionWorkMs(t) / MIN)),
    "dailyRows minutes == per-session work after correction",
  );
  // L1 alone: wall 600m, work 540m (break 60m excluded).
  assert.equal(Math.round(selectors.totalCompletedTimeMs([corrected[1]], "s1") / MIN), 540);
});

test("wall durationMs never drives displayed totals (source scan)", () => {
  // The views/exports must not sum raw durationMs for totals.
  const fs = require("node:fs");
  const path = require("node:path");
  const offenders = [];
  const check = (p) => {
    const text = fs.readFileSync(p, "utf8");
    if (/durationMs\s*\?\?|\.durationMs\)/.test(text) && /reduce|sum|\+=/.test(text))
      offenders.push(path.relative(process.cwd(), p));
  };
  const walk = (target) => {
    const stat = fs.statSync(target);
    if (stat.isFile()) return check(target);
    for (const f of fs.readdirSync(target, { withFileTypes: true })) {
      const p = path.join(target, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f.name)) check(p);
    }
  };
  walk("src/components");
  walk("src/lib/selectors.ts");
  assert.deepEqual(offenders, [], `these files still sum durationMs: ${offenders.join(", ")}`);
});
