import { withSchoolWrite } from "@/server/persistence/write-queue";
import {
  decodeSchoolState,
  writeSchoolState,
} from "@/server/persistence/school-state";
import type { Prisma, PortalAccount } from "@prisma/client";
import { db } from "./database";
import { HttpError, hashPassword } from "./security";
import { DomainError } from "@/domain/errors";
import { createPortalStore } from "@/domain/portal/engine";
import {
  snapshot,
  withoutCredentials,
  type PortalData,
} from "@/domain/portal/snapshot";
import { accountUsers, recalculateHours } from "@/lib/prototype";
import { authorizeCommand, commandSchema, scopedData } from "./permissions";
import {
  loadJournals,
  loadTimeLogs,
  overlayJournals,
  overlayTimeLogs,
  persistJournalDiff,
  persistTimeLogDiff,
} from "./persistence/time-journal-rows";
import { randomUUID } from "node:crypto";
import type { User } from "@/lib/types";
type Transaction = Prisma.TransactionClient;
export function actorFor(data: PortalData, account: PortalAccount): User {
  const actor = accountUsers(data).find(
    (u) =>
      (u.studentId ?? u.supervisorId ?? u.coordinatorId) ===
        account.profileId && u.role === account.role,
  );
  if (!actor || actor.accountStatus === "disabled")
    throw new HttpError(401, "This account is unavailable.");
  return {
    ...actor,
    id: account.id,
    mustChangePassword: account.mustChangePassword,
    accountStatus: account.status as User["accountStatus"],
  };
}

/** Actions whose records live in their own tables (PART 4): they run
 * WITHOUT the school-wide JSON lock. */
const TIME_JOURNAL_ACTIONS = new Set([
  "clockIn",
  "clockOut",
  "deleteTimeLog",
  "requestTimeCorrection",
  "reviewTimeCorrection",
  "createJournal",
  "updateJournalDraft",
  "submitJournal",
  "approveJournal",
  "rejectJournal",
]);

/** Per-user write lock: same as withSchoolWrite but keyed by the actor's
 * profile id, so a double clock-in serializes for THAT user only while
 * other students keep saving in parallel. */
const userWrites = new Map<string, Promise<void>>();
async function withUserWrite<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = userWrites.get(key) ?? Promise.resolve();
  let release!: () => void;
  const tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  userWrites.set(key, tail);
  await previous;
  try {
    return await work();
  } finally {
    release();
    if (userWrites.get(key) === tail) userWrites.delete(key);
  }
}

/** Lock-free write path for time logs and journals: validate, run the
 * domain action on the merged state, persist only the changed rows. */
async function withTimeJournalWrite(
  account: PortalAccount,
  command: {
    action: string;
    args: unknown[];
    ids: string[];
    requestId: string;
  },
) {
  const keyAccount = account;
  try {
    return await withTimeJournalWriteInner(keyAccount, command);
  } catch (error) {
    if (!(error instanceof HttpError))
      console.error(
        "[FastPath] failed:",
        error instanceof Error ? error.stack : error,
      );
    throw error;
  }
}

