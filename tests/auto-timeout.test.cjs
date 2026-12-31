const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");
const {
  scheduledAutoTimeOut,
  closeOverdueSessions,
  MAX_SESSION_MS,
} = load("src/domain/attendance/auto-timeout.ts");
const { createPortalStore } = load("src/domain/portal/engine.ts");

const H = 3600000;

/** Minimal school data for closeOverdueSessions. */
function scenario(logs) {
  return {
    students: [
      {
        id: "s1",
        name: "Juan Demo",
        status: "active",
        loggedHours: 0,
        requiredHours: 250,
      },
    ],
    supervisors: [],
    activity: [],
    timeLogs: logs,
  };
}

test("auto time out defaults to 8:00 PM in Manila on the day of time in", () => {
  // Time in 2026-12-28 09:00 Manila → default auto time out 20:00 same day.
  assert.equal(
    scheduledAutoTimeOut("2026-12-28T01:00:00.000Z", undefined),
    "2026-12-28T12:00:00.000Z",
  );
  // An empty/garbage request falls back to the default too.
  assert.equal(
    scheduledAutoTimeOut("2026-12-28T01:00:00.000Z", "not-a-time"),
    "2026-12-28T12:00:00.000Z",
  );
});

test("a custom time out is honoured when it is after the time in", () => {
  // Time in 09:00 Manila, custom 17:30 → same day 17:30 Manila.
  assert.equal(
    scheduledAutoTimeOut("2026-12-28T01:00:00.000Z", "17:30"),
    "2026-12-28T09:30:00.000Z",
  );
});

test("a requested time that is not after the time in uses time in + 8 hours", () => {
  // Time in 21:00 Manila; 18:00 already passed → 05:00 the NEXT Manila day.
  assert.equal(
    scheduledAutoTimeOut("2026-12-28T13:00:00.000Z", "18:00"),
    "2026-12-28T21:00:00.000Z",
  );
  // Exactly equal is also "not after" → +8 h.
  assert.equal(
    scheduledAutoTimeOut("2026-12-28T12:00:00.000Z", "20:00"),
    "2026-12-28T20:00:00.000Z",
  );
});

test("no session may exceed 16 hours — the schedule is capped", () => {
  // Time in 06:00 Manila, requested 23:59 (>16 h later) → capped at 22:00.
  assert.equal(
    scheduledAutoTimeOut("2026-12-27T22:00:00.000Z", "23:59"),
    "2026-12-28T14:00:00.000Z",
  );
  // The +8 h fallback is always within the 16 h cap.
  const late = scheduledAutoTimeOut("2026-12-27T22:00:00.000Z", "06:00");
  assert.equal(late, "2026-12-28T06:00:00.000Z");
});

function student(id, clockInAt, extra = {}) {
  return {
    id,
    userId: "s1",
    role: "student",
    clockInAt,
    clockOutAt: null,
    durationMs: null,
    createdAt: clockInAt,
    breaks: [],
    ...extra,
  };
}

test("an overdue session closes at its scheduled time, never 'now' (browser closed)", () => {
  // Time in 08:00 Manila with a 17:00 schedule; "now" is 09:00 the next day.
  const data = scenario([
    student("t1", "2026-12-28T00:00:00.000Z", {
      autoTimeOutAt: "2026-12-28T09:00:00.000Z",
    }),
  ]);
  const now = Date.parse("2026-12-29T01:00:00.000Z");
  const result = closeOverdueSessions(data, now);
  assert.equal(result.changed, true);
  assert.equal(result.closed, 1);
  const log = data.timeLogs[0];
  // The recorded time out is the SCHEDULED time, not when the data was read.
  assert.equal(log.clockOutAt, "2026-12-28T09:00:00.000Z");
  assert.equal(log.durationMs, 9 * H);
  assert.equal(log.autoTimedOut, true);
  // The student's credited hours were recalculated (9 h work, no breaks).
  assert.equal(data.students[0].loggedHours, 9);
  // An activity entry marks the auto time out for the student/supervisor.
  assert.match(data.activity[0].message, /automatically timed out/);
});

test("open breaks close at the same scheduled instant and are excluded from hours", () => {
  const data = scenario([
    student("t1", "2026-12-28T00:00:00.000Z", {
      autoTimeOutAt: "2026-12-28T09:00:00.000Z",
      breaks: [
        { id: "b1", startAt: "2026-12-28T02:00:00.000Z", endAt: null },
      ],
    }),
  ]);
  const result = closeOverdueSessions(data, Date.parse("2026-12-29T01:00:00.000Z"));
  assert.equal(result.closed, 1);
  const log = data.timeLogs[0];
  assert.equal(log.breaks[0].endAt, "2026-12-28T09:00:00.000Z");
  // 9 h wall time minus the 7 h open break (closed at the deadline) = 2 h.
  assert.equal(data.students[0].loggedHours, 2);
});

test("closing overdue sessions is safe to run twice", () => {
  const data = scenario([
    student("t1", "2026-12-28T00:00:00.000Z", {
      autoTimeOutAt: "2026-12-28T09:00:00.000Z",
    }),
  ]);
  const now = Date.parse("2026-12-29T01:00:00.000Z");
  closeOverdueSessions(data, now);
  const snapshotAfterFirst = JSON.stringify(data.timeLogs);
  const activityCount = data.activity.length;
  const second = closeOverdueSessions(data, now);
  assert.equal(second.changed, false);
  assert.equal(second.closed, 0);
  assert.equal(JSON.stringify(data.timeLogs), snapshotAfterFirst);
  assert.equal(data.activity.length, activityCount);
  assert.equal(data.students[0].loggedHours, 9);
});

