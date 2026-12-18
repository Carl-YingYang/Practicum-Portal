"use client";
import dynamic from "next/dynamic";
import { WorkspaceLoader } from "@/components/portal/shared/workspace-loader";
import { useAppStore } from "@/store/use-app-store";
const SupervisorDashboard = dynamic(
  () =>
    import("./supervisor-dashboard").then(
      (module) => module.SupervisorDashboard,
    ),
  { loading: () => <WorkspaceLoader /> },
);
const InternsList = dynamic(
  () => import("./interns-list").then((module) => module.InternsList),
  { loading: () => <WorkspaceLoader /> },
);
const InternDetail = dynamic(
  () => import("./intern-detail").then((module) => module.InternDetail),
  { loading: () => <WorkspaceLoader /> },
);
const EvaluationForm = dynamic(
  () => import("./evaluation-form").then((module) => module.EvaluationForm),
  { loading: () => <WorkspaceLoader /> },
);
const EvaluationView = dynamic(
  () => import("./evaluation-view").then((module) => module.EvaluationView),
  { loading: () => <WorkspaceLoader /> },
);
const EvaluationsList = dynamic(
  () => import("./evaluations-list").then((module) => module.EvaluationsList),
  { loading: () => <WorkspaceLoader /> },
);
const JournalApprovalQueue = dynamic(
  () =>
    import("./journal-approval-queue").then(
      (module) => module.JournalApprovalQueue,
    ),
  { loading: () => <WorkspaceLoader /> },
);
const JournalReview = dynamic(
  () => import("./journal-review").then((module) => module.JournalReview),
  { loading: () => <WorkspaceLoader /> },
);
const SupervisorProfile = dynamic(
  () =>
    import("./supervisor-profile").then((module) => module.SupervisorProfile),
  { loading: () => <WorkspaceLoader /> },
);
const ReportWorkspace = dynamic(
  () => import("../reports/report-workspace").then((m) => m.ReportWorkspace),
  { loading: () => <WorkspaceLoader /> },
);
export function SupervisorWorkspace() {
  const view = useAppStore((s) => s.view);
  const viewParams = useAppStore((s) => s.viewParams);
  switch (view) {
    case "supervisor.dashboard":
      return <SupervisorDashboard />;
    case "supervisor.interns":
      return <InternsList />;
    case "supervisor.intern-view":
      return <InternDetail />;
    case "supervisor.evaluations":
      return <EvaluationsList />;
    case "supervisor.evaluation-new":
      return <EvaluationForm />;
    case "supervisor.evaluation-view":
      return <EvaluationView />;
    case "supervisor.journals":
      return <JournalApprovalQueue />;
    case "supervisor.journal-review":
      return <JournalReview />;
    case "supervisor.time-monitor":
      return <InternsList />;
    case "supervisor.forms-directory":
      return <SupervisorFormsDirectory />;
    case "supervisor.forms":
      return <SupervisorFormsList />;
    case "supervisor.form-view":
      return (
        <SupervisorFormWorkspace
          key={`${viewParams.formId}:${viewParams.studentId ?? ""}:${viewParams.assignmentId ?? ""}`}
          formId={viewParams.formId}
          studentId={viewParams.studentId}
          assignmentId={viewParams.assignmentId}
        />
      );
    case "supervisor.profile":
      return <SupervisorProfile />;
    default:
      return <SupervisorDashboard />;
  }
}
// Re-export page components as named exports.
const SupervisorFormsDirectory = dynamic(
  () =>
    import("./supervisor-forms-directory").then(
      (module) => module.SupervisorFormsDirectory,
    ),
  { loading: () => <WorkspaceLoader /> },
);
const SupervisorFormsList = dynamic(
  () =>
    import("./supervisor-forms-list").then(
      (module) => module.SupervisorFormsList,
    ),
  { loading: () => <WorkspaceLoader /> },
);
const SupervisorFormWorkspace = dynamic(
  () =>
    import("./supervisor-form-workspace").then(
      (module) => module.SupervisorFormWorkspace,
    ),
  { loading: () => <WorkspaceLoader /> },
);
export {
  SupervisorDashboard,
  InternsList,
  InternDetail,
  EvaluationForm,
  EvaluationView,
  EvaluationsList,
  JournalApprovalQueue,
  JournalReview,
  SupervisorProfile,
  SupervisorFormsDirectory,
  SupervisorFormsList,
  SupervisorFormWorkspace,
};
export default SupervisorWorkspace;