async function withTimeJournalWriteInner(
  account: PortalAccount,
  command: {
    action: string;
    args: unknown[];
    ids: string[];
    requestId: string;
  },
) {
  const liveAccount = await db.portalAccount.findUnique({
    where: { id: account.id },
  });
  if (
    !liveAccount ||
    liveAccount.status === "disabled" ||
    liveAccount.mustChangePassword
  )
    throw new HttpError(403, "This account cannot change records.");
  if (
    await db.portalReceipt.findUnique({
      where: {
        accountId_requestId: {
          accountId: account.id,
          requestId: command.requestId,
        },
      },
    })
  ) {
    // Same request already saved — the caller retried; do not double-write.
    return snapshotOrForbidden(liveAccount);
  }
  const school = await db.portalSchool.findUnique({
    where: { id: account.schoolId },
  });
  if (!school)
    throw new HttpError(503, "Run database setup before opening the portal.");
  const data = decodeSchoolState(school.stateJson);
  const [tableLogs, tableJournals] = await Promise.all([
    loadTimeLogs(account.schoolId),
    loadJournals(account.schoolId),
  ]);
  data.timeLogs = overlayTimeLogs(data.timeLogs ?? [], tableLogs);
  data.journals = overlayJournals(data.journals ?? [], tableJournals);
  const actor = actorFor(data, account);
  // Server-side permissions stay authoritative on the fast path too.
  authorizeCommand(
    command as unknown as Parameters<typeof authorizeCommand>[0],
    data,
    actor,
  );
  return withUserWrite(
    `${account.schoolId}:${actor.studentId ?? actor.supervisorId ?? actor.coordinatorId}`,
    async () => {
  // Re-read the tables inside the per-user lock so two rapid actions by the
  // SAME user (a double clock-in click) stay idempotent.
  const [lockedLogs, lockedJournals] = await Promise.all([
    loadTimeLogs(account.schoolId),
    loadJournals(account.schoolId),
  ]);
  data.timeLogs = overlayTimeLogs(data.timeLogs ?? [], lockedLogs);
  data.journals = overlayJournals(data.journals ?? [], lockedJournals);
  const beforeLogs = new Map(data.timeLogs.map((row) => [row.id, row]));
  const beforeJournals = new Map(data.journals.map((row) => [row.id, row]));
  let idIndex = 0;
  const store = createPortalStore(() => command.ids[idIndex++] ?? randomUUID());
  store.setState({ ...data, currentUser: actor });
  const action = store.getState()[command.action] as (
    ...args: unknown[]
  ) => unknown;
  try {
    action(...command.args);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof DomainError) throw new HttpError(409, error.message);
    throw error;
  }
  const next = snapshot(store.getState());
  // A cadence is captured at creation, same as the aggregate path.
  if (command.action === "createJournal")
    for (const journal of next.journals)
      if (!data.journals.some((j) => j.id === journal.id))
        journal.cadence = data.schoolIdentity.journalCadence ?? "weekly";
  await persistTimeLogDiff(account.schoolId, beforeLogs, next.timeLogs);
  await persistJournalDiff(account.schoolId, beforeJournals, next.journals);
  await db.portalReceipt.create({
    data: { accountId: account.id, requestId: command.requestId },
  });
  return snapshotOrForbidden(
    await db.portalAccount.findUnique({ where: { id: account.id } }),
  );
    },
  );
}


async function snapshotOrForbidden(
  account: PortalAccount | null,
): Promise<ReturnType<typeof accountSnapshot>> {
  if (!account)
    throw new HttpError(403, "This account cannot change records.");
  return accountSnapshot(account);
}

