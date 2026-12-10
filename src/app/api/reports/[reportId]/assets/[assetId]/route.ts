import { db } from "@/server/database";
import { failure, HttpError, requireAccount } from "@/server/security";
import { loadReport } from "@/server/reports/service";
import { signedObjectUrl } from "@/server/storage/object-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Authorized download: the signed URL is issued only after the report
 * ownership/role/school check passes, and expires on its own. */
export async function GET(
  request: Request,
  ctx: { params: Promise<{ reportId: string; assetId: string }> },
) {
  try {
    const { reportId, assetId } = await ctx.params;
    await loadReport(reportId, await requireAccount());
    const asset = await db.reportAsset.findFirst({
      where: { id: assetId, reportId },
    });
    if (!asset) throw new HttpError(404, "File not found.");
    const url = await signedObjectUrl(asset.storageKey, {
      downloadName: asset.name,
      mime: asset.mime,
    });
    return Response.redirect(new URL(url, request.url).toString(), 302);
  } catch (e) {
    return failure(e);
  }
}
