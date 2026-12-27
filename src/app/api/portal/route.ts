import { accountSnapshot, executeCommand } from "@/server/portal-service";
import { withTiming } from "@/server/timing";
import {
  requireAccount,
  checkOrigin,
  jsonBody,
  failure,
} from "@/server/security";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
async function GETInner() {
  try {
    return Response.json(await accountSnapshot(await requireAccount()), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return failure(error);
  }
}

export async function GET(...args: Parameters<typeof GETInner>) {
  return withTiming(
    "/api/portal GET",
    () => GETInner(...args),
  );
}

async function POSTInner(request: Request) {
  try {
    checkOrigin(request);
    const account = await requireAccount();
    const payload = await executeCommand(account, await jsonBody(request));
    return Response.json(payload);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(...args: Parameters<typeof POSTInner>) {
  return withTiming(
    "/api/portal POST",
    () => POSTInner(...args),
  );
}

