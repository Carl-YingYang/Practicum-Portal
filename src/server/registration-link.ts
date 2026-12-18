import { randomUUID } from "node:crypto";
import { db } from "@/server/database";
import { HttpError } from "@/server/security";
import {
  generateInvitationToken,
  hashInvitationToken,
  rateLimit,
} from "@/server/invitations";

export { rateLimit as registrationRateLimit };

export interface RegistrationLinkInfo {
  active: boolean;
  createdAt: Date;
  rotatedAt: Date | null;
}

async function currentRow(schoolId: string) {
  return db.portalRegistrationLink.findUnique({ where: { schoolId } });
}

/** Create (or rotate) the school's shared registration link. Returns the
 * raw token ONCE; the database stores only its SHA-256 hash, so a lost
 * link can only be recovered by regenerating. */
export async function rotateRegistrationLink(schoolId: string) {
  const token = generateInvitationToken();
  const now = new Date();
  const row = await db.portalRegistrationLink.upsert({
    where: { schoolId },
    create: { id: randomUUID(), schoolId, tokenHash: hashInvitationToken(token), active: true },
    update: { tokenHash: hashInvitationToken(token), active: true, rotatedAt: now },
  });
  return { token, row };
}

export async function setRegistrationActive(schoolId: string, active: boolean) {
  const row = await currentRow(schoolId);
  if (!row)
    throw new HttpError(
      404,
      "No registration link exists yet. Generate one first.",
    );
  return db.portalRegistrationLink.update({
    where: { schoolId },
    data: { active },
  });
}

export async function registrationLinkInfo(schoolId: string): Promise<RegistrationLinkInfo | null> {
  const row = await currentRow(schoolId);
  if (!row) return null;
  return { active: row.active, createdAt: row.createdAt, rotatedAt: row.rotatedAt };
}

/** Public: resolve a registration token to its school. Rejects unknown or
 * disabled links with plain-language errors; never returns the token. */
export async function validateRegistrationToken(token: string) {
  const row = await db.portalRegistrationLink.findUnique({
    where: { tokenHash: hashInvitationToken(token) },
    include: { school: { select: { name: true } } },
  });
  if (!row)
    throw new HttpError(
      403,
      "This registration link is not valid. Please ask your coordinator for the current link.",
    );
  if (!row.active)
    throw new HttpError(
      403,
      "Registration is currently closed. Please contact your practicum coordinator.",
    );
  return { schoolId: row.schoolId, schoolName: row.school.name };
}
