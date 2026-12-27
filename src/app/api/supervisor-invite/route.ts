import { requireAccount, failure } from "@/server/security";
import { ensureSupervisorCode } from "@/server/links";
import { db } from "@/server/database";
import QRCode from "qrcode";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Supervisor-only: the supervisor's own "Invite my students" link. Students
 * who open it register (or sign in and send a request) and the request lands
 * on this supervisor's desk. Same workspace only — the code is bound to the
 * supervisor's school. */
export async function GET(request: Request) {
  try {
    const account = await requireAccount();
    if (account.role !== "supervisor")
      return Response.json(
        { error: "Only supervisors have a personal invite link." },
        { status: 403 },
      );
    const invite = await ensureSupervisorCode(account.schoolId, account.id);
    const code = invite.code;
    const origin =
      process.env.APP_ORIGIN ??
      `${request.headers.get("x-forwarded-proto") ?? "http"}://${request.headers.get("host")}`;
    const url = `${origin}/register?supervisor=${encodeURIComponent(code)}`;
    return Response.json({
      code,
      url,
      qr: await QRCode.toDataURL(url, { margin: 1, width: 320 }),
      // Warn when the link only works on this machine.
      linkHostIsLocal: /localhost|127\.0\.0\.1/.test(url),
    });
  } catch (error) {
    return failure(error);
  }
}
