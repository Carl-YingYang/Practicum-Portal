const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");
const hours = load("src/domain/attendance/hours.ts");

test("formatHM renders the sample hours style", () => {
  assert.equal(hours.formatHM(2204), "36 h and 44m");
  assert.equal(hours.formatHM(0), "0 h and 0m");
  assert.equal(hours.formatHM(60), "1 h and 0m");
  assert.equal(hours.formatHM(-5), "0 h and 0m");
});

test("minutesBetween floors whole minutes and rejects invalid ranges", () => {
  assert.equal(
    hours.minutesBetween("2026-06-01T08:30:00+08:00", "2026-06-01T17:30:00+08:00"),
    540,
  );
  assert.equal(
    hours.minutesBetween("2026-06-01T08:30:14+08:00", "2026-06-01T08:45:44+08:00"),
    15,
  );
  assert.equal(hours.minutesBetween("2026-06-01T09:00:00+08:00", ""), 0);
  assert.equal(
    hours.minutesBetween("2026-06-01T09:00:00+08:00", "2026-06-01T08:00:00+08:00"),
    0,
  );
});

test("totalMinutes counts overlapping intervals once and honors the clip", () => {
  const logs = [
    { clockInAt: "2026-06-01T08:00:00+08:00", clockOutAt: "2026-06-01T12:00:00+08:00" },
    { clockInAt: "2026-06-01T11:30:00+08:00", clockOutAt: "2026-06-01T13:00:00+08:00" },
    { clockInAt: "2026-06-02T08:00:00+08:00", clockOutAt: "2026-06-02T09:00:00+08:00" },
  ];
  // 5 h day one (overlap merged) + 1 h day two.
  assert.equal(hours.totalMinutes(logs), 360);
  // Clipped at day-one noon: only the first 4 hours count.
  const noon = Date.parse("2026-06-01T12:00:00+08:00");
  assert.equal(hours.totalMinutes(logs, { until: noon }), 240);
  // A running session contributes nothing until it is completed.
  assert.equal(
    hours.totalMinutes([
      { clockInAt: "2026-06-01T08:00:00+08:00", clockOutAt: null },
    ]),
    0,
  );
});

test("weekRange returns Monday-Sunday clipped to the placement window", () => {
  // 2026-06-03 is a Wednesday.
  assert.deepEqual(
    hours.weekRange("2026-06-03", "2026-06-01", "2026-06-30"),
    { start: "2026-06-01", end: "2026-06-07" },
  );
  assert.deepEqual(
    hours.weekRange("2026-06-01", "2026-06-03", null),
    { start: "2026-06-03", end: "2026-06-07" },
  );
  // A week starting after the placement end clamps to a degenerate week.
  assert.deepEqual(
    hours.weekRange("2026-06-30", null, "2026-06-28"),
    { start: "2026-06-29", end: "2026-06-29" },
  );
});

test("dailyRows and monthlyTotals bucket in Manila time regardless of TZ", () => {
  // 2026-06-01 23:30 UTC = 2026-06-02 07:30 in Manila.
  const logs = [
    { clockInAt: "2026-06-01T23:30:00Z", clockOutAt: "2026-06-02T01:30:00Z" },
    { clockInAt: "2026-06-03T01:00:00Z", clockOutAt: "2026-06-03T05:00:00Z" },
  ];
  const rows = hours.dailyRows(logs);
  assert.equal(rows[0].date, "2026-06-02");
  assert.equal(rows[0].timeIn, "07:30");
  assert.equal(rows[0].minutes, 120);
  assert.equal(rows[1].date, "2026-06-03");
  assert.equal(rows[1].minutes, 240);
  const totals = hours.monthlyTotals(logs);
  assert.deepEqual(totals, [{ month: "2026-06", minutes: 360 }]);
});
