import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { decryptToken } from "@/lib/crypto/token-encryption";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { MetaTokenInvalidError } from "@/services/integrations/facebook-oauth";
import {
  buildTokenAad,
  countConnectedSocialAccounts,
  disconnectSocialAccount,
  DuplicateSocialAccountError,
  getSocialAccountById,
  listConnectedSocialAccounts,
  persistVerifiedLiveSocialAccount,
  verifySocialAccountConnection,
} from "@/services/social-accounts/social-account-service";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;
const VALID_KEY = randomBytes(32).toString("base64");
const savedKey = process.env.TOKEN_ENCRYPTION_KEY;

async function seedWorkspaces() {
  const ownerA = await testDb.user.create({
    data: { email: "owner-a@live.test", name: "Owner A", passwordHash: "unused" },
  });
  const adminA = await testDb.user.create({
    data: { email: "admin-a@live.test", name: "Admin A", passwordHash: "unused" },
  });
  const editorA = await testDb.user.create({
    data: { email: "editor-a@live.test", name: "Editor A", passwordHash: "unused" },
  });
  const viewerA = await testDb.user.create({
    data: { email: "viewer-a@live.test", name: "Viewer A", passwordHash: "unused" },
  });
  const ownerB = await testDb.user.create({
    data: { email: "owner-b@live.test", name: "Owner B", passwordHash: "unused" },
  });

  const orgA = await testDb.organization.create({
    data: {
      name: "Workspace A",
      slug: "workspace-a-live",
      members: {
        create: [
          { userId: ownerA.id, role: "OWNER" },
          { userId: adminA.id, role: "ADMIN" },
          { userId: editorA.id, role: "EDITOR" },
          { userId: viewerA.id, role: "VIEWER" },
        ],
      },
    },
  });

  const orgB = await testDb.organization.create({
    data: {
      name: "Workspace B",
      slug: "workspace-b-live",
      members: {
        create: [{ userId: ownerB.id, role: "OWNER" }],
      },
    },
  });

  return {
    ownerA: { userId: ownerA.id, organizationId: orgA.id, role: "OWNER" as const },
    adminA: { userId: adminA.id, organizationId: orgA.id, role: "ADMIN" as const },
    editorA: { userId: editorA.id, organizationId: orgA.id, role: "EDITOR" as const },
    viewerA: { userId: viewerA.id, organizationId: orgA.id, role: "VIEWER" as const },
    ownerB: { userId: ownerB.id, organizationId: orgB.id, role: "OWNER" as const },
    orgA,
    orgB,
  };
}

beforeAll(() => {
  testDb = getTestDb();
});

beforeEach(async () => {
  await cleanTestDb(testDb);
  process.env.TOKEN_ENCRYPTION_KEY = VALID_KEY;
});

