import { Prisma } from "@prisma/client";
import { db } from "@/server/database";
import type { Journal, TimeLog } from "@/lib/types";

/** PART 4 — row boundary for time logs and journals.
 * These records live in their own indexed tables so two students saving
 * never wait on the school-wide JSON lock. The school JSON keeps its
 * historical copies; reads overlay table rows on top (same ids), and the
 * old JSON is only cleaned up after the owner confirms the cutover. */

type Transaction = Prisma.TransactionClient;

function safeArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function decodeTimeLog(row: {
  id: string;
  userId: string;
  role: string;
  clockInAt: string;
  clockOutAt: string | null;
  durationMs: number | null;
  note: string | null;
  createdAt: string;
  correctionsJson: string;
}): TimeLog {
  return {
    id: row.id,
    userId: row.userId,
    role: row.role as TimeLog["role"],
    clockInAt: row.clockInAt,
    clockOutAt: row.clockOutAt,
    durationMs: row.durationMs,
    note: row.note ?? undefined,
    createdAt: row.createdAt,
    corrections: safeArray(JSON.parse(row.correctionsJson || "[]")),
  };
}

export function decodeJournal(row: {
  id: string;
  studentId: string;
  cadence: string | null;
  date: string;
  hours: number;
  tasks: string;
  learnings: string;
  status: string;
  rejectionReason: string | null;
  reviewedBy: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  docUrl: string | null;
}): Journal {
  return {
    id: row.id,
    studentId: row.studentId,
    cadence: (row.cadence as Journal["cadence"]) ?? undefined,
    date: row.date,
    hours: row.hours,
    tasks: row.tasks,
    learnings: row.learnings,
    status: row.status as Journal["status"],
    rejectionReason: row.rejectionReason ?? undefined,
    reviewedBy: row.reviewedBy ?? undefined,
    submittedAt: row.submittedAt,
    reviewedAt: row.reviewedAt,
    createdAt: row.createdAt,
    docUrl: row.docUrl ?? undefined,
  };
}

export async function loadTimeLogs(
  schoolId: string,
  tx?: Transaction,
): Promise<TimeLog[]> {
  const rows = await (tx ?? db).portalTimeLogRow.findMany({
    where: { schoolId },
  });
  return rows.map(decodeTimeLog);
}

export async function loadJournals(
  schoolId: string,
  tx?: Transaction,
): Promise<Journal[]> {
  const rows = await (tx ?? db).portalJournalRow.findMany({
    where: { schoolId },
  });
  return rows.map(decodeJournal);
}

/** Overlay: table rows win over the JSON copies (same ids), JSON keeps any
 * not-yet-backfilled history. */
export function overlayTimeLogs(
  base: TimeLog[],
  rows: TimeLog[],
): TimeLog[] {
  const byId = new Map(base.map((row) => [row.id, row]));
  for (const row of rows) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) =>
    a.clockInAt < b.clockInAt ? -1 : 1,
  );
}

export function overlayJournals(base: Journal[], rows: Journal[]): Journal[] {
  const byId = new Map(base.map((row) => [row.id, row]));
  for (const row of rows) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : 1,
  );
}

/** Persist the difference between the pre- and post-action rows. */
export async function persistTimeLogDiff(
  schoolId: string,
  before: Map<string, TimeLog>,
  after: TimeLog[],
) {
  const afterIds = new Set(after.map((row) => row.id));
  for (const row of after) {
    const old = before.get(row.id);
    if (old && JSON.stringify(old) === JSON.stringify(row)) continue;
    await db.portalTimeLogRow.upsert({
      where: { id: row.id },
      create: {
        id: row.id,
        schoolId,
        userId: row.userId,
        role: row.role,
        clockInAt: row.clockInAt,
        clockOutAt: row.clockOutAt ?? null,
        durationMs: row.durationMs ?? null,
        note: row.note ?? null,
        createdAt: row.createdAt,
        correctionsJson: JSON.stringify(row.corrections ?? []),
      },
      update: {
        userId: row.userId,
        role: row.role,
        clockInAt: row.clockInAt,
        clockOutAt: row.clockOutAt ?? null,
        durationMs: row.durationMs ?? null,
        note: row.note ?? null,
        correctionsJson: JSON.stringify(row.corrections ?? []),
      },
    });
  }
  for (const id of before.keys())
    if (!afterIds.has(id)) await db.portalTimeLogRow.deleteMany({ where: { id } });
}

