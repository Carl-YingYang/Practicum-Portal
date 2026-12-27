import { PrismaClient } from "@prisma/client";
import { serverEnv } from "./env";
import { bumpQueryCount } from "./timing";
const globalDatabase = globalThis as unknown as {
  portalDatabase?: PrismaClient;
};
function getDb(): PrismaClient {
  if (!globalDatabase.portalDatabase) {
    // Validate the environment (naming missing variables) before the first
    // connection, but keep module import build-safe.
    serverEnv();
    const raw = new PrismaClient();
    // Count every query (feeds Server-Timing + [Timing] logs) and optionally
    // simulate remote-database round-trip latency so load tests include the
    // network cost of reaching a hosted Postgres pooler.
    const latency = Number(process.env.PORTAL_DB_LATENCY_MS ?? "0");
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms));
    const extended = raw.$extends({
      query: {
        $allModels: {
          async $allOperations({ args, query }) {
            bumpQueryCount();
            if (latency > 0) await sleep(latency);
            return query(args);
          },
        },
      },
    }) as unknown as PrismaClient;
    globalDatabase.portalDatabase = extended;
  }
  return globalDatabase.portalDatabase;
}
/** PrismaClient singleton cached on globalThis in development. Validation and
 * construction run at first use so `next build` works before env setup. */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getDb();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
