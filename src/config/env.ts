import "server-only";
import path from "node:path";
import { z } from "zod";

/**
 * Validated server-side environment. Importing this from a client component
 * fails at build time (`server-only`), which keeps secrets out of the browser.
 * Values are parsed lazily so `next build` and `prisma generate` work without
 * a configured database or OAuth credentials.
 */
const serverSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  // Prisma Postgres on Vercel provides a pooled URL for application traffic.
  // Prisma CLI migrations continue to use the direct DATABASE_URL.
  DATABASE_URL_POOLED: z.string().min(1).optional(),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  AUTH_GOOGLE_ID: z.string().optional(),
  AUTH_GOOGLE_SECRET: z.string().optional(),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_INSTAGRAM_APP_ID: z.string().optional(),
  META_INSTAGRAM_APP_SECRET: z.string().optional(),
  META_GRAPH_API_VERSION: z
    .string()
    .regex(/^v\\d+\\.\\d+$/, "META_GRAPH_API_VERSION must match format vXX.Y")
    .default("v25.0"),
  META_FACEBOOK_REDIRECT_URI: z.string().url().optional(),
  META_INSTAGRAM_REDIRECT_URI: z.string().url().optional(),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  MEDIA_STORAGE_DIR: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverSchema>;

const graphApiVersionSchema = z.string().regex(/^v\\d+\\.\\d+$/);
const httpUrlSchema = z.string().url().refine((value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}, "Redirect URI must use http or https");

export class IntegrationConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegrationConfigError";
  }
}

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

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function hasValidBase64Key32(raw: string | undefined): boolean {
  const trimmed = nonEmpty(raw);
  if (!trimmed) return false;
  // Strictly check standard base64 characters and decoded byte length = 32 (AES-256).
  if (!/^[A-Za-z0-9+/]+=*$/.test(trimmed)) return false;
  const decoded = Buffer.from(trimmed, "base64");
  return decoded.length === 32;
}

/**
 * Returns the pinned Meta Graph API version. Defaults to `v25.0`
 * (official Meta release supported through July 29, 2028).
 */
export function getMetaGraphApiVersion(): string {
  const raw = nonEmpty(process.env.META_GRAPH_API_VERSION);
  if (!raw) return "v25.0";
  const parsed = graphApiVersionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new IntegrationConfigError(
      "META_GRAPH_API_VERSION must match format vXX.Y (for example v25.0).",
    );
  }
  return parsed.data;
}

export function getGoogleOAuthCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = nonEmpty(process.env.AUTH_GOOGLE_ID);
  const clientSecret = nonEmpty(process.env.AUTH_GOOGLE_SECRET);
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function isGoogleAuthConfigured(): boolean {
  return getGoogleOAuthCredentials() !== null;
}

export function isFacebookIntegrationConfigured(): boolean {
  const appId = nonEmpty(process.env.META_APP_ID);
  const appSecret = nonEmpty(process.env.META_APP_SECRET);
  const redirectUri = nonEmpty(process.env.META_FACEBOOK_REDIRECT_URI);
  return Boolean(
    appId &&
      appSecret &&
      redirectUri &&
      httpUrlSchema.safeParse(redirectUri).success &&
      hasValidBase64Key32(process.env.TOKEN_ENCRYPTION_KEY),
  );
}

export function isInstagramIntegrationConfigured(): boolean {
  const appId = nonEmpty(process.env.META_INSTAGRAM_APP_ID);
  const appSecret = nonEmpty(process.env.META_INSTAGRAM_APP_SECRET);
  const redirectUri = nonEmpty(process.env.META_INSTAGRAM_REDIRECT_URI);
  return Boolean(
    appId &&
      appSecret &&
      redirectUri &&
      httpUrlSchema.safeParse(redirectUri).success &&
      hasValidBase64Key32(process.env.TOKEN_ENCRYPTION_KEY),
  );
}

export function getFacebookOAuthConfig(): {
  appId: string;
  appSecret: string;
  redirectUri: string;
  graphVersion: string;
} {
  const appId = nonEmpty(process.env.META_APP_ID);
  const appSecret = nonEmpty(process.env.META_APP_SECRET);
  const redirectUri = nonEmpty(process.env.META_FACEBOOK_REDIRECT_URI);
  if (!appId || !appSecret || !redirectUri) {
    throw new IntegrationConfigError(
      "Facebook OAuth is not configured. Set META_APP_ID, META_APP_SECRET, and META_FACEBOOK_REDIRECT_URI.",
    );
  }
  if (!httpUrlSchema.safeParse(redirectUri).success) {
    throw new IntegrationConfigError("META_FACEBOOK_REDIRECT_URI must be a valid HTTP(S) URL.");
  }
  if (!hasValidBase64Key32(process.env.TOKEN_ENCRYPTION_KEY)) {
    throw new IntegrationConfigError(
      "TOKEN_ENCRYPTION_KEY must be configured as a base64-encoded 32-byte key.",
    );
  }
  return {
    appId,
    appSecret,
    redirectUri,
    graphVersion: getMetaGraphApiVersion(),
  };
}

export function getInstagramOAuthConfig(): {
  appId: string;
  appSecret: string;
  redirectUri: string;
  graphVersion: string;
} {
  const appId = nonEmpty(process.env.META_INSTAGRAM_APP_ID);
  const appSecret = nonEmpty(process.env.META_INSTAGRAM_APP_SECRET);
  const redirectUri = nonEmpty(process.env.META_INSTAGRAM_REDIRECT_URI);
  if (!appId || !appSecret || !redirectUri) {
    throw new IntegrationConfigError(
      "Instagram OAuth is not configured. Set META_INSTAGRAM_APP_ID, META_INSTAGRAM_APP_SECRET, and META_INSTAGRAM_REDIRECT_URI.",
    );
  }
  if (!httpUrlSchema.safeParse(redirectUri).success) {
    throw new IntegrationConfigError("META_INSTAGRAM_REDIRECT_URI must be a valid HTTP(S) URL.");
  }
  if (!hasValidBase64Key32(process.env.TOKEN_ENCRYPTION_KEY)) {
    throw new IntegrationConfigError(
      "TOKEN_ENCRYPTION_KEY must be configured as a base64-encoded 32-byte key.",
    );
  }
  return {
    appId,
    appSecret,
    redirectUri,
    graphVersion: getMetaGraphApiVersion(),
  };
}

export function getCloudinaryConfig(): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} | null {
  const cloudName = nonEmpty(process.env.CLOUDINARY_CLOUD_NAME);
  const apiKey = nonEmpty(process.env.CLOUDINARY_API_KEY);
  const apiSecret = nonEmpty(process.env.CLOUDINARY_API_SECRET);
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryConfig() !== null;
}

/**
 * Private filesystem directory for local development uploads.
 * Never places files inside `public/` or a publicly writable directory.
 */
export function getLocalMediaStorageDir(): string {
  const configured = nonEmpty(process.env.MEDIA_STORAGE_DIR);
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), ".data", "media");
}
