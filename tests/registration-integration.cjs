const assert = require("node:assert/strict");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  // Shared registration link lifecycle + demo data recovery on a fresh seed.
  const app = await startServer(3158, {}, "start", { demo: true });
  const contexts = [];
  async function context(email) {
    const ctx = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(ctx);
    const credential = app.credentials.find((c) => c.email === email);
    assert.ok(credential, `credential for ${email}`);
    const res = await ctx.post("/api/auth/login", {
      data: { email: credential.email, password: credential.password },
    });
    assert.equal(res.status(), 200, await res.text());
    return ctx;
  }
  try {
    const anon = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(anon);
    const coordinator = await context("coordinator@demo.test");
    const supervisor = await context("supervisor@demo.test");

    // 0. Demo recovery: fresh seed produced demo accounts.
    const session = await (await anon.get("/api/auth/session")).json();
    assert.ok(
      (session.demoAccounts ?? []).length >= 3,
      "demo accounts recovered on fresh database",
    );
    console.log("PASS fresh-seed demo accounts recovered");

    // 1. Only coordinators manage the registration link.
    const denied = await supervisor.post("/api/registration-link", {
      data: { action: "rotate" },
    });
    assert.equal(denied.status(), 403, await denied.text());
    console.log("PASS only coordinators manage the registration link");

    // 2. Coordinator generates the shared link; raw token returned once.
    const rotated = await coordinator.post("/api/registration-link", {
      data: { action: "rotate" },
    });
    assert.equal(rotated.status(), 200, await rotated.text());
    const link1 = await rotated.json();
    assert.ok(link1.url.includes("/register?token="), "link shape");
    const tokenA = decodeURIComponent(link1.url.split("token=")[1]);
    const info = await (await coordinator.get("/api/registration-link")).json();
    assert.equal(info.link.active, true);
    console.log("PASS coordinator generated the shared registration link");

    // 3. Public validation exposes registration config only — never the
    // company directory (company name + address are typed by the supervisor).
    const validate = await anon.get(
      `/api/auth/registration?token=${encodeURIComponent(tokenA)}`,
    );
    assert.equal(validate.status(), 200, await validate.text());
    const reg = await validate.json();
    assert.equal(reg.schoolName, "Practo Test Academy");
    assert.ok(Array.isArray(reg.courses), "courses list present");
    assert.ok(
      !("companies" in reg),
      "company directory must not be sent to public pages",
    );
    const bogus = await anon.get(
      `/api/auth/registration?token=${"B".repeat(43)}`,
    );
    assert.equal(bogus.status(), 403);
    console.log("PASS public validation works; unknown tokens rejected");

    // 4. A student self-registers and can sign in immediately.
    const studentReg = await anon.post("/api/auth/registration", {
      data: {
        token: tokenA,
        role: "student",
        name: "Reggy Student",
        email: "reggy@demo.test",
        password: "Reggy123",
        student: {
          studentNumber: "2026-0099",
          course: "BS Information Technology",
          section: "BSIT 3-2",
        },
      },
    });
    assert.equal(studentReg.status(), 200, await studentReg.text());
    const studentPayload = await studentReg.json();
    assert.equal(studentPayload.status, "active");
    const studentLogin = await anon.post("/api/auth/login", {
      data: { email: "reggy@demo.test", password: "Reggy123" },
    });
    assert.equal(studentLogin.status(), 200, await studentLogin.text());
    const studentSnapshot = await studentLogin.json();
    assert.equal(studentSnapshot.currentUser.role, "student");
    assert.ok(
      !studentSnapshot.currentUser.mustChangePassword,
      "self-registered student must not be forced to change password",
    );
    console.log("PASS student self-registration signs in immediately");

    // 5. The registered student is visible to the coordinator, unplaced.
    const portalAfter = await (await coordinator.get("/api/portal")).json();
    const registered = portalAfter.data.students.find(
      (s) => s.email === "reggy@demo.test",
    );
    assert.ok(registered, "registered student appears in school records");
    assert.ok(!registered.supervisorId, "student waits for placement");
    assert.equal(registered.companyId, "");
    console.log("PASS coordinator sees the new student, unplaced");

    // 6. Duplicate email is rejected.
    const duplicate = await anon.post("/api/auth/registration", {
      data: {
        token: tokenA,
        role: "student",
        name: "Reggy Again",
        email: "reggy@demo.test",
        password: "Reggy123",
        student: { studentNumber: "2026-0100", course: "BS IT" },
      },
    });
    assert.equal(duplicate.status(), 409, await duplicate.text());
    console.log("PASS duplicate email rejected");

    // 7. Coordinator-role manipulation is rejected (role not accepted at all).
    const escalate = await anon.post("/api/auth/registration", {
      data: {
        token: tokenA,
        role: "coordinator",
        name: "Sneaky User",
        email: "sneaky@demo.test",
        password: "Sneaky123",
      },
    });
    assert.equal(escalate.status(), 400, await escalate.text());
    console.log("PASS coordinator self-registration blocked");

    // 8. A supervisor self-registers under a NEW company; starts pending.
    const supReg = await anon.post("/api/auth/registration", {
      data: {
        token: tokenA,
        role: "supervisor",
        name: "Reggy Supervisor",
        email: "reggy-sup@demo.test",
        password: "Superv123",
        supervisor: {
          companyAddress: "9 Harbor Road, Sample City, Philippines",
          companyName: "Registration Test Labs",
          title: "QA Lead",
        },
      },
    });
    assert.equal(supReg.status(), 200, await supReg.text());
    const supPayload = await supReg.json();
    assert.equal(supPayload.status, "pending");
    const pendingLogin = await anon.post("/api/auth/login", {
      data: { email: "reggy-sup@demo.test", password: "Superv123" },
    });
    assert.equal(pendingLogin.status(), 403);
    const pendingBody = await pendingLogin.text();
    assert.ok(pendingBody.includes("approval"), "plain-language pending error");
    console.log("PASS supervisor registers pending; sign-in blocked");

    // 9. The new company exists exactly once; the supervisor references it.
    const portalSup = await (await coordinator.get("/api/portal")).json();
    const labs = portalSup.data.companies.filter(
      (c) => c.name.trim().toLowerCase() === "registration test labs",
    );
    assert.equal(labs.length, 1, "company created exactly once");
    const pendingSup = portalSup.data.supervisors.find(
      (s) => s.email === "reggy-sup@demo.test",
    );
    assert.ok(pendingSup, "pending supervisor in school records");
    assert.equal(pendingSup.companyId, labs[0].id);
    console.log("PASS new company deduplicated and linked to supervisor");

    // 10. Coordinator approves; the supervisor can then sign in.
    const approve = await coordinator.post("/api/portal", {
      data: {
        action: "setAccountStatus",
        args: ["supervisor", pendingSup.id, "active"],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      },
    });
    assert.equal(approve.status(), 200, await approve.text());
    const approvedLogin = await anon.post("/api/auth/login", {
      data: { email: "reggy-sup@demo.test", password: "Superv123" },
    });
    assert.equal(approvedLogin.status(), 200, await approvedLogin.text());
    console.log("PASS coordinator approval enables supervisor sign-in");

    // 11. Supervisors registering under an EXISTING company reuse it.
    const supReg2 = await anon.post("/api/auth/registration", {
      data: {
        token: tokenA,
        role: "supervisor",
        name: "Reggy Two",
        email: "reggy-sup2@demo.test",
        password: "Superv123",
        supervisor: {
          companyName: "demo law office",
          companyAddress: "18 Rizal Street, Poblacion, Makati City, Metro Manila",
        },
      },
    });
    assert.equal(supReg2.status(), 200, await supReg2.text());
    const portalSup2 = await (await coordinator.get("/api/portal")).json();
    const lawOffices = portalSup2.data.companies.filter(
      (c) => c.name.trim().toLowerCase() === "demo law office",
    );
    assert.equal(lawOffices.length, 1, "existing company matched, not duplicated");
    console.log("PASS existing company affiliation matched case-insensitively");

    // 11b. SIMULTANEOUS duplicate email: exactly one wins, plain message.
    {
      const email = "race-email@demo.test";
      const attempt = (suffix) =>
        anon.post("/api/auth/registration", {
          data: {
            token: tokenA,
            role: "student",
            name: `Race One ${suffix}`,
            email,
            password: "Student7x",
            student: {
              studentNumber: `RACE-${suffix}`,
              course: "BSIT",
            },
          },
        });
      const results = await Promise.all([attempt(1), attempt(2)]);
      const statuses = results.map((r) => r.status()).sort();
      assert.deepEqual(statuses, [200, 409], "one 200, one 409 for same email");
      const loserText = await results.find((r) => r.status() !== 200).text();
      assert.ok(
        loserText.includes("already"),
        "plain duplicate-email message: " + loserText.slice(0, 120),
      );
      console.log("PASS simultaneous duplicate email decided once (plain message)");
    }

    // 11c. SIMULTANEOUS duplicate student number: one wins, the loser gets
    // the plain student-number message.
    {
      const attempt = (n) =>
        anon.post("/api/auth/registration", {
          data: {
            token: tokenA,
            role: "student",
            name: `Race Two ${n}`,
            email: `race-number-${n}@demo.test`,
            password: "Student7x",
            student: {
              studentNumber: "RACE-SHARED-1",
              course: "BSIT",
            },
          },
        });
      const results = await Promise.all([attempt(1), attempt(2)]);
      const statuses = results.map((r) => r.status()).sort();
      assert.deepEqual(statuses, [200, 409], "one 200, one 409 for same number");
      const loserText = await results.find((r) => r.status() !== 200).text();
      assert.ok(
        loserText.includes("already"),
        "plain duplicate-number message: " + loserText.slice(0, 120),
      );
      console.log("PASS simultaneous duplicate student number decided once");
    }

    // 12. Rotating the link invalidates the previous token.
    const rotated2 = await coordinator.post("/api/registration-link", {
      data: { action: "rotate" },
    });
    assert.equal(rotated2.status(), 200);
    const tokenB = decodeURIComponent((await rotated2.json()).url.split("token=")[1]);
    const oldValidate = await anon.get(
      `/api/auth/registration?token=${encodeURIComponent(tokenA)}`,
    );
    assert.equal(oldValidate.status(), 403);
    const newValidate = await anon.get(
      `/api/auth/registration?token=${encodeURIComponent(tokenB)}`,
    );
    assert.equal(newValidate.status(), 200);
    console.log("PASS regeneration invalidates the previous link");

    // 13. Disabling stops registrations even with the current token.
    const disabled = await coordinator.post("/api/registration-link", {
      data: { action: "disable" },
    });
    assert.equal(disabled.status(), 200);
    assert.equal((await disabled.json()).active, false);
    const closed = await anon.post("/api/auth/registration", {
      data: {
        token: tokenB,
        role: "student",
        name: "Too Late",
        email: "late@demo.test",
        password: "Late1234",
        student: { studentNumber: "2026-0101", course: "BS IT" },
      },
    });
    assert.equal(closed.status(), 403);
    console.log("PASS disabling registration closes the link");
  } finally {
    for (const ctx of contexts) await ctx.dispose().catch(() => {});
    await app.stop().catch(() => {});
  }
  console.log("ALL REGISTRATION TESTS PASSED");
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
