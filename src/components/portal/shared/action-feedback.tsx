"use client";
/**
 * ONE shared action helper + ONE centered modal for every mutating action
 * (create / save / submit / send / approve / reject / accept / decline /
 * delete / archive / assign / clock in-out / upload / download / export /
 * copy link / password / sign out).
 *
 * States, per the product spec:
 * - working: spinner + plain text ("Saving your journal..."); after 10 s an
 *   extra "Still working, please don't close this page." line appears.
 * - success: shown ONLY after the server confirms (the caller awaits
 *   flushChanges() or the request inside `action`); auto-closes after
 *   1.5 s, or tap OK. Exactly one success message per action — callers must
 *   not fire their own success toast on top.
 * - error: what happened + what to do + "Try again" + "Close". The page
 *   underneath keeps the user's typed input (this modal is an overlay; the
 *   queued-command rollback in portal-client deliberately keeps draft text).
 * - confirm (optional, same modal): for delete / reject / archive and
 *   similar destructive actions.
 *
 * Double-tap safety: the modal overlay blocks every pointer event while an
 * action runs, and runAction() folds new calls into the in-flight one, so a
 * single action can never produce two success messages. A retry of a queued
 * store command re-queues the SAME commands with the SAME requestIds via
 * retryFailedChanges() (see portal-client.ts), so nothing is saved twice.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import {
  flushChanges,
  hasFailedChanges,
  retryFailedChanges,
  suppressNextSaveErrorToast,
  releaseErrorToastSuppression,
} from "@/client/portal-client";

type ConfirmSpec = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

export type ActionSpec = {
  /** Plain text while working, e.g. "Saving your journal..." */
  working: string;
  /** Shown only after the server confirmed. Defaults to "Saved." */
  success?: string;
  /** Optional confirmation step (delete, reject, archive...). */
  confirm?: ConfirmSpec;
  /** The work: store action(s) + `await flushChanges()`, or a direct request. */
  action: () => Promise<void>;
  /** What the user should do next, shown on the error screen. */
  errorHint?: string;
};

type Phase =
  | { kind: "confirm"; spec: ConfirmSpec }
  | { kind: "working"; text: string }
  | { kind: "success"; text: string }
  | { kind: "error"; text: string; hint: string };

interface ActionFeedbackApi {
  run: (spec: ActionSpec) => Promise<boolean>;
}

const ActionFeedbackContext = createContext<ActionFeedbackApi>({
  run: async () => false,
});

const GENERIC_HINT =
  "Check your connection, then try again. Anything you typed is still here.";

const STILL_WORKING = " Still working, please don't close this page.";

