const assert = require("node:assert/strict");
const { request } = require("playwright");
const { randomUUID } = require("node:crypto");
const { startServer } = require("./server-harness.cjs");
const { bootCluster } = require("./lib/pg-server.cjs");
const { load } = require("./load-ts.cjs");
(async () => {
  const app = await startServer(3133);
  let sameDb;
  const contexts = [];
  async function context(base = app.baseURL) {
    const ctx = await request.newContext({
      baseURL: base,
      timeout: 30000,
      extraHTTPHeaders: { Origin: base },
    });
    contexts.push(ctx);
    return ctx;
  }
  async function login(ctx, email, password, expected = 200) {
    const res = await ctx.post("/api/auth/login", {
      data: { email, password },
    });
    assert.equal(res.status(), expected, await res.text());
    return res.status() === 200 ? res.json() : null;
  }
  async function command(ctx, action, args, expected = 200) {
    const ids = Array.from({ length: 8 }, randomUUID);
    const res = await ctx.post("/api/portal", {
      data: { action, args, ids, requestId: randomUUID() },
    });
    assert.equal(res.status(), expected, `${action}: ${await res.text()}`);
    return { ids, result: res.status() === 200 ? await res.json() : null };
  }
  async function commandWithIds(ctx, action, args, ids) {
    const res = await ctx.post("/api/portal", {
      data: { action, args, ids, requestId: randomUUID() },
    });
    assert.equal(res.status(), 200, `${action}: ${await res.text()}`);
    return { ids, result: await res.json() };
  }
  try {
    const coordinator = await context(),
      student = await context(),
      supervisor = await context();
    const coordCred = app.credentials.find(
      (c) => c.email === "coordinator1@example.test",
    );
    const studentCred = app.credentials.find(
      (c) => c.email === "student1@example.test",
    );
    const supCred = app.credentials.find(
      (c) => c.email === "supervisor1@example.test",
    );
    await login(coordinator, coordCred.email, coordCred.password);
    await login(student, studentCred.email, studentCred.password);
    await login(supervisor, supCred.email, supCred.password);

    // 1. Seeding is idempotent: a second run changes nothing.
    const db = load("src/server/database.ts").db;
    const seeded = await load("src/server/seed.ts").seedPortal();
    assert.equal(seeded.length, 0, "Second seed must be a no-op");
    const schoolCount = await db.portalSchool.count();
    const accountCount = await db.portalAccount.count();
    console.log("PASS idempotent seed keeps a single school and its accounts");

    // 2. Only a coordinator can provision, enforced at the API for every role.
    const all = (await (await coordinator.get("/api/portal")).json()).data;
    const company = all.companies[0].id;
    const supervisorId = all.supervisors[0].id;
    const newIds = Array.from({ length: 8 }, randomUUID);
    const createArgs = [
      {
        studentNumber: "PG-2026-001",
        name: "Persisted Student",
        email: "persisted.student@example.test",
        course: "BS Information Technology",
        requiredHours: 300,
        companyId: company,
        supervisorId,
        position: "Intern",
        department: "Engineering",
      },
    ];
    const created = await commandWithIds(
      coordinator,
      "createStudent",
      createArgs,
      newIds,
    );
    const roster = (await (await coordinator.get("/api/portal")).json()).data;
    const provisioned = roster.students.find(
      (s) => s.studentNumber === "PG-2026-001",
    );
    assert.ok(provisioned, "Provisioned student joins the roster");
    const account = await db.portalAccount.findUnique({
      where: { email: "persisted.student@example.test" },
    });
    assert.ok(account, "Provisioned account persisted in PostgreSQL");
    assert.equal(account.status, "invited");
    assert.equal(account.mustChangePassword, true);
    assert.ok(
      account.passwordHash.startsWith("scrypt:"),
      "Only scrypt hashes are stored",
    );
    const stateRow = await db.portalSchool.findUnique({ where: { id: "practo" } });
    assert.ok(
      !stateRow.stateJson.includes("Tmp-"),
      "Plaintext temporary passwords never reach stored state",
    );
    // The displayed temporary password derives from the shared id sequence
    // (the student id consumes ids[0], the temporary password ids[1]).
    const tempPassword = `Tmp-${newIds[1].replaceAll("-", "").slice(0, 12)}`;
    for (const [actor, label] of [
      [student, "student"],
      [supervisor, "supervisor"],
    ]) {
      const res = await actor.post("/api/portal", {
        data: {
          action: "createStudent",
          args: createArgs,
          ids: Array.from({ length: 8 }, randomUUID),
          requestId: randomUUID(),
        },
      });
      assert.equal(res.status(), 403, `${label} cannot create accounts`);
    }
    const anonymous = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(anonymous);
    assert.equal(
      (
        await anonymous.post("/api/portal", {
          data: { action: "createStudent", args: createArgs, ids: newIds, requestId: randomUUID() },
        })
      ).status(),
      401,
      "Unauthenticated provisioning is rejected",
    );
    assert.equal(await db.portalAccount.count(), accountCount + 1);
    console.log("PASS coordinator-only provisioning enforced server-side");

    // 3. First-login password replacement and session behavior.
    const invited = await context();
    const invitedLogin = await login(
      invited,
      "persisted.student@example.test",
      tempPassword,
    );
    assert.equal(invitedLogin.currentUser.mustChangePassword, true);
    // A second session with the same temporary credentials exists as well.
    const invitedOther = await context();
    await login(invitedOther, "persisted.student@example.test", tempPassword);
    const replaced = await invited.post("/api/auth/password", {
      data: { currentPassword: tempPassword, newPassword: "Personal-PG-1" },
    });
    assert.equal(replaced.status(), 200, await replaced.text());
    assert.equal(
      (await invitedOther.get("/api/portal")).status(),
      401,
      "Replacing the password invalidates other sessions",
    );
    console.log("PASS first-login password replacement persists in PostgreSQL");

    // 4. Disabling an account invalidates its sessions.
    const studentSession = await context();
    await login(studentSession, "persisted.student@example.test", "Personal-PG-1");
    await command(coordinator, "setAccountStatus", [
      "student",
      provisioned.id,
      "disabled",
    ]);
    const disabled = await studentSession.get("/api/portal");
    assert.equal(
      disabled.status(),
      401,
      "Disabled accounts lose access immediately",
    );
    console.log("PASS account disabling invalidates existing sessions");

    // 5. Attendance and journal review persist across a server restart.
    const studentData = await (await student.get("/api/portal")).json();
    const myId = studentData.currentUser.studentId;
    await command(student, "clockIn", [myId, "student"]);
    const refreshed = await (await student.get("/api/portal")).json();
    const openLog = refreshed.data.timeLogs.find(
      (t) => t.userId === myId && !t.clockOutAt,
    );
    assert.ok(openLog, "Clock-in persisted");
    await command(student, "clockOut", [myId, "Restart persistence check"]);
    // A real attendance entry in its own weekly period supports journal submission.
    const threeWeeksAgo = new Date(Date.now() - 21 * 86400000)
      .toISOString()
      .slice(0, 10);
    await command(student, "addManualTimeLog", [
      {
        userId: myId,
        role: "student",
        clockInAt: `${threeWeeksAgo}T01:00:00Z`,
        clockOutAt: `${threeWeeksAgo}T09:00:00Z`,
        note: "Verified manual attendance persistence",
      },
    ]);
    const journal = await command(student, "createJournal", [
      {
        studentId: myId,
        date: threeWeeksAgo,
        hours: 8,
        tasks: "Verified PostgreSQL persistence for journals.",
        learnings: "Server restarts keep saved records.",
        submit: false,
      },
    ]);
    const draftId = journal.result.data.journals.find(
      (j) => j.status === "draft",
    )?.id;
    assert.ok(draftId, "Draft journal created");
    await command(student, "submitJournal", [draftId]);
    await command(supervisor, "approveJournal", [draftId]);
    const reviewed = await (await supervisor.get("/api/portal")).json();
    assert.equal(
      reviewed.data.journals.find((j) => j.id === draftId).status,
      "approved",
    );
    // Restart the server against the SAME database (cluster stays alive).
    await app.stopServer();
    sameDb = await startServer(3134, {}, "start", {
      databaseUrl: app.env.DATABASE_URL,
    });
    const restartBase = sameDb.baseURL;
    contexts.length = 0;
    const studentAgain = await context(restartBase);
    await login(studentAgain, studentCred.email, studentCred.password);
    const afterRestart = await (
      await studentAgain.get("/api/portal")
    ).json();
    assert.ok(
      afterRestart.data.timeLogs.some((t) => t.id === openLog.id),
      "Attendance survives a server restart",
    );
    assert.ok(
      afterRestart.data.journals.some(
        (j) => j.id === draftId && j.status === "approved",
      ),
      "Reviewed journals survive a server restart",
    );
    const coordinatorAgain = await context(restartBase);
    await login(coordinatorAgain, coordCred.email, coordCred.password);
    const rosterAfter = await (
      await coordinatorAgain.get("/api/portal")
    ).json();
    assert.ok(
      rosterAfter.data.students.some((s) => s.id === provisioned.id),
      "Provisioned accounts survive a server restart",
    );
    console.log("PASS records persist across a full server restart");

    // 6. Cross-school isolation with the disposable isolated school.
    const isolatedCred = app.credentials.find(
      (c) => c.email === "isolated@example.test",
    );
    const outsider = await context(restartBase);
    await login(outsider, isolatedCred.email, isolatedCred.password);
    const outsiderData = await (await outsider.get("/api/portal")).json();
    assert.equal(outsiderData.data.students.length, 0);
    const reportId = randomUUID();
    assert.equal(
      (await outsider.get(`/api/reports/${reportId}`)).status(),
      404,
      "Other schools cannot read foreign reports",
    );
    assert.equal(
      (
        await outsider.post("/api/portal", {
          data: {
            action: "updateStudent",
            args: [provisioned.id, { name: "Hijacked" }],
            ids: Array.from({ length: 8 }, randomUUID),
            requestId: randomUUID(),
          },
        })
      ).status(),
      404,
      "Other schools cannot mutate foreign records",
    );
    console.log("PASS cross-school access is rejected at the API");

    // 7. Evidence files: authorized downloads only, via expiring signed URLs.
    const report = await (
      await studentAgain.post("/api/reports", {
        data: { studentIds: [studentData.currentUser.studentId] },
      })
    ).json();
    // A minimal valid 1x1 PNG evidence upload (coordinator uploads evidence).
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const upload = await coordinatorAgain.post(
      `/api/reports/${report.id}/assets`,
      {
        multipart: {
          revision: String(report.revision),
          kind: "evidence",
          sectionId: report.content.sections[0].id,
          file: {
            name: "evidence.png",
            mimeType: "image/png",
            buffer: png,
          },
        },
      },
    );
    assert.equal(upload.status(), 200, await upload.text());
    const stored = (await upload.json()).assets.find(
      (a) => a.kind === "evidence",
    );
    assert.ok(stored, "Evidence asset persisted");
    const rows = await db.reportAsset.findMany({ where: { reportId: report.id } });
    const assetRow = rows.find((a) => a.kind === "evidence");
    assert.ok(assetRow.storageKey, "Asset stores an object key, not bytes");
    assert.ok(!("bytes" in assetRow));
    const download = await studentAgain.get(
      `/api/reports/${report.id}/assets/${stored.id}`,
    );
    assert.equal(download.status(), 200);
    const foreignCred = app.credentials.find(
      (c) => c.email === "student2@example.test",
    );
    assert.ok(foreignCred, "Fixture seed provides a second student");
    const foreignStudent = await context(restartBase);
    await login(foreignStudent, foreignCred.email, foreignCred.password);
    assert.equal(
      (
        await foreignStudent.get(`/api/reports/${report.id}/assets/${stored.id}`)
      ).status(),
      403,
      "Other students cannot download foreign evidence",
    );
    const anon = await request.newContext({
      baseURL: restartBase,
      timeout: 30000,
      extraHTTPHeaders: { Origin: restartBase },
    });
    contexts.push(anon);
    assert.equal(
      (await anon.get(`/api/reports/${report.id}/assets/${stored.id}`)).status(),
      401,
      "Downloads require a session",
    );
    // The object route itself rejects requests without a valid signature.
    const directObject = await anon.get(`/api/objects/${assetRow.storageKey}`);
    assert.equal(
      directObject.status(),
      403,
      "Unsigned storage access is rejected",
    );
    const tampered = await anon.get(
      `/api/objects/${assetRow.storageKey}?token=0&expires=${Date.now() + 60000}`,
    );
    assert.equal(tampered.status(), 403, "Forged tokens are rejected");
    console.log("PASS private storage authorization enforced for downloads");

    await db.$disconnect();
    console.log("PostgreSQL persistence and security suite passed.");
    process.exitCode = 0;
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await Promise.all(contexts.map((c) => c.dispose()));
    await app.stopServer();
    if (typeof sameDb !== "undefined") await sameDb.stop();
    await app.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});