import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  cookieDelete: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T) => fn };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mocks.cookieGet,
    set: mocks.cookieSet,
    delete: mocks.cookieDelete,
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("@/auth", () => ({
  auth: mocks.auth,
}));

vi.mock("@/lib/db", () => ({
  getDb: () => testDb,
}));

import { ACTIVE_ORG_COOKIE, getOrgContext, requireOrganizationAccess, requireTenantContext } from "@/lib/dal";
import { switchWorkspaceAction } from "@/features/workspace/actions";
import { can } from "@/lib/permissions";
import {
  assertAffectedCount,
  assertOrgMedia,
  assertOrgMember,
  assertOrgSocialAccounts,
  assertTenantRecord,
  scopeByOrg,
  scopeRecordByOrg,
  TenantForbiddenError,
  TenantNotFoundError,
} from "@/lib/tenant";
import { getMembershipRole } from "@/services/workspace/workspace-service";

async function seedTenants() {
  const userA = await testDb.user.create({
    data: { email: "user-a@tenant.test", name: "User A", passwordHash: "not-used-here" },
  });
  const userB = await testDb.user.create({
    data: { email: "user-b@tenant.test", name: "User B", passwordHash: "not-used-here" },
  });
  const userC = await testDb.user.create({
    data: { email: "user-c@tenant.test", name: "User C", passwordHash: "not-used-here" },
  });

  const orgA = await testDb.organization.create({
    data: {
      name: "Org A",
      slug: "org-a-tenant-test",
      members: {
        create: [
          { userId: userA.id, role: "OWNER" },
          { userId: userC.id, role: "EDITOR" },
        ],
      },
    },
  });
  const orgB = await testDb.organization.create({
    data: {
      name: "Org B",
      slug: "org-b-tenant-test",
      members: {
        create: [
          { userId: userB.id, role: "OWNER" },
          { userId: userC.id, role: "VIEWER" },
        ],
      },
    },
  });

  const orgAAccount = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "LINKEDIN",
      mode: "DEMO",
      platformAccountId: "demo-li-a",
      displayName: "Org A Demo LinkedIn",
      connectedById: userA.id,
    },
  });
  const orgBAccount = await testDb.socialAccount.create({
    data: {
      organizationId: orgB.id,
      platform: "LINKEDIN",
      mode: "DEMO",
      platformAccountId: "demo-li-b",
      displayName: "Org B Demo LinkedIn",
      connectedById: userB.id,
    },
  });

  const orgAMedia = await testDb.media.create({
    data: {
      organizationId: orgA.id,
      uploadedById: userA.id,
      publicId: "pub-media-a",
      url: "https://example.com/a.png",
      type: "IMAGE",
      mimeType: "image/png",
      bytes: 1024,
      name: "a.png",
    },
  });
  const orgBMedia = await testDb.media.create({
    data: {
      organizationId: orgB.id,
      uploadedById: userB.id,
      publicId: "pub-media-b",
      url: "https://example.com/b.png",
      type: "IMAGE",
      mimeType: "image/png",
      bytes: 2048,
      name: "b.png",
    },
  });

  const orgAPost = await testDb.post.create({
    data: {
      organizationId: orgA.id,
      authorId: userA.id,
      title: "Org A Post",
      content: "Content belonging to Org A",
    },
  });
  const orgBPost = await testDb.post.create({
    data: {
      organizationId: orgB.id,
      authorId: userB.id,
      title: "Org B Secret Post",
      content: "Content belonging to Org B",
    },
  });

  const orgBTarget = await testDb.postTarget.create({
    data: {
      organizationId: orgB.id,
      postId: orgBPost.id,
      socialAccountId: orgBAccount.id,
    },
  });
  const orgBApproval = await testDb.approval.create({
    data: {
      organizationId: orgB.id,
      postId: orgBPost.id,
      requestedById: userB.id,
    },
  });
  const orgBSnapshot = await testDb.analyticsSnapshot.create({
    data: {
      organizationId: orgB.id,
      socialAccountId: orgBAccount.id,
      date: new Date("2026-12-01T00:00:00.000Z"),
      followers: 42,
    },
  });

  return {
    userA,
    userB,
    userC,
    orgA,
    orgB,
    orgAAccount,
    orgBAccount,
    orgAMedia,
    orgBMedia,
    orgAPost,
    orgBPost,
    orgBTarget,
    orgBApproval,
    orgBSnapshot,
  };
}

function actAs(userId: string, activeOrgCookie?: string) {
  mocks.auth.mockResolvedValue({ user: { id: userId } });
  mocks.cookieGet.mockImplementation((name: string) =>
    name === ACTIVE_ORG_COOKIE && activeOrgCookie !== undefined ? { value: activeOrgCookie } : undefined,
  );
}

beforeAll(() => {
  testDb = getTestDb();
});

beforeEach(async () => {
  vi.clearAllMocks();
  await cleanTestDb(testDb);
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
});

