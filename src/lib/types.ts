// ============================================================
// Practicum Evaluation Portal — Domain Types
// Single source of truth for the MVP mock implementation.
// ============================================================
export type Role = "student" | "supervisor" | "coordinator";
// ============================================================
// School Entity & Branding
// Per-school branding (accent, logo, hero images) customized by
// supervisors. Students/coordinators see their assigned school's
// branding; supervisors with multi-school interns see the default.
// ============================================================
/** Editorial accent palette — calm, muted, warm. */
export type AccentColor = "sage" | "terracotta" | "slate" | "sand" | "clay";
/** A school with its branding configuration. */
export interface School {
  id: string;
  name: string;
  shortName: string;
  tagline: string;
  /** Editorial accent color. */
  accentColor: AccentColor;
  /** Optional logo as a data URL (PNG/JPEG, ≤ 30KB). */
  logoDataUrl?: string;
  /** Optional hero images as data URLs (≤ 200KB each, max 3). Empty = use defaults. */
  heroImages: string[];
  /** When true, this is the system default (Practo) — flat hero slideshow. */
  isDefault?: boolean;
  /** Card visibility order for the student bento dashboard. */
  visibleCards: string[];
}
/** Default Practo school ID. */
export const DEFAULT_SCHOOL_ID = "practo";
/** Default visible cards for a new school. */
export const DEFAULT_VISIBLE_CARDS: string[] = [
  "time_clock",
  "drafting_room",
  "timesheet",
  "evaluations",
];
/** Accent → hex color map (for CSS custom properties). */
export const ACCENT_HEX: Record<
  AccentColor,
  {
    base: string;
    soft: string;
  }
> = {
  sage: { base: "#5f8b7a", soft: "#e8f0ec" },
  terracotta: { base: "#c47a5a", soft: "#f5e8e0" },
  slate: { base: "#64748b", soft: "#e2e8f0" },
  sand: { base: "#b89968", soft: "#f5efe0" },
  clay: { base: "#a67b6b", soft: "#f0e6e0" },
};
export const ACCENT_OPTIONS: {
  value: AccentColor;
  label: string;
}[] = [
  { value: "sage", label: "Sage" },
  { value: "terracotta", label: "Terracotta" },
  { value: "slate", label: "Slate" },
  { value: "sand", label: "Sand" },
  { value: "clay", label: "Clay" },
];
// ============================================================
// School Identity (legacy — still used by the school-identity-card
// component and coordinator settings. Will be migrated to School.)
// ============================================================
/** A built-in theme preset key, or "custom" for coordinator-picked colors. */
export type SchoolThemePreset =
  | "azure-blue"
  | "onyx-gold"
  | "forest-green"
  | "crimson-maroon"
  | "royal-navy"
  | "burnt-orange"
  | "custom";
export interface SchoolIdentity {
  journalCadence?: "daily" | "weekly" | "twice-weekly";
  /** Full institution name, e.g. "Your University Name". */
  name: string;
  /** Short abbreviation shown in collapsed sidebar, e.g. "ABC". */
  shortName: string;
  /** A one-line descriptor under the name. */
  tagline: string;
  /** Physical address line. */
  address: string;
  /** Optional logo as a data URL (PNG/JPEG, ≤ 30KB after compression). */
  logoDataUrl?: string;
  /** Optional hero banner as a data URL (JPEG, ≤ 200KB). */
  bannerDataUrl?: string;
  /** Which preset palette to use, or "custom". */
  themePreset: SchoolThemePreset;
  /** When themePreset === "custom", the coordinator's picked colors. */
  customColors?: {
    /** Primary secondary-accent/chart color, hex. */
    primary: string;
    /** Deep secondary chart color, hex. */
    deep: string;
    /** Pale accent for highlights, hex. */
    light: string;
  };
  /** Accent color for highlights — hex. One of: sage, terracotta, slate, sand, clay, or a custom hex. */
  accentColor?: string;
  /** Single hero image as data URL (JPEG/PNG, ≤ 200KB). Replaces the old 3-image slideshow. */
  heroImage?: string;
  /** Default automatic time-out ("HH:MM", Philippine time) for forgotten
   * open sessions. The student can still pick their own when clocking in. */
  autoOutTime?: string;
  /** Which dashboard cards are visible to students. */
  visibleCards?: {
    timeClock: boolean;
    draftingRoom: boolean;
    timesheet: boolean;
    evaluations: boolean;
  };
  /** Course list offered to registering students. */
  courses?: string[];
  /** Section list offered to registering students. */
  sections?: string[];
  /** Auto-filled at registration from coordinator settings. */
  defaultSchoolYear?: string;
  defaultRequiredHours?: number;

}
export interface User {
  /** Testing-only label, derived from the actual seeded records. */
  demoScenario?: string;
  id: string;
  name: string;
  email: string;
  role: Role;
  /** link to the role-specific record */
  studentId?: string;
  supervisorId?: string;
  coordinatorId?: string;
  /** Public student/employee identifier; it is not a password. */
  idNumber?: string;
  /** Account lifecycle snapshot for the signed-in user (undefined = active). */
  accountStatus?: AccountStatus;
  /** When true, the portal routes this session to the first-login gate. */
  mustChangePassword?: boolean;
  /** initials avatar background */
  avatarColor: string;
}
export type StudentStatus = "active" | "completed" | "withdrawn" | "inactive";
/**
 * Prototype account lifecycle (controlled provisioning — no public
 * self-registration). Seeds are implicitly "active".
 *  - invited: provisioned by the Coordinator with a one-time temporary
 *    password; the user must change it at first sign-in.
 *  - active: signed in and set a personal password.
 *  - disabled: cannot sign in; records are preserved.
 */
