/* Part A — time clock: breaks, continue, daily grouping data, sub-minute
 * discard (audited, own-session-only), no student deletes, idempotent clock-in.
 * Fails first (new commands don't exist yet), then passes after implementation.
 * Run: node tests/time-clock-breaks.cjs
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { startServer } = require("./server-harness.cjs");

const uuid = () => globalThis.crypto.randomUUID();

async function cmd(page, action, args = [], ids = []) {
  const response = await page.evaluate(
    async ({ action, args, ids }) => {
      const requestId = globalThis.crypto.randomUUID();
      const response = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, args, ids, requestId }),
      });
      const body = await response.json().catch(() => ({}));
      return { status: response.status, body };
    },
    { action, args, ids },
  );
  return response;
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  const app = await startServer(3141);
  try {
    // Sign in as a demo student.
    await page.goto(app.baseURL);
    await page.waitForTimeout(400);
    const student = await page.evaluate(async () => {
      const session = await (await fetch("/api/auth/session")).json();
      const actor = session.demoAccounts.find((u) => u.role === "student");
      const response = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: actor.id }),
      });
      if (!response.ok) throw new Error(await response.text());
      const data = await (await fetch("/api/portal")).json();
      const profile =
        data.data?.students?.find((st) => st.email === actor.email) ??
        data.data?.supervisors?.find((st) => st.email === actor.email) ??
        data.data?.coordinators?.find((st) => st.email === actor.email);
      return { id: actor.id, pid: profile?.id ?? actor.id };
    });

    const data = () =>
      page.evaluate(async () => (await (await fetch("/api/portal")).json()).data);

    // ---- 1. Break flow: clockIn → break → resume → clockOut -----------
    const in1 = await cmd(page, "clockIn", [student.pid, "student"], [uuid()]);
    assert.equal(in1.status, 200, `clockIn ok (${in1.status}: ${JSON.stringify(in1.body).slice(0, 200)})`);

    const brk = await cmd(page, "startBreak", [student.pid], [uuid()]);
    assert.equal(brk.status, 200, `startBreak exists+ok (${brk.status}: ${JSON.stringify(brk.body).slice(0, 200)})`);

    // Wait >1s so the break span is measurable.
    await page.waitForTimeout(1200);
    const brkEnd = await cmd(page, "endBreak", [student.pid], []);
    assert.equal(brkEnd.status, 200, `endBreak ok (${brkEnd.status})`);

    const out1 = await cmd(page, "clockOut", [student.pid], []);
    assert.equal(out1.status, 200, `clockOut ok (${out1.status})`);

    const d1 = await data();
    const log = d1.timeLogs.find((t) => t.clockOutAt);
    assert.ok(log, "session closed");
    assert.ok(Array.isArray(log.breaks) && log.breaks.length === 1, "break recorded on the log");
    assert.ok(log.breaks[0].endAt, "break closed");
    const breakMs = new Date(log.breaks[0].endAt) - new Date(log.breaks[0].startAt);
    assert.ok(breakMs > 500, `break span measurable (${breakMs}ms)`);
    // durationMs includes the break (raw), but work time must exclude it.
    assert.ok(log.durationMs > breakMs, "duration > break");

    // ---- 2. Continue: second session same day, no duplicate active ----
    const in2 = await cmd(page, "clockIn", [student.pid, "student"], [uuid()]);
    assert.equal(in2.status, 200, "continue: second clockIn ok");
    const d2 = await data();
    const open = d2.timeLogs.filter((t) => !t.clockOutAt);
    assert.equal(open.length, 1, `exactly one open session (${open.length})`);
    const out2 = await cmd(page, "clockOut", [student.pid], []);
    assert.equal(out2.status, 200, "continue: clockOut ok");

    // ---- 3. Idempotent double clock-in --------------------------------
    const in3a = await cmd(page, "clockIn", [student.pid, "student"], [uuid()]);
    const d3 = await data();
    const openBefore = d3.timeLogs.filter((t) => !t.clockOutAt).length;
    const in3b = await cmd(page, "clockIn", [student.pid, "student"], [uuid()]);
    const d3b = await data();
    const openAfter = d3b.timeLogs.filter((t) => !t.clockOutAt).length;
    assert.equal(openBefore, 1, "one open session before double clock-in");
    assert.equal(openAfter, 1, `double clock-in did not create a second session (${openAfter})`);
    assert.equal(in3b.status, 200, "double clock-in succeeds silently");

    // ---- 4. Sub-minute discard: own session only, audited -------------
    const out3 = await cmd(page, "clockOut", [student.pid], []);
    assert.equal(out3.status, 200, "clockOut the <1min session");
    const d4 = await data();
    const mine = d4.timeLogs.filter((t) => t.userId === (student.pid));
    const tiny = mine[0]; // newest first
    assert.ok(tiny.durationMs < 60000, "session is under a minute");
    const activityBefore = (d4.activity ?? []).length;

    const discard = await cmd(page, "discardOwnSession", [tiny.id], []);
    assert.equal(
      discard.status,
      200,
      `discardOwnSession exists+ok (${discard.status}: ${JSON.stringify(discard.body).slice(0, 200)})`,
    );
    const d5 = await data();
    assert.ok(!d5.timeLogs.some((t) => t.id === tiny.id), "tiny session removed");
    assert.ok(
      (d5.activity ?? []).length > activityBefore,
      "discard is audited in the activity log",
    );

    // Discard someone else's session → denied.
    const otherLog = d5.timeLogs.find((t) => t.userId !== (student.pid) && t.clockOutAt);
    if (otherLog) {
      const stolen = await cmd(page, "discardOwnSession", [otherLog.id], []);
      assert.equal(stolen.status, 403, "cannot discard another user's session");
    }

    // ---- 5. Students still cannot delete logs -------------------------
    const mineNow = (await data()).timeLogs.filter(
      (t) => t.userId === (student.pid) && t.clockOutAt,
    );
    if (mineNow.length) {
      const del = await cmd(page, "deleteTimeLog", [mineNow[0].id], []);
      assert.equal(del.status, 403, "student deleteTimeLog denied");
    }

    console.log("TIME-CLOCK PART A PASSED");
  } catch (error) {
    console.error("TIME-CLOCK PART A FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await app.stop();
  }
})();
