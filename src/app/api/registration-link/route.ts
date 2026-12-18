import { z } from "zod";
import { requireAccount, checkOrigin, jsonBody, failure, HttpError } from "@/server/security";
import {
  rotateRegistrationLink,
  setRegistrationActive,
  registrationLinkInfo,
} from "@/server/registration-link";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Coordinator-only: inspect the school's shared registration link. The raw
 * token is never returned here — it is shown once when generated/rotated. */
export async function GET(request: Request) {
  try {
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(403, "Only coordinators manage registration.");
    const info = await registrationLinkInfo(account.schoolId);
    return Response.json({ link: info });
  } catch (error) {
    return failure(error);
  }
}

/** Coordinator-only: rotate (create/regenerate) or enable/disable the shared
 * registration link. Rotation returns the full link exactly once. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(403, "Only coordinators manage registration.");
    const body = await jsonBody(request);
    const parsed = z
      .object({ action: z.enum(["rotate", "enable", "disable"]) })
      .strict()
      .safeParse(body);
    if (!parsed.success)
      throw new HttpError(400, "Unknown registration-link action.");
    if (parsed.data.action === "rotate") {
      const { token, row } = await rotateRegistrationLink(account.schoolId);
      const origin = new URL(request.url).origin;
      return Response.json({
        url: `${origin}/register?token=${encodeURIComponent(token)}`,
        active: row.active,
        rotatedAt: row.rotatedAt,
      });
    }
    const row = await setRegistrationActive(
      account.schoolId,
      parsed.data.action === "enable",
    );
    return Response.json({ active: row.active });
  } catch (error) {
    return failure(error);
  }
}