export type AccountStatus = "invited" | "active" | "pending" | "disabled";
export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  invited: "Invited",
  active: "Active",
  pending: "Pending approval",
  disabled: "Disabled",
};
/**
 * Account lifecycle fields. A newly generated temporary password exists only
 * during the provisioning command; saved profiles and API snapshots omit it.
 */
export interface AccountCredentials {
  /** Account lifecycle. Legacy/seed records omit it, which means "active". */
  accountStatus?: AccountStatus;
  /** When true, the next sign-in is routed to the first-login password change. */
  mustChangePassword?: boolean;
  /** Transient temporary password during provisioning; never saved in profiles. */
  password?: string;
}
/** Result of the server first-login password change. */
export type FirstLoginPasswordResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      reason: "no-session" | "bad-temp" | "weak-password";
    };
/** One account summary row for the credentials CSV export. */
export interface CredentialCsvRow {
  name: string;
  email: string;
  userId: string;
  role: Role;
  status: AccountStatus;
  tempPassword: string;
}
/** Department enum — shared between Student and Supervisor for matching. */
export type Department =
  | "Engineering"
  | "QA"
  | "Design"
  | "Marketing"
  | "Operations"
  | "Other";
export const DEPARTMENTS: Department[] = [
  "Engineering",
  "QA",
  "Design",
  "Marketing",
  "Operations",
  "Other",
];
export const DEPARTMENT_LABELS: Record<Department, string> = {
  Engineering: "Engineering",
  QA: "QA",
  Design: "Design",
  Marketing: "Marketing",
  Operations: "Operations",
  Other: "Other",
};
export type WorkMode = "onsite" | "hybrid" | "remote";
export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  onsite: "Onsite",
  hybrid: "Hybrid",
  remote: "Remote",
};
export interface Student extends AccountCredentials {
  id: string;
  studentNumber: string;
  name: string;
  email: string;
  course: string;
  /** Section / block the student belongs to (e.g. "BSCS 3-1", "BSCS 3-2"). Free-text. */
  section?: string;
  /**
   * School year / batch the student belongs to (e.g. "2024-2025 Summer",
   * "2025-2026 2nd Semester"). Mirrors the Company List.xlsx "School Year"
   * column. Free-text so coordinators can define new batches.
   */
  schoolYear?: string;
  requiredHours: number;
  loggedHours: number;
  companyId: string;
  supervisorId: string | null;
  status: StudentStatus;
  /** What the intern does at the company (e.g. "Frontend Developer Intern"). */
  position: string;
  /** Department/team they sit in — used for matching to a supervisor. */
  department: Department;
  /** Placement start date (ISO). */
  startDate: string | null;
  /** Placement end date (ISO). */
  endDate: string | null;
  /** Where the intern works. */
  workMode: WorkMode;
  /** School this student belongs to (drives branding). Defaults to "practo". */
  schoolId: string;
  createdAt: string;
}
export interface Company {
  id: string;
  name: string;
  /** Legacy single-line address (e.g. "Sample City, Philippines"). */
  address?: string;
  /** Business industry (e.g. "Technology"). */
  industry?: string;
  /** Full street address line (unit number + street). */
  addressLine?: string;
  /** Barangay component of the address. */
  barangay?: string;
  /** City / Municipality. */
  city?: string;
  /** Province. */
  province?: string;
  /** Contact person full name (e.g. "Andres P. Bonifacio"). */
  contactName?: string;
  /** Contact person salutation (e.g. "Engr.", "Ms.", "Hon."). */
  contactSalutation?: string;
  /** Contact person position / title (e.g. "HR Manager"). */
  contactPosition?: string;
  /** Contact person phone number. */
  contactPhone?: string;
  /** Contact person email address. */
  contactEmail?: string;
  /**
   * School year / batch this company partnership is associated with
   * (e.g. "2024-2025 Summer", "2025-2026 2nd Semester"). Mirrors the
   * Company List.xlsx "School Year" column. Free-text.
   */
  schoolYear?: string;
  /** Shared practicum-site profile: brief general description. */
  description?: string;
  /** Shared practicum-site profile: brief history of the organization. */
  history?: string;
  /** Shared practicum-site profile: mission statement. */
  mission?: string;
  /** Shared practicum-site profile: vision statement. */
  vision?: string;
  /** Shared practicum-site profile: core values (one per line). */
  coreValues?: string;
  /** Shared practicum-site profile: organizational structure narrative. */
  orgStructure?: string;
  /** Shared practicum-site profile: departments or divisions served. */
  departments?: string;
  /** Shared practicum-site profile: common company policies. */
  policies?: string;
  /** Shared practicum-site profile: training facilities offered. */
  facilities?: string;
  /** Shared practicum-site profile: application of ICT / technology. */
  technology?: string;
  /** Company logo (data URL, PNG or JPEG, validated at update time). */
  logoDataUrl?: string;
}

