/** LINK REQUEST GUARDRAILS — a pending request must never trap anyone.
 * Covers: student cancel, double-click/double-tab race (unique index),
 * stale auto-close when the supervisor disappears, coordinator assignment
 * closing pending requests in the same transaction, accept closing a
 * request whose student already has a supervisor, disabled students cannot
 * be accepted, and the student's clear states (waiting/declined/cancelled
 * with the supervisor's name). */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3312);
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
  const studentRequests = async (ctx) =>
    (await (await ctx.get("/api/link-requests")).json()).requests;
  const join = (ctx, code) =>
    ctx.post("/api/link-requests", { data: { action: "join", code } });
  const cancel = (ctx, requestId) =>
    ctx.post("/api/link-requests", { data: { action: "cancel", requestId } });

  try {
    // ---- setup: coordinator, two supervisors, one student ---------------
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: {
        name: "Guard Coord",
        email: `guard-coord-${stamp}@example.test`,
        password: "Guardtest7A",
      },
    });
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const register = (role, name, email, extra) =>
      anon().then((c) =>
        c.post("/api/auth/registration", {
          data: {
            token,
            role,
            name,
            email,
            password: "Guardtest7A",
            ...extra,
          },
        }),
      );
    const supAEmail = `guard-sup-a-${stamp}@example.test`;
    const supBEmail = `guard-sup-b-${stamp}@example.test`;
    await register("supervisor", "Guard Sup A", supAEmail, {
      supervisor: { companyName: "Guard Corp A", companyAddress: "1 Guard St, Sample City" },
    });
    await register("supervisor", "Guard Sup B", supBEmail, {
      supervisor: { companyName: "Guard Corp B", companyAddress: "2 Guard St, Sample City" },
    });
    const portal = await (await coord.get("/api/portal")).json();
    const supA = portal.data.supervisors.find((s) => s.email === supAEmail);
    const supB = portal.data.supervisors.find((s) => s.email === supBEmail);
    await cmd(coord, "setAccountStatus", ["supervisor", supA.id, "active"]);
    await cmd(coord, "setAccountStatus", ["supervisor", supB.id, "active"]);
    const invite = async (email) => {
      const ctx = await anon();
      await ctx.post("/api/auth/login", {
        data: { email, password: "Guardtest7A" },
      });
      const res = await (await ctx.get("/api/supervisor-invite")).json();
      return new URL(res.url).searchParams.get("supervisor");
    };
    const codeA = await invite(supAEmail);
    const codeB = await invite(supBEmail);
    assert.ok(codeA && codeB, "both supervisors expose a personal code");

    const studentEmail = `guard-student-${stamp}@example.test`;
    await register("student", "Guard Student", studentEmail, {
      student: { studentNumber: `GUARD-1`, course: "GEN" },
    });
    const student = await anon();
    await student.post("/api/auth/login", {
      data: { email: studentEmail, password: "Guardtest7A" },
    });

    // ---- 1. join by code → waiting, with the supervisor's name ----------
    let res = await join(student, codeA);
    assert.equal(res.status(), 200, await res.text());
    let rows = await studentRequests(student);
    assert.equal(rows.filter((r) => r.status === "pending").length, 1);
    assert.equal(rows[0].supervisorName, "Guard Sup A", "the student sees WHICH supervisor");
    console.log("PASS join by code creates one waiting request with a name");

    // ---- 2. the student cancels, then is free to ask again --------------
    const waiting = rows.find((r) => r.status === "pending");
    res = await cancel(student, waiting.id);
    assert.equal(res.status(), 200, await res.text());
    rows = await studentRequests(student);
    assert.equal(rows.find((r) => r.id === waiting.id).status, "cancelled");
    res = await join(student, codeA);
    assert.equal(res.status(), 200, await res.text());
    rows = await studentRequests(student);
    const second = rows.find((r) => r.status === "pending");
    assert.ok(second, "re-join works after cancelling");
    console.log("PASS student cancels a pending request and can re-join");

    // ---- 3. two tabs double-join → still exactly one pending ------------
    // Clear the field first so BOTH inserts race, not the pre-check.
    await cancel(student, second.id);
    const tab1 = await anon();
    await tab1.post("/api/auth/login", {
      data: { email: studentEmail, password: "Guardtest7A" },
    });
    const tab2 = await anon();
    await tab2.post("/api/auth/login", {
      data: { email: studentEmail, password: "Guardtest7A" },
    });
    const [race1, race2] = await Promise.all([
      join(tab1, codeA),
      join(tab2, codeA),
    ]);
    const statuses = [race1.status(), race2.status()].sort();
    assert.deepEqual(statuses, [200, 409], `one wins, one is refused: got ${statuses}`);
    rows = await studentRequests(student);
    assert.equal(
      rows.filter((r) => r.status === "pending").length,
      1,
      "the unique index keeps ONE pending request",
    );
    console.log("PASS double click / two tabs cannot create two requests");

    // ---- 4. a disabled supervisor's stale request stops blocking --------
    await cmd(coord, "setAccountStatus", ["supervisor", supA.id, "disabled"]);
    res = await join(student, codeB);
    assert.equal(res.status(), 200, await res.text());
    rows = await studentRequests(student);
    const stale = rows.find((r) => r.supervisorName === "Guard Sup A");
    assert.equal(
      stale.status,
      "cancelled",
      "the request to the disabled supervisor closed itself",
    );
    assert.equal(rows.filter((r) => r.status === "pending").length, 1);
    await cmd(coord, "setAccountStatus", ["supervisor", supA.id, "active"]);
    console.log("PASS a disabled supervisor's stale request auto-closes");

    // ---- 5. coordinator assigns → pending request closes with it --------
    const freshPortal = await (await coord.get("/api/portal")).json();
    const studentProfile = freshPortal.data.students.find(
      (s) => s.email === studentEmail,
    );
    res = await cmd(coord, "updateStudent", [
      studentProfile.id,
      { supervisorId: supB.id },
    ]);
    assert.equal(res.status(), 200, await res.text());
    rows = await studentRequests(student);
    const codeBRow = rows.find((r) => r.supervisorName === "Guard Sup B");
    assert.equal(
      codeBRow.status,
      "cancelled",
      "the coordinator assignment closed the pending request",
    );
    console.log("PASS coordinator assignment closes the student's pending request");

    // ---- 6. accepting a request whose student already has a supervisor
    //         closes the request instead of leaving it pending ------------
    const prisma = new (require("@prisma/client").PrismaClient)({
      datasources: { db: { url: app.env.DATABASE_URL } },
    });
    // The coordinator's OWN school (the fixture seed also has schools —
    // findFirst on PortalSchool would grab the wrong row).
    const coordAccount = await prisma.portalAccount.findFirst({
      where: { role: "coordinator", email: { contains: "guard-coord-" } },
    });
    const schoolId = coordAccount.schoolId;
    const planted = await prisma.portalLinkRequest.create({
      data: {
        id: randomUUID(),
        schoolId,
        studentId: studentProfile.id,
        supervisorId: supA.id,
        status: "pending",
      },
    });
    const supACtx = await anon();
    await supACtx.post("/api/auth/login", {
      data: { email: supAEmail, password: "Guardtest7A" },
    });
    res = await supACtx.post("/api/link-requests", {
      data: { action: "accept", requestId: planted.id },
    });
    const body = await res.json();
    assert.equal(res.status(), 200, JSON.stringify(body));
    assert.equal(body.status, "closed", "accept reports closed, not linked");
    const plantedAfter = await prisma.portalLinkRequest.findUnique({
      where: { id: planted.id },
    });
    assert.equal(plantedAfter.status, "cancelled");
    console.log("PASS accept closes a request whose student is already linked");

    // ---- 7. disabled students cannot be accepted; request closes --------
    const planted2 = await prisma.portalLinkRequest.create({
      data: {
        id: randomUUID(),
        schoolId: plantedAfter.schoolId,
        studentId: studentProfile.id,
        supervisorId: supB.id,
        status: "pending",
      },
    });
    await cmd(coord, "setAccountStatus", ["student", studentProfile.id, "disabled"]);
    const supBCtx = await anon();
    await supBCtx.post("/api/auth/login", {
      data: { email: supBEmail, password: "Guardtest7A" },
    });
    res = await supBCtx.post("/api/link-requests", {
      data: { action: "accept", requestId: planted2.id },
    });
    assert.equal(res.status(), 409, await res.text());
    const planted2After = await prisma.portalLinkRequest.findUnique({
      where: { id: planted2.id },
    });
    assert.equal(planted2After.status, "cancelled");
    await cmd(coord, "setAccountStatus", ["student", studentProfile.id, "active"]);
    // Disabling an account kills its sessions by design — sign in again.
    await student.post("/api/auth/login", {
      data: { email: studentEmail, password: "Guardtest7A" },
    });
    await prisma.$disconnect();
    console.log("PASS a disabled student's request cannot be accepted and closes");

    // ---- 8. decline → the student sees Declined and can ask again -------
    await cmd(coord, "updateStudent", [studentProfile.id, { supervisorId: null }]);
    res = await join(student, codeA);
    assert.equal(res.status(), 200, await res.text());
    rows = await studentRequests(student);
    const toDecline = rows.find(
      (r) => r.supervisorName === "Guard Sup A" && r.status === "pending",
    );
    res = await supACtx.post("/api/link-requests", {
      data: { action: "decline", requestId: toDecline.id },
    });
    assert.equal(res.status(), 200, await res.text());
    rows = await studentRequests(student);
    assert.equal(
      rows.find((r) => r.id === toDecline.id).status,
      "declined",
    );
    res = await join(student, codeB);
    assert.equal(res.status(), 200, await res.text());
    console.log("PASS decline shows Declined and never blocks a new request");

    console.log("PASS link-request guardrails suite complete");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
