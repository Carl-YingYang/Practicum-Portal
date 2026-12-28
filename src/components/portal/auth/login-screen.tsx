"use client";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { ArrowUpRight, Eye, EyeOff, Moon, Sun } from "lucide-react";
import { useAppStore } from "@/store/use-app-store";
import Image from "next/image";
import {
  signIn,
  demoSignIn,
  initializePortal,
  previewInvitation,
  activateInvitation,
} from "@/client/portal-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PractoBrand } from "@/components/portal/shared/practo-brand";

const heroSubtitles = [
  "Clock in. Learn something new. Make every hour count with your work and progress in one place.",
  "See the effort behind every entry. Give feedback that helps students grow beyond the classroom.",
  "Less chasing updates. More seeing progress. Keep your students, supervisors, and requirements connected.",
];

export function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hero, setHero] = useState(1);
  const [mode, setMode] = useState<"signin" | "activate">("signin");
  const [inviteInput, setInviteInput] = useState("");
  const [invite, setInvite] = useState<{
    email: string;
    role: string;
    schoolName: string;
  } | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const authLock = useRef(false);
  const users = useAppStore((s) => s.demoAccounts);
  const serverError = useAppStore((s) => s.syncError);
  const { resolvedTheme, setTheme } = useTheme();
  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setInterval> | undefined;
    function updatePlayback() {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (!reducedMotion.matches) {
        timer = setInterval(() => {
          if (document.visibilityState === "visible")
            setHero((current) => (current % 3) + 1);
        }, 6000);
      }
    }
    updatePlayback();
    reducedMotion.addEventListener("change", updatePlayback);
    return () => {
      if (timer) clearInterval(timer);
      reducedMotion.removeEventListener("change", updatePlayback);
    };
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (authLock.current) return;
    authLock.current = true;
    setBusy(true);
    setError("");
    try {
      await signIn(email, password);
      // A supervisor invite kept through sign-in resumes the one-tap join.
      const joinCode = sessionStorage.getItem("portalJoinCode");
      if (joinCode) {
        sessionStorage.removeItem("portalJoinCode");
        window.location.href = `/register?supervisor=${encodeURIComponent(joinCode)}`;
        return;
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      authLock.current = false;
      setBusy(false);
    }
  }
  // Pull the token straight from an invitation link (?invitation=…).
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("invitation");
    if (token) {
      setInviteInput(token);
      setMode("activate");
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  async function checkInvitation() {
    if (authLock.current) return;
    authLock.current = true;
    setBusy(true);
    setError("");
    try {
      const raw = inviteInput.trim();
      // Accept a full activation link or the bare token.
      const token = raw.includes("invitation=")
        ? new URL(raw).searchParams.get("invitation") ?? raw
        : raw;
      setInvite(await previewInvitation(token));
    } catch (e) {
      setInvite(null);
      setError(e instanceof Error ? e.message : "This link is not valid. Ask your school for a new one.");
    } finally {
      authLock.current = false;
      setBusy(false);
    }
  }
  async function activate(e: React.FormEvent) {
    e.preventDefault();
    if (authLock.current) return;
    if (newPassword !== confirmPassword) {
      setError("The two passwords do not match.");
      return;
    }
    authLock.current = true;
    setBusy(true);
    setError("");
    try {
      const raw = inviteInput.trim();
      const token = raw.includes("invitation=")
        ? new URL(raw).searchParams.get("invitation") ?? raw
        : raw;
      await activateInvitation(token, newPassword);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not set the password. Ask your school for a new invite link.");
    } finally {
      authLock.current = false;
      setBusy(false);
    }
  }
  async function preview(userId: string) {
    if (authLock.current) return;
    authLock.current = true;
    setBusy(true);
    setError("");
    try {
      await demoSignIn(userId);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not open the demo. Check your connection and try again.");
    } finally {
      authLock.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="editorial-login min-h-svh bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border h-16 px-5 md:px-8">
        <PractoBrand className="text-2xl font-black tracking-[-.07em]" />
        <div className="flex items-center gap-2">
          <span className="mr-3 hidden text-[10px] font-semibold uppercase tracking-[.2em] sm:inline">
            Practicum / Management
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 rounded-full text-muted-foreground hover:text-foreground"
            aria-label="Toggle color theme"
            title="Switch light / dark theme"
            onClick={() =>
              setTheme(resolvedTheme === "dark" ? "light" : "dark")
            }
          >
            <Moon className="size-4 dark:hidden" />
            <Sun className="hidden size-4 dark:block" />
          </Button>
        </div>
      </header>
      <div className="relative grid min-h-[calc(100svh-64px)] w-full lg:grid-cols-2">
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden lg:right-1/2"
          aria-hidden="true"
        >
          {[1, 2, 3].map((number) => (
            <Image
              key={number}
              src={`/login-hero-${number}.png`}
              alt=""
              fill
              sizes="(max-width: 1023px) 100vw, 50vw"
              preload={number === 1}
              data-login-hero={number}
              data-active={hero === number}
              className={`object-cover object-center transition-opacity duration-1000 ease-in-out motion-reduce:transition-none ${hero === number ? "opacity-[.35] dark:opacity-[.25]" : "opacity-0"}`}
            />
          ))}
          <div className="absolute inset-0 bg-gradient-to-t from-background/95 via-background/60 to-background/30" />
        </div>
        <section
          aria-label="About Practo"
          className="relative hidden flex-col justify-center border-r border-border p-10 lg:flex xl:p-14"
        >
          <div className="relative">
            <p className="editorial-eyebrow">
              A clearer path from campus to career
            </p>
            <h1 className="mt-5 max-w-xl text-4xl font-semibold leading-[.98] tracking-[-.06em] lg:text-6xl xl:text-7xl">
              Good work.
              <br />
              Real progress.
              <br />
              <span className="font-serif font-normal italic">
                All in one place.
              </span>
            </h1>
            <div className="mt-6 grid max-w-md text-sm leading-7 text-muted-foreground">
              {heroSubtitles.map((subtitle, index) => (
                <p
                  key={subtitle}
                  data-login-subtitle={index + 1}
                  data-active={hero === index + 1}
                  aria-hidden={hero !== index + 1}
                  className={`col-start-1 row-start-1 transition-opacity duration-1000 ease-in-out motion-reduce:transition-none ${hero === index + 1 ? "opacity-100" : "opacity-0"}`}
                >
                  {subtitle}
                </p>
              ))}
            </div>
          </div>
          <div className="relative mt-10 grid grid-cols-3 border-y border-border py-5 text-xs">
            <div>
              <span className="editorial-eyebrow">01 / Students</span>
              <p className="mt-2">Track your work.</p>
            </div>
            <div>
              <span className="editorial-eyebrow">02 / Supervisors</span>
              <p className="mt-2">Guide the growth.</p>
            </div>
            <div>
              <span className="editorial-eyebrow">03 / Coordinators</span>
              <p className="mt-2">See the whole picture.</p>
            </div>
          </div>
        </section>
        <section className="relative flex items-center justify-center px-5 py-6 lg:bg-background lg:p-10">
          <div className="w-full max-w-sm">
            <p className="editorial-eyebrow">Your workspace awaits</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">
              Welcome back.
            </h2>
            <p className="mb-5 mt-2 text-sm leading-6 text-muted-foreground">
              Sign in to your practicum workspace.
            </p>
            {mode === "activate" ? (
              <form aria-busy={busy} onSubmit={activate} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="invite">Invitation link or code</Label>
                  <Input
                    id="invite"
                    className="h-11 bg-background/80 font-mono text-xs"
                    required
                    value={inviteInput}
                    onChange={(e) => {
                      setInviteInput(e.target.value);
                      setInvite(null);
                      setError("");
                    }}
                    placeholder="Paste the link your coordinator shared"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-full"
                    disabled={busy || inviteInput.trim().length < 20}
                    onClick={() => void checkInvitation()}
                  >
                    {busy ? "Checking…" : invite ? "Invitation verified" : "Verify invitation"}
                  </Button>
                </div>
                {invite && (
                  <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
                    <p className="font-medium">
                      Welcome, {invite.schoolName} {invite.role}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      Activate for <span className="font-medium">{invite.email}</span>.
                      Choose your own password below.
                    </p>
                    <div className="mt-3 space-y-2">
                      <Label htmlFor="new-password">New password</Label>
                      <div className="relative">
                        <Input
                          id="new-password"
                          type={visible ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setError("");
                          }}
                          className="h-11 bg-background/80 pr-11"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="absolute right-0 top-0 size-11"
                          aria-label={visible ? "Hide password" : "Show password"}
                          onClick={() => setVisible(!visible)}
                        >
                          {visible ? (
                            <EyeOff className="size-4" />
                          ) : (
                            <Eye className="size-4" />
                          )}
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        At least 8 characters, with one uppercase letter and one
                        number.
                      </p>
                      <Label htmlFor="confirm-password">Confirm password</Label>
                      <Input
                        id="confirm-password"
                        type={visible ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setError("");
                        }}
                        className="h-11 bg-background/80"
                      />
                    </div>
                  </div>
                )}
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                <Button
                  disabled={busy || !invite}
                  type="submit"
                  className="h-11 w-full justify-between"
                >
                  {busy ? "Activating…" : "Create my account"}{" "}
                  <ArrowUpRight className="size-4" />
                </Button>
                <button
                  type="button"
                  className="w-full text-center text-xs text-muted-foreground underline-offset-2 hover:underline"
                  onClick={() => {
                    setMode("signin");
                    setError("");
                  }}
                >
                  Back to sign in
                </button>
              </form>
            ) : (
              <form aria-busy={busy} onSubmit={submit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  className="h-11 bg-background/80"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError("");
                  }}
                  placeholder="you@university.edu"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={visible ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError("");
                    }}
                    className="h-11 bg-background/80 pr-11"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-0 size-11"
                    aria-label={visible ? "Hide password" : "Show password"}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </Button>
                </div>
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button
                disabled={busy}
                type="submit"
                className="h-11 w-full justify-between"
              >
                {busy ? "Signing in…" : "Sign in"}{" "}
                <ArrowUpRight className="size-4" />
              </Button>
            </form>
            )}
            <div className="mt-5 rounded-xl border border-border bg-card p-4">
              <p className="text-sm font-medium">New to the portal?</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Coordinators: create your own workspace. Students and
                supervisors: sign up with the invite link your coordinator or
                supervisor shared — no account is created without one.
              </p>
              <Button asChild className="mt-3 h-11 w-full justify-between">
                <Link href="/register?signup=coordinator">
                  Create account
                  <ArrowUpRight className="size-4" />
                </Link>
              </Button>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                Have an invitation link instead?{" "}
                <button
                  type="button"
                  className="font-medium text-primary underline-offset-2 hover:underline"
                  onClick={() => {
                    setMode("activate");
                    setError("");
                  }}
                >
                  Activate it here
                </button>
                . Forgot your password?{" "}
                <span className="text-muted-foreground">
                  Ask your coordinator to send you a reset link.
                </span>
              </p>
            </div>
            {serverError && (
              <div role="alert" className="mt-5 text-sm text-destructive">
                {serverError}
                <Button
                  variant="outline"
                  className="mt-2 w-full"
                  onClick={() => void initializePortal()}
                >
                  Retry connection
                </Button>
              </div>
            )}
            {users.length > 0 && (
              <section
                aria-label="Testing accounts"
                className="mt-5 border-t border-border pt-4"
              >
                <p className="text-xs font-semibold">Testing accounts</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {users
                    .filter(
                      (u, index) =>
                        users.findIndex((other) => other.role === u.role) ===
                        index,
                    )
                    .map((u) => (
                      <Button
                        key={u.id}
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void preview(u.id)}
                        className="h-11 min-w-0 bg-background/80 px-1 text-xs capitalize"
                        aria-label={`Try ${u.role} account`}
                      >
                        {u.role}
                      </Button>
                    ))}
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                  Sample data is shared across test sessions.
                </p>
              </section>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
