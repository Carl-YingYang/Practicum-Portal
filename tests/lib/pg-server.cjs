// Disposable PostgreSQL cluster for automated tests and local development.
// Uses an embedded PostgreSQL binary (no server installation, no Docker).
// Set PRACTO_TEST_PG_URL to reuse an external PostgreSQL instead.
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
// The package's exports map hides its dist entry; resolve it by absolute path.
const EmbeddedPostgres = require(
  join(__dirname, "..", "..", "node_modules", "embedded-postgres", "dist", "index.js"),
).default;

const PORT = Number(process.env.PRACTO_TEST_PG_PORT || 0) || 55434 + Math.floor(Math.random() * 100);

async function bootCluster() {
  if (process.env.PRACTO_TEST_PG_URL) return { url: process.env.PRACTO_TEST_PG_URL };
  const dir = mkdtempSync(join(tmpdir(), "practo-pg-"));
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: "practo",
    password: "practo",
    port: PORT,
    persistent: false,
  });
  await pg.initialise();
  await pg.start();
  const dbName = `portal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await pg.createDatabase(dbName);
  const url = `postgresql://practo:practo@127.0.0.1:${PORT}/${dbName}`;
  return {
    url,
    async stop() {
      await pg.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

module.exports = { bootCluster, PORT };
