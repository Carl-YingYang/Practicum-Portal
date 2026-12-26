import {
  defaultSchoolIdentity,
  activityLog as seedActivity,
  companies as seedCompanies,
  coordinators as seedCoordinators,
  evaluations as seedEvaluations,
  journals as seedJournals,
  students as seedStudents,
  supervisors as seedSupervisors,
  timeLogs as seedTimeLogs,
} from "@/lib/mock-data";
import { recalculateHours } from "@/lib/prototype";
import type { StoreApi } from "zustand/vanilla";
import { createHelpers } from "../helpers";
import { DomainError } from "@/domain/errors";
import { sheetErrors } from "@/domain/evaluations/sheets";
import type { AppState } from "../types";
export function createSettingsActions(
  set: StoreApi<AppState>["setState"],
  get: StoreApi<AppState>["getState"],
  uuid: () => string,
): Pick<
  AppState,
  | "hydratePrototype"
  | "resetPrototype"
  | "updateSchoolIdentity"
  | "resetSchoolIdentity"
  | "hydrateSchoolIdentity"
  | "getSchool"
  | "hydrateSchools"
  | "updateEvaluationSheets"
> {
  const { logActivity, genTempPassword } = createHelpers(uuid);
  return {
    hydratePrototype: async () => {
      set({ hasHydrated: true });
    },
    resetPrototype: () => {
      set({
        companies: seedCompanies,
        supervisors: seedSupervisors,
        students: recalculateHours(seedStudents, seedTimeLogs),
        coordinators: seedCoordinators,
        evaluations: seedEvaluations,
        journals: seedJournals,
        timeLogs: seedTimeLogs,
        activity: seedActivity,
        currentUser: null,
        view: "login",
        viewParams: {},
        history: [],
      });
    },
    updateSchoolIdentity: (input) => {
      set((s) => {
        const next = { ...s.schoolIdentity, ...input };
        return { schoolIdentity: next };
      });
    },
    resetSchoolIdentity: () => {
      set({ schoolIdentity: defaultSchoolIdentity });
    },
    hydrateSchoolIdentity: () => {},
    getSchool: (schoolId) => {
      const found = get().schools.find((s) => s.id === schoolId);
      return (
        found ?? get().schools.find((s) => s.isDefault) ?? get().schools[0]
      );
    },
    hydrateSchools: () => {},
    updateEvaluationSheets: (sheets) => {
      set((s) => {
        for (const sheet of sheets) {
          const errors = sheetErrors(sheet);
          if (errors.length) throw new DomainError(errors[0]);
        }
        if (new Set(sheets.map((sheet) => sheet.id)).size !== sheets.length)
          throw new DomainError("Sheet identifiers must be unique.");
        return { evaluationSheets: sheets };
      });
    },
  };
}
