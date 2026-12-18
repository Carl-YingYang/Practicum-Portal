import {
  defaultSchoolIdentity,
  activityLog as seedActivity,
  companies as seedCompanies,
  coordinators as seedCoordinators,
  evaluations as seedEvaluations,
  formAssignments as seedFormAssignments,
  formDocuments as seedFormDocuments,
  formSubmissions as seedFormSubmissions,
  journals as seedJournals,
  students as seedStudents,
  supervisors as seedSupervisors,
  timeLogs as seedTimeLogs,
} from "@/lib/mock-data";
import { recalculateHours } from "@/lib/prototype";
import type { StoreApi } from "zustand/vanilla";
import { createHelpers } from "../helpers";
import type { AppState } from "../types";
export function createSettingsActions(
  set: StoreApi<AppState>["setState"],
  get: StoreApi<AppState>["getState"],
  uuid: () => string,
): Pick<
  AppState,
  | "hydratePrototype"
  | "resetPrototype"
  | "setToolsConfig"
  | "hydrateToolsConfig"
  | "updateSchoolIdentity"
  | "resetSchoolIdentity"
  | "hydrateSchoolIdentity"
  | "setSchoolBranding"
  | "getSchool"
  | "hydrateSchools"
> {
  const { logActivity, genTempPassword, buildDefaultBlock } =
    createHelpers(uuid);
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
        formDocuments: seedFormDocuments,
        formAssignments: seedFormAssignments,
        formSubmissions: seedFormSubmissions,
        currentUser: null,
        view: "login",
        viewParams: {},
        history: [],
      });
    },
    setToolsConfig: (input) => {
      set((s) => {
        const next = { ...s.toolsConfig, ...input };
        return { toolsConfig: next };
      });
    },
    hydrateToolsConfig: () => {},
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
    setSchoolBranding: (schoolId, patch) => {
      set((s) => ({
        schools: s.schools.map((sch) =>
          sch.id === schoolId ? { ...sch, ...patch } : sch,
        ),
      }));
    },
    getSchool: (schoolId) => {
      const found = get().schools.find((s) => s.id === schoolId);
      return (
        found ?? get().schools.find((s) => s.isDefault) ?? get().schools[0]
      );
    },
    hydrateSchools: () => {},
  };
}
