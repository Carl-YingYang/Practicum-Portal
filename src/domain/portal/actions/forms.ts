import { DomainError } from "@/domain/errors";
import { responseForm, formDraftSignature } from "@/domain/forms/response-form";
import {
  formStarterTemplates,
  formStructureErrors,
} from "@/domain/form-templates";
import { responseErrors } from "@/lib/prototype";
import { assignmentAppliesTo } from "@/lib/selectors";
import {
  type FormAssignment,
  type FormAssignmentTarget,
  type FormBlock,
  type FormDocument,
  type FormStatus,
  type FormSubmission,
} from "@/lib/types";
import type { StoreApi } from "zustand/vanilla";
import { createHelpers } from "../helpers";
import type { AppState } from "../types";
export function createFormsActions(
  set: StoreApi<AppState>["setState"],
  get: StoreApi<AppState>["getState"],
  uuid: () => string,
): Pick<
  AppState,
  | "editFormBlocks" | "setFormBlocks" | "createFormDocument"
  | "updateFormMeta"
  | "updateFormBlock"
  | "addFormBlock"
  | "removeFormBlock"
  | "moveFormBlock"
  | "reorderFormBlocks"
  | "duplicateFormBlock"
  | "publishFormDocument"
  | "unpublishFormDocument"
  | "archiveFormDocument"
  | "deleteFormDocument"
  | "restoreFormDocument"
  | "purgeFormDocument"
  | "replaceFormDraft"
  | "duplicateFormDocument"
  | "assignForm"
  | "unassignForm"
  | "setFormAudience"
  | "startFormResponse"
  | "saveSubmissionDraft"
  | "submitFormResponse"
  | "askToRedo" | "reviewSubmission"
