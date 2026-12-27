import { z } from "zod";
import { db } from "@/server/database";
import {
  HttpError,
  checkOrigin,
  jsonBody,
  failure,
  hashPassword,
} from "@/server/security";
import { validateRegistrationToken } from "@/server/registration-link";
import { validateSchoolJoinCode, validateSupervisorCode, requestSupervisorLink } from "@/server/links";
import { dbRateLimit } from "@/server/rate-limit";
import { executeSystemCommand } from "@/server/portal-service";
import { decodeSchoolState } from "@/server/persistence/school-state";
import { accountUsers } from "@/lib/prototype";
import type { User } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PASSWORD_RULE =
  "Use at least 8 characters, with one uppercase letter and one number.";

const schema = z
  .object({
    token: z.string().min(20).max(200).optional(),
    /** Short school join code — the printed/poster variant of the link. */
    code: z.string().min(6).max(24).optional(),
    /** Personal supervisor invite code (SUP-…). Students only. */
    supervisorCode: z.string().min(6).max(24).optional(),
    role: z.enum(["student", "supervisor"]),
    name: z.string().min(2).max(120),
    email: z.email().max(254),
    password: z.string().min(8).max(128).regex(/[A-Z]/).regex(/[0-9]/),
    student: z
      .object({
        studentNumber: z.string().min(1).max(40),
        course: z.string().min(1).max(120),
        section: z.string().max(80).optional(),
      })
      .optional(),
    supervisor: z
      .object({
        companyName: z.string().min(1).max(160),
        companyAddress: z.string().min(1).max(400),
        title: z.string().max(120).optional(),
        phone: z.string().max(40).optional(),
      })
      .optional(),
  })
  .strict();

/** Public: validate a registration link. Returns only what the form needs:
 * the school name and the directory of company names to affiliate with. */
/** Who is looking at this public page? Lets the invite screen offer a
 * one-tap join to signed-in students. */
async function viewerInfo(): Promise<{ signedIn: boolean; role: string | null }> {
  try {
    const { sessionAccount } = await import("@/server/security");
    const account = await sessionAccount();
    if (account) return { signedIn: true, role: account.role };
  } catch {
    // Anonymous visitor.
  }
  return { signedIn: false, role: null };
}

export async function GET(request: Request) {
  try {
    await dbRateLimit(request, "registration-validate", 30, 15 * 60 * 1000);
    const params = new URL(request.url).searchParams;
    const token = params.get("token") ?? "";
    const code = params.get("code") ?? "";
    const supervisorCode = params.get("supervisor") ?? "";
    let schoolId: string;
    let schoolName: string;
    if (supervisorCode) {
      const link = await validateSupervisorCode(supervisorCode);
      schoolId = link.schoolId;
      schoolName = link.schoolName;
      const school = await db.portalSchool.findUnique({
        where: { id: schoolId },
      });
      if (!school)
        throw new HttpError(403, "This invite link is not valid.");
      const data = decodeSchoolState(school.stateJson);
      return Response.json({
        schoolName,
        supervisorName: link.supervisorName,
        viaSupervisor: true,
        viewer: await viewerInfo(),
        courses: data.schoolIdentity.courses ?? [],
        sections: data.schoolIdentity.sections ?? [],
        defaultSchoolYear: data.schoolIdentity.defaultSchoolYear ?? "",
        defaultRequiredHours: data.schoolIdentity.defaultRequiredHours ?? 500,
      });
    }
    if (code) {
      const parsed = z.string().min(6).max(24).safeParse(code);
      if (!parsed.success)
        throw new HttpError(
          403,
          "That school code is not valid. Check the letters with your coordinator.",
        );
      const link = await validateSchoolJoinCode(parsed.data);
      schoolId = link.schoolId;
      schoolName = link.schoolName;
    } else {
      const parsed = z.string().min(20).max(200).safeParse(token);
      if (!parsed.success)
        throw new HttpError(
          403,
          "This registration link is not valid. Please ask your coordinator for the current link.",
        );
      const link = await validateRegistrationToken(parsed.data);
      schoolId = link.schoolId;
      schoolName = link.schoolName;
    }
    const school = await db.portalSchool.findUnique({
      where: { id: schoolId },
    });
    if (!school) throw new HttpError(403, "This registration link is not valid.");
    const data = decodeSchoolState(school.stateJson);
    // Public config only: dropdown lists + auto-filled values. Never the
    // company directory or any other workspace data.
    return Response.json({
      schoolName,
      courses: data.schoolIdentity.courses ?? [],
      sections: data.schoolIdentity.sections ?? [],
      defaultSchoolYear: data.schoolIdentity.defaultSchoolYear ?? "",
      defaultRequiredHours: data.schoolIdentity.defaultRequiredHours ?? 500,
    });
  } catch (error) {
    return failure(error);
  }
}

