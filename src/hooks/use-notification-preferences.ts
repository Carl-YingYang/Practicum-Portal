"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { reportRequest } from "@/client/reports";
import type { NotificationItem } from "@/lib/use-notifications";
interface Preferences {
  sound: boolean;
  readIds: string[];
  seenIds: string[];
  /** Marks that these preferences use the new sound default. Saved
   * preferences from before it existed had sound: false only because that
   * WAS the old default — they are migrated once (see the API route). */
  v2?: boolean;
}
const defaults: Preferences = {
  sound: true,
  readIds: [],
  seenIds: [],
  v2: true,
};
// Remounting the dropdown must not refetch preferences for the same account;
// one shared fetch per account with a small module cache prevents the
// request storms seen in development.
const cache = new Map<string, Preferences>();
const loading = new Map<string, Promise<Preferences>>();

function loadPreferences(accountId: string): Promise<Preferences> {
  const cached = cache.get(accountId);
  if (cached) return Promise.resolve(cached);
  let work = loading.get(accountId);
  if (!work) {
    work = reportRequest<Preferences>("/api/preferences/notifications")
      .then((p) => {
        cache.set(accountId, p);
        return p;
      })
      .finally(() => loading.delete(accountId));
    loading.set(accountId, work);
  }
  return work;
}

// One AudioContext for the whole app, unlocked on the first user gesture
// (browsers block audio until the user interacts). It must NOT be closed
// when the dropdown unmounts, or the unlock would be lost.
let sharedAudio: AudioContext | null = null;
function ensureAudio(): AudioContext {
  if (!sharedAudio) sharedAudio = new AudioContext();
  return sharedAudio;
}
function unlockAudio() {
  try {
    const context = ensureAudio();
    if (context.state === "suspended") void context.resume();
  } catch {
    /* browsers without WebAudio: visual notifications keep working */
  }
}
if (typeof window !== "undefined") {
  const unlock = () => unlockAudio();
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
}

/**
 * A short two-tone chime. Peak gain 0.35 — clearly audible next to the old
 * `volume * 0.08` (≈0.03) — while tones are staggered and enveloped so the
 * summed waveform never approaches clipping.
 */
async function playChime() {
  const context = ensureAudio();
  if (context.state === "suspended") await context.resume();
  const now = context.currentTime;
  const tone = (freq: number, start: number, peak: number, duration: number) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now + start);
    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.linearRampToValueAtTime(peak, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start(now + start);
    osc.stop(now + start + duration + 0.05);
  };
  tone(880, 0, 0.35, 0.28);
  tone(1174.7, 0.12, 0.3, 0.32);
}

export function useNotificationPreferences(
  accountId: string | undefined,
  notifications: NotificationItem[],
) {
  const [preferences, setPreferences] = useState(defaults),
    [loadedAccount, setLoadedAccount] = useState<string | undefined>(),
    [error, setError] = useState("");
  const ready = !!accountId && loadedAccount === accountId;
  const generation = useRef(0);
  const initialized = useRef(false),
    seen = useRef(new Set<string>()),
    revision = useRef(0),
    saved = useRef(0),
    latest = useRef(defaults),
    inFlight = useRef<Promise<void> | null>(null);
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    generation.current++;
    inFlight.current = null;
    initialized.current = false;
    seen.current = new Set();
    revision.current = 0;
    saved.current = 0;
    void loadPreferences(accountId)
      .then((p) => {
        if (!cancelled) {
          latest.current = p;
          setPreferences(p);
          setLoadedAccount(accountId);
          setError("");
        }
      })
      .catch((e) => {
        if (!cancelled) setError((e as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);
  const change = useCallback((patch: Partial<Preferences>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    revision.current++;
    setPreferences(next);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const ids = notifications.map((n) => n.id);
    if (!initialized.current) {
      seen.current = new Set([...latest.current.seenIds, ...ids]);
      initialized.current = true;
      change({ seenIds: [...seen.current].slice(-2000) });
      return;
    }
    const added = ids.filter((id) => !seen.current.has(id));
    if (!added.length) return;
    for (const id of added) seen.current.add(id);
    change({ seenIds: [...seen.current].slice(-2000) });
    if (latest.current.sound)
      void playChime().catch(() =>
        setError("Sound is unavailable. Visual notifications remain active."),
      );
  }, [notifications, ready, change]);
  const persist = useCallback(async () => {
    if (!accountId || inFlight.current) return inFlight.current ?? undefined;
    const epoch = generation.current;
    const work = async () => {
      try {
        while (
          epoch === generation.current &&
          saved.current !== revision.current
        ) {
          const captured = revision.current;
          await reportRequest("/api/preferences/notifications", "POST", {
            ...latest.current,
            accountId,
          });
          if (epoch !== generation.current) return;
          cache.set(accountId, { ...latest.current });
          saved.current = captured;
        }
        if (epoch === generation.current) setError("");
      } catch (e) {
        if (epoch === generation.current) setError((e as Error).message);
      }
    };
    inFlight.current = work().finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, [accountId]);
  useEffect(() => {
    if (!ready || saved.current === revision.current) return;
    const timer = setTimeout(() => void persist(), 350);
    return () => clearTimeout(timer);
  }, [preferences, ready, persist]);
  return {
    preferences,
    ready,
    error,
    readIds: new Set(preferences.readIds),
    markRead: (ids: string[]) =>
      change({
        readIds: [...new Set([...latest.current.readIds, ...ids])].slice(-2000),
      }),
    // The single mute toggle: sound is on by default; unchecking mutes.
    setSound: (sound: boolean) => {
      change({ sound, v2: true });
      if (sound) unlockAudio();
    },
    retry: () => void persist(),
  };
}
