import "server-only";
import {
  ConnectionMode,
  PostStatus,
  PostTargetStatus,
  SocialAccountStatus,
} from "@/generated/prisma/enums";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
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
  type TenantContext,
} from "@/lib/tenant";
import type { SupportedPlatform } from "@/config/platforms";
import {
  validatePostForTargets,
  type PlatformValidationIssue,
} from "@/lib/platform-validation";
import {
  createDraftPostSchema,
  updateDraftPostSchema,
  type EligibleSocialAccountDTO,
  type PostItemDTO,
  type PostSummaryDTO,
} from "@/schemas/post";
import { MEDIA_SELECT, serializeMediaItem } from "@/services/media/media-service";
import { getPlatformIntegration } from "@/services/platforms/registry";

type Db = PrismaClient | Prisma.TransactionClient;

export class PostNotEditableError extends Error {
  constructor(message = "Only draft, approved, or rejected posts can be edited.") {
    super(message);
    this.name = "PostNotEditableError";
  }
}

export class IneligibleSocialAccountError extends Error {
  constructor(
    message = "One or more selected social accounts are not verified and active. Reconnect them in Social Accounts first.",
  ) {
    super(message);
    this.name = "IneligibleSocialAccountError";
  }
}

export class PlatformContentValidationError extends Error {
  readonly issues: PlatformValidationIssue[];

  constructor(issues: PlatformValidationIssue[]) {
    super(issues[0]?.message ?? "Post content violates selected platform constraints.");
    this.name = "PlatformContentValidationError";
    this.issues = issues;
  }
}

export const POST_SELECT = {
  id: true,
  organizationId: true,
  authorId: true,
  title: true,
  content: true,
  status: true,
  plannedFor: true,
  scheduledAt: true,
  createdAt: true,
  updatedAt: true,
  author: {
    select: { id: true, name: true, email: true },
  },
  targets: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      socialAccountId: true,
      contentOverride: true,
      status: true,
      platformPostId: true,
      platformPostUrl: true,
      publishedAt: true,
      errorMessage: true,
      attemptCount: true,
      socialAccount: {
        select: {
          id: true,
          platform: true,
          displayName: true,
          handle: true,
          status: true,
          scopes: true,
          pageTasks: true,
          accountType: true,
          tokenExpiresAt: true,
          lastVerifiedAt: true,
        },
      },
    },
  },
  media: {
    orderBy: { createdAt: "asc" },
    select: MEDIA_SELECT,
  },
  approvals: {
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      decision: true,
      comment: true,
      requestedById: true,
      reviewerId: true,
      createdAt: true,
      decidedAt: true,
      requestedBy: {
        select: { name: true, email: true },
      },
      reviewer: {
        select: { name: true, email: true },
      },
    },
  },
  publishAttempts: {
    orderBy: { startedAt: "desc" },
    take: 50,
    select: {
      id: true,
      postTargetId: true,
      attemptNumber: true,
      status: true,
      retryClass: true,
      providerErrorCode: true,
      errorMessage: true,
      platformPostId: true,
      platformPostUrl: true,
      dispatchedAt: true,
      startedAt: true,
      finishedAt: true,
    },
  },
} satisfies Prisma.PostSelect;

export type PostRecord = Prisma.PostGetPayload<{ select: typeof POST_SELECT }>;

