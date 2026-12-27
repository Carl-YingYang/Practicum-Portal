import { requireAccount, failure } from "@/server/security";
import { backfillTimeJournals } from "@/server/persistence/time-journal-rows";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PART 4 — one-time ADDITIVE backfill: copies the school's time logs and
 * journals from the aggregate JSON into their own indexed tables. The JSON
 * is never modified or cleared; counts are verified and reported. Safe to
 * run again (idempotent upserts by id). */
export async function POST(request: Request) {
  try {
    const account = await requireAccount();
    if (account.role !== "coordinator")
      throw Object.assign(new Error("Only the coordinator can run the backfill."), {
        status: 403,
      });
    const report = await backfillTimeJournals(account.schoolId);
    return Response.json({ ok: true, report });
  } catch (e) {
    return failure(e);
  }
}
