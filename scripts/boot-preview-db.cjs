/* Boots the disposable Postgres cluster + seeds it, prints the URL.
 * Used to serve the preview on port 3000. */
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { bootCluster } = require(path.join(__dirname, "..", "tests", "lib", "pg-server.cjs"));
const { load } = require(path.join(__dirname, "..", "tests", "load-ts.cjs"));
(async () => {
  const cluster = await bootCluster();
  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    DIRECT_URL: cluster.url,
    APP_ENV: "testing",
    ENABLE_DEMO_LOGIN: "true",
    COOKIE_SECURE: "false",
    SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
  };
  Object.assign(process.env, env);
  const migration = spawnSync(
    "node",
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env, encoding: "utf8" },
  );
  if (migration.status !== 0)
    throw new Error(migration.stderr + migration.stdout);
  await load("src/server/seed.ts").seedPortal(false, {
    fixtures: true,
    isolated: true,
  });
  await load("src/server/database.ts").db.$disconnect();
  console.log("PG_URL=" + cluster.url);
  // Keep the cluster alive for the server process.
  setTimeout(() => {}, 2147483647);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
