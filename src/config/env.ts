import "server-only";
import path from "node:path";
import { z } from "zod";
import { resolveRuntimeDatabaseUrl } from "@/lib/db-config";

/**
 * Validated server-side environment. Importing this from a client component
 * fails at build time (`server-only`), which keeps secrets out of the browser.
 * Values are parsed lazily so `next build` and `prisma generate` work without
 * a configured database or OAuth credentials.
 */
const serverSchema = z.object({
  // Standard local / generic database variables (optional when Vercel integration
  // variables are provided). Runtime URL resolution enforces pooling and isolation.
  DATABASE_URL: z.string().optional(),
  DATABASE_URL_POOLED: z.string().optional(),
  DATABASE_URL_UNPOOLED: z.string().optional(),
  // Vercel Marketplace Prisma Postgres integration (`prisma-postgres-byzantine-cable`).
  SOCIALFUSION_PRODUCTION_DATABASE_URL: z.string().optional(),
  SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED: z.string().optional(),
  SOCIALFUSION_PRODUCTION_POSTGRES_URL: z.string().optional(),
  SOCIALFUSION_PRODUCTION_PRISMA_DATABASE_URL: z.string().optional(),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  AUTH_GOOGLE_ID: z.string().optional(),
  AUTH_GOOGLE_SECRET: z.string().optional(),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_INSTAGRAM_APP_ID: z.string().optional(),
  META_INSTAGRAM_APP_SECRET: z.string().optional(),
  META_INSTAGRAM_CONFIG_ID: z.string().optional(),
  META_GRAPH_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/, "META_GRAPH_API_VERSION must match format vXX.Y")
    .default("v25.0"),
  META_FACEBOOK_REDIRECT_URI: z.string().url().optional(),
  META_INSTAGRAM_REDIRECT_URI: z.string().url().optional(),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  MEDIA_STORAGE_DIR: z.string().optional(),
  AI_API_KEY: z.string().optional(),
  AI_BASE_URL: z.string().optional(),
  AI_MODEL: z.string().optional(),
  AI_DAILY_REQUEST_LIMIT: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverSchema> & {
  RUNTIME_DATABASE_URL: string;
};

const graphApiVersionSchema = z.string().regex(/^v\d+\.\d+$/);
const instagramConfigIdSchema = z
  .string()
  .regex(/^\d+$/, "META_INSTAGRAM_CONFIG_ID must be a numeric Meta configuration ID.");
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

export function parseServerEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ServerEnv {
  const parsed = serverSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration — ${issues}`);
  }
  const runtimeDb = resolveRuntimeDatabaseUrl(env);
  return {
    ...parsed.data,
    RUNTIME_DATABASE_URL: runtimeDb.url,
  };
}

export function getServerEnv(): ServerEnv {
  if (!cached) {
    cached = parseServerEnv(process.env);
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
  const configId = nonEmpty(process.env.META_INSTAGRAM_CONFIG_ID);
  return Boolean(
    appId &&
      appSecret &&
      redirectUri &&
      configId &&
      instagramConfigIdSchema.safeParse(configId).success &&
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
  configId: string;
  graphVersion: string;
} {
  const appId = nonEmpty(process.env.META_INSTAGRAM_APP_ID);
  const appSecret = nonEmpty(process.env.META_INSTAGRAM_APP_SECRET);
  const redirectUri = nonEmpty(process.env.META_INSTAGRAM_REDIRECT_URI);
  const configId = nonEmpty(process.env.META_INSTAGRAM_CONFIG_ID);
  if (!appId || !appSecret || !redirectUri || !configId) {
    throw new IntegrationConfigError(
      "Instagram OAuth is not configured. Set META_INSTAGRAM_APP_ID, META_INSTAGRAM_APP_SECRET, META_INSTAGRAM_REDIRECT_URI, and META_INSTAGRAM_CONFIG_ID.",
    );
  }
  if (!instagramConfigIdSchema.safeParse(configId).success) {
    throw new IntegrationConfigError(
      "META_INSTAGRAM_CONFIG_ID must be a numeric Meta configuration ID.",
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
    configId,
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

// ───────────── AI Content Intelligence (Stage 3) ─────────────

export const DEFAULT_AI_DAILY_REQUEST_LIMIT = 25;
export const MAX_AI_DAILY_REQUEST_LIMIT = 500;

const LOCAL_AI_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type AiProviderConfig = {
  apiKey: string;
  baseUrl: string;
  providerHost: string;
  model: string;
  dailyRequestLimit: number;
};

/**
 * Parses `AI_DAILY_REQUEST_LIMIT` (positive integer 1..500).
 * Defaults to 25 requests per organization per UTC day when unset.
 */
export function getAiDailyRequestLimit(): number {
  const raw = nonEmpty(process.env.AI_DAILY_REQUEST_LIMIT);
  if (!raw) return DEFAULT_AI_DAILY_REQUEST_LIMIT;
  if (!/^\d+$/.test(raw)) {
    throw new IntegrationConfigError(
      `AI_DAILY_REQUEST_LIMIT must be a whole number between 1 and ${MAX_AI_DAILY_REQUEST_LIMIT}.`,
    );
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > MAX_AI_DAILY_REQUEST_LIMIT) {
    throw new IntegrationConfigError(
      `AI_DAILY_REQUEST_LIMIT must be a whole number between 1 and ${MAX_AI_DAILY_REQUEST_LIMIT}.`,
    );
  }
  return parsed;
}

/**
 * Reads and validates server-only OpenAI-compatible AI provider settings.
 * Never hardcodes a model name; requires HTTPS for external endpoints and
 * permits HTTP only for explicit localhost/loopback development hosts.
 */
export function getAiProviderConfig(): AiProviderConfig {
  const apiKey = nonEmpty(process.env.AI_API_KEY);
  const rawBaseUrl = nonEmpty(process.env.AI_BASE_URL);
  const model = nonEmpty(process.env.AI_MODEL);

  if (!apiKey || !rawBaseUrl || !model) {
    throw new IntegrationConfigError(
      "AI caption generation is not configured on this server. Set AI_API_KEY, AI_BASE_URL, and AI_MODEL.",
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new IntegrationConfigError("AI_BASE_URL must be a valid URL.");
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new IntegrationConfigError("AI_BASE_URL must not contain embedded credentials.");
  }

  const protocol = parsedUrl.protocol.toLowerCase();
  const hostname = parsedUrl.hostname.toLowerCase();
  if (protocol === "http:") {
    if (!LOCAL_AI_HOSTS.has(hostname)) {
      throw new IntegrationConfigError(
        "AI_BASE_URL must use HTTPS for external endpoints. HTTP is only allowed for localhost development.",
      );
    }
  } else if (protocol !== "https:") {
    throw new IntegrationConfigError("AI_BASE_URL must use HTTPS (or HTTP for localhost).");
  }

  const normalizedBaseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`.replace(/\/+$/, "");
  return {
    apiKey,
    baseUrl: normalizedBaseUrl,
    providerHost: parsedUrl.host.toLowerCase(),
    model,
    dailyRequestLimit: getAiDailyRequestLimit(),
  };
}

/** Returns true only when all required AI provider env vars pass validation. */
export function isAiProviderConfigured(): boolean {
  try {
    getAiProviderConfig();
    return true;
  } catch {
    return false;
  }
}
