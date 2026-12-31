"use client";
import {
  createPortalStore,
  type AppState,
} from "@/domain/portal/engine";
import {
  mutationNames,
  dataKeys,
  type PortalData,
} from "@/domain/portal/snapshot";
import { defaultSchoolIdentity } from "@/lib/mock-data";
import { DEFAULT_EVALUATION_SHEETS } from "@/domain/evaluations/sheets";
import { roleHomeView } from "@/lib/nav";
import type { User, FirstLoginPasswordResult } from "@/lib/types";
import { toast } from "sonner";
import { guardedNavigation, prepareToLeave } from "./navigation-guard";
let generated: string[] | null = null;
export const portalStore = createPortalStore(() => {
  const id = crypto.randomUUID();
  generated?.push(id);
  return id;
});
// Sign out / account switch resets EVERY data key — branding, theme,
// evaluation sheets, placement groups included. Derived from dataKeys so a
// future collection can never be left holding the previous organization's
// records in the same browser.
const emptyCollections = Object.fromEntries(
  dataKeys.map((key) => [
    key,
    key === "schoolIdentity"
      ? structuredClone(defaultSchoolIdentity)
      : key === "evaluationSheets"
        ? structuredClone(DEFAULT_EVALUATION_SHEETS)
        : [],
  ]),
) as unknown as Pick<AppState, (typeof dataKeys)[number]>;
portalStore.setState(emptyCollections);
interface ServerState {
  revision?: number;
  data?: PortalData;
  currentUser: User | null;
  testMode?: boolean;
  demoAccounts?: User[];
}
interface PendingCommand {
  action: string;
  args: unknown[];
  ids: string[];
  requestId: string;
}
class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}
// A server answer (4xx/5xx) is a real verdict, not a network fluke: only
// connectivity problems and gateway blips (502/503/504) are retried.
const retryable = (e: unknown) =>
  !(e instanceof ApiError) ||
  e.status === undefined ||
  [502, 503, 504].includes(e.status);
const queue: PendingCommand[] = [];
// Commands the server could not accept (or the network lost) keep their
// original requestIds here so an explicit "Try again" re-sends exactly the
// same writes — the server dedupes by requestId, so nothing saves twice.
const failedCommands: PendingCommand[] = [];
// When an explicit action (see action-feedback.tsx) manages its own error
// surface, drain()'s generic toast is suppressed for that one failure so
// the user sees ONE error message, not toast + modal.
let suppressedErrorToasts = 0;
export function suppressNextSaveErrorToast() {
  suppressedErrorToasts++;
}
export function releaseErrorToastSuppression() {
  if (suppressedErrorToasts > 0) suppressedErrorToasts--;
}
export function hasFailedChanges() {
  return failedCommands.length > 0;
}
export async function retryFailedChanges() {
  if (!failedCommands.length) return;
  queue.unshift(...failedCommands.splice(0));
  processing ??= drain();
  await flushChanges();
}
let processing: Promise<void> | null = null,
  initialization: Promise<void> | null = null;
