import "server-only";
import { z } from "zod";
import { getInstagramOAuthConfig } from "@/config/env";
import { MetaApiError, MetaTokenInvalidError } from "./facebook-oauth";

/**
 * Official Instagram API with Instagram Login scopes.
 * - `INSTAGRAM_SCOPES`: minimal read-only profile verification scope.
 * - `INSTAGRAM_PUBLISH_SCOPES`: read profile + single-image feed publishing.
 *
 * Older `business_content_publish` is deprecated and must not be used.
 */
export const INSTAGRAM_SCOPES = ["instagram_business_basic"] as const;
export const INSTAGRAM_PUBLISH_REQUIRED_SCOPE = "instagram_business_content_publish" as const;
export const INSTAGRAM_PUBLISH_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
] as const;

export const ALLOWED_INSTAGRAM_PROFESSIONAL_ACCOUNT_TYPES = [
  "BUSINESS",
  "MEDIA_CREATOR",
  "CREATOR",
] as const;

const ALLOWED_PROFESSIONAL_ACCOUNT_TYPES = new Set<string>(
  ALLOWED_INSTAGRAM_PROFESSIONAL_ACCOUNT_TYPES,
);

/**
 * Checks whether a connected Instagram account holds both a verified
 * Professional account type (Business or Creator) and the explicitly granted
 * `instagram_business_content_publish` scope. Never assumes scope was granted.
 */
export function hasInstagramPublishCapability(input: {
  scopes: readonly string[];
  accountType?: string | null;
}): {
  eligible: boolean;
  missingScope: boolean;
  invalidAccountType: boolean;
} {
  const missingScope = !input.scopes.includes(INSTAGRAM_PUBLISH_REQUIRED_SCOPE);
  const normalizedType = (input.accountType ?? "").trim().toUpperCase();
  const invalidAccountType = !ALLOWED_PROFESSIONAL_ACCOUNT_TYPES.has(normalizedType);
  return {
    eligible: !missingScope && !invalidAccountType,
    missingScope,
    invalidAccountType,
  };
}

export class UnsupportedInstagramAccountTypeError extends Error {
  constructor() {
    super(
      "Only Instagram Professional accounts (Business or Creator) are supported. Switch your account type in Instagram settings and try again.",
    );
    this.name = "UnsupportedInstagramAccountTypeError";
  }
}

const shortTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  user_id: z.union([z.string(), z.number()]).transform((v) => String(v)),
  permissions: z.union([z.array(z.string()), z.string()]).optional(),
});

const longTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().optional(),
});

const igProfileSchema = z.object({
  user_id: z.union([z.string(), z.number()]).transform((v) => String(v)).optional(),
  id: z.union([z.string(), z.number()]).transform((v) => String(v)).optional(),
  username: z.string().min(1),
  name: z.string().optional(),
  account_type: z.string().optional(),
  profile_picture_url: z.string().url().optional(),
});

export type VerifiedInstagramProfile = {
  platformAccountId: string;
  username: string;
  displayName: string;
  accountType: "BUSINESS" | "CREATOR";
  avatarUrl: string | null;
};

async function parseIgJson(res: Response, fallbackMessage: string): Promise<unknown> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new MetaApiError(fallbackMessage, { status: res.status });
  }

  if (!res.ok) {
    const errObj =
      typeof body === "object" && body !== null && "error" in body
        ? (body as { error?: { code?: number } }).error
        : undefined;
    if (errObj?.code === 190) {
      throw new MetaTokenInvalidError(
        "Instagram authorization is expired or revoked. Please reconnect.",
      );
    }
    throw new MetaApiError(fallbackMessage, {
      code: typeof errObj?.code === "number" ? errObj.code : undefined,
      status: res.status,
    });
  }

  return body;
}

export function buildInstagramAuthorizeUrl(input: {
  state: string;
  includePublishScope?: boolean;
}): string {
  const config = getInstagramOAuthConfig();
  const scopes = input.includePublishScope === false ? INSTAGRAM_SCOPES : INSTAGRAM_PUBLISH_SCOPES;
  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.searchParams.set("client_id", config.appId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(","));
  url.searchParams.set("state", input.state);
  url.searchParams.set("enable_fb_login", "0");
  url.searchParams.set("force_authentication", "1");
  return url.toString();
}

/**
 * Exchanges the Instagram Login authorization code for a short-lived token (1h)
 * and immediately exchanges it for a long-lived token (60 days) via
 * `graph.instagram.com`. Never logs authorization codes or tokens.
 */
