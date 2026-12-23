import "server-only";
import { z } from "zod";

/**
 * Validated server-side environment. Importing this from a client component
 * fails at build time (`server-only`), which keeps secrets out of the browser.
 * Values are parsed lazily so `next build` and `prisma generate` work without
 * a configured database.
 */
const serverSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  DEMO_MODE_ALLOWED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

const demoModeFlagSchema = z.enum(["true", "false"]).optional();

/**
 * Server-only runtime gate for Demo Mode account creation.
 * Fails closed (`false`) unless `DEMO_MODE_ALLOWED` is explicitly `"true"`.
 * Read directly from `process.env` so test suites and environment toggles take
 * effect without bypassing `getServerEnv()`'s cached database/auth config.
 */
export function isDemoModeAllowed(): boolean {
  const parsed = demoModeFlagSchema.safeParse(process.env.DEMO_MODE_ALLOWED);
  return parsed.success && parsed.data === "true";
}

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  if (!cached) {
    const parsed = serverSchema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
      throw new Error(`Invalid environment configuration — ${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}