export async function persistJournalDiff(
  schoolId: string,
  before: Map<string, Journal>,
  after: Journal[],
) {
  const afterIds = new Set(after.map((row) => row.id));
  for (const row of after) {
    const old = before.get(row.id);
    if (old && JSON.stringify(old) === JSON.stringify(row)) continue;
    await db.portalJournalRow.upsert({
      where: { id: row.id },
      create: {
        id: row.id,
        schoolId,
        studentId: row.studentId,
        cadence: row.cadence ?? null,
        date: row.date,
        hours: row.hours,
        tasks: row.tasks,
        learnings: row.learnings,
        status: row.status,
        rejectionReason: row.rejectionReason ?? null,
        reviewedBy: row.reviewedBy ?? null,
        submittedAt: row.submittedAt ?? null,
        reviewedAt: row.reviewedAt ?? null,
        createdAt: row.createdAt,
        docUrl: row.docUrl ?? null,
      },
      update: {
        cadence: row.cadence ?? null,
        date: row.date,
        hours: row.hours,
        tasks: row.tasks,
        learnings: row.learnings,
        status: row.status,
        rejectionReason: row.rejectionReason ?? null,
        reviewedBy: row.reviewedBy ?? null,
        submittedAt: row.submittedAt ?? null,
        reviewedAt: row.reviewedAt ?? null,
        docUrl: row.docUrl ?? null,
      },
    });
  }
  for (const id of before.keys())
    if (!afterIds.has(id)) await db.portalJournalRow.deleteMany({ where: { id } });
}

/** One-time additive backfill: copy a school's JSON history into the tables.
 * Idempotent (upserts by id); the JSON is NEVER modified or cleared here. */
export async function backfillTimeJournals(schoolId: string) {
  const school = await db.portalSchool.findUnique({
    where: { id: schoolId },
    select: { stateJson: true },
  });
  if (!school) throw new Error("School not found.");
  const data = JSON.parse(school.stateJson) as {
    timeLogs?: TimeLog[];
    journals?: Journal[];
  };
  const jsonLogs = safeArray<TimeLog>(data.timeLogs);
  const jsonJournals = safeArray<Journal>(data.journals);
  for (const row of jsonLogs) {
    await db.portalTimeLogRow.upsert({
      where: { id: row.id },
      create: {
        id: row.id,
        schoolId,
        userId: row.userId,
        role: row.role,
        clockInAt: row.clockInAt,
        clockOutAt: row.clockOutAt ?? null,
        durationMs: row.durationMs ?? null,
        note: row.note ?? null,
        createdAt: row.createdAt,
        correctionsJson: JSON.stringify(row.corrections ?? []),
      },
      update: {
        clockOutAt: row.clockOutAt ?? null,
        durationMs: row.durationMs ?? null,
        note: row.note ?? null,
        correctionsJson: JSON.stringify(row.corrections ?? []),
      },
    });
  }
  for (const row of jsonJournals) {
    await db.portalJournalRow.upsert({
      where: { id: row.id },
      create: {
        id: row.id,
        schoolId,
        studentId: row.studentId,
        cadence: row.cadence ?? null,
        date: row.date,
        hours: row.hours,
        tasks: row.tasks,
        learnings: row.learnings,
        status: row.status,
        rejectionReason: row.rejectionReason ?? null,
        reviewedBy: row.reviewedBy ?? null,
        submittedAt: row.submittedAt ?? null,
        reviewedAt: row.reviewedAt ?? null,
        createdAt: row.createdAt,
        docUrl: row.docUrl ?? null,
      },
      update: {
        status: row.status,
        rejectionReason: row.rejectionReason ?? null,
        reviewedBy: row.reviewedBy ?? null,
        submittedAt: row.submittedAt ?? null,
        reviewedAt: row.reviewedAt ?? null,
        docUrl: row.docUrl ?? null,
      },
    });
  }
  const tableLogs = await db.portalTimeLogRow.count({ where: { schoolId } });
  const tableJournals = await db.portalJournalRow.count({ where: { schoolId } });
  const verified =
    tableLogs >= jsonLogs.length && tableJournals >= jsonJournals.length;
  return {
    jsonTimeLogs: jsonLogs.length,
    jsonJournals: jsonJournals.length,
    tableTimeLogs: tableLogs,
    tableJournals,
    verified,
  };
}
