import { z } from "zod";
import { mutationNames, type MutationName } from "@/domain/portal/snapshot";
import { HttpError } from "./security";
const text = z.string().max(30000),
  id = z.string().min(1).max(150),
  role = z.enum(["student", "supervisor", "coordinator"]);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(value + "T12:00:00Z");
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  });
const email = z
  .email()
  .max(254)
  .transform((s) => s.trim().toLowerCase());
const department = z.enum([
  "Engineering",
  "QA",
  "Design",
  "Marketing",
  "Operations",
  "Other",
]);
const optionalText = text.optional();
const studentFields = {
  studentNumber: id,
  name: z.string().min(1).max(120),
  email,
  course: text,
  section: optionalText,
  schoolYear: optionalText,
  requiredHours: z.number().positive().max(10000),
  companyId: text,
  supervisorId: id.nullable(),
  position: optionalText,
  department: department.optional(),
  startDate: date.nullable().optional(),
  endDate: date.nullable().optional(),
  workMode: z.enum(["onsite", "hybrid", "remote"]).optional(),
};
const supervisorFields = {
  name: z.string().min(1).max(120),
  email,
  companyId: id,
  title: optionalText,
  department: department.optional(),
  capacity: z.number().int().min(1).max(1000).optional(),
  idNumber: optionalText,
  phone: optionalText,
  salutation: optionalText,
  schoolYear: optionalText,
};
const coordinatorFields = {
  name: z.string().min(1).max(120),
  email,
  title: optionalText,
  department: optionalText,
  idNumber: optionalText,
};
const journalInput = z
  .object({
    date,
    hours: z.number().finite().min(0),
    tasks: text,
    learnings: text,
  })
  .strict();
