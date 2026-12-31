import { responseForm, formDraftSignature } from "@/domain/forms/response-form";
import { canReadSupervisorResponse } from "@/domain/forms/response-access";
import { formStructureErrors } from "@/domain/form-templates";
import type { PortalData } from "@/domain/portal/snapshot";
import { validateCommandArguments, type Command } from "./command-schema";
export { commandSchema } from "./command-schema";
import type { User } from "@/lib/types";
import { responseErrors } from "@/lib/prototype";
import { assignmentAppliesTo } from "@/lib/selectors";
import { journalHours, journalPeriod, weekMonday } from "@/domain/journal-period";
import { todayISODate } from "@/lib/selectors";
import { HttpError } from "./security";
function deny(
  message = "You do not have permission to change this record.",
): never {
  throw new HttpError(403, message);
}
function exists<
  T extends {
    id: string;
  },
>(rows: T[], value: unknown): T {
  const record = rows.find((row) => row.id === value);
  if (!record)
    throw new HttpError(404, "This record is not available in your school.");
  return record;
}
function safePatch(value: unknown, keys: string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new HttpError(400, "Invalid update fields.");
}
export function authorizeCommand(
  command: Command,
  data: PortalData,
  actor: User,
) {
  const { action, args } = command;
  validateCommandArguments(command);
  const a = command.args;
  const input = a[0] as Record<string, unknown>;
  const coordinator = actor.role === "coordinator";
  const profileId =
    actor.studentId ?? actor.supervisorId ?? actor.coordinatorId;
  const ownStudent = (value: unknown, writing = false) => {
    const student = exists(data.students, value);
    if (
      !coordinator &&
      (actor.role === "student"
        ? student.id !== actor.studentId
        : student.supervisorId !== actor.supervisorId)
    )
      deny();
    if (writing && actor.role !== "student") deny();
    return student;
  };
  if (
    [
      "createJournal",
      "updateJournalDraft",
      "submitJournal",
      "deleteJournal",
      "approveJournal",
      "rejectJournal",
    ].includes(action)
  ) {
    const journal =
      action === "createJournal" ? undefined : exists(data.journals, a[0]);
    ownStudent(journal?.studentId ?? input.studentId);
    if (["approveJournal", "rejectJournal"].includes(action)) {
      if (actor.role !== "supervisor" || journal?.status !== "pending") deny();
    } else if (action === "deleteJournal") {
      // Students may delete their own draft or rejected journal; anything
      // already submitted stays for supervisor review.
      if (
        actor.role !== "student" ||
        !journal ||
        !["draft", "rejected"].includes(journal.status)
      )
        deny(
          journal && journal.status !== "draft" && journal.status !== "rejected"
            ? "Submitted journals cannot be deleted. Ask your supervisor instead."
            : undefined,
        );
    } else {
      if (
        actor.role !== "student" ||
        (journal && !["draft", "rejected"].includes(journal.status))
      )
        deny();
      const payload = (
        action === "createJournal"
          ? a[0]
          : action === "updateJournalDraft"
            ? a[1]
            : journal
      ) as {
        date: string;
        /** Absent (old client / direct API) means "use attendance". */
        hours?: number;
        tasks: string;
        learnings: string;
        submit?: boolean;
      };
      if (payload.date > todayISODate())
        throw new HttpError(400, "Journal dates cannot be in the future.");
      const cadence =
        journal?.cadence ?? data.schoolIdentity.journalCadence ?? "weekly";
      // Weekly journals are always dated the Monday of their week. The
      // week picker sends Monday already; the server snaps any stray date
      // so an old client cannot bypass the rule.
      if (cadence === "weekly") payload.date = weekMonday(payload.date);
      const attendanceHours = journalHours(
        data.timeLogs,
        actor.studentId!,
        payload.date,
        cadence,
      ).hours;
      if (payload.hours === undefined) {
        // No hours sent — completed attendance stays the source of truth.
        payload.hours = attendanceHours;
      } else {
        // The student corrected the auto-filled number (a missed clock-in,
        // a forgotten break, a typo). Keep the correction inside the
        // physical hours of the period; the supervisor still reviews it.
        const period = journalPeriod(payload.date, cadence);
        const days =
          Math.round(
            (new Date(period.end).getTime() -
              new Date(period.start).getTime()) /
              86400000,
          ) + 1;
        if (payload.hours > days * 24)
          throw new HttpError(
            400,
            `Rendered hours for this period cannot exceed ${days * 24}.`,
          );
      }
      if (["createJournal", "updateJournalDraft"].includes(action)) {
        // One journal per student per period, in ANY status — create and
        // update are the two doors a duplicate could come through.
        const period = journalPeriod(payload.date, cadence);
        const clash = data.journals.find(
          (j) =>
            j.id !== journal?.id &&
            j.studentId === actor.studentId &&
            journalPeriod(j.date, j.cadence ?? cadence).start <= period.end &&
            journalPeriod(j.date, j.cadence ?? cadence).end >= period.start,
        );
        if (clash)
          throw new HttpError(
            409,
            clash.status === "draft" || clash.status === "rejected"
              ? `You already have a ${clash.status} journal for ${period.start} – ${period.end}. Open it from My Journals instead of starting another one.`
              : `You already have a journal for ${period.start} – ${period.end}. One journal per week.`,
          );
      }
      if (
        action === "submitJournal" ||
        (action === "createJournal" && payload.submit)
      ) {
        if (
          payload.hours <= 0 ||
          !payload.tasks.trim() ||
          !payload.learnings.trim()
        )
          throw new HttpError(
            400,
            "Complete Tasks Performed, Learnings and Rendered Hours before submitting.",
          );
        const period = journalPeriod(payload.date, cadence);
        if (
          data.journals.some(
            (j) =>
              j.id !== journal?.id &&
              j.studentId === actor.studentId &&
              ["approved", "pending"].includes(j.status) &&
              journalPeriod(j.date, j.cadence ?? cadence).start <= period.end &&
              journalPeriod(j.date, j.cadence ?? cadence).end >= period.start,
          )
        )
          throw new HttpError(
            409,
            "You already submitted a journal for this period.",
          );
      }
    }
    return;
  }
  if (["requestTimeCorrection", "reviewTimeCorrection"].includes(action)) {
    const log = exists(data.timeLogs, a[0]);
    const student = exists(data.students, log.userId);
    if (log.role !== "student") deny();
    if (action === "requestTimeCorrection") {
      if (actor.role !== "student" || actor.studentId !== log.userId) deny();
    } else if (
      actor.role !== "supervisor" ||
      student.supervisorId !== actor.supervisorId
    ) {
      deny("Only the assigned supervisor can review this correction.");
    }
    return;
  }
  if (
    [
      "clockIn",
      "clockOut",
      "startBreak",
      "endBreak",
      "discardOwnSession",
      "addManualTimeLog",
      "deleteTimeLog",
    ].includes(action)
  ) {
    const log =
      action === "deleteTimeLog" ? exists(data.timeLogs, a[0]) : undefined;
    const target =
      log?.userId ?? (action === "addManualTimeLog" ? input.userId : a[0]);
    const targetRole =
      log?.role ??
      (action === "addManualTimeLog"
        ? input.role
        : action === "clockIn"
          ? a[1]
          : actor.role);
    if (action === "deleteTimeLog" && !coordinator && log?.corrections?.length)
      deny("Sessions with correction requests are retained for review.");
    // Students never add or delete time rows directly — they clock in/out and
    // request corrections; supervisors and the coordinator manage the rest.
    if (
      ["addManualTimeLog", "deleteTimeLog"].includes(action) &&
      actor.role === "student"
    )
      deny(
        "Attendance rows are managed by your supervisor and coordinator. Use Fix my time to request a change.",
      );
    if (action === "discardOwnSession") {
      const own = exists(data.timeLogs, a[0]);
      if (!own) deny("Session not found.");
      if (own.userId !== profileId)
        deny("You can only discard your own session.");
      return;
    }
    if (!coordinator && (target !== profileId || targetRole !== actor.role))
      deny();
    if (
      coordinator &&
      ![...data.students, ...data.supervisors, ...data.coordinators].some(
        (p) => p.id === target,
      )
    )
      deny();
    return;
  }
  if (["saveEvaluation", "deleteEvaluation"].includes(action)) {
    const evaluation =
      action === "deleteEvaluation"
        ? exists(data.evaluations, a[0])
        : input.id
          ? exists(data.evaluations, input.id)
          : undefined;
    if (
      actor.role !== "supervisor" ||
      (evaluation?.supervisorId ?? input.supervisorId) !== actor.supervisorId
    )
      deny();
    ownStudent(evaluation?.studentId ?? input.studentId);
    if (action === "saveEvaluation" && input.submit) {
      if (input.sheetId) {
        const sheet = data.evaluationSheets?.find(
          (candidate) => candidate.id === input.sheetId,
        );
        if (!sheet)
          throw new HttpError(400, "Choose a valid evaluation sheet.");
        const scores = input.scores ?? {};
        if (
          !sheet.criteria.every(
            (criterion) =>
              Number.isFinite(scores[criterion.id]) &&
              scores[criterion.id] >= (sheet.mode === "weighted" ? 0 : 1) &&
              scores[criterion.id] <= criterion.max,
          )
        )
          throw new HttpError(
            400,
            "Rate every evaluation criterion before submitting.",
          );
      } else if (
        ![input.qualityOfWork, input.jobKnowledge, input.dependability].every(
          (v) => typeof v === "number" && v >= 1 && v <= 5,
        )
      )
        throw new HttpError(
          400,
          "Rate every evaluation criterion before submitting.",
        );
    }
    if (evaluation?.status === "submitted")
      deny("Submitted evaluations are locked.");
    return;
  }
  if (
    ["startFormResponse", "saveSubmissionDraft", "submitFormResponse"].includes(
      action,
    )
  ) {
    if (action === "startFormResponse") {
      const form = exists(data.formDocuments, input.formId);
      const assignment = input.assignmentId
        ? exists(data.formAssignments, input.assignmentId)
        : undefined;
      if (
        assignment &&
        (assignment.formId !== form.id ||
          !assignmentAppliesTo(assignment, actor))
      )
        deny();
      if (
        form.status !== "published" ||
        !data.formAssignments.some(
          (assignment) =>
            assignment.formId === form.id &&
            (!input.assignmentId || assignment.id === input.assignmentId) &&
            assignmentAppliesTo(assignment, actor),
        )
      )
        deny();
      if (input.targetStudentId) {
        if (actor.role !== "supervisor") deny();
        ownStudent(input.targetStudentId);
      }
    } else {
      const sub = exists(data.formSubmissions, a[0]);
      // B2: an unpublished form accepts no saves or submissions. Draft
      // answers stay stored and return when the form is published again.
      const liveForm = data.formDocuments.find((f) => f.id === sub.formId);
      if (liveForm && liveForm.status !== "published")
        deny(
          "Your coordinator unpublished this form. Your answers are saved and will be available when it is published again.",
        );
      if (
        sub.userId !== actor.id ||
        !["in_progress", "needs_revision"].includes(sub.status)
      )
        deny();
      if (sub.assignmentId) {
        const assignment = exists(data.formAssignments, sub.assignmentId);
        if (
          !assignmentAppliesTo(assignment, actor) ||
          (actor.role === "supervisor" &&
            !data.students.some(
              (s) =>
                s.id === assignment.studentId &&
                s.supervisorId === actor.supervisorId,
            ))
        )
          deny("This requirement is no longer assigned to you.");
      }
      const form = responseForm(
        data.formDocuments.find((f) => f.id === sub.formId),
        sub,
      );
      if (!form) deny("This form is unavailable.");
      if (
        action === "submitFormResponse" &&
        responseErrors(form, sub.values).length
      )
        throw new HttpError(400, "Complete the required form fields first.");
    }
    return;
  }
  if (
    [
      "createPlacementGroup",
      "updatePlacementGroup",
      "deletePlacementGroup",
      "saveSharedProject",
      "deleteSharedProject",
    ].includes(action)
  ) {
    if (!coordinator)
      deny("Only the practicum coordinator manages placement groups.");
    if (action === "createPlacementGroup") {
      exists(data.companies, input.companyId);
      for (const id of (input.studentIds as string[]) ?? [])
        exists(data.students, id);
      for (const id of (input.supervisorIds as string[]) ?? [])
        exists(data.supervisors, id);
    }
    if (action === "updatePlacementGroup") {
      const group = exists(data.placementGroups, a[0]);
      const patch = a[1] as Record<string, unknown>;
      if (patch.companyId) exists(data.companies, patch.companyId);
      for (const id of (patch.studentIds as string[]) ?? group.studentIds)
        exists(data.students, id);
      for (const id of (patch.supervisorIds as string[]) ?? group.supervisorIds)
        exists(data.supervisors, id);
    }
    if (action === "deletePlacementGroup") exists(data.placementGroups, a[0]);
    if (action === "saveSharedProject") {
      const group = exists(data.placementGroups, input.groupId);
      const seen = new Set<string>();
      for (const c of (input.contributions as { studentId: string }[]) ?? []) {
        if (!group.studentIds.includes(c.studentId))
          deny("Contributions belong to students inside the placement group.");
        if (seen.has(c.studentId))
          throw new HttpError(
            400,
            "Each student has one contribution entry per shared project.",
          );
        seen.add(c.studentId);
      }
    }
    if (action === "deleteSharedProject") exists(data.sharedProjects, a[0]);
    return;
  }
  // A student may correct typos in their own identity details — the same
  // fields that auto-fill journals, forms and exports. Placement, status
  // and account-control fields stay coordinator-managed.
  if (action === "updateStudent" && actor.role === "student") {
    if (a[0] !== actor.studentId) deny();
    const fields = a[1] as Record<string, unknown>;
    const allowed = [
      "name",
      "studentNumber",
      "course",
      "section",
      "position",
    ];
    if (Object.keys(fields).some((key) => !allowed.includes(key)))
      deny(
        "You can correct your name, student number, course, section and position. Ask your coordinator about placement changes.",
      );
    return;
  }
  if (!coordinator) deny();
  if (action === "resetAccountCredentials" && a[1] === profileId)
    deny("Ask another coordinator to reset your credentials.");
  if (
    ["updateStudent", "updateSupervisor", "updateCoordinator"].includes(action)
  )
    exists<{
      id: string;
    }>(
      action === "updateStudent"
        ? data.students
        : action === "updateSupervisor"
          ? data.supervisors
          : data.coordinators,
      a[0],
    );
  if (["setAccountStatus", "resetAccountCredentials"].includes(action)) {
    exists<{
      id: string;
    }>(
      a[0] === "student"
        ? data.students
        : a[0] === "supervisor"
          ? data.supervisors
          : data.coordinators,
      a[1],
    );
    if (
      a[1] === profileId &&
      action === "setAccountStatus" &&
      a[2] !== "active"
    )
      deny("You cannot disable your own coordinator account.");
    // Only coordinators decide the internship lifecycle.
    if (
      action === "setAccountStatus" &&
      (a[2] === "completed" || a[2] === "withdrawn") &&
      actor.role !== "coordinator"
    )
      deny();
  }
  if (
    [
      "createStudent",
      "updateStudent",
      "createSupervisor",
      "updateSupervisor",
    ].includes(action)
  ) {
    const fields = (action.startsWith("update") ? a[1] : a[0]) as Record<
      string,
      unknown
    >;
    if (fields.companyId) exists(data.companies, fields.companyId);
    if (fields.supervisorId) exists(data.supervisors, fields.supervisorId);
  }
  if (action === "updateSchoolIdentity") {
    safePatch(a[0], [
      "name",
      "shortName",
      "tagline",
      "address",
      "logoDataUrl",
      "bannerDataUrl",
      "themePreset",
      "customColors",
      "accentColor",
      "heroImage",
      "visibleCards",
      "journalCadence",
      "autoOutTime",
      "courses",
      "sections",
      "defaultSchoolYear",
      "defaultRequiredHours",
    ]);
    if (
      input.journalCadence &&
      !["daily", "weekly", "twice-weekly"].includes(
        input.journalCadence as string,
      )
    )
      throw new HttpError(400, "Choose a valid journal schedule.");
  }
  if (action === "updateFormMeta")
    safePatch(a[1], ["title", "description", "category", "print"]);
  if (action === "updateFormBlock")
    safePatch(a[2], [
      "text",
      "level",
      "autoFill",
      "label",
      "placeholder",
      "multiline",
      "required",
      "scaleLabels",
      "criteria",
      "caption",
      "defaultValue",
      "prefill",
      "options",
      "scoreMode",
      "summaryMode",
      "showIf",
    ]);
  if (
    [
      "setFormBlocks",
      "updateFormMeta",
      "updateFormBlock",
      "addFormBlock",
      "removeFormBlock",
      "moveFormBlock",
      "reorderFormBlocks",
      "duplicateFormBlock",
      "publishFormDocument",
      "unpublishFormDocument",
      "archiveFormDocument",
      "deleteFormDocument",
      "restoreFormDocument",
      "purgeFormDocument",
      "replaceFormDraft",
      "duplicateFormDocument",
    ].includes(action)
  )
    exists(data.formDocuments, a[0]);
  if (
    [
      "updateFormMeta",
      "updateFormBlock",
      "addFormBlock",
      "removeFormBlock",
      "moveFormBlock",
      "reorderFormBlocks",
      "duplicateFormBlock",
      "setFormBlocks",
      "replaceFormDraft",
    ].includes(action) &&
    exists(data.formDocuments, a[0]).status === "archived"
  )
    throw new HttpError(
      409,
      "Unarchive this form before editing. Published forms accept draft edits.",
    );
  if (
    action === "publishFormDocument" &&
    exists(data.formDocuments, a[0]).trashedAt
  )
    throw new HttpError(409, "Restore this form from Trash first.");
  if (action === "askToRedo") {
    const sub = exists(data.formSubmissions, a[0]);
    if (!["submitted", "under_review", "approved"].includes(sub.status))
      throw new HttpError(409, "Only submitted responses can be redone.");
  }
  if (
    ["deleteFormDocument", "purgeFormDocument"].includes(action) &&
    (data.formSubmissions.some((s) => s.formId === a[0]) ||
      data.formAssignments.some((s) => s.formId === a[0]))
  )
    throw new HttpError(
      409,
      "Archive this form to retain its saved responses.",
    );
  if (
    [
      "updateFormMeta",
      "updateFormBlock",
      "addFormBlock",
      "removeFormBlock",
      "moveFormBlock",
      "reorderFormBlocks",
      "duplicateFormBlock",
      "publishFormDocument",
      "unpublishFormDocument",
      "assignForm",
      "replaceFormDraft",
    ].includes(action) &&
    exists(data.formDocuments, action === "assignForm" ? input.formId : a[0])
      .trashedAt
  )
    throw new HttpError(409, "Restore this form from Trash first.");
  if (
    ["restoreFormDocument", "purgeFormDocument"].includes(action) &&
    !exists(data.formDocuments, a[0]).trashedAt
  )
    throw new HttpError(409, "Choose a form in Trash.");
  if (action === "replaceFormDraft") {
    const form = exists(data.formDocuments, a[0]);
    if (formDraftSignature(form) !== a[1])
      throw new HttpError(
        409,
        "Draft changed in another session. Reload before undoing.",
      );
    const blocks = (a[2] as { blocks: { id: string }[] }).blocks;
    if (new Set(blocks.map((b) => b.id)).size !== blocks.length)
      throw new HttpError(400, "Block IDs must be unique.");
  }
  if (action === "publishFormDocument") {
    const form = exists(data.formDocuments, a[0]);
    const errors = formStructureErrors(form);
    if (errors.length) throw new HttpError(400, errors.join(" "));
  }
  if (action === "assignForm") {
    exists(data.formDocuments, input.formId);
    const users = [...data.students, ...data.supervisors, ...data.coordinators];
    if (
      (input.targetUserIds as string[] | undefined)?.some(
        (value) => !users.some((p) => actorUserId(p.id, data) === value),
      )
    )
      deny();
  }
  if (action === "setFormAudience") {
    const form = exists(data.formDocuments, input.formId);
    if (form.trashedAt)
      throw new HttpError(409, "Restore this form from Trash first.");
    if (form.status !== "published")
      throw new HttpError(409, "Publish this form before assigning it.");
    // Recipients must belong to this school (account ids resolve through
    // the school's profiles). Report assignments are never touched.
    const users = [...data.students, ...data.supervisors, ...data.coordinators];
    for (const spec of [input.students, input.supervisors]) {
      const ids =
        spec && typeof spec === "object"
          ? ((spec as { userIds?: string[] }).userIds ?? [])
          : [];
      if (ids.some((value) => !users.some((p) => actorUserId(p.id, data) === value)))
        deny();
    }
  }
  if (action === "unassignForm") {
    const assignment = exists(data.formAssignments, a[0]);
    if (assignment.reportId)
      throw new HttpError(
        409,
        "This requirement belongs to an official report. Change its format and explicitly upgrade the assignment instead.",
      );
  }
  if (action === "reviewSubmission") exists(data.formSubmissions, a[0]);
}
import { accountUsers } from "@/lib/prototype";
function actorUserId(profileId: string, data: PortalData) {
  return accountUsers(data).find(
    (u) => (u.studentId ?? u.supervisorId ?? u.coordinatorId) === profileId,
  )?.id;
}
export function scopedData(data: PortalData, actor: User): PortalData {
  if (actor.role === "coordinator") return data;
  const students = data.students.filter((s) =>
    actor.role === "student"
      ? s.id === actor.studentId
      : s.supervisorId === actor.supervisorId,
  );
  const ids = new Set(students.map((s) => s.id));
  const supervisors = data.supervisors.filter((s) =>
    actor.role === "supervisor"
      ? s.id === actor.supervisorId
      : students.some((st) => st.supervisorId === s.id),
  );
  const profileId = actor.studentId ?? actor.supervisorId;
  const sharedResponses = data.formSubmissions.filter((s) =>
    canReadSupervisorResponse(data, actor, s),
  );
  // A form stays visible when the actor is still assigned to it, or when
  // they have a SUBMITTED answer on it — removing an assignment must never
  // erase what someone already turned in (they can still read their own
  // answers, and the coordinator keeps everything).
  const forms = data.formDocuments.filter(
    (f) =>
      f.status === "published" &&
      (sharedResponses.some((s) => s.formId === f.id) ||
        data.formAssignments.some(
          (a) => a.formId === f.id && assignmentAppliesTo(a, actor),
        ) ||
        data.formSubmissions.some(
          (s) =>
            s.formId === f.id &&
            s.userId === actor.id &&
            ["submitted", "under_review", "approved"].includes(s.status),
        )),
  );
  // Every PortalData field is listed EXPLICITLY — the return used to start
  // with ...data, so any newly added collection was shared with students and
  // supervisors by default. A new field must now be added here on purpose.
  // schools / schoolIdentity / evaluationSheets are the organization's OWN
  // branding and templates (the state row belongs to this school alone).
  return {
    students,
    supervisors,
    coordinators: [],
    companies: data.companies.filter(
      (c) =>
        students.some((s) => s.companyId === c.id) ||
        supervisors.some((s) => s.companyId === c.id),
    ),
    schools: data.schools,
    schoolIdentity: data.schoolIdentity,
    evaluationSheets: data.evaluationSheets,
    // Draft journals belong to the student alone until submitted —
    // supervisors and coordinators never receive them from the server.
    journals: data.journals.filter(
      (j) =>
        ids.has(j.studentId) &&
        (actor.role === "student" || j.status !== "draft"),
    ),
    evaluations: data.evaluations.filter(
      (e) =>
        ids.has(e.studentId) &&
        (actor.role === "supervisor"
          ? e.supervisorId === actor.supervisorId
          : e.status === "submitted"),
    ),
    timeLogs: data.timeLogs.filter((t) =>
      actor.role === "student"
        ? t.userId === profileId
        : t.userId === profileId || ids.has(t.userId),
    ),
    activity: data.activity.filter(
      (a) => a.actorId === actor.id || a.actorId === profileId,
    ),
    formDocuments: forms,
    formAssignments: data.formAssignments
      .filter(
        (a) =>
          forms.some((f) => f.id === a.formId) && assignmentAppliesTo(a, actor),
      )
      .map((a) => ({
        ...a,
        targetUserIds: a.targetUserIds?.filter((id) => id === actor.id) ?? [],
      })),
    formSubmissions: data.formSubmissions.filter((s) => {
      const shared = sharedResponses.some((sh) => sh.id === s.id);
      if (s.userId !== actor.id && !shared) return false;
      if (shared && s.userId !== actor.id) return true;
      // Own answers: still assigned → everything stays. Assignment gone →
      // submitted answers stay readable; unfinished drafts are hidden and
      // come back if the person is assigned again. Nothing is deleted.
      const stillAssigned = data.formAssignments.some(
        (a) => a.formId === s.formId && assignmentAppliesTo(a, actor),
      );
      if (stillAssigned) return true;
      return ["submitted", "under_review", "approved"].includes(s.status);
    }),
    placementGroups: data.placementGroups.filter((g) =>
      actor.role === "student"
        ? g.studentIds.includes(actor.studentId ?? "")
        : g.studentIds.some((id) => ids.has(id)),
    ),
    sharedProjects: data.sharedProjects
      .filter((p) =>
        data.placementGroups.some(
          (g) =>
            g.id === p.groupId &&
            (actor.role === "student"
              ? g.studentIds.includes(actor.studentId ?? "")
              : g.studentIds.some((id) => ids.has(id))),
        ),
      )
      .map((p) => ({
        ...p,
        // Students see only their own contribution; supervisors only their
        // interns'. The shared project context itself is group-wide.
        contributions: p.contributions.filter((c) =>
          actor.role === "student"
            ? c.studentId === actor.studentId
            : ids.has(c.studentId),
        ),
      })),
  };
}
