import { z } from "zod";
import QRCode from "qrcode";
import { db } from "@/server/database";
import {
  checkOrigin,
  failure,
  HttpError,
  jsonBody,
  requireAccount,
} from "@/server/security";
import { dbRateLimit } from "@/server/rate-limit";
import {
  ensureSchoolJoinCode,
  ensureSupervisorCodes,
  regenerateSupervisorCode,
} from "@/server/links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function appOrigin(request: Request) {
  const protocol =
    request.headers.get("x-forwarded-proto") ??
    new URL(request.url).protocol.replace(":", "");
  return process.env.APP_ORIGIN ?? `${protocol}//${request.headers.get("host")}`;
}

/** Coordinator page data: the school join code (doubles as the shareable
 * link) + QR + every supervisor's personal code. Codes are created lazily
 * and never rotate unless explicitly regenerated, so printed posters stay
 * valid. The coordinator can copy and print them at any time. */
export async function GET(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      return Response.json(
        { error: "Only the practicum coordinator can view join links." },
        { status: 403 },
      );
    const origin = appOrigin(request);
    const joinCode = await ensureSchoolJoinCode(account.schoolId);
    const joinUrl = `${origin}/register?code=${encodeURIComponent(joinCode)}`;
    const supervisorCodes = await ensureSupervisorCodes(account.schoolId);
    const supervisors = await db.portalAccount.findMany({
      where: { schoolId: account.schoolId, role: "supervisor" },
      select: { id: true, email: true, profileId: true, status: true },
    });
    // Code rows are keyed by ACCOUNT id, so map emails by account id.
    const emailByAccount = new Map(
      supervisors.map((s) => [s.id, s.email]),
    );
    const links: {
      supervisorId: string;
      email: string;
      code: string;
      url: string;
      qr: string;
    }[] = [];
    for (const c of supervisorCodes) {
      const url = `${origin}/register?supervisor=${encodeURIComponent(c.code)}`;
      links.push({
        supervisorId: c.supervisorId,
        email: emailByAccount.get(c.supervisorId) ?? "",
        code: c.code,
        url,
        qr: await QRCode.toDataURL(url, { margin: 1, width: 240 }),
      });
    }
    return Response.json({
      joinCode,
      joinUrl,
      joinQr: await QRCode.toDataURL(joinUrl, { margin: 1, width: 320 }),
      // Warn when the invite only works on this machine.
      linkHostIsLocal: /localhost|127\.0\.0\.1/.test(joinUrl),
      supervisorCodes: links,
      coordinatorSignupEnabled: Boolean(process.env.COORDINATOR_SIGNUP_CODE),
    });
  } catch (error) {
    return failure(error);
  }
}

/** Regenerate one supervisor's personal code (coordinator only). */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    await dbRateLimit(request, "school-links", 30, 15 * 60 * 1000);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      return Response.json(
        { error: "Only the practicum coordinator can regenerate codes." },
        { status: 403 },
      );
    const parsed = z
      .object({ supervisorId: z.string().min(1).max(64) })
      .strict()
      .safeParse(await jsonBody(request));
    if (!parsed.success)
      throw new HttpError(400, "Choose the supervisor first.");
    const code = await regenerateSupervisorCode(
      account.schoolId,
      parsed.data.supervisorId,
    );
    const origin = appOrigin(request);
    return Response.json({
      code,
      url: `${origin}/register?supervisor=${encodeURIComponent(code)}`,
      qr: await QRCode.toDataURL(
        `${origin}/register?supervisor=${encodeURIComponent(code)}`,
        { margin: 1, width: 240 },
      ),
    });
  } catch (error) {
    return failure(error);
  }
}
