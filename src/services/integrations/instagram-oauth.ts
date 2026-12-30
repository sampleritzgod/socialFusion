import "server-only";
import { z } from "zod";
import { getInstagramOAuthConfig } from "@/config/env";
import { MetaApiError, MetaTokenInvalidError } from "./facebook-oauth";

/**
 * Meta Facebook Login for Business (Unified Login) permissions for Instagram
 * Business/Creator accounts using a per-customer Business Integration System
 * User Access Token (BISU / SUAT) on `graph.facebook.com`.
 *
 * The exact requested scopes, business asset requirement, token type, and
 * expiration are configured in Meta App Dashboard under `config_id`
 * (`META_INSTAGRAM_CONFIG_ID`).
 */
export const INSTAGRAM_SCOPES = ["instagram_basic"] as const;
export const INSTAGRAM_PUBLISH_REQUIRED_SCOPE = "instagram_content_publish" as const;
export const INSTAGRAM_CONFIGURED_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_comments",
  "instagram_manage_messages",
] as const;

export const ALLOWED_INSTAGRAM_PROFESSIONAL_ACCOUNT_TYPES = [
  "BUSINESS",
  "MEDIA_CREATOR",
  "CREATOR",
] as const;

const ALLOWED_PROFESSIONAL_ACCOUNT_TYPES = new Set<string>(
  ALLOWED_INSTAGRAM_PROFESSIONAL_ACCOUNT_TYPES,
);

const DEFAULT_DISCOVERY_MAX_PAGES = 20;
const DEFAULT_DISCOVERY_LIMIT = 50;

/**
 * Checks whether a connected Instagram account holds both a verified
 * Professional account type (Business or Creator) and the explicitly granted
 * `instagram_content_publish` permission. Never assumes scope was granted.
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

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().optional(),
});

const debugTokenResponseSchema = z.object({
  data: z.object({
    is_valid: z.boolean(),
    type: z.string().optional(),
    expires_at: z.number().optional(),
    scopes: z.array(z.string()).optional(),
    granular_scopes: z
      .array(
        z.object({
          scope: z.string(),
          target_ids: z.array(z.union([z.string(), z.number()]).transform(String)).optional(),
        }),
      )
      .optional(),
  }),
});

const permissionsResponseSchema = z.object({
  data: z.array(
    z.object({
      permission: z.string(),
      status: z.string(),
    }),
  ),
});

const igNodeSchema = z.object({
  id: z.union([z.string(), z.number()]).transform((v) => String(v)),
  username: z.string().min(1).optional(),
  name: z.string().optional(),
  account_type: z.string().optional(),
  profile_picture_url: z.string().url().optional(),
});

const assignedAccountsResponseSchema = z.object({
  data: z.array(igNodeSchema),
  paging: z
    .object({
      next: z.string().url().optional(),
    })
    .optional(),
});

export type DiscoveredInstagramAccount = {
  platformAccountId: string;
  username: string;
  displayName: string;
  accountType: "BUSINESS" | "CREATOR";
  avatarUrl: string | null;
};

export type VerifiedInstagramProfile = DiscoveredInstagramAccount;

export type InstagramTokenInspection = {
  isValid: boolean;
  tokenType: string | null;
  expiresAt: Date | null;
  grantedScopes: string[];
  granularScopes: Record<string, string[] | null>;
};

function isAllowedGraphPagingUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && parsed.hostname === "graph.facebook.com";
  } catch {
    return false;
  }
}

function normalizeProfessionalAccountType(rawType: string | undefined): "BUSINESS" | "CREATOR" {
  if (!rawType || rawType.trim().length === 0) {
    // Business portfolio IGUser nodes returned by `assigned_instagram_accounts`
    // are Professional assets and do not always include `account_type`.
    return "BUSINESS";
  }
  const normalized = rawType.trim().toUpperCase();
  if (!ALLOWED_PROFESSIONAL_ACCOUNT_TYPES.has(normalized)) {
    throw new UnsupportedInstagramAccountTypeError();
  }
  return normalized === "BUSINESS" ? "BUSINESS" : "CREATOR";
}

async function parseGraphJson(res: Response, fallbackMessage: string): Promise<unknown> {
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

/**
 * Builds the Meta Facebook Login for Business (Unified Login) dialog URL.
 * Uses `config_id` so requested permissions, asset requirements, and System User
 * access token settings come exclusively from the Meta App Dashboard configuration.
 */
