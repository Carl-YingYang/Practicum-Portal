import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { db } from "@/server/database";
import { HttpError, checkOrigin, failure, requireAccount } from "@/server/security";
import { newObjectKey, putObject, deleteObject, getObject } from "@/server/storage/object-store";
import { decodeSchoolState, writeSchoolState } from "@/server/persistence/school-state";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LOGO_BYTES = 1024 * 1024;
const KINDS = { "header-left": "headerLogoLeftAssetId", "header-right": "headerLogoRightAssetId" } as const;
type Kind = keyof typeof KINDS;

/** Coordinator-only school branding uploads (report header logos).
 * Without a `kind` query the route returns asset metadata; with one it
 * streams the bytes after the session and role check. */
export async function GET(request: Request) {
  try {
    const account = await requireAccount();
    const kind = new URL(request.url).searchParams.get("kind");
    if (!kind) {
      const assets = await db.schoolAsset.findMany({
        where: { schoolId: account.schoolId, kind: { in: Object.keys(KINDS) } },
        orderBy: { createdAt: "asc" },
      });
      return Response.json({ assets });
    }
    if (!(kind in KINDS)) throw new HttpError(400, "Unknown logo slot.");
    const asset = await db.schoolAsset.findFirst({
      where: { schoolId: account.schoolId, kind },
    });
    if (!asset) throw new HttpError(404, "No logo uploaded for this slot.");
    const bytes = await getObject(asset.storageKey);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": asset.mime,
        "cache-control": "private, max-age=60",
      },
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(403, "Only the coordinator changes report branding.");
    if (Number(request.headers.get("content-length")) > MAX_LOGO_BYTES + 64 * 1024)
      throw new HttpError(413, "Logo limit: 1 MB per image.");
    const form = await request.formData();
    const kind = String(form.get("kind") ?? "");
    if (!(kind in KINDS))
      throw new HttpError(400, "Choose the left or right header logo.");
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > MAX_LOGO_BYTES)
      throw new HttpError(400, "Choose a PNG or JPEG logo up to 1 MB.");
    let bytes: Buffer = Buffer.from(await file.arrayBuffer());
    // Verify actual image content; PNG/JPEG only for the Word header.
    const meta = await sharp(bytes, { limitInputPixels: 40000000 })
      .metadata()
      .catch(() => null);
    if (!meta || !["png", "jpeg"].includes(meta.format ?? ""))
      throw new HttpError(400, "Choose a PNG or JPEG logo.");
    if (meta.format === "jpeg") {
      // Re-encode so EXIF rotation cannot tilt the printed header.
      bytes = await sharp(bytes).rotate().jpeg({ quality: 90 }).toBuffer();
    }
    const mime = meta.format === "png" ? "image/png" : "image/jpeg";
    const ext = meta.format === "png" ? "png" : "jpg";
    const width = meta.width ?? null;
    const height = meta.height ?? null;
    const id = randomUUID();
    const storageKey = newObjectKey(account.schoolId, "branding", ext);
    const field = KINDS[kind as Kind];
    let removedKey: string | null = null;
    try {
      await putObject(storageKey, new Uint8Array(bytes), mime);
      await db.$transaction(async (tx) => {
        const school = await tx.portalSchool.update({
          where: { id: account.schoolId },
          data: { revision: { increment: 1 } },
        });
        const previous = await tx.schoolAsset.findFirst({
          where: { schoolId: account.schoolId, kind },
        });
        if (previous) {
          await tx.schoolAsset.delete({ where: { id: previous.id } });
          removedKey = previous.storageKey;
        }
        await tx.schoolAsset.create({
          data: {
            id,
            schoolId: account.schoolId,
            kind,
            name: file.name.slice(0, 150) || `${kind}.${ext}`,
            mime,
            width,
            height,
            size: bytes.length,
            storageKey,
          },
        });
        const data = decodeSchoolState(school.stateJson);
        const format = { ...data.reportFormat };
        if (field === "headerLogoLeftAssetId")
          format.headerLogoLeftAssetId = id;
        else format.headerLogoRightAssetId = id;
        data.reportFormat = format;
        await writeSchoolState(tx, account.schoolId, school.revision, data);
      });
    } catch (error) {
      await deleteObject(storageKey);
      throw error;
    }
    if (removedKey) await deleteObject(removedKey);
    return Response.json({ id });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw new HttpError(403, "Only the coordinator changes report branding.");
    const url = new URL(request.url);
    const kind = url.searchParams.get("kind") ?? "";
    if (!(kind in KINDS))
      throw new HttpError(400, "Choose the left or right header logo.");
    const field = KINDS[kind as Kind];
    let removedKey: string | null = null;
    await db.$transaction(async (tx) => {
      const school = await tx.portalSchool.update({
        where: { id: account.schoolId },
        data: { revision: { increment: 1 } },
      });
      const previous = await tx.schoolAsset.findFirst({
        where: { schoolId: account.schoolId, kind },
      });
      if (previous) {
        await tx.schoolAsset.delete({ where: { id: previous.id } });
        removedKey = previous.storageKey;
      }
      const data = decodeSchoolState(school.stateJson);
      const format = { ...data.reportFormat };
      if (field === "headerLogoLeftAssetId") delete format.headerLogoLeftAssetId;
      else delete format.headerLogoRightAssetId;
      data.reportFormat = format;
      await writeSchoolState(tx, account.schoolId, school.revision, data);
    });
    if (removedKey) await deleteObject(removedKey);
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
