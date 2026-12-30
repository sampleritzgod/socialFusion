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
  exchangeInstagramCodeForSystemUserToken,
  extractGranularInstagramTargetIds,
  fetchAssignedInstagramAccounts,
  hasInstagramPublishCapability,
  inspectInstagramAccessToken,
  INSTAGRAM_CONFIGURED_SCOPES,
  INSTAGRAM_PUBLISH_REQUIRED_SCOPE,
  INSTAGRAM_SCOPES,
  resolveAccountScopes,
  UnsupportedInstagramAccountTypeError,
  verifyInstagramAccountAccess,
} from "@/services/integrations/instagram-oauth";
import {
  consumeOAuthState,
  createOAuthState,
  generatePkcePair,
  OAuthStateError,
  readPendingOAuthSelection,
  sanitizeReturnTo,
} from "@/services/integrations/oauth-state";
import { encryptToken } from "@/lib/crypto/token-encryption";

let testDb: PrismaClient;
const VALID_KEY = randomBytes(32).toString("base64");
const META_ENV_KEYS = [
  "META_APP_ID",
  "META_APP_SECRET",
  "META_FACEBOOK_REDIRECT_URI",
  "META_INSTAGRAM_APP_ID",
  "META_INSTAGRAM_APP_SECRET",
  "META_INSTAGRAM_CONFIG_ID",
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
  process.env.META_INSTAGRAM_CONFIG_ID = "1514132037523802";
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

    delete process.env.META_INSTAGRAM_CONFIG_ID;
    expect(isInstagramIntegrationConfigured()).toBe(false);
    expect(() => buildInstagramAuthorizeUrl({ state: "s" })).toThrow(IntegrationConfigError);

    process.env.META_INSTAGRAM_CONFIG_ID = "not-numeric";
    expect(isInstagramIntegrationConfigured()).toBe(false);
    expect(() => buildInstagramAuthorizeUrl({ state: "s" })).toThrow(
      /numeric Meta configuration ID/,
    );

    process.env.META_INSTAGRAM_CONFIG_ID = "1514132037523802";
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
    expect(igUrl.origin).toBe("https://www.facebook.com");
    expect(igUrl.pathname).toBe("/v25.0/dialog/oauth");
    expect(igUrl.searchParams.get("client_id")).toBe("ig-app-789");
    expect(igUrl.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/integrations/instagram/callback",
    );
    expect(igUrl.searchParams.get("config_id")).toBe("1514132037523802");
    expect(igUrl.searchParams.get("response_type")).toBe("code");
    expect(igUrl.searchParams.get("override_default_response_type")).toBe("true");
    expect(igUrl.searchParams.get("state")).toBe("ig-state");
    expect(igUrl.searchParams.get("scope")).toBeNull();
    expect(igUrl.searchParams.get("auth_type")).toBeNull();

    const igRerequestUrl = new URL(
      buildInstagramAuthorizeUrl({ state: "ig-state", rerequest: true }),
    );
    expect(igRerequestUrl.searchParams.get("auth_type")).toBe("rerequest");
    expect(INSTAGRAM_SCOPES).toEqual(["instagram_basic"]);
    expect(INSTAGRAM_PUBLISH_REQUIRED_SCOPE).toBe("instagram_content_publish");
    expect(INSTAGRAM_CONFIGURED_SCOPES).toEqual([
      "instagram_basic",
      "instagram_content_publish",
      "instagram_manage_comments",
      "instagram_manage_messages",
    ]);

    expect(
      hasInstagramPublishCapability({
        scopes: ["instagram_basic"],
        accountType: "BUSINESS",
      }),
    ).toEqual({ eligible: false, missingScope: true, invalidAccountType: false });
    expect(
      hasInstagramPublishCapability({
        scopes: ["instagram_basic", "instagram_content_publish"],
        accountType: "PERSONAL",
      }),
    ).toEqual({ eligible: false, missingScope: false, invalidAccountType: true });
    expect(
      hasInstagramPublishCapability({
        scopes: ["instagram_basic", "instagram_content_publish"],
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

    // Encrypted ig_select pending selection payload binds strictly to user, org, provider, and intent.
    const igAad = `${orgA.id}:${userA.id}:ig_select`;
    const encPayload = encryptToken(
      JSON.stringify({ accounts: [{ platformAccountId: "17841400001" }] }),
      igAad,
    );
    const { stateToken: igSelectToken } = await createOAuthState(testDb, {
      provider: "INSTAGRAM",
      organizationId: orgA.id,
      userId: userA.id,
      intent: "ig_select",
      pendingPayloadEnc: encPayload.ciphertext,
    });
    expect(
      await readPendingOAuthSelection(testDb, {
        selectionToken: igSelectToken,
        provider: "INSTAGRAM",
        expectedIntent: "ig_select",
        userId: userA.id,
        organizationId: orgA.id,
        aad: igAad,
      }),
    ).toMatchObject({
      intent: "ig_select",
      data: { accounts: [{ platformAccountId: "17841400001" }] },
    });
    // Wrong intent (default fb_select) or wrong org must return null.
    expect(
      await readPendingOAuthSelection(testDb, {
        selectionToken: igSelectToken,
        provider: "INSTAGRAM",
        userId: userA.id,
        organizationId: orgA.id,
        aad: igAad,
      }),
    ).toBeNull();
    expect(
      await readPendingOAuthSelection(testDb, {
        selectionToken: igSelectToken,
        provider: "INSTAGRAM",
        expectedIntent: "ig_select",
        userId: userA.id,
        organizationId: orgB.id,
        aad: `${orgB.id}:${userA.id}:ig_select`,
      }),
    ).toBeNull();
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

  it("exchanges Business Login code for SUAT, inspects debug_token & granular scopes, paginates assigned accounts, and verifies profile", async () => {
    const tokenFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: "suat-ig-secret", token_type: "bearer" }), {
        status: 200,
      }),
    );
    const token = await exchangeInstagramCodeForSystemUserToken("ig-code", tokenFetch);
    const calledExchangeUrl = new URL(String(tokenFetch.mock.calls[0]?.[0]));
    expect(calledExchangeUrl.origin).toBe("https://graph.facebook.com");
    expect(calledExchangeUrl.pathname).toBe("/v25.0/oauth/access_token");
    expect(calledExchangeUrl.searchParams.get("client_id")).toBe("ig-app-789");
    expect(calledExchangeUrl.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/integrations/instagram/callback",
    );
    expect(token.accessToken).toBe("suat-ig-secret");
    expect(token.expiresAt).toBeNull();

    // debug_token with SYSTEM_USER type, expires_at=0 (Never), and granular target_ids.
    const debugFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            is_valid: true,
            type: "SYSTEM_USER",
            expires_at: 0,
            scopes: ["instagram_basic", "instagram_content_publish"],
            granular_scopes: [
              { scope: "instagram_basic", target_ids: ["17841400001", "17841400002"] },
              { scope: "instagram_content_publish", target_ids: ["17841400001"] },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    const inspection = await inspectInstagramAccessToken("suat-ig-secret", debugFetch);
    expect(inspection.tokenType).toBe("SYSTEM_USER");
    expect(inspection.expiresAt).toBeNull();
    expect(inspection.grantedScopes).toEqual(["instagram_basic", "instagram_content_publish"]);
    expect(resolveAccountScopes(inspection, "17841400001")).toEqual([
      "instagram_basic",
      "instagram_content_publish",
    ]);
    expect(resolveAccountScopes(inspection, "17841400002")).toEqual(["instagram_basic"]);

    // debug_token with omitted scopes falls back to /me/permissions and never assumes publish scope.
    const fallbackPermFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { is_valid: true, type: "SYSTEM_USER" } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { permission: "instagram_basic", status: "granted" },
              { permission: "instagram_content_publish", status: "declined" },
            ],
          }),
          { status: 200 },
        ),
      );
    const fallbackInspection = await inspectInstagramAccessToken("suat-ig-2", fallbackPermFetch);
    expect(fallbackInspection.grantedScopes).toEqual(["instagram_basic"]);

    // Invalid token throws MetaTokenInvalidError.
    const invalidDebugFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { is_valid: false } }), { status: 200 }),
    );
    await expect(
      inspectInstagramAccessToken("bad-suat", invalidDebugFetch),
    ).rejects.toBeInstanceOf(MetaTokenInvalidError);

    // Paginated assigned_instagram_accounts discovery + profile enrichment + off-host paging SSRF guard.
    const paginatedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: "17841400001", username: "acme.studio", name: "Acme Studio" }],
            paging: {
              next: "https://graph.facebook.com/v25.0/me/assigned_instagram_accounts?after=cur1",
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: "17841400002" }],
            paging: { next: "https://evil.example.com/steal-token" },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "17841400002",
            username: "second.biz",
            name: "Second Biz",
            profile_picture_url: "https://cdn.example.com/avatar.jpg",
          }),
          { status: 200 },
        ),
      );
    const accounts = await fetchAssignedInstagramAccounts("suat-ig-secret", {}, paginatedFetch);
    expect(accounts).toEqual([
      {
        platformAccountId: "17841400001",
        username: "acme.studio",
        displayName: "Acme Studio",
        accountType: "BUSINESS",
        avatarUrl: null,
      },
      {
        platformAccountId: "17841400002",
        username: "second.biz",
        displayName: "Second Biz",
        accountType: "BUSINESS",
        avatarUrl: "https://cdn.example.com/avatar.jpg",
      },
    ]);
    // Off-host evil paging.next must NEVER be fetched.
    expect(
      paginatedFetch.mock.calls.some(([u]) => String(u).includes("evil.example.com")),
    ).toBe(false);

    // Fallback to granular_scopes target_ids when assigned_instagram_accounts is empty.
    const emptyAssignedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "17841400009",
            username: "fallback.ig",
            name: "Fallback IG",
          }),
          { status: 200 },
        ),
      );
    const fallbackAccounts = await fetchAssignedInstagramAccounts(
      "suat-ig-secret",
      { fallbackTargetIds: ["17841400009"] },
      emptyAssignedFetch,
    );
    expect(fallbackAccounts).toHaveLength(1);
    expect(fallbackAccounts[0].username).toBe("fallback.ig");

    // Direct verification rejects PERSONAL account_type and maps Meta error 190 / 100.
    const personalFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "17841400002",
          username: "personal_user",
          account_type: "PERSONAL",
        }),
        { status: 200 },
      ),
    );
    await expect(
      verifyInstagramAccountAccess("17841400002", "suat-ig-secret", personalFetch),
    ).rejects.toBeInstanceOf(UnsupportedInstagramAccountTypeError);

    const revokedFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 }),
    );
    await expect(
      verifyInstagramAccountAccess("17841400001", "suat-dead", revokedFetch),
    ).rejects.toBeInstanceOf(MetaTokenInvalidError);

    const failFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 }),
    );
    await expect(
      verifyInstagramAccountAccess("17841400001", "suat-ig-secret", failFetch),
    ).rejects.toBeInstanceOf(MetaApiError);
  });

  it("merges granular Instagram target IDs and falls back only on permission errors with valid fallback IDs", async () => {
    // 1. Empty instagram_basic array must not block fallback to instagram_content_publish.
    expect(
      extractGranularInstagramTargetIds({
        granularScopes: {
          instagram_basic: [],
          instagram_content_publish: ["17841400011"],
        },
      }),
    ).toEqual(["17841400011"]);

    // 2. Non-empty target_ids across both scopes are merged, trimmed, and deduplicated.
    expect(
      extractGranularInstagramTargetIds({
        granularScopes: {
          instagram_basic: [" 17841400011 ", "17841400012", ""],
          instagram_content_publish: ["17841400012", "17841400013"],
        },
      }),
    ).toEqual(["17841400011", "17841400012", "17841400013"]);

    // 3. Missing, null, or empty granular scopes yield [].
    expect(
      extractGranularInstagramTargetIds({
        granularScopes: {
          instagram_basic: null,
          instagram_content_publish: [],
        },
      }),
    ).toEqual([]);
    expect(extractGranularInstagramTargetIds({ granularScopes: {} })).toEqual([]);

    // 4. Permission errors (#10 and #200) fall back when valid fallbackTargetIds are provided.
    for (const permCode of [10, 200]) {
      const permFallbackFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: { code: permCode, message: "Missing business_management permission" },
            }),
            { status: 403 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: "17841400021",
              username: "perm.fallback",
              name: "Perm Fallback",
            }),
            { status: 200 },
          ),
        );
      const fallbackAccounts = await fetchAssignedInstagramAccounts(
        "suat-ig-secret",
        { fallbackTargetIds: ["17841400021"] },
        permFallbackFetch,
      );
      expect(fallbackAccounts).toEqual([
        {
          platformAccountId: "17841400021",
          username: "perm.fallback",
          displayName: "Perm Fallback",
          accountType: "BUSINESS",
          avatarUrl: null,
        },
      ]);
      expect(permFallbackFetch).toHaveBeenCalledTimes(2);
    }

    // 5. Permission error WITHOUT fallbackTargetIds must rethrow MetaApiError.
    const permNoFallbackFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 200 } }), { status: 403 }),
    );
    await expect(
      fetchAssignedInstagramAccounts("suat-ig-secret", {}, permNoFallbackFetch),
    ).rejects.toMatchObject({ name: "MetaApiError", code: 200 });
    expect(permNoFallbackFetch).toHaveBeenCalledTimes(1);

    // 6. Permission error where all fallback IDs are inaccessible rethrows the permission error.
    const permAllFallbackFailFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 10 } }), { status: 403 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 }),
      );
    await expect(
      fetchAssignedInstagramAccounts(
        "suat-ig-secret",
        { fallbackTargetIds: ["17841400099"] },
        permAllFallbackFailFetch,
      ),
    ).rejects.toMatchObject({ name: "MetaApiError", code: 10 });
    expect(permAllFallbackFailFetch).toHaveBeenCalledTimes(2);

    // 7. Invalid token error (code 190) is NEVER swallowed even with fallbackTargetIds.
    const invalidTokenFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 }),
    );
    await expect(
      fetchAssignedInstagramAccounts(
        "suat-expired",
        { fallbackTargetIds: ["17841400021"] },
        invalidTokenFetch,
      ),
    ).rejects.toBeInstanceOf(MetaTokenInvalidError);
    expect(invalidTokenFetch).toHaveBeenCalledTimes(1);

    // 8. Unrelated Graph API errors (code 100, code 102, HTTP 500 without code) are NEVER swallowed.
    for (const [status, body, expectedCode] of [
      [400, { error: { code: 100 } }, 100],
      [401, { error: { code: 102 } }, 102],
      [500, { error: {} }, undefined],
    ] as const) {
      const unrelatedFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify(body), { status }),
      );
      await expect(
        fetchAssignedInstagramAccounts(
          "suat-ig-secret",
          { fallbackTargetIds: ["17841400021"] },
          unrelatedFetch,
        ),
      ).rejects.toMatchObject({
        name: "MetaApiError",
        ...(expectedCode !== undefined ? { code: expectedCode } : {}),
        status,
      });
      expect(unrelatedFetch).toHaveBeenCalledTimes(1);
    }

    // 9. Network errors are NEVER swallowed even with fallbackTargetIds.
    const networkFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(
      fetchAssignedInstagramAccounts(
        "suat-ig-secret",
        { fallbackTargetIds: ["17841400021"] },
        networkFetch,
      ),
    ).rejects.toThrow("fetch failed");
    expect(networkFetch).toHaveBeenCalledTimes(1);
  });
});
