import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  createDraftPost,
  deleteDraftPost,
  getWorkspacePostById,
  getWorkspacePostSummary,
  IneligibleSocialAccountError,
  listEligibleSocialAccounts,
  listWorkspacePosts,
  PlatformContentValidationError,
  PostNotEditableError,
  updateDraftPost,
} from "@/services/posts/post-service";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;

async function seedFixture() {
  const [ownerA, adminA, editorA, viewerA, ownerB] = await Promise.all([
    testDb.user.create({ data: { email: "owner-a@posts.test", name: "Owner A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "admin-a@posts.test", name: "Admin A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "editor-a@posts.test", name: "Editor A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "viewer-a@posts.test", name: "Viewer A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "owner-b@posts.test", name: "Owner B", passwordHash: "x" } }),
  ]);

  const orgA = await testDb.organization.create({
    data: {
      name: "Posts Org A",
      slug: "posts-org-a",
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
      name: "Posts Org B",
      slug: "posts-org-b",
      members: { create: [{ userId: ownerB.id, role: "OWNER" }] },
    },
  });

  const fbAccountA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "fb-page-a",
      displayName: "Org A Facebook",
      status: "ACTIVE",
      lastVerifiedAt: new Date(),
      accessTokenEnc: "secret-enc-never-leak",
    },
  });

  const igAccountA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "INSTAGRAM",
      mode: "LIVE",
      platformAccountId: "ig-biz-a",
      displayName: "Org A Instagram",
      status: "ACTIVE",
      lastVerifiedAt: new Date(),
    },
  });

  const demoAccountA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "LINKEDIN",
      mode: "DEMO",
      platformAccountId: "demo-li-a",
      displayName: "Org A Demo",
      status: "ACTIVE",
    },
  });

  const revokedAccountA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "fb-revoked-a",
      displayName: "Org A Revoked",
      status: "REVOKED",
      lastVerifiedAt: new Date(),
    },
  });

  const fbAccountB = await testDb.socialAccount.create({
    data: {
      organizationId: orgB.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "fb-page-b",
      displayName: "Org B Facebook",
      status: "ACTIVE",
      lastVerifiedAt: new Date(),
    },
  });

  const mediaA = await testDb.media.create({
    data: {
      organizationId: orgA.id,
      uploadedById: ownerA.id,
      publicId: "local:posts-a/img-a",
      url: "/api/media/media-a/file",
      type: "IMAGE",
      mimeType: "image/png",
      bytes: 1200,
      width: 64,
      height: 64,
      name: "img-a.png",
    },
  });

  const mediaB = await testDb.media.create({
    data: {
      organizationId: orgB.id,
      uploadedById: ownerB.id,
      publicId: "local:posts-b/img-b",
      url: "/api/media/media-b/file",
      type: "IMAGE",
      mimeType: "image/png",
      bytes: 1400,
      name: "img-b.png",
    },
  });

  return {
    orgA,
    orgB,
    ownerA: { userId: ownerA.id, organizationId: orgA.id, role: "OWNER" as const },
    adminA: { userId: adminA.id, organizationId: orgA.id, role: "ADMIN" as const },
    editorA: { userId: editorA.id, organizationId: orgA.id, role: "EDITOR" as const },
    viewerA: { userId: viewerA.id, organizationId: orgA.id, role: "VIEWER" as const },
    ownerB: { userId: ownerB.id, organizationId: orgB.id, role: "OWNER" as const },
    fbAccountA,
    igAccountA,
    demoAccountA,
    revokedAccountA,
    fbAccountB,
    mediaA,
    mediaB,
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

describe("posts & content composer PostgreSQL integration (socialfusion_test)", () => {
  it("lists only verified active LIVE accounts without exposing token columns", async () => {
    const s = await seedFixture();
    const eligible = await listEligibleSocialAccounts(testDb, s.ownerA);
    expect(eligible.map((a) => a.id).sort()).toEqual([s.fbAccountA.id, s.igAccountA.id].sort());
    expect(eligible.every((a) => a.status === "ACTIVE" && typeof a.lastVerifiedAtIso === "string")).toBe(true);
    expect(JSON.stringify(eligible)).not.toContain("secret-enc-never-leak");
  });

  it("creates, filters, updates, and deletes drafts while keeping status DRAFT and scheduledAt null", async () => {
    const s = await seedFixture();
    const planned1 = "2026-12-30T10:30:00.000Z";
    const planned2 = "2026-12-31T14:00:00.000Z";

    const created = await createDraftPost(testDb, s.ownerA, {
      title: "Launch Teaser",
      content: "Exciting announcement coming soon!",
      socialAccountIds: [s.fbAccountA.id, s.igAccountA.id],
      targetOverrides: {
        [s.igAccountA.id]: "Instagram-specific caption",
        [s.fbAccountA.id]: "   ",
      },
      mediaIds: [s.mediaA.id],
      plannedFor: planned1,
    });

    expect(created.status).toBe("DRAFT");
    expect(created.plannedForIso).toBe(planned1);
    expect(created.targets).toHaveLength(2);
    expect(created.targets.find((t) => t.socialAccountId === s.igAccountA.id)?.contentOverride).toBe(
      "Instagram-specific caption",
    );
    expect(
      created.targets.find((t) => t.socialAccountId === s.fbAccountA.id)?.contentOverride,
    ).toBeNull();
    expect(created.approvals).toEqual([]);
    expect(created.media.map((m) => m.id)).toEqual([s.mediaA.id]);

    const rawCreated = await testDb.post.findUnique({ where: { id: created.id } });
    expect(rawCreated?.scheduledAt).toBeNull();

    // General workspace draft without targets is allowed.
    const general = await createDraftPost(testDb, s.editorA, {
      content: "General idea note",
      socialAccountIds: [],
      mediaIds: [],
      plannedFor: null,
    });
    expect(general.targets).toHaveLength(0);

    // Search & platform filter.
    expect((await listWorkspacePosts(testDb, s.viewerA, { q: "Teaser" })).map((p) => p.id)).toEqual([
      created.id,
    ]);
    expect(
      (await listWorkspacePosts(testDb, s.viewerA, { platform: "INSTAGRAM" })).map((p) => p.id),
    ).toEqual([created.id]);

    const summary = await getWorkspacePostSummary(testDb, s.ownerA);
    expect(summary).toEqual({
      totalCount: 2,
      draftCount: 2,
      pendingApprovalCount: 0,
      approvedCount: 0,
      rejectedCount: 0,
      publishedCount: 0,
      failedCount: 0,
      plannedCount: 1,
      withMediaCount: 1,
    });

    // Edit draft keeps status DRAFT and scheduledAt null.
    const updated = await updateDraftPost(testDb, s.adminA, created.id, {
      title: "Launch Teaser v2",
      content: "Updated caption text",
      socialAccountIds: [s.fbAccountA.id],
      mediaIds: [s.mediaA.id],
      plannedFor: planned2,
    });
    expect(updated.title).toBe("Launch Teaser v2");
    expect(updated.targets).toHaveLength(1);
    expect(updated.plannedForIso).toBe(planned2);
    expect(updated.status).toBe("DRAFT");

    // Delete eligible draft preserves attached Media Library asset.
    await deleteDraftPost(testDb, s.ownerA, created.id);
    await expect(getWorkspacePostById(testDb, s.ownerA, created.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    expect(await testDb.media.findUnique({ where: { id: s.mediaA.id } })).not.toBeNull();
  });

  it("enforces RBAC: editor edits only own drafts, cannot delete; viewer is read-only", async () => {
    const s = await seedFixture();
    const ownerDraft = await createDraftPost(testDb, s.ownerA, { content: "Owner draft" });
    const editorDraft = await createDraftPost(testDb, s.editorA, { content: "Editor draft" });

    // Editor can edit own draft.
    const edited = await updateDraftPost(testDb, s.editorA, editorDraft.id, {
      content: "Editor draft updated",
    });
    expect(edited.content).toBe("Editor draft updated");

    // Editor cannot edit owner's draft or delete drafts.
    await expect(
      updateDraftPost(testDb, s.editorA, ownerDraft.id, { content: "Tampered" }),
    ).rejects.toBeInstanceOf(TenantForbiddenError);
    await expect(deleteDraftPost(testDb, s.editorA, editorDraft.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );

    // Viewer cannot create, edit, or delete.
    await expect(createDraftPost(testDb, s.viewerA, { content: "Nope" })).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(
      updateDraftPost(testDb, s.viewerA, editorDraft.id, { content: "Nope" }),
    ).rejects.toBeInstanceOf(TenantForbiddenError);
    await expect(deleteDraftPost(testDb, s.viewerA, editorDraft.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
  });

  it("blocks non-draft edits/deletes, ineligible accounts, and all cross-tenant references", async () => {
    const s = await seedFixture();

    // PENDING_APPROVAL posts cannot be edited or deleted directly.
    const pendingPost = await testDb.post.create({
      data: {
        organizationId: s.orgA.id,
        authorId: s.ownerA.userId,
        content: "Waiting for review",
        status: "PENDING_APPROVAL",
      },
    });
    await expect(
      updateDraftPost(testDb, s.ownerA, pendingPost.id, { content: "Changed" }),
    ).rejects.toBeInstanceOf(PostNotEditableError);
    await expect(deleteDraftPost(testDb, s.ownerA, pendingPost.id)).rejects.toBeInstanceOf(
      PostNotEditableError,
    );

    // APPROVED posts cannot be directly deleted, and editing resets status to DRAFT.
    const approvedPost = await testDb.post.create({
      data: {
        organizationId: s.orgA.id,
        authorId: s.ownerA.userId,
        content: "Already approved",
        status: "APPROVED",
      },
    });
    await expect(deleteDraftPost(testDb, s.ownerA, approvedPost.id)).rejects.toBeInstanceOf(
      PostNotEditableError,
    );
    const resetDraft = await updateDraftPost(testDb, s.ownerA, approvedPost.id, {
      content: "Materially revised",
    });
    expect(resetDraft.status).toBe("DRAFT");
    expect(resetDraft.content).toBe("Materially revised");

    // DEMO or REVOKED accounts rejected.
    await expect(
      createDraftPost(testDb, s.ownerA, {
        content: "Bad account",
        socialAccountIds: [s.demoAccountA.id],
      }),
    ).rejects.toBeInstanceOf(IneligibleSocialAccountError);
    await expect(
      createDraftPost(testDb, s.ownerA, {
        content: "Revoked account",
        socialAccountIds: [s.revokedAccountA.id],
      }),
    ).rejects.toBeInstanceOf(IneligibleSocialAccountError);

    // Cross-tenant account & media attachments rejected.
    await expect(
      createDraftPost(testDb, s.ownerA, {
        content: "Cross org account",
        socialAccountIds: [s.fbAccountB.id],
      }),
    ).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(
      createDraftPost(testDb, s.ownerA, {
        content: "Cross org media",
        mediaIds: [s.mediaB.id],
      }),
    ).rejects.toBeInstanceOf(TenantNotFoundError);

    // Cross-tenant post read/edit/delete blocked.
    const orgBPost = await createDraftPost(testDb, s.ownerB, { content: "Org B secret" });
    expect(
      (await listWorkspacePosts(testDb, s.ownerA)).map((p) => p.id),
    ).not.toContain(orgBPost.id);
    await expect(getWorkspacePostById(testDb, s.ownerA, orgBPost.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(
      updateDraftPost(testDb, s.ownerA, orgBPost.id, { content: "Tampered" }),
    ).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(deleteDraftPost(testDb, s.ownerA, orgBPost.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
  });

  it("enforces Instagram 2,200-character limit on effective caption and allows short override", async () => {
    const s = await seedFixture();
    const tooLong = "x".repeat(2201);

    await expect(
      createDraftPost(testDb, s.ownerA, {
        content: tooLong,
        socialAccountIds: [s.igAccountA.id],
      }),
    ).rejects.toBeInstanceOf(PlatformContentValidationError);

    const rescued = await createDraftPost(testDb, s.ownerA, {
      content: tooLong,
      socialAccountIds: [s.fbAccountA.id, s.igAccountA.id],
      targetOverrides: {
        [s.igAccountA.id]: "Concise Instagram caption",
      },
    });
    expect(rescued.targets.find((t) => t.socialAccountId === s.igAccountA.id)?.contentOverride).toBe(
      "Concise Instagram caption",
    );

    await expect(
      updateDraftPost(testDb, s.ownerA, rescued.id, {
        content: tooLong,
        socialAccountIds: [s.igAccountA.id],
        targetOverrides: {
          [s.igAccountA.id]: "y".repeat(2201),
        },
      }),
    ).rejects.toBeInstanceOf(PlatformContentValidationError);
  });
});