export async function accountSnapshot(account: PortalAccount) {
  const school = await db.portalSchool.findUnique({
    where: { id: account.schoolId },
  });
  if (!school)
    throw new HttpError(503, "Run database setup before opening the portal.");
  const data = withoutCredentials(decodeSchoolState(school.stateJson)),
    actor = actorFor(data, account);
  // PART 4: time logs and journals live in their own tables; overlay the
  // table rows (authoritative for new writes) on the JSON history and
  // recalculate internship hours so dashboards stay correct without a
  // school-wide JSON write on every clock-in.
  const [tableLogs, tableJournals] = await Promise.all([
    loadTimeLogs(account.schoolId),
    loadJournals(account.schoolId),
  ]);
  data.timeLogs = overlayTimeLogs(data.timeLogs ?? [], tableLogs);
  data.journals = overlayJournals(data.journals ?? [], tableJournals);
  data.students = recalculateHours(data.students, data.timeLogs);
  return {
    data: scopedData(data, actor),
    currentUser: actor,
    revision: school.revision,
  };
}
export async function syncAccounts(
  tx: Transaction,
  data: PortalData,
  schoolId: string,
  /** Pre-command snapshot of the same school. When provided, an account's
   * fields are written ONLY if the command actually changed the profile —
   * a stale or untouched profile can never revert an account row. */
  prev?: PortalData,
) {
  const users = accountUsers(data);
  const accounts = new Map(
    (await tx.portalAccount.findMany({ where: { schoolId } })).map(
      (account) => [`${account.role}:${account.profileId}`, account],
    ),
  );
  const profiles = new Map(
    [...data.students, ...data.supervisors, ...data.coordinators].map(
      (profile) => [profile.id, profile],
    ),
  );
  const prevProfiles = new Map(
    prev
      ? [...prev.students, ...prev.supervisors, ...prev.coordinators].map(
          (profile) => [profile.id, profile],
        )
      : [],
  );
  for (const user of users) {
    const profileId = (user.studentId ??
      user.supervisorId ??
      user.coordinatorId)!;
    const profile = profiles.get(profileId)!;
    const existing = accounts.get(`${user.role}:${profileId}`);
    const fields = {
      email: user.email.trim().toLowerCase(),
      status: user.accountStatus ?? "active",
      mustChangePassword: user.mustChangePassword ?? false,
    };
    // Skip when this command did not change the profile: comparing against
    // the pre-command snapshot prevents an untouched (or stale) profile from
    // overwriting server-managed account state such as an activated password.
    const before = prevProfiles.get(profileId);
    if (
      existing &&
      before &&
      before.email.trim().toLowerCase() === fields.email &&
      (before.accountStatus ?? "active") === fields.status &&
      (before.mustChangePassword ?? false) === fields.mustChangePassword &&
      !profile.password
    )
      continue;
    if (!existing && !profile.password)
      throw new HttpError(
        400,
        "Account creation requires a temporary password.",
      );
    if (
      existing &&
      !profile.password &&
      existing.email === fields.email &&
      existing.status === fields.status &&
      existing.mustChangePassword === fields.mustChangePassword
    )
      continue;
    const passwordHash = profile.password
      ? await hashPassword(profile.password)
      : existing!.passwordHash;
    if (existing) {
      await tx.portalAccount.update({
        where: { id: existing.id },
        data: { ...fields, passwordHash },
      });
      if (profile.password || fields.status === "disabled")
        await tx.portalSession.deleteMany({
          where: { accountId: existing.id },
        });
    } else
      await tx.portalAccount.create({
        data: {
          id: user.id,
          schoolId,
          profileId,
          role: user.role,
          ...fields,
          passwordHash,
        },
      });
  }
}
export interface RegistrationPatch {
  email: string;
  passwordHash: string;
  status: string;
}

/**
 * Run a whitelisted portal command on behalf of the school itself — used by
 * public self-registration. Shares the same transaction shell, school lock
 * and permission gate as session commands, but is not bound to a signed-in
 * account: the actor is constructed server-side and the client can never
 * choose which command runs.
 */
export async function executeSystemCommand(
  schoolId: string,
  actor: User,
  body: unknown,
  patch?: RegistrationPatch,
) {
  const parsed = commandSchema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, "Invalid portal command.");
  const command = parsed.data;
  let outcome: unknown = undefined;
  await withSchoolWrite(schoolId, () =>
    db.$transaction(
      async (tx) => {
        const school = await tx.portalSchool.update({
          where: { id: schoolId },
          data: { revision: { increment: 1 } },
        });
        const data = decodeSchoolState(school.stateJson);
        authorizeCommand(command, data, actor);
        const existingIds = new Set(
          Object.values(data).flatMap((value) =>
            Array.isArray(value) ? value.map((row) => row.id) : [],
          ),
        );
        if (
          command.ids.some((id) => existingIds.has(id)) ||
          new Set(command.ids).size !== command.ids.length
        )
          throw new HttpError(400, "Generated IDs must be unique.");
        let idIndex = 0;
        const store = createPortalStore(
          () => command.ids[idIndex++] ?? randomUUID(),
        );
        store.setState({ ...data, currentUser: actor });
        const action = store.getState()[command.action] as (
          ...args: unknown[]
        ) => unknown;
        try {
          outcome = action(...command.args);
        } catch (error) {
          if (error instanceof HttpError) throw error;
          if (error instanceof DomainError)
            throw new HttpError(409, error.message);
          console.error(
            "[Portal] registration command failed:",
            command.action,
            error instanceof Error ? error.stack : error,
          );
          throw new HttpError(
            500,
            "This change could not be applied. Please try again.",
          );
        }
        const next = snapshot(store.getState());
        next.students = recalculateHours(next.students, next.timeLogs);
        // Accounts are created from the profiles first (syncAccounts needs
        // the provisioning temp password), then the registered person's own
        // password replaces it and the profile is aligned so no invitation
        // or forced change remains anywhere.
        await syncAccounts(tx, next, schoolId, data);
        if (patch) {
          for (const record of [
            ...next.students,
            ...next.supervisors,
            ...next.coordinators,
          ] as { email?: string }[]) {
            if (record.email?.trim().toLowerCase() === patch.email) {
              (record as unknown as {
                accountStatus?: string;
                mustChangePassword?: boolean;
                password?: string;
              }).accountStatus = patch.status;
              (record as unknown as { mustChangePassword?: boolean })
                .mustChangePassword = false;
              delete (record as unknown as { password?: string }).password;
            }
          }
          await tx.portalAccount.updateMany({
            where: { email: patch.email, schoolId },
            data: {
              passwordHash: patch.passwordHash,
              status: patch.status,
              mustChangePassword: false,
            },
          });
        }
        await writeSchoolState(tx, schoolId, school.revision, next);
      },
      { maxWait: 10000, timeout: 20000 },
    ),
  );
  return outcome;
}

