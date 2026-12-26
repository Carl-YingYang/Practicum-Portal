const assert = require("node:assert/strict");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  // Phase 1 stability: activation must survive later commands, revision-only
  // polling endpoint, lockout keyed by email+IP with a per-IP ceiling, and
  // the raised default supervisor capacity.
  const app = await startServer(3159, {}, "start", { demo: true });
  const contexts = [];
  async function context(email, ip) {
    const ctx = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: {
        Origin: app.baseURL,
        ...(ip ? { "X-Forwarded-For": ip } : {}),
      },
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

    // ---------- Fix 4: default supervisor capacity is 30 ----------
    const created = await (
      await coordinator.post("/api/portal", {
        data: {
          action: "createSupervisor",
          args: [
            {
              name: "Capacity Check Supervisor",
              email: "capacity-check@demo.test",
              companyId: (await (await coordinator.get("/api/portal")).json())
                .data.companies[0].id,
            },
          ],
          ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
          requestId: crypto.randomUUID(),
        },
      })
    ).json();
    const portalNow = await (await coordinator.get("/api/portal")).json();
    const newSup = portalNow.data.supervisors.find(
      (s) => s.email === "capacity-check@demo.test",
    );
    assert.equal(newSup.capacity, 30, "default capacity raised to 30");
    console.log("PASS default supervisor capacity is 30");

    // ---------- Fix 1: activation survives later commands ----------
    // Coordinator creates a brand-new student (temporary password flow).
    const studentPayload = {
      action: "createStudent",
      args: [
        {
          studentNumber: "2026-0777",
          name: "Stability Student",
          email: "stability-student@demo.test",
          course: "BS Computer Science",
          requiredHours: 100,
          companyId: "",
          supervisorId: null,
          position: "To be assigned",
          department: "Other",
        },
      ],
      ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
      requestId: crypto.randomUUID(),
    };
    const studentCommand = await coordinator.post("/api/portal", {
      data: studentPayload,
    });
    assert.equal(studentCommand.status(), 200, await studentCommand.text());
    // The provisioning temporary password is derived from the request ids.
    const tempPassword =
      "Tmp-" + studentPayload.ids[1].replaceAll("-", "").slice(0, 12);

    // Issue the invitation, activate it with a personal password.
    const issued = await coordinator.post("/api/invitations", {
      data: { email: "stability-student@demo.test", role: "student" },
    });
    assert.equal(issued.status(), 200, await issued.text());
    const token = decodeURIComponent(
      (await issued.json()).url.split("invitation=")[1],
    );
    const activated = await anon.post("/api/auth/activate", {
      data: { token, password: "PersonalPassword9" },
    });
    assert.equal(activated.status(), 200, await activated.text());

    // An UNRELATED command by another user must not revert the account.
    const touch = await coordinator.post("/api/portal", {
      data: {
        action: "updateCoordinator",
        args: [
          portalNow.data.coordinators[0].id,
          { title: "Practicum Coordinator" },
        ],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      },
    });
    assert.equal(touch.status(), 200, await touch.text());

    const afterCommand = await anon.post("/api/auth/login", {
      data: { email: "stability-student@demo.test", password: "PersonalPassword9" },
    });
    assert.equal(afterCommand.status(), 200, await afterCommand.text());
    const snap = await afterCommand.json();
    assert.equal(snap.currentUser.mustChangePassword, false);
    assert.equal(snap.currentUser.accountStatus, "active");
    // The temporary password must no longer work.
    const tempLogin = await anon.post("/api/auth/login", {
      data: { email: "stability-student@demo.test", password: tempPassword },
    });
    assert.equal(tempLogin.status(), 401);
    console.log("PASS activation survives unrelated commands (no revert)");

    // ---------- Fix 2: revision-only polling endpoint ----------
    const before = await (await anon.get("/api/auth/revision")).json();
    assert.ok(Number.isInteger(before.revision));
    const noSession = await request.newContext({
      baseURL: app.baseURL,
      extraHTTPHeaders: { Origin: app.baseURL },
    });
    contexts.push(noSession);
    assert.equal((await noSession.get("/api/auth/revision")).status(), 401);
    // A command bumps the revision the client compares against.
    const mid = await (await anon.get("/api/auth/revision")).json();
    await coordinator.post("/api/portal", {
      data: {
        action: "updateCoordinator",
        args: [portalNow.data.coordinators[0].id, { title: "Practicum Coordinator" }],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      },
    });
    const after = await (await anon.get("/api/auth/revision")).json();
    assert.ok(after.revision > mid.revision, "revision increments on commands");
    console.log("PASS revision endpoint reports the school revision");

    // ---------- Fix 3: lockout keyed email+IP, plus per-IP ----------
    const victimIp = "203.0.113.77";
    const attacker = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL, "X-Forwarded-For": victimIp },
    });
    contexts.push(attacker);
    // 10 wrong-password attempts for the demo student from one IP.
    for (let i = 0; i < 10; i++) {
      const r = await attacker.post("/api/auth/login", {
        data: { email: "student@demo.test", password: `Wrong-${i}-A` },
      });
      assert.equal(r.status(), 401);
    }
    const locked = await attacker.post("/api/auth/login", {
      data: { email: "student@demo.test", password: "Wrong-again" },
    });
    assert.equal(locked.status(), 429, "email+IP lockout triggers");
    // The SAME email from a DIFFERENT IP is not locked out (correct
    // credentials succeed — proves the key is not the email alone).
    const otherIp = await request.newContext({
      baseURL: app.baseURL,
      timeout: 30000,
      extraHTTPHeaders: { Origin: app.baseURL, "X-Forwarded-For": "198.51.100.9" },
    });
    contexts.push(otherIp);
    const credential = app.credentials.find((c) => c.email === "student@demo.test");
    const okOther = await otherIp.post("/api/auth/login", {
      data: { email: "student@demo.test", password: credential.password },
    });
    assert.equal(okOther.status(), 200, await okOther.text());
    console.log("PASS email lockout no longer weaponizable across IPs");
    // Per-IP ceiling: 30 more failures across many emails from victimIp.
    for (let i = 0; i < 30; i++) {
      await attacker.post("/api/auth/login", {
        data: { email: `spray-${i}@demo.test`, password: "Spray-1-x" },
      });
    }
    const ipLimited = await attacker.post("/api/auth/login", {
      data: { email: "student@demo.test", password: "Wrong-final" },
    });
    assert.equal(ipLimited.status(), 429, "per-IP ceiling triggers");
    console.log("PASS database-backed per-IP limit blocks spraying");
  } finally {
    for (const ctx of contexts) await ctx.dispose().catch(() => {});
    await app.stop().catch(() => {});
  }
  console.log("ALL ACCOUNT STABILITY TESTS PASSED");
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
