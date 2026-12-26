import { createHash } from "node:crypto";
import { db } from "@/server/database";
import { HttpError } from "@/server/security";

/** Best-effort client IP: first hop of the forwarding chain, falling back to
 * the loopback marker used in local development. */
export function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip")?.trim() ??
    "local"
  );
}

function ipKey(bucket: string, ip: string): string {
  // The key is opaque in the database; only a salted digest is stored.
  return createHash("sha256").update(`${bucket}:${ip}`).digest("hex").slice(0, 48);
}

/** Database-backed fixed-window rate limiter (reuses the PortalLoginAttempt
 * counter table). Unlike the legacy in-memory limiter it survives restarts
 * and counts across all serverless instances. */
export async function dbRateLimit(
  request: Request,
  bucket: string,
  max: number,
  windowMs: number,
): Promise<void> {
  const ip = clientIp(request);
  const key = ipKey(bucket, ip);
  const now = new Date();
  const existing = await db.portalLoginAttempt.findUnique({ where: { key } });
  if (existing && existing.resetAt > now && existing.count >= max)
    throw new HttpError(
      429,
      "Too many attempts. Please wait a few minutes and try again.",
    );
  await db.portalLoginAttempt.upsert({
    where: { key },
    create: { key, count: 1, resetAt: new Date(Date.now() + windowMs) },
    update:
      existing && existing.resetAt > now
        ? { count: { increment: 1 } }
        : { count: 1, resetAt: new Date(Date.now() + windowMs) },
  });
}
