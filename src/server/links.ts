import { randomUUID } from "node:crypto";
import { db } from "@/server/database";
import { HttpError, hashPassword } from "@/server/security";
import {
  generateInvitationToken,
  hashInvitationToken,
} from "@/server/invitations";
import { serverEnv } from "@/server/env";
import { clientIp, dbRateLimit } from "@/server/rate-limit";
import { withSchoolWrite } from "@/server/persistence/write-queue";

/** Plain, unambiguous alphabet: no 0/O, 1/I, 5/S to keep codes readable when
 * printed on a poster or typed on a phone. */
const CODE_ALPHABET = "ACDEFGHJKLMNPQRTUVWXY2346789";

function shortCode(length = 8): string {
  let out = "";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/** Auto-create the school join code if none exists; created codes never
 * change afterwards, so printed QR posters keep working. */
export async function ensureSchoolJoinCode(schoolId: string) {
  const school = await db.portalSchool.findUnique({
    where: { id: schoolId },
    select: { id: true, joinCode: true },
  });
  if (!school) throw new HttpError(404, "School not found.");
  if (school.joinCode) return school.joinCode;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = `PRAC-${shortCode(6)}`;
    const existing = await db.portalSchool.findUnique({
      where: { joinCode: code },
      select: { id: true },
    });
    if (existing) continue;
    try {
      const updated = await db.portalSchool.update({
        where: { id: schoolId },
        data: { joinCode: code },
      });
      return updated.joinCode!;
    } catch {
      // Unique collision: retry with a fresh code.
    }
  }
  throw new HttpError(
    500,
    "Could not create a join code right now. Please try again.",
  );
}

/** Public resolve: students/supervisors type the join code on /register. */
export async function validateSchoolJoinCode(code: string) {
  const normalized = code.trim().toUpperCase().replace(/\s+/g, "");
  const school = await db.portalSchool.findUnique({
    where: { joinCode: normalized },
    select: { id: true, name: true },
  });
  if (!school)
    throw new HttpError(
      403,
      "That school code is not valid. Check the letters with your coordinator.",
    );
  return { schoolId: school.id, schoolName: school.name };
}

/** Every approved (active) supervisor gets a personal code; missing rows are
 * created lazily so the coordinator page always shows a complete list. */
export async function ensureSupervisorCodes(schoolId: string) {
  // Codes are keyed by the ACCOUNT id (PortalSupervisorCode.supervisorId is
  // a foreign key to PortalAccount). Link REQUESTS store the profile id.
  const supervisors = await db.portalAccount.findMany({
    where: { schoolId, role: "supervisor", status: "active" },
    select: { id: true, profileId: true, email: true },
  });
  const keys = supervisors.map((s) => s.id);
  const rows = await db.portalSupervisorCode.findMany({
    where: { schoolId, supervisorId: { in: keys } },
  });
  const known = new Map(rows.map((r) => [r.supervisorId, r]));
  const out: { supervisorId: string; code: string }[] = [];
  for (const supervisor of supervisors) {
    const key = supervisor.id;
    const row = known.get(key);
    if (row?.active) {
      out.push({ supervisorId: key, code: row.code });
      continue;
    }
    let created: string | null = null;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const code = `SUP-${shortCode(6)}`;
      const taken = await db.portalSupervisorCode.findUnique({
        where: { code },
        select: { code: true },
      });
      if (taken) continue;
      try {
        const saved = await db.portalSupervisorCode.upsert({
          where: { supervisorId: key },
          create: {
            supervisorId: key,
            schoolId,
            code,
          },
          update: { code, active: true, rotatedAt: new Date() },
        });
        created = saved.code;
      } catch {
        // Unique collision on the code; retry.
      }
    }
    if (!created)
      throw new HttpError(
        500,
        "Could not create a supervisor code right now. Please try again.",
      );
    out.push({ supervisorId: key, code: created });
  }
  return out;
}

/** Validate a supervisor invite code for public pages: returns the school and
 * supervisor names only — never ids, emails, or the company directory. */
