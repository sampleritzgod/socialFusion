import "server-only";
import { z } from "zod";
import { getFacebookOAuthConfig } from "@/config/env";

/**
 * Official Meta Facebook Login scopes required only to discover and read basic
 * metadata of Facebook Pages the user manages. No publishing, messaging, ads,
 * or comment scopes are requested at this stage.
 */
export const FACEBOOK_SCOPES = ["pages_show_list", "pages_read_engagement"] as const;
export const FACEBOOK_PUBLISH_REQUIRED_SCOPE = "pages_manage_posts";
export const FACEBOOK_PUBLISH_REQUIRED_TASK = "CREATE_CONTENT";
export const FACEBOOK_PUBLISH_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
] as const;

export function hasFacebookPublishCapability(account: {
  scopes: readonly string[];
  pageTasks: readonly string[];
}): { eligible: boolean; missingScope: boolean; missingTask: boolean } {
  const missingScope = !account.scopes.includes(FACEBOOK_PUBLISH_REQUIRED_SCOPE);
  const missingTask = !account.pageTasks.includes(FACEBOOK_PUBLISH_REQUIRED_TASK);
  return {
    eligible: !missingScope && !missingTask,
    missingScope,
    missingTask,
  };
}

export class MetaApiError extends Error {
  readonly code?: number;
  readonly status?: number;
  constructor(message: string, options?: { code?: number; status?: number }) {
    super(message);
    this.name = "MetaApiError";
    this.code = options?.code;
    this.status = options?.status;
  }
}

export class MetaTokenInvalidError extends MetaApiError {
  constructor(message = "Facebook authorization is expired or revoked. Please reconnect.") {
    super(message, { code: 190 });
    this.name = "MetaTokenInvalidError";
  }
}

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().optional(),
});

const permissionsResponseSchema = z.object({
  data: z.array(
    z.object({
      permission: z.string(),
      status: z.string(),
    }),
  ),
});

const pageItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().optional(),
  username: z.string().optional(),
  access_token: z.string().min(1),
  tasks: z.array(z.string()).optional(),
  picture: z
    .object({
      data: z
        .object({
          url: z.string().url().optional(),
        })
        .optional(),
    })
    .optional(),
});

const pagesResponseSchema = z.object({
  data: z.array(pageItemSchema),
});

const verifiedPageSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().optional(),
  username: z.string().optional(),
  picture: z
    .object({
      data: z
        .object({
          url: z.string().url().optional(),
        })
        .optional(),
    })
    .optional(),
});

export type DiscoveredFacebookPage = {
  pageId: string;
  name: string;
  username: string | null;
  category: string | null;
  avatarUrl: string | null;
  pageAccessToken: string;
  tasks: string[];
};

export type VerifiedFacebookPage = {
  pageId: string;
  name: string;
  username: string | null;
  category: string | null;
  avatarUrl: string | null;
};

async function parseMetaJson(res: Response, fallbackMessage: string): Promise<unknown> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new MetaApiError(fallbackMessage, { status: res.status });
  }

  if (!res.ok) {
    const errObj =
      typeof body === "object" && body !== null && "error" in body
        ? (body as { error?: { code?: number; message?: string } }).error
        : undefined;
    if (errObj?.code === 190) {
      throw new MetaTokenInvalidError();
    }
    throw new MetaApiError(fallbackMessage, {
      code: typeof errObj?.code === "number" ? errObj.code : undefined,
      status: res.status,
    });
  }

  return body;
}

export function buildFacebookAuthorizeUrl(input: {
  state: string;
  codeChallenge: string;
  rerequest?: boolean;
  includePublishScope?: boolean;
}): string {
  const config = getFacebookOAuthConfig();
  const url = new URL(`https://www.facebook.com/${config.graphVersion}/dialog/oauth`);
  url.searchParams.set("client_id", config.appId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("response_type", "code");
  const scopes = input.includePublishScope ? FACEBOOK_PUBLISH_SCOPES : FACEBOOK_SCOPES;
  url.searchParams.set("scope", scopes.join(","));
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.rerequest || input.includePublishScope) {
    url.searchParams.set("auth_type", "rerequest");
  }
  return url.toString();
}

/**
 * Exchanges the authorization code for a short-lived user token, then escalates
 * it to a long-lived user token (required to obtain non-expiring Page access tokens
 * from `/me/accounts`). Never logs authorization codes or tokens.
 */