export async function exchangeInstagramCodeForLongLivedToken(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  accessToken: string;
  expiresAt: Date | null;
  grantedScopes: string[];
}> {
  const config = getInstagramOAuthConfig();

  const body = new URLSearchParams({
    client_id: config.appId,
    client_secret: config.appSecret,
    grant_type: "authorization_code",
    redirect_uri: config.redirectUri,
    code,
  });

  const shortRes = await fetchImpl("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const shortJson = await parseIgJson(shortRes, "Failed to exchange Instagram authorization code.");
  const shortParsed = shortTokenResponseSchema.safeParse(shortJson);
  if (!shortParsed.success) {
    throw new MetaApiError("Unexpected Instagram short-lived token response.");
  }

  // Never assume publishing permission was granted if Meta omits `permissions`.
  const rawPermissions = shortParsed.data.permissions;
  const parsedScopes = Array.isArray(rawPermissions)
    ? rawPermissions.map((s) => s.trim()).filter(Boolean)
    : typeof rawPermissions === "string"
      ? rawPermissions
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [...INSTAGRAM_SCOPES];
  const grantedScopes = [...new Set(parsedScopes)];

  const longUrl = new URL("https://graph.instagram.com/access_token");
  longUrl.searchParams.set("grant_type", "ig_exchange_token");
  longUrl.searchParams.set("client_secret", config.appSecret);
  longUrl.searchParams.set("access_token", shortParsed.data.access_token);

  const longRes = await fetchImpl(longUrl, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const longJson = await parseIgJson(longRes, "Failed to exchange Instagram long-lived token.");
  const longParsed = longTokenResponseSchema.safeParse(longJson);
  if (!longParsed.success) {
    throw new MetaApiError("Unexpected Instagram long-lived token response.");
  }

  const expiresAt =
    typeof longParsed.data.expires_in === "number"
      ? new Date(Date.now() + longParsed.data.expires_in * 1000)
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

  return {
    accessToken: longParsed.data.access_token,
    expiresAt,
    grantedScopes,
  };
}

/**
 * Verifies the connected account against `graph.instagram.com/{version}/me`
 * and rejects non-professional (personal) Instagram accounts.
 */
export async function verifyInstagramProfessionalProfile(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedInstagramProfile> {
  const { graphVersion } = getInstagramOAuthConfig();
  const url = new URL(`https://graph.instagram.com/${graphVersion}/me`);
  url.searchParams.set("fields", "user_id,username,name,account_type,profile_picture_url");

  const res = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const json = await parseIgJson(res, "Failed to verify Instagram profile.");
  const parsed = igProfileSchema.safeParse(json);
  if (!parsed.success) {
    throw new MetaApiError("Instagram profile verification returned unexpected metadata.");
  }

  const accountId = parsed.data.user_id ?? parsed.data.id;
  if (!accountId) {
    throw new MetaApiError("Instagram profile did not include an account identifier.");
  }

  const normalizedType = (parsed.data.account_type ?? "").toUpperCase();
  if (!ALLOWED_PROFESSIONAL_ACCOUNT_TYPES.has(normalizedType)) {
    throw new UnsupportedInstagramAccountTypeError();
  }

  return {
    platformAccountId: accountId,
    username: parsed.data.username,
    displayName: parsed.data.name?.trim() || `@${parsed.data.username}`,
    accountType: normalizedType === "BUSINESS" ? "BUSINESS" : "CREATOR",
    avatarUrl: parsed.data.profile_picture_url ?? null,
  };
}

/**
 * Refreshes an existing Instagram long-lived token (eligible once >= 24h old
 * and before expiry, extending validity by ~60 days).
 */
export async function refreshInstagramLongLivedToken(
  longLivedAccessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ accessToken: string; expiresAt: Date }> {
  const url = new URL("https://graph.instagram.com/refresh_access_token");
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", longLivedAccessToken);

  const res = await fetchImpl(url, { method: "GET", cache: "no-store" });
  const json = await parseIgJson(res, "Failed to refresh Instagram access token.");
  const parsed = longTokenResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new MetaApiError("Unexpected Instagram token refresh response.");
  }

  const expiresInSec =
    typeof parsed.data.expires_in === "number" ? parsed.data.expires_in : 60 * 24 * 60 * 60;

  return {
    accessToken: parsed.data.access_token,
    expiresAt: new Date(Date.now() + expiresInSec * 1000),
  };
}