> {
  const { logActivity, genTempPassword, buildDefaultBlock } =
    createHelpers(uuid);
  return {
    createFormDocument: ({ title, description, category, templateKey }) => {
      const id = uuid();
      const now = new Date().toISOString();
      const doc: FormDocument = {
        id,
        title: title || "Untitled form",
        description,
        category,
        status: "draft",
        blocks: [
          {
            id: uuid(),
            type: "heading",
            level: 1,
            text: title || "Untitled form",
          },
        ],
        createdBy: get().currentUser?.id ?? "u-coord",
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
        version: 0,
      };
      const starter = formStarterTemplates.find((t) => t.key === templateKey);
      if (starter)
        doc.blocks.push(
          ...starter.blocks.map((b) => ({ ...structuredClone(b), id: uuid() })),
        );
      set((s) => ({ formDocuments: [doc, ...s.formDocuments] }));
      return id;
    },
    /** Edits land on the draft layer while the form is published (B1). */
    editFormBlocks: (formId, mutate) => {
      const form = get().formDocuments.find((f) => f.id === formId);
      if (!form) throw new DomainError("Form not found.");
      if (form.status === "archived" || form.trashedAt)
        throw new DomainError("Restore or unarchive this form first.");
      const published = form.status === "published";
      const base = published
        ? (form.draftBlocks ?? structuredClone(form.blocks))
        : form.blocks;
      const blocks = mutate([...base]);
      set((s) => ({
        formDocuments: s.formDocuments.map((d) =>
          d.id === formId
            ? published
              ? {
                  ...d,
                  draftBlocks: blocks,
                  draftDirty: true,
                  draftUpdatedAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                }
              : { ...d, blocks, updatedAt: new Date().toISOString() }
            : d,
        ),
      }));
    },
    updateFormMeta: (id, input) =>
      set((s) => ({
        formDocuments: s.formDocuments.map((d) =>
          d.id === id
            ? { ...d, ...input, updatedAt: new Date().toISOString() }
            : d,
        ),
      })),
    updateFormBlock: (formId, blockId, patch) =>
      get().editFormBlocks(formId, (blocks) =>
        blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
      ),
    addFormBlock: (formId, type, afterBlockId) => {
      const newId = uuid();
      const newBlock = buildDefaultBlock(type, newId);
      get().editFormBlocks(formId, (blocks) => {
        if (afterBlockId) {
          const idx = blocks.findIndex((b) => b.id === afterBlockId);
          if (idx >= 0) blocks.splice(idx + 1, 0, newBlock);
          else blocks.push(newBlock);
        } else {
          blocks.push(newBlock);
        }
        return blocks;
      });
      return newId;
    },
    removeFormBlock: (formId, blockId) =>
      get().editFormBlocks(formId, (blocks) =>
        blocks.filter((b) => b.id !== blockId),
      ),
    moveFormBlock: (formId, blockId, direction) =>
      get().editFormBlocks(formId, (blocks) => {
        const idx = blocks.findIndex((b) => b.id === blockId);
        if (idx < 0) return blocks;
        const target = direction === "up" ? idx - 1 : idx + 1;
        if (target < 0 || target >= blocks.length) return blocks;
        const [moved] = blocks.splice(idx, 1);
        blocks.splice(target, 0, moved);
        return blocks;
      }),
    reorderFormBlocks: (formId, orderedBlockIds) =>
      get().editFormBlocks(formId, (base) => {
        const byId = new Map(base.map((b) => [b.id, b]));
        const blocks = orderedBlockIds
          .map((id) => byId.get(id))
          .filter((b): b is FormBlock => Boolean(b));
        // append any blocks missing from the ordered list (defensive)
        for (const b of base) {
          if (!blocks.includes(b)) blocks.push(b);
        }
        return blocks;
      }),
    duplicateFormBlock: (formId, blockId) => {
      const newId = uuid();
      get().editFormBlocks(formId, (blocks) => {
        const idx = blocks.findIndex((b) => b.id === blockId);
        if (idx < 0) return blocks;
        const original = blocks[idx];
        const copy: FormBlock = {
          ...original,
          id: newId,
          // deep-clone criteria array if present so edits don't bleed back
          criteria: original.criteria
            ? original.criteria.map((c) => ({ ...c, id: uuid() }))
            : undefined,
        };
        blocks.splice(idx + 1, 0, copy);
        return blocks;
      });
      return newId;
    },
    setFormBlocks: (formId, blocks) =>
      get().editFormBlocks(formId, () => structuredClone(blocks)),
    publishFormDocument: (id) => {
      const form = get().formDocuments.find((f) => f.id === id);
      if (!form) throw new DomainError("Form not found.");
      const candidate: FormDocument =
        form.draftDirty && form.draftBlocks
          ? { ...form, blocks: form.draftBlocks }
          : form;
      if (formStructureErrors(candidate).length)
        throw new DomainError("Complete the form blocks before publishing.");
      const now = new Date().toISOString();
      const published: FormDocument = {
        ...candidate,
        blocks: structuredClone(candidate.blocks),
        status: "published",
        version: form.version + 1,
        publishedAt: now,
        updatedAt: now,
        draftBlocks: undefined,
        draftDirty: undefined,
        draftUpdatedAt: undefined,
      };
      set((s) => ({
        formDocuments: s.formDocuments.map((d) =>
          d.id === id ? published : d,
        ),
        // B4: unsubmitted responses move to the new version, keeping answers
        // for unchanged fields (same id + same type). Submitted responses
        // stay pinned to the version they answered (B3).
        formSubmissions: s.formSubmissions.map((sub) => {
          if (sub.formId !== id || sub.status !== "in_progress") return sub;
          const keep = new Set(
            published.blocks
              .filter(
                (b) =>
                  (sub.formSnapshot?.blocks ?? []).some(
                    (old) => old.id === b.id && old.type === b.type,
                  ),
              )
              .map((b) => b.id),
          );
          const values: FormSubmission["values"] = {};
          for (const [k, v] of Object.entries(sub.values))
            if (keep.has(k)) values[k] = v;
          return { ...sub, formSnapshot: structuredClone(published), values };
        }),
      }));
    },
    unpublishFormDocument: (id) =>
      set((s) => ({
        formDocuments: s.formDocuments.map((d) =>
          d.id === id
            ? {
                ...d,
                status: "draft" as FormStatus,
                draftBlocks: undefined,
                draftDirty: undefined,
                draftUpdatedAt: undefined,
                updatedAt: new Date().toISOString(),
              }
            : d,
        ),
      })),
    /**
     * B4c: ask the respondent to redo a SUBMITTED response after a form
     * update. Coordinator-only (permissions). The response re-targets the
     * current published version and starts with cleared answers.
     */
    askToRedo: (submissionId) => {
      const sub = get().formSubmissions.find((x) => x.id === submissionId);
      if (!sub) throw new DomainError("Response not found.");
      if (!["submitted", "under_review", "approved"].includes(sub.status))
        throw new DomainError("Only submitted responses can be redone.");
      const live = get().formDocuments.find((f) => f.id === sub.formId);
      set((s) => ({
        formSubmissions: s.formSubmissions.map((x) =>
          x.id === submissionId
            ? {
                ...x,
                status: "needs_revision" as const,
                values: {},
                formSnapshot: live ? structuredClone(live) : x.formSnapshot,
                reviewNote: "Redo requested: the form was updated.",
                updatedAt: new Date().toISOString(),
              }
            : x,
        ),
      }));
    },
    archiveFormDocument: (id) =>
      set((s) => ({
        formDocuments: s.formDocuments.map((d) =>
          d.id === id
            ? {
                ...d,
                status: "archived" as FormStatus,
                updatedAt: new Date().toISOString(),
              }
            : d,
        ),
      })),
    deleteFormDocument: (id) => {
      const s = get();
      if (
        s.formSubmissions.some((sub) => sub.formId === id) ||
        s.formAssignments.some((a) => a.formId === id)
      )
        throw new DomainError("Archive a used form instead.");
      set({
        formDocuments: s.formDocuments.map((f) =>
          f.id === id
            ? {
                ...f,
                status: "archived" as const,
                trashedAt: new Date().toISOString(),
              }
            : f,
        ),
      });
    },
    restoreFormDocument: (id) =>
      set((s) => ({
        formDocuments: s.formDocuments.map((f) =>
          f.id === id && f.trashedAt
            ? {
                ...f,
                trashedAt: undefined,
                status: "draft" as const,
                updatedAt: new Date().toISOString(),
              }
            : f,
        ),
      })),
    purgeFormDocument: (id) => {
      const s = get();
      if (
        !s.formDocuments.find((f) => f.id === id)?.trashedAt ||
        s.formSubmissions.some((sub) => sub.formId === id) ||
        s.formAssignments.some((a) => a.formId === id)
      )
        throw new DomainError(
          "Only unused items in Trash can be permanently deleted.",
        );
      set({ formDocuments: s.formDocuments.filter((f) => f.id !== id) });
    },
    replaceFormDraft: (id, expected, content) => {
      const form = get().formDocuments.find((f) => f.id === id);
      if (
        !form ||
        form.status !== "draft" ||
        form.trashedAt ||
        formDraftSignature(form) !== expected
      )
        throw new DomainError("Draft changed; reload before undoing.");
      set((s) => ({
        formDocuments: s.formDocuments.map((f) =>
          f.id === id
            ? {
                ...f,
                ...structuredClone(content),
                updatedAt: new Date().toISOString(),
              }
            : f,
        ),
      }));
    },
    duplicateFormDocument: (id) => {
      const src = get().formDocuments.find((d) => d.id === id);
      if (!src) return "";
      const newId = uuid();
      const now = new Date().toISOString();
      const blockIds = new Map(src.blocks.map((b) => [b.id, uuid()]));
      const copy: FormDocument = {
        ...src,
        trashedAt: undefined,
        origin: undefined,
        id: newId,
        title: `${src.title} (Copy)`,
        status: "draft",
        version: 0,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
        blocks: src.blocks.map((b) => ({
          ...b,
          id: blockIds.get(b.id)!,
          showIf: b.showIf
            ? { ...b.showIf, blockId: blockIds.get(b.showIf.blockId)! }
            : undefined,
          criteria: b.criteria
            ? b.criteria.map((c) => ({ ...c, id: uuid() }))
            : undefined,
        })),
      };
      set((s) => ({ formDocuments: [copy, ...s.formDocuments] }));
      return newId;
    },
    assignForm: ({ formId, target, targetUserIds = [], dueDate }) => {
      if (
        !get().formDocuments.some(
          (f) => f.id === formId && f.status === "published",
        )
      )
        return "";
      if (target === "specific_users" && targetUserIds.length === 0) return "";
      // B5: one card per form per person — an existing non-report assignment
      // for the same form+target gets its due date updated (and its recipient
      // list merged) instead of creating a duplicate row.
      const existing = get().formAssignments.find(
        (a) => a.formId === formId && a.target === target && !a.reportId,
      );
      if (existing) {
        const merged = Array.from(
          new Set([...(existing.targetUserIds ?? []), ...targetUserIds]),
        );
        set((s) => ({
          formAssignments: s.formAssignments.map((a) =>
            a.id === existing.id
              ? {
                  ...a,
                  targetUserIds:
                    target === "specific_users" ? merged : a.targetUserIds,
                  dueDate: dueDate ?? a.dueDate,
                }
              : a,
          ),
        }));
        return existing.id;
      }
      const id = uuid();
      const now = new Date().toISOString();
      const assignment: FormAssignment = {
        id,
        formId,
        target,
        targetUserIds:
          target === "specific_users" ? [...new Set(targetUserIds)] : [],
        dueDate: dueDate ?? null,
        createdBy: get().currentUser?.id ?? "u-coord",
        createdAt: now,
      };
      set((s) => ({ formAssignments: [...s.formAssignments, assignment] }));
      return id;
    },
    unassignForm: (assignmentId) =>
      set((s) => ({
        formAssignments: s.formAssignments.filter((a) => a.id !== assignmentId),
      })),
    /**
     * Set the plain (non-report) audience of a published form to EXACTLY
     * the groups given. Existing assignment rows for a kept group are
     * reused (stable ids), groups switched off are removed, and removing
     * every group unassigns the form. Report assignments are never touched
     * and answers are never deleted — a removed person's drafts come back
     * if they are assigned again. Idempotent, so retrying is safe.
     */
    setFormAudience: ({ formId, dueDate, students, supervisors }) => {
      const form = get().formDocuments.find((f) => f.id === formId);
      if (!form || form.status !== "published")
        throw new DomainError("Publish the form before assigning it.");
      // Selected people (students and supervisors together) live in ONE
      // specific_users row, matching the historical assignment model.
      const specificIds = [...new Set([
        ...(students && typeof students === "object" ? students.userIds : []),
        ...(supervisors && typeof supervisors === "object"
          ? supervisors.userIds
          : []),
      ])];
      const targets: FormAssignmentTarget[] = [
        ...(students === "all" ? (["all_students"] as const) : []),
        ...(supervisors === "all" ? (["all_supervisors"] as const) : []),
        ...(specificIds.length ? (["specific_users"] as const) : []),
      ];
      const createdBy = get().currentUser?.id ?? "u-coord";
      set((s) => {
        const untouched = s.formAssignments.filter(
          (a) => a.formId !== formId || a.reportId,
        );
        const next: FormAssignment[] = [...untouched];
        const now = new Date().toISOString();
        for (const target of targets) {
          const existing = s.formAssignments.find(
            (a) =>
              a.formId === formId && !a.reportId && a.target === target,
          );
          if (existing) {
            next.push({
              ...existing,
              targetUserIds:
                target === "specific_users" ? specificIds : [],
              dueDate: dueDate ?? null,
            });
          } else {
            next.push({
              id: uuid(),
              formId,
              target,
              targetUserIds:
                target === "specific_users" ? specificIds : [],
              dueDate: dueDate ?? null,
              createdBy,
              createdAt: now,
            });
          }
        }
        return { formAssignments: next };
      });
    },
    startFormResponse: ({ formId, targetStudentId, assignmentId }) => {
      const user = get().currentUser;
      const form = get().formDocuments.find((f) => f.id === formId);
      const context = assignmentId
        ? get().formAssignments.find((a) => a.id === assignmentId)
        : undefined;
      const assigned =
        user &&
        get().formAssignments.some(
          (a) =>
            a.formId === formId &&
            (!assignmentId || a.id === assignmentId) &&
            assignmentAppliesTo(a, user),
        );
      if (
        !user ||
        user.accountStatus === "disabled" ||
        !form ||
        form.status !== "published" ||
        !assigned
      )
        return "";
      if (
        targetStudentId &&
        (user.role !== "supervisor" ||
          !get().students.some(
            (s) =>
              s.id === targetStudentId && s.supervisorId === user.supervisorId,
          ))
      )
        return "";
      const userId = user.id;
      // Reuse an existing submission for this (form, user, targetStudent) if any.
      const existing = get().formSubmissions.find(
        (s) =>
          s.formId === formId &&
          s.userId === userId &&
          s.assignmentId === assignmentId &&
          (targetStudentId
            ? s.targetStudentId === targetStudentId
            : !s.targetStudentId),
      );
      if (existing) return existing.id;
      const id = uuid();
      const now = new Date().toISOString();
      const submission: FormSubmission = {
        id,
        formId,
        formSnapshot: structuredClone(form),
        assignmentId,
        userId,
        targetStudentId,
        values: {},
        status: "in_progress",
        startedAt: now,
        submittedAt: null,
        reviewedAt: null,
        reviewNote: null,
        createdAt: now,
        updatedAt: now,
      };
      set((s) => ({ formSubmissions: [...s.formSubmissions, submission] }));
      return id;
    },
    saveSubmissionDraft: (submissionId, values) =>
      set((s) => ({
        formSubmissions: s.formSubmissions.map((sub) =>
          sub.id === submissionId &&
          sub.userId === s.currentUser?.id &&
          ["in_progress", "needs_revision"].includes(sub.status)
            ? {
                ...sub,
                values,
                formSnapshot: structuredClone(
                  responseForm(
                    s.formDocuments.find((f) => f.id === sub.formId),
                    sub,
                  ),
                ),
                // editing a needs-revision response reopens it to in_progress
                status:
                  sub.status === "needs_revision" ? "in_progress" : sub.status,
                updatedAt: new Date().toISOString(),
              }
            : sub,
        ),
      })),
    submitFormResponse: (submissionId) => {
      const sub = get().formSubmissions.find((s) => s.id === submissionId);
      const form = responseForm(
        get().formDocuments.find((f) => f.id === sub?.formId),
        sub,
      );
      if (!sub || !form || responseErrors(form, sub.values).length) return;
      set((s) => ({
        formSubmissions: s.formSubmissions.map((sub) =>
          sub.id === submissionId &&
          sub.userId === s.currentUser?.id &&
          ["in_progress", "needs_revision"].includes(sub.status)
            ? {
                ...sub,
                formSnapshot: structuredClone(form),
                status: "submitted" as const,
                submittedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
            : sub,
        ),
      }));
    },
    reviewSubmission: (submissionId, decision, note) =>
      set((s) => ({
        formSubmissions: s.formSubmissions.map((sub) =>
          sub.id === submissionId &&
          s.currentUser?.role === "coordinator" &&
          ["submitted", "under_review"].includes(sub.status) &&
          (decision === "approve" || !!note?.trim())
            ? {
                ...sub,
                status: (decision === "approve"
                  ? "approved"
                  : "needs_revision") as FormSubmission["status"],
                reviewedAt: new Date().toISOString(),
                reviewNote: note ?? null,
                updatedAt: new Date().toISOString(),
              }
            : sub,
        ),
      })),
  };
}