describe("cross-tenant isolation (real PostgreSQL socialfusion_test)", () => {
  it("1. User A cannot access Organization B", async () => {
    const s = await seedTenants();
    actAs(s.userA.id);

    expect(await getMembershipRole(testDb, s.userA.id, s.orgB.id)).toBeNull();
    await expect(assertOrgMember(testDb, s.orgB.id, s.userA.id)).rejects.toBeInstanceOf(TenantForbiddenError);
    await expect(requireOrganizationAccess(s.orgB.id)).rejects.toBeInstanceOf(TenantNotFoundError);
  });

  it("2. User A cannot switch to Organization B by tampering with sf_active_org cookie or action", async () => {
    const s = await seedTenants();
    actAs(s.userA.id, s.orgB.id);

    const ctx = await requireTenantContext();
    expect(ctx.organizationId).toBe(s.orgA.id);
    expect(ctx.role).toBe("OWNER");

    const fd = new FormData();
    fd.set("organizationId", s.orgB.id);
    await switchWorkspaceAction(fd);
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("3. Invalid or malformed sf_active_org cookie falls back safely to Org A", async () => {
    const s = await seedTenants();

    for (const badCookie of ["invalid-id", "../bad", "", "org b; DROP TABLE"]) {
      actAs(s.userA.id, badCookie);
      const ctx = await getOrgContext();
      expect(ctx.active?.organization.id).toBe(s.orgA.id);
    }
  });

  it("4. User A cannot read Organization B records by guessing IDs (consistent TenantNotFoundError)", async () => {
    const s = await seedTenants();
    actAs(s.userA.id, s.orgA.id);
    const ctxA = await requireTenantContext();

    const lookups = [
      testDb.post.findFirst({ where: scopeRecordByOrg(ctxA, s.orgBPost.id) }),
      testDb.socialAccount.findFirst({ where: scopeRecordByOrg(ctxA, s.orgBAccount.id) }),
      testDb.media.findFirst({ where: scopeRecordByOrg(ctxA, s.orgBMedia.id) }),
      testDb.approval.findFirst({ where: scopeRecordByOrg(ctxA, s.orgBApproval.id) }),
      testDb.postTarget.findFirst({ where: scopeRecordByOrg(ctxA, s.orgBTarget.id) }),
      testDb.analyticsSnapshot.findFirst({ where: scopeRecordByOrg(ctxA, s.orgBSnapshot.id) }),
    ];

    for (const promise of lookups) {
      const record = await promise;
      expect(record).toBeNull();
      expect(() => assertTenantRecord(record)).toThrow(TenantNotFoundError);
    }

    // Same error message as a completely nonexistent ID (no existence oracle).
    const foreignErr = await Promise.resolve()
      .then(() => assertTenantRecord(null, "Post"))
      .catch((e: Error) => e.message);
    const missingRecord = await testDb.post.findFirst({ where: scopeRecordByOrg(ctxA, "nonexistent-id") });
    const missingErr = await Promise.resolve()
      .then(() => assertTenantRecord(missingRecord, "Post"))
      .catch((e: Error) => e.message);
    expect(foreignErr).toBe(missingErr);
  });

  it("5. User A cannot update Organization B records", async () => {
    const s = await seedTenants();
    actAs(s.userA.id, s.orgA.id);
    const ctxA = await requireTenantContext();

    const result = await testDb.post.updateMany({
      where: scopeRecordByOrg(ctxA, s.orgBPost.id),
      data: { title: "Tampered" },
    });
    expect(result.count).toBe(0);
    expect(() => assertAffectedCount(result, "Post")).toThrow(TenantNotFoundError);

    const persisted = await testDb.post.findUnique({ where: { id: s.orgBPost.id } });
    expect(persisted?.title).toBe("Org B Secret Post");
  });

  it("6. User A cannot delete Organization B records", async () => {
    const s = await seedTenants();
    actAs(s.userA.id, s.orgA.id);
    const ctxA = await requireTenantContext();

    const result = await testDb.post.deleteMany({
      where: scopeRecordByOrg(ctxA, s.orgBPost.id),
    });
    expect(result.count).toBe(0);
    expect(() => assertAffectedCount(result, "Post")).toThrow(TenantNotFoundError);

    const persisted = await testDb.post.findUnique({ where: { id: s.orgBPost.id } });
    expect(persisted).not.toBeNull();
  });

  it("7. User A cannot attach Org B SocialAccount to Org A Post (service guard + DB composite FK)", async () => {
    const s = await seedTenants();
    actAs(s.userA.id, s.orgA.id);
    const ctxA = await requireTenantContext();

    await expect(assertOrgSocialAccounts(testDb, ctxA, [s.orgBAccount.id])).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(
      assertOrgSocialAccounts(testDb, ctxA, [s.orgAAccount.id, s.orgBAccount.id]),
    ).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(assertOrgSocialAccounts(testDb, ctxA, [s.orgAAccount.id])).resolves.toBeUndefined();

    // Database composite FK must reject even if service guard were bypassed.
    await expect(
      testDb.postTarget.create({
        data: {
          organizationId: s.orgA.id,
          postId: s.orgAPost.id,
          socialAccountId: s.orgBAccount.id,
        },
      }),
    ).rejects.toThrow();

    // Same-org target succeeds.
    const validTarget = await testDb.postTarget.create({
      data: {
        organizationId: s.orgA.id,
        postId: s.orgAPost.id,
        socialAccountId: s.orgAAccount.id,
      },
    });
    expect(validTarget.organizationId).toBe(s.orgA.id);
  });

  it("8. User A cannot attach Org B Media to Org A Post (service guard + DB trigger)", async () => {
    const s = await seedTenants();
    actAs(s.userA.id, s.orgA.id);
    const ctxA = await requireTenantContext();

    await expect(assertOrgMedia(testDb, ctxA, [s.orgBMedia.id])).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(assertOrgMedia(testDb, ctxA, [s.orgAMedia.id, s.orgBMedia.id])).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(assertOrgMedia(testDb, ctxA, [s.orgAMedia.id])).resolves.toBeUndefined();

    // Database trigger on _MediaToPost must reject cross-org link even if service guard were bypassed.
    await expect(
      testDb.post.update({
        where: { id: s.orgAPost.id },
        data: { media: { connect: { id: s.orgBMedia.id } } },
      }),
    ).rejects.toThrow(/Cross-organization media attachment/i);

    // Same-org media attachment succeeds.
    const updated = await testDb.post.update({
      where: { id: s.orgAPost.id },
      data: { media: { connect: { id: s.orgAMedia.id } } },
      include: { media: true },
    });
    expect(updated.media.map((m) => m.id)).toEqual([s.orgAMedia.id]);
  });

  it("9. Removed member loses access on subsequent requests and fails assertOrgMember", async () => {
    const s = await seedTenants();
    actAs(s.userC.id, s.orgB.id);

    expect((await requireTenantContext()).organizationId).toBe(s.orgB.id);
    expect(await assertOrgMember(testDb, s.orgB.id, s.userC.id)).toBe("VIEWER");

    await testDb.organizationMember.delete({
      where: { organizationId_userId: { organizationId: s.orgB.id, userId: s.userC.id } },
    });

    expect(await getMembershipRole(testDb, s.userC.id, s.orgB.id)).toBeNull();
    await expect(assertOrgMember(testDb, s.orgB.id, s.userC.id)).rejects.toBeInstanceOf(TenantForbiddenError);
    await expect(requireOrganizationAccess(s.orgB.id)).rejects.toBeInstanceOf(TenantNotFoundError);

    // Stale cookie pointing to removed Org B falls back safely to Org A.
    const ctxAfterRemoval = await requireTenantContext();
    expect(ctxAfterRemoval.organizationId).toBe(s.orgA.id);
    expect(ctxAfterRemoval.memberships.map((m) => m.organization.id)).toEqual([s.orgA.id]);
  });

  it("10. Dual-membership user accesses both orgs, strictly one verified active context at a time", async () => {
    const s = await seedTenants();

    // Active context: Org A (EDITOR)
    actAs(s.userC.id, s.orgA.id);
    const ctxA = await requireTenantContext();
    expect(ctxA.organizationId).toBe(s.orgA.id);
    expect(ctxA.role).toBe("EDITOR");
    expect(can(ctxA.role, "post:write")).toBe(true);
    const postsA = await testDb.post.findMany({ where: scopeByOrg(ctxA) });
    expect(postsA.map((p) => p.id)).toEqual([s.orgAPost.id]);

    // Active context: Org B (VIEWER)
    actAs(s.userC.id, s.orgB.id);
    const ctxB = await requireTenantContext();
    expect(ctxB.organizationId).toBe(s.orgB.id);
    expect(ctxB.role).toBe("VIEWER");
    expect(can(ctxB.role, "post:write")).toBe(false);
    const postsB = await testDb.post.findMany({ where: scopeByOrg(ctxB) });
    expect(postsB.map((p) => p.id)).toEqual([s.orgBPost.id]);
  });

  it("11. Composite DB foreign keys reject cross-org Approval->Post, PostTarget->Post, and AnalyticsSnapshot->SocialAccount", async () => {
    const s = await seedTenants();

    await expect(
      testDb.approval.create({
        data: {
          organizationId: s.orgA.id,
          postId: s.orgBPost.id,
          requestedById: s.userA.id,
        },
      }),
    ).rejects.toThrow();

    await expect(
      testDb.postTarget.create({
        data: {
          organizationId: s.orgA.id,
          postId: s.orgBPost.id,
          socialAccountId: s.orgAAccount.id,
        },
      }),
    ).rejects.toThrow();

    await expect(
      testDb.analyticsSnapshot.create({
        data: {
          organizationId: s.orgA.id,
          socialAccountId: s.orgBAccount.id,
          date: new Date("2026-12-02T00:00:00.000Z"),
          followers: 99,
        },
      }),
    ).rejects.toThrow();
  });
});
