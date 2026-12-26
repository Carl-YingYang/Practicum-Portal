import { z } from "zod";
import {
  checkOrigin,
  failure,
  HttpError,
  jsonBody,
  requireAccount,
} from "@/server/security";
import { dbRateLimit } from "@/server/rate-limit";
import {
  createPasswordReset,
  consumePasswordReset,
} from "@/server/links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function appOrigin(request: Request) {
  const protocol =
    request.headers.get("x-forwarded-proto") ??
    new URL(request.url).protocol.replace(":", "");
  return process.env.APP_ORIGIN ?? `${protocol}//${request.headers.get("host")}`;
}

/** Coordinator creates a single-use reset link for any account (no email
 * service — the coordinator hands the link to the person). */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    await dbRateLimit(request, "reset-create", 20, 15 * 60 * 1000);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      return Response.json(
        { error: "Only the practicum coordinator can create reset links." },
        { status: 403 },
      );
    const parsed = z
      .object({ accountId: z.string().min(1).max(64) })
      .strict()
      .safeParse(await jsonBody(request));
    if (!parsed.success)
      throw new HttpError(400, "Choose the account first.");
    const created = await createPasswordReset(
      account.schoolId,
      parsed.data.accountId,
    );
    const origin = appOrigin(request);
    return Response.json({
      url: `${origin}/reset?token=${encodeURIComponent(created.token)}`,
      email: created.email,
      role: created.role,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });
  } catch (error) {
    return failure(error);
  }
}

/** Public: the person sets a new password with the reset link. */
export async function PUT(request: Request) {
  try {
    checkOrigin(request);
    await dbRateLimit(request, "reset-confirm", 10, 15 * 60 * 1000);
    const parsed = z
      .object({
        token: z.string().min(10).max(200),
        password: z.string().min(8).max(128).regex(/[A-Z]/).regex(/[0-9]/),
      })
      .strict()
      .safeParse(await jsonBody(request));
    if (!parsed.success)
      throw new HttpError(
        400,
        "Passwords need at least 8 characters, a capital letter and a number.",
      );
    await consumePasswordReset(parsed.data.token, parsed.data.password);
    return Response.json({
      ok: true,
      message: "Your new password is saved. You can sign in now.",
    });
  } catch (error) {
    return failure(error);
  }
}