/** One reusable practicum placement group: a host organization, its
 * supervisors and the students placed there for a cycle. Company profile
 * and shared projects are group-level; every student's own work,
 * attendance, journals, evaluations and evidence remain separate. */
export interface PlacementGroup {
  id: string;
  name: string;
  companyId: string;
  supervisorIds: string[];
  studentIds: string[];
  /** Practicum cycle or academic batch label. */
  cycle?: string;
  createdAt: string;
}

/** A shared team activity or project maintained once for a placement group.
 * Common context is reused in every member's report; each student's
 * contribution is stored separately. */
export interface SharedProject {
  id: string;
  groupId: string;
  title: string;
  background: string;
  /** Company requirement that motivated the project. */
  requirement: string;
  /** General objective of the project. */
  objective: string;
  startDate?: string;
  endDate?: string;
  description: string;
  technologies?: string;
  /** Individual contributions, one entry per participating student. */
  contributions: {
    studentId: string;
    role: string;
    tasks: string;
    outputs: string;
  }[];
  createdAt: string;
}
export type SupervisorStatus = "active" | "inactive";

/**
 * Default number of active interns a supervisor can mentor. Raised from 5 to
 * 30 in the stability phase; existing records are never changed silently —
 * legacy profiles without a capacity fall back to this value at read time.
 */