export async function validateSupervisorCode(code: string) {
  const normalized = code.trim().toUpperCase().replace(/\s+/g, "");
  const row = await db.portalSupervisorCode.findUnique({
    where: { code: normalized },
    include: { school: { select: { name: true } } },
  });
  if (!row || !row.active)
    throw new HttpError(
      403,
      "That supervisor invite link is not valid. Ask your supervisor for the current link.",
    );
  const supervisor = await db.portalAccount.findUnique({
    where: { id: row.supervisorId },
    include: { school: { select: { name: true, stateJson: true } } },
  });
  if (!supervisor || supervisor.status !== "active")
    throw new HttpError(403, "That supervisor is not available right now.");
  let supervisorName = "your supervisor";
  try {
    const data = JSON.parse(supervisor.school.stateJson) as {
      supervisors: { id: string; name: string }[];
    };
    supervisorName =
      data.supervisors.find((s) => s.id === supervisor.profileId)?.name ??
      supervisorName;
  } catch {
    // Keep the placeholder name.
  }
  return {
    schoolId: row.schoolId,
    schoolName: supervisor.school.name,
    supervisorName,
  };
}

/** Ensure exactly one active invite code for ONE supervisor account.
 * Returns the code plus the supervisor's PROFILE id (used for link
 * requests and placements). */
export async function ensureSupervisorCode(schoolId: string, accountId: string) {
  const account = await db.portalAccount.findUnique({
    where: { id: accountId },
    select: { profileId: true },
  });
  const profileId = account?.profileId ?? accountId;
  const rows = await db.portalSupervisorCode.findMany({
    where: { schoolId, supervisorId: accountId },
  });
  const row = rows.find((r) => r.active);
  if (row) return { code: row.code, profileId };
  const code = await regenerateSupervisorCode(schoolId, accountId);
  return { code, profileId };
}

export async function regenerateSupervisorCode(schoolId: string, supervisorId: string) {
  const supervisor = await db.portalAccount.findFirst({
    where: { id: supervisorId, schoolId, role: "supervisor", status: "active" },
    select: { id: true, profileId: true },
  });
  if (!supervisor)
    throw new HttpError(404, "No active supervisor with that account exists.");
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = `SUP-${shortCode(6)}`;
    const taken = await db.portalSupervisorCode.findUnique({
      where: { code },
      select: { code: true },
    });
    if (taken) continue;
    const saved = await db.portalSupervisorCode.upsert({
      where: { supervisorId: supervisor.id },
      create: { supervisorId: supervisor.id, schoolId, code },
      update: { code, active: true, rotatedAt: new Date() },
    });
    return saved.code;
  }
  throw new HttpError(500, "Could not regenerate the code. Please try again.");
}

/** A student joins a supervisor by personal code: creates a pending request
 * the supervisor accepts or declines. Server-side checks: student must not
 * already have a supervisor, the supervisor must be active, one open request
 * per student, and a small rate limit per IP. */
export async function requestSupervisorLink(
  schoolId: string,
  studentProfileId: string,
  accountId: string,
  code: string,
  request: Request,
) {
  // A whole class can join at once from one network — allow class scale.
  await dbRateLimit(request, "link-request", 120, 15 * 60 * 1000);
  const normalized = code.trim().toUpperCase().replace(/\s+/g, "");
  const row = await db.portalSupervisorCode.findUnique({
    where: { code: normalized },
  });
  if (!row || !row.active || row.schoolId !== schoolId)
    throw new HttpError(
      404,
      "That supervisor code is not valid. Check the letters with your coordinator or supervisor.",
    );
  // Accounts use prefixed ids ("u-stu-<profileId>"); callers may pass the
  // profile id, so resolve the student account by profile id.
  const [student, supervisor] = await Promise.all([
    db.portalAccount.findFirst({
      where: { profileId: studentProfileId, schoolId, role: "student" },
    }),
    db.portalAccount.findUnique({ where: { id: row.supervisorId } }),
  ]);
  if (!student || student.status !== "active")
    throw new HttpError(403, "Your account cannot request a link right now.");
  if (!supervisor || supervisor.status !== "active")
    throw new HttpError(403, "That supervisor is not available right now.");
  const supervisorProfileId = supervisor.profileId ?? supervisor.id;
  const open = await db.portalLinkRequest.findFirst({
    where: { studentId: studentProfileId, status: "pending" },
    select: { id: true },
  });
  if (open)
    throw new HttpError(
      409,
      "You already have a request waiting. Your supervisor will respond soon.",
    );
  const data = await db.portalSchool.findUnique({
    where: { id: schoolId },
    select: { stateJson: true },
  });
  if (!data) throw new HttpError(503, "School records are unavailable.");
  const parsed = JSON.parse(data.stateJson) as {
    students: { id: string; supervisorId: string | null }[];
    supervisors: { id: string; capacity?: number }[];
  };
  const me = parsed.students.find((s) => s.id === studentProfileId);
  if (!me) throw new HttpError(404, "Your student record is not available.");
  if (me.supervisorId)
    throw new HttpError(
      409,
      "You already have a supervisor. Ask your coordinator to move you.",
    );
  // Students and capacity key on the supervisor's PROFILE id.
  const load = parsed.students.filter(
    (s) => s.supervisorId === supervisorProfileId,
  ).length;
  const capacity =
    parsed.supervisors.find((s) => s.id === supervisorProfileId)?.capacity ??
    30;
  if (load >= capacity)
    throw new HttpError(
      409,
      "That supervisor's list is full. Please choose another supervisor code.",
    );
  return db.portalLinkRequest.create({
    data: {
      id: randomUUID(),
      schoolId,
      studentId: studentProfileId,
      // The supervisor's PROFILE id — placements, capacity and the
      // supervisor's own request list all key on profile ids.
      supervisorId: supervisor.profileId ?? supervisor.id,
      status: "pending",
    },
  });
}

