import { z } from "zod";
import { db } from "@/server/database";
import {
  checkOrigin,
  failure,
  HttpError,
  jsonBody,
  requireAccount,
} from "@/server/security";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z
  .object({
    accountId: z.string().optional(),
    sound: z.boolean(),
    readIds: z.array(z.string().max(200)).max(2000),
    seenIds: z.array(z.string().max(200)).max(2000),
    /** New-format marker. Saved preferences without it were written when
     * sound: false was the default, so their sound: false is NOT a real
     * mute choice — they are migrated once (see GET). */
    v2: z.boolean().optional(),
  })
  .strict();
const defaults = { sound: true, readIds: [], seenIds: [], v2: true };
export async function GET() {
  try {
    const account = await requireAccount();
    let raw;
    try {
      raw = JSON.parse(account.notificationPreferencesJson);
    } catch {
      raw = {};
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return Response.json(defaults);
    // One-time migration: old preferences carry volume (and no v2 marker);
    // their sound: false came from the old default, not a user choice.
    if (!parsed.data.v2)
      return Response.json(
        { ...parsed.data, sound: true, v2: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    return Response.json(parsed.data, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount(),
      parsed = schema.safeParse(await jsonBody(request));
    if (!parsed.success)
      throw new HttpError(400, "Invalid notification preferences.");
    if (parsed.data.accountId !== account.id)
      throw new HttpError(
        403,
        "Notification account changed; reload settings.",
      );
    await db.portalAccount.update({
      where: { id: account.id },
      data: { notificationPreferencesJson: JSON.stringify(parsed.data) },
    });
    return Response.json(parsed.data);
  } catch (e) {
    return failure(e);
  }
}
