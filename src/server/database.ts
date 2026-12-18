import { PrismaClient } from "@prisma/client";
import { serverEnv } from "./env";
const globalDatabase = globalThis as unknown as {
  portalDatabase?: PrismaClient;
};
function getDb(): PrismaClient {
  if (!globalDatabase.portalDatabase) {
    // Validate the environment (naming missing variables) before the first
    // connection, but keep module import build-safe.
    serverEnv();
    globalDatabase.portalDatabase = new PrismaClient();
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
