import {
  LayoutDashboard,
  NotebookText,
  ClipboardCheck,
  FileText,
  Users,
  SquareUser,
  FileCheck2,
  ClipboardList,
  GraduationCap,
  Timer,
  Clock,
  CalendarCheck,
  Link2,
  Network,
  UserPlus,
  CircleUser,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { NavItem, Role, ViewKey } from "./types";

const iconMap: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  journals: NotebookText,
  evaluations: ClipboardCheck,
  reports: FileText,
  students: Users,
  supervisors: SquareUser,
  users: Users,
  approvals: FileCheck2,
  allEvaluations: ClipboardCheck,
  allJournals: ClipboardList,
  roster: GraduationCap,
  timeClock: Timer,
  timeMonitor: Clock,
  timesheets: CalendarCheck,
  forms: FileText,
  profile: CircleUser,
  settings: Settings,
  connect: Link2,
  requests: UserPlus,
  pairings: Network,
};

export function getNavIcon(name: string): LucideIcon {
  return iconMap[name] ?? LayoutDashboard;
}

export const navConfig: Record<Role, NavItem[]> = {
  student: [
    {
      key: "dashboard",
      label: "Home",
      shortLabel: "Home",
      view: "student.dashboard",
      icon: "dashboard",
      section: "Overview",
    },
    {
      key: "timeClock",
      label: "Time Clock",
      shortLabel: "Clock",
      view: "student.time-clock",
      icon: "timeClock",
      section: "My Work",
    },
    {
      key: "journals",
      label: "Journals",
      shortLabel: "Journals",
      view: "student.journals",
      icon: "journals",
      section: "My Work",
    },
    {
      key: "evaluations",
      label: "Evaluations",
      shortLabel: "Evals",
      view: "student.evaluations",
      icon: "evaluations",
      section: "My Work",
    },
    {
      key: "forms",
      label: "Forms",
      shortLabel: "Forms",
      view: "student.forms",
      icon: "forms",
      section: "My Work",
    },
    {
      key: "connect",
      label: "Connect to supervisor",
      shortLabel: "Connect",
      view: "student.connect",
      icon: "connect",
      section: "My Work",
    },
    {
      key: "profile",
      label: "My Profile",
      shortLabel: "Profile",
      view: "student.profile",
      icon: "profile",
      section: "Account",
    },
  ],
  supervisor: [
    {
      key: "dashboard",
      label: "Home",
      shortLabel: "Home",
      view: "supervisor.dashboard",
      icon: "dashboard",
      section: "Overview",
    },
    {
      key: "interns",
      label: "My Interns",
      shortLabel: "Interns",
      view: "supervisor.interns",
      icon: "students",
      section: "Students",
    },
    {
      key: "evaluations",
      label: "Evaluations",
      shortLabel: "Evals",
      view: "supervisor.evaluations",
      icon: "evaluations",
      badgeKey: "pendingEvaluations",
      section: "Workflow",
    },
    {
      key: "journals",
      label: "Journals",
      shortLabel: "Journals",
      view: "supervisor.journals",
      icon: "journals",
      badgeKey: "pendingJournals",
      section: "Workflow",
    },
    {
      key: "forms",
      label: "Forms",
      shortLabel: "Forms",
      view: "supervisor.forms",
      icon: "forms",
      section: "Workflow",
    },
    {
      key: "requests",
      label: "Student Requests",
      shortLabel: "Requests",
      view: "supervisor.requests",
      icon: "requests",
      badgeKey: "pendingLinkRequests",
      section: "Workflow",
    },
    {
      key: "profile",
      label: "My Profile",
      shortLabel: "Profile",
      view: "supervisor.profile",
      icon: "profile",
      section: "Account",
    },
  ],
  coordinator: [
    {
      key: "dashboard",
      label: "Home",
      shortLabel: "Home",
      view: "coordinator.dashboard",
      icon: "dashboard",
      section: "Overview",
    },
    {
      key: "forms",
      label: "Forms",
      shortLabel: "Forms",
      view: "coordinator.forms",
      icon: "forms",
      section: "Workflow",
    },
    {
      key: "who",
      label: "Students & Supervisors",
      shortLabel: "Placements",
      view: "coordinator.who",
      icon: "pairings",
      section: "Workflow",
    },
    {
      key: "students",
      label: "Students",
      shortLabel: "Students",
      view: "coordinator.students",
      icon: "students",
      badgeKey: "unassignedStudents",
      section: "People",
    },
    {
      key: "supervisors",
      label: "Supervisors",
      shortLabel: "Supervisors",
      view: "coordinator.supervisors",
      icon: "supervisors",
      section: "People",
    },
    {
      key: "users",
      label: "Accounts",
      shortLabel: "Accounts",
      view: "coordinator.user-management",
      icon: "users",
      section: "People",
    },
    {
      key: "timesheets",
      label: "Timesheets",
      shortLabel: "Timesheets",
      view: "coordinator.timesheets",
      icon: "timesheets",
      section: "Workflow",
    },
    {
      key: "settings",
      label: "School Settings",
      shortLabel: "Settings",
      view: "coordinator.settings-school",
      icon: "settings",
      section: "Configuration",
    },
  ],
};

/** The landing view for each role after login. */
export const roleHomeView: Record<Role, ViewKey> = {
  student: "student.dashboard",
  supervisor: "supervisor.dashboard",
  coordinator: "coordinator.dashboard",
};

