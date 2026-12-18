const assert = require("node:assert/strict");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  // Coordinator-issued invitation lifecycle: issue, validate, activate,
  // single-use enforcement, supersede and rejection paths.
  const app = await startServer(3157, {}, "start", { demo: true });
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

    // 1. Only coordinators issue invitations.
    const denied = await supervisor.post("/api/invitations", {
      data: { email: "student@demo.test", role: "student" },
    });
    assert.equal(denied.status(), 403, await denied.text());
    console.log("PASS only coordinators can send invitations");

    // 2. Coordinator issues an invitation for the demo student.
    const issued = await coordinator.post("/api/invitations", {
      data: { email: "student@demo.test", role: "student" },
    });
    assert.equal(issued.status(), 200, await issued.text());
    const first = await issued.json();
    assert.ok(first.url.includes("?invitation="), "activation url shape");
    const tokenA = decodeURIComponent(first.url.split("invitation=")[1]);

    // 3. Issuing again for the same email supersedes the first link.
    const issued2 = await coordinator.post("/api/invitations", {
      data: { email: "student@demo.test", role: "student" },
    });
    assert.equal(issued2.status(), 200);
    const second = await issued2.json();
    const tokenB = decodeURIComponent(second.url.split("invitation=")[1]);
    assert.notEqual(tokenA, tokenB);

    // 4. The superseded token is rejected as expired; the fresh one validates.
    const stale = await anon.get(
      `/api/auth/invitation?token=${encodeURIComponent(tokenA)}`,
    );
    assert.equal(stale.status(), 410, await stale.text());
    const check = await anon.get(
      `/api/auth/invitation?token=${encodeURIComponent(tokenB)}`,
    );
    assert.equal(check.status(), 200, await check.text());
    const invitation = await check.json();
    assert.equal(invitation.email, "student@demo.test");
    assert.equal(invitation.role, "student");
    console.log("PASS superseded invitation expires, fresh one validates");

    // 5. Unknown tokens are rejected.
    const bogus = await anon.get(
      `/api/auth/invitation?token=${"A".repeat(43)}`,
    );
    assert.equal(bogus.status(), 404, await bogus.text());
    console.log("PASS invalid invitation is rejected");

    // 6. Weak passwords fail the activation policy.
    const weak = await anon.post("/api/auth/activate", {
      data: { token: tokenB, password: "weakpass" },
    });
    assert.equal(weak.status(), 400);
    console.log("PASS weak password rejected during activation");

    // 7. Activation succeeds and returns a signed-in snapshot.
    const activated = await anon.post("/api/auth/activate", {
      data: { token: tokenB, password: "NewPass123" },
    });
    assert.equal(activated.status(), 200, await activated.text());
    const snapshot = await activated.json();
    assert.equal(snapshot.currentUser.role, "student");
    console.log("PASS activation sets password and signs the user in");

    // 8. The same token cannot be reused.
    const reuse = await anon.post("/api/auth/activate", {
      data: { token: tokenB, password: "NewPass123" },
    });
    assert.equal(reuse.status(), 409, await reuse.text());
    console.log("PASS used invitation cannot be reused");

    // 9. Inviting an unknown email is rejected (no account to activate).
    const unknown = await coordinator.post("/api/invitations", {
      data: { email: "nobody@demo.test", role: "student" },
    });
    assert.equal(unknown.status(), 404);
    console.log("PASS invitations require an existing account email");

    // 10. The activated account can sign in with its new password.
    const signin = await anon.post("/api/auth/login", {
      data: { email: "student@demo.test", password: "NewPass123" },
    });
    assert.equal(signin.status(), 200, await signin.text());
    console.log("PASS activated account signs in with its new password");
  } finally {
    for (const ctx of contexts) await ctx.dispose().catch(() => {});
    await app.stop().catch(() => {});
  }
  console.log("ALL INVITATION TESTS PASSED");
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
