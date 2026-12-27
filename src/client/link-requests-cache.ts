"use client";

/** One shared, TTL-cached fetch for supervisor/student link requests.
 * The sidebar badge, the student Connect page and the supervisor's Student
 * Requests page all read the same endpoint; without this cache the badge
 * refetched on every view change (duplicated work on each navigation). */

const TTL_MS = 30_000;

let cache: { data: unknown; at: number } | null = null;
let inFlight: Promise<unknown> | null = null;

async function load(): Promise<unknown> {
  const response = await fetch("/api/link-requests", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load link requests.");
  const payload = await response.json();
  return (payload.requests ?? []) as unknown;
}

export async function fetchLinkRequests<T = unknown[]>(): Promise<T> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data as T;
  if (!inFlight) {
    inFlight = load().finally(() => {
      inFlight = null;
    });
  }
  const data = (await inFlight) as T;
  cache = { data, at: Date.now() };
  return data;
}

/** Call after a join/accept/decline so the next read is fresh. */
export function invalidateLinkRequests(): void {
  cache = null;
}
