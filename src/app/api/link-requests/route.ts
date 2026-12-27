import { z } from "zod";
import { db } from "@/server/database";
import { withTiming } from "@/server/timing";
import {
  checkOrigin,
  failure,
  HttpError,
  jsonBody,
  requireAccount,
} from "@/server/security";
import { dbRateLimit } from "@/server/rate-limit";
import { requestSupervisorLink, decideSupervisorLink } from "@/server/links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Student: send a join request; Supervisor: see pending requests. */
async function GETInner(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    if (account.role === "student") {
      const requests = await db.portalLinkRequest.findMany({
        where: { schoolId: account.schoolId, studentId: account.profileId ?? "" },
        orderBy: { createdAt: "desc" },
        take: 10,
      });
      return Response.json({ requests });
    }
    if (account.role === "supervisor") {
      const requests = await db.portalLinkRequest.findMany({
        where: {
          schoolId: account.schoolId,
          supervisorId: account.profileId ?? "",
          status: "pending",
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      const stateRow = await db.portalSchool.findUnique({
        where: { id: account.schoolId },
        select: { stateJson: true },
      });
      const students = stateRow
        ? (
            JSON.parse(stateRow.stateJson) as {
              students: { id: string; name: string; email?: string }[];
            }
          ).students
        : [];
      const nameById = new Map(students.map((s) => [s.id, s.name]));
      return Response.json({
        requests: requests.map((r) => ({
          id: r.id,
          status: r.status,
          createdAt: r.createdAt,
          studentName: nameById.get(r.studentId) ?? "A student",
        })),
      });
    }
    return Response.json({ requests: [] });
  } catch (error) {
    return failure(error);
  }
}

export async function GET(...args: Parameters<typeof GETInner>) {
  return withTiming(
    "/api/link-requests GET",
    () => GETInner(...args),
  );
}


/** Actions: student "join" with a supervisor code; supervisor
 * "accept"/"decline" on a pending request. All checks are server-side. */
async function POSTInner(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    const parsed = z
      .object({
        action: z.enum(["join", "accept", "decline"]),
        code: z.string().max(24).optional(),
        requestId: z.string().max(64).optional(),
      })
      .strict()
      .safeParse(await jsonBody(request));
    if (!parsed.success)
      throw new HttpError(400, "Choose an action first.");
    const { action } = parsed.data;
    if (action === "join") {
      if (account.role !== "student")
        throw new HttpError(403, "Only students connect to a supervisor here.");
      if (!parsed.data.code)
        throw new HttpError(400, "Type your supervisor's code first.");
      const created = await requestSupervisorLink(
        account.schoolId,
        account.profileId ?? "",
        account.id,
        parsed.data.code,
        request,
      );
      return Response.json({
        ok: true,
        requestId: created.id,
        message: "Request sent. Your supervisor will confirm it shortly.",
      });
    }
    if (account.role !== "supervisor")
      throw new HttpError(403, "Only supervisors can review join requests.");
    if (!parsed.data.requestId)
      throw new HttpError(400, "Choose the student request first.");
    const updated = await decideSupervisorLink(
      account.schoolId,
      account.profileId ?? "",
      account.id,
      parsed.data.requestId,
      action === "accept" ? "accept" : "decline",
      request,
    );
    return Response.json({
      ok: true,
      status: updated?.status,
      message:
        action === "accept"
          ? "Student added to your intern list."
          : "Request declined.",
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(...args: Parameters<typeof POSTInner>) {
  return withTiming(
    "/api/link-requests POST",
    () => POSTInner(...args),
  );
}

