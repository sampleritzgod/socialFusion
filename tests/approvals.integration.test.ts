import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  approveSubmittedPost,
  InvalidApprovalTransitionError,
  rejectSubmittedPost,
  submitPostForApproval,
  withdrawPostFromApproval,
} from "@/services/approvals/approval-service";
import {
  createDraftPost,
  deleteDraftPost,
  getWorkspacePostSummary,
  PlatformContentValidationError,
  PostNotEditableError,
  updateDraftPost,
} from "@/services/posts/post-service";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;

async function seedFixture() {
  const [ownerA, adminA, editorA, viewerA, ownerB] = await Promise.all([
    testDb.user.create({ data: { email: "owner-a@appr.test", name: "Owner A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "admin-a@appr.test", name: "Admin A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "editor-a@appr.test", name: "Editor A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "viewer-a@appr.test", name: "Viewer A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "owner-b@appr.test", name: "Owner B", passwordHash: "x" } }),
  ]);

  const orgA = await testDb.organization.create({
    data: {
      name: "Approvals Org A",
      slug: "approvals-org-a",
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
      name: "Approvals Org B",
      slug: "approvals-org-b",
      members: { create: [{ userId: ownerB.id, role: "OWNER" }] },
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

describe("approval workflow PostgreSQL integration (socialfusion_test)", () => {
  it("runs full submit -> reject (reason required) -> edit -> resubmit -> approve lifecycle while preserving history", async () => {
    const s = await seedFixture();

    const draft = await createDraftPost(testDb, s.editorA, {
      title: "Q1 Campaign",
      content: "Initial campaign copy",
      plannedFor: "2026-12-30T10:00:00.000Z",
    });

    // Editor submits own draft.
    const pending1 = await submitPostForApproval(testDb, s.editorA, draft.id);
    expect(pending1.status).toBe("PENDING_APPROVAL");
    expect(pending1.approvals).toHaveLength(1);
    expect(pending1.approvals[0].decision).toBe("PENDING");

    // While pending, direct edit/delete and duplicate submit are rejected.
    await expect(
      updateDraftPost(testDb, s.editorA, draft.id, { content: "Sneaky edit" }),
    ).rejects.toBeInstanceOf(PostNotEditableError);
    await expect(submitPostForApproval(testDb, s.editorA, draft.id)).rejects.toBeInstanceOf(
      InvalidApprovalTransitionError,
    );

    // Reject requires a reason.
    await expect(
      rejectSubmittedPost(testDb, s.adminA, draft.id, { comment: " " }),
    ).rejects.toBeInstanceOf(ZodError);

    // Admin rejects with reason.
    const rejected = await rejectSubmittedPost(testDb, s.adminA, draft.id, {
      comment: "Please clarify the launch date.",
    });
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.approvals).toHaveLength(1);
    expect(rejected.approvals[0].decision).toBe("REJECTED");
    expect(rejected.approvals[0].comment).toBe("Please clarify the launch date.");
    expect(rejected.approvals[0].decidedAtIso).not.toBeNull();

    // Editor edits rejected post -> resets to DRAFT, preserving prior REJECTED history.
    const revised = await updateDraftPost(testDb, s.editorA, draft.id, {
      title: "Q1 Campaign v2",
      content: "Launches January 15 — save the date!",
      plannedFor: "2026-12-30T10:00:00.000Z",
    });
    expect(revised.status).toBe("DRAFT");
    expect(revised.approvals).toHaveLength(1);
    expect(revised.approvals[0].decision).toBe("REJECTED");

    // Resubmit -> withdraw deletes only undecided PENDING row, keeps prior REJECTED history.
    const pending2 = await submitPostForApproval(testDb, s.editorA, draft.id);
    expect(pending2.approvals).toHaveLength(2);
    const withdrawn = await withdrawPostFromApproval(testDb, s.editorA, draft.id);
    expect(withdrawn.status).toBe("DRAFT");
    expect(withdrawn.approvals).toHaveLength(1);
    expect(withdrawn.approvals[0].decision).toBe("REJECTED");

    // Resubmit -> Owner approves.
    await submitPostForApproval(testDb, s.editorA, draft.id);
    const approved = await approveSubmittedPost(testDb, s.ownerA, draft.id, {
      comment: "Approved for planning.",
    });
    expect(approved.status).toBe("APPROVED");
    expect(approved.approvals).toHaveLength(2);
    expect(approved.approvals[0].decision).toBe("APPROVED");
    expect(approved.approvals[1].decision).toBe("REJECTED");

    // Summary reflects approved count accurately.
    expect(await getWorkspacePostSummary(testDb, s.ownerA)).toMatchObject({
      totalCount: 1,
      draftCount: 0,
      pendingApprovalCount: 0,
      approvedCount: 1,
      rejectedCount: 0,
    });

    // Material edit on APPROVED post resets status back to DRAFT while keeping history.
    const resetAfterEdit = await updateDraftPost(testDb, s.ownerA, draft.id, {
      title: "Q1 Campaign v3",
      content: "Changed copy requires re-approval.",
    });
    expect(resetAfterEdit.status).toBe("DRAFT");
    expect(resetAfterEdit.approvals).toHaveLength(2);

    // Owner can delete a REJECTED post directly, but not APPROVED or PENDING_APPROVAL.
    await submitPostForApproval(testDb, s.ownerA, draft.id);
    await rejectSubmittedPost(testDb, s.ownerA, draft.id, { comment: "Scrapping this angle." });
    await deleteDraftPost(testDb, s.ownerA, draft.id);
    expect(await testDb.post.findUnique({ where: { id: draft.id } })).toBeNull();
  });

  it("enforces RBAC and strict cross-tenant isolation across approval transitions", async () => {
    const s = await seedFixture();
    const ownerDraft = await createDraftPost(testDb, s.ownerA, { content: "Owner draft" });
    const editorDraft = await createDraftPost(testDb, s.editorA, { content: "Editor draft" });
    const orgBDraft = await createDraftPost(testDb, s.ownerB, { content: "Org B draft" });

    // Editor cannot submit another user's draft; Viewer cannot submit at all.
    await expect(submitPostForApproval(testDb, s.editorA, ownerDraft.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(submitPostForApproval(testDb, s.viewerA, editorDraft.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );

    // Submit editor's draft, then verify Editor & Viewer cannot approve or reject.
    await submitPostForApproval(testDb, s.editorA, editorDraft.id);
    await expect(approveSubmittedPost(testDb, s.editorA, editorDraft.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(
      rejectSubmittedPost(testDb, s.editorA, editorDraft.id, { comment: "Nope" }),
    ).rejects.toBeInstanceOf(TenantForbiddenError);
    await expect(approveSubmittedPost(testDb, s.viewerA, editorDraft.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );

    // Cross-tenant approve/reject/submit/withdraw all throw TenantNotFoundError.
    await submitPostForApproval(testDb, s.ownerB, orgBDraft.id);
    await expect(approveSubmittedPost(testDb, s.ownerA, orgBDraft.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(
      rejectSubmittedPost(testDb, s.ownerA, orgBDraft.id, { comment: "Foreign" }),
    ).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(withdrawPostFromApproval(testDb, s.ownerA, orgBDraft.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(submitPostForApproval(testDb, s.ownerB, editorDraft.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
  });

  it("prevents double approval, cancelled-post conflicts, and invalid state transitions", async () => {
    const s = await seedFixture();

    const draft = await createDraftPost(testDb, s.editorA, { content: "Draft content" });

    // Invalid transitions from DRAFT.
    await expect(approveSubmittedPost(testDb, s.ownerA, draft.id)).rejects.toBeInstanceOf(
      InvalidApprovalTransitionError,
    );
    await expect(
      rejectSubmittedPost(testDb, s.ownerA, draft.id, { comment: "Not submitted yet" }),
    ).rejects.toBeInstanceOf(InvalidApprovalTransitionError);
    await expect(withdrawPostFromApproval(testDb, s.editorA, draft.id)).rejects.toBeInstanceOf(
      InvalidApprovalTransitionError,
    );

    // Submit & approve once, then verify double approval & re-submit are blocked.
    await submitPostForApproval(testDb, s.editorA, draft.id);
    const approved = await approveSubmittedPost(testDb, s.ownerA, draft.id, {
      comment: "First approval",
    });
    expect(approved.approvals).toHaveLength(1);
    expect((await testDb.post.findUnique({ where: { id: draft.id } }))?.scheduledAt).toBeNull();

    await expect(approveSubmittedPost(testDb, s.adminA, draft.id)).rejects.toBeInstanceOf(
      InvalidApprovalTransitionError,
    );
    await expect(submitPostForApproval(testDb, s.ownerA, draft.id)).rejects.toBeInstanceOf(
      InvalidApprovalTransitionError,
    );
    expect(await testDb.approval.count({ where: { postId: draft.id } })).toBe(1);

    // CANCELLED post cannot be submitted, approved, or rejected.
    const cancelled = await testDb.post.create({
      data: {
        organizationId: s.orgA.id,
        authorId: s.editorA.userId,
        content: "Cancelled campaign",
        status: "CANCELLED",
      },
    });
    await expect(submitPostForApproval(testDb, s.ownerA, cancelled.id)).rejects.toBeInstanceOf(
      InvalidApprovalTransitionError,
    );
    await expect(approveSubmittedPost(testDb, s.ownerA, cancelled.id)).rejects.toBeInstanceOf(
      InvalidApprovalTransitionError,
    );
    await expect(
      rejectSubmittedPost(testDb, s.ownerA, cancelled.id, { comment: "Cannot reject cancelled" }),
    ).rejects.toBeInstanceOf(InvalidApprovalTransitionError);
  });

  it("ignores forged reviewerId/organizationId payloads and blocks invalid platform targets on submit", async () => {
    const s = await seedFixture();

    const draft = await createDraftPost(testDb, s.editorA, { content: "For review" });
    await submitPostForApproval(testDb, s.editorA, draft.id);

    const approved = await approveSubmittedPost(testDb, s.adminA, draft.id, {
      comment: "Verified",
      reviewerId: s.ownerB.userId,
      organizationId: s.orgB.id,
    });
    expect(approved.approvals[0]?.reviewerId).toBe(s.adminA.userId);
    const persisted = await testDb.approval.findFirstOrThrow({ where: { postId: draft.id } });
    expect(persisted.organizationId).toBe(s.orgA.id);
    expect(persisted.reviewerId).toBe(s.adminA.userId);

    // Draft with an X target whose effective caption exceeds 280 chars cannot be submitted.
    const xAccount = await testDb.socialAccount.create({
      data: {
        organizationId: s.orgA.id,
        platform: "X",
        mode: "LIVE",
        platformAccountId: "x-acct-a",
        displayName: "Org A X",
        status: "ACTIVE",
        lastVerifiedAt: new Date(),
      },
    });
    const overLimitPost = await testDb.post.create({
      data: {
        organizationId: s.orgA.id,
        authorId: s.editorA.userId,
        content: "x".repeat(281),
        status: "DRAFT",
      },
    });
    await testDb.postTarget.create({
      data: {
        organizationId: s.orgA.id,
        postId: overLimitPost.id,
        socialAccountId: xAccount.id,
        status: "QUEUED",
      },
    });
    await expect(
      submitPostForApproval(testDb, s.editorA, overLimitPost.id),
    ).rejects.toBeInstanceOf(PlatformContentValidationError);
    expect((await testDb.post.findUnique({ where: { id: overLimitPost.id } }))?.status).toBe(
      "DRAFT",
    );
  });

  it("rolls back post status atomically if approval creation fails inside the transaction", async () => {
    const s = await seedFixture();
    const draft = await createDraftPost(testDb, s.editorA, { content: "Atomic test" });

    // Force an error after the guarded status update inside $transaction.
    const realTransaction = testDb.$transaction.bind(testDb);
    const proxyDb = new Proxy(testDb, {
      get(target, prop, receiver) {
        if (prop === "$transaction") {
          return async (
            fn: (tx: typeof testDb) => Promise<unknown>,
            opts?: Parameters<typeof testDb.$transaction>[1],
          ) => {
            return realTransaction(async (tx) => {
              const failingTx = new Proxy(tx, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp === "approval") {
                    return {
                      create: async () => {
                        throw new Error("Simulated approval insert failure");
                      },
                    };
                  }
                  return Reflect.get(txTarget, txProp, txReceiver);
                },
              });
              return fn(failingTx as typeof testDb);
            }, opts);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    await expect(submitPostForApproval(proxyDb, s.editorA, draft.id)).rejects.toThrow(
      "Simulated approval insert failure",
    );

    // Post must remain DRAFT with zero Approval rows persisted.
    expect((await testDb.post.findUnique({ where: { id: draft.id } }))?.status).toBe("DRAFT");
    expect(await testDb.approval.count({ where: { postId: draft.id } })).toBe(0);
  });
});
