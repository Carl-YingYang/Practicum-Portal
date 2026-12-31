import { db } from "@/server/database";
import {
  checkOrigin,
  failure,
  HttpError,
  requireAccount,
} from "@/server/security";
import { withTiming } from "@/server/timing";
import { newObjectKey, putObject, deleteObject } from "@/server/storage/object-store";
import { reserveStorage } from "@/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ONE reference document per school (Word or PDF, ≤ 10 MB). The coordinator
 * uploads it in School Settings; students and supervisors download it.
 * The file itself lives in the private object store; only metadata is kept
 * in the SchoolAsset row (kind = "school-reference"). */
const REFERENCE_KIND = "school-reference";
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ["doc", "docx", "pdf"];

function extensionOf(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}

async function findAsset(schoolId: string) {
  return db.schoolAsset.findFirst({
    where: { schoolId, kind: REFERENCE_KIND },
    orderBy: { createdAt: "desc" },
  });
}

/** Metadata for any signed-in member of the school. */
async function GETInner() {
  try {
    const account = await requireAccount();
    const asset = await findAsset(account.schoolId);
    return Response.json({
      file: asset
        ? {
            name: asset.name,
            size: asset.size,
            mime: asset.mime,
            uploadedAt: asset.createdAt.toISOString(),
          }
        : null,
    });
  } catch (error) {
    return failure(error);
  }
}

/** Upload or replace (coordinator only). */
async function POSTInner(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(
        403,
        "Only the practicum coordinator manages the reference file.",
      );
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0)
      throw new HttpError(400, "Choose a Word or PDF file first.");
    if (file.size > MAX_BYTES)
      throw new HttpError(
        400,
        "The file is too large. One document up to 10 MB, please.",
      );
    const extension = extensionOf(file.name);
    if (!ALLOWED_EXTENSIONS.includes(extension))
      throw new HttpError(
        400,
        "Only .doc, .docx and .pdf files are supported here.",
      );
    const key = newObjectKey(account.schoolId, REFERENCE_KIND, extension);
    const bytes = new Uint8Array(await file.arrayBuffer());
    await reserveStorage(db, account.schoolId, bytes.length);
    await putObject(key, bytes, file.type || "application/octet-stream");
    // Exactly ONE asset per school: replacing removes the old object first.
    const previous = await findAsset(account.schoolId);
    const id = `${account.schoolId}:${REFERENCE_KIND}`;
    await db.schoolAsset.upsert({
      where: { id },
      create: {
        id,
        schoolId: account.schoolId,
        kind: REFERENCE_KIND,
        name: file.name.slice(0, 200),
        mime: file.type || "application/octet-stream",
        size: bytes.length,
        storageKey: key,
      },
      update: {
        name: file.name.slice(0, 200),
        mime: file.type || "application/octet-stream",
        size: bytes.length,
        storageKey: key,
        createdAt: new Date(),
      },
    });
    if (previous && previous.storageKey !== key)
      await deleteObject(previous.storageKey);
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

/** Remove the file (coordinator only). */
async function DELETEInner() {
  try {
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(
        403,
        "Only the practicum coordinator manages the reference file.",
      );
    const asset = await findAsset(account.schoolId);
    if (asset) {
      await db.schoolAsset.delete({ where: { id: asset.id } });
      await deleteObject(asset.storageKey);
    }
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function GET(...args: Parameters<typeof GETInner>) {
  return withTiming("/api/school-reference GET", () => GETInner(...args));
}
export async function POST(...args: Parameters<typeof POSTInner>) {
  return withTiming("/api/school-reference POST", () => POSTInner(...args));
}
export async function DELETE(...args: Parameters<typeof DELETEInner>) {
  return withTiming("/api/school-reference DELETE", () => DELETEInner(...args));
}