afterEach(() => {
  if (savedKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
  else process.env.TOKEN_ENCRYPTION_KEY = savedKey;
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
});

describe("live social account service PostgreSQL integration (socialfusion_test)", () => {
  it("persists encrypted tokens, never returns token columns, and hides historical DEMO rows", async () => {
    const { ownerA, orgA } = await seedWorkspaces();

    // Seed a historical DEMO record that must remain preserved in DB but excluded from LIVE views.
    await testDb.socialAccount.create({
      data: {
        organizationId: orgA.id,
        platform: "INSTAGRAM",
        mode: "DEMO",
        platformAccountId: "demo:handle:old_demo",
        displayName: "Legacy Demo IG",
        handle: "old_demo",
        status: "ACTIVE",
      },
    });

    const fb = await persistVerifiedLiveSocialAccount(testDb, ownerA, {
      platform: "FACEBOOK",
      platformAccountId: "100200300",
      displayName: "Acme Official Page",
      handle: "acmeofficial",
      avatarUrl: null,
      accountType: "Design Studio",
      scopes: ["pages_show_list", "pages_read_engagement"],
      accessToken: "EAAG_real_page_token_secret",
      tokenExpiresAt: null,
    });

    expect(fb.mode).toBe("LIVE");
    expect(fb.status).toBe("ACTIVE");
    expect(fb.lastVerifiedAt).toBeInstanceOf(Date);
    expect("accessTokenEnc" in fb).toBe(false);
    expect("refreshTokenEnc" in fb).toBe(false);
    expect("encryptionKeyVersion" in fb).toBe(false);

    // Raw DB stores ciphertext only, decryptable with matching AAD
    const raw = await testDb.socialAccount.findUniqueOrThrow({ where: { id: fb.id } });
    expect(raw.accessTokenEnc).toMatch(/^v1:/);
    expect(raw.accessTokenEnc).not.toContain("EAAG_real_page_token_secret");
    expect(decryptToken(raw.accessTokenEnc!, buildTokenAad(orgA.id, "FACEBOOK"))).toBe(
      "EAAG_real_page_token_secret",
    );

    // Only LIVE account appears in connected list & count; legacy DEMO row remains in DB
    const list = await listConnectedSocialAccounts(testDb, ownerA);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(fb.id);
    expect(await countConnectedSocialAccounts(testDb, ownerA)).toEqual({
      connected: 1,
      reauthRequired: 0,
      disconnected: 0,
    });
    expect(
      await testDb.socialAccount.count({ where: { organizationId: orgA.id, mode: "DEMO" } }),
    ).toBe(1);
  });

  it("blocks duplicate active connections, enforces RBAC and tenant isolation, and disconnects safely", async () => {
    const { ownerA, editorA, viewerA, ownerB } = await seedWorkspaces();

    const ig = await persistVerifiedLiveSocialAccount(testDb, ownerA, {
      platform: "INSTAGRAM",
      platformAccountId: "17841499999",
      displayName: "Acme IG",
      handle: "acme.ig",
      avatarUrl: null,
      accountType: "BUSINESS",
      scopes: ["instagram_business_basic"],
      accessToken: "IGQ_initial_token",
      tokenExpiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    });

    await expect(
      persistVerifiedLiveSocialAccount(testDb, ownerA, {
        platform: "INSTAGRAM",
        platformAccountId: "17841499999",
        displayName: "Acme IG Dup",
        handle: "acme.ig",
        avatarUrl: null,
        accountType: "BUSINESS",
        scopes: ["instagram_business_basic"],
        accessToken: "IGQ_dup_token",
        tokenExpiresAt: null,
      }),
    ).rejects.toBeInstanceOf(DuplicateSocialAccountError);

    // Editor & Viewer denied on mutations
    for (const ctx of [editorA, viewerA]) {
      await expect(
        persistVerifiedLiveSocialAccount(testDb, ctx, {
          platform: "FACEBOOK",
          platformAccountId: "555",
          displayName: "Blocked",
          handle: null,
          avatarUrl: null,
          accountType: "PAGE",
          scopes: [],
          accessToken: "secret",
          tokenExpiresAt: null,
        }),
      ).rejects.toBeInstanceOf(TenantForbiddenError);
      await expect(disconnectSocialAccount(testDb, ctx, ig.id)).rejects.toBeInstanceOf(
        TenantForbiddenError,
      );
    }

    // Cross-tenant reads & disconnects rejected
    expect(await listConnectedSocialAccounts(testDb, ownerB)).toHaveLength(0);
    await expect(getSocialAccountById(testDb, ownerB, ig.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(disconnectSocialAccount(testDb, ownerB, ig.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    // Attach a PostTarget to confirm disconnect preserves related records
    const post = await testDb.post.create({
      data: {
        organizationId: ownerA.organizationId,
        authorId: ownerA.userId,
        content: "Keep me",
        status: "DRAFT",
      },
    });
    await testDb.postTarget.create({
      data: {
        organizationId: ownerA.organizationId,
        postId: post.id,
        socialAccountId: ig.id,
      },
    });

    const disconnected = await disconnectSocialAccount(testDb, ownerA, ig.id);
    expect(disconnected.status).toBe("REVOKED");
    const rawAfter = await testDb.socialAccount.findUniqueOrThrow({ where: { id: ig.id } });
    expect(rawAfter.accessTokenEnc).toBeNull();
    expect(await testDb.postTarget.count({ where: { socialAccountId: ig.id } })).toBe(1);

    // Reconnect restores ACTIVE status with fresh encrypted token
    const reconnected = await persistVerifiedLiveSocialAccount(
      testDb,
      ownerA,
      {
        platform: "INSTAGRAM",
        platformAccountId: "17841499999",
        displayName: "Acme IG Reconnected",
        handle: "acme.ig",
        avatarUrl: null,
        accountType: "BUSINESS",
        scopes: ["instagram_business_basic"],
        accessToken: "IGQ_fresh_token",
        tokenExpiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
      },
      { intent: "reconnect" },
    );
    expect(reconnected.status).toBe("ACTIVE");
    expect(reconnected.displayName).toBe("Acme IG Reconnected");
  });

  it("marks account REAUTH_REQUIRED and clears dead token when Meta returns error 190", async () => {
    const { ownerA } = await seedWorkspaces();

    const fb = await persistVerifiedLiveSocialAccount(testDb, ownerA, {
      platform: "FACEBOOK",
      platformAccountId: "998877",
      displayName: "Revoked Page",
      handle: null,
      avatarUrl: null,
      accountType: "PAGE",
      scopes: ["pages_show_list", "pages_read_engagement"],
      accessToken: "EAAG_about_to_revoke",
      tokenExpiresAt: null,
    });

    const verifyFacebookPage = vi.fn().mockRejectedValueOnce(new MetaTokenInvalidError());
    const result = await verifySocialAccountConnection(testDb, ownerA, fb.id, {
      verifyFacebookPage,
    });

    expect(result.status).toBe("REAUTH_REQUIRED");
    expect(result.lastError).toContain("expired or revoked");

    const raw = await testDb.socialAccount.findUniqueOrThrow({ where: { id: fb.id } });
    expect(raw.accessTokenEnc).toBeNull();
  });
});
