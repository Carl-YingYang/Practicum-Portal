import { type Evaluation, type Journal, type JournalStatus } from "@/lib/types";
import { legacySummary } from "@/domain/evaluations/sheets";
import type { StoreApi } from "zustand/vanilla";
import { createHelpers } from "../helpers";
import { DomainError } from "@/domain/errors";
import {
  journalForPeriod,
  journalPeriod,
  snapDateToCadence,
  type JournalCadence,
} from "@/domain/journal-period";
import type { AppState } from "../types";
export function createJournalsActions(
  set: StoreApi<AppState>["setState"],
  get: StoreApi<AppState>["getState"],
  uuid: () => string,
): Pick<
  AppState,
  | "createJournal"
  | "updateJournalDraft"
  | "submitJournal"
  | "approveJournal"
  | "rejectJournal"
  | "deleteJournal"
  | "saveEvaluation"
  | "deleteEvaluation"
> {
  /** One journal per student per period, in ANY status. */
  function assertPeriodFree(
    studentId: string,
    date: string,
    cadence: JournalCadence,
    exceptId?: string,
  ) {
    const clash = get()
      .journals.find(
        (j) =>
          j.id !== exceptId &&
          j.studentId === studentId &&
          (() => {
            const a = journalPeriod(date, cadence);
            const b = journalPeriod(j.date, j.cadence ?? cadence);
            return a.start <= b.end && a.end >= b.start;
          })(),
      );
    if (!clash) return;
    const period = journalPeriod(date, cadence);
    if (clash.status === "draft" || clash.status === "rejected")
      throw new DomainError(
        `You already have a ${clash.status} journal for ${period.start} – ${period.end}. Open it from My Journals instead of starting another one.`,
      );
    throw new DomainError(
      `You already have a journal for ${period.start} – ${period.end} (${clash.status}). One journal per ${cadence === "weekly" ? "week" : "period"}.`,
    );
  }
  const { logActivity, genTempPassword } = createHelpers(uuid);
  return {
    createJournal: ({ studentId, date, hours, tasks, learnings, submit }) => {
      const student = get().students.find((st) => st.id === studentId);
      if (student && student.status !== "active")
        throw new DomainError(
          "This internship is finished — journals are read-only.",
        );
      const cadence = (get().schoolIdentity.journalCadence ??
        "weekly") as JournalCadence;
      // Weekly journals are dated Monday — the client picker already snaps;
      // the engine repeats it so a stale client cannot bypass the rule.
      const snapped = snapDateToCadence(date, cadence);
      assertPeriodFree(studentId, snapped, cadence);
      const id = uuid();
      const now = new Date().toISOString();
      const status: JournalStatus = submit ? "pending" : "draft";
      const journal: Journal = {
        id,
        studentId,
        date: snapped,
        hours,
        tasks,
        learnings,
        status,
        submittedAt: submit ? now : null,
        reviewedAt: null,
        createdAt: now,
      };
      set((s) => ({ journals: [journal, ...s.journals] }));
      if (submit) {
        const st = get().students.find((x) => x.id === studentId);
        set((s) => ({
          activity: logActivity(
            s.activity,
            "journal_submitted",
            `${st?.name ?? "A student"} submitted a journal for ${date}`,
            studentId,
          ),
        }));
      }
      return id;
    },
    updateJournalDraft: (id, input) => {
      const current = get().journals.find((j) => j.id === id);
      if (
        current &&
        ["draft", "rejected"].includes(current.status) &&
        typeof input.date === "string" &&
        input.date
      ) {
        const cadence = (current.cadence ??
          get().schoolIdentity.journalCadence ??
          "weekly") as JournalCadence;
        const snapped = snapDateToCadence(input.date, cadence);
        if (snapped !== current.date)
          assertPeriodFree(current.studentId, snapped, cadence, id);
        return set((s) => ({
          journals: s.journals.map((j) =>
            j.id === id && (j.status === "draft" || j.status === "rejected")
              ? { ...j, ...input, date: snapped }
              : j,
          ),
        }));
      }
      return set((s) => ({
        journals: s.journals.map((j) =>
          j.id === id && (j.status === "draft" || j.status === "rejected")
            ? { ...j, ...input }
            : j,
        ),
      }));
    },
    submitJournal: (id) => {
      const existing = get().journals.find((x) => x.id === id);
      if (existing && ["draft", "rejected"].includes(existing.status)) {
        const cadence = (existing.cadence ??
          get().schoolIdentity.journalCadence ??
          "weekly") as JournalCadence;
        const clash = journalForPeriod(
          get().journals,
          existing.studentId,
          existing.date,
          cadence,
          ["pending", "approved"],
        );
        if (clash && clash.id !== id)
          throw new DomainError(
            "You already have a journal for this period. One journal per period.",
          );
      }
      return set((s) => {
        const j = s.journals.find((x) => x.id === id);
        if (!j || !["draft", "rejected"].includes(j.status)) return s;
        const now = new Date().toISOString();
        const st = s.students.find((x) => x.id === j.studentId);
        return {
          journals: s.journals.map((x) =>
            x.id === id ? { ...x, status: "pending", submittedAt: now } : x,
          ),
          activity: logActivity(
            s.activity,
            "journal_submitted",
            `${st?.name ?? "A student"} submitted a journal for ${j.date}`,
            j.studentId,
          ),
        };
      });
    },
    deleteJournal: (id) => {
      const j = get().journals.find((x) => x.id === id);
      if (!j) return;
      if (!["draft", "rejected"].includes(j.status))
        throw new DomainError(
          "Submitted journals cannot be deleted. Ask your supervisor instead.",
        );
      set((s) => ({ journals: s.journals.filter((x) => x.id !== id) }));
    },
    approveJournal: (id) =>
      set((s) => {
        const j = s.journals.find((x) => x.id === id);
        if (!j || j.status !== "pending") return s;
        const now = new Date().toISOString();
        const st = s.students.find((x) => x.id === j.studentId);
        return {
          journals: s.journals.map((x) =>
            x.id === id
              ? {
                  ...x,
                  status: "approved",
                  reviewedAt: now,
                  reviewedBy: s.currentUser?.supervisorId,
                  rejectionReason: undefined,
                }
              : x,
          ),
          activity: logActivity(
            s.activity,
            "journal_approved",
            `${s.currentUser?.name ?? "Supervisor"} approved ${st?.name ?? "student"}'s journal (${j.date})`,
            s.currentUser?.id ?? "",
          ),
        };
      }),
    rejectJournal: (id, reason) =>
      set((s) => {
        const j = s.journals.find((x) => x.id === id);
        if (!j || j.status !== "pending" || !reason.trim()) return s;
        const now = new Date().toISOString();
        const st = s.students.find((x) => x.id === j.studentId);
        return {
          journals: s.journals.map((x) =>
            x.id === id
              ? {
                  ...x,
                  status: "rejected",
                  rejectionReason: reason,
                  reviewedAt: now,
                  reviewedBy: s.currentUser?.supervisorId,
                }
              : x,
          ),
          activity: logActivity(
            s.activity,
            "journal_rejected",
            `${s.currentUser?.name ?? "Supervisor"} rejected ${st?.name ?? "student"}'s journal (${j.date})`,
            s.currentUser?.id ?? "",
          ),
        };
      }),
    saveEvaluation: (input) => {
      const id = input.id ?? uuid();
      const now = new Date().toISOString();
      set((s) => {
        const existing = s.evaluations.find((e) => e.id === id);
        if (existing?.status === "submitted") return s;
        const st = s.students.find((x) => x.id === input.studentId);
        if (
          !st ||
          st.supervisorId !== input.supervisorId ||
          s.currentUser?.supervisorId !== input.supervisorId
        )
          return s;
        let summary = {
          qualityOfWork: input.qualityOfWork,
          jobKnowledge: input.jobKnowledge,
          dependability: input.dependability,
        };
        if (input.sheetId) {
          const sheet = s.evaluationSheets?.find(
            (candidate) => candidate.id === input.sheetId,
          );
          if (!sheet) return s;
          const scores = input.scores ?? {};
          const complete = sheet.criteria.every(
            (criterion) =>
              Number.isFinite(scores[criterion.id]) &&
              scores[criterion.id] >= (sheet.mode === "weighted" ? 0 : 1) &&
              scores[criterion.id] <= criterion.max,
          );
          if (input.submit && !complete) return s;
          summary = legacySummary(sheet, scores);
        } else if (
          input.submit &&
          ![summary.qualityOfWork, summary.jobKnowledge, summary.dependability].every(
            (v) => Number.isInteger(v) && v >= 1 && v <= 5,
          )
        )
          return s;
        const record: Evaluation = {
          id,
          studentId: input.studentId,
          supervisorId: input.supervisorId,
          term: input.term,
          ...(input.sheetId ? { sheetId: input.sheetId } : {}),
          ...(input.scores ? { scores: input.scores } : {}),
          ...(input.comments ? { comments: input.comments } : {}),
          qualityOfWork: summary.qualityOfWork,
          jobKnowledge: summary.jobKnowledge,
          dependability: summary.dependability,
          strengths: input.strengths,
          weaknesses: input.weaknesses,
          recommendations: input.recommendations,
          status: input.submit ? "submitted" : "draft",
          submittedAt: input.submit ? now : (existing?.submittedAt ?? null),
          createdAt: existing?.createdAt ?? now,
        };
        const evaluations = existing
          ? s.evaluations.map((e) => (e.id === id ? record : e))
          : [record, ...s.evaluations];
        const activity = input.submit
          ? logActivity(
              s.activity,
              "evaluation_submitted",
              `${s.currentUser?.name ?? "Supervisor"} submitted an evaluation for ${st?.name ?? "student"}`,
              s.currentUser?.id ?? "",
            )
          : s.activity;
        return { evaluations, activity };
      });
      return id;
    },
    deleteEvaluation: (id) =>
      set((s) => ({
        evaluations: s.evaluations.filter((e) => e.id !== id),
      })),
  };
}