/** Friendly page titles per view (for topbar + breadcrumb). */
export const viewTitles: Record<ViewKey, string> = {
  login: "Sign in",
  "student.dashboard": "Home",
  "student.journals": "My Journals",
  "student.journal-new": "New Journal",
  "student.journal-view": "Journal",
  "student.evaluations": "My Evaluations",
  "student.evaluation-view": "Evaluation Report",
  "student.time-clock": "Time Clock",
      "student.profile": "My Profile",
  "student.forms": "Forms",
  "student.form-view": "Form",
  "student.connect": "Connect to supervisor",
  "supervisor.dashboard": "Home",
  "supervisor.interns": "My Interns",
  "supervisor.intern-view": "Intern Detail",
  "supervisor.evaluations": "Evaluations",
  "supervisor.evaluation-new": "Create Evaluation",
  "supervisor.evaluation-view": "Evaluation",
  "supervisor.journals": "Journals",
  "supervisor.journal-review": "Review Journal",
      "supervisor.time-monitor": "My Interns",
  "supervisor.time-clock": "Time Clock",
        "supervisor.requests": "Student Requests",
  "supervisor.forms": "Forms",
  "supervisor.form-view": "View Form",
  "supervisor.profile": "My Profile",
  "coordinator.dashboard": "Home",
  "coordinator.students": "Students",
  "coordinator.who": "Students & Supervisors",
  "coordinator.forms": "Forms",
  "coordinator.form-editor": "Edit Form",
  "coordinator.student-new": "Add Student",
  "coordinator.student-view": "Student Detail",
  "coordinator.supervisors": "Supervisors",
  "coordinator.supervisor-new": "Add Supervisor",
  "coordinator.supervisor-view": "Supervisor Detail",
  "coordinator.evaluations": "All Evaluations",
  "coordinator.evaluation-view": "Evaluation",
  "coordinator.journals": "All Journals",
  "coordinator.journal-view": "Journal",
    "coordinator.time-monitor": "Time Tracking",
  "coordinator.timesheets": "Timesheets",
  "coordinator.time-clock": "Time Clock",
      "coordinator.user-management": "Accounts",
  "coordinator.bulk-create": "Bulk Create Users",
  "coordinator.coordinator-new": "Add Coordinator",
  "coordinator.settings-school": "School Settings",
  "coordinator.profile": "My Profile",
};

const navChildren: Partial<Record<ViewKey, readonly ViewKey[]>> = {
  "student.journals": ["student.journal-new", "student.journal-view"],
  "student.evaluations": ["student.evaluation-view"],
  "supervisor.interns": ["supervisor.intern-view", "supervisor.time-monitor"],
  "supervisor.journals": ["supervisor.journal-review"],
  "supervisor.evaluations": [
    "supervisor.evaluation-new",
    "supervisor.evaluation-view",
  ],
  "coordinator.students": [
    "coordinator.student-new",
    "coordinator.student-view",
  ],
  "coordinator.supervisors": [
    "coordinator.supervisor-new",
    "coordinator.supervisor-view",
  ],
  "coordinator.journals": ["coordinator.journal-view"],
  "coordinator.evaluations": ["coordinator.evaluation-view"],
  "coordinator.user-management": [
    "coordinator.coordinator-new",
    "coordinator.bulk-create",
  ],
};

/** List and detail/editor routes share one consistent navigation highlight. */
export function isNavViewActive(view: ViewKey, target: ViewKey): boolean {
  return view === target || Boolean(navChildren[target]?.includes(view));
}

export const roleBreadcrumbs: Record<Role, string> = {
  student: "Student",
  supervisor: "Supervisor",
  coordinator: "Coordinator",
};

/**
 * Bottom tab bar items — shown only on mobile (<lg). Home, Forms and the
 * role's main tasks; everything else lives in the drawer under "More".
 * Labels are the SAME words used in the side menu and page titles.
 */
export const bottomTabs: Record<Role, NavItem[]> = {
  student: [
    {
      key: "dashboard",
      label: "Home",
      view: "student.dashboard",
      icon: "dashboard",
    },
    {
      key: "timeClock",
      label: "Time Clock",
      view: "student.time-clock",
      icon: "timeClock",
    },
    {
      key: "journals",
      label: "Journals",
      view: "student.journals",
      icon: "journals",
    },
    {
      key: "forms",
      label: "Forms",
      view: "student.forms",
      icon: "forms",
    },
  ],
  supervisor: [
    {
      key: "dashboard",
      label: "Home",
      view: "supervisor.dashboard",
      icon: "dashboard",
    },
    {
      key: "requests",
      label: "Requests",
      view: "supervisor.requests",
      icon: "requests",
      badgeKey: "pendingLinkRequests",
    },
    {
      key: "journals",
      label: "Journals",
      view: "supervisor.journals",
      icon: "journals",
      badgeKey: "pendingJournals",
    },
    {
      key: "forms",
      label: "Forms",
      view: "supervisor.forms",
      icon: "forms",
    },
  ],
  coordinator: [
    {
      key: "dashboard",
      label: "Home",
      view: "coordinator.dashboard",
      icon: "dashboard",
    },
    {
      key: "users",
      label: "Accounts",
      view: "coordinator.user-management",
      icon: "users",
    },
    {
      key: "students",
      label: "Students",
      view: "coordinator.students",
      icon: "students",
      badgeKey: "unassignedStudents",
    },
    {
      key: "forms",
      label: "Forms",
      view: "coordinator.forms",
      icon: "forms",
    },
  ],
};

/**
 * Drawer items — everything NOT in the bottom bar, under "More". Derived
 * from the side menu so the names always match.
 */
export function moreNavItems(role: Role): NavItem[] {
  const inBar = new Set(bottomTabs[role].map((t) => t.view));
  return navConfig[role].filter((item) => !inBar.has(item.view));
}
