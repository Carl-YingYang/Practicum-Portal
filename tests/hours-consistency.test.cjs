const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");
const hours = load("src/domain/attendance/hours.ts");
const { recalculateHours } = load("src/lib/prototype.ts");
const { journalHours } = load("src/domain/journal-period.ts");
const { attendanceMinutes } = load("src/domain/reports/checks.ts");

const logs = [
  { userId: "s1", role: "student", clockInAt: "2026-06-01T00:30:00Z", clockOutAt: "2026-06-01T05:00:00Z", durationMs: 4 * 3600000 },
  { userId: "s1", role: "student", clockInAt: "2026-06-02T00:30:00Z", clockOutAt: "2026-06-02T09:30:00Z", durationMs: 9 * 3600000 },
  { userId: "s1", role: "student", clockInAt: "2026-06-03T00:30:00Z", clockOutAt: null, durationMs: null },
  { userId: "s2", role: "student", clockInAt: "2026-06-01T01:00:00Z", clockOutAt: "2026-06-01T03:00:00Z", durationMs: 2 * 3600000 },
];
const students = [
  { id: "s1", requiredHours: 250, status: "active" },
  { id: "s2", requiredHours: 250, status: "active" },
];
const data = { timeLogs: logs };

test("dashboard, journal cumulative, attendance summary and report agree", () => {
  // Dashboard total (student.loggedHours), in minutes.
  const dashboardMinutes =
    Math.round(recalculateHours(students, logs)[0].loggedHours * 60);
  // Journal cumulative hours at the end of the week containing 2026-06-03.
  const journal = journalHours(logs, "s1", "2026-06-03");
  const journalMinutes = Math.round(journal.cumulativeHours * 60);
  // Attendance summary / report attendance grand total.
  const summaryMinutes = attendanceMinutes(data, "s1");
  // Raw hours module result.
  const rawMinutes = hours.totalMinutes(
    logs.filter((l) => l.userId === "s1"),
  );
  assert.equal(dashboardMinutes, rawMinutes);
  assert.equal(journalMinutes, rawMinutes);
  assert.equal(summaryMinutes, rawMinutes);
  assert.equal(hours.formatHM(rawMinutes), "13 h and 30m");
  // A running session never adds hours.
  assert.equal(dashboardMinutes, 810);
});