export function serializePostItem(record: PostRecord): PostItemDTO {
  return {
    id: record.id,
    title: record.title,
    content: record.content,
    status: record.status,
    plannedForIso: record.plannedFor ? record.plannedFor.toISOString() : null,
    createdAtIso: record.createdAt.toISOString(),
    updatedAtIso: record.updatedAt.toISOString(),
    authorId: record.authorId,
    authorLabel: record.author.name ?? record.author.email,
    targets: record.targets.map((target) => {
      const integration = getPlatformIntegration(target.socialAccount.platform);
      const authEval = integration.evaluatePublishAuth({
        status: target.socialAccount.status,
        lastVerifiedAt: target.socialAccount.lastVerifiedAt,
        scopes: target.socialAccount.scopes,
        pageTasks: target.socialAccount.pageTasks,
        accountType: target.socialAccount.accountType,
        tokenExpiresAt: target.socialAccount.tokenExpiresAt,
      });

      return {
        id: target.id,
        socialAccountId: target.socialAccountId,
        platform: target.socialAccount.platform,
        displayName: target.socialAccount.displayName,
        handle: target.socialAccount.handle,
        contentOverride: target.contentOverride,
        accountStatus: target.socialAccount.status,
        status: target.status,
        platformPostId: target.platformPostId,
        platformPostUrl: target.platformPostUrl,
        publishedAtIso: target.publishedAt ? target.publishedAt.toISOString() : null,
        errorMessage: target.errorMessage,
        attemptCount: target.attemptCount,
        hasPublishPermission: authEval.ready,
        canPublishPlatform: integration.capabilities.publishImplemented,
        publishCapabilityState: authEval.state,
        publishCapabilityReason: authEval.reason,
        publishUpgradePath: authEval.upgradePath,
      };
    }),
    media: record.media.map(serializeMediaItem),
    approvals: record.approvals.map((approval) => ({
      id: approval.id,
      decision: approval.decision,
      comment: approval.comment,
      requestedById: approval.requestedById,
      requestedByLabel: approval.requestedBy.name ?? approval.requestedBy.email,
      reviewerId: approval.reviewerId,
      reviewerLabel: approval.reviewer
        ? (approval.reviewer.name ?? approval.reviewer.email)
        : null,
      createdAtIso: approval.createdAt.toISOString(),
      decidedAtIso: approval.decidedAt ? approval.decidedAt.toISOString() : null,
    })),
    attempts: record.publishAttempts.map((attempt) => ({
      id: attempt.id,
      postTargetId: attempt.postTargetId,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      retryClass: attempt.retryClass,
      providerErrorCode: attempt.providerErrorCode,
      errorMessage: attempt.errorMessage,
      platformPostId: attempt.platformPostId,
      platformPostUrl: attempt.platformPostUrl,
      dispatchedAtIso: attempt.dispatchedAt ? attempt.dispatchedAt.toISOString() : null,
      startedAtIso: attempt.startedAt.toISOString(),
      finishedAtIso: attempt.finishedAt ? attempt.finishedAt.toISOString() : null,
    })),
  };
}

/**
 * Returns only verified, active LIVE social accounts belonging to the current
 * workspace. Never selects encrypted token columns or secrets.
 */
export async function listEligibleSocialAccounts(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
): Promise<EligibleSocialAccountDTO[]> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const rows = await db.socialAccount.findMany({
    where: scopeByOrg(ctx, {
      mode: ConnectionMode.LIVE,
      status: SocialAccountStatus.ACTIVE,
      lastVerifiedAt: { not: null },
    }),
    select: {
      id: true,
      platform: true,
      displayName: true,
      handle: true,
      accountType: true,
      avatarUrl: true,
      status: true,
      scopes: true,
      pageTasks: true,
      tokenExpiresAt: true,
      lastVerifiedAt: true,
    },
    orderBy: [{ platform: "asc" }, { displayName: "asc" }],
  });
  return rows.map((row) => {
    const authEval = getPlatformIntegration(row.platform).evaluatePublishAuth({
      status: row.status,
      lastVerifiedAt: row.lastVerifiedAt,
      scopes: row.scopes,
      pageTasks: row.pageTasks,
      accountType: row.accountType,
      tokenExpiresAt: row.tokenExpiresAt,
    });
    return {
      id: row.id,
      platform: row.platform,
      displayName: row.displayName,
      handle: row.handle,
      accountType: row.accountType,
      avatarUrl: row.avatarUrl,
      status: row.status,
      lastVerifiedAtIso: row.lastVerifiedAt ? row.lastVerifiedAt.toISOString() : null,
      publishCapabilityState: authEval.state,
      publishCapabilityLabel: authEval.label,
    };
  });
}