export const DEFAULT_SUPERVISOR_CAPACITY = 30;
export interface Supervisor extends AccountCredentials {
  id: string;
  name: string;
  email: string;
  companyId: string;
  status: SupervisorStatus;
  /** Their actual role at the company (e.g. "Senior Frontend Engineer"). */
  title: string;
  /** Department they mentor in — used for matching students. */
  department: Department;
  /** Max interns they will take. */
  capacity: number;
  /**
   * Public employee identifier. Auto-generated like "EMP-001"
   * if not provided. Displayed in the coordinator's user-management list
   * and shared with the supervisor as their login credential.
   */
  idNumber?: string;
  /** Contact phone number (for the company directory / CSV export). */
  phone?: string;
  /** Salutation (e.g. "Ms.", "Engr.", "Hon."). */
  salutation?: string;
  /**
   * School year / batch this supervisor is associated with
   * (e.g. "2024-2025 Summer", "2025-2026 2nd Semester"). Free-text.
   */
  schoolYear?: string;
  createdAt: string;
}
export type CoordinatorStatus = "active" | "inactive";
/** Academic department options for coordinators (university-side). */
export const COORDINATOR_DEPARTMENTS: string[] = [
  "Computer Studies",
  "Engineering",
  "Business",
  "Arts & Sciences",
  "Education",
  "Accountancy",
  "Other",
];
/** Coordinator — university staff who manage the practicum program. */
export interface Coordinator extends AccountCredentials {
  id: string;
  name: string;
  email: string;
  /** Their role/title at the university (e.g. "Practicum Coordinator"). */
  title: string;
  /** Academic department (e.g. "Computer Studies"). */
  department: string;
  status: CoordinatorStatus;
  /**
   * Public employee identifier. Auto-generated like "COORD-001"
   * if not provided. Coordinators also self-register and may pick their own.
   */
  idNumber?: string;
  /** initials avatar background */
  avatarColor: string;
  /** School this coordinator belongs to (drives branding). Defaults to "practo". */
  schoolId: string;
  createdAt: string;
}
export type EvaluationStatus = "draft" | "submitted";
export interface EvaluationCriterion {
  id: string;
  group?: string;
  label: string;
  help?: string;
  /** Weighted sheets: maximum points. Scale sheets: 5. */
  max: number;
}
export interface EvaluationSheet {
  id: string;
  title: string;
  mode: "weighted" | "scale";
  criteria: EvaluationCriterion[];
  scaleLabels?: string[];
  freeTextPrompt?: string;
}
export interface Evaluation {
  id: string;
  studentId: string;
  supervisorId: string;
  term: string;
  /** Official sheet this evaluation answers; set for new evaluations. */
  sheetId?: string;
  /** Scores keyed by criterion id (points for weighted, 1-5 for scale). */
  scores?: Record<string, number>;
  /** Legacy 1-5 ratings; sheet-based evaluations map a summary into these. */
  qualityOfWork: number;
  jobKnowledge: number;
  dependability: number;
  /** comments */
  strengths: string;
  weaknesses: string;
  recommendations: string;
  /** Free-text answer to the sheet's comments prompt. */
  comments?: string;
  status: EvaluationStatus;
  submittedAt: string | null;
  createdAt: string;
}
export type JournalStatus = "draft" | "pending" | "approved" | "rejected";
export interface Journal {
  cadence?: "daily" | "weekly" | "twice-weekly";
  id: string;
  studentId: string;
  date: string;
  hours: number;
  tasks: string;
  learnings: string;
  status: JournalStatus;
  rejectionReason?: string;
  reviewedBy?: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  /** v5 link-based model: Google Docs URL for this week's journal. */
  docUrl?: string;
}
// ------------------------------------------------------------
// v5 — Free-first tool integration (Phase 1)
// ------------------------------------------------------------
/** Day-of-week for weekly journal due dates. */
export type JournalDueDay =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";
/**
 * Per-cohort external tool configuration. Stored in the Zustand store and
 * saved in the school database aggregate. All URL fields are
 * optional (empty string = not connected). The portal works in
 * "disconnected" mode — the banner just shows 0/4.
 */
export interface ToolsConfig {
  driveFolderUrl: string;
  journalTemplateUrl: string;
  formUrl: string;
  formResponsesCsvUrl: string;
  jibbleInviteUrl: string;
  termStart: string;
  termEnd: string;
  journalDueDay: JournalDueDay;
  requiredHours: number;
}
/** Work time lives in ONE place: hours.ts (breaks excluded). */
export { sessionWorkMs } from "@/domain/attendance/hours";

/** Which of the 4 external tools are connected (derived from ToolsConfig). */
export type ToolKey = "drive" | "journalTemplate" | "form" | "jibble";
/**
 * A clock-in / clock-out time-tracking session for ANY user (student,
 * supervisor, or coordinator). While `clockOutAt` is null the session is
 * considered ACTIVE (the user is currently on the clock). `durationMs` is
 * finalised on clock-out.
 *
 * `userId` is the identifier of the clocking entity:
 *   - for a student → their student record id (e.g. "s1")
 *   - for a supervisor → their supervisor record id (e.g. "sup1")
 *   - for a coordinator → their user id (e.g. "u-coord")
 * `role` is denormalised for convenient grouping/filtering in monitoring views.
 */
