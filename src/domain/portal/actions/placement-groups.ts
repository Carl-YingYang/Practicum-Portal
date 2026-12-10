import { DomainError } from "@/domain/errors";
import type { PlacementGroup, SharedProject } from "@/lib/types";
import type { StoreApi } from "zustand/vanilla";
import type { AppState } from "../types";

export function createPlacementGroupActions(
  set: StoreApi<AppState>["setState"],
  get: StoreApi<AppState>["getState"],
  uuid: () => string,
): Pick<
  AppState,
  | "createPlacementGroup"
  | "updatePlacementGroup"
  | "deletePlacementGroup"
  | "saveSharedProject"
  | "deleteSharedProject"
> {
  function requireCompany(companyId: string) {
    if (!get().companies.some((c) => c.id === companyId))
      throw new DomainError("Choose a valid host organization.");
  }
  function requireMembers(studentIds: string[], supervisorIds: string[]) {
    const students = new Set(get().students.map((s) => s.id));
    for (const id of studentIds)
      if (!students.has(id))
        throw new DomainError("A placement student is not in this school.");
    const supervisors = new Set(get().supervisors.map((s) => s.id));
    for (const id of supervisorIds)
      if (!supervisors.has(id))
        throw new DomainError("A placement supervisor is not in this school.");
  }
  return {
    createPlacementGroup: (input) => {
      const name = input.name.trim();
      if (!name) throw new DomainError("Give the placement group a name.");
      requireCompany(input.companyId);
      requireMembers(input.studentIds, input.supervisorIds);
      const id = uuid();
      const group: PlacementGroup = {
        id,
        name,
        companyId: input.companyId,
        supervisorIds: [...new Set(input.supervisorIds)],
        studentIds: [...new Set(input.studentIds)],
        cycle: input.cycle?.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      set((s) => ({ placementGroups: [...s.placementGroups, group] }));
      return id;
    },
    updatePlacementGroup: (id, patch) => {
      const existing = get().placementGroups.find((g) => g.id === id);
      if (!existing) throw new DomainError("Placement group not found.");
      if (patch.companyId) requireCompany(patch.companyId);
      const studentIds = patch.studentIds ?? existing.studentIds;
      const supervisorIds = patch.supervisorIds ?? existing.supervisorIds;
      requireMembers(studentIds, supervisorIds);
      set((s) => ({
        placementGroups: s.placementGroups.map((g) =>
          g.id === id
            ? {
                ...g,
                ...patch,
                name: patch.name?.trim() || g.name,
                cycle: patch.cycle?.trim() || g.cycle,
                studentIds: [...new Set(studentIds)],
                supervisorIds: [...new Set(supervisorIds)],
              }
            : g,
        ),
      }));
    },
    deletePlacementGroup: (id) =>
      set((s) => ({
        placementGroups: s.placementGroups.filter((g) => g.id !== id),
        sharedProjects: s.sharedProjects.filter((p) => p.groupId !== id),
      })),
    saveSharedProject: (input) => {
      const group = get().placementGroups.find((g) => g.id === input.groupId);
      if (!group) throw new DomainError("Choose a placement group.");
      const title = input.title.trim();
      if (!title) throw new DomainError("Give the shared project a title.");
      const validStudents = new Set(group.studentIds);
      const seen = new Set<string>();
      const contributions = input.contributions.map((c) => {
        if (!validStudents.has(c.studentId))
          throw new DomainError(
            "A contribution belongs to a student outside this placement group.",
          );
        if (seen.has(c.studentId))
          throw new DomainError(
            "Each student has one contribution entry per shared project.",
          );
        seen.add(c.studentId);
        return {
          studentId: c.studentId,
          role: c.role.trim().slice(0, 200),
          tasks: c.tasks.trim(),
          outputs: c.outputs.trim(),
        };
      });
      const now = new Date().toISOString();
      if (input.id) {
        const existing = get().sharedProjects.find((p) => p.id === input.id);
        if (!existing) throw new DomainError("Shared project not found.");
        if (existing.groupId !== input.groupId)
          throw new DomainError("Shared projects cannot move between groups.");
        set((s) => ({
          sharedProjects: s.sharedProjects.map((p) =>
            p.id === input.id
              ? { ...p, ...input, title, contributions, id: p.id }
              : p,
          ),
        }));
        return input.id;
      }
      const id = uuid();
      const project: SharedProject = {
        id,
        groupId: input.groupId,
        title,
        background: input.background.trim(),
        requirement: input.requirement.trim(),
        objective: input.objective.trim(),
        startDate: input.startDate?.trim() || undefined,
        endDate: input.endDate?.trim() || undefined,
        description: input.description.trim(),
        technologies: input.technologies?.trim() || undefined,
        contributions,
        createdAt: now,
      };
      set((s) => ({ sharedProjects: [...s.sharedProjects, project] }));
      return id;
    },
    deleteSharedProject: (id) =>
      set((s) => ({
        sharedProjects: s.sharedProjects.filter((p) => p.id !== id),
      })),
  };
}