async function assertEligibleLiveAccounts(
  db: Db,
  ctx: Pick<TenantContext, "organizationId">,
  socialAccountIds: readonly string[],
): Promise<void> {
  if (socialAccountIds.length === 0) return;
  await assertOrgSocialAccounts(db, ctx, socialAccountIds);

  const eligibleCount = await db.socialAccount.count({
    where: scopeByOrg(ctx, {
      id: { in: [...socialAccountIds] },
      mode: ConnectionMode.LIVE,
      status: SocialAccountStatus.ACTIVE,
      lastVerifiedAt: { not: null },
    }),
  });
  if (eligibleCount !== socialAccountIds.length) {
    throw new IneligibleSocialAccountError();
  }
}

async function assertPlatformContentValid(
  db: Db,
  ctx: Pick<TenantContext, "organizationId">,
  input: {
    content: string;
    socialAccountIds: readonly string[];
    targetOverrides: Readonly<Record<string, string | null>>;
    mediaIds: readonly string[];
  },
): Promise<void> {
  if (input.socialAccountIds.length === 0) return;

  const [accounts, media] = await Promise.all([
    db.socialAccount.findMany({
      where: scopeByOrg(ctx, { id: { in: [...input.socialAccountIds] } }),
      select: { id: true, platform: true, displayName: true },
    }),
    input.mediaIds.length > 0
      ? db.media.findMany({
          where: scopeByOrg(ctx, { id: { in: [...input.mediaIds] } }),
          select: { id: true, name: true, type: true, mimeType: true },
        })
      : Promise.resolve([]),
  ]);

  const issues = validatePostForTargets({
    content: input.content,
    targets: accounts.map((account) => ({
      socialAccountId: account.id,
      platform: account.platform,
      displayName: account.displayName,
      contentOverride: input.targetOverrides[account.id] ?? null,
    })),
    media,
  });

  const errors = issues.filter((issue) => issue.severity === "error");
  if (errors.length > 0) {
    throw new PlatformContentValidationError(errors);
  }
}

export async function listWorkspacePosts(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
  filters?: { q?: string; status?: "all" | PostStatus; platform?: "all" | SupportedPlatform },
): Promise<PostItemDTO[]> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }

  const extra: Prisma.PostWhereInput = {};
  if (filters?.status && filters.status !== "all") {
    extra.status = filters.status;
  }
  if (filters?.platform && filters.platform !== "all") {
    extra.targets = {
      some: {
        organizationId: ctx.organizationId,
        socialAccount: { platform: filters.platform },
      },
    };
  }
  const trimmedQ = filters?.q?.trim();
  if (trimmedQ) {
    extra.OR = [
      { title: { contains: trimmedQ, mode: "insensitive" } },
      { content: { contains: trimmedQ, mode: "insensitive" } },
    ];
  }

  const rows = await db.post.findMany({
    where: scopeByOrg(ctx, extra),
    select: POST_SELECT,
    orderBy: [{ updatedAt: "desc" }],
  });

  return rows.map(serializePostItem);
}

