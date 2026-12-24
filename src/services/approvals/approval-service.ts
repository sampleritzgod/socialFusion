import "server-only";
import { ApprovalDecision, PostStatus } from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import { can } from "@/lib/permissions";
import { validatePostForTargets } from "@/lib/platform-validation";
import {
  assertOrgMember,
  assertTenantRecord,
  scopeByOrg,
  scopeRecordByOrg,
  TenantForbiddenError,
  type TenantContext,
} from "@/lib/tenant";
import { approvePostSchema, rejectPostSchema } from "@/schemas/approval";
import type { PostItemDTO } from "@/schemas/post";
import {
  PlatformContentValidationError,
  POST_SELECT,
  serializePostItem,
} from "@/services/posts/post-service";

// Allow remote pooled PostgreSQL (e.g. Neon) sufficient RTT headroom inside atomic transactions.
const TX_OPTIONS = { maxWait: 10000, timeout: 15000 };

export class InvalidApprovalTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidApprovalTransitionError";
  }
}

const SUBMITTABLE_STATUSES: readonly PostStatus[] = [PostStatus.DRAFT, PostStatus.REJECTED];

/**
 * Submits a DRAFT or REJECTED post for workspace approval (`PENDING_APPROVAL`).
 * Owners and Admins may submit any eligible post; Editors may submit only their own.
 * Always creates a fresh PENDING Approval row so prior decision history is preserved.
 */
export async function submitPostForApproval(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:write")) {
    throw new TenantForbiddenError(
      "You do not have permission to submit posts for approval in this workspace.",
    );
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const updated = await db.$transaction(async (tx) => {
    const existing = assertTenantRecord(
      await tx.post.findFirst({
        where: scopeRecordByOrg(ctx, postId),
        select: {
          id: true,
          authorId: true,
          status: true,
          content: true,
          targets: {
            select: {
              socialAccountId: true,
              contentOverride: true,
              socialAccount: { select: { platform: true, displayName: true } },
            },
          },
          media: {
            select: { id: true, name: true, type: true, mimeType: true },
          },
        },
      }),
      "Post",
    );

    if (!can(ctx.role, "post:manage") && existing.authorId !== ctx.userId) {
      throw new TenantForbiddenError("You can only submit posts you created for approval.");
    }

    if (!SUBMITTABLE_STATUSES.includes(existing.status)) {
      throw new InvalidApprovalTransitionError(
        "Only draft or rejected posts can be submitted for approval.",
      );
    }

    if (existing.targets.length > 0) {
      const issues = validatePostForTargets({
        content: existing.content,
        targets: existing.targets.map((target) => ({
          socialAccountId: target.socialAccountId,
          platform: target.socialAccount.platform,
          displayName: target.socialAccount.displayName,
          contentOverride: target.contentOverride,
        })),
        media: existing.media,
      });
      const errors = issues.filter((issue) => issue.severity === "error");
      if (errors.length > 0) {
        throw new PlatformContentValidationError(errors);
      }
    }

    const guarded = await tx.post.updateMany({
      where: scopeByOrg(ctx, { id: existing.id, status: existing.status }),
      data: { status: PostStatus.PENDING_APPROVAL },
    });
    if (guarded.count !== 1) {
      throw new InvalidApprovalTransitionError(
        "Post status changed before submission completed. Refresh and try again.",
      );
    }

    await tx.approval.create({
      data: {
        organizationId: ctx.organizationId,
        postId: existing.id,
        requestedById: ctx.userId,
        decision: ApprovalDecision.PENDING,
      },
    });

    return tx.post.findUniqueOrThrow({
      where: { organizationId_id: { organizationId: ctx.organizationId, id: existing.id } },
      select: POST_SELECT,
    });
  }, TX_OPTIONS);

  return serializePostItem(updated);
}

/**
 * Withdraws a PENDING_APPROVAL post back to DRAFT so it can be edited.
 * Deletes only undecided PENDING Approval rows; historical APPROVED/REJECTED rows are kept.
 */
export async function withdrawPostFromApproval(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:write")) {
    throw new TenantForbiddenError(
      "You do not have permission to withdraw posts in this workspace.",
    );
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const updated = await db.$transaction(async (tx) => {
    const existing = assertTenantRecord(
      await tx.post.findFirst({
        where: scopeRecordByOrg(ctx, postId),
        select: { id: true, authorId: true, status: true },
      }),
      "Post",
    );

    if (!can(ctx.role, "post:manage") && existing.authorId !== ctx.userId) {
      throw new TenantForbiddenError("You can only withdraw posts you created.");
    }

    if (existing.status !== PostStatus.PENDING_APPROVAL) {
      throw new InvalidApprovalTransitionError(
        "Only posts pending approval can be withdrawn to draft.",
      );
    }

    const guarded = await tx.post.updateMany({
      where: scopeByOrg(ctx, { id: existing.id, status: PostStatus.PENDING_APPROVAL }),
      data: { status: PostStatus.DRAFT },
    });
    if (guarded.count !== 1) {
      throw new InvalidApprovalTransitionError(
        "Post status changed before withdrawal completed. Refresh and try again.",
      );
    }

    await tx.approval.deleteMany({
      where: scopeByOrg(ctx, {
        postId: existing.id,
        decision: ApprovalDecision.PENDING,
      }),
    });

    return tx.post.findUniqueOrThrow({
      where: { organizationId_id: { organizationId: ctx.organizationId, id: existing.id } },
      select: POST_SELECT,
    });
  }, TX_OPTIONS);

  return serializePostItem(updated);
}

