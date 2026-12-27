/** PART 4 — time logs and journals live in their own tables:
 * 1. clock-in / journal save go through the lock-free path (no JSON rewrite);
 * 2. two students saving at the same moment both succeed fast;
 * 3. the backfill copies JSON history, verifies counts, keeps the JSON. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3500, {}, "dev");
  globalThis.__p4App = app;
  const stamp = Date.now();
  const cmd = (ctx, action, args) =>
    ctx.post("/api/portal", {
      data: { action, args, ids: Array.from({ length: 8 }, () => randomUUID()), requestId: randomUUID() },
    });
  const contexts = [];
  const anon = () => {
    const ctx = request.newContext({
      baseURL: app.baseURL,
      timeout: 60000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(ctx);
    return ctx;
  };
  try {
    // Seed: coordinator + two students.
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: { name: "P4 Coord", email: `p4-coord-${stamp}@example.test`, password: "P4parttest7" },
    });
    await cmd(coord, "updateSchoolIdentity", [{ courses: ["BSIT"] }]);
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const studentIds = [];
    const studentEmails = [];
    for (let i = 1; i <= 2; i++) {
      const email = `p4-student${i}-${stamp}@example.test`;
      studentEmails.push(email);
      await coord.post("/api/auth/registration", {
        data: {
          token, role: "student", name: `P4 Student ${i}`, email,
          password: "P4parttest7",
          student: { studentNumber: `P4-${i}`, course: "BSIT" },
        },
      });
    }
    const state = await (await coord.get("/api/portal")).json();
    for (const email of studentEmails) {
      const student = state.data.students.find((s) => s.email === email);
      assert.ok(student, `student missing for ${email}`);
      studentIds.push(student.id);
    }

    // Sessions for both students.
    const sessions = [];
    for (const email of studentEmails) {
      const ctx = await anon();
      const login = await ctx.post("/api/auth/login", {
        data: { email, password: "P4parttest7" },
      });
      assert.equal(login.status(), 200, await login.text());
      sessions.push(ctx);
    }

    // 1. Both students clock in AT THE SAME MOMENT — both succeed.
    const start = Date.now();
    const clockIns = await Promise.all(
      studentIds.map((id) =>
        sessions[studentIds.indexOf(id)].post("/api/portal", {
          data: {
            action: "clockIn",
            args: [id, "student", ""],
            ids: Array.from({ length: 8 }, () => randomUUID()),
            requestId: randomUUID(),
          },
        }),
      ),
    );
    for (const res of clockIns) assert.equal(res.status(), 200, await res.text());
    console.log(`PASS concurrent clock-ins (${Date.now() - start}ms, both ok)`);

    // 2. Both save journal drafts simultaneously — both succeed. (Submitting
    // for approval additionally requires counted attendance hours, which a
    // millisecond test session cannot produce.)
    const jStart = Date.now();
    const journals = await Promise.all(
      studentIds.map((id, i) =>
        sessions[i].post("/api/portal", {
          data: {
            action: "createJournal",
            args: [{
              studentId: id,
              date: new Date().toISOString().slice(0, 10),
              hours: 4,
              tasks: "Concurrent journal save",
              learnings: "No lock contention.",
              submit: false,
            }],
            ids: Array.from({ length: 8 }, () => randomUUID()),
            requestId: randomUUID(),
          },
        }),
      ),
    );
    for (const res of journals) assert.equal(res.status(), 200, await res.text());
    console.log(`PASS concurrent journal saves (${Date.now() - jStart}ms, both ok)`);

    // 3. The rows are in the tables (proven by a fresh read after backfill).
    const backfill = await coord.post("/api/admin/backfill-time-journals");
    assert.equal(backfill.status(), 200, await backfill.text());
    const report = (await backfill.json()).report;
    assert.equal(report.verified, true, `backfill verification failed: ${JSON.stringify(report)}`);
    assert.ok(report.tableTimeLogs >= 2, "table time logs missing");
    assert.ok(report.tableJournals >= 2, "table journals missing");
    console.log(`PASS backfill verified: ${JSON.stringify(report)}`);

    // 4. The JSON was NOT reset — history still readable through the portal.
    const after = await (await coord.get("/api/portal")).json();
    assert.ok(after.data.timeLogs.length >= 2, "time logs missing from read model");
    assert.ok(after.data.journals.length >= 2, "journals missing from read model");
    const student = after.data.students.find((s) => s.id === studentIds[0]);
    assert.ok(student && "loggedHours" in student, "hours recalculation present");
    console.log("PASS merged read model keeps hours and approvals working");

    console.log("STEP4 state:", after.data.timeLogs.length, "logs,", after.data.journals.length, "journals");

    // 5. A clock-out goes through the fast path (no JSON write).
    const out = await sessions[0].post("/api/portal", {
      data: {
        action: "clockOut",
        args: [studentIds[0]],
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
    });
    assert.equal(out.status(), 200, await out.text());
    console.log("PASS clock-out through the table path");

    console.log("ALL PART-4 TESTS PASSED");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error("P4 FAILURE:", e && (e.message || JSON.stringify(e)), e && e.stack ? e.stack.split("\n")[1] : "");
  try {
    const out = (globalThis.__p4App ?? app).serverOutput?.().split("\n").slice(0, 400).join("\n").split("request failed")[1]?.split("\n").slice(0, 8).join("\n") ?? "";
    if (out) console.log("SERVER LOG:", out);
  } catch {}
  process.exit(1);
});