export async function getWorkspacePostSummary(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
): Promise<PostSummaryDTO> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const [
    totalCount,
    draftCount,
    pendingApprovalCount,
    approvedCount,
    rejectedCount,
    publishedCount,
    failedCount,
    plannedCount,
    withMediaCount,
  ] = await Promise.all([
    db.post.count({ where: scopeByOrg(ctx) }),
    db.post.count({ where: scopeByOrg(ctx, { status: PostStatus.DRAFT }) }),
    db.post.count({ where: scopeByOrg(ctx, { status: PostStatus.PENDING_APPROVAL }) }),
    db.post.count({ where: scopeByOrg(ctx, { status: PostStatus.APPROVED }) }),
    db.post.count({ where: scopeByOrg(ctx, { status: PostStatus.REJECTED }) }),
    db.post.count({ where: scopeByOrg(ctx, { status: PostStatus.PUBLISHED }) }),
    db.post.count({
      where: scopeByOrg(ctx, {
        status: { in: [PostStatus.FAILED, PostStatus.PARTIALLY_FAILED] },
      }),
    }),
    db.post.count({ where: scopeByOrg(ctx, { plannedFor: { not: null } }) }),
    db.post.count({ where: scopeByOrg(ctx, { media: { some: {} } }) }),
  ]);
  return {
    totalCount,
    draftCount,
    pendingApprovalCount,
    approvedCount,
    rejectedCount,
    publishedCount,
    failedCount,
    plannedCount,
    withMediaCount,
  };
}

export async function getWorkspacePostById(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
  postId: string,
): Promise<PostItemDTO> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const record = await db.post.findFirst({
    where: scopeRecordByOrg(ctx, postId),
    select: POST_SELECT,
  });
  return serializePostItem(assertTenantRecord(record, "Post"));
}

/**
 * Creates a workspace draft post (`status: DRAFT`, `scheduledAt: null`).
 * Never schedules or publishes content.
 */
