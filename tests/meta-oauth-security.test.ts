import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { cleanTestDb, getTestDb } from "./helpers/test-db";
import {
  IntegrationConfigError,
  isFacebookIntegrationConfigured,
  isInstagramIntegrationConfigured,
} from "@/config/env";
import {
  buildFacebookAuthorizeUrl,
  exchangeFacebookCodeForLongLivedUserToken,
  FACEBOOK_PUBLISH_SCOPES,
  FACEBOOK_SCOPES,
  fetchManageableFacebookPages,
  hasFacebookPublishCapability,
  MetaApiError,
  MetaTokenInvalidError,
  verifyFacebookPageAccess,
} from "@/services/integrations/facebook-oauth";
import {
  buildInstagramAuthorizeUrl,
  exchangeInstagramCodeForLongLivedToken,
  hasInstagramPublishCapability,
  INSTAGRAM_PUBLISH_SCOPES,
  INSTAGRAM_SCOPES,
  refreshInstagramLongLivedToken,
  UnsupportedInstagramAccountTypeError,
  verifyInstagramProfessionalProfile,
} from "@/services/integrations/instagram-oauth";
import {
  consumeOAuthState,
  createOAuthState,
  generatePkcePair,
  OAuthStateError,
  sanitizeReturnTo,
} from "@/services/integrations/oauth-state";

let testDb: PrismaClient;
const VALID_KEY = randomBytes(32).toString("base64");
const META_ENV_KEYS = [
  "META_APP_ID",
  "META_APP_SECRET",
  "META_FACEBOOK_REDIRECT_URI",
  "META_INSTAGRAM_APP_ID",
  "META_INSTAGRAM_APP_SECRET",
  "META_INSTAGRAM_REDIRECT_URI",
  "META_GRAPH_API_VERSION",
  "TOKEN_ENCRYPTION_KEY",
] as const;
const savedMetaEnv: Partial<Record<(typeof META_ENV_KEYS)[number], string | undefined>> = {};

function setMetaEnv() {
  process.env.META_APP_ID = "fb-app-123";
  process.env.META_APP_SECRET = "fb-secret-456";
  process.env.META_FACEBOOK_REDIRECT_URI = "http://localhost:3000/api/integrations/facebook/callback";
  process.env.META_INSTAGRAM_APP_ID = "ig-app-789";
  process.env.META_INSTAGRAM_APP_SECRET = "ig-secret-012";
  process.env.META_INSTAGRAM_REDIRECT_URI =
    "http://localhost:3000/api/integrations/instagram/callback";
  process.env.META_GRAPH_API_VERSION = "v25.0";
  process.env.TOKEN_ENCRYPTION_KEY = VALID_KEY;
}

beforeAll(() => {
  for (const key of META_ENV_KEYS) {
    savedMetaEnv[key] = process.env[key];
  }
  testDb = getTestDb();
});

beforeEach(async () => {
  await cleanTestDb(testDb);
  setMetaEnv();
});