/** Supervisor accepts or declines. Accepting links the student (capacity and
 * re-checks enforced again server-side). */
export async function decideSupervisorLink(
  schoolId: string,
  supervisorProfileId: string,
  accountId: string,
  requestId: string,
  decision: "accept" | "decline",
  request: Request,
) {
  // Accepting a whole class in one sitting.
  await dbRateLimit(request, "link-decide", 120, 15 * 60 * 1000);
  const row = await db.portalLinkRequest.findUnique({ where: { id: requestId } });
  if (!row || row.schoolId !== schoolId || row.supervisorId !== supervisorProfileId)
    throw new HttpError(404, "That request is not in your list.");
  if (row.status !== "pending")
    throw new HttpError(409, "That request was already handled.");
  const account = await db.portalAccount.findUnique({ where: { id: accountId } });
  if (!account || account.status !== "active")
    throw new HttpError(403, "Your account cannot review requests right now.");
  const data = await db.portalSchool.findUnique({
    where: { id: schoolId },
    select: { stateJson: true, revision: true },
  });
  if (!data) throw new HttpError(503, "School records are unavailable.");
  const parsed = JSON.parse(data.stateJson) as {
    students: { id: string; supervisorId: string | null; name: string }[];
    supervisors: { id: string; capacity?: number }[];
    activity: { id: string; type: string; message: string; actorId: string; timestamp: string }[];
  };
  const load = parsed.students.filter(
    (s) => s.supervisorId === supervisorProfileId,
  ).length;
  const capacity =
    parsed.supervisors.find((s) => s.id === supervisorProfileId)?.capacity ?? 30;
  if (decision === "accept" && load >= capacity)
    throw new HttpError(
      409,
      "Your intern list is full. Decline pending requests or ask the coordinator to raise your capacity.",
    );
  // Everything below succeeds or fails together: the request status, the
  // student's supervisor link + company, the revision bump and the activity
  // entry all live in ONE transaction guarded by the school write lock.
  // withSchoolWrite serializes school writes in-process; the transaction
  // gets a short, explicit budget so a burst of accepts never trips the
  // default window, and residual Prisma timeout errors come back as a
  // plain "please try again".
  try {
    return await withSchoolWrite(
      schoolId,
      () =>
        db.$transaction(
          async (tx) => {
    const result = await tx.portalLinkRequest.updateMany({
      where: { id: requestId, status: "pending" },
      data: {
        status: decision === "accept" ? "accepted" : "declined",
        decidedAt: new Date(),
      },
    });
    if (result.count !== 1)
      throw new HttpError(409, "That request was already handled.");
    if (decision !== "accept") return tx.portalLinkRequest.findUnique({ where: { id: requestId } });
    // Re-read the revision INSIDE the transaction — the pre-transaction
    // read is stale the moment another accept commits (that race surfaced
    // as Prisma P2025 and killed whole-class accept bursts).
    const current = await tx.portalSchool.findUnique({
      where: { id: schoolId },
      select: { revision: true },
    });
    if (!current)
      throw new HttpError(409, "School records changed while saving. Please try again in a moment.");
    const bumped = await tx.portalSchool.update({
      where: { id: schoolId, revision: current.revision },
      data: { revision: { increment: 1 } },
      select: { stateJson: true, revision: true },
    });
    const fresh = JSON.parse(bumped.stateJson) as {
      students: { id: string; supervisorId: string | null; name: string; companyId: string }[];
      supervisors: { id: string; companyId?: string; capacity?: number }[];
      activity: { id: string; type: string; message: string; actorId: string; timestamp: string }[];
    };
    const student = fresh.students.find((s) => s.id === row.studentId);
    if (!student)
      throw new HttpError(404, "The student record is not available.");
    if (student.supervisorId)
      throw new HttpError(
        409,
        "The student already has a supervisor. No change was made.",
      );
    const load = fresh.students.filter(
      (s) => s.supervisorId === supervisorProfileId,
    ).length;
    const supervisorProfile = fresh.supervisors.find(
      (s) => s.id === supervisorProfileId,
    );
    const capacity = supervisorProfile?.capacity ?? 30;
    if (load >= capacity)
      throw new HttpError(
        409,
        "Your intern list is full. Decline pending requests or ask the coordinator to raise your capacity.",
      );
    student.supervisorId = supervisorProfileId;
    // Same company the coordinator assignment would set.
    student.companyId = supervisorProfile?.companyId ?? student.companyId;
    fresh.activity?.unshift?.({
      id: randomUUID(),
      type: "supervisor_linked",
      message: `${student.name} joined ${supervisorProfileId === account.profileId ? "your" : "the"} intern list.`,
      actorId: account.id,
      timestamp: new Date().toISOString(),
    });
    await tx.portalSchool.update({
      where: { id: schoolId, revision: bumped.revision },
      data: { stateJson: JSON.stringify(fresh) },
    });
            return tx.portalLinkRequest.findUnique({ where: { id: requestId } });
          },
          { maxWait: 2000, timeout: 5000 },
        ),
    );
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "";
    // P2028/P1008 = transaction window; P2025 = lost the revision guard
    // race (the row the guard matched is gone). Both mean "retry".
    if (["P2028", "P1008", "P2025"].includes(code))
      throw new HttpError(
        409,
        "School records changed while saving. Please try again in a moment.",
      );
    throw error;
  }
}

