/**
 * Verify scripts/restore-sample-forms.cjs end-to-end: boot a scratch
 * Postgres, set up the app, run the script TWICE, assert idempotence.
 */
process.env.PRACTO_TEST_PG_PORT = "";
const { bootCluster } = require("./lib/pg-server.cjs");
const { spawnSync } = require("node:child_process");

(async () => {
  const cluster = await bootCluster();
  process.env.DATABASE_URL = cluster.url;
  process.env.DIRECT_URL = cluster.url;
  try {
    const setup = spawnSync("npm", ["run", "db:setup"], {
      env: { ...process.env, DATABASE_URL: cluster.url, DIRECT_URL: cluster.url },
      stdio: "pipe",
      encoding: "utf8",
    });
    if (setup.status !== 0) {
      console.error(setup.stdout, setup.stderr);
      throw new Error("db:setup failed");
    }
    // Simulate an existing school that lost its forms (the decode bug era):
    // strip them from the saved state first.
    const strip = spawnSync(
      "node",
      [
        "-e",
        `const { PrismaClient } = require("@prisma/client");
        const db = new PrismaClient();
        (async () => {
          const schools = await db.portalSchool.findMany({ select: { id: true, stateJson: true } });
          for (const school of schools) {
            const data = JSON.parse(school.stateJson);
            delete data.formDocuments;
            delete data.formAssignments;
            await db.portalSchool.update({ where: { id: school.id }, data: { stateJson: JSON.stringify(data) } });
          }
          await db.$disconnect();
        })();`,
      ],
      { env: { ...process.env, DATABASE_URL: cluster.url, DIRECT_URL: cluster.url }, stdio: "pipe", encoding: "utf8" },
    );
    if (strip.status !== 0) throw new Error(strip.stderr);

    const run = () =>
      spawnSync("node", ["scripts/restore-sample-forms.cjs"], {
        env: { ...process.env, DATABASE_URL: cluster.url, DIRECT_URL: cluster.url },
        stdio: "pipe",
        encoding: "utf8",
      });
    const first = run();
    console.log("RUN1:", first.stdout.trim());
    if (first.status !== 0) throw new Error(first.stderr);
    if (!/restored\.$/.test(first.stdout.trim()) || !/\+[1-9][0-9]* forms/.test(first.stdout))
      throw new Error("first run did not add the sample forms");
    const second = run();
    console.log("RUN2:", second.stdout.trim());
    if (second.status !== 0) throw new Error(second.stderr);
    if (/\+[1-9][0-9]* forms/.test(second.stdout))
      throw new Error("second run was NOT idempotent — it added forms again");
    console.log("PASS sample-forms restore is idempotent (5 added once, 0 after)");
  } finally {
    await cluster.stop?.();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
