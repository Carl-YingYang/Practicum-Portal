import {
  failure,
  HttpError,
  requireAccount,
} from "@/server/security";
import { withTiming } from "@/server/timing";
import { db } from "@/server/database";
import { getObject } from "@/server/storage/object-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stream the school's ONE reference document. Any signed-in member of the
 * school may download it — the metadata route carries the same authorization
 * and the key never comes from the client. GET downloads are same-origin
 * navigations; cookies carry SameSite=strict. */
async function GETInner() {
  try {
    const account = await requireAccount();
    const asset = await db.schoolAsset.findFirst({
      where: { schoolId: account.schoolId, kind: "school-reference" },
      orderBy: { createdAt: "desc" },
    });
    if (!asset) throw new HttpError(404, "No reference file yet.");
    const bytes = await getObject(asset.storageKey);
    const safeName = asset.name.replace(/[^\w .()-]/g, "_");
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        "content-type": asset.mime || "application/octet-stream",
        "content-disposition": `attachment; filename="${safeName}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return failure(error);
  }
}

export async function GET(...args: Parameters<typeof GETInner>) {
  return withTiming("/api/school-reference/file GET", () => GETInner(...args));
}