/**
 * Approves a PENDING_APPROVAL post (`APPROVED`). Only Owners and Admins hold `post:approve`.
 * Updates the active PENDING Approval record (or records a decision if none exists).
 */
export async function approveSubmittedPost(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
  rawInput: unknown = {},
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:approve")) {
    throw new TenantForbiddenError("Only workspace Owners and Admins can approve posts.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const parsed = approvePostSchema.parse(rawInput ?? {});
  const decidedAt = new Date();

  const updated = await db.$transaction(async (tx) => {
    const existing = assertTenantRecord(
      await tx.post.findFirst({
        where: scopeRecordByOrg(ctx, postId),
        select: { id: true, authorId: true, status: true },
      }),
      "Post",
    );

    if (existing.status !== PostStatus.PENDING_APPROVAL) {
      throw new InvalidApprovalTransitionError("Only posts pending approval can be approved.");
    }

    const guarded = await tx.post.updateMany({
      where: scopeByOrg(ctx, { id: existing.id, status: PostStatus.PENDING_APPROVAL }),
      data: {
        status: PostStatus.APPROVED,
        scheduledAt: null,
      },
    });
    if (guarded.count !== 1) {
      throw new InvalidApprovalTransitionError(
        "Post status changed before approval completed. Refresh and try again.",
      );
    }

    const resolved = await tx.approval.updateMany({
      where: scopeByOrg(ctx, {
        postId: existing.id,
        decision: ApprovalDecision.PENDING,
      }),
      data: {
        reviewerId: ctx.userId,
        decision: ApprovalDecision.APPROVED,
        comment: parsed.comment,
        decidedAt,
      },
    });

    if (resolved.count === 0) {
      await tx.approval.create({
        data: {
          organizationId: ctx.organizationId,
          postId: existing.id,
          requestedById: existing.authorId,
          reviewerId: ctx.userId,
          decision: ApprovalDecision.APPROVED,
          comment: parsed.comment,
          decidedAt,
        },
      });
    }

    return tx.post.findUniqueOrThrow({
      where: { organizationId_id: { organizationId: ctx.organizationId, id: existing.id } },
      select: POST_SELECT,
    });
  }, TX_OPTIONS);

  return serializePostItem(updated);
}

/**
 * Rejects a PENDING_APPROVAL post (`REJECTED`) with a required reason comment.
 * Only Owners and Admins hold `post:approve`.
 */
export async function rejectSubmittedPost(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
  rawInput: unknown,
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:approve")) {
    throw new TenantForbiddenError("Only workspace Owners and Admins can reject posts.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const parsed = rejectPostSchema.parse(rawInput);
  const decidedAt = new Date();

  const updated = await db.$transaction(async (tx) => {
    const existing = assertTenantRecord(
      await tx.post.findFirst({
        where: scopeRecordByOrg(ctx, postId),
        select: { id: true, authorId: true, status: true },
      }),
      "Post",
    );

    if (existing.status !== PostStatus.PENDING_APPROVAL) {
      throw new InvalidApprovalTransitionError("Only posts pending approval can be rejected.");
    }

    const guarded = await tx.post.updateMany({
      where: scopeByOrg(ctx, { id: existing.id, status: PostStatus.PENDING_APPROVAL }),
      data: {
        status: PostStatus.REJECTED,
        scheduledAt: null,
      },
    });
    if (guarded.count !== 1) {
      throw new InvalidApprovalTransitionError(
        "Post status changed before rejection completed. Refresh and try again.",
      );
    }

    const resolved = await tx.approval.updateMany({
      where: scopeByOrg(ctx, {
        postId: existing.id,
        decision: ApprovalDecision.PENDING,
      }),
      data: {
        reviewerId: ctx.userId,
        decision: ApprovalDecision.REJECTED,
        comment: parsed.comment,
        decidedAt,
      },
    });

    if (resolved.count === 0) {
      await tx.approval.create({
        data: {
          organizationId: ctx.organizationId,
          postId: existing.id,
          requestedById: existing.authorId,
          reviewerId: ctx.userId,
          decision: ApprovalDecision.REJECTED,
          comment: parsed.comment,
          decidedAt,
        },
      });
    }

    return tx.post.findUniqueOrThrow({
      where: { organizationId_id: { organizationId: ctx.organizationId, id: existing.id } },
      select: POST_SELECT,
    });
  }, TX_OPTIONS);

  return serializePostItem(updated);
}
