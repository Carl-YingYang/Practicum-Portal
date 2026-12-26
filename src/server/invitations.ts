import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/server/database";
import { hashPassword } from "@/server/security";
import { HttpError } from "@/server/security";
import { withSchoolWrite } from "@/server/persistence/write-queue";
import { decodeSchoolState, writeSchoolState } from "@/server/persistence/school-state";
import type { PortalData } from "@/domain/portal/snapshot";

export const INVITATION_TTL_DAYS = 14;

/** Cryptographically secure, single-use invitation token (URL-safe). */
export function generateInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Only the hash is stored; the raw token never touches the database. */
export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function constantEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

interface InviteOptions {
  schoolId: string;
  email: string;
  role: string;
  profileId?: string;
}

/** Issue a fresh invitation; any previous unused invitation for the same
 * email is invalidated so exactly one live link exists per account. */
export async function createInvitation(options: InviteOptions) {
  const email = options.email.trim().toLowerCase();
  const account = await db.portalAccount.findUnique({ where: { email } });
  if (!account || account.schoolId !== options.schoolId)
    throw new HttpError(404, "No account with that email exists at this school.");
  if (options.role !== account.role)
    throw new HttpError(400, "The invitation role does not match this account.");
  // Invalidate earlier unused invitations for the same email.
  await db.portalInvitation.updateMany({
    where: { email, schoolId: options.schoolId, usedAt: null },
    data: { expiresAt: new Date(Date.now() - 1) },
  });
  const token = generateInvitationToken();
  const invitation = await db.portalInvitation.create({
    data: {
      id: crypto.randomUUID(),
      schoolId: options.schoolId,
      email,
      role: options.role,
      profileId: options.profileId ?? null,
      tokenHash: hashInvitationToken(token),
      expiresAt: new Date(
        Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000,
      ),
    },
  });
  return { token, expiresAt: invitation.expiresAt };
}

export interface ValidInvitation {
  email: string;
  role: string;
  schoolName: string;
  expiresAt: Date;
}

export async function validateInvitation(
  token: string,
): Promise<ValidInvitation> {
  const record = await db.portalInvitation.findUnique({
    where: { tokenHash: hashInvitationToken(token) },
    include: { school: { select: { name: true } } },
  });
  if (!record)
    throw new HttpError(
      404,
      "This invitation link is not valid. Ask your coordinator for a new one.",
    );
  if (record.usedAt)
    throw new HttpError(
      409,
      "This invitation was already used. Sign in with your account instead.",
    );
  if (record.expiresAt < new Date())
    throw new HttpError(
      410,
      "This invitation has expired. Ask your coordinator to send a new one.",
    );
  return {
    email: record.email,
    role: record.role,
    schoolName: record.school.name,
    expiresAt: record.expiresAt,
  };
}

/** Consume an invitation: set the account's own password, activate it and
 * return the account so the caller can open a session. The account row, the
 * profile inside the school aggregate and the invitation token are updated in
 * ONE transaction under the school write lock with a revision bump, so the
 * next command's account sync cannot revert the activation from a stale
 * profile. Single-use is enforced by a conditional update on usedAt. */
export async function consumeInvitation(token: string, password: string) {
  const invitation = await validateInvitation(token);
  const account = await db.portalAccount.findUnique({
    where: { email: invitation.email },
  });
  if (!account || account.status === "disabled")
    throw new HttpError(
      403,
      "This account cannot be activated. Contact your coordinator.",
    );
  const passwordHash = await hashPassword(password);
  return withSchoolWrite(account.schoolId, () =>
    db.$transaction(
      async (tx) => {
        const school = await tx.portalSchool.update({
          where: { id: account.schoolId },
          data: { revision: { increment: 1 } },
        });
        const used = await tx.portalInvitation.updateMany({
          where: { tokenHash: hashInvitationToken(token), usedAt: null },
          data: { usedAt: new Date() },
        });
        if (used.count !== 1)
          throw new HttpError(
            409,
            "This invitation was already used. Sign in with your account instead.",
          );
        // The profile in the school aggregate must match the account row, or
        // the very next command would sync the stale "invited" state back.
        const data: PortalData = decodeSchoolState(school.stateJson);
        for (const record of [
          ...data.students,
          ...data.supervisors,
          ...data.coordinators,
        ] as { id?: string; accountStatus?: string; mustChangePassword?: boolean; password?: string }[]) {
          if (record.id === account.profileId) {
            record.accountStatus = "active";
            record.mustChangePassword = false;
            delete record.password;
          }
        }
        await writeSchoolState(tx, account.schoolId, school.revision, data);
        return tx.portalAccount.update({
          where: { id: account.id },
          data: { passwordHash, status: "active", mustChangePassword: false },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    ),
  );
}

// --- Legacy in-memory IP rate limiter. Public endpoints now use the
// database-backed limiter in src/server/rate-limit.ts (survives restarts and
// serverless instance fan-out); kept until every caller has moved over. ---
const attempts = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(
  request: Request,
  bucket: string,
  max: number,
  windowMs: number,
) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  entry.count += 1;
  if (entry.count > max)
    throw new HttpError(
      429,
      "Too many attempts. Please wait a few minutes and try again.",
    );
}

export { constantEquals };
