import { DomainError } from "@/domain/errors";
import { roleHomeView } from "@/lib/nav";
import { accountUsers, DEFAULT_SCHOOL_ID } from "@/lib/prototype";
import {
  type Company,
  type Coordinator,
  type Student,
  type Supervisor,
  type AccountStatus,
} from "@/lib/types";
import { DEFAULT_SUPERVISOR_CAPACITY } from "@/lib/types";
import type { StoreApi } from "zustand/vanilla";
import { createHelpers } from "../helpers";
import type { AppState } from "../types";
export function createAccountsActions(
  set: StoreApi<AppState>["setState"],
  get: StoreApi<AppState>["getState"],
  uuid: () => string,
): Pick<
  AppState,
  | "login"
  | "loginAs"
  | "setAccountStatus"
  | "resetAccountCredentials"
  | "createStudent"
  | "updateStudent"
  | "createSupervisor"
  | "updateSupervisor"
  | "upsertCompany"
  | "createCoordinator"
  | "updateCoordinator"
> {
  const { logActivity, genTempPassword } = createHelpers(uuid);
  return {
    login: (role) => {
      const user = accountUsers(get()).find(
        (u) => u.role === role && u.accountStatus !== "disabled",
      );
      if (user) get().loginAs(user.id);
    },
    loginAs: (userId) => {
      const user = accountUsers(get()).find(
        (u) => u.id === userId && u.accountStatus !== "disabled",
      );
      if (user)
        set({
          currentUser: user,
          view: roleHomeView[user.role],
          viewParams: {},
          history: [],
        });
    },
    setAccountStatus: (role, recordId, status) => {
      const cur = get().currentUser;
      if (status === "disabled" && cur) {
        const ownsRecord =
          (role === "student" && cur.studentId === recordId) ||
          (role === "supervisor" && cur.supervisorId === recordId) ||
          (role === "coordinator" && cur.coordinatorId === recordId);
        if (ownsRecord) return; // never lock yourself out
      }
      set((s) => {
        if (role === "student") {
          return {
            students: s.students.map((x) =>
              x.id === recordId
                ? // Internship lifecycle: completed/withdrawn mark the
                  // INTERNSHIP (read-only records) while the account itself
                  // stays active so the person can still sign in.
                  status === "completed" || status === "withdrawn"
                  ? {
                      ...x,
                      status,
                      accountStatus:
                        x.accountStatus === "disabled" ? "disabled" : "active",
                    }
                  : { ...x, accountStatus: status }
                : x,
            ),
          };
        }
        if (role === "supervisor") {
          return {
            supervisors: s.supervisors.map((x) =>
              x.id === recordId
                ? { ...x, accountStatus: status as AccountStatus }
                : x,
            ),
          };
        }
        return {
          coordinators: s.coordinators.map((x) =>
            x.id === recordId
              ? { ...x, accountStatus: status as AccountStatus }
              : x,
          ),
        };
      });
    },
    resetAccountCredentials: (role, recordId) => {
      const tempPassword = genTempPassword();
      let name = "";
      let email = "";
      if (role === "student") {
        const rec = get().students.find((x) => x.id === recordId);
        if (rec) {
          name = rec.name;
          email = rec.email;
          set((s) => ({
            students: s.students.map((x) =>
              x.id === recordId
                ? {
                    ...x,
                    password: tempPassword,
                    mustChangePassword: true,
                    accountStatus: "invited" as const,
                  }
                : x,
            ),
          }));
        }
      } else if (role === "supervisor") {
        const rec = get().supervisors.find((x) => x.id === recordId);
        if (rec) {
          name = rec.name;
          email = rec.email;
          set((s) => ({
            supervisors: s.supervisors.map((x) =>
              x.id === recordId
                ? {
                    ...x,
                    password: tempPassword,
                    mustChangePassword: true,
                    accountStatus: "invited" as const,
                  }
                : x,
            ),
          }));
        }
      } else {
        const rec = get().coordinators.find((x) => x.id === recordId);
        if (rec) {
          name = rec.name;
          email = rec.email;
          set((s) => ({
            coordinators: s.coordinators.map((x) =>
              x.id === recordId
                ? {
                    ...x,
                    password: tempPassword,
                    mustChangePassword: true,
                    accountStatus: "invited" as const,
                  }
                : x,
            ),
          }));
        }
      }
      return { name, email, role, tempPassword };
    },
    createStudent: (input) => {
      const duplicate = accountUsers(get()).find(
        (user) =>
          user.email.trim().toLowerCase() === input.email.trim().toLowerCase(),
      );
      if (duplicate)
        throw new DomainError("An account already uses this email address.");
      const candidate = get().supervisors.find(
        (sup) => sup.id === input.supervisorId,
      );
      const load = candidate
        ? get().students.filter(
            (s) => s.supervisorId === candidate.id && s.status === "active",
          ).length
        : 0;
      const assigned =
        candidate &&
        candidate.status === "active" &&
        candidate.accountStatus !== "disabled" &&
        load < (candidate.capacity ?? DEFAULT_SUPERVISOR_CAPACITY) &&
        (!input.companyId || input.companyId === candidate.companyId)
          ? candidate
          : null;
      // One student number = one student. Blocked here on the server so
      // manual provisioning and self-registration cannot create duplicates
      // (simultaneous submits also fail the write-lock retry with this check).
      const normalizedNumber = input.studentNumber.trim().toLowerCase();
      if (
        get().students.some(
          (st) => st.studentNumber.trim().toLowerCase() === normalizedNumber,
        )
      )
        throw new DomainError(
          "That student number is already registered. Check the number and try again.",
        );
      const id = uuid();
      const now = new Date().toISOString();
      const tempPassword = genTempPassword();
      const student: Student = {
        id,
        studentNumber: input.studentNumber,
        name: input.name,
        email: input.email,
        course: input.course,
        section: input.section,
        schoolYear: input.schoolYear,
        requiredHours: input.requiredHours,
        loggedHours: 0,
        schoolId:
          get().coordinators.find(
            (c) => c.id === get().currentUser?.coordinatorId,
          )?.schoolId ?? DEFAULT_SCHOOL_ID,
        companyId: input.companyId || assigned?.companyId || "",
        supervisorId: assigned?.id ?? null,
        status: "active",
        position: input.position,
        department: input.department,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        workMode: input.workMode ?? "onsite",
        // Controlled provisioning: the one-time temporary password IS the
        // login credential until the user sets a personal one at first sign-in.
        accountStatus: "invited",
        mustChangePassword: true,
        password: tempPassword,
        createdAt: now,
      };
      set((s) => ({
        students: [...s.students, student],
        activity: logActivity(
          s.activity,
          "student_created",
          `${input.name} was added to the cohort`,
          s.currentUser?.id ?? "",
        ),
      }));
      // The student signs in with email + temporary password, then sets a
      // personal password on first login. The User ID remains their student number.
      return { studentId: id, tempPassword, idNumber: input.studentNumber };
    },
    updateStudent: (id, input) => {
      const state = get();
      const target = state.students.find((st) => st.id === id);
      if (!target) throw new DomainError("Student not found.");
      const email = input.email?.trim().toLowerCase();
      if (
        email &&
        accountUsers(state).some(
          (user) =>
            (user.studentId ?? user.supervisorId ?? user.coordinatorId) !==
              id && user.email.trim().toLowerCase() === email,
        )
      )
        throw new DomainError("An account already uses this email address.");
      // Reassignment must respect the same eligibility rules as creation;
      // silently saving an invalid mentor would hide the mistake. Keeping the
      // current supervisor never blocks unrelated edits.
      if (input.supervisorId && input.supervisorId !== target.supervisorId) {
        const candidate = state.supervisors.find(
          (sup) => sup.id === input.supervisorId,
        );
        if (!candidate) throw new DomainError("Choose an existing supervisor.");
        if (
          candidate.status !== "active" ||
          candidate.accountStatus === "disabled"
        )
          throw new DomainError(
            "This supervisor is not available for new assignments.",
          );
        const load = state.students.filter(
          (s) =>
            s.supervisorId === candidate.id &&
            s.status === "active" &&
            s.id !== id,
        ).length;
        if (load >= (candidate.capacity ?? DEFAULT_SUPERVISOR_CAPACITY))
          throw new DomainError(
            `${candidate.name} already mentors the maximum of ${
              candidate.capacity ?? DEFAULT_SUPERVISOR_CAPACITY
            } active students.`,
          );
        const companyId = input.companyId ?? target.companyId;
        if (companyId && companyId !== candidate.companyId)
          throw new DomainError(
            "The student's company does not match this supervisor's company.",
          );
      }
      set((s) => ({
        students: s.students.map((st) =>
          st.id === id ? { ...st, ...input } : st,
        ),
      }));
    },
    createSupervisor: (input) => {
      const duplicate = accountUsers(get()).find(
        (user) =>
          user.email.trim().toLowerCase() === input.email.trim().toLowerCase(),
      );
      if (duplicate)
        throw new DomainError("An account already uses this email address.");
      const id = uuid();
      const now = new Date().toISOString();
      const tempPassword = genTempPassword();
      // Auto-generate an employee ID like "EMP-007" if not provided.
      const idNumber =
        input.idNumber?.trim() ||
        `EMP-${String(get().supervisors.length + 1).padStart(3, "0")}`;
      const supervisor: Supervisor = {
        id,
        name: input.name,
        email: input.email,
        companyId: input.companyId,
        status: "active",
        title: input.title ?? "Supervisor",
        department: input.department ?? "Other",
        capacity: input.capacity ?? DEFAULT_SUPERVISOR_CAPACITY,
        idNumber,
        phone: input.phone,
        salutation: input.salutation,
        schoolYear: input.schoolYear,
        accountStatus: "invited",
        mustChangePassword: true,
        password: tempPassword,
        createdAt: now,
      };
      set((s) => ({
        supervisors: [...s.supervisors, supervisor],
        activity: logActivity(
          s.activity,
          "supervisor_created",
          `${input.name} was added as a supervisor`,
          s.currentUser?.id ?? "",
        ),
      }));
      return { supervisorId: id, tempPassword, idNumber };
    },
    updateSupervisor: (id, input) => {
      const state = get();
      const target = state.supervisors.find((sup) => sup.id === id);
      if (!target) throw new DomainError("Supervisor not found.");
      const email = input.email?.trim().toLowerCase();
      if (
        email &&
        accountUsers(state).some(
          (user) =>
            (user.studentId ?? user.supervisorId ?? user.coordinatorId) !==
              id && user.email.trim().toLowerCase() === email,
        )
      )
        throw new DomainError("An account already uses this email address.");
      set((s) => ({
        supervisors: s.supervisors.map((sup) =>
          sup.id === id ? { ...sup, ...input } : sup,
        ),
      }));
    },
    upsertCompany: (input) => {
      const name = input.name.trim();
      if (!name) return "";
      // When an address is supplied (self-registration), the same company is
      // matched by name AND address — a different address is a different
      // workplace, never an overwrite.
      const address = input.address?.trim();
      if (address) {
        const matched = get().companies.find(
          (c) =>
            c.name.trim().toLowerCase() === name.toLowerCase() &&
            (c.address ?? "").trim().toLowerCase() ===
              address.toLowerCase(),
        );
        if (matched) return matched.id;
        const nameOnly = get().companies.find(
          (c) => c.name.trim().toLowerCase() === name.toLowerCase(),
        );
        if (!nameOnly) {
          // fall through to creation below with the address attached
        } else {
          const id = uuid();
          set((s) => ({
            companies: [
              ...s.companies,
              {
                id,
                name,
                address,
              } as import("@/lib/types").Company,
            ],
          }));
          return id;
        }
      }
      const existing = get().companies.find(
        (c) => c.name.trim().toLowerCase() === name.toLowerCase(),
      );
      if (existing) {
        // Explicitly provided fields win so profile editors can correct values.
        const hasUpdates = (Object.keys(input) as (keyof typeof input)[]).some(
          (k) => k !== "name" && input[k] !== undefined,
        );
        if (hasUpdates) {
          set((s) => ({
            companies: s.companies.map((c) =>
              c.id === existing.id
                ? { ...c, ...input, name: existing.name }
                : c,
            ),
          }));
        }
        return existing.id;
      }
      const id = uuid();
      const company: Company = { ...input, id, name };
      set((s) => ({ companies: [...s.companies, company] }));
      return id;
    },
    createCoordinator: (input) => {
      const duplicate = accountUsers(get()).find(
        (user) =>
          user.email.trim().toLowerCase() === input.email.trim().toLowerCase(),
      );
      if (duplicate)
        throw new DomainError("An account already uses this email address.");
      const id = uuid();
      const now = new Date().toISOString();
      const tempPassword = genTempPassword();
      // Pick a deterministic avatar color from a small professional palette.
      const palette = [
        "#475569",
        "#0f766e",
        "#7c3aed",
        "#b45309",
        "#be185d",
        "#1e40af",
      ];
      const avatarColor = palette[get().coordinators.length % palette.length];
      // Auto-generate a coordinator ID like "COORD-002" if not provided.
      const idNumber =
        input.idNumber?.trim() ||
        `COORD-${String(get().coordinators.length + 1).padStart(3, "0")}`;
      const coordinator: Coordinator = {
        id,
        name: input.name,
        email: input.email,
        title: input.title ?? "Practicum Coordinator",
        department: input.department ?? "Computer Studies",
        status: "active",
        avatarColor,
        schoolId:
          get().coordinators.find(
            (c) => c.id === get().currentUser?.coordinatorId,
          )?.schoolId ?? DEFAULT_SCHOOL_ID,
        idNumber,
        accountStatus: "invited",
        mustChangePassword: true,
        password: tempPassword,
        createdAt: now,
      };
      set((s) => ({
        coordinators: [...s.coordinators, coordinator],
        activity: logActivity(
          s.activity,
          "student_created",
          `${input.name} was added as a coordinator`,
          s.currentUser?.id ?? "",
        ),
      }));
      return { coordinatorId: id, tempPassword, idNumber };
    },
    updateCoordinator: (id, input) => {
      const state = get();
      const target = state.coordinators.find((c) => c.id === id);
      if (!target) throw new DomainError("Coordinator not found.");
      const email = input.email?.trim().toLowerCase();
      if (
        email &&
        accountUsers(state).some(
          (user) =>
            (user.studentId ?? user.supervisorId ?? user.coordinatorId) !==
              id && user.email.trim().toLowerCase() === email,
        )
      )
        throw new DomainError("An account already uses this email address.");
      set((s) => ({
        coordinators: s.coordinators.map((c) =>
          c.id === id ? { ...c, ...input } : c,
        ),
      }));
    },
  };
}