/** One break inside a clock session (additive; older logs have none). */
export interface TimeLogBreak {
  id: string;
  startAt: string; // ISO
  endAt?: string | null; // null/undefined = currently on break
}
export interface TimeLog {
  id: string;
  userId: string;
  role: Role;
  clockInAt: string; // ISO timestamp
  clockOutAt: string | null; // ISO timestamp; null = active session
  durationMs: number | null; // finalised on clock-out (INCLUDING breaks)
  note?: string;
  createdAt: string;
  breaks?: TimeLogBreak[];
  corrections?: TimeCorrection[];
  /** Scheduled automatic time out (ISO) chosen at time in. */
  autoTimeOutAt?: string | null;
  /** The server closed this session automatically at its scheduled time. */
  autoTimedOut?: boolean;
  /** Completed session over 16 h — flagged for correction, never auto-edited. */
  overLimit?: boolean;
}

export interface TimeCorrection {
  id: string;
  requestedClockOutAt: string;
  originalClockOutAt: string | null;
  reason: string;
  requestedAt: string;
  requestedBy: string;
  status: "pending" | "approved" | "rejected";
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
}
export type ActivityType =
  | "coordinator_action"
  | "evaluation_submitted"
  | "evaluation_saved_draft"
  | "journal_submitted"
  | "journal_approved"
  | "journal_rejected"
  | "student_created"
  | "supervisor_created"
  | "time_clock_in"
  | "time_clock_out"
  | "time_break_start"
  | "time_break_end"
  | "time_session_discarded"
  | "time_correction_requested"
  | "time_correction_reviewed"
  | "supervisor_linked";
export interface ActivityLog {
  id: string;
  type: ActivityType;
  message: string;
  actorId: string;
  timestamp: string;
}
// ============================================================
// Navigation & view routing
// ============================================================
export type ViewKey =
  // public
  | "login"
  // student
  | "student.dashboard"
  | "student.journals"
  | "student.journal-new"
  | "student.journal-view"
  | "student.evaluations"
  | "student.evaluation-view"
  | "student.time-clock"
  | "student.profile"
  | "student.connect"
  | "student.forms"
  | "student.form-view"
  | "student.connect"
  // supervisor
  | "supervisor.dashboard"
  | "supervisor.interns"
  | "supervisor.intern-view"
  | "supervisor.evaluations"
  | "supervisor.evaluation-new"
  | "supervisor.evaluation-view"
  | "supervisor.journals"
  | "supervisor.journal-review"
  | "supervisor.time-monitor"
  | "supervisor.time-clock"
  | "supervisor.requests"
  | "supervisor.forms"
  | "supervisor.form-view"
  | "supervisor.profile"
  // coordinator
  | "coordinator.dashboard"
  | "coordinator.students"
  | "coordinator.student-new"
  | "coordinator.student-view"
  | "coordinator.supervisors"
  | "coordinator.supervisor-new"
  | "coordinator.supervisor-view"
  | "coordinator.evaluations"
  | "coordinator.evaluation-view"
  | "coordinator.journals"
  | "coordinator.journal-view"
  | "coordinator.time-monitor"
  | "coordinator.timesheets"
  | "coordinator.time-clock"
  | "coordinator.user-management"
  | "coordinator.bulk-create"
  | "coordinator.coordinator-new"
  | "coordinator.who"
  | "coordinator.forms"
  | "coordinator.form-editor"
  | "coordinator.settings-school"
  | "coordinator.profile";
export interface NavItem {
  key: string;
  label: string;
  /** Optional shorter label for the mobile bottom nav (≤6 chars ideal). */
  shortLabel?: string;
  view: ViewKey;
  icon: string; // lucide icon name
  /** optional dynamic badge selector key */
  badgeKey?: "pendingEvaluations" | "pendingJournals" | "unassignedStudents" | "pendingLinkRequests";
  /** Optional section label for grouping in the sidebar (e.g. "Overview", "People"). */
  section?: string;
}
export interface ViewParams {
  official?: string;
  assignmentId?: string;
  formId?: string;
  studentId?: string;
  supervisorId?: string;
  coordinatorId?: string;
  evaluationId?: string;
  journalId?: string;
  /** preselect student when creating an evaluation */
  preselectStudentId?: string;
}
// ============================================================
// Custom form documents — coordinator-authored templates that
// supervisors can fill in / view. Block-based, Google-Docs-style.
// ============================================================
export type FormBlockType =
  | "heading"
  | "paragraph"
  | "instruction"
  | "divider"
  | "info-field"
  | "fill-in"
  | "rating-table"
  | "signature"
  // C: expanded builder block types
  | "short-answer"
  | "long-answer"
  | "number"
  | "date"
  | "time"
  | "multiple-choice"
  | "checkboxes"
  | "dropdown"
  | "linear-scale"
  | "table"
  | "bulleted-list"
  | "numbered-list"
  | "image"
  | "page-break"
  | "header"
  | "footer";