const jsonObject = z.record(z.string(), z.unknown());
const schoolIdentity = z
  .object({
    name: z.string().min(1).max(200),
    shortName: z.string().min(1).max(24),
    tagline: text,
    address: text,
    logoDataUrl: z
      .string()
      .max(50000)
      .nullable()
      .transform((value) => value ?? undefined),
    bannerDataUrl: z
      .string()
      .max(300000)
      .nullable()
      .transform((value) => value ?? undefined),
    heroImage: z
      .string()
      .max(300000)
      .nullable()
      .transform((value) => value ?? undefined),
    themePreset: z.enum([
      "azure-blue",
      "onyx-gold",
      "forest-green",
      "crimson-maroon",
      "royal-navy",
      "burnt-orange",
      "custom",
    ]),
    customColors: z
      .object({
        primary: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        deep: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        light: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      })
      .strict(),
    accentColor: z.union([
      z.string().regex(/^#[0-9a-fA-F]{6}$/),
      z.enum(["sage", "terracotta", "slate", "sand", "clay"]),
    ]),
    visibleCards: z
      .object({
        timeClock: z.boolean(),
        draftingRoom: z.boolean(),
        timesheet: z.boolean(),
        evaluations: z.boolean(),
      })
      .strict(),
    journalCadence: z.enum(["daily", "weekly", "twice-weekly"]),
  })
  .partial()
  .strict();
const schemas: Partial<Record<MutationName, z.ZodType>> = {
  updateSchoolIdentity: z.tuple([schoolIdentity]),
  resetSchoolIdentity: z.tuple([]),
  updateEvaluationSheets: z.tuple([
    z.array(
      z
        .object({
          id: z.string().min(1).max(80),
          title: z.string().trim().min(1).max(200),
          mode: z.enum(["weighted", "scale"]),
          scaleLabels: z.array(z.string().max(40)).max(8).optional(),
          freeTextPrompt: z.string().max(200).optional(),
          criteria: z
            .array(
              z
                .object({
                  id: z.string().min(1).max(80),
                  group: z.string().max(120).optional(),
                  label: z.string().min(1).max(300),
                  help: z.string().max(300).optional(),
                  max: z.number().min(1).max(100),
                })
                .strict(),
            )
            .min(1)
            .max(100),
        })
        .strict(),
    ),
  ]),
  upsertCompany: z.tuple([
    z
      .object({
        name: z.string().trim().min(1).max(200),
        address: optionalText,
        industry: optionalText,
        contactName: optionalText,
        contactSalutation: optionalText,
        contactPosition: optionalText,
        contactPhone: optionalText,
        contactEmail: optionalText,
        schoolYear: optionalText,
        description: optionalText,
        history: optionalText,
        mission: optionalText,
        vision: optionalText,
        coreValues: optionalText,
        orgStructure: optionalText,
        departments: optionalText,
        policies: optionalText,
        facilities: optionalText,
        technology: optionalText,
        logoDataUrl: z
          .string()
          .max(400000)
          .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/)
          .optional(),
      })
      .strict(),
  ]),
  createPlacementGroup: z.tuple([
    z
      .object({
        name: z.string().trim().min(1).max(200),
        companyId: id,
        supervisorIds: z.array(id).max(50),
        studentIds: z.array(id).max(200),
        cycle: optionalText,
      })
      .strict(),
  ]),
  updatePlacementGroup: z.tuple([
    id,
    z
      .object({
        name: z.string().trim().min(1).max(200).optional(),
        companyId: id.optional(),
        supervisorIds: z.array(id).max(50).optional(),
        studentIds: z.array(id).max(200).optional(),
        cycle: optionalText,
      })
      .strict(),
  ]),
  deletePlacementGroup: z.tuple([id]),
  saveSharedProject: z.tuple([
    z
      .object({
        id: id.optional(),
        groupId: id,
        title: z.string().trim().min(1).max(200),
        background: z.string().max(20000),
        requirement: z.string().max(20000),
        objective: z.string().max(20000),
        startDate: date.nullable().optional(),
        endDate: date.nullable().optional(),
        description: z.string().max(20000),
        technologies: optionalText,
        contributions: z
          .array(
            z
              .object({
                studentId: id,
                role: z.string().max(200),
                tasks: z.string().max(20000),
                outputs: z.string().max(20000),
              })
              .strict(),
          )
          .max(200),
      })
      .strict(),
  ]),
  deleteSharedProject: z.tuple([id]),
  createStudent: z.tuple([z.object(studentFields).strict()]),
  updateStudent: z.tuple([
    id,
    z
      .object({ ...studentFields, status: z.enum(["active", "inactive"]) })
      .partial()
      .strict(),
  ]),
  createSupervisor: z.tuple([z.object(supervisorFields).strict()]),
  updateSupervisor: z.tuple([
    id,
    z
      .object({ ...supervisorFields, status: z.enum(["active", "inactive"]) })
      .partial()
      .strict(),
  ]),
  createCoordinator: z.tuple([z.object(coordinatorFields).strict()]),
  updateCoordinator: z.tuple([
    id,
    z
      .object({ ...coordinatorFields, status: z.enum(["active", "inactive"]) })
      .partial()
      .strict(),
  ]),
  setAccountStatus: z.tuple([
    role,
    id,
    z.enum(["active", "invited", "disabled"]),
  ]),
  resetAccountCredentials: z.tuple([role, id]),
  createJournal: z.tuple([
    journalInput.extend({ studentId: id, submit: z.boolean() }),
  ]),
  updateJournalDraft: z.tuple([id, journalInput]),
  submitJournal: z.tuple([id]),
  approveJournal: z.tuple([id]),
  rejectJournal: z.tuple([id, z.string().trim().min(1).max(3000)]),
  clockIn: z.tuple([id, role, optionalText]).or(z.tuple([id, role])),
  clockOut: z.tuple([id, optionalText]).or(z.tuple([id])),
  deleteTimeLog: z.tuple([id]),
  requestTimeCorrection: z.tuple([
    id,
    z.string().datetime({ offset: true }),
    z.string().trim().min(5).max(1000),
  ]),
  reviewTimeCorrection: z
    .tuple([
      id,
      id,
      z.enum(["approved", "rejected"]),
      z.string().trim().max(1000),
    ])
    .or(z.tuple([id, id, z.enum(["approved", "rejected"])])),
  addManualTimeLog: z.tuple([
    z
      .object({
        userId: id,
        role,
        clockInAt: text,
        clockOutAt: text,
        /** A reason is mandatory so the supervisor sees why the row exists. */
        note: z.string().trim().min(5).max(1000),
      })
      .strict(),
  ]),
  saveEvaluation: z.tuple([
    z
      .object({
        id: id.optional(),
        studentId: id,
        supervisorId: id,
        term: text,
        sheetId: id.optional(),
        scores: z.record(z.string().max(80), z.number().min(0).max(5)).optional(),
        comments: text.optional(),
        qualityOfWork: z.number().int().min(0).max(5).optional(),
        jobKnowledge: z.number().int().min(0).max(5).optional(),
        dependability: z.number().int().min(0).max(5).optional(),
        strengths: optionalText,
        weaknesses: optionalText,
        recommendations: optionalText,
        submit: z.boolean(),
      })
      .strict(),
  ]),
  deleteEvaluation: z.tuple([id]),
};
export const commandSchema = z
  .object({
    action: z.enum(mutationNames),
    args: z.array(z.unknown()).max(4),
    ids: z.array(z.uuid()).max(100),
    requestId: z.uuid(),
  })
  .strict();
export type Command = z.infer<typeof commandSchema>;

export function validateCommandArguments(command: Command) {
  const schema = schemas[command.action];
  if (!schema) throw new HttpError(400, "Unsupported command.");
  const parsed = schema.safeParse(command.args);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
    throw new HttpError(
      400,
      `Check the form: ${issue?.message ?? "invalid input"}${where}`,
    );
  }
  command.args = parsed.data as unknown[];
}
