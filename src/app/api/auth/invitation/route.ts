import { z } from "zod";
import {
  HttpError,
  checkOrigin,
  failure,
} from "@/server/security";
import { validateInvitation } from "@/server/invitations";
import { dbRateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public: confirm an invitation token so the activation screen can greet
 * the invited person by name/role before they choose a password. */
export async function GET(request: Request) {
  try {
    await dbRateLimit(request, "invitation-validate", 30, 15 * 60 * 1000);
    const token = new URL(request.url).searchParams.get("token") ?? "";
    const parsed = z.string().min(20).max(200).safeParse(token);
    if (!parsed.success)
      throw new HttpError(
        400,
        "This invitation link is not valid. Ask your coordinator for a new one.",
      );
    const invitation = await validateInvitation(parsed.data);
    return Response.json({
      email: invitation.email,
      role: invitation.role,
      schoolName: invitation.schoolName,
      expiresAt: invitation.expiresAt,
    });
  } catch (error) {
    return failure(error);
  }
}