export async function exchangeFacebookCodeForLongLivedUserToken(
  input: { code: string; codeVerifier: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ userAccessToken: string; expiresAt: Date | null }> {
  const config = getFacebookOAuthConfig();

  const shortUrl = new URL(`https://graph.facebook.com/${config.graphVersion}/oauth/access_token`);
  shortUrl.searchParams.set("client_id", config.appId);
  shortUrl.searchParams.set("client_secret", config.appSecret);
  shortUrl.searchParams.set("redirect_uri", config.redirectUri);
  shortUrl.searchParams.set("code", input.code);
  shortUrl.searchParams.set("code_verifier", input.codeVerifier);

  const shortRes = await fetchImpl(shortUrl, { method: "GET", cache: "no-store" });
  const shortJson = await parseMetaJson(shortRes, "Failed to exchange Facebook authorization code.");
  const shortParsed = tokenResponseSchema.safeParse(shortJson);
  if (!shortParsed.success) {
    throw new MetaApiError("Unexpected Facebook token response.");
  }

  const longUrl = new URL(`https://graph.facebook.com/${config.graphVersion}/oauth/access_token`);
  longUrl.searchParams.set("grant_type", "fb_exchange_token");
  longUrl.searchParams.set("client_id", config.appId);
  longUrl.searchParams.set("client_secret", config.appSecret);
  longUrl.searchParams.set("fb_exchange_token", shortParsed.data.access_token);

  const longRes = await fetchImpl(longUrl, { method: "GET", cache: "no-store" });
  const longJson = await parseMetaJson(longRes, "Failed to obtain long-lived Facebook token.");
  const longParsed = tokenResponseSchema.safeParse(longJson);
  if (!longParsed.success) {
    throw new MetaApiError("Unexpected long-lived Facebook token response.");
  }

  const expiresAt =
    typeof longParsed.data.expires_in === "number"
      ? new Date(Date.now() + longParsed.data.expires_in * 1000)
      : null;

  return {
    userAccessToken: longParsed.data.access_token,
    expiresAt,
  };
}

export async function fetchFacebookGrantedScopes(
  userAccessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const { graphVersion } = getFacebookOAuthConfig();
  const url = new URL(`https://graph.facebook.com/${graphVersion}/me/permissions`);
  const res = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${userAccessToken}` },
    cache: "no-store",
  });
  const json = await parseMetaJson(res, "Failed to inspect granted Facebook permissions.");
  const parsed = permissionsResponseSchema.safeParse(json);
  if (!parsed.success) return [];
  return parsed.data.data.filter((p) => p.status === "granted").map((p) => p.permission);
}

export async function fetchManageableFacebookPages(
  longLivedUserToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DiscoveredFacebookPage[]> {
  const { graphVersion } = getFacebookOAuthConfig();
  const url = new URL(`https://graph.facebook.com/${graphVersion}/me/accounts`);
  url.searchParams.set("fields", "id,name,category,username,access_token,tasks,picture.type(large){url}");

  const res = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${longLivedUserToken}` },
    cache: "no-store",
  });
  const json = await parseMetaJson(res, "Failed to fetch manageable Facebook Pages.");
  const parsed = pagesResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new MetaApiError("Unexpected Facebook Pages response.");
  }

  return parsed.data.data.map((page) => ({
    pageId: page.id,
    name: page.name,
    username: page.username ?? null,
    category: page.category ?? null,
    avatarUrl: page.picture?.data?.url ?? null,
    pageAccessToken: page.access_token,
    tasks: page.tasks ?? [],
  }));
}

/**
 * Verifies a selected Facebook Page and its Page Access Token directly against
 * the Meta Graph API before marking the connection as active.
 */
export async function verifyFacebookPageAccess(
  pageId: string,
  pageAccessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedFacebookPage> {
  const { graphVersion } = getFacebookOAuthConfig();
  const url = new URL(
    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(pageId)}`,
  );
  url.searchParams.set("fields", "id,name,category,username,picture.type(large){url}");

  const res = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${pageAccessToken}` },
    cache: "no-store",
  });
  const json = await parseMetaJson(res, "Failed to verify Facebook Page connection.");
  const parsed = verifiedPageSchema.safeParse(json);
  if (!parsed.success || parsed.data.id !== pageId) {
    throw new MetaApiError("Facebook Page verification returned unexpected metadata.");
  }

  return {
    pageId: parsed.data.id,
    name: parsed.data.name,
    username: parsed.data.username ?? null,
    category: parsed.data.category ?? null,
    avatarUrl: parsed.data.picture?.data?.url ?? null,
  };
}
