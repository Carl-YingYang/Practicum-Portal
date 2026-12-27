import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db } from "@/server/database";
import {
  HttpError,
  checkOrigin,
  jsonBody,
  failure,
  hashPassword,
  createSession,
} from "@/server/security";
import { dbRateLimit } from "@/server/rate-limit";
import { ensureSchoolJoinCode } from "@/server/links";
import { rotateRegistrationLink } from "@/server/registration-link";
import { DEFAULT_EVALUATION_SHEETS } from "@/domain/evaluations/sheets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PASSWORD_RULE =
  "Use at least 8 characters, with one uppercase letter and one number.";

const schema = z
  .object({
    name: z.string().min(2).max(120),
    email: z.email().max(254),
    password: z.string().min(8).max(128).regex(/[A-Z]/).regex(/[0-9]/),
  })
  .strict();

const AVATAR_COLORS = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#dc2626"];

/** A fresh, empty PortalData for a brand-new coordinator workspace. */
function emptyWorkspaceState(coordinator: {
  id: string;
  name: string;
  email: string;
  workspaceName: string;
  avatarColor: string;
}) {
  const now = new Date().toISOString();
  return {
    companies: [],
    supervisors: [],
    students: [],
    coordinators: [
      {
        id: coordinator.id,
        name: coordinator.name,
        email: coordinator.email,
        title: "Practicum Coordinator",
        department: "",
        status: "active" as const,
        avatarColor: coordinator.avatarColor,
        schoolId: "self",
        createdAt: now,
        accountStatus: "active" as const,
        mustChangePassword: false,
      },
    ],
    schools: [],
    evaluations: [],
    journals: [],
    timeLogs: [],
    activity: [],
    formDocuments: [],
    formAssignments: [],
    formSubmissions: [],
    placementGroups: [],
    sharedProjects: [],
    schoolIdentity: {
      name: coordinator.workspaceName,
      shortName: coordinator.workspaceName.slice(0, 24),
      tagline: "",
      address: "",
      logoDataUrl: null,
      bannerDataUrl: null,
      heroImage: null,
      themePreset: "azure-blue" as const,
      customColors: { primary: "#2563eb", deep: "#1e40af", light: "#dbeafe" },
      accentColor: "sage" as const,
      visibleCards: {
        timeClock: true,
        draftingRoom: true,
        timesheet: true,
        evaluations: true,
      },
      journalCadence: "weekly" as const,
      courses: [],
      sections: [],
      defaultSchoolYear: "",
      defaultRequiredHours: 500,
    },
    evaluationSheets: DEFAULT_EVALUATION_SHEETS,
  };
}

/** Public: coordinators create their OWN workspace — a fresh, empty school
 * no other coordinator can see. Students and supervisors never use this
 * endpoint; they register through their coordinator's invite link. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    await dbRateLimit(request, "coordinator-signup", 5, 15 * 60 * 1000);
    const body = await jsonBody(request);
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new HttpError(400, "Check the highlighted fields and try again.");
    const { name, email, password } = parsed.data;
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await db.portalAccount.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing)
      throw new HttpError(
        409,
        "An account with this email already exists. Sign in instead, or use a different email.",
      );

    const firstName = name.trim().split(/\s+/)[0] || "My";
    const workspaceName = `${firstName}'s Workspace`;
    const profileId = randomUUID();
    const accountId = randomUUID();
    const schoolId = randomUUID();
    const passwordHash = await hashPassword(password);

    let created: { workspaceName: string };
    try {
      created = await db.$transaction(async (tx) => {
        await tx.portalSchool.create({
          data: {
            id: schoolId,
            name: workspaceName,
            stateJson: JSON.stringify(
              emptyWorkspaceState({
                id: profileId,
                name: name.trim(),
                email: normalizedEmail,
                workspaceName,
                avatarColor:
                  AVATAR_COLORS[
                    Math.floor(Math.random() * AVATAR_COLORS.length)
                  ],
              }),
            ),
          },
        });
        await tx.portalAccount.create({
          data: {
            id: accountId,
            profileId,
            schoolId,
            role: "coordinator",
            email: normalizedEmail,
            passwordHash,
            status: "active",
            mustChangePassword: false,
          },
        });
        return { workspaceName };
      }, { maxWait: 2000, timeout: 10000 });
    } catch (error) {
      // Simultaneous sign-ups with the same email: the unique index decides.
      if (
        error &&
        typeof error === "object" &&
        (error as { code?: string }).code === "P2002"
      )
        throw new HttpError(
          409,
          "An account with this email already exists. Sign in instead, or use a different email.",
        );
      throw error;
    }

    // Workspace conveniences: a join code and an active invite link.
    await ensureSchoolJoinCode(schoolId);
    await rotateRegistrationLink(schoolId);

    await createSession(accountId);
    return Response.json({
      ok: true,
      workspace: created.workspaceName,
      message: "Your workspace is ready. Welcome aboard!",
    });
  } catch (error) {
    return failure(error);
  }
}