let appliedRevision = -1;
let confirmedState: ServerState | null = null;
async function request(path: string, body?: unknown): Promise<ServerState> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
    let result: ServerState & { error?: string };
    try {
      result = await response.json();
    } catch {
      throw new ApiError(
        "The server returned an incomplete response. Please retry.",
      );
    }
    if (!result || typeof result !== "object")
      throw new ApiError(
        "The server returned an invalid response. Please retry.",
      );
    if (!response.ok)
      throw new ApiError(
        result.error ?? "The server is unavailable.",
        response.status,
      );
    return result;
  } catch (error) {
    if (controller.signal.aborted)
      throw new ApiError("The connection timed out. Please retry.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
function apply(result: ServerState, navigate = false) {
  // A delayed poll must not replace a newer saved snapshot or a switched account.
  if (
    !navigate &&
    result.currentUser &&
    result.currentUser.id !== portalStore.getState().currentUser?.id
  )
    return;
  if (
    !navigate &&
    result.revision !== undefined &&
    result.revision < appliedRevision
  )
    return;
  confirmedState = structuredClone(result);
  if (navigate) {
    appliedRevision = -1;
    // A fresh sign-in/switch starts clean; old failed commands must never
    // leak into another account's session.
    failedCommands.length = 0;
  }
  if (result.revision !== undefined) appliedRevision = result.revision;
  const currentUser = result.currentUser;
  const data = result.data;
  if (data)
    for (const key of dataKeys)
      if (
        JSON.stringify(data[key]) ===
        JSON.stringify(portalStore.getState()[key])
      )
        Object.assign(data, { [key]: portalStore.getState()[key] });
  portalStore.setState({
    ...(data ?? emptyCollections),
    currentUser,
    hasHydrated: true,
    ...(navigate ? { syncStatus: "idle" as const, syncError: "" } : {}),
    ...(result.testMode === undefined
      ? {}
      : { testMode: result.testMode, demoAccounts: result.demoAccounts ?? [] }),
    ...(navigate
      ? {
          view: currentUser ? roleHomeView[currentUser.role] : "login",
          viewParams: {},
          history: [],
        }
      : {}),
  });
}
async function drain() {
  portalStore.setState({ syncStatus: "saving", syncError: "" });
  try {
    let latest: ServerState | undefined;
    while (queue.length) {
      const command = queue[0];
      // Same requestId on retries prevents duplicate writes after a lost reply.
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          latest = await request("/api/portal", command);
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (!retryable(error)) break;
          if (attempt < 2)
            await new Promise((resolve) =>
              setTimeout(resolve, 250 * (attempt + 1)),
            );
        }
      }
      if (lastError) throw lastError;
      queue.shift();
    }
    if (latest) apply(latest);
    portalStore.setState({ syncStatus: "idle", syncError: "" });
  } catch (error) {
    // The failed command (and everything queued behind it) is kept — with
    // its original requestId — so an explicit "Try again" can re-send it;
    // the optimistic local edits are rolled back below and the draft text
    // stays in the editor for the retry.
    const dropped = Math.max(queue.length - 1, 0);
    failedCommands.push(...queue.splice(0));
    // Restore authoritative data; an explicit Save failure never stays displayed
    // as a successful local edit. Draft text remains in the editor for retry.
    try {
      apply(await request("/api/auth/session"));
    } catch {
      if (confirmedState) apply(structuredClone(confirmedState));
    }
    const message =
      error instanceof Error ? error.message : "Changes could not be saved.";
    const description =
      dropped > 0
        ? `${message} ${dropped} other pending change(s) were also discarded.`
        : message;
    portalStore.setState({ syncStatus: "error", syncError: message });
    // An explicit action (action-feedback.tsx) that manages its own error
    // modal suppresses this toast once, so the failure shows up once.
    if (suppressedErrorToasts > 0) suppressedErrorToasts--;
    else toast.error("Changes were not saved", { description });
  } finally {
    processing = null;
  }
}
export async function flushChanges() {
  if (processing) await processing;
  if (portalStore.getState().syncStatus === "error")
    throw new Error(portalStore.getState().syncError);
}
export async function refreshPortal() {
  if (processing) return;
  const accountId = portalStore.getState().currentUser?.id;
  let result: ServerState;
  try {
    result = await request("/api/auth/session");
  } catch (error) {
    if (!processing && accountId === portalStore.getState().currentUser?.id)
      portalStore.setState({
        syncStatus: "error",
        syncError:
          "Connection unavailable. Reconnect to refresh saved records.",
      });
    throw error;
  }
  if (processing || accountId !== portalStore.getState().currentUser?.id)
    return;
  apply(result);
  portalStore.setState({ syncStatus: "idle", syncError: "" });
}
export async function initializePortal() {
  if (initialization) return initialization;
  portalStore.setState({ hasHydrated: false });
  initialization = request("/api/auth/session")
    .then((result) => apply(result, true))
    .catch((error) => {
      portalStore.setState({
        hasHydrated: true,
        syncStatus: "error",
        syncError: error.message,
      });
      initialization = null;
    });
  return initialization;
}
export async function signIn(email: string, password: string) {
  apply(await request("/api/auth/login", { email, password }), true);
}
export async function previewInvitation(token: string) {
  return (await request(
    `/api/auth/invitation?token=${encodeURIComponent(token)}`,
  )) as unknown as { email: string; role: string; schoolName: string };
}
export async function activateInvitation(token: string, password: string) {
  apply(
    await request("/api/auth/activate", { token, password }),
    true,
  );
}
export async function demoSignIn(userId: string) {
  await prepareToLeave();
  await flushChanges();
  apply(await request("/api/auth/demo", { userId }), true);
}
export async function signOut() {
  await prepareToLeave();
  await flushChanges();
  await request("/api/auth/logout", {});
  apply({ currentUser: null }, true);
}
export async function updateOwnPassword(
  currentPassword: string,
  newPassword: string,
  requestId?: string,
) {
  await flushChanges();
  const firstLogin = portalStore.getState().currentUser?.mustChangePassword;
  // requestId lets an explicit retry reuse the same idempotency id.
  apply(
    await request("/api/auth/password", {
      currentPassword,
      newPassword,
      requestId,
    }),
    !!firstLogin,
  );
}
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<FirstLoginPasswordResult> {
  try {
    await updateOwnPassword(currentPassword, newPassword);
    return { ok: true };
  } catch (error) {
    toast.error(
      error instanceof Error ? error.message : "Password could not be changed.",
    );
    return { ok: false, reason: "bad-temp" };
  }
}
export async function resetTestData() {
  await prepareToLeave();
  await flushChanges();
  await request("/api/test/reset", {});
  apply(await request("/api/auth/session"), true);
}
for (const action of mutationNames) {
  const original = portalStore.getState()[action] as (
    ...args: unknown[]
  ) => unknown;
  portalStore.setState({
    [action]: (...args: unknown[]) => {
      if (!portalStore.getState().currentUser)
        throw new Error("Please sign in first.");
      generated = [];
      let result: unknown, ids: string[];
      try {
        result = original(...args);
        ids = generated;
      } finally {
        generated = null;
      }
      const cleanArgs = [...args];
      // Trailing blanks are dropped: JSON turns a missing argument into
      // null, and the server schema treats a trailing null the same as an
      // absent one.
      while (
        cleanArgs.length &&
        (cleanArgs.at(-1) === undefined || cleanArgs.at(-1) === null)
      )
        cleanArgs.pop();
      if (action === "updateSchoolIdentity") {
        const patch = cleanArgs[0] as Record<string, unknown>;
        for (const key of ["logoDataUrl", "bannerDataUrl", "heroImage"])
          if (key in patch && patch[key] === undefined) patch[key] = null;
      }
      queue.push({
        action,
        args: JSON.parse(JSON.stringify(cleanArgs)),
        ids,
        requestId: crypto.randomUUID(),
      });
      processing ??= drain();
      return result;
    },
  });
}
const originalNavigate = portalStore.getState().navigate;
const originalBack = portalStore.getState().back;
portalStore.setState({
  navigate: (view, params) =>
    guardedNavigation(() => originalNavigate(view, params)),
  back: () => guardedNavigation(originalBack),
});
portalStore.setState({
  loginAs: (userId) => {
    void flushChanges()
      .then(() => demoSignIn(userId))
      .catch((error) => toast.error(error.message));
  },
  login: (role) => {
    const user = portalStore
      .getState()
      .demoAccounts.find((u) => u.role === role);
    if (user)
      void demoSignIn(user.id).catch((error) => toast.error(error.message));
  },
  hydratePrototype: initializePortal,
  hydrateSchools: () => {},
  hydrateSchoolIdentity: () => {},
  logout: () => {
    void signOut()
      .then(() => toast.success("Signed out"))
      .catch((error) => toast.error(error.message));
  },
  resetPrototype: () => {
    void resetTestData().catch((error) => toast.error(error.message));
  },
});
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (event) => {
    if (processing) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  // Refresh-on-focus is throttled: returning to the tab does not need a full
  // snapshot more than once every 15 seconds.
  let lastFocusRefresh = 0;
  window.addEventListener("focus", () => {
    if (Date.now() - lastFocusRefresh < 15000) return;
    lastFocusRefresh = Date.now();
    void refreshPortal().catch(() => {});
  });
  // Background polling checks the school revision only (a few bytes) every
  // 60 seconds while the tab is visible; the full snapshot is fetched just
  // once when a change is detected. A 401 means the session or the account
  // is gone (for example the coordinator disabled the account) — sign out.
  async function pollRevision() {
    if (
      document.visibilityState !== "visible" ||
      !portalStore.getState().currentUser
    )
      return;
    try {
      const response = await fetch("/api/auth/revision", {
        cache: "no-store",
      });
      if (response.status === 401) {
        if (portalStore.getState().currentUser)
          await signOut().catch(() => {});
        toast.info("Signed out", {
          description: "Your session ended. Please sign in again.",
        });
        return;
      }
      if (!response.ok) return;
      const payload = (await response.json()) as { revision?: number };
      if (
        typeof payload.revision === "number" &&
        payload.revision > appliedRevision
      )
        await refreshPortal().catch(() => {});
    } catch {
      // Network hiccup: the next poll retries; refreshPortal already
      // surfaces connection errors when it does run.
    }
  }
  setInterval(() => {
    void pollRevision();
  }, 60000);
}

/**
 * Test hook: automated browser tests read `view` / `currentUser.role` and
 * navigate through the same store the UI uses. Not used by the app itself.
 */
declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    __PORTAL_STORE__?: any;
  }
}
if (typeof window !== "undefined") {
  window.__PORTAL_STORE__ = portalStore;
}
