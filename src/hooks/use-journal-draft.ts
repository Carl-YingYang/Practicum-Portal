"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushChanges, portalStore } from "@/client/portal-client";
import { registerNavigationGuard } from "@/client/navigation-guard";
import { journalHours, type JournalCadence } from "@/domain/journal-period";
import type { Journal } from "@/lib/types";
export interface JournalDraftValues {
  date: string;
  tasks: string;
  learnings: string;
}

/** Local keepsake of what you typed, so a drop in connection never loses it. */
function localKey(studentId: string, cadence: string, id?: string) {
  return `practo:journal-draft:${studentId}:${cadence}:${id ?? "new"}`;
}
function readLocal(key: string): JournalDraftValues | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as JournalDraftValues;
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.tasks && !parsed.learnings) return null;
    return { date: parsed.date ?? "", tasks: parsed.tasks ?? "", learnings: parsed.learnings ?? "" };
  } catch {
    return null;
  }
}
function writeLocal(key: string, values: JournalDraftValues) {
  try {
    localStorage.setItem(key, JSON.stringify(values));
  } catch {
    /* private mode: the server autosave still protects the text */
  }
}
function clearLocal(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** Serial saves retain edits made while a request is pending, and all exits await them. */
export function useJournalDraft(
  studentId: string,
  cadence: JournalCadence,
  initial: JournalDraftValues,
  existing?: Journal,
) {
  const [form, setForm] = useState(initial);
  const latest = useRef(initial);
  const draftId = useRef(existing?.id);
  const revision = useRef(0),
    savedRevision = useRef(0);
  const inFlight = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  const [activeId, setActiveId] = useState(existing?.id);
  const [edited, setEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [recovered, setRecovered] = useState(false);
  const key = localKey(studentId, cadence, existing?.id);
  // Recover what you typed the last time, if it never reached the server.
  useEffect(() => {
    const local = readLocal(key);
    if (!local) return;
    const unchanged =
      local.tasks === initial.tasks && local.learnings === initial.learnings;
    if (unchanged) return;
    const locked =
      existing && !["draft", "rejected"].includes(existing.status);
    if (locked) return;
    latest.current = { ...latest.current, ...local };
    revision.current += 1;
    setForm(latest.current);
    setEdited(true);
    setRecovered(true);
    // Adopt the matching server draft, if one exists, so the next save
    // updates it instead of creating a second journal.
    if (!existing) {
      const match = portalStore
        .getState()
        .journals.find(
          (j) =>
            j.studentId === studentId &&
            j.cadence === cadence &&
            ["draft", "rejected"].includes(j.status) &&
            j.date === local.date,
        );
      if (match) draftId.current = match.id;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = useCallback((): Promise<void> => {
    if (inFlight.current) return inFlight.current;
    const work = async () => {
      if (mounted.current) {
        setSaving(true);
        setError("");
      }
      try {
        do {
          const currentRevision = revision.current;
          const values = { ...latest.current };
          if (!values.date || !studentId)
            throw new Error("Choose a valid date before saving.");
          const state = portalStore.getState();
          const record = state.journals.find(
            (journal) => journal.id === draftId.current,
          );
          if (record && !["draft", "rejected"].includes(record.status))
            throw new Error(
              "This journal is locked for review. Your text has not been overwritten.",
            );
          const hours = journalHours(
            state.timeLogs,
            studentId,
            values.date,
            cadence,
          ).hours;
          if (record) state.updateJournalDraft(record.id, { ...values, hours });
          else
            draftId.current = state.createJournal({
              studentId,
              ...values,
              hours,
              submit: false,
            });
          await flushChanges();
          savedRevision.current = currentRevision;
          // The server has the text now — the local keepsake can go.
          clearLocal(key);
          if (mounted.current) setActiveId(draftId.current);
        } while (savedRevision.current !== revision.current);
        if (mounted.current) setEdited(false);
      } catch (error) {
        if (mounted.current) {
          setEdited(true);
          setError(
            error instanceof Error
              ? error.message
              : "Draft could not be saved. Retry saving before leaving.",
          );
        }
        throw error;
      } finally {
        if (mounted.current) setSaving(false);
      }
    };
    const promise = work().finally(() => {
      inFlight.current = null;
    });
    inFlight.current = promise;
    return promise;
  }, [studentId, cadence]);
  function update(patch: Partial<JournalDraftValues>) {
    latest.current = { ...latest.current, ...patch };
    revision.current += 1;
    setForm(latest.current);
    setEdited(true);
    setError("");
    writeLocal(key, latest.current);
  }
  /** Called after a successful submit: the server has the final text. */
  function clearLocalDraft() {
    clearLocal(key);
    setRecovered(false);
  }
  function reset(values: JournalDraftValues) {
    if (inFlight.current)
      throw new Error("Wait for the current save to finish.");
    draftId.current = undefined;
    revision.current = 0;
    savedRevision.current = 0;
    latest.current = values;
    setForm(values);
    setActiveId(undefined);
    setEdited(false);
    setError("");
  }
  useEffect(() => {
    mounted.current = true;
    const unregister = registerNavigationGuard(async () => {
      if (inFlight.current) await inFlight.current;
      if (revision.current !== savedRevision.current) await save();
    });
    const warn = (event: BeforeUnloadEvent) => {
      if (revision.current !== savedRevision.current || inFlight.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      mounted.current = false;
      unregister();
      window.removeEventListener("beforeunload", warn);
    };
  }, [save]);
  useEffect(() => {
    if (!edited || error) return;
    const timer = setTimeout(() => {
      void save().catch(() => {});
    }, 750);
    return () => clearTimeout(timer);
  }, [form, edited, error, save]);
  return {
    form,
    update,
    save,
    reset,
    activeId,
    draftId,
    edited,
    saving,
    error,
    setError,
    recovered,
    clearLocalDraft,
  };
}
