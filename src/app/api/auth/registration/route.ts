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
import { validateSchoolJoinCode, coordinatorSignupCode } from "@/server/links";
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
    role: z.enum(["student", "supervisor", "coordinator"]),
    /** Coordinator sign-up only: must match COORDINATOR_SIGNUP_CODE. */
    signupCode: z.string().max(128).optional(),
    name: z.string().min(2).max(120),
    email: z.email().max(254),
    password: z.string().min(8).max(128).regex(/[A-Z]/).regex(/[0-9]/),
    student: z
      .object({
        studentNumber: z.string().min(1).max(40),
        course: z.string().min(1).max(120),
        section: z.string().max(80).optional(),
        schoolYear: z.string().max(80).optional(),
        requiredHours: z.number().min(1).max(1000).optional(),
      })
      .optional(),
    supervisor: z
      .object({
        companyName: z.string().min(1).max(160),
        title: z.string().max(120).optional(),
        phone: z.string().max(40).optional(),
      })
      .optional(),
  })
  .strict();

/** Public: validate a registration link. Returns only what the form needs:
 * the school name and the directory of company names to affiliate with. */
export async function GET(request: Request) {
  try {
    await dbRateLimit(request, "registration-validate", 30, 15 * 60 * 1000);
    const params = new URL(request.url).searchParams;
    const token = params.get("token") ?? "";
    const code = params.get("code") ?? "";
    let schoolId: string;
    let schoolName: string;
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
    return Response.json({
      schoolName,
      companies: data.companies
        .filter((c) => !c.name.includes("— Sample"))
        .map((c) => ({ id: c.id, name: c.name })),
    });
  } catch (error) {
    return failure(error);
  }
}

function normalizeCompany(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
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
    await dbRateLimit(request, "registration", 10, 15 * 60 * 1000);
    const body = await jsonBody(request);
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new HttpError(400, "Check the highlighted fields and try again.");
    const input = parsed.data;
    // Resolve the school from the long link token or the short join code.
    let schoolId: string;
    if (input.code) {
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
    if (input.role === "coordinator") {
      const expected = coordinatorSignupCode();
      if (!expected)
        throw new HttpError(
          403,
          "Coordinator sign-up is closed. Ask your school administrator for help.",
        );
      await dbRateLimit(request, "coordinator-signup", 5, 15 * 60 * 1000);
      const given = input.signupCode ?? "";
      const a = Buffer.from(given);
      const b = Buffer.from(expected);
      if (
        a.length !== b.length ||
        !a.every((byte, i) => byte === (b[i] ?? byte ^ 1))
      )
        throw new HttpError(
          403,
          "That coordinator sign-up code is not valid. Check it with your school administrator.",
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
      await executeSystemCommand(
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
              schoolYear: info.schoolYear,
              requiredHours: info.requiredHours ?? 250,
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
      );
      return Response.json({
        ok: true,
        role: "student",
        status: "active",
        message:
          "Your student account is ready. You can sign in right away — your coordinator will place you with a company supervisor.",
      });
    }

    if (input.role === "coordinator") {
      await executeSystemCommand(
        schoolId,
        actor,
        {
          action: "createCoordinator",
          args: [
            {
              name: input.name,
              email,
            },
          ],
          ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
          requestId: crypto.randomUUID(),
        },
        patch,
      );
      return Response.json({
        ok: true,
        role: "coordinator",
        status: "active",
        message:
          "Your coordinator account is ready. You can sign in right away.",
      });
    }

    // Company supervisor: resolve the company by name without creating
    // duplicates (case/spacing-insensitive match on the existing directory).
    if (!input.supervisor)
      throw new HttpError(400, "Company details are missing.");
    const companyName = input.supervisor.companyName.trim();
    const existing = data.companies.find(
      (c) => normalizeCompany(c.name) === normalizeCompany(companyName),
    );
    let companyId = existing?.id;
    if (!companyId) {
      await executeSystemCommand(schoolId, actor, {
        action: "upsertCompany",
        args: [{ name: companyName }],
        ids: Array.from({ length: 8 }, () => crypto.randomUUID()),
        requestId: crypto.randomUUID(),
      });
      const refreshed = await db.portalSchool.findUnique({
        where: { id: schoolId },
      });
      if (!refreshed)
        throw new HttpError(500, "Registration could not be completed.");
      companyId = decodeSchoolState(refreshed.stateJson).companies.find(
        (c) => normalizeCompany(c.name) === normalizeCompany(companyName),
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