export function buildInstagramAuthorizeUrl(input: {
  state: string;
  rerequest?: boolean;
}): string {
  const config = getInstagramOAuthConfig();
  const url = new URL(`https://www.facebook.com/${config.graphVersion}/dialog/oauth`);
  url.searchParams.set("client_id", config.appId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("config_id", config.configId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("override_default_response_type", "true");
  url.searchParams.set("state", input.state);
  if (input.rerequest) {
    url.searchParams.set("auth_type", "rerequest");
  }
  return url.toString();
}

/**
 * Exchanges a Facebook Login for Business authorization code for a per-customer
 * Business Integration System User Access Token (BISU / SUAT) on `graph.facebook.com`.
 * Expiration `Never` yields `expiresAt: null`. Never logs codes or tokens.
 */
export async function exchangeInstagramCodeForSystemUserToken(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  accessToken: string;
  expiresAt: Date | null;
}> {
  const config = getInstagramOAuthConfig();
  const url = new URL(`https://graph.facebook.com/${config.graphVersion}/oauth/access_token`);
  url.searchParams.set("client_id", config.appId);
  url.searchParams.set("client_secret", config.appSecret);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("code", code);

  const res = await fetchImpl(url, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const json = await parseGraphJson(res, "Failed to exchange Instagram authorization code.");
  const parsed = tokenResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new MetaApiError("Unexpected Instagram token exchange response.");
  }

  const expiresAt =
    typeof parsed.data.expires_in === "number" && parsed.data.expires_in > 0
      ? new Date(Date.now() + parsed.data.expires_in * 1000)
      : null;

  return {
    accessToken: parsed.data.access_token,
    expiresAt,
  };
}

/**
 * Inspects a per-customer access token via Meta's `/debug_token` endpoint using
 * the app access token (`{appId}|{appSecret}`) to verify validity, token type,
 * expiry (`expires_at: 0` → `null`), and granted/granular scopes.
 * Falls back to `/me/permissions` when `/debug_token` omits `scopes`.
 * Never assumes `instagram_content_publish` was granted if absent.
 */
export async function inspectInstagramAccessToken(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<InstagramTokenInspection> {
  const config = getInstagramOAuthConfig();
  const appAccessToken = `${config.appId}|${config.appSecret}`;
  const debugUrl = new URL(`https://graph.facebook.com/${config.graphVersion}/debug_token`);
  debugUrl.searchParams.set("input_token", accessToken);
  debugUrl.searchParams.set("access_token", appAccessToken);

  const debugRes = await fetchImpl(debugUrl, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const debugJson = await parseGraphJson(debugRes, "Failed to inspect Instagram authorization token.");
  const parsed = debugTokenResponseSchema.safeParse(debugJson);
  if (!parsed.success) {
    throw new MetaApiError("Unexpected Instagram token inspection response.");
  }

  const data = parsed.data.data;
  if (!data.is_valid) {
    throw new MetaTokenInvalidError(
      "Instagram authorization is expired or revoked. Please reconnect.",
    );
  }

  const granularScopes: Record<string, string[] | null> = {};
  for (const entry of data.granular_scopes ?? []) {
    const scopeName = entry.scope.trim();
    if (!scopeName) continue;
    granularScopes[scopeName] = entry.target_ids ? [...new Set(entry.target_ids)] : null;
  }

  let scopeList = [...new Set((data.scopes ?? []).map((s) => s.trim()).filter(Boolean))];
  if (scopeList.length === 0) {
    // Some business token responses omit flat `scopes` — consult granular_scopes and /me/permissions.
    const granularNames = Object.keys(granularScopes);
    if (granularNames.length > 0) {
      scopeList = [...new Set(granularNames)];
    } else {
      const permUrl = new URL(`https://graph.facebook.com/${config.graphVersion}/me/permissions`);
      const permRes = await fetchImpl(permUrl, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      const permJson = await parseGraphJson(
        permRes,
        "Failed to inspect granted Instagram permissions.",
      );
      const permParsed = permissionsResponseSchema.safeParse(permJson);
      if (permParsed.success) {
        scopeList = [
          ...new Set(
            permParsed.data.data
              .filter((p) => p.status === "granted")
              .map((p) => p.permission.trim())
              .filter(Boolean),
          ),
        ];
      }
    }
  }

  const expiresAt =
    typeof data.expires_at === "number" && data.expires_at > 0
      ? new Date(data.expires_at * 1000)
      : null;

  return {
    isValid: true,
    tokenType: data.type ?? null,
    expiresAt,
    grantedScopes: scopeList,
    granularScopes,
  };
}

/**
 * Resolves the effective scopes granted for a specific Instagram asset ID.
 * When Meta restricts a permission via non-empty `granular_scopes.target_ids`,
 * the scope is kept ONLY if `igAccountId` is listed among those targets.
 */
export function resolveAccountScopes(
  inspection: Pick<InstagramTokenInspection, "grantedScopes" | "granularScopes">,
  igAccountId: string,
): string[] {
  const effective: string[] = [];
  for (const scope of inspection.grantedScopes) {
    const targets = inspection.granularScopes[scope];
    if (Array.isArray(targets) && targets.length > 0) {
      if (targets.includes(igAccountId)) {
        effective.push(scope);
      }
    } else {
      effective.push(scope);
    }
  }
  return [...new Set(effective)];
}

/**
 * Merges non-empty `target_ids` across `instagram_basic` and
 * `instagram_content_publish` granular scopes, trimming whitespace and
 * deduplicating. An empty array on one scope never blocks fallback to another.
 */
export function extractGranularInstagramTargetIds(
  inspection: Pick<InstagramTokenInspection, "granularScopes">,
): string[] {
  const candidates = [
    ...(inspection.granularScopes.instagram_basic ?? []),
    ...(inspection.granularScopes.instagram_content_publish ?? []),
  ];
  return [...new Set(candidates.map((id) => id.trim()).filter(Boolean))];
}

function isMetaPermissionError(err: unknown): err is MetaApiError {
  return (
    err instanceof MetaApiError &&
    !(err instanceof MetaTokenInvalidError) &&
    typeof err.code === "number" &&
    (err.code === 10 || (err.code >= 200 && err.code <= 299))
  );
}

/**
 * Fetches basic profile metadata for a single Instagram Business/Creator account
 * via `graph.facebook.com/{version}/{ig-account-id}`.
 */
export async function verifyInstagramAccountAccess(
  platformAccountId: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedInstagramProfile> {
  const { graphVersion } = getInstagramOAuthConfig();
  const url = new URL(
    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(platformAccountId)}`,
  );
  url.searchParams.set("fields", "id,username,name,profile_picture_url");

  const res = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const json = await parseGraphJson(res, "Failed to verify Instagram account connection.");
  const parsed = igNodeSchema.safeParse(json);
  if (!parsed.success || parsed.data.id !== platformAccountId) {
    throw new MetaApiError("Instagram account verification returned unexpected metadata.");
  }

  const accountType = normalizeProfessionalAccountType(parsed.data.account_type);
  const username = parsed.data.username?.trim() || platformAccountId;
  const displayName =
    parsed.data.name?.trim() ||
    (parsed.data.username?.trim() ? `@${parsed.data.username.trim()}` : platformAccountId);

  return {
    platformAccountId: parsed.data.id,
    username,
    displayName,
    accountType,
    avatarUrl: parsed.data.profile_picture_url ?? null,
  };
}

/**
 * Discovers Instagram Business/Creator accounts assigned to the customer's
 * Business Integration System User via `GET /me/assigned_instagram_accounts`,
 * with bounded cursor pagination (`paging.next` host-validated against
 * `https://graph.facebook.com` to prevent SSRF) and optional profile enrichment
 * / fallback from `debug_token` `granular_scopes` target IDs.
 */
export async function fetchAssignedInstagramAccounts(
  accessToken: string,
  options: {
    fallbackTargetIds?: readonly string[];
    maxPages?: number;
  } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<DiscoveredInstagramAccount[]> {
  const { graphVersion } = getInstagramOAuthConfig();
  const maxPages = Math.max(1, Math.min(options.maxPages ?? DEFAULT_DISCOVERY_MAX_PAGES, 50));

  const firstUrl = new URL(
    `https://graph.facebook.com/${graphVersion}/me/assigned_instagram_accounts`,
  );
  firstUrl.searchParams.set("fields", "id,username,name,profile_picture_url");
  firstUrl.searchParams.set("limit", String(DEFAULT_DISCOVERY_LIMIT));

  const uniqueFallbackIds = [
    ...new Set((options.fallbackTargetIds ?? []).map((id) => id.trim()).filter(Boolean)),
  ];
  const seenIds = new Set<string>();
  const rawNodes: z.infer<typeof igNodeSchema>[] = [];
  let nextUrl: string | null = firstUrl.toString();
  let assignedPermissionError: MetaApiError | null = null;

  for (let page = 0; page < maxPages && nextUrl; page++) {
    if (!isAllowedGraphPagingUrl(nextUrl)) {
      break;
    }

    let json: unknown;
    try {
      const res = await fetchImpl(nextUrl, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      json = await parseGraphJson(res, "Failed to discover assigned Instagram accounts.");
    } catch (err) {
      if (page === 0 && uniqueFallbackIds.length > 0 && isMetaPermissionError(err)) {
        assignedPermissionError = err;
        break;
      }
      throw err;
    }
    const parsed = assignedAccountsResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new MetaApiError("Unexpected assigned Instagram accounts response.");
    }

    for (const node of parsed.data.data) {
      if (!seenIds.has(node.id)) {
        seenIds.add(node.id);
        rawNodes.push(node);
      }
    }

    const candidateNext = parsed.data.paging?.next ?? null;
    nextUrl =
      candidateNext && candidateNext !== nextUrl && isAllowedGraphPagingUrl(candidateNext)
        ? candidateNext
        : null;
  }

  const discovered: DiscoveredInstagramAccount[] = [];
  let sawUnsupportedType = false;

  for (const node of rawNodes) {
    if (!node.username) {
      try {
        const enriched = await verifyInstagramAccountAccess(node.id, accessToken, fetchImpl);
        discovered.push(enriched);
      } catch (err) {
        if (err instanceof UnsupportedInstagramAccountTypeError) {
          sawUnsupportedType = true;
          continue;
        }
        throw err;
      }
      continue;
    }

    let accountType: "BUSINESS" | "CREATOR";
    try {
      accountType = normalizeProfessionalAccountType(node.account_type);
    } catch (err) {
      if (err instanceof UnsupportedInstagramAccountTypeError) {
        sawUnsupportedType = true;
        continue;
      }
      throw err;
    }

    discovered.push({
      platformAccountId: node.id,
      username: node.username.trim(),
      displayName: node.name?.trim() || `@${node.username.trim()}`,
      accountType,
      avatarUrl: node.profile_picture_url ?? null,
    });
  }

  // Fallback: if `/me/assigned_instagram_accounts` returned empty (or a
  // permission error such as #10/#200 when `business_management` is not
  // granted) and `debug_token` explicitly bound target IG account IDs in
  // `granular_scopes`, verify each target ID directly.
  if (discovered.length === 0 && uniqueFallbackIds.length > 0) {
    for (const targetId of uniqueFallbackIds) {
      try {
        const verified = await verifyInstagramAccountAccess(targetId, accessToken, fetchImpl);
        discovered.push(verified);
      } catch (err) {
        if (err instanceof UnsupportedInstagramAccountTypeError) {
          sawUnsupportedType = true;
          continue;
        }
        if (err instanceof MetaTokenInvalidError) throw err;
        // Skip inaccessible/non-IG target IDs cleanly.
      }
    }
  }

  if (discovered.length === 0 && sawUnsupportedType) {
    throw new UnsupportedInstagramAccountTypeError();
  }

  if (discovered.length === 0 && assignedPermissionError) {
    throw assignedPermissionError;
  }

  return discovered;
}