test("a legacy open session without a schedule closes at time in + 16 hours", () => {
  // Data from before the feature: no autoTimeOutAt, still open 20 h later.
  const data = scenario([student("t1", "2026-12-28T00:00:00.000Z")]);
  const result = closeOverdueSessions(data, Date.parse("2026-12-28T20:00:00.000Z"));
  assert.equal(result.closed, 1);
  assert.equal(data.timeLogs[0].clockOutAt, "2026-12-28T16:00:00.000Z");
  assert.equal(data.timeLogs[0].durationMs, MAX_SESSION_MS);
  assert.equal(data.timeLogs[0].autoTimedOut, true);
});

test("existing completed sessions over 16 hours are flagged, never edited", () => {
  // The forgotten ~70 h session from before this feature.
  const overLimit = student("t1", "2026-12-20T00:00:00.000Z", {
    clockOutAt: "2026-12-23T22:00:00.000Z",
    durationMs: 70 * H,
  });
  const healthy = student("t2", "2026-12-28T00:00:00.000Z", {
    clockOutAt: "2026-12-28T04:00:00.000Z",
    durationMs: 4 * H,
  });
  const data = scenario([overLimit, healthy]);
  const result = closeOverdueSessions(data, Date.parse("2026-12-29T00:00:00.000Z"));
  assert.equal(result.flagged, 1);
  assert.equal(data.timeLogs[0].overLimit, true);
  // Times stay untouched — the student requests a correction instead.
  assert.equal(data.timeLogs[0].clockOutAt, "2026-12-23T22:00:00.000Z");
  assert.equal(data.timeLogs[0].durationMs, 70 * H);
  assert.equal(data.timeLogs[0].autoTimedOut, undefined);
  assert.equal(data.timeLogs[1].overLimit, undefined);
});

test("clockIn stores the scheduled auto time out on the record", () => {
  const store = createPortalStore();
  store.getState().login("student");
  const s = store.getState();
  const id = s.clockIn(s.currentUser.studentId, "student", undefined, "17:30");
  const log = store.getState().timeLogs.find((t) => t.id === id);
  assert.ok(log?.autoTimeOutAt, "autoTimeOutAt must be set at time in");
  // The schedule must be after the time in and within 16 hours.
  const span = Date.parse(log.autoTimeOutAt) - Date.parse(log.clockInAt);
  assert.ok(span > 0 && span <= MAX_SESSION_MS);
});

test("clockIn with no explicit request still schedules a stop (schema allows both forms)", () => {
  const store = createPortalStore();
  store.getState().login("student");
  const s = store.getState();
  const id = s.clockIn(s.currentUser.studentId, "student");
  const log = store.getState().timeLogs.find((t) => t.id === id);
  assert.ok(log?.autoTimeOutAt);
});

test("the server closes an overdue session when the next command runs", () => {
  // Simulate the command path: decode → closeOverdueSessions → command.
  const data = scenario([
    student("t1", "2026-12-28T00:00:00.000Z", {
      autoTimeOutAt: "2026-12-28T09:00:00.000Z",
    }),
  ]);
  const now = Date.parse("2026-12-28T12:00:00.000Z");
  // Before any command, the data is read and closed in place.
  closeOverdueSessions(data, now);
  const store = createPortalStore();
  store.setState({ ...data, currentUser: store.getState().currentUser });
  // clockIn now finds NO active session for the student — the overdue one
  // was already closed at its scheduled time, so a new session can start.
  store.getState().login("student");
  const s = store.getState();
  const id = s.clockIn(s.currentUser.studentId, "student");
  const after = store.getState();
  const log = after.timeLogs.find((t) => t.id === id);
  assert.ok(log);
  assert.notEqual(log.id, "t1");
  // Exactly one open session exists.
  assert.equal(
    after.timeLogs.filter(
      (t) => t.userId === after.currentUser.studentId && !t.clockOutAt,
    ).length,
    1,
  );
});

test("the command schema accepts the JSON-transport clockIn forms", () => {
  // JSON turns a missing middle argument into null — the schema must
  // accept both undefined and null in optional slots, and still reject a
  // malformed "HH:MM".
  const { validateCommandArguments } = load("src/server/command-schema.ts");
  const run = (args) => {
    try {
      validateCommandArguments({
        action: "clockIn",
        args: structuredClone(args),
        ids: [],
        requestId: "r",
      });
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(run(["s1", "student", null, "17:30"]), true);
  assert.equal(run(["s1", "student", undefined, "17:30"]), true);
  assert.equal(run(["s1", "student", "focus time", "17:30"]), true);
  assert.equal(run(["s1", "student", null]), true);
  assert.equal(run(["s1", "student"]), true);
  assert.equal(run(["s1", "student", null, null]), true);
  assert.equal(run(["s1", "student", null, "25:99"]), false);
  assert.equal(run(["s1", "student", null, "9am"]), false);
});
