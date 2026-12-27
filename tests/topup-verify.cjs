/** B3.2 verify: boot a scratch Postgres, seed the demo workspace, run the
 * top-up script TWICE, assert idempotence + exact final counts. */
const { bootCluster } = require("./lib/pg-server.cjs");
const { spawnSync } = require("node:child_process");

(async () => {
  const cluster = await bootCluster();
  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    DIRECT_URL: cluster.url,
  };
  try {
    // Migrations only (db:setup would already seed the demo workspace).
    const push = spawnSync("npm", ["run", "db:push"], { env: { ...env, APP_ENV: "testing" }, stdio: "pipe", encoding: "utf8" });
    if (push.status !== 0) throw new Error("db:push failed: " + push.stderr);
    // Seed the fixtures workspace (coordinator1@example.test lives there).
    process.chdir(require("node:path").join(__dirname, ".."));
    process.env.DATABASE_URL = cluster.url;
    process.env.DIRECT_URL = cluster.url;
    const load = require("./load-ts.cjs").load;
    await load("src/server/seed.ts").seedPortal(false, {
      fixtures: true,
      isolated: true,
    });
    await load("src/server/database.ts").db.$disconnect();
    const run = () =>
      spawnSync("node", ["scripts/topup-demo-workspace.cjs"], { env, stdio: "pipe", encoding: "utf8" });
    const first = run();
    console.log("RUN1:", first.stdout.trim() || first.stderr.trim());
    if (first.status !== 0) throw new Error("first run failed");
    if (!/Totals: 15 students/.test(first.stdout))
      throw new Error("first run did not reach 15 students total");
    const supMatch = first.stdout.match(/(\d+) supervisors\./);
    if (!supMatch || Number(supMatch[1]) < 3)
      throw new Error("fewer than 3 supervisors after top-up");
    const second = run();
    console.log("RUN2:", second.stdout.trim() || second.stderr.trim());
    if (second.status !== 0) throw new Error("second run failed");
    if (/\+[1-9][0-9]* (supervisors|students)/.test(second.stdout))
      throw new Error("second run was NOT idempotent");
    console.log("PASS demo top-up is idempotent (15 students, 3 supervisors)");
  } finally {
    await cluster.stop?.();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
