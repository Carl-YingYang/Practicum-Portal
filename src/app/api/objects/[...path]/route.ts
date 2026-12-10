import { getObject, verifyLocalObjectToken } from "@/server/storage/object-store";
import { failure } from "@/server/security";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Local-driver counterpart of a Supabase signed URL. The HMAC token is the
 * authorization: it is issued only after the API routes verified school,
 * role, report ownership and assignment, and it expires on its own. */
export async function GET(
  request: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  try {
    const { path: segments } = await ctx.params;
    const key = segments.map(decodeURIComponent).join("/");
    const url = new URL(request.url);
    const token = url.searchParams.get("token") ?? "";
    const expires = Number(url.searchParams.get("expires"));
    if (!(await verifyLocalObjectToken(key, token, expires)))
      return new Response("Download link expired.", { status: 403 });
    const bytes = await getObject(key);
    const name =
      (url.searchParams.get("name") ?? "download").replace(/[^a-zA-Z0-9._ -]/g, "_") ||
      "download";
    const mime = /^[a-zA-Z0-9.+-/]+$/.test(url.searchParams.get("mime") ?? "")
      ? (url.searchParams.get("mime") as string)
      : "application/octet-stream";
    return new Response(bytes, {
      headers: {
        "Content-Type": mime,
        "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
