import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { cleanTestDb, getTestDb } from "./helpers/test-db";
import {
  countActiveSocialAccountsByMode,
  createDemoSocialAccount,
  deleteSocialAccount,
  DemoModeDisabledError,
  DuplicateSocialAccountError,
  getSocialAccountById,
  listSocialAccounts,
  setSocialAccountStatus,
  SocialAccountInUseError,
  updateSocialAccount,
} from "@/services/social-accounts/social-account-service";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";

let testDb: PrismaClient;

async function seedWorkspaces() {
  const ownerA = await testDb.user.create({
    data: { email: "owner-a@stagec.test", name: "Owner A", passwordHash: "unused" },
  });
  const adminA = await testDb.user.create({
    data: { email: "admin-a@stagec.test", name: "Admin A", passwordHash: "unused" },
  });
  const editorA = await testDb.user.create({
    data: { email: "editor-a@stagec.test", name: "Editor A", passwordHash: "unused" },
  });
  const viewerA = await testDb.user.create({
    data: { email: "viewer-a@stagec.test", name: "Viewer A", passwordHash: "unused" },
  });
  const ownerB = await testDb.user.create({
    data: { email: "owner-b@stagec.test", name: "Owner B", passwordHash: "unused" },
  });

  const orgA = await testDb.organization.create({
    data: {
      name: "Workspace A",
      slug: "workspace-a-stagec",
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
      slug: "workspace-b-stagec",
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
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
});

describe("social account service PostgreSQL integration (socialfusion_test)", () => {
  it("creates DEMO accounts for OWNER and ADMIN, stores no tokens, and omits sensitive columns", async () => {
    const { ownerA, adminA, orgA } = await seedWorkspaces();

    const ig = await createDemoSocialAccount(
      testDb,
      ownerA,
      { platform: "INSTAGRAM", displayName: "Acme Studio", handle: "acmestudio" },
      { demoModeAllowed: true },
    );
    const yt = await createDemoSocialAccount(
      testDb,
      adminA,
      { platform: "YOUTUBE", displayName: "Acme Channel", handle: null },
      { demoModeAllowed: true },
    );

    expect(ig.organizationId).toBe(orgA.id);
    expect(ig.mode).toBe("DEMO");
    expect(ig.status).toBe("ACTIVE");
    expect("accessTokenEnc" in ig).toBe(false);
    expect("refreshTokenEnc" in ig).toBe(false);
    expect("platformAccountId" in ig).toBe(false);
    expect(yt.platform).toBe("YOUTUBE");
    expect(yt.handle).toBeNull();

    const raw = await testDb.socialAccount.findUniqueOrThrow({ where: { id: ig.id } });
    expect(raw.accessTokenEnc).toBeNull();
    expect(raw.refreshTokenEnc).toBeNull();
    expect(raw.tokenExpiresAt).toBeNull();
    expect(raw.encryptionKeyVersion).toBeNull();
    expect(raw.scopes).toEqual([]);
    expect(raw.platformAccountId).toBe("demo:handle:acmestudio");

    const counts = await countActiveSocialAccountsByMode(testDb, ownerA);
    expect(counts).toEqual({ demo: 2, live: 0, total: 2 });
  });

  it("rejects creation when Demo Mode is disabled", async () => {
    const { ownerA } = await seedWorkspaces();

    await expect(
      createDemoSocialAccount(
        testDb,
        ownerA,
        { platform: "X", displayName: "Acme X", handle: "acmex" },
        { demoModeAllowed: false },
      ),
    ).rejects.toBeInstanceOf(DemoModeDisabledError);

    expect(await listSocialAccounts(testDb, ownerA)).toHaveLength(0);
  });

  it("rejects duplicate platform+handle in the same workspace but allows it in another workspace", async () => {
    const { ownerA, ownerB } = await seedWorkspaces();

    await createDemoSocialAccount(
      testDb,
      ownerA,
      { platform: "INSTAGRAM", displayName: "Acme Studio", handle: "acmestudio" },
      { demoModeAllowed: true },
    );

    await expect(
      createDemoSocialAccount(
        testDb,
        ownerA,
        { platform: "INSTAGRAM", displayName: "Duplicate Acme", handle: "ACMEStudio" },
        { demoModeAllowed: true },
      ),
    ).rejects.toBeInstanceOf(DuplicateSocialAccountError);

    const orgBAccount = await createDemoSocialAccount(
      testDb,
      ownerB,
      { platform: "INSTAGRAM", displayName: "Acme Studio", handle: "acmestudio" },
      { demoModeAllowed: true },
    );
    expect(orgBAccount.organizationId).toBe(ownerB.organizationId);
  });

  it("enforces RBAC: EDITOR and VIEWER can read but cannot create, edit, deactivate, or delete", async () => {
    const { ownerA, editorA, viewerA } = await seedWorkspaces();

    const account = await createDemoSocialAccount(
      testDb,
      ownerA,
      { platform: "LINKEDIN", displayName: "Acme LinkedIn", handle: "acme-linkedin" },
      { demoModeAllowed: true },
    );

    // Read allowed
    expect(await listSocialAccounts(testDb, editorA)).toHaveLength(1);
    expect((await getSocialAccountById(testDb, viewerA, account.id)).id).toBe(account.id);

    // Mutations denied
    for (const ctx of [editorA, viewerA]) {
      await expect(
        createDemoSocialAccount(
          testDb,
          ctx,
          { platform: "X", displayName: "Forbidden", handle: "forbidden" },
          { demoModeAllowed: true },
        ),
      ).rejects.toBeInstanceOf(TenantForbiddenError);

      await expect(
        updateSocialAccount(testDb, ctx, {
          accountId: account.id,
          displayName: "Tampered",
          handle: "tampered",
        }),
      ).rejects.toBeInstanceOf(TenantForbiddenError);

      await expect(
        setSocialAccountStatus(testDb, ctx, { accountId: account.id, status: "DISABLED" }),
      ).rejects.toBeInstanceOf(TenantForbiddenError);

      await expect(deleteSocialAccount(testDb, ctx, account.id)).rejects.toBeInstanceOf(
        TenantForbiddenError,
      );
    }

    const unchanged = await getSocialAccountById(testDb, ownerA, account.id);
    expect(unchanged.displayName).toBe("Acme LinkedIn");
    expect(unchanged.status).toBe("ACTIVE");
  });

  it("enforces strict cross-tenant isolation and blocks IDOR reads, edits, toggles, and deletes", async () => {
    const { ownerA, ownerB } = await seedWorkspaces();

    const accountB = await createDemoSocialAccount(
      testDb,
      ownerB,
      { platform: "FACEBOOK", displayName: "Org B Page", handle: "orgbpage" },
      { demoModeAllowed: true },
    );

    expect(await listSocialAccounts(testDb, ownerA)).toHaveLength(0);

    await expect(getSocialAccountById(testDb, ownerA, accountB.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(
      updateSocialAccount(testDb, ownerA, {
        accountId: accountB.id,
        displayName: "Hijacked",
        handle: "hijacked",
      }),
    ).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(
      setSocialAccountStatus(testDb, ownerA, { accountId: accountB.id, status: "DISABLED" }),
    ).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(deleteSocialAccount(testDb, ownerA, accountB.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    // Org B account remains untouched
    const intact = await getSocialAccountById(testDb, ownerB, accountB.id);
    expect(intact.displayName).toBe("Org B Page");
    expect(intact.status).toBe("ACTIVE");
  });

  it("updates, deactivates, reactivates, and safely deletes unreferenced accounts", async () => {
    const { ownerA } = await seedWorkspaces();

    const created = await createDemoSocialAccount(
      testDb,
      ownerA,
      { platform: "INSTAGRAM", displayName: "Acme Demo", handle: "acmedemo" },
      { demoModeAllowed: true },
    );

    const updated = await updateSocialAccount(testDb, ownerA, {
      accountId: created.id,
      displayName: "Acme Demo Official",
      handle: "acme.official",
    });
    expect(updated.displayName).toBe("Acme Demo Official");
    expect(updated.handle).toBe("acme.official");

    const disabled = await setSocialAccountStatus(testDb, ownerA, {
      accountId: created.id,
      status: "DISABLED",
    });
    expect(disabled.status).toBe("DISABLED");
    expect(await countActiveSocialAccountsByMode(testDb, ownerA)).toEqual({
      demo: 0,
      live: 0,
      total: 0,
    });

    const reactivated = await setSocialAccountStatus(testDb, ownerA, {
      accountId: created.id,
      status: "ACTIVE",
    });
    expect(reactivated.status).toBe("ACTIVE");

    await deleteSocialAccount(testDb, ownerA, created.id);
    expect(await listSocialAccounts(testDb, ownerA)).toHaveLength(0);
  });

  it("refuses deletion when referenced by PostTarget or AnalyticsSnapshot and preserves data", async () => {
    const { ownerA } = await seedWorkspaces();

    const accountWithPost = await createDemoSocialAccount(
      testDb,
      ownerA,
      { platform: "INSTAGRAM", displayName: "Post-Linked IG", handle: "postlinkedig" },
      { demoModeAllowed: true },
    );
    const post = await testDb.post.create({
      data: {
        organizationId: ownerA.organizationId,
        authorId: ownerA.userId,
        content: "Sample draft post",
        status: "DRAFT",
      },
    });
    await testDb.postTarget.create({
      data: {
        organizationId: ownerA.organizationId,
        postId: post.id,
        socialAccountId: accountWithPost.id,
      },
    });

    await expect(deleteSocialAccount(testDb, ownerA, accountWithPost.id)).rejects.toBeInstanceOf(
      SocialAccountInUseError,
    );
    expect(await testDb.socialAccount.findUnique({ where: { id: accountWithPost.id } })).not.toBeNull();
    expect(await testDb.postTarget.count({ where: { socialAccountId: accountWithPost.id } })).toBe(1);

    // Deactivation still succeeds to retire referenced accounts safely
    const deactivated = await setSocialAccountStatus(testDb, ownerA, {
      accountId: accountWithPost.id,
      status: "DISABLED",
    });
    expect(deactivated.status).toBe("DISABLED");

    const accountWithAnalytics = await createDemoSocialAccount(
      testDb,
      ownerA,
      { platform: "LINKEDIN", displayName: "Analytics-Linked LI", handle: "analyticsli" },
      { demoModeAllowed: true },
    );
    await testDb.analyticsSnapshot.create({
      data: {
        organizationId: ownerA.organizationId,
        socialAccountId: accountWithAnalytics.id,
        date: new Date("2026-12-01"),
      },
    });

    await expect(
      deleteSocialAccount(testDb, ownerA, accountWithAnalytics.id),
    ).rejects.toBeInstanceOf(SocialAccountInUseError);
    expect(
      await testDb.socialAccount.findUnique({ where: { id: accountWithAnalytics.id } }),
    ).not.toBeNull();
  });
});