afterEach(() => {
  for (const key of META_ENV_KEYS) {
    const val = savedMetaEnv[key];
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
});

describe("Meta OAuth environment configuration & redirect allowlist", () => {
  it("reports missing credentials cleanly and prevents open redirects", () => {
    delete process.env.META_APP_SECRET;
    expect(isFacebookIntegrationConfigured()).toBe(false);
    expect(() => buildFacebookAuthorizeUrl({ state: "s", codeChallenge: "c" })).toThrow(
      IntegrationConfigError,
    );

    delete process.env.TOKEN_ENCRYPTION_KEY;
    expect(isInstagramIntegrationConfigured()).toBe(false);

    expect(sanitizeReturnTo("/accounts")).toBe("/accounts");
    expect(sanitizeReturnTo("https://evil.example/steal")).toBe("/accounts");
    expect(sanitizeReturnTo("//evil.example")).toBe("/accounts");
    expect(sanitizeReturnTo("/dashboard")).toBe("/accounts");
  });

  it("requests only minimal read-only scopes with PKCE S256 for Facebook and Instagram Login", () => {
    const pkce = generatePkcePair();
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(40);
    expect(pkce.codeChallenge).not.toBe(pkce.codeVerifier);

    const fbUrl = new URL(
      buildFacebookAuthorizeUrl({ state: "state-token", codeChallenge: pkce.codeChallenge }),
    );
    expect(fbUrl.origin).toBe("https://www.facebook.com");
    expect(fbUrl.pathname).toBe("/v25.0/dialog/oauth");
    expect(fbUrl.searchParams.get("scope")).toBe(FACEBOOK_SCOPES.join(","));
    expect(fbUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(fbUrl.searchParams.get("auth_type")).toBeNull();

    const fbRerequestUrl = new URL(
      buildFacebookAuthorizeUrl({
        state: "state-token",
        codeChallenge: pkce.codeChallenge,
        rerequest: true,
      }),
    );
    expect(fbRerequestUrl.searchParams.get("auth_type")).toBe("rerequest");

    const fbPublishUpgradeUrl = new URL(
      buildFacebookAuthorizeUrl({
        state: "state-token",
        codeChallenge: pkce.codeChallenge,
        includePublishScope: true,
      }),
    );
    expect(fbPublishUpgradeUrl.searchParams.get("scope")).toBe(FACEBOOK_PUBLISH_SCOPES.join(","));
    expect(fbPublishUpgradeUrl.searchParams.get("auth_type")).toBe("rerequest");
    expect(
      hasFacebookPublishCapability({
        scopes: ["pages_show_list", "pages_read_engagement"],
        pageTasks: ["CREATE_CONTENT"],
      }),
    ).toEqual({ eligible: false, missingScope: true, missingTask: false });
    expect(
      hasFacebookPublishCapability({
        scopes: ["pages_show_list", "pages_manage_posts"],
        pageTasks: ["ANALYZE"],
      }),
    ).toEqual({ eligible: false, missingScope: false, missingTask: true });
    expect(
      hasFacebookPublishCapability({
        scopes: ["pages_show_list", "pages_manage_posts"],
        pageTasks: ["CREATE_CONTENT", "MANAGE"],
      }),
    ).toEqual({ eligible: true, missingScope: false, missingTask: false });

    const igUrl = new URL(buildInstagramAuthorizeUrl({ state: "ig-state" }));
    expect(igUrl.origin).toBe("https://www.instagram.com");
    expect(igUrl.pathname).toBe("/oauth/authorize");
    expect(igUrl.searchParams.get("client_id")).toBe("ig-app-789");
    expect(igUrl.searchParams.get("scope")).toBe(INSTAGRAM_PUBLISH_SCOPES.join(","));
    expect(igUrl.searchParams.get("enable_fb_login")).toBe("0");

    const igReadOnlyUrl = new URL(
      buildInstagramAuthorizeUrl({ state: "ig-state", includePublishScope: false }),
    );
    expect(igReadOnlyUrl.searchParams.get("scope")).toBe(INSTAGRAM_SCOPES.join(","));

    expect(
      hasInstagramPublishCapability({
        scopes: ["instagram_business_basic"],
        accountType: "BUSINESS",
      }),
    ).toEqual({ eligible: false, missingScope: true, invalidAccountType: false });
    expect(
      hasInstagramPublishCapability({
        scopes: ["instagram_business_basic", "instagram_business_content_publish"],
        accountType: "PERSONAL",
      }),
    ).toEqual({ eligible: false, missingScope: false, invalidAccountType: true });
    expect(
      hasInstagramPublishCapability({
        scopes: ["instagram_business_basic", "instagram_business_content_publish"],
        accountType: "CREATOR",
      }),
    ).toEqual({ eligible: true, missingScope: false, invalidAccountType: false });
  });
});

describe("OAuth state CSRF, expiry, replay, and binding (real PostgreSQL)", () => {
  it("consumes valid state once, blocks replay, blocks wrong user/org, and blocks expired state", async () => {
    const userA = await testDb.user.create({
      data: { email: "oa@oauth.test", name: "User A", passwordHash: null },
    });
    const userB = await testDb.user.create({
      data: { email: "ob@oauth.test", name: "User B", passwordHash: null },
    });
    const orgA = await testDb.organization.create({
      data: { name: "Org A", slug: "org-a-oauth-test" },
    });
    const orgB = await testDb.organization.create({
      data: { name: "Org B", slug: "org-b-oauth-test" },
    });

    const { stateToken } = await createOAuthState(testDb, {
      provider: "FACEBOOK",
      organizationId: orgA.id,
      userId: userA.id,
      intent: "connect",
      codeVerifier: "verifier-123",
    });

    // Wrong user rejected
    await expect(
      consumeOAuthState(testDb, {
        stateToken,
        provider: "FACEBOOK",
        expectedUserId: userB.id,
      }),
    ).rejects.toMatchObject({ code: "user_mismatch" });

    // Wrong workspace rejected
    await expect(
      consumeOAuthState(testDb, {
        stateToken,
        provider: "FACEBOOK",
        expectedUserId: userA.id,
        expectedOrganizationId: orgB.id,
      }),
    ).rejects.toMatchObject({ code: "org_mismatch" });

    // Valid consumption succeeds once
    const consumed = await consumeOAuthState(testDb, {
      stateToken,
      provider: "FACEBOOK",
      expectedUserId: userA.id,
      expectedOrganizationId: orgA.id,
    });
    expect(consumed.organizationId).toBe(orgA.id);
    expect(consumed.codeVerifier).toBe("verifier-123");

    // Replay blocked
    await expect(
      consumeOAuthState(testDb, {
        stateToken,
        provider: "FACEBOOK",
        expectedUserId: userA.id,
      }),
    ).rejects.toBeInstanceOf(OAuthStateError);

    // Expired state blocked
    const expired = await createOAuthState(testDb, {
      provider: "INSTAGRAM",
      organizationId: orgA.id,
      userId: userA.id,
      ttlMinutes: -5,
    });
    await expect(
      consumeOAuthState(testDb, {
        stateToken: expired.stateToken,
        provider: "INSTAGRAM",
        expectedUserId: userA.id,
      }),
    ).rejects.toMatchObject({ code: "expired_or_replayed" });

    // Invalid / malformed state rejected
    await expect(
      consumeOAuthState(testDb, {
        stateToken: "bad",
        provider: "INSTAGRAM",
        expectedUserId: userA.id,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("Meta Facebook & Instagram API clients (mocked fetch)", () => {
  it("exchanges Facebook code, discovers Pages, verifies selected Page, and maps error 190", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "short-fb", expires_in: 3600 }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "long-fb", expires_in: 5184000 }), {
          status: 200,
        }),
      );

    const token = await exchangeFacebookCodeForLongLivedUserToken(
      { code: "code-123", codeVerifier: "verifier-123" },
      mockFetch,
    );
    expect(token.userAccessToken).toBe("long-fb");
    expect(token.expiresAt).toBeInstanceOf(Date);

    const pagesFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            {
              id: "100200300",
              name: "Acme Studio",
              category: "Design Studio",
              username: "acmestudio",
              access_token: "page-token-abc",
              tasks: ["CREATE_CONTENT", "MANAGE"],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const pages = await fetchManageableFacebookPages("long-fb", pagesFetch);
    expect(pages).toHaveLength(1);
    expect(pages[0].pageId).toBe("100200300");

    const verifyFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ id: "100200300", name: "Acme Studio", category: "Design Studio" }),
        { status: 200 },
      ),
    );
    const verified = await verifyFacebookPageAccess("100200300", "page-token-abc", verifyFetch);
    expect(verified.name).toBe("Acme Studio");

    const revokedFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 190, message: "Token expired" } }), {
        status: 400,
      }),
    );
    await expect(verifyFacebookPageAccess("100200300", "dead-token", revokedFetch)).rejects.toBeInstanceOf(
      MetaTokenInvalidError,
    );
  });

  it("exchanges Instagram code, verifies Business/Creator profile, and rejects personal accounts", async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: "short-ig",
            user_id: "17841400001",
            permissions: ["instagram_business_basic"],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ access_token: "long-ig", token_type: "bearer", expires_in: 5184000 }),
          { status: 200 },
        ),
      );

    const token = await exchangeInstagramCodeForLongLivedToken("ig-code", mockFetch);
    expect(token.accessToken).toBe("long-ig");
    expect(token.grantedScopes).toEqual(["instagram_business_basic"]);

    const businessFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user_id: "17841400001",
          username: "acme.studio",
          name: "Acme Studio",
          account_type: "BUSINESS",
        }),
        { status: 200 },
      ),
    );
    const profile = await verifyInstagramProfessionalProfile("long-ig", businessFetch);
    expect(profile.accountType).toBe("BUSINESS");
    expect(profile.username).toBe("acme.studio");

    const personalFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user_id: "17841400002",
          username: "personal_user",
          account_type: "PERSONAL",
        }),
        { status: 200 },
      ),
    );
    await expect(
      verifyInstagramProfessionalProfile("long-ig", personalFetch),
    ).rejects.toBeInstanceOf(UnsupportedInstagramAccountTypeError);

    const failFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 }),
    );
    await expect(verifyInstagramProfessionalProfile("long-ig", failFetch)).rejects.toBeInstanceOf(
      MetaApiError,
    );

    // Omitting `permissions` in Meta token response must NEVER grant publish scope.
    const omittedScopeFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "short-ig", user_id: "17841400003" }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "long-ig-no-pub", expires_in: 5184000 }), {
          status: 200,
        }),
      );
    const omittedToken = await exchangeInstagramCodeForLongLivedToken("ig-code-2", omittedScopeFetch);
    expect(omittedToken.grantedScopes).toEqual(["instagram_business_basic"]);

    // Token refresh extends expiry cleanly via graph.instagram.com/refresh_access_token.
    const refreshFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: "refreshed-ig", expires_in: 5184000 }), {
        status: 200,
      }),
    );
    const refreshed = await refreshInstagramLongLivedToken("long-ig", refreshFetch);
    expect(refreshed.accessToken).toBe("refreshed-ig");
    expect(refreshed.expiresAt.getTime()).toBeGreaterThan(Date.now() + 50 * 24 * 60 * 60 * 1000);
  });
});
