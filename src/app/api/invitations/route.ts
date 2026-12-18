import { z } from "zod";
import { db } from "@/server/database";
import { accountSnapshot } from "@/server/portal-service";
import {
  HttpError,
  checkOrigin,
  jsonBody,
  requireAccount,
  failure,
} from "@/server/security";
import { createInvitation, INVITATION_TTL_DAYS } from "@/server/invitations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Coordinator-only: issue an account activation invitation. The response
 * carries the activation URL once; it is never stored in plaintext. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(403, "Only coordinators can send invitations.");
    const body = await jsonBody(request);
    const parsed = z
      .object({
        email: z.email().max(254),
        role: z.enum(["student", "supervisor", "coordinator"]),
        profileId: z.string().max(150).optional(),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success)
      throw new HttpError(400, "Check the email and role, then try again.");
    const email = parsed.data.email.trim().toLowerCase();
    if (email === account.email.toLowerCase())
      throw new HttpError(400, "You already have access to this account.");
    const { token, expiresAt } = await createInvitation({
      schoolId: account.schoolId,
      email,
      role: parsed.data.role,
      profileId: parsed.data.profileId,
    });
    const origin = new URL(request.url).origin;
    return Response.json({
      url: `${origin}/?invitation=${encodeURIComponent(token)}`,
      expiresAt,
      ttlDays: INVITATION_TTL_DAYS,
    });
  } catch (error) {
    return failure(error);
  }
}

/** Coordinator-only: list live (unused, unexpired) invitations for the
 * account directory. No tokens are ever returned. */
export async function GET(request: Request) {
  try {
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(403, "Only coordinators can view invitations.");
    const invitations = await db.portalInvitation.findMany({
      where: { schoolId: account.schoolId, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { email: true, role: true, expiresAt: true, createdAt: true },
      take: 200,
    });
    return Response.json({ invitations });
  } catch (error) {
    return failure(error);
  }
}