function normalizeCompany(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Loose-but-deterministic address key: lowercase, punctuation stripped so
 * "18 Rizal St., Makati" and "18 rizal st makati" match the same record. */
function normalizeAddress(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function companyAddressKeys(company: {
  address?: string;
  addressLine?: string;
  barangay?: string;
  city?: string;
  province?: string;
}) {
  const composed = [company.addressLine, company.barangay, company.city, company.province]
    .filter((part) => part && part.trim())
    .join(", ");
  return [company.address ?? "", composed]
    .filter(Boolean)
    .map(normalizeAddress);
}

/** Run a registration command; simultaneous sign-ups with the same email
 * are decided by the database's unique index — reported in plain words. */
async function registrationCommand(
  schoolId: string,
  actor: User,
  command: Parameters<typeof executeSystemCommand>[2],
  patch?: Parameters<typeof executeSystemCommand>[3],
) {
  try {
    return await executeSystemCommand(schoolId, actor, command, patch);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      (error as { code?: string }).code === "P2002"
    )
      throw new HttpError(
        409,
        "An account with this email already exists. Sign in instead or ask your coordinator for help.",
      );
    throw error;
  }
}

/** Build the server-side actor for registration commands: the school's own
 * coordinator. Client input can never choose a different school or role. */
function coordinatorActor(data: ReturnType<typeof decodeSchoolState>): User {
  const coordinator = accountUsers(data).find(
    (u) =>
      u.role === "coordinator" &&
      u.accountStatus !== "disabled" &&
      u.accountStatus !== "pending",
  );
  if (!coordinator)
    throw new HttpError(
      503,
      "No coordinator is available for this school yet. Please contact your school.",
    );
  return {
    ...coordinator,
    id: "system-registration",
    accountStatus: "active",
    mustChangePassword: false,
  };
}

/** Public: self-registration through the shared link. Students gain access
 * immediately (they only see their own records until placed); company
 * supervisors start pending until the coordinator approves them. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    // A whole class registers together from one school network — allow a
    // class-size burst, not just a handful per IP.
    await dbRateLimit(request, "registration", 1000, 15 * 60 * 1000);
    const body = await jsonBody(request);
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new HttpError(400, "Check the highlighted fields and try again.");
    const input = parsed.data;
    // Resolve the school from the supervisor invite, the long link token, or
    // the short join code — never from client-declared ids.
    let schoolId: string;
    if (input.supervisorCode) {
      if (input.role !== "student")
        throw new HttpError(
          400,
          "Supervisor invite links are for student registration.",
        );
      const link = await validateSupervisorCode(input.supervisorCode);
      schoolId = link.schoolId;
    } else if (input.code) {
      const link = await validateSchoolJoinCode(input.code);
      schoolId = link.schoolId;
    } else if (input.token) {
      const link = await validateRegistrationToken(input.token);
      schoolId = link.schoolId;
    } else {
      throw new HttpError(
        403,
        "Open the registration link from your coordinator or type the school code.",
      );
    }
    const email = input.email.trim().toLowerCase();
    if (await db.portalAccount.findUnique({ where: { email } }))
      throw new HttpError(
        409,
        "An account with this email already exists. Sign in instead or ask your coordinator for help.",
      );
    const school = await db.portalSchool.findUnique({
      where: { id: schoolId },
    });
    if (!school)
      throw new HttpError(403, "This registration link is not valid.");
    const data = decodeSchoolState(school.stateJson);
    const actor = coordinatorActor(data);
    const passwordHash = await hashPassword(input.password);
    const patch = {
      email,
      passwordHash,
      status: input.role === "supervisor" ? "pending" : "active",
    };

    if (input.role === "student") {
      if (!input.student)
        throw new HttpError(400, "Student details are missing.");
      const info = input.student;
      // School year and required hours are the coordinator's settings —
      // never client input.
      const schoolYear = data.schoolIdentity.defaultSchoolYear || "";
      const requiredHours = data.schoolIdentity.defaultRequiredHours || 500;
      const result = (await registrationCommand(
        schoolId,
        actor,
        {
          action: "createStudent",
          args: [
            {
              studentNumber: info.studentNumber,
              name: input.name,
              email,
              course: info.course,
              section: info.section,
              schoolYear,
              requiredHours,
              companyId: "",
              supervisorId: null,
              position: "To be assigned",
              department: "Other",
            },
          ],
          ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
          requestId: crypto.randomUUID(),
        },
        patch,
      )) as { studentId: string };
      // Arrived via a supervisor's personal invite? Send the join request
      // automatically — the supervisor just taps Accept.
      let joined = "";
      if (input.supervisorCode) {
        try {
          // requestSupervisorLink resolves the student's ACCOUNT from their
          // profile id (account ids are prefixed "u-stu-<profileId>").
          await requestSupervisorLink(
            schoolId,
            result.studentId,
            result.studentId,
            input.supervisorCode,
            request,
          );
          joined = " A request to join your supervisor was sent — they will accept it soon.";
        } catch (e) {
          // Never dress up a failure as success.
          const reason =
            e instanceof HttpError
              ? e.message
              : "Something went wrong on our side.";
          joined = ` Your account is ready, but the join request FAILED: ${reason} Sign in and try again from the Connect page.`;
        }
      }
      return Response.json({
        ok: true,
        role: "student",
        status: "active",
        message:
          "Your student account is ready. You can sign in right away." + joined,
      });
    }

    // Company supervisor: resolve the company by name without creating
    // duplicates (case/spacing-insensitive match on the existing directory).
    if (!input.supervisor)
      throw new HttpError(400, "Company details are missing.");
    const companyName = input.supervisor.companyName.trim();
    const companyAddress = input.supervisor.companyAddress.trim();
    // Same company + same address reuses the existing record; a different
    // address is a different workplace.
    const typedAddress = normalizeAddress(companyAddress);
    const existing = data.companies.find(
      (c) =>
        normalizeCompany(c.name) === normalizeCompany(companyName) &&
        companyAddressKeys(c).includes(typedAddress),
    );
    let companyId = existing?.id;
    if (!companyId) {
      await registrationCommand(schoolId, actor, {
        action: "upsertCompany",
        args: [{ name: companyName, address: companyAddress }],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      });
      const refreshed = await db.portalSchool.findUnique({
        where: { id: schoolId },
      });
      if (!refreshed)
        throw new HttpError(500, "Registration could not be completed.");
      companyId = decodeSchoolState(refreshed.stateJson).companies.find(
        (c) =>
          normalizeCompany(c.name) === normalizeCompany(companyName) &&
          companyAddressKeys(c).includes(typedAddress),
      )?.id;
      if (!companyId)
        throw new HttpError(500, "Registration could not be completed.");
    }
    await executeSystemCommand(
      schoolId,
      actor,
      {
        action: "createSupervisor",
        args: [
          {
            name: input.name,
            email,
            companyId,
            title: input.supervisor.title || "Company Supervisor",
            phone: input.supervisor.phone,
          },
        ],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      },
      patch,
    );
    return Response.json({
      ok: true,
      role: "supervisor",
      status: "pending",
      message:
        "Registration received. Your practicum coordinator will review and approve your account — you will be able to sign in after approval.",
    });
  } catch (error) {
    return failure(error);
  }
}
