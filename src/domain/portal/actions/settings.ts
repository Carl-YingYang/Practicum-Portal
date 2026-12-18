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
  | "setSchoolBranding"
  | "getSchool"
  | "hydrateSchools"
  | "updateReportFormat"
  | "updateEvaluationSheets"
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
    updateReportFormat: (input) => {
      set((s) => {
        const current = s.reportFormat;
        const sections = input.sections
          ? input.sections.map((section, index) => ({
              ...section,
              order: index,
            }))
          : current.sections;
        const titles = new Set(
          sections.map((section) => section.title.trim().toLowerCase()),
        );
        if (titles.size !== sections.length)
          throw new DomainError("Section titles must be unique.");
        if (sections.some((section) => !section.title.trim()))
          throw new DomainError("Every section needs a title.");
        if (sections.filter((section) => section.included).length < 3)
          throw new DomainError("Include at least three report sections.");
        const next = {
          ...current,
          ...input,
          sections,
          cover: { ...current.cover, ...(input.cover ?? {}) },
          layout: { ...current.layout, ...(input.layout ?? {}) },
          headerLogoLeftAssetId:
            input.headerLogoLeftAssetId === undefined
              ? current.headerLogoLeftAssetId
              : (input.headerLogoLeftAssetId ?? undefined),
          headerLogoRightAssetId:
            input.headerLogoRightAssetId === undefined
              ? current.headerLogoRightAssetId
              : (input.headerLogoRightAssetId ?? undefined),
          version: current.version + 1,
        };
        return { reportFormat: next };
      });
    },
  };
}