export interface FormRatingCriterion {
  role?: "criterion" | "heading";
  id: string;
  label: string;
  /**
   * score-mode rating tables only: the max rating shown in the "Max" column
   * (e.g. "20%", "15"). Ignored in radio mode.
   */
  max?: string;
}
/** Identity values the system already knows — a block may point at one so
 * users never re-type it. */
export type FormAutoFillKey =
  | "studentName"
  | "studentNumber"
  | "course"
  | "section"
  | "schoolYear"
  | "companyName"
  | "companyAddress"
  | "supervisorName"
  | "supervisorTitle"
  | "requiredHours"
  | "date"
  /** The student's real logged hours (work time, breaks excluded). */
  | "cumulativeHours"
  /** Work hours of the CURRENT week only (breaks excluded). */
  | "weekHours"
  /** Internship week number, counted from the placement start date. */
  | "weekNumber"
  /** Monday of the current week (YYYY-MM-DD). */
  | "weekStart"
  /** Sunday of the current week (YYYY-MM-DD). */
  | "weekEnd";

export interface FormBlock {
  showIf?: { blockId: string; equals: string } | null;
  required?: boolean;
  id: string;
  type: FormBlockType;
  /** heading text / paragraph body / instruction text */
  text?: string;
  /** heading level (1 = section title, 2 = sub-section, 3 = minor) */
  level?: 1 | 2 | 3;
  /** info-field + fill-in: the field label shown to the left/above the blank */
  label?: string;
  /** info-field + fill-in: placeholder hint */
  placeholder?: string;
  /** fill-in: render as multi-line textarea instead of single-line input */
  multiline?: boolean;
  /** Fill automatically with this identity value (builder dropdown). */
  autoFill?: FormAutoFillKey;
  /** rating-table: column header labels (e.g. ["Poor (1)", "Fair (2)", ...]) */
  scaleLabels?: string[];
  /** rating-table: row criteria */
  criteria?: FormRatingCriterion[];
  /**
   * rating-table: when true, render a weighted score table
   * (Criterion | Max | Score input) instead of radio columns. Used by the
   * OJT Performance Evaluation Sheet which uses weighted percentages.
   */
  scoreMode?: boolean;
  summaryMode?: "none" | "total" | "average";
  /** signature: caption under the line (e.g. "Signature over Printed Name") */
  caption?: string;
  // --- C: expanded builder fields ---
  /** choice blocks: the options a respondent picks from */
  options?: string[];
  /** table blocks: row labels (and column labels via `columns`) */
  rows?: string[];
  columns?: string[];
  /** linear-scale bounds */
  min?: number;
  max?: number;
  step?: number;
  /** help text under the question label */
  helpText?: string;
  /** static list items for bulleted/numbered lists */
  items?: string[];
  /** image/logo block: data URL (stored with the form) */
  src?: string;
  /** heading/list alignment */
  alignment?: "left" | "center" | "right";
  /** values must be a valid number (e.g. "Week #" fields) */
  numeric?: boolean;
  /** table answers: Record<row, Record<column, string>> */
  tableValues?: Record<string, Record<string, string>>;

}
export type FormStatus = "draft" | "published" | "archived";
export type FormCategory =
  | "evaluation"
  | "journal"
  | "ojt"
  | "program"
  | "other";