export function ActionFeedbackProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase | null>(null);
  // One action at a time, globally: a second tap while one is running is
  // folded into the in-flight action (it returns the same promise).
  const activeRef = useRef<Promise<boolean> | null>(null);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    slowTimerRef.current = null;
    closeTimerRef.current = null;
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const close = useCallback(() => {
    clearTimers();
    setPhase(null);
  }, [clearTimers]);

  const showWorking = useCallback(
    (text: string) => {
      setPhase({ kind: "working", text });
      // After 10 seconds of work, tell the user to keep the page open.
      slowTimerRef.current = setTimeout(() => {
        setPhase((p) =>
          p && p.kind === "working" ? { ...p, text: p.text + STILL_WORKING } : p,
        );
      }, 10000);
    },
    [],
  );

  const showSuccess = useCallback(
    (text: string) => {
      clearTimers();
      setPhase({ kind: "success", text });
      closeTimerRef.current = setTimeout(close, 1500);
    },
    [close, clearTimers],
  );

  const showError = useCallback((text: string, hint: string) => {
    clearTimers();
    setPhase({ kind: "error", text, hint });
  }, []);

  const run = useCallback(
    (spec: ActionSpec): Promise<boolean> => {
      // Block double taps / concurrent actions.
      if (activeRef.current) return activeRef.current;

      const errorMessage = (error: unknown) =>
        error instanceof Error && error.message
          ? error.message
          : "The change could not be saved.";

      const execute = async (): Promise<boolean> => {
        if (spec.confirm) {
          const confirmed = await new Promise<boolean>((resolve) => {
            setPhase({ kind: "confirm", spec: spec.confirm! });
            confirmResolverRef.current = resolve;
          });
          if (!confirmed) {
            close();
            return false;
          }
        }

        let error: unknown;
        setPhase({ kind: "working", text: spec.working });
        slowTimerRef.current = setTimeout(() => {
          setPhase((p) =>
            p && p.kind === "working" ? { ...p, text: p.text + STILL_WORKING } : p,
          );
        }, 10000);
        try {
          await spec.action();
          showSuccess(spec.success ?? "Saved.");
          return true;
        } catch (caught) {
          error = caught;
        }

        // Error loop: show what happened, let the user retry or close.
        while (true) {
          showError(errorMessage(error), spec.errorHint ?? GENERIC_HINT);
          const choice = await new Promise<"retry" | "close">((resolve) => {
            errorChoiceResolverRef.current = resolve;
          });
          if (choice === "close") {
            close();
            return false;
          }
          showWorking(spec.working);
          try {
            // A retry of a queued store command reuses the ORIGINAL
            // requestIds (retryFailedChanges) so the server can never apply
            // it twice. Direct-API actions have no stored command, so the
            // closure simply runs again.
            if (hasFailedChanges()) await retryFailedChanges();
            else await spec.action();
            showSuccess(spec.success ?? "Saved.");
            return true;
          } catch (caught) {
            error = caught;
          }
        }
      };

      const promise = execute().finally(() => {
        if (activeRef.current === promise) activeRef.current = null;
      });
      activeRef.current = promise;
      return promise;
    },
    [close, showError, showSuccess, showWorking],
  );

  // Resolvers wired to the modal buttons (one interaction at a time — the
  // modal only exists while an action is in flight).
  const confirmResolverRef = useRef<((v: boolean) => void) | null>(null);
  const errorChoiceResolverRef = useRef<((v: "retry" | "close") => void) | null>(
    null,
  );

  const api = useMemo(() => ({ run }), [run]);

  return (
    <ActionFeedbackContext.Provider value={api}>
      {children}
      {phase ? (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
          style={{
            paddingTop: "max(1rem, env(safe-area-inset-top))",
            paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
          }}
          // The overlay swallows every tap while an action runs: double-tap
          // protection for the whole page.
          onPointerDown={(event) => event.preventDefault()}
        >
          <div className="absolute inset-0 bg-black/45" />
          <div
            role="dialog"
            aria-modal="true"
            aria-live="polite"
            className="relative flex max-h-[85dvh] w-full max-w-sm flex-col gap-4 overflow-y-auto rounded-xl bg-card p-5 text-card-foreground shadow-xl"
          >
            {phase.kind === "confirm" ? (
              <>
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold leading-snug">
                    {phase.spec.title}
                  </h2>
                  {phase.spec.description ? (
                    <p className="text-base leading-relaxed text-muted-foreground">
                      {phase.spec.description}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full text-base sm:w-auto"
                    onClick={() => {
                      confirmResolverRef.current?.(false);
                      confirmResolverRef.current = null;
                    }}
                  >
                    {phase.spec.cancelLabel ?? "Cancel"}
                  </Button>
                  <Button
                    type="button"
                    variant={phase.spec.destructive ? "destructive" : "default"}
                    className="min-h-11 w-full text-base sm:w-auto"
                    onClick={() => {
                      confirmResolverRef.current?.(true);
                      confirmResolverRef.current = null;
                    }}
                  >
                    {phase.spec.confirmLabel ?? "Confirm"}
                  </Button>
                </div>
              </>
            ) : null}

            {phase.kind === "working" ? (
              <div className="flex flex-col items-center gap-3 py-2 text-center">
                <span
                  className="size-7 animate-spin rounded-full border-[3px] border-muted-foreground/25 border-t-foreground"
                  aria-hidden="true"
                />
                <p className="text-base leading-relaxed">{phase.text}</p>
              </div>
            ) : null}

            {phase.kind === "success" ? (
              <div className="flex flex-col items-center gap-3 py-2 text-center">
                <span
                  className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="size-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    aria-hidden="true"
                  >
                    <path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <p className="text-base font-medium leading-relaxed">{phase.text}</p>
                <Button
                  type="button"
                  className="min-h-11 w-full text-base sm:w-auto sm:px-8"
                  onClick={close}
                >
                  OK
                </Button>
              </div>
            ) : null}

            {phase.kind === "error" ? (
              <>
                <div className="space-y-2">
                  <h2 className="text-base font-semibold leading-snug">
                    That didn&apos;t go through
                  </h2>
                  <p className="text-base leading-relaxed">{phase.text}</p>
                  <p className="text-base leading-relaxed text-muted-foreground">
                    {phase.hint}
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full text-base sm:w-auto"
                    onClick={() => {
                      errorChoiceResolverRef.current?.("close");
                      errorChoiceResolverRef.current = null;
                    }}
                  >
                    Close
                  </Button>
                  <Button
                    type="button"
                    className="min-h-11 w-full text-base sm:w-auto"
                    onClick={() => {
                      errorChoiceResolverRef.current?.("retry");
                      errorChoiceResolverRef.current = null;
                    }}
                  >
                    Try again
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </ActionFeedbackContext.Provider>
  );
}

export function useActionRunner() {
  return useContext(ActionFeedbackContext).run;
}

/**
 * Convenience wrapper for the most common pattern: run store mutation(s),
 * wait for the server to confirm, report through the shared modal.
 * Suppresses drain()'s own error toast for the flush it manages, so a
 * failure surfaces as ONE error message (this modal), not toast + modal.
 */
export async function runQueuedAction(
  run: (spec: ActionSpec) => Promise<boolean>,
  spec: Omit<ActionSpec, "action">,
  mutate: () => void,
): Promise<boolean> {
  return run({
    ...spec,
    action: async () => {
      suppressNextSaveErrorToast();
      try {
        mutate();
        await flushChanges();
      } finally {
        releaseErrorToastSuppression();
      }
    },
  });
}
