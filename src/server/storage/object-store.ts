import { createHmac, randomUUID, randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile, appendFile } from "node:fs/promises";
import { join, dirname, resolve } from "node:path";
import { HttpError } from "@/server/security";

/**
 * Object storage boundary for the private practicum bucket.
 *
 * Production uses Supabase Storage (`practo-private`, private). Local dev and
 * automated tests fall back to a git-ignored folder driver with the same
 * contract, so no Supabase credentials are required to run the portal.
 *
 * Authorization is always verified by the calling route (school, role, report
 * ownership, assignment) BEFORE an object is read, written or signed. The
 * service only accepts keys that server code derived from database rows and
 * rejects client-shaped paths, so no request ever supplies a usable path.
 */

const BUCKET = process.env.SUPABASE_STORAGE_BUCKET?.trim() || "practo-private";
/** Resolved lazily so tests can point the local driver at a temp directory. */
function localRoot() {
  const dir = process.env.LOCAL_STORAGE_DIR?.trim() || ".storage-data";
  return resolve(process.cwd(), dir);
}
export const SIGNED_URL_TTL_SECONDS = 300;

export function storageBucket() {
  return BUCKET;
}

export function storageConfigured() {
  // Copy-pasted ".env.example" placeholders must never count as configuration.
  const isPlaceholder = (value?: string) =>
    !value?.trim() || value.includes("<");
  return (
    !isPlaceholder(process.env.SUPABASE_URL) &&
    !isPlaceholder(process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

function supabaseConfig() {
  if (!storageConfigured())
    throw new HttpError(
      503,
      "File storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  return {
    base: process.env.SUPABASE_URL!.trim().replace(/\/+$/, ""),
    key: process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
  };
}

/** School-scoped, randomized keys: `<schoolId>/<scope>/<uuid>.<ext>`. */
export function newObjectKey(schoolId: string, scope: string, ext: string) {
  const clean = (part: string) =>
    part
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 80);
  const school = clean(schoolId);
  const folder = clean(scope);
  const suffix = clean(ext) || "bin";
  if (!school || !folder)
    throw new HttpError(400, "Invalid storage location.");
  return `${school}/${folder}/${randomUUID()}.${suffix}`;
}

/** Defense in depth: only keys the server itself generated are addressable. */
function assertInternalKey(key: string) {
  if (
    !/^[a-z0-9][a-z0-9._-]*([/][a-z0-9][a-z0-9._-]*)+$/.test(key) ||
    key.includes("..") ||
    key.length > 300
  )
    throw new HttpError(400, "Invalid storage location.");
}

function objectUrl(key: string) {
  const { base, key: serviceKey } = supabaseConfig();
  const path = `${BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return {
    url: `${base}/storage/v1/object/${path}`,
    signUrl: `${base}/storage/v1/object/sign/${path}`,
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    } as Record<string, string>,
  };
}

async function supabaseRequest(
  url: string,
  init: RequestInit,
  okStatuses: number[],
) {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new HttpError(503, "File storage is unreachable. Try again.");
  }
  if (!okStatuses.includes(response.status)) {
    // Service-role failures are logged without echoing connection details.
    const detail = await response.text().catch(() => "");
    console.error(
      "[Storage] request failed:",
      response.status,
      detail.slice(0, 200),
    );
    throw new HttpError(
      response.status === 400 || response.status === 404 ? 404 : 503,
      response.status === 404
        ? "File not found."
        : "File storage rejected the request. Try again.",
    );
  }
  return response;
}

export async function putObject(key: string, bytes: Uint8Array, mime: string) {
  assertInternalKey(key);
  if (!storageConfigured()) {
    const target = join(localRoot(), BUCKET, key);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, bytes, { mode: 0o600 });
    return;
  }
  const { url, headers } = objectUrl(key);
  const response = await supabaseRequest(
    url,
    {
      method: "POST",
      headers: { ...headers, "content-type": mime || "application/octet-stream" },
      body: bytes as unknown as BodyInit,
    },
    [200, 201],
  );
}

export async function getObject(key: string) {
  assertInternalKey(key);
  if (!storageConfigured()) {
    try {
      return new Uint8Array(await readFile(join(localRoot(), BUCKET, key)));
    } catch {
      throw new HttpError(404, "File not found.");
    }
  }
  const { url, headers } = objectUrl(key);
  const response = await supabaseRequest(url, { method: "GET", headers }, [200]);
  return new Uint8Array(await response.arrayBuffer());
}

/** Idempotent: removing a missing object is not an error. */
export async function deleteObject(key: string) {
  assertInternalKey(key);
  if (!storageConfigured()) {
    await rm(join(localRoot(), BUCKET, key), { force: true });
    return;
  }
  const { url, headers } = objectUrl(key);
  await supabaseRequest(
    url,
    { method: "DELETE", headers: { ...headers } },
    [200, 404],
  ).catch(() => {
    /* A failed cleanup never blocks the database operation. */
  });
}

async function signingSecret() {
  const configured = process.env.OBJECT_SIGNING_SECRET?.trim();
  if (configured) return configured;
  const secretFile = join(localRoot(), ".signing-secret");
  try {
    return (await readFile(secretFile, "utf8")).trim();
  } catch {
    const secret = randomBytes(32).toString("hex");
    await mkdir(localRoot(), { recursive: true, mode: 0o700 });
    await appendFile(secretFile, secret, { mode: 0o600 });
    return secret;
  }
}

function localToken(key: string, expires: number, secret: string) {
  return createHmac("sha256", secret).update(`${key}:${expires}`).digest("hex");
}

/** Temporary, authorization-bearing download URL. The caller has already
 * verified school/role/ownership; the URL expires on its own afterwards. */
export async function signedObjectUrl(
  key: string,
  options: {
    downloadName?: string;
    ttlSeconds?: number;
    mime?: string;
  } = {},
) {
  assertInternalKey(key);
  const ttl = Math.min(Math.max(options.ttlSeconds ?? SIGNED_URL_TTL_SECONDS, 30), 3600);
  if (!storageConfigured()) {
    const expires = Date.now() + ttl * 1000;
    const token = localToken(key, expires, await signingSecret());
    const name = options.downloadName
      ? `&name=${encodeURIComponent(options.downloadName)}`
      : "";
    const mime =
      options.mime && /^[a-zA-Z0-9.+-/]+$/.test(options.mime)
        ? `&mime=${encodeURIComponent(options.mime)}`
        : "";
    return `/api/objects/${key.split("/").map(encodeURIComponent).join("/")}?token=${token}&expires=${expires}${name}${mime}`;
  }
  const { signUrl, headers } = objectUrl(key);
  const response = await supabaseRequest(
    signUrl,
    {
      method: "POST",
      headers: { ...headers },
      body: JSON.stringify({ expiresIn: ttl }),
    },
    [200],
  );
  const payload = (await response.json()) as { signedURL?: string };
  if (!payload.signedURL)
    throw new HttpError(503, "File storage could not sign the download.");
  const download = options.downloadName
    ? `&download=${encodeURIComponent(options.downloadName)}`
    : "&download";
  return `${supabaseConfig().base}/storage/v1${payload.signedURL}${download}`;
}

/** Verify a local-driver signed token (used only by /api/objects). */
export async function verifyLocalObjectToken(
  key: string,
  token: string,
  expires: number,
) {
  if (!Number.isFinite(expires) || expires < Date.now()) return false;
  const expected = localToken(key, expires, await signingSecret());
  return expected.length === token.length && expected === token;
}

/** Idempotent private-bucket creation for the Supabase driver. */
export async function ensureBucket() {
  if (!storageConfigured())
    return { driver: "local" as const, bucket: BUCKET, created: false };
  const { base, key: serviceKey } = supabaseConfig();
  const response = await fetch(`${base}/storage/v1/bucket`, {
    method: "POST",
    headers: { Authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
    body: JSON.stringify({ name: BUCKET, public: false }),
  });
  if (response.status === 200 || response.status === 201)
    return { driver: "supabase" as const, bucket: BUCKET, created: true };
  if (response.status === 409)
    return { driver: "supabase" as const, bucket: BUCKET, created: false };
  const detail = await response.text().catch(() => "");
  console.error("[Storage] bucket init failed:", response.status, detail.slice(0, 200));
  throw new HttpError(
    503,
    "Supabase Storage rejected bucket creation. Check the service-role key.",
  );
}