export interface FormDocument {
  /** Recoverable unused library item; excluded from assignment and editing. */
  trashedAt?: string;
  /** Reference-only published form: shown for viewing, never as an
   * action-required assignment. */
  referenceOnly?: boolean;
  /** Shared immutable definition pinned to a published practicum format. */
  origin?: {
    formId: string;
    templateId: string;
    templateVersionId: string;
    version: number;
  };
  id: string;
  title: string;
  description: string;
  category: FormCategory;
  status: FormStatus;
  blocks: FormBlock[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  /** monotonically increasing version, bumped on each publish */
  version: number;  /**
   * Draft layer for a PUBLISHED form (additive; B1). While published, block
   * edits land here; "Publish update" adopts them as a new version.
   */
  draftBlocks?: FormBlock[];
  draftDirty?: boolean;
  draftUpdatedAt?: string;

  /** C2: per-form print/paper settings honoured by preview, print and Word. */
  print?: {
    font?: "default" | "serif" | "sans";
    size?: number;
    paper?: "letter" | "a4" | "legal";
    margins?: "narrow" | "normal" | "wide";
  };

}
export const FORM_CATEGORY_LABELS: Record<FormCategory, string> = {
  evaluation: "Performance Evaluation",
  journal: "Practicum Journal",
  ojt: "Training Sheet",
  program: "Program Evaluation",
  other: "Other",
};
export const FORM_STATUS_LABELS: Record<FormStatus, string> = {
  draft: "Draft",
  published: "Published",
  archived: "Archived",
};
// ============================================================
// Form assignments & submissions — the filling / review layer.
// A coordinator assigns a published form to an audience
// (all supervisors / all students / specific people). Each recipient
// then creates a FormSubmission (one per intern for evaluation/ojt
// forms). The coordinator reviews submissions (approve / request
// revision).
// ============================================================
export type FormAssignmentTarget =
  | "all_supervisors"
  | "all_students"
  | "specific_users";
/**
 * One audience group for `setFormAudience`. "none" removes the group,
 * "all" assigns every active member, and the object lists the exact
 * account-user ids. Save sets the audience to exactly what was shown.
 */
export type FormAudienceSpec =
  | "none"
  | "all"
  | { userIds: string[] };
export interface FormAssignment {
  reportId?: string;
  sectionKey?: string;
  sectionTitle?: string;
  reportTitle?: string;
  templateVersion?: number;
  studentId?: string;
  cycle?: string;
  retired?: boolean;
  id: string;
  formId: string;
  target: FormAssignmentTarget;
  /** for specific_users: the recipient user ids; empty otherwise */
  targetUserIds: string[];
  dueDate: string | null;
  createdBy: string;
  createdAt: string;
}
export type FormSubmissionStatus =
  /** virtual — no submission exists yet (used in inbox rows only) */
  | "not_started"
  /** draft, being filled */
  | "in_progress"
  /** submitted, awaiting coordinator review */
  | "submitted"
  /** coordinator opened the review */
  | "under_review"
  /** coordinator approved */
  | "approved"
  /** coordinator sent back for revision */
  | "needs_revision";
export type FormFieldValue = string | Record<string, string>;
export interface FormSubmission {
  assignmentId?: string;
  id: string;
  formId: string;
  /** Immutable template used to interpret this response. */
  formSnapshot?: FormDocument;
  /** the user who fills the form (the submitter) */
  userId: string;
  /**
   * for evaluation/ojt forms: the intern being evaluated. Undefined for
   * self-reflective forms (journal / program / site evaluation).
   */
  targetStudentId?: string;
  /** blockId → value (string for text fields, Record for rating tables) */
  values: Record<string, FormFieldValue>;
  status: FormSubmissionStatus;
  startedAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  /** coordinator's approve / revision note */
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}
export const FORM_SUBMISSION_STATUS_LABELS: Record<
  FormSubmissionStatus,
  string
> = {
  not_started: "Not started",
  in_progress: "In progress",
  submitted: "Submitted",
  under_review: "Under review",
  approved: "Approved",
  needs_revision: "Needs revision",
};

// ============================================================
// Helpers
// ============================================================
export const RATING_CRITERIA = [
  {
    key: "qualityOfWork" as const,
    label: "Quality of Work",
    hint: "Overall standard and accuracy of completed work.",
  },
  {
    key: "jobKnowledge" as const,
    label: "Job Knowledge",
    hint: "Grasp of role responsibilities and required skills.",
  },
  {
    key: "dependability" as const,
    label: "Dependability",
    hint: "Reliability, punctuality, and follow-through.",
  },
];
export const RATING_ANCHORS: Record<number, string> = {
  1: "Poor",
  2: "Below Expectations",
  3: "Meets Expectations",
  4: "Exceeds",
  5: "Outstanding",
};
export const ROLE_LABELS: Record<Role, string> = {
  student: "Student",
  supervisor: "Company Supervisor",
  coordinator: "Practicum Coordinator",
};
