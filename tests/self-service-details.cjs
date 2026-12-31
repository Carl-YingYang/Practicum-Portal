/** SELF-SERVICE DETAILS & JOURNAL HOURS — identity auto-fill stays correctable.
 * Covers: a student correcting their own name/number/course/section/position
 * (the fields that pre-fill journals, forms and exports), placement fields
 * staying coordinator-managed, one student never touching another student's
 * record, and journal rendered hours being auto-filled from attendance but
 * correctable (missed clock-in) with a physical cap per period. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

function mondayOfCurrentWeek() {
  const now = new Date();
  const day = (now.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day),
  );
  return monday.toISOString().slice(0, 10);
}

(async () => {
  const app = await startServer(3313);
  const stamp = Date.now();
  const cmd = (ctx, action, args) =>
    ctx.post("/api/portal", {
      data: {
        action,
        args,
        ids: Array.from({ length: 8 }, () => randomUUID()),
        requestId: randomUUID(),
      },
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
    // ---- setup: coordinator + two students -----------------------------
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: {
        name: "Details Coord",
        email: `details-coord-${stamp}@example.test`,
        password: "Detailtest7A",
      },
    });
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const registerStudent = async (name, email) => {
      await anon().then((c) =>
        c.post("/api/auth/registration", {
          data: {
            token,
            role: "student",
            name,
            email,
            password: "Detailtest7A",
            student: { studentNumber: `SN-${name}`, course: "BSIT" },
          },
        }),
      );
      const ctx = await anon();
      await ctx.post("/api/auth/login", {
        data: { email, password: "Detailtest7A" },
      });
      return ctx;
    };
    const studentA = await registerStudent(
      "Aling Ana",
      `details-a-${stamp}@example.test`,
    );
    const studentB = await registerStudent(
      "Boling Ben",
      `details-b-${stamp}@example.test`,
    );
    const portal = await (await coord.get("/api/portal")).json();
    const aRecord = portal.data.students.find(
      (s) => s.email === `details-a-${stamp}@example.test`,
    );
    const bRecord = portal.data.students.find(
      (s) => s.email === `details-b-${stamp}@example.test`,
    );
    assert.ok(aRecord && bRecord, "both students exist");
    const companyId = portal.data.companies[0]?.id ?? "company-unknown";

    // ---- 1. student corrects their own identity details -----------------
    let res = await cmd(studentA, "updateStudent", [
      aRecord.id,
      {
        name: "Ana Corrected",
        studentNumber: "SN-2026-001",
        course: "BSCS 3-1",
        section: "3-1",
        position: "QA Intern",
      },
    ]);
    assert.equal(res.status(), 200, await res.text());
    const after = await (await studentA.get("/api/portal")).json();
    const me = after.data.students.find((s) => s.id === aRecord.id);
    assert.equal(me.name, "Ana Corrected", "name corrected");
    assert.equal(me.studentNumber, "SN-2026-001", "student number corrected");
    assert.equal(me.course, "BSCS 3-1", "course corrected");
    assert.equal(me.section, "3-1", "section corrected");
    assert.equal(me.position, "QA Intern", "position corrected");
    console.log("PASS student corrects own identity details");

    // ---- 2. placement and account fields stay coordinator-managed -------
    for (const fields of [
      { companyId },
      { requiredHours: 999 },
      { status: "completed" },
      { email: `hijack-${stamp}@example.test` },
      { supervisorId: "whatever" },
    ]) {
      res = await cmd(studentA, "updateStudent", [aRecord.id, fields]);
      assert.equal(
        res.status(),
        403,
        `placement field ${Object.keys(fields)[0]} must be denied: ${await res.text()}`,
      );
    }
    console.log("PASS placement/account fields rejected for students");

    // ---- 3. one student can never touch another student's record --------
    res = await cmd(studentA, "updateStudent", [
      bRecord.id,
      { name: "Sabotage" },
    ]);
    assert.equal(res.status(), 403, await res.text());
    console.log("PASS cross-student edit denied");

    // ---- 4. coordinator still manages placement --------------------------
    res = await cmd(coord, "updateStudent", [
      bRecord.id,
      { requiredHours: 500 },
    ]);
    assert.equal(res.status(), 200, await res.text());
    const coordView = await (await coord.get("/api/portal")).json();
    assert.equal(
      coordView.data.students.find((s) => s.id === bRecord.id).requiredHours,
      500,
    );
    console.log("PASS coordinator keeps placement control");

    // ---- 5. journal without hours uses attendance (0 here) --------------
    const monday = mondayOfCurrentWeek();
    res = await cmd(studentA, "createJournal", [
      {
        studentId: aRecord.id,
        date: monday,
        tasks: "Wrote regression tests all week.",
        learnings: "Learned to seed integration servers.",
        submit: false,
      },
    ]);
    assert.equal(res.status(), 200, await res.text());
    let view = await (await studentA.get("/api/portal")).json();
    let journal = view.data.journals.find((j) => j.studentId === aRecord.id);
    assert.ok(journal, "journal created");
    assert.equal(journal.hours, 0, "no hours sent → attendance (0) applies");

    // ---- 6. the student corrects the hours (missed clock-in) ------------
    res = await cmd(studentA, "updateJournalDraft", [
      journal.id,
      {
        date: monday,
        hours: 6,
        tasks: "Wrote regression tests all week.",
        learnings: "Learned to seed integration servers.",
      },
    ]);
    assert.equal(res.status(), 200, await res.text());
    view = await (await studentA.get("/api/portal")).json();
    journal = view.data.journals.find((j) => j.id === journal.id);
    assert.equal(journal.hours, 6, "manual correction wins");
    console.log("PASS journal hours auto-filled from attendance but correctable");

    // ---- 7. submission now passes with the corrected hours ---------------
    res = await cmd(studentA, "submitJournal", [journal.id]);
    assert.equal(res.status(), 200, await res.text());
    console.log("PASS submit gate accepts corrected hours");

    // ---- 8. a second journal cannot fake the period away -----------------
    // Student B: zero attendance and no hours sent → submit must refuse.
    res = await cmd(studentB, "createJournal", [
      {
        studentId: bRecord.id,
        date: monday,
        tasks: "Did tasks.",
        learnings: "Learned things.",
        submit: false,
      },
    ]);
    assert.equal(res.status(), 200, await res.text());
    view = await (await studentB.get("/api/portal")).json();
    const bJournal = view.data.journals.find((j) => j.studentId === bRecord.id);
    res = await cmd(studentB, "submitJournal", [bJournal.id]);
    assert.equal(res.status(), 400, await res.text());
    console.log("PASS submit still refuses when no hours exist at all");

    // ---- 9. physical cap per period --------------------------------------
    res = await cmd(studentB, "updateJournalDraft", [
      bJournal.id,
      {
        date: monday,
        hours: 500,
        tasks: "Did tasks.",
        learnings: "Learned things.",
      },
    ]);
    assert.equal(res.status(), 400, await res.text());
    console.log("PASS absurd hours are rejected (period cap)");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(process.exitCode || 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
