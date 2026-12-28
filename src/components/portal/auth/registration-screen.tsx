"use client";
import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GraduationCap, Building2, ArrowLeft, Eye, EyeOff, CheckCircle2, Hourglass, ArrowUpRight } from "lucide-react";

type RegConfig = {
  courses: string[];
  sections: string[];
  defaultSchoolYear: string;
  defaultRequiredHours: number;
};

type Stage =
  | { kind: "loading" }
  | { kind: "invalid"; message: string }
  | { kind: "choose"; token: string; viaCode: boolean; schoolName: string; config: RegConfig }
  | { kind: "student"; token: string; viaCode: boolean; schoolName: string; config: RegConfig; supervisorName?: string; supervisorCode?: string }
  | { kind: "supervisor"; token: string; viaCode: boolean; schoolName: string; config: RegConfig }
  | { kind: "coordinator-signup" }
  | {
      kind: "join-confirm";
      supervisorName: string;
      supervisorCode: string;
      schoolName: string;
    }
  | { kind: "done"; title: string; message: string };

const PASSWORD_HINT =
  "At least 8 characters, with one uppercase letter and one number.";

export function RegistrationScreen() {
  const [stage, setStage] = React.useState<Stage>({ kind: "loading" });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [visible, setVisible] = React.useState(false);

  // Student form
  const [student, setStudent] = React.useState({
    name: "",
    studentNumber: "",
    course: "",
    section: "",
    email: "",
    password: "",
    confirm: "",
  });
  // Supervisor form
  const [supervisor, setSupervisor] = React.useState({
    name: "",
    email: "",
    password: "",
    confirm: "",
    companyName: "",
    companyAddress: "",
    title: "",
    phone: "",
  });
  // Coordinator workspace sign-up (no invite needed)
  const [coordinator, setCoordinator] = React.useState({
    name: "",
    email: "",
    password: "",
    confirm: "",
  });

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token") ?? "";
    const code = params.get("code") ?? "";
    const supervisorCode = params.get("supervisor") ?? "";
    if (params.get("signup") === "coordinator") {
      setStage({ kind: "coordinator-signup" });
      return;
    }
    if (!token && !code && !supervisorCode) {
      setStage({
        kind: "invalid",
        message:
          "Open the invite link your coordinator or supervisor shared with you. Coordinators can create their own workspace below.",
      });
      return;
    }
    void (async () => {
      try {
        const query = supervisorCode
          ? `supervisor=${encodeURIComponent(supervisorCode)}`
          : code
            ? `code=${encodeURIComponent(code)}`
            : `token=${encodeURIComponent(token)}`;
        const response = await fetch(`/api/auth/registration?${query}`);
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload?.error ?? "This registration link is not valid.");
        // A signed-in student gets a one-tap "Join <name>?" screen.
        if (supervisorCode && payload.viewer?.signedIn) {
          if (payload.viewer.role !== "student") {
            setStage({
              kind: "invalid",
              message: `You are signed in as a ${payload.viewer.role}. Only student accounts join a supervisor's intern list — sign in with the student's account instead.`,
            });
            return;
          }
          setStage({
            kind: "join-confirm",
            supervisorName: payload.supervisorName ?? "your supervisor",
            supervisorCode,
            schoolName: payload.schoolName,
          });
          return;
        }
        setStage({
          kind: supervisorCode ? "student" : "choose",
          token: code || token || supervisorCode,
          viaCode: !token,
          schoolName: payload.schoolName,
          supervisorName: payload.supervisorName,
          supervisorCode: supervisorCode || undefined,
          config: {
            courses: payload.courses ?? [],
            sections: payload.sections ?? [],
            defaultSchoolYear: payload.defaultSchoolYear ?? "",
            defaultRequiredHours: payload.defaultRequiredHours ?? 500,
          },
        } as Stage);
      } catch (e) {
        setStage({
          kind: "invalid",
          message:
            e instanceof Error
              ? e.message
              : "This registration link is not valid.",
        });
      }
    })();
  }, []);

  function passwordMismatch(password: string, confirm: string) {
    return confirm.length > 0 && password !== confirm;
  }

  async function submit(role: "student" | "supervisor") {
    const base =
      role === "student"
        ? {
            name: student.name,
            email: student.email,
            password: student.password,
            confirm: student.confirm,
          }
        : {
            name: supervisor.name,
            email: supervisor.email,
            password: supervisor.password,
            confirm: supervisor.confirm,
          };
    if (!base.name.trim() || !base.email.trim() || !base.password) {
      setError("Please fill in your name, email and password.");
      return;
    }
    if (base.password !== base.confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const current = stage as Extract<
        Stage,
        { kind: "student" | "supervisor" }
      >;
      const body: Record<string, unknown> = {
        role,
        name: base.name.trim(),
        email: base.email.trim(),
        password: base.password,
      };
      if (current.kind === "student" && current.supervisorCode) {
        body.supervisorCode = current.supervisorCode;
      } else if (current.viaCode) body.code = current.token;
      else body.token = current.token;
      if (role === "student") {
        body.student = {
          studentNumber: student.studentNumber.trim(),
          course: student.course.trim(),
          section: student.section.trim() || undefined,
        };
        if (!student.studentNumber.trim() || !student.course.trim()) {
          setError("Student number and course are required.");
          setBusy(false);
          return;
        }
      } else {
        if (
          !supervisor.companyName.trim() ||
          !supervisor.companyAddress.trim()
        ) {
          setError("Company name and complete company address are required.");
          setBusy(false);
          return;
        }
        body.supervisor = {
          companyName: supervisor.companyName.trim(),
          companyAddress: supervisor.companyAddress.trim(),
          title: supervisor.title.trim() || undefined,
          phone: supervisor.phone.trim() || undefined,
        };
      }
      const response = await fetch("/api/auth/registration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload?.error ?? "Registration could not be completed.");
      setStage({
        kind: "done",
        title: role === "student" ? "You're all set!" : "Almost there!",
        message: payload.message,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the account. Check the highlighted fields and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendJoinRequest(code: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/link-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join", code }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload?.error ?? "Your request was not sent. Check the code and your connection, then try again.");
      setStage({
        kind: "done",
        title: "Request sent!",
        message: `${(stage as { supervisorName?: string }).supervisorName ?? "Your supervisor"} will confirm it soon. You can sign in any time.`,
      });
    } catch (e) {
      // A failed request is shown as a failure, never as success.
      setError(e instanceof Error ? e.message : "Your request was not sent. Check the code and your connection, then try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCoordinatorSignup() {
    if (
      !coordinator.name.trim() ||
      !coordinator.email.trim() ||
      !coordinator.password
    ) {
      setError("Please fill in your name, email and password.");
      return;
    }
    if (coordinator.password !== coordinator.confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/coordinator-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: coordinator.name.trim(),
          email: coordinator.email.trim(),
          password: coordinator.password,
        }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload?.error ?? "Sign-up could not be completed.");
      // Session is live — go straight into the new workspace.
      window.location.href = "/";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the account. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-svh bg-background text-foreground">
      <header className="flex h-16 items-center justify-between border-b border-border px-5 md:px-8">
        <span className="text-2xl font-black tracking-[-.07em]">
          Practo<span className="text-primary">.</span>
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[.2em] text-muted-foreground">
          Account registration
        </span>
      </header>
      <div className="mx-auto w-full max-w-lg px-5 py-10">
        {stage.kind === "loading" && (
          <p className="text-sm text-muted-foreground">Checking your link…</p>
        )}
        {stage.kind === "invalid" && (
          <div className="rounded-xl border border-border bg-card p-6">
            <h1 className="text-xl font-semibold">Start from your invite link</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {stage.message}
            </p>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/">
                <ArrowLeft className="size-4" />
                Go to sign in
              </Link>
            </Button>
            <Button asChild className="mt-3 w-full justify-between">
              <Link href="/register?signup=coordinator">
                I am a coordinator — create a workspace
                <ArrowUpRight className="size-4" />
              </Link>
            </Button>
          </div>
        )}
        {stage.kind === "choose" && (
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              What type of account are you registering?
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Registering for <span className="font-medium text-foreground">{stage.schoolName}</span>.
              Choose the option that describes you — the right form opens next.
            </p>
            <div className="mt-6 grid gap-4">
              <button
                type="button"
                onClick={() => setStage({ ...stage, kind: "student" })}
                className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 text-left transition-all hover:border-primary hover:shadow-md"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <GraduationCap className="size-6" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold">Student</span>
                  <span className="block text-sm text-muted-foreground">
                    I am an intern completing my practicum hours.
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setStage({ ...stage, kind: "supervisor" })}
                className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 text-left transition-all hover:border-primary hover:shadow-md"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Building2 className="size-6" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold">Company Supervisor</span>
                  <span className="block text-sm text-muted-foreground">
                    I supervise interns at a partner company. Your coordinator
                    will approve your account.
                  </span>
                </span>
              </button>
            </div>
          </div>
        )}
        {stage.kind === "join-confirm" && (
          <div className="rounded-xl border border-border bg-card p-6 text-center">
            <CheckCircle2 className="mx-auto size-10 text-primary" />
            <h1 className="mt-3 text-xl font-semibold">
              Join {stage.supervisorName}?
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Send a request to join {stage.supervisorName}&apos;s intern list at{" "}
              {stage.schoolName}. They will confirm it from their Student
              Requests page.
            </p>
            {error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <Button
              disabled={busy}
              className="mt-5 h-12 w-full justify-between text-base"
              onClick={() => void sendJoinRequest(stage.supervisorCode)}
            >
              {busy ? "Sending…" : "Send my join request"}{" "}
              <ArrowUpRight className="size-4" />
            </Button>
            <Button asChild variant="ghost" className="mt-3 w-full">
              <Link href="/">Go to sign in</Link>
            </Button>
          </div>
        )}
        {stage.kind === "coordinator-signup" && (
          <form
            aria-busy={busy}
            onSubmit={(e) => {
              e.preventDefault();
              void submitCoordinatorSignup();
            }}
            className="space-y-4"
          >
            <h1 className="text-2xl font-semibold tracking-tight">
              Create your workspace
            </h1>
            <p className="text-sm leading-6 text-muted-foreground">
              For practicum coordinators. You get a fresh, private workspace —
              then invite your students and supervisors with your own link.
            </p>
            <div className="space-y-2">
              <Label htmlFor="coord-name">Full name</Label>
              <Input
                id="coord-name"
                required
                value={coordinator.name}
                onChange={(e) =>
                  setCoordinator({ ...coordinator, name: e.target.value })
                }
                autoComplete="name"
                className="h-11"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="coord-email">Email address</Label>
              <Input
                id="coord-email"
                type="email"
                required
                value={coordinator.email}
                onChange={(e) =>
                  setCoordinator({ ...coordinator, email: e.target.value })
                }
                autoComplete="email"
                placeholder="you@school.edu"
                className="h-11"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="coord-password">Password</Label>
                <div className="relative">
                  <Input
                    id="coord-password"
                    type={visible ? "text" : "password"}
                    required
                    value={coordinator.password}
                    onChange={(e) =>
                      setCoordinator({ ...coordinator, password: e.target.value })
                    }
                    autoComplete="new-password"
                    className="h-11 pr-11"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-0 size-11"
                    aria-label={visible ? "Hide password" : "Show password"}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{PASSWORD_HINT}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="coord-confirm">Confirm password</Label>
                <Input
                  id="coord-confirm"
                  type={visible ? "text" : "password"}
                  required
                  value={coordinator.confirm}
                  onChange={(e) =>
                    setCoordinator({ ...coordinator, confirm: e.target.value })
                  }
                  autoComplete="new-password"
                  className="h-11"
                  aria-invalid={passwordMismatch(coordinator.password, coordinator.confirm)}
                />
                {passwordMismatch(coordinator.password, coordinator.confirm) && (
                  <p className="text-xs text-destructive">
                    The two passwords do not match yet.
                  </p>
                )}
              </div>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">{error}</p>
            )}
            <Button
              disabled={busy}
              type="submit"
              className="h-12 w-full justify-between text-base"
            >
              {busy ? "Creating your workspace…" : "Create my workspace"}{" "}
              <ArrowUpRight className="size-4" />
            </Button>
            <Button asChild variant="ghost" className="w-full">
              <Link href="/">
                <ArrowLeft className="size-4" />
                Go to sign in
              </Link>
            </Button>
          </form>
        )}
        {(stage.kind === "student" || stage.kind === "supervisor") && (
          <form
            aria-busy={busy}
            onSubmit={(e) => {
              e.preventDefault();
              void submit(stage.kind);
            }}
            className="space-y-4"
          >
            <button
              type="button"
              onClick={() => setStage({ ...stage, kind: "choose" })}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              Back
            </button>
            <h1 className="text-2xl font-semibold tracking-tight">
              {stage.kind === "student"
                ? "Student registration"
                : "Company supervisor registration"}
            </h1>
            {stage.kind === "student" && stage.supervisorCode && (
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                <span className="font-medium">
                  Already registered?{" "}
                </span>
                <button
                  type="button"
                  className="font-medium text-primary underline-offset-2 hover:underline"
                  onClick={() => {
                    sessionStorage.setItem(
                      "portalJoinCode",
                      stage.supervisorCode ?? "",
                    );
                    window.location.href = "/";
                  }}
                >
                  Sign in to join {stage.supervisorName}
                </button>
                <span className="block text-xs text-muted-foreground">
                  New here? Register below — your join request is sent
                  automatically.
                </span>
              </div>
            )}
            <p className="text-sm leading-6 text-muted-foreground">
              {stage.kind === "student"
                ? stage.supervisorName
                  ? `${stage.supervisorName} invited you to register for ${stage.schoolName}. After submitting, a request to join their intern list is sent automatically — you can sign in right away.`
                  : `Register for ${stage.schoolName}. After submitting, you can sign in right away — your coordinator will place you with a company and supervisor.`
                : `Register for ${stage.schoolName}. After submitting, your practicum coordinator reviews and approves your account before it becomes active.`}
            </p>
            <div className="space-y-2">
              <Label htmlFor="reg-name">Full name</Label>
              <Input
                id="reg-name"
                required
                value={stage.kind === "student" ? student.name : supervisor.name}
                onChange={(e) =>
                  stage.kind === "student"
                    ? setStudent({ ...student, name: e.target.value })
                    : setSupervisor({ ...supervisor, name: e.target.value })
                }
                autoComplete="name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reg-email">Email address</Label>
              <Input
                id="reg-email"
                type="email"
                required
                value={stage.kind === "student" ? student.email : supervisor.email}
                onChange={(e) =>
                  stage.kind === "student"
                    ? setStudent({ ...student, email: e.target.value })
                    : setSupervisor({ ...supervisor, email: e.target.value })
                }
                autoComplete="email"
                placeholder="you@example.com"
              />
            </div>
            {stage.kind === "student" && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="reg-number">Student number</Label>
                    <Input
                      id="reg-number"
                      required
                      value={student.studentNumber}
                      onChange={(e) =>
                        setStudent({ ...student, studentNumber: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="reg-course">Course</Label>
                    <select
                      id="reg-course"
                      value={student.course}
                      onChange={(e) =>
                        setStudent({ ...student, course: e.target.value })
                      }
                      className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                      required
                    >
                      <option value="" disabled>
                        Choose your course…
                      </option>
                      {stage.config.courses.map((course) => (
                        <option key={course} value={course}>
                          {course}
                        </option>
                      ))}
                    </select>
                    {stage.config.courses.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        Your coordinator has not added courses yet — contact
                        them before registering.
                      </p>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-section">
                    Section <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <select
                    id="reg-section"
                    value={student.section}
                    onChange={(e) =>
                      setStudent({ ...student, section: e.target.value })
                    }
                    className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">No section chosen yet</option>
                    {stage.config.sections.map((section) => (
                      <option key={section} value={section}>
                        {section}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    School year and required hours are set by your coordinator
                    automatically.
                  </p>
                </div>
              </>
            )}
            {stage.kind === "supervisor" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="reg-company">Company name</Label>
                  <Input
                    id="reg-company"
                    required
                    value={supervisor.companyName}
                    onChange={(e) =>
                      setSupervisor({ ...supervisor, companyName: e.target.value })
                    }
                    placeholder="Type the company's official name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-company-address">
                    Complete company address
                  </Label>
                  <textarea
                    id="reg-company-address"
                    required
                    rows={3}
                    value={supervisor.companyAddress}
                    onChange={(e) =>
                      setSupervisor({
                        ...supervisor,
                        companyAddress: e.target.value,
                      })
                    }
                    placeholder="Building and street, barangay, city, province"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                  <p className="text-xs text-muted-foreground">
                    If your company is already in the school's records with the
                    same name and address, your account links to it
                    automatically.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="reg-title">
                      Position <span className="text-muted-foreground">(optional)</span>
                    </Label>
                    <Input
                      id="reg-title"
                      value={supervisor.title}
                      onChange={(e) =>
                        setSupervisor({ ...supervisor, title: e.target.value })
                      }
                      placeholder="e.g. Team Lead"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="reg-phone">
                      Contact number <span className="text-muted-foreground">(optional)</span>
                    </Label>
                    <Input
                      id="reg-phone"
                      type="tel"
                      value={supervisor.phone}
                      onChange={(e) =>
                        setSupervisor({ ...supervisor, phone: e.target.value })
                      }
                    />
                  </div>
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label htmlFor="reg-password">Password</Label>
              <div className="relative">
                <Input
                  id="reg-password"
                  type={visible ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={stage.kind === "student" ? student.password : supervisor.password}
                  onChange={(e) =>
                    stage.kind === "student"
                      ? setStudent({ ...student, password: e.target.value })
                      : setSupervisor({ ...supervisor, password: e.target.value })
                  }
                  className="h-11 pr-11"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 size-11"
                  aria-label={visible ? "Hide password" : "Show password"}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{PASSWORD_HINT}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reg-confirm">Confirm password</Label>
              <Input
                id="reg-confirm"
                type={visible ? "text" : "password"}
                autoComplete="new-password"
                required
                value={stage.kind === "student" ? student.confirm : supervisor.confirm}
                onChange={(e) =>
                  stage.kind === "student"
                    ? setStudent({ ...student, confirm: e.target.value })
                    : setSupervisor({ ...supervisor, confirm: e.target.value })
                }
                className="h-11"
                aria-invalid={passwordMismatch(
                  stage.kind === "student" ? student.password : supervisor.password,
                  stage.kind === "student" ? student.confirm : supervisor.confirm,
                )}
              />
              {passwordMismatch(
                stage.kind === "student" ? student.password : supervisor.password,
                stage.kind === "student" ? student.confirm : supervisor.confirm,
              ) && (
                <p className="text-xs text-destructive">
                  The two passwords do not match yet.
                </p>
              )}
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button disabled={busy} type="submit" className="h-11 w-full">
              {busy
                ? "Submitting…"
                : stage.kind === "student"
                  ? "Create my student account"
                  : "Submit for approval"}
            </Button>
          </form>
        )}
        {stage.kind === "done" && (
          <div className="rounded-xl border border-border bg-card p-6 text-center">
            {stage.message.includes("approve") ? (
              <Hourglass className="mx-auto size-10 text-primary" />
            ) : (
              <CheckCircle2 className="mx-auto size-10 text-emerald-500" />
            )}
            <h1 className="mt-3 text-xl font-semibold">{stage.title}</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {stage.message}
            </p>
            <Button asChild className="mt-5 w-full">
              <Link href="/">Go to sign in</Link>
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
