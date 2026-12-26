"use client";
import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GraduationCap, Building2, ArrowLeft, Eye, EyeOff, CheckCircle2, Hourglass, ClipboardList, ArrowUpRight } from "lucide-react";

type CompanyOption = { id: string; name: string };

type Stage =
  | { kind: "loading" }
  | { kind: "invalid"; message: string }
  | { kind: "code-entry" }
  | { kind: "choose"; token: string; viaCode: boolean; schoolName: string; companies: CompanyOption[]; coordinatorSignupEnabled: boolean }
  | { kind: "student"; token: string; viaCode: boolean; schoolName: string; companies: CompanyOption[]; coordinatorSignupEnabled: boolean }
  | { kind: "supervisor"; token: string; viaCode: boolean; schoolName: string; companies: CompanyOption[]; coordinatorSignupEnabled: boolean }
  | { kind: "coordinator"; token: string; viaCode: boolean; schoolName: string; companies: CompanyOption[]; coordinatorSignupEnabled: boolean }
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
    schoolYear: "",
    requiredHours: "",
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
    companyChoice: "",
    companyName: "",
    title: "",
    phone: "",
  });
  const [coordinator, setCoordinator] = React.useState({
    name: "",
    email: "",
    password: "",
    confirm: "",
    signupCode: "",
  });
  const [typedCode, setTypedCode] = React.useState("");

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token") ?? "";
    const code = params.get("code") ?? "";
    const supervisorCode = params.get("supervisor") ?? "";
    if (!token && !code && !supervisorCode) {
      setStage({ kind: "code-entry" });
      return;
    }
    void (async () => {
      try {
        const query = code
          ? `code=${encodeURIComponent(code)}`
          : token
            ? `token=${encodeURIComponent(token)}`
            : `code=${encodeURIComponent(supervisorCode)}`;
        const response = await fetch(`/api/auth/registration?${query}`);
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload?.error ?? "This registration link is not valid.");
        setStage({
          kind: supervisorCode ? "supervisor" : "choose",
          token: code || token || supervisorCode,
          viaCode: !token,
          schoolName: payload.schoolName,
          companies: payload.companies ?? [],
          coordinatorSignupEnabled: Boolean(payload.coordinatorSignupEnabled),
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

  async function submit(role: "student" | "supervisor" | "coordinator") {
    const base =
      role === "student"
        ? {
            name: student.name,
            email: student.email,
            password: student.password,
          }
        : role === "coordinator"
          ? {
              name: coordinator.name,
              email: coordinator.email,
              password: coordinator.password,
            }
          : {
              name: supervisor.name,
              email: supervisor.email,
              password: supervisor.password,
            };
    if (!base.name.trim() || !base.email.trim() || !base.password) {
      setError("Please fill in your name, email and password.");
      return;
    }
    if (
      base.password !==
      (role === "student"
        ? student.confirm
        : role === "coordinator"
          ? coordinator.confirm
          : supervisor.confirm)
    ) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const current = stage as Extract<
        Stage,
        { kind: "student" | "supervisor" | "coordinator" }
      >;
      const body: Record<string, unknown> = {
        role,
        name: base.name.trim(),
        email: base.email.trim(),
        password: base.password,
      };
      if (current.viaCode) body.code = current.token;
      else body.token = current.token;
      if (role === "coordinator") {
        body.signupCode = coordinator.signupCode.trim();
        if (!coordinator.signupCode.trim()) {
          setError("Type the coordinator sign-up code from your school.");
          setBusy(false);
          return;
        }
      }
      if (role === "student") {
        body.student = {
          studentNumber: student.studentNumber.trim(),
          course: student.course.trim(),
          section: student.section.trim() || undefined,
          schoolYear: student.schoolYear.trim() || undefined,
          requiredHours: student.requiredHours
            ? Number(student.requiredHours)
            : undefined,
        };
        if (!student.studentNumber.trim() || !student.course.trim()) {
          setError("Student number and course are required.");
          setBusy(false);
          return;
        }
      } else {
        const chosen =
          supervisor.companyChoice === "__new__"
            ? supervisor.companyName.trim()
            : supervisor.companyChoice;
        if (!chosen) {
          setError("Please choose your company or add a new one.");
          setBusy(false);
          return;
        }
        body.supervisor = {
          companyName: chosen,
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
        title:
          role === "student"
            ? "You're all set!"
            : role === "coordinator"
              ? "You're all set!"
              : "Almost there!",
        message: payload.message,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Registration failed.");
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
        {stage.kind === "code-entry" && (
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Join your school
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Type the school code from your practicum coordinator. It looks
              like <span className="font-medium text-foreground">PRAC-ABC123</span>.
            </p>
            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const code = typedCode.trim().toUpperCase();
                if (!code) {
                  setError("Type your school code first.");
                  return;
                }
                setError("");
                setStage({ kind: "loading" });
                void (async () => {
                  try {
                    const response = await fetch(
                      `/api/auth/registration?code=${encodeURIComponent(code)}`,
                    );
                    const payload = await response.json();
                    if (!response.ok)
                      throw new Error(
                        payload?.error ?? "That school code is not valid.",
                      );
                    setStage({
                      kind: "choose",
                      token: code,
                      viaCode: true,
                      schoolName: payload.schoolName,
                      companies: payload.companies ?? [],
                      coordinatorSignupEnabled: Boolean(
                        payload.coordinatorSignupEnabled,
                      ),
                    });
                  } catch (err) {
                    setStage({
                      kind: "code-entry",
                    });
                    setError(
                      err instanceof Error
                        ? err.message
                        : "That school code is not valid.",
                    );
                  }
                })();
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="school-code">School code</Label>
                <Input
                  id="school-code"
                  value={typedCode}
                  onChange={(e) => {
                    setTypedCode(e.target.value);
                    setError("");
                  }}
                  placeholder="PRAC-ABC123"
                  autoCapitalize="characters"
                  className="h-11"
                />
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">{error}</p>
              )}
              <Button type="submit" className="h-11 w-full justify-between">
                Check code <ArrowUpRight className="size-4" />
              </Button>
            </form>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/">
                <ArrowLeft className="size-4" />
                Go to sign in
              </Link>
            </Button>
          </div>
        )}
        {stage.kind === "invalid" && (
          <div className="rounded-xl border border-border bg-card p-6">
            <h1 className="text-xl font-semibold">Link not valid</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {stage.message}
            </p>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/">
                <ArrowLeft className="size-4" />
                Go to sign in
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
              {stage.coordinatorSignupEnabled && (
                <button
                  type="button"
                  onClick={() => setStage({ ...stage, kind: "coordinator" })}
                  className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 text-left transition-all hover:border-primary hover:shadow-md"
                >
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <ClipboardList className="size-6" />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold">Coordinator</span>
                    <span className="block text-sm text-muted-foreground">
                      I run the practicum program for the school.
                    </span>
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
        {stage.kind === "coordinator" && (
          <form
            aria-busy={busy}
            onSubmit={(e) => {
              e.preventDefault();
              void submit("coordinator");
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
              Coordinator sign-up
            </h1>
            <p className="text-sm leading-6 text-muted-foreground">
              Registering for{" "}
              <span className="font-medium text-foreground">{stage.schoolName}</span>.
              Type the sign-up code your school administrator gave you.
            </p>
            <div className="space-y-2">
              <Label htmlFor="coord-code">Sign-up code</Label>
              <Input
                id="coord-code"
                required
                value={coordinator.signupCode}
                onChange={(e) =>
                  setCoordinator({ ...coordinator, signupCode: e.target.value })
                }
                autoCapitalize="characters"
              />
            </div>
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
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="coord-password">Password</Label>
                <Input
                  id="coord-password"
                  type="password"
                  required
                  value={coordinator.password}
                  onChange={(e) =>
                    setCoordinator({ ...coordinator, password: e.target.value })
                  }
                />
                <p className="text-xs text-muted-foreground">
                  At least 8 characters, one capital letter and one number.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="coord-confirm">Confirm password</Label>
                <Input
                  id="coord-confirm"
                  type="password"
                  required
                  value={coordinator.confirm}
                  onChange={(e) =>
                    setCoordinator({ ...coordinator, confirm: e.target.value })
                  }
                />
              </div>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">{error}</p>
            )}
            <Button
              disabled={busy}
              type="submit"
              className="h-11 w-full justify-between"
            >
              {busy ? "Creating account…" : "Create my coordinator account"}{" "}
              <ArrowUpRight className="size-4" />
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
            <p className="text-sm leading-6 text-muted-foreground">
              {stage.kind === "student"
                ? `Register for ${stage.schoolName}. After submitting, you can sign in right away — your coordinator will place you with a company and supervisor.`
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
                    <Input
                      id="reg-course"
                      required
                      value={student.course}
                      onChange={(e) =>
                        setStudent({ ...student, course: e.target.value })
                      }
                      placeholder="e.g. BS Computer Science"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="reg-section">
                      Section <span className="text-muted-foreground">(optional)</span>
                    </Label>
                    <Input
                      id="reg-section"
                      value={student.section}
                      onChange={(e) =>
                        setStudent({ ...student, section: e.target.value })
                      }
                      placeholder="e.g. BSCS 3-1"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="reg-year">
                      School year <span className="text-muted-foreground">(optional)</span>
                    </Label>
                    <Input
                      id="reg-year"
                      value={student.schoolYear}
                      onChange={(e) =>
                        setStudent({ ...student, schoolYear: e.target.value })
                      }
                      placeholder="e.g. 2026-2027 1st Semester"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-hours">
                    Required practicum hours{" "}
                    <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <Input
                    id="reg-hours"
                    type="number"
                    min={1}
                    max={1000}
                    value={student.requiredHours}
                    onChange={(e) =>
                      setStudent({ ...student, requiredHours: e.target.value })
                    }
                    placeholder="Leave blank if you are not sure — your coordinator can set this"
                  />
                </div>
              </>
            )}
            {stage.kind === "supervisor" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="reg-company">Company</Label>
                  <select
                    id="reg-company"
                    value={supervisor.companyChoice}
                    onChange={(e) =>
                      setSupervisor({ ...supervisor, companyChoice: e.target.value })
                    }
                    className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                    required
                  >
                    <option value="" disabled>
                      Choose your company…
                    </option>
                    {stage.companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="__new__">My company is not listed…</option>
                  </select>
                  {supervisor.companyChoice === "__new__" && (
                    <Input
                      className="mt-2"
                      value={supervisor.companyName}
                      onChange={(e) =>
                        setSupervisor({ ...supervisor, companyName: e.target.value })
                      }
                      placeholder="Type the company's official name"
                      aria-label="New company name"
                    />
                  )}
                  <p className="text-xs text-muted-foreground">
                    If your company already works with the school, choose it
                    from the list so your records match.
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
