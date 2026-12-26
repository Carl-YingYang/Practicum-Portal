import { z } from "zod";

/**
 * Server-only environment validation. Fails fast at startup naming the missing
 * VARIABLE NAMES only — values are never read, logged or echoed here.
 */
const url = z.string().trim().regex(/^postgres(ql)?:\/\//);
const schema = z.object({
  DATABASE_URL: url,
  DIRECT_URL: url.optional(),
  APP_ENV: z.enum(["development", "testing", "production"]).optional(),
  ENABLE_DEMO_LOGIN: z.enum(["true", "false"]).optional(),
  APP_ORIGIN: z.string().trim().optional(),
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  SUPABASE_URL: z.string().trim().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().trim().optional(),
  OBJECT_SIGNING_SECRET: z.string().trim().optional(),
  LOCAL_STORAGE_DIR: z.string().trim().optional(),
  PORTAL_STORAGE_MB: z.coerce.number().min(1).max(102400).optional(),
  PORTAL_STUDENT_UPLOAD_MB: z.coerce.number().min(1).max(1024).optional(),
  PORTAL_STUDENT_MAX_IMAGES: z.coerce.number().int().min(0).max(200).optional(),
  BOOTSTRAP_COORDINATOR_EMAIL: z.string().trim().email().optional(),
  BOOTSTRAP_COORDINATOR_NAME: z.string().trim().optional(),
  BOOTSTRAP_COORDINATOR_PASSWORD: z.string().min(8).optional(),
  BOOTSTRAP_SCHOOL_NAME: z.string().trim().optional(),
  /** When set, coordinator self-registration requires this code. Unset means
   * coordinator sign-up is disabled entirely (default). */
  COORDINATOR_SIGNUP_CODE: z.string().trim().min(6).max(128).optional(),
  TEST_DATABASE_URL: url.optional(),
});

type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => issue.path.join("."));
    throw new Error(
      `Invalid environment configuration. Check these variable names: ${[
        ...new Set(names),
      ].join(", ")}.`,
    );
  }
  cached = parsed.data;
  return cached;
}

/** Direct/session URL for migrations; falls back to the runtime URL. */
export function directUrl() {
  return serverEnv().DIRECT_URL ?? serverEnv().DATABASE_URL;
}

export function appEnv() {
  return serverEnv().APP_ENV ?? "development";
}