/** Coordinator creates a single-use password reset link for any account. */
export async function createPasswordReset(schoolId: string, accountId: string) {
  const account = await db.portalAccount.findFirst({
    where: { id: accountId, schoolId },
    select: { id: true, email: true, role: true },
  });
  if (!account)
    throw new HttpError(404, "No account with that id exists at this school.");
  await db.portalPasswordReset.updateMany({
    where: { accountId, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  const token = generateInvitationToken();
  await db.portalPasswordReset.create({
    data: {
      id: randomUUID(),
      schoolId,
      accountId,
      tokenHash: hashInvitationToken(token),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });
  return { token, email: account.email, role: account.role };
}

/** Public: consume a reset token. Single-use, expiring, session-invalidating. */
export async function consumePasswordReset(token: string, password: string) {
  const row = await db.portalPasswordReset.findUnique({
    where: { tokenHash: hashInvitationToken(token) },
  });
  if (!row || row.usedAt || row.expiresAt < new Date())
    throw new HttpError(
      403,
      "This password reset link is not valid or has expired. Ask your coordinator for a new one.",
    );
  const account = await db.portalAccount.findUnique({
    where: { id: row.accountId },
  });
  if (!account)
    throw new HttpError(404, "This account no longer exists.");
  const passwordHash = await hashPassword(password);
  const used = await db.portalPasswordReset.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (used.count !== 1)
    throw new HttpError(409, "This reset link was already used.");
  await db.$transaction(
    async (tx) => {
      await tx.portalAccount.update({
        where: { id: account.id },
        data: { passwordHash, mustChangePassword: false, status: account.status === "invited" ? "active" : account.status },
      });
      await tx.portalSession.deleteMany({ where: { accountId: account.id } });
    },
    { maxWait: 2000, timeout: 5000 },
  );
  return account;
}


export { clientIp };
