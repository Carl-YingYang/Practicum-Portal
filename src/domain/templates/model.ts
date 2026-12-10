import { z } from "zod";
import { sectionTemplates, type ReportSection } from "@/domain/reports/model";
export const templateSectionSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{0,49}$/),
    title: z.string().trim().min(1).max(200),
    instructions: z.string().max(3000),
    kind: z.enum(["narrative", "journals", "forms", "attendance", "evidence"]),
    required: z.boolean(),
    respondent: z.enum(["student", "supervisor", "coordinator"]),
    pageBreak: z.boolean(),
    formIds: z.array(z.string().min(1).max(100)).max(20),
    /** Guided mini-tasks: the student answers each prompt separately and the
     * portal assembles them into one coherent section in the final document. */
    prompts: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z][a-z0-9_]{0,49}$/),
            title: z.string().trim().min(1).max(200),
            prompt: z.string().max(2000),
          })
          .strict(),
      )
      .max(14)
      .optional(),
  })
  .strict();
export const templateSchema = z
  .object({
    contextVersion: z.literal(1).optional(),
    cycle: z.string().trim().max(120).optional(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(3000),
    allowStudentExtras: z.boolean(),
    sections: z.array(templateSectionSchema).min(1).max(50),
  })
  .strict();
export type TemplateContent = z.infer<typeof templateSchema>;
export type TemplateSection = z.infer<typeof templateSectionSchema>;
export interface TemplateBinding {
  contextual?: boolean;
  cycle?: string;
  reportId?: string;
  assignments?: Record<string, Record<string, string>>;
  hasExample?: boolean;
  versionId: string;
  templateId: string;
  number: number;
  title: string;
  dueDate: string | null;
  allowStudentExtras: boolean;
  sections: TemplateSection[];
}
export interface TemplateRecord {
  id: string;
  revision: number;
  content: TemplateContent;
  archived: boolean;
  wordName: string | null;
  exampleName: string | null;
  slots: string[];
  preview: string[];
  versions: {
    id: string;
    number: number;
    title: string;
    publishedAt: string;
    assignments: number;
  }[];
}
export const metadataSlots = [
  "report_title",
  "student_name",
  "student_number",
  "course",
  "company_name",
  "company_address",
  "supervisor_name",
  "school_name",
  "placement_start",
  "placement_end",
  "required_hours",
  "completed_hours",
  "report_date",
] as const;
export function pilotContent(): TemplateContent {
  return {
    contextVersion: 1,
    title: "Practicum Report",
    description:
      "Word-first practicum format based on the supplied sample. Keep the filled reference separate from the blank official format.",
    allowStudentExtras: false,
    // The pilot Word document predates the shared-project section; course
    // starters and layout sync add it where the format supports it.
    sections: sectionTemplates
      .filter((t) => t.key !== "project")
      .map((t) => ({
        key: t.key,
        title: t.title,
        instructions: t.prompt,
        kind: t.kind,
        required: t.required,
        respondent: t.kind === "forms" ? "supervisor" : "student",
        pageBreak: true,
        formIds: [],
        ...(t.prompts ? { prompts: t.prompts } : {}),
      })),
  };
}

/** Course-neutral starter libraries: the coordinator picks a program and gets
 * a ready section catalog with guided mini-tasks; every section stays
 * editable and new programs are configured without code changes. */
export const courseStarters: {
  id: string;
  label: string;
  sections: {
    key: string;
    title: string;
    instructions: string;
    kind: TemplateSection["kind"];
    respondent: TemplateSection["respondent"];
    required: boolean;
  }[];
}[] = [
  {
    id: "bscs",
    label: "BSCS — Computer Science",
    sections: [
      { key: "acknowledgments", title: "Acknowledgments", instructions: "Acknowledge the people and organizations who supported your practicum.", kind: "narrative", respondent: "student", required: true },
      { key: "introduction", title: "Introduction", instructions: "Explain the practicum purpose, objectives, placement and duration.", kind: "narrative", respondent: "student", required: true },
      { key: "company", title: "Company Overview", instructions: "Shared company profile information is inserted automatically; verify and complete it.", kind: "narrative", respondent: "coordinator", required: true },
      { key: "organization", title: "Organizational Structure", instructions: "Explain the organizational structure and each relevant role.", kind: "narrative", respondent: "coordinator", required: false },
      { key: "assignment", title: "Work Assignment and Contributions", instructions: "Complete each guided task below.", kind: "narrative", respondent: "student", required: true },
      { key: "systems", title: "Systems and Applications Worked On", instructions: "Describe the systems or applications you worked on and your role in each.", kind: "narrative", respondent: "student", required: true },
      { key: "database_activities", title: "Database and System Activities", instructions: "Describe database design, queries, migrations or system administration you performed.", kind: "narrative", respondent: "student", required: false },
      { key: "testing_documentation", title: "Testing and Documentation", instructions: "Describe testing work, defect reports and documentation you produced.", kind: "narrative", respondent: "student", required: false },
      { key: "pictorial", title: "Pictorial", instructions: "Upload activity photographs with dates and descriptive captions.", kind: "evidence", respondent: "student", required: false },
      { key: "journals", title: "Practicum Journals", instructions: "Assembled from your saved journal entries.", kind: "journals", respondent: "student", required: true },
      { key: "reflection", title: "Reflection and Self-Assessment", instructions: "Complete each guided reflection task.", kind: "narrative", respondent: "student", required: true },
      { key: "recommendations", title: "Recommendations", instructions: "Complete each feedback task.", kind: "narrative", respondent: "student", required: true },
      { key: "evaluations", title: "Evaluation Forms", instructions: "Includes approved linked form responses and supervisor evaluations.", kind: "forms", respondent: "supervisor", required: false },
      { key: "attendance", title: "Summary of Attendance", instructions: "Assembled from completed clock records; running sessions are excluded.", kind: "attendance", respondent: "student", required: true },
    ],
  },
  {
    id: "bsit",
    label: "BSIT — Information Technology",
    sections: [
      { key: "acknowledgments", title: "Acknowledgments", instructions: "Acknowledge the people and organizations who supported your practicum.", kind: "narrative", respondent: "student", required: true },
      { key: "introduction", title: "Introduction", instructions: "Explain the practicum purpose, objectives, placement and duration.", kind: "narrative", respondent: "student", required: true },
      { key: "company", title: "Company Overview", instructions: "Shared company profile information is inserted automatically; verify and complete it.", kind: "narrative", respondent: "coordinator", required: true },
      { key: "technology", title: "Technology and Scope of Work", instructions: "Describe the technologies actually used and the office workflow.", kind: "narrative", respondent: "coordinator", required: false },
      { key: "assignment", title: "Work Assignment and Contributions", instructions: "Complete each guided task below.", kind: "narrative", respondent: "student", required: true },
      { key: "technical_tasks", title: "Technical Tasks and Support Work", instructions: "Describe hardware, network, support or development tasks you performed.", kind: "narrative", respondent: "student", required: true },
      { key: "pictorial", title: "Pictorial", instructions: "Upload activity photographs with dates and descriptive captions.", kind: "evidence", respondent: "student", required: false },
      { key: "journals", title: "Practicum Journals", instructions: "Assembled from your saved journal entries.", kind: "journals", respondent: "student", required: true },
      { key: "reflection", title: "Reflection and Self-Assessment", instructions: "Complete each guided reflection task.", kind: "narrative", respondent: "student", required: true },
      { key: "recommendations", title: "Recommendations", instructions: "Complete each feedback task.", kind: "narrative", respondent: "student", required: true },
      { key: "evaluations", title: "Evaluation Forms", instructions: "Includes approved linked form responses and supervisor evaluations.", kind: "forms", respondent: "supervisor", required: false },
      { key: "attendance", title: "Summary of Attendance", instructions: "Assembled from completed clock records; running sessions are excluded.", kind: "attendance", respondent: "student", required: true },
    ],
  },
  {
    id: "bsed",
    label: "BSEd — Secondary Education",
    sections: [
      { key: "acknowledgments", title: "Acknowledgments", instructions: "Acknowledge the cooperating school and mentors who guided you.", kind: "narrative", respondent: "student", required: true },
      { key: "introduction", title: "Introduction", instructions: "Explain the field study purpose, the cooperating school and your duration.", kind: "narrative", respondent: "student", required: true },
      { key: "company", title: "Cooperating School Overview", instructions: "Shared school profile information is inserted automatically; verify and complete it.", kind: "narrative", respondent: "coordinator", required: true },
      { key: "classroom_observations", title: "Classroom Observations", instructions: "Record the classes you observed: subject, grade level, strategies seen and notes.", kind: "narrative", respondent: "student", required: true },
      { key: "lesson_planning", title: "Lesson Planning", instructions: "Describe the lesson plans you prepared, the subjects and the learning competencies.", kind: "narrative", respondent: "student", required: true },
      { key: "demonstration_teaching", title: "Demonstration Teaching", instructions: "Describe your demonstration lessons and how you assessed learner understanding.", kind: "narrative", respondent: "student", required: true },
      { key: "instructional_materials", title: "Instructional Materials", instructions: "List and describe the materials you developed and how learners used them.", kind: "narrative", respondent: "student", required: false },
      { key: "classroom_management", title: "Classroom Management", instructions: "Describe the routines and management strategies you applied.", kind: "narrative", respondent: "student", required: false },
      { key: "assessment_activities", title: "Assessment Activities", instructions: "Describe formative and summative assessment tasks you administered.", kind: "narrative", respondent: "student", required: false },
      { key: "pictorial", title: "Pictorial", instructions: "Upload documentation photographs with dates and captions. Do not upload identifiable images of minors without consent.", kind: "evidence", respondent: "student", required: false },
      { key: "journals", title: "Practicum Journals", instructions: "Assembled from your saved journal entries.", kind: "journals", respondent: "student", required: true },
      { key: "teaching_reflection", title: "Teaching Reflection", instructions: "Reflect on your growth as a beginning teacher.", kind: "narrative", respondent: "student", required: true },
      { key: "recommendations", title: "Recommendations", instructions: "Complete each feedback task.", kind: "narrative", respondent: "student", required: true },
      { key: "evaluations", title: "Evaluation Forms", instructions: "Includes approved linked form responses and the cooperating teacher's evaluation.", kind: "forms", respondent: "supervisor", required: false },
      { key: "attendance", title: "Summary of Attendance", instructions: "Assembled from completed clock records; running sessions are excluded.", kind: "attendance", respondent: "student", required: true },
    ],
  },
  {
    id: "beed",
    label: "BEEd — Elementary Education",
    sections: [
      { key: "acknowledgments", title: "Acknowledgments", instructions: "Acknowledge the cooperating school and mentors who guided you.", kind: "narrative", respondent: "student", required: true },
      { key: "introduction", title: "Introduction", instructions: "Explain the field study purpose, the cooperating school and your duration.", kind: "narrative", respondent: "student", required: true },
      { key: "company", title: "Cooperating School Overview", instructions: "Shared school profile information is inserted automatically; verify and complete it.", kind: "narrative", respondent: "coordinator", required: true },
      { key: "classroom_observations", title: "Classroom Observations", instructions: "Record the classes you observed: subject, grade level, strategies seen and notes.", kind: "narrative", respondent: "student", required: true },
      { key: "lesson_planning", title: "Lesson Planning", instructions: "Describe the lesson plans you prepared and the learning competencies.", kind: "narrative", respondent: "student", required: true },
      { key: "demonstration_teaching", title: "Demonstration Teaching", instructions: "Describe your demonstration lessons and learner engagement strategies.", kind: "narrative", respondent: "student", required: true },
      { key: "learner_engagement", title: "Learner Engagement", instructions: "Describe activities that kept young learners engaged and how you adapted them.", kind: "narrative", respondent: "student", required: false },
      { key: "pictorial", title: "Pictorial", instructions: "Upload documentation photographs with dates and captions. Do not upload identifiable images of minors without consent.", kind: "evidence", respondent: "student", required: false },
      { key: "journals", title: "Practicum Journals", instructions: "Assembled from your saved journal entries.", kind: "journals", respondent: "student", required: true },
      { key: "teaching_reflection", title: "Teaching Reflection", instructions: "Reflect on your growth as a beginning teacher.", kind: "narrative", respondent: "student", required: true },
      { key: "recommendations", title: "Recommendations", instructions: "Complete each feedback task.", kind: "narrative", respondent: "student", required: true },
      { key: "evaluations", title: "Evaluation Forms", instructions: "Includes approved linked form responses and the cooperating teacher's evaluation.", kind: "forms", respondent: "supervisor", required: false },
      { key: "attendance", title: "Summary of Attendance", instructions: "Assembled from completed clock records; running sessions are excluded.", kind: "attendance", respondent: "student", required: true },
    ],
  },
  {
    id: "bsba",
    label: "BSBA — Business Administration",
    sections: [
      { key: "acknowledgments", title: "Acknowledgments", instructions: "Acknowledge the people and organizations who supported your practicum.", kind: "narrative", respondent: "student", required: true },
      { key: "introduction", title: "Introduction", instructions: "Explain the practicum purpose, objectives, placement and duration.", kind: "narrative", respondent: "student", required: true },
      { key: "company", title: "Company Overview", instructions: "Shared company profile information is inserted automatically; verify and complete it.", kind: "narrative", respondent: "coordinator", required: true },
      { key: "department_assignment", title: "Department Assignment", instructions: "Describe the department you were assigned to and its function in the company.", kind: "narrative", respondent: "student", required: true },
      { key: "administrative_tasks", title: "Administrative Tasks", instructions: "Describe the administrative and office tasks you performed.", kind: "narrative", respondent: "student", required: true },
      { key: "client_interaction", title: "Customer and Client Interaction", instructions: "Describe how you handled customers, clients or partners.", kind: "narrative", respondent: "student", required: false },
      { key: "business_processes", title: "Business Processes", instructions: "Explain the business processes you observed or supported and how they connect.", kind: "narrative", respondent: "student", required: false },
      { key: "reports_documentation", title: "Reports and Documentation", instructions: "Describe the reports, filings or records you prepared.", kind: "narrative", respondent: "student", required: false },
      { key: "pictorial", title: "Pictorial", instructions: "Upload activity photographs with dates and descriptive captions.", kind: "evidence", respondent: "student", required: false },
      { key: "journals", title: "Practicum Journals", instructions: "Assembled from your saved journal entries.", kind: "journals", respondent: "student", required: true },
      { key: "reflection", title: "Reflection and Self-Assessment", instructions: "Complete each guided reflection task.", kind: "narrative", respondent: "student", required: true },
      { key: "recommendations", title: "Recommendations", instructions: "Complete each feedback task.", kind: "narrative", respondent: "student", required: true },
      { key: "evaluations", title: "Evaluation Forms", instructions: "Includes approved linked form responses and supervisor evaluations.", kind: "forms", respondent: "supervisor", required: false },
      { key: "attendance", title: "Summary of Attendance", instructions: "Assembled from completed clock records; running sessions are excluded.", kind: "attendance", respondent: "student", required: true },
    ],
  },
  {
    id: "hospitality",
    label: "Hospitality — Hotel & Restaurant Programs",
    sections: [
      { key: "acknowledgments", title: "Acknowledgments", instructions: "Acknowledge the establishment and mentors who guided you.", kind: "narrative", respondent: "student", required: true },
      { key: "introduction", title: "Introduction", instructions: "Explain the practicum purpose, the establishment and your rotation schedule.", kind: "narrative", respondent: "student", required: true },
      { key: "company", title: "Establishment Overview", instructions: "Shared profile information is inserted automatically; verify and complete it.", kind: "narrative", respondent: "coordinator", required: true },
      { key: "front_office_rotation", title: "Front Office Rotation", instructions: "Describe your front office duties: check-in/out, reservations and guest assistance.", kind: "narrative", respondent: "student", required: false },
      { key: "food_beverage", title: "Food and Beverage Rotation", instructions: "Describe your F&B duties: service standards, setup and guest handling.", kind: "narrative", respondent: "student", required: false },
      { key: "housekeeping_ops", title: "Housekeeping Operations", instructions: "Describe housekeeping standards, room checks and safety practices you performed.", kind: "narrative", respondent: "student", required: false },
      { key: "guest_services", title: "Guest Services and Feedback", instructions: "Describe how you handled guest requests, complaints and feedback.", kind: "narrative", respondent: "student", required: false },
      { key: "sanitation_safety", title: "Sanitation and Safety Practices", instructions: "Describe hygiene, sanitation and safety protocols you followed.", kind: "narrative", respondent: "student", required: false },
      { key: "pictorial", title: "Pictorial", instructions: "Upload activity photographs with dates and descriptive captions.", kind: "evidence", respondent: "student", required: false },
      { key: "journals", title: "Practicum Journals", instructions: "Assembled from your saved journal entries.", kind: "journals", respondent: "student", required: true },
      { key: "reflection", title: "Reflection and Self-Assessment", instructions: "Complete each guided reflection task.", kind: "narrative", respondent: "student", required: true },
      { key: "recommendations", title: "Recommendations", instructions: "Complete each feedback task.", kind: "narrative", respondent: "student", required: true },
      { key: "evaluations", title: "Evaluation Forms", instructions: "Includes approved linked form responses and supervisor evaluations.", kind: "forms", respondent: "supervisor", required: false },
      { key: "attendance", title: "Summary of Attendance", instructions: "Assembled from completed clock records; running sessions are excluded.", kind: "attendance", respondent: "student", required: true },
    ],
  },
];

/** Compose a starter TemplateContent; guided mini-tasks ride along for
 * sections that define them in the section catalog. */
export function starterContent(id: string): TemplateContent | null {
  const starter = courseStarters.find((s) => s.id === id);
  if (!starter) return null;
  return {
    contextVersion: 1,
    title: "Practicum Report",
    description:
      "Course starter template. Adjust sections, instructions and respondents before publishing.",
    allowStudentExtras: false,
    sections: starter.sections.map((s) => {
      const catalog = sectionTemplates.find((t) => t.key === s.key);
      return {
        key: s.key,
        title: s.title,
        instructions: s.instructions,
        kind: s.kind,
        required: s.required,
        respondent: s.respondent,
        pageBreak: true,
        formIds: [],
        ...(catalog?.prompts ? { prompts: catalog.prompts } : {}),
      };
    }),
  };
}
export function templateErrors(content: TemplateContent, slots: string[]) {
  const errors: string[] = [];
  const keys = content.sections.map((s) => s.key);
  if (new Set(keys).size !== keys.length)
    errors.push("Section keys must be unique.");
  const expected = new Set<string>([
    ...metadataSlots,
    ...keys.map((k) => `section_${k}`),
    ...(content.allowStudentExtras ? ["extra_sections"] : []),
  ]);
  for (const key of keys)
    if (!slots.includes(`section_${key}`))
      errors.push(`Missing Word placeholder {{section_${key}}}.`);
  if (content.allowStudentExtras && !slots.includes("extra_sections"))
    errors.push("Student extras need {{extra_sections}} in Word.");
  for (const slot of slots)
    if (!expected.has(slot))
      errors.push(`Unknown or removed Word placeholder {{${slot}}}.`);
  return errors;
}
export function assignedSections(
  content: TemplateContent,
  studentId: string,
  uuid: () => string,
): ReportSection[] {
  return content.sections.map((s) => ({
    id: uuid(),
    template: s.key,
    title: s.title,
    kind: s.kind,
    studentId,
    body: "",
    required: s.required,
    // Coordinator-selected sections appear by default; optional ones can be excluded.
    included: true,
    status: "draft",
    reviewNote: "",
    reviewedAt: null,
  }));
}
