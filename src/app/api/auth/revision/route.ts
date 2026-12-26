import { db } from "@/server/database";
import { sessionAccount, failure, HttpError } from "@/server/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Authenticated revision check: lets the client poll a few bytes every
 * minute instead of the whole snapshot. A disabled, pending or ended session
 * gets 401 so the client signs the account out. */
export async function GET() {
  try {
    const account = await sessionAccount();
    if (!account)
      throw new HttpError(
        401,
        "Your session has ended. Please sign in again.",
      );
    const school = await db.portalSchool.findUnique({
      where: { id: account.schoolId },
      select: { revision: true },
    });
    if (!school)
      throw new HttpError(
        401,
        "Your session has ended. Please sign in again.",
      );
    return Response.json(
      { revision: school.revision },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
