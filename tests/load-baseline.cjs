/** PART 2 — load baseline against a disposable database with realistic
 * database latency (PORTAL_DB_LATENCY_MS, default 15ms per query = a
 * typical round trip to a hosted Postgres pooler in-region).
 *
 * Scenario per user: login → dashboard → clock in → journal save, 3 rounds,
 * all users running at the same time (a whole class, not a slow drip).
 * Reports p50 / p95 / error rate per endpoint and saves a JSON result. */
const { request } = require("playwright");
const { randomUUID } = require("node:crypto");
const { writeFileSync, mkdirSync } = require("node:fs");
const { startServer } = require("./server-harness.cjs");

const USERS = Number(process.argv[2] ?? 30);
const ROUNDS = 3;
const LATENCY_MS = process.env.PORTAL_DB_LATENCY_MS ?? "15";

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

(async () => {
  const app = await startServer(3400, {
    extraEnv: { PORTAL_DB_LATENCY_MS: LATENCY_MS, ENABLE_DEMO_LOGIN: "" },
  });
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
    // ---- Seed (NOT measured): coordinator + supervisor + USERS students.
    const coord = await request.newContext({
      baseURL: app.baseURL,
      extraHTTPHeaders: { Origin: app.baseURL },
      timeout: 120000,
    });
    await coord.post("/api/auth/coordinator-signup", {
      data: { name: "Load Coord", email: `load-coord-${stamp}@example.test`, password: "Loadtest7A" },
    });
    await cmd(coord, "updateSchoolIdentity", [{ courses: ["BSIT"] }]);
    const link = await (
      await coord.post("/api/registration-link", { data: { action: "rotate" } })
    ).json();
    const token = decodeURIComponent(link.url.split("token=")[1]);
    const supEmail = `load-sup-${stamp}@example.test`;
    await coord.post("/api/auth/registration", {
      data: {
        token, role: "supervisor", name: "Load Sup", email: supEmail,
        password: "Loadtest7A",
        supervisor: { companyName: "Load Corp", companyAddress: "1 Load St, Sample City" },
      },
    });
    const portal = await (await coord.get("/api/portal")).json();
    const sup = portal.data.supervisors.find((s) => s.email === supEmail);
    await cmd(coord, "setAccountStatus", ["supervisor", sup.id, "active"]);

    const users = Array.from({ length: USERS }, (_, i) => ({
      email: `load-student${i + 1}-${stamp}@example.test`,
      number: `LOAD-${String(i + 1).padStart(4, "0")}`,
    }));
    console.log(`SEED: registering ${USERS} students (parallel batches)…`);
    const seedStarted = Date.now();
    const BATCH = 25;
    for (let b = 0; b < USERS; b += BATCH) {
      await Promise.all(
        users.slice(b, b + BATCH).map((u, i) =>
          coord.post("/api/auth/registration", {
            data: {
              token,
              role: "student",
              name: `Load Student ${b + i + 1}`,
              email: u.email,
              password: "Loadtest7A",
              student: { studentNumber: u.number, course: "BSIT" },
            },
          }),
        ),
      );
    }
    console.log(`SEED done in ${Math.round((Date.now() - seedStarted) / 1000)}s`);

    // Real student profile ids (the API takes profile ids, not numbers).
    const state = await (await coord.get("/api/portal")).json();
    const idByEmail = new Map(
      state.data.students.map((s) => [s.email, s.id]),
    );
    for (const u of users) u.id = idByEmail.get(u.email);

    // ---- Measured load run.
    const results = new Map(); // endpoint -> array of {ms, ok}
    const record = (endpoint, ms, ok) => {
      if (!results.has(endpoint)) results.set(endpoint, []);
      results.get(endpoint).push({ ms, ok });
    };

    console.log(`LOAD: ${USERS} users × ${ROUNDS} rounds (login, dashboard, clock in, journal save)…`);
    const runStarted = Date.now();
    await Promise.all(
      users.map(async (u) => {
        const ctx = await request.newContext({
          baseURL: app.baseURL,
          extraHTTPHeaders: { Origin: app.baseURL },
          timeout: 120000,
        });
        let logged = false;
        for (let round = 0; round < ROUNDS; round++) {
          // LOGIN (measured once per round; session cookies make it cheap after)
          if (!logged) {
            const t0 = Date.now();
            const res = await ctx.post("/api/auth/login", {
              data: { email: u.email, password: "Loadtest7A" },
            });
            record("login", Date.now() - t0, res.ok());
            logged = res.ok();
            if (!logged) continue;
          }
          // DASHBOARD
          {
            const t0 = Date.now();
            const res = await ctx.get("/api/portal");
            record("dashboard", Date.now() - t0, res.ok());
          }
          // CLOCK IN (then out so the next round can clock in again)
          {
            const t0 = Date.now();
            const res = await ctx.post("/api/portal", {
              data: {
                action: "clockIn",
                args: [u.id, "student", ""],
                ids: Array.from({ length: 8 }, () => randomUUID()),
                requestId: randomUUID(),
              },
            });
            record("clock in", Date.now() - t0, res.ok());
            if (!res.ok() && !global.__clockErr) {
              global.__clockErr = true;
              console.log("CLOCKIN SAMPLE:", res.status(), await res.text());
            }
            if (res.ok()) {
              const t1 = Date.now();
              const out = await ctx.post("/api/portal", {
                data: {
                  action: "clockOut",
                  args: [u.id],
                  ids: Array.from({ length: 8 }, () => randomUUID()),
                  requestId: randomUUID(),
                },
              });
              record("clock out", Date.now() - t1, out.ok());
            }
          }
          // JOURNAL SAVE (draft)
          {
            const t0 = Date.now();
            const res = await ctx.post("/api/portal", {
              data: {
                action: "createJournal",
                args: [
                  {
                    studentId: u.id,
                    date: new Date().toISOString().slice(0, 10),
                    hours: 2,
                    tasks: `Load test journal round ${round + 1}`,
                    learnings: "Throughput under class-scale load.",
                    submit: false,
                  },
                ],
                ids: Array.from({ length: 8 }, () => randomUUID()),
                requestId: randomUUID(),
              },
            });
            record("journal save", Date.now() - t0, res.ok());
          }
        }
        await ctx.dispose();
      }),
    );
    const wallSeconds = Math.round((Date.now() - runStarted) / 1000);

    // ---- Report.
    const report = {
      users: USERS,
      rounds: ROUNDS,
      simulatedDbLatencyMs: Number(LATENCY_MS),
      wallSeconds,
      endpoints: {},
    };
    console.log(`\n=== BASELINE: ${USERS} users, ${ROUNDS} rounds, ${LATENCY_MS}ms/query simulated latency, wall ${wallSeconds}s ===`);
    console.log("endpoint        p50(ms)  p95(ms)  errors   n");
    for (const [endpoint, samples] of [...results.entries()].sort()) {
      const ms = samples.map((s) => s.ms);
      const errors = samples.filter((s) => !s.ok).length;
      report.endpoints[endpoint] = {
        p50: percentile(ms, 50),
        p95: percentile(ms, 95),
        errorRate: Number((errors / samples.length).toFixed(3)),
        n: samples.length,
      };
      console.log(
        endpoint.padEnd(15) +
          String(percentile(ms, 50)).padEnd(8) +
          String(percentile(ms, 95)).padEnd(8) +
          `${errors}/${samples.length}`.padEnd(8),
      );
    }
    mkdirSync("tests/results", { recursive: true });
    writeFileSync(
      `tests/results/load-${USERS}.json`,
      JSON.stringify(report, null, 2),
    );
    console.log(`saved tests/results/load-${USERS}.json`);
    await app.stop();
    process.exit(0);
  } catch (e) {
    console.error("LOAD FAILED:", e && e.message ? e.message : e);
    await app.stop().catch(() => {});
    process.exit(1);
  }
})();
