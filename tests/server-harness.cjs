const { spawn, spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { bootCluster } = require("./lib/pg-server.cjs");
// Rich fixture credentials are cached so a second server can attach to the
// same database (restart-persistence tests) and log in with the same accounts.
let lastCredentials = null;
// Every integration test runs against a disposable PostgreSQL database with
// the real migrations and the rich fixture seed (six students + isolated
// school) so permission suites keep their scenarios.
async function startServer(
  port = 3102,
  extraEnv = {},
  command = "start",
  options = {},
) {
  // options.databaseUrl attaches to an existing cluster (restart-persistence
  // tests) instead of booting a fresh one; seeding is skipped in that case.
  const cluster = options.databaseUrl
    ? { url: options.databaseUrl }
    : await bootCluster();
  const folder = mkdtempSync(join(tmpdir(), "practo-test-"));
  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    DIRECT_URL: cluster.url,
    LOCAL_STORAGE_DIR: join(folder, "storage"),
    APP_ENV: "testing",
    ENABLE_DEMO_LOGIN: "true",
    COOKIE_SECURE: "false",
    ...extraEnv,
  };
  // Tests always use the local storage driver; never a real Supabase project.
  env.SUPABASE_URL = "";
  env.SUPABASE_SERVICE_ROLE_KEY = "";
  delete env.PRACTO_TEST_PG_URL;
  Object.assign(process.env, env);
  const migration = spawnSync(
    "node",
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env, encoding: "utf8" },
  );
  if (migration.status !== 0)
    throw new Error(migration.stderr + migration.stdout);
  if (options.databaseUrl) {
    // Attached to an already-seeded database (restart-persistence tests).
    if (!lastCredentials) throw new Error("No seeded credentials cached.");
  } else {
    const { load } = require("./load-ts.cjs");
    lastCredentials = await load("src/server/seed.ts").seedPortal(false, {
      fixtures: !options.demo,
      isolated: true,
    });
    await load("src/server/database.ts").db.$disconnect();
  }
  const credentials = lastCredentials;
  const server = spawn(
    "node",
    [
      "node_modules/next/dist/bin/next",
      command,
      ...(command === "dev" ? ["--webpack"] : []),
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  server.stdout.on("data", (chunk) => {
    output += chunk;
  });
  server.stderr.on("data", (chunk) => {
    output += chunk;
  });
  const baseURL = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try {
      // Wait for this child, rather than accidentally using an older server
      // already occupying the requested port.
      if (
        output.includes("Ready in") &&
        (await fetch(baseURL + "/api/health")).ok
      )
        break;
    } catch {
      /* starting */
    }
    if (server.exitCode !== null) throw new Error(output);
    if (i === 79) throw new Error("Server did not start: " + output);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return {
    baseURL,
    credentials,
    env,
    /** Kill only the Next server; the database cluster stays alive. */
    async stopServer() {
      if (server.exitCode !== null) return;
      server.kill();
      await new Promise((resolve) => server.once("exit", resolve));
    },
    /** Full cleanup: server, database cluster and temp folders. */
    async stop() {
      await (async () => {
        if (server.exitCode !== null) return;
        server.kill();
        await new Promise((resolve) => server.once("exit", resolve));
      })();
      if (cluster.stop) await cluster.stop();
      rmSync(folder, { recursive: true, force: true });
    },
    serverOutput: () => output,
  };
}
module.exports = { startServer };