export async function createDraftPost(
  db: PrismaClient,
  ctx: TenantContext,
  rawInput: unknown,
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:write")) {
    throw new TenantForbiddenError("You do not have permission to create drafts in this workspace.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const parsed = createDraftPostSchema.parse(rawInput);
  const plannedForDate = parsed.plannedFor ? new Date(parsed.plannedFor) : null;

  // Atomic transaction options allow remote pooled Postgres (e.g. Neon) enough RTT headroom.
  const TX_OPTIONS = { maxWait: 10000, timeout: 15000 };

  const created = await db.$transaction(async (tx) => {
    await assertEligibleLiveAccounts(tx, ctx, parsed.socialAccountIds);
    await assertOrgMedia(tx, ctx, parsed.mediaIds);
    await assertPlatformContentValid(tx, ctx, {
      content: parsed.content,
      socialAccountIds: parsed.socialAccountIds,
      targetOverrides: parsed.targetOverrides,
      mediaIds: parsed.mediaIds,
    });

    const post = await tx.post.create({
      data: {
        organizationId: ctx.organizationId,
        authorId: ctx.userId,
        title: parsed.title,
        content: parsed.content,
        status: PostStatus.DRAFT,
        plannedFor: plannedForDate,
        scheduledAt: null,
        media:
          parsed.mediaIds.length > 0
            ? { connect: parsed.mediaIds.map((id) => ({ id })) }
            : undefined,
      },
      select: { id: true },
    });

    if (parsed.socialAccountIds.length > 0) {
      await tx.postTarget.createMany({
        data: parsed.socialAccountIds.map((socialAccountId) => ({
          organizationId: ctx.organizationId,
          postId: post.id,
          socialAccountId,
          contentOverride: parsed.targetOverrides[socialAccountId] ?? null,
          status: PostTargetStatus.QUEUED,
        })),
      });
    }

    return tx.post.findUniqueOrThrow({
      where: { organizationId_id: { organizationId: ctx.organizationId, id: post.id } },
      select: POST_SELECT,
    });
  }, TX_OPTIONS);

  return serializePostItem(created);
}

const EDITABLE_STATUSES: readonly PostStatus[] = [
  PostStatus.DRAFT,
  PostStatus.REJECTED,
  PostStatus.APPROVED,
];

const DELETABLE_STATUSES: readonly PostStatus[] = [PostStatus.DRAFT, PostStatus.REJECTED];

/**
 * Updates a post in DRAFT, REJECTED, or APPROVED status.
 * PENDING_APPROVAL posts must be withdrawn first.
 * Editing an APPROVED or REJECTED post resets it to DRAFT (and clears `scheduledAt`)
 * so material changes require re-approval. Prior Approval records are preserved.
 * Owners and Admins may edit any eligible post; Editors may edit only their own.
 */
export async function updateDraftPost(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
  rawInput: unknown,
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:write")) {
    throw new TenantForbiddenError("You do not have permission to edit drafts in this workspace.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const parsed = updateDraftPostSchema.parse(rawInput);
  const plannedForDate = parsed.plannedFor ? new Date(parsed.plannedFor) : null;

  const updated = await db.$transaction(async (tx) => {
    const existing = assertTenantRecord(
      await tx.post.findFirst({
        where: scopeRecordByOrg(ctx, postId),
        select: { id: true, authorId: true, status: true },
      }),
      "Post",
    );

    if (!can(ctx.role, "post:manage") && existing.authorId !== ctx.userId) {
      throw new TenantForbiddenError("You can only edit drafts you created.");
    }

    if (existing.status === PostStatus.PENDING_APPROVAL) {
      throw new PostNotEditableError("Withdraw this post from approval before editing.");
    }

    if (!EDITABLE_STATUSES.includes(existing.status)) {
      throw new PostNotEditableError();
    }

    await assertEligibleLiveAccounts(tx, ctx, parsed.socialAccountIds);
    await assertOrgMedia(tx, ctx, parsed.mediaIds);
    await assertPlatformContentValid(tx, ctx, {
      content: parsed.content,
      socialAccountIds: parsed.socialAccountIds,
      targetOverrides: parsed.targetOverrides,
      mediaIds: parsed.mediaIds,
    });

    await tx.postTarget.deleteMany({
      where: scopeByOrg(ctx, { postId: existing.id }),
    });

    if (parsed.socialAccountIds.length > 0) {
      await tx.postTarget.createMany({
        data: parsed.socialAccountIds.map((socialAccountId) => ({
          organizationId: ctx.organizationId,
          postId: existing.id,
          socialAccountId,
          contentOverride: parsed.targetOverrides[socialAccountId] ?? null,
          status: PostTargetStatus.QUEUED,
        })),
      });
    }

    // Guard against concurrent status transitions (e.g. submitted for approval during edit).
    const guarded = await tx.post.updateMany({
      where: scopeByOrg(ctx, { id: existing.id, status: existing.status }),
      data: {
        title: parsed.title,
        content: parsed.content,
        status: PostStatus.DRAFT,
        plannedFor: plannedForDate,
        scheduledAt: null,
      },
    });
    if (guarded.count !== 1) {
      throw new PostNotEditableError("Post status changed while saving. Refresh and try again.");
    }

    return tx.post.update({
      where: { organizationId_id: { organizationId: ctx.organizationId, id: existing.id } },
      data: {
        media: { set: parsed.mediaIds.map((id) => ({ id })) },
      },
      select: POST_SELECT,
    });
  }, { maxWait: 10000, timeout: 15000 });

  return serializePostItem(updated);
}

/**
 * Deletes an eligible post (`DRAFT` or `REJECTED`). Only Owners and Admins hold
 * `post:manage`. Attached Media Library assets are preserved safely.
 */
export async function deleteDraftPost(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
): Promise<void> {
  if (!can(ctx.role, "post:manage")) {
    throw new TenantForbiddenError("Only workspace Owners and Admins can delete drafts.");
  }

  await db.$transaction(async (tx) => {
    const existing = assertTenantRecord(
      await tx.post.findFirst({
        where: scopeRecordByOrg(ctx, postId),
        select: { id: true, status: true },
      }),
      "Post",
    );

    if (!DELETABLE_STATUSES.includes(existing.status)) {
      throw new PostNotEditableError("Only draft or rejected posts can be deleted.");
    }

    const deleted = await tx.post.deleteMany({
      where: scopeByOrg(ctx, { id: postId, status: { in: [...DELETABLE_STATUSES] } }),
    });
    assertAffectedCount(deleted, "Post");
  });
}
