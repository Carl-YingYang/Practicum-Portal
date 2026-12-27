/** PART C — bug hunt checks: duplicate supervisor sign-up leaves NO orphan
 * company and speaks plainly; the response surfaces are honest. */
const assert = require("node:assert/strict");
const { request } = require("playwright");
const { startServer } = require("./server-harness.cjs");

(async () => {
  const app = await startServer(3205);
  const stamp = Date.now();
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
  try {
    const coord = await anon();
    await coord.post("/api/auth/coordinator-signup", {
      data: { name: "C Coord", email: `c-coord-${stamp}@example.test`, password: "Cparttest7" },
    });

    // The supervisor signs up once, successfully.
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const supEmail = `c-sup-${stamp}@example.test`;
    const first = await anon();
    const ok = await first.post("/api/auth/registration", {
      data: {
        token, role: "supervisor", name: "C Sup", email: supEmail,
        password: "Cparttest7",
        supervisor: { companyName: "C Corp", companyAddress: "3 C St, Sample City" },
      },
    });
    assert.equal(ok.status(), 200, await ok.text());

    // The SAME email tries again → plain 409, and the workspace gains no
    // orphan company for the failed attempt.
    const before = (await (await coord.get("/api/portal")).json()).data.companies;
    const dup = await anon();
    const dupRes = await dup.post("/api/auth/registration", {
      data: {
        token, role: "supervisor", name: "C Imposter", email: supEmail,
        password: "Cparttest7",
        supervisor: { companyName: "Fake Corp", companyAddress: "Nowhere" },
      },
    });
    assert.equal(dupRes.status(), 409, await dupRes.text());
    const dupBody = await dupRes.json();
    assert.match(dupBody.error, /already/i, "C FAILED: duplicate email message is not plain");
    const after = (await (await coord.get("/api/portal")).json()).data.companies;
    assert.equal(
      after.length,
      before.length,
      "C FAILED: failed sign-up left an orphan company",
    );
    console.log("PASS C duplicate sign-up: plain message, no orphan company");

    // Double-click a duplicate: two simultaneous submissions — one wins.
    const pair = await Promise.all([
      anon().then((c) =>
        c.post("/api/auth/registration", {
          data: {
            token, role: "supervisor", name: "C Race", email: `c-race-${stamp}@example.test`,
            password: "Cparttest7",
            supervisor: { companyName: "Race Corp", companyAddress: "Race City" },
          },
        }),
      ),
      anon().then((c) =>
        c.post("/api/auth/registration", {
          data: {
            token, role: "supervisor", name: "C Race", email: `c-race-${stamp}@example.test`,
            password: "Cparttest7",
            supervisor: { companyName: "Race Corp", companyAddress: "Race City" },
          },
        }),
      ),
    ]);
    const statuses = pair.map((r) => r.status()).sort();
    assert.deepEqual(statuses, [200, 409], "C FAILED: double-submit not decided once");
    const raceCompanies = (await (await coord.get("/api/portal")).json()).data.companies.filter(
      (c) => c.name === "Race Corp",
    );
    assert.equal(raceCompanies.length, 1, "C FAILED: duplicate company for double-submit");
    console.log("PASS C double-click sign-up decided once, one company");

    console.log("ALL PART-C SERVER CHECKS PASSED");
  } finally {
    await Promise.all(contexts.map((c) => c.dispose?.()));
    await app.stop();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
