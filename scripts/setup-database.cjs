// Repeatable PostgreSQL setup: validate environment, apply migrations,
// initialize the private Supabase Storage bucket, then seed idempotently.
// Never resets an existing database during ordinary setup.
const { spawnSync } = require("node:child_process");
require("@next/env").loadEnvConfig(process.cwd());

function fail(message) {
  console.error(`db:setup: ${message}`);
  process.exit(1);
}

const url = process.env.DATABASE_URL ?? "";
const directUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "";
if (!/^postgres(ql)?:\/\//.test(url))
  fail(
    'DATABASE_URL must be a PostgreSQL URL (for example the Supabase Session Pooler URL "postgresql://..."). This release no longer uses SQLite.',
  );
if (!/^postgres(ql)?:\/\//.test(directUrl))
  fail('DIRECT_URL must be a PostgreSQL URL used for migrations.');
if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_URL?.includes("NEXT_PUBLIC"))
  fail("Never source the service-role key from a NEXT_PUBLIC variable.");

const result = spawnSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  { stdio: "inherit", env: { ...process.env, DIRECT_URL: directUrl } },
);
if (result.status !== 0) process.exit(result.status || 1);

// Private bucket creation is best-effort: the local-folder driver is used when
// Supabase Storage credentials are absent (local development without Supabase).
async function initStorage() {
  const projectUrl = process.env.SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (
    !projectUrl.trim() ||
    !serviceKey.trim() ||
    projectUrl.includes("<") ||
    serviceKey.includes("<")
  ) {
    console.log(
      "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured: file uploads use the local .storage-data driver. Set them to use the private Supabase bucket.",
    );
    return;
  }
  const base = process.env.SUPABASE_URL.trim().replace(/\/+$/, "");
  const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || "practo-private";
  const response = await fetch(`${base}/storage/v1/bucket`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY.trim()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: bucket, public: false }),
  }).catch((error) => {
    console.error(`Storage init failed: ${error.message}`);
    return null;
  });
  if (!response) return;
  if (response.status === 200 || response.status === 201)
    console.log(`Created private Storage bucket "${bucket}".`);
  else if (response.status === 409)
    console.log(`Private Storage bucket "${bucket}" already exists.`);
  else
    console.error(
      `Storage bucket check returned ${response.status}; verify the service-role key. Uploads will fail until Storage is reachable.`,
    );
}

initStorage()
  .catch((error) => {
    console.error(`Storage init failed: ${error.message}`);
  })
  .finally(() => {
    const seed = spawnSync(process.execPath, ["scripts/seed.cjs"], {
      stdio: "inherit",
      env: process.env,
    });
    process.exit(seed.status || 0);
  });
