import { z } from "zod";
import { withTiming } from "@/server/timing";
import { db } from "@/server/database";
import { clientIp } from "@/server/rate-limit";
import { accountSnapshot } from "@/server/portal-service";
import { accountUsers } from "@/lib/prototype";
import type { PortalData } from "@/domain/portal/snapshot";
import {
  HttpError,
  checkOrigin,
  jsonBody,
  failure,
  demoEnabled,
  testMode,
  digest,
  verifyPassword,
  hashPassword,
  createSession,
  removeSession,
  sessionAccount,
  requireAccount,
} from "@/server/security";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
async function GETInner(
  _request: Request,
  context: { params: Promise<{ operation: string }> },
) {
  try {
    if ((await context.params).operation !== "session")
      throw new HttpError(404, "Endpoint not found.");
    const account = await sessionAccount();
    const demoAccounts: import("@/lib/types").User[] = [];
    if (demoEnabled()) {
      const school = await db.portalSchool.findUnique({
        where: { id: "practo" },
      });
      if (!school)
        throw new HttpError(
          503,
          "Run npm run db:setup before opening the portal.",
        );
      const eligible = await db.portalAccount.findMany({
        where: {
          schoolId: "practo",
          isDemo: true,
          status: "active",
          mustChangePassword: false,
        },
        select: { id: true },
      });
      const data = JSON.parse(school.stateJson) as PortalData;
      demoAccounts.push(
        ...accountUsers(data)
          .filter((u) => eligible.some((a) => a.id === u.id))
          .map((user) => {
            if (!user.studentId) return user;
            const student = data.students.find((s) => s.id === user.studentId);
            const journals = data.journals.filter(
              (j) => j.studentId === user.studentId,
            );
            const demoScenario =
              student && student.loggedHours >= student.requiredHours
                ? "Completed hours"
                : journals.some((j) => j.status === "rejected")
                  ? "Needs revision"
                  : journals.some((j) => j.status === "pending")
                    ? "Pending review"
                    : journals.some((j) => j.status === "draft")
                      ? "Saved draft"
                      : student?.loggedHours === 0
                        ? "New student"
                        : "Active workspace";
            return { ...user, demoScenario };
          }),
      );
    }
    return Response.json(
      {
        ...(account ? await accountSnapshot(account) : { currentUser: null }),
        testMode: testMode(),
        demoAccounts,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
export async function GET(...args: Parameters<typeof GETInner>) {
  return withTiming(
    "/api/auth/[operation] GET",
    () => GETInner(...args),
  );
}

async function POSTInner(
  request: Request,
  context: { params: Promise<{ operation: string }> },
) {
  try {
    checkOrigin(request);
    const operation = (await context.params).operation;
    if (operation === "logout") {
      await removeSession();
      return Response.json({ ok: true });
    }
    const body = await jsonBody(request);
    if (operation === "login") {
      const parsed = z
        .object({
          email: z.email().max(254),
          password: z.string().min(1).max(256),
        })
        .strict()
        .safeParse(body);
      if (!parsed.success)
        throw new HttpError(400, "Check your email and password.");
      const email = parsed.data.email.trim().toLowerCase();
      // Lockouts are keyed by BOTH the email and the source IP, so an
      // attacker cannot lock someone else out by knowing only their email,
      // and a per-IP limit slows password spraying across many accounts.
      const ip = clientIp(request);
      const key = digest(`${email}|${ip}`);
      const ipAttemptKey = digest(`login-ip|${ip}`);
      const now = new Date();
      const [attempt, ipAttempt] = await Promise.all([
        db.portalLoginAttempt.findUnique({ where: { key } }),
        db.portalLoginAttempt.findUnique({ where: { key: ipAttemptKey } }),
      ]);
      if (attempt && attempt.resetAt > now && attempt.count >= 10)
        throw new HttpError(
          429,
          "Too many sign-in attempts. Try again in 15 minutes.",
        );
      if (ipAttempt && ipAttempt.resetAt > now && ipAttempt.count >= 30)
        throw new HttpError(
          429,
          "Too many sign-in attempts from this network. Try again in 15 minutes.",
        );
      const account = await db.portalAccount.findUnique({ where: { email } });
      // A fixed valid dummy hash makes unknown-account attempts run scrypt too.
      const valid = await verifyPassword(
        parsed.data.password,
        account?.passwordHash ??
          "scrypt:00000000000000000000000000000000:" + "00".repeat(64),
      );
      // "invited" accounts sign in to change their temporary password;
      // "pending" (approval) and "disabled" accounts cannot sign in.
      if (
        !account ||
        !valid ||
        account.status === "disabled" ||
        account.status === "pending"
      ) {
        if (account && valid && account.status === "pending")
          throw new HttpError(
            403,
            "Your account is awaiting coordinator approval. You will be able to sign in once it is approved.",
          );
        const resetAt = new Date(Date.now() + 15 * 60 * 1000);
        const recordFailed = (where: { key: string }, prior: typeof attempt) =>
          db.portalLoginAttempt.upsert({
            where,
            create: { key: where.key, count: 1, resetAt },
            update:
              prior && prior.resetAt > new Date()
                ? { count: { increment: 1 } }
                : { count: 1, resetAt },
          });
        await Promise.all([
          recordFailed({ key }, attempt),
          recordFailed({ key: ipAttemptKey }, ipAttempt),
        ]);
        throw new HttpError(
          401,
          "Check your email and password, or ask your coordinator for access.",
        );
      }
      await db.portalLoginAttempt.deleteMany({ where: { key } });
      // A successful sign-in also clears this IP's failed counter only when
      // no other account is being attacked through it: keep it simple and
      // leave the per-IP window to expire naturally.

      await removeSession();
      await createSession(account.id);
      return Response.json(await accountSnapshot(account));
    }
    if (operation === "demo") {
      if (!demoEnabled())
        throw new HttpError(404, "Demo sign-in is unavailable.");
      const parsed = z
        .object({ userId: z.string().max(150) })
        .strict()
        .safeParse(body);
      if (!parsed.success) throw new HttpError(400, "Choose a sample account.");
      const account = await db.portalAccount.findUnique({
        where: { id: parsed.data.userId },
      });
      if (
        !account ||
        !account.isDemo ||
        account.schoolId !== "practo" ||
        account.status !== "active" ||
        account.mustChangePassword
      )
        throw new HttpError(403, "This sample account is unavailable.");
      await removeSession();
      await createSession(account.id);
      return Response.json(await accountSnapshot(account));
    }
    if (operation === "password") {
      const account = await requireAccount(true);
      const parsed = z
        .object({
          currentPassword: z.string().max(256),
          newPassword: z.string().min(8).max(128).regex(/[A-Z]/).regex(/[0-9]/),
        })
        .strict()
        .safeParse(body);
      if (
        !parsed.success ||
        parsed.data.currentPassword === parsed.data.newPassword
      )
        throw new HttpError(
          400,
          "Use a different password with at least 8 characters, a capital letter and a number.",
        );
      if (
        !(await verifyPassword(
          parsed.data.currentPassword,
          account.passwordHash,
        ))
      )
        throw new HttpError(400, "Your current password is incorrect.");
      const hash = await hashPassword(parsed.data.newPassword);
      await db.$transaction(async (tx) => {
        const school = await tx.portalSchool.update({
          where: { id: account.schoolId },
          data: { revision: { increment: 1 } },
        });
        const live = await tx.portalAccount.findUnique({
          where: { id: account.id },
        });
        if (
          !live ||
          live.status === "disabled" ||
          live.passwordHash !== account.passwordHash
        )
          throw new HttpError(
            409,
            "Account access changed. Sign in again before changing your password.",
          );
        const data = JSON.parse(school.stateJson) as PortalData;
        const profile = [
          ...data.students,
          ...data.supervisors,
          ...data.coordinators,
        ].find((p) => p.id === account.profileId)!;
        profile.mustChangePassword = false;
        profile.accountStatus = "active";
        await tx.portalSchool.update({
          where: { id: school.id },
          data: { stateJson: JSON.stringify(data) },
        });
        await tx.portalAccount.update({
          where: { id: account.id },
          data: {
            passwordHash: hash,
            mustChangePassword: false,
            status: "active",
          },
        });
        await tx.portalSession.deleteMany({ where: { accountId: account.id } });
      }, { maxWait: 2000, timeout: 10000 });
      await createSession(account.id);
      return Response.json(
        await accountSnapshot({
          ...account,
          status: "active",
          mustChangePassword: false,
        }),
      );
    }
    throw new HttpError(404, "Endpoint not found.");
  } catch (error) {
    return failure(error);
  }
}

export async function POST(...args: Parameters<typeof POSTInner>) {
  return withTiming(
    "/api/auth/[operation] POST",
    () => POSTInner(...args),
  );
}
