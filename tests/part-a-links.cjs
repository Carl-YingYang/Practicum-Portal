/** PART A — supervisor link flow, tested end-to-end on the server:
 * A1 auto-request after registration (account lookup by profile id),
 * A2 capacity count uses profile ids, A4 accept sets companyId,
 * A5 atomic accept + valid activity type, A6 error honesty,
 * A7 links honour APP_ORIGIN. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3201);
  const contexts = [];
  const anon = async () => {
    const ctx = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(ctx);
    return ctx;
  };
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
  try {
    // Fresh coordinator workspace + one supervisor (approved) + two students.
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: { name: "A Parts Coord", email: `apart-coord-${stamp}@example.test`, password: "Aparttest7A" },
    });
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const reg = async (role, n, extra) =>
      anon().then((ctx) =>
        ctx
          .post("/api/auth/registration", {
            data: {
              token,
              role,
              name: `A ${role} ${n}`,
              email: `apart-${role}${n}-${stamp}@example.test`,
              password: "Aparttest7A",
              ...(role === "student"
                ? {
                    student: {
                      studentNumber: `A-${stamp}-${n}`,
                      course: "BSIT",
                    },
                  }
                : {}),
              ...extra,
            },
          })
          .then(async (res) => {
            assert.equal(res.status(), 200, await res.text());
            if (role !== "supervisor") {
              const email = `apart-${role}${n}-${stamp}@example.test`;
              const login = await ctx.post("/api/auth/login", {
                data: { email, password: "Aparttest7A" },
              });
              assert.equal(login.status(), 200, await login.text());
            }
            return ctx;
          }),
      );
    const sup = await reg("supervisor", 1, {
      supervisor: {
        companyName: "A Parts Corp",
        companyAddress: "1 A Part St, Sample City, Metro Manila",
      },
    });
    const portal0 = await (await coord.get("/api/portal")).json();
    const supProfile = portal0.data.supervisors.find((s) =>
      s.email.startsWith(`apart-supervisor1`),
    );
    // Approve the supervisor.
    const approve = await cmd(coord, "setAccountStatus", [
      "supervisor",
      supProfile.id,
      "active",
    ]);
    assert.equal(approve.status(), 200, await approve.text());
    const supLogin = await sup.post("/api/auth/login", {
      data: { email: supProfile.email, password: "Aparttest7A" },
    });
    assert.equal(supLogin.status(), 200, await supLogin.text());

    // Supervisor's invite code.
    const invite = await sup.get("/api/supervisor-invite");
    assert.equal(invite.status(), 200, await invite.text());
    const { code } = await invite.json();

    // A1: student registers through the supervisor link → a request EXISTS.
    const studentCtx = await reg("student", 1, { supervisorCode: code });
    const studentRequests = await (
      await studentCtx.get("/api/link-requests")
    ).json();
    assert.ok(
      studentRequests.requests.length === 1,
      `A1 FAILED: registration auto-request missing (got ${studentRequests.requests.length})`,
    );
    console.log("PASS A1 registration auto-request created");

    // A7: links honour APP_ORIGIN.
    const inviteBody = await invite.json();
    const originEnv = process.env.APP_ORIGIN ?? app.baseURL;
    assert.ok(
      inviteBody.url.startsWith(originEnv),
      `A7 FAILED: invite URL ${inviteBody.url} does not honour APP_ORIGIN (${originEnv})`,
    );
    console.log("PASS A7 invite link honours APP_ORIGIN");

    // A4: accept links the student AND sets companyId from the supervisor.
    const supCmd = studentCtx; // reuse context only for shape; real supervisor:
    const supSession = await anon();
    await supSession.post("/api/auth/login", {
      data: { email: supProfile.email, password: "Aparttest7A" },
    });
    const reqId = studentRequests.requests[0].id;
    const accept = await supSession.post("/api/link-requests", {
      data: { action: "accept", requestId: reqId },
    });
    assert.equal(accept.status(), 200, await accept.text());
    const portal1 = await (await coord.get("/api/portal")).json();
    const studentProfile = portal1.data.students.find((s) =>
      s.email.startsWith("apart-student1"),
    );
    const supAfter = portal1.data.supervisors.find(
      (s) => s.id === supProfile.id,
    );
    assert.equal(studentProfile.supervisorId, supProfile.id, "A4 student linked");
    assert.equal(
      studentProfile.companyId,
      supAfter.companyId,
      `A4 FAILED: student companyId ${studentProfile.companyId} != supervisor company ${supAfter.companyId}`,
    );
    console.log("PASS A4 accept sets the supervisor's company");

    // A5: the accept wrote a valid activity entry.
    const activityTypes = new Set(
      portal1.data.activity.map((a) => a.type),
    );
    const VALID = new Set([
      "coordinator_action", "evaluation_submitted", "evaluation_saved_draft",
      "journal_submitted", "journal_approved", "journal_rejected",
      "student_created", "supervisor_created", "time_clock_in", "time_clock_out",
      "time_correction_requested", "time_correction_reviewed",
      "supervisor_linked",
    ]);
    assert.ok(
      activityTypes.has("supervisor_linked"),
      `A5 FAILED: no supervisor_linked activity (got ${[...activityTypes].join(", ")})`,
    );
    for (const t of activityTypes)
      assert.ok(VALID.has(t), `A5 FAILED: invalid activity type ${t}`);
    console.log("PASS A5 valid activity type after accept");

    // A2: capacity counts students with the PROFILE id (set capacity 1;
    // one intern already linked → the next request must be rejected).
    const cap = await cmd(coord, "updateSupervisor", [
      supProfile.id,
      { capacity: 1 },
    ]);
    assert.equal(cap.status(), 200, await cap.text());
    const student2 = await reg("student", 2, { supervisorCode: code });
    const join2 = await student2.post("/api/link-requests", {
      data: { action: "join", code },
    });
    assert.equal(
      join2.status(),
      409,
      `A2 FAILED: capacity not enforced (got ${join2.status()})`,
    );
    assert.match(await join2.text(), /full/i);
    console.log("PASS A2 capacity counted with profile ids");

    // A6: a failed join is reported as an error, never as success.
    assert.ok(!(await join2.text()).includes("Request sent"));
    console.log("PASS A6 failed join returns an error message");

    console.log("ALL PART-A SERVER TESTS PASSED");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
