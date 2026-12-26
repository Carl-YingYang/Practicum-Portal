import { z } from "zod";
import { accountSnapshot } from "@/server/portal-service";
import {
  HttpError,
  checkOrigin,
  jsonBody,
  failure,
  createSession,
  removeSession,
} from "@/server/security";
import { consumeInvitation } from "@/server/invitations";
import { dbRateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PASSWORD_RULE =
  "Use at least 8 characters, with one uppercase letter and one number.";

/** Public: activate an invited account. Validates the single-use token,
 * sets the password chosen by the user and opens their first session. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    await dbRateLimit(request, "activate", 10, 15 * 60 * 1000);
    const body = await jsonBody(request);
    const parsed = z
      .object({
        token: z.string().min(20).max(200),
        password: z
          .string()
          .min(8)
          .max(128)
          .regex(/[A-Z]/)
          .regex(/[0-9]/),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success)
      throw new HttpError(400, PASSWORD_RULE);
    const account = await consumeInvitation(parsed.data.token, parsed.data.password);
    await removeSession();
    await createSession(account.id);
    return Response.json(await accountSnapshot(account));
  } catch (error) {
    return failure(error);
  }
}
