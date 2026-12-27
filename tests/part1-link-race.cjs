/** PART 1 — the whole-class race: 20 students request a supervisor and the
 * supervisor accepts everything as fast as the UI allows. No request may
 * die with a Prisma P2028/500; conflicts must come back as a plain retry
 * message; every accepted request must match exactly one linked student. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3301);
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
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: { name: "Race Coord", email: `race-coord-${stamp}@example.test`, password: "Racetest7A" },
    });
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const supEmail = `race-sup-${stamp}@example.test`;
    await anon().then((c) =>
      c.post("/api/auth/registration", {
        data: {
          token, role: "supervisor", name: "Race Sup", email: supEmail,
          password: "Racetest7A",
          supervisor: { companyName: "Race Corp", companyAddress: "1 Race St, Sample City" },
        },
      }),
    );
    const portal = await (await coord.get("/api/portal")).json();
    const sup = portal.data.supervisors.find((s) => s.email === supEmail);
    await cmd(coord, "setAccountStatus", ["supervisor", sup.id, "active"]);
    // Raise capacity so all 20 fit.
    await cmd(coord, "updateSupervisor", [sup.id, { capacity: 50 }]);
    const supCtx = await anon();
    await supCtx.post("/api/auth/login", { data: { email: supEmail, password: "Racetest7A" } });
    const invite = await (await supCtx.get("/api/supervisor-invite")).json();
    const code = new URL(invite.url).searchParams.get("supervisor");
    assert.ok(code, `invite fetch failed: ${JSON.stringify(invite).slice(0, 120)}`);

    // 20 students register through the link (each auto-requests a link).
    const N = 20;
    const registered = await Promise.all(
      Array.from({ length: N }, (_, i) =>
        anon().then((c) =>
          c
            .post("/api/auth/registration", {
              data: {
                token,
                role: "student",
                name: `Race Student ${i + 1}`,
                email: `race-student${i + 1}-${stamp}@example.test`,
                password: "Racetest7A",
                student: { studentNumber: `RACE-${String(i + 1).padStart(3, "0")}`, course: "GEN" },
                supervisorCode: code,
              },
            })
            .then(async (res) => {
              const body = await res.text();
              return { i, status: res.status(), body };
            }),
        ),
      ),
    );
    const failedReg = registered.filter((r) => r.status !== 200);
    assert.equal(failedReg.length, 0, `registrations failed: ${failedReg.slice(0, 2).map((r) => r.body).join(" | ")}`);

    // The supervisor's request list shows all 20 pending.
    const list = await (await supCtx.get("/api/link-requests")).json();
    const pending = list.requests.filter((r) => r.status === "pending");
    assert.equal(pending.length, N, `expected ${N} pending requests, got ${pending.length}`);

    // Accept ALL of them as fast as possible (the whole-class burst).
    const started = Date.now();
    const decisions = await Promise.all(
      pending.map((r) =>
        supCtx
          .post("/api/link-requests", {
            data: { action: "accept", requestId: r.id },
          })
          .then(async (res) => ({ status: res.status(), body: await res.text() })),
      ),
    );
    const elapsed = Date.now() - started;
    console.log(`ACCEPT BURST: ${N} requests in ${elapsed}ms`);

    // No 5xx and no raw Prisma errors — conflicts must be plain retry text.
    const serverErrors = decisions.filter((d) => d.status >= 500);
    if (serverErrors.length) {
      const lines = app
        .serverOutput()
        .split("\n")
        .filter((l) => l.includes("request failed") || l.includes("Prisma"))
        .slice(0, 6);
      console.log("SERVER LOG:", lines.join(" || "));
    }
    assert.equal(serverErrors.length, 0, `server errors: ${serverErrors.slice(0, 2).map((d) => d.body).join(" | ")}`);
    for (const d of decisions) {
      if (d.status !== 200)
        assert.match(d.body, /try again|changed|already|full/i, `unhelpful failure: ${d.body}`);
    }

    // Consistency: accepted count == students linked, and no duplicate links.
    const after = await (await coord.get("/api/portal")).json();
    const linked = after.data.students.filter(
      (s) => s.email.startsWith("race-student") && s.supervisorId === sup.id,
    ).length;
    const accepted = decisions.filter((d) => d.status === 200).length;
    assert.equal(linked, accepted, `accepted ${accepted} but linked ${linked}`);
    const finalList = await (await supCtx.get("/api/link-requests")).json();
    assert.equal(
      finalList.requests.filter((r) => r.status === "pending").length,
      0,
      "requests left pending",
    );
    console.log(`PASS: ${accepted} accepted, ${linked} students linked, 0 server errors`);
    console.log("PART 1 RACE TEST PASSED");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e && e.message ? e.message : e);
  process.exit(1);
});
