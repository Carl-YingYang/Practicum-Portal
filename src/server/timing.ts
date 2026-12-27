import { AsyncLocalStorage } from "node:async_hooks";

/** Per-request timing: counts Prisma queries and measures route duration.
 * Every API route logs one line and (when it returns a Response) adds a
 * Server-Timing header so the browser Network tab shows ms + query count. */
interface TimingState {
  name: string;
  queries: number;
}

const storage = new AsyncLocalStorage<TimingState>();

export function startTiming(name: string): void {
  storage.enterWith({ name, queries: 0 });
}

export function bumpQueryCount(): void {
  const state = storage.getStore();
  if (state) state.queries += 1;
}

/** Wrap a route handler: logs `{route, ms, queries}` and stamps the response. */
export function withTiming(
  name: string,
  handler: () => Promise<Response>,
): Promise<Response> {
  return storage.run({ name, queries: 0 }, async () => {
    const started = performance.now();
    try {
      const response = await handler();
      const ms = Math.round(performance.now() - started);
      const { queries } = storage.getStore() ?? { queries: 0 };
      console.log(`[Timing] ${name} ${response.status} ${ms}ms ${queries}q`);
      const headers = new Headers(response.headers);
      headers.set(
        "Server-Timing",
        `app;dur=${ms},db;desc="q=${queries}"`,
      );
      // Buffer the body: re-streaming another Response's stream can hand
      // Next.js an already-consumed stream (empty 200s on fast routes).
      const body = await response.arrayBuffer();
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (error) {
      const ms = Math.round(performance.now() - started);
      const { queries } = storage.getStore() ?? { queries: 0 };
      console.log(`[Timing] ${name} ERROR ${ms}ms ${queries}q`);
      throw error;
    }
  });
}