export async function executeCommand(account: PortalAccount, body: unknown) {
  const parsed = commandSchema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, "Invalid portal command.");
  const command = parsed.data;
  // PART 4 fast path: time logs and journals live in their own indexed
  // tables, so these actions never take the school-wide JSON lock — two
  // students clocking in or saving never wait for each other. Every other
  // command keeps the serialized aggregate path below.
  if (TIME_JOURNAL_ACTIONS.has(command.action))
    return withTimeJournalWrite(account, command);
  await withSchoolWrite(account.schoolId, () =>
    db.$transaction(
      async (tx) => {
        // Take the school row lock (revision bump) before reading the aggregate.
        // Concurrent commands serialize, so clock-in and read/modify/write cannot lose data.
        const school = await tx.portalSchool.update({
          where: { id: account.schoolId },
          data: { revision: { increment: 1 } },
        });
        const liveAccount = await tx.portalAccount.findUnique({
          where: { id: account.id },
        });
        if (
          !liveAccount ||
          liveAccount.status === "disabled" ||
          liveAccount.mustChangePassword
        )
          throw new HttpError(403, "This account cannot change records.");
        if (
          await tx.portalReceipt.findUnique({
            where: {
              accountId_requestId: {
                accountId: account.id,
                requestId: command.requestId,
              },
            },
          })
        )
          return;
        const data = decodeSchoolState(school.stateJson);
        const actor = actorFor(data, liveAccount);
        authorizeCommand(command, data, actor);
        const existingIds = new Set(
          Object.values(data).flatMap((value) =>
            Array.isArray(value) ? value.map((row) => row.id) : [],
          ),
        );
        if (
          command.ids.some((id) => existingIds.has(id)) ||
          new Set(command.ids).size !== command.ids.length
        )
          throw new HttpError(400, "Generated IDs must be unique.");
        let idIndex = 0;
        const store = createPortalStore(
          () => command.ids[idIndex++] ?? randomUUID(),
        );
        store.setState({ ...data, currentUser: actor });
        const action = store.getState()[command.action] as (
          ...args: unknown[]
        ) => unknown;
        try {
          action(...command.args);
        } catch (error) {
          if (error instanceof HttpError) throw error;
          if (error instanceof DomainError)
            throw new HttpError(409, error.message);
          console.error(
            "[Portal] command failed:",
            command.action,
            error instanceof Error ? error.stack : error,
          );
          throw new HttpError(
            500,
            "This change could not be applied. Please try again.",
          );
        }
        const next = snapshot(store.getState());
        // A cadence is captured at creation; preference changes do not rewrite
        // previous reporting periods.
        if (command.action === "createJournal")
          for (const journal of next.journals)
            if (!data.journals.some((j) => j.id === journal.id))
              journal.cadence = data.schoolIdentity.journalCadence ?? "weekly";
        next.students = recalculateHours(next.students, next.timeLogs);
        await syncAccounts(tx, next, account.schoolId, data);
        await writeSchoolState(tx, school.id, school.revision, next);
        await tx.portalReceipt.create({
          data: { accountId: account.id, requestId: command.requestId },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    ),
  );
  const live = await db.portalAccount.findUnique({ where: { id: account.id } });
  return accountSnapshot(live!);
}
