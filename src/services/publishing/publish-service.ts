import "server-only";
import {
  ConnectionMode,
  PostStatus,
  PostTargetStatus,
  PublishAttemptStatus,
  PublishRetryClass,
  SocialAccountStatus,
} from "@/generated/prisma/enums";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { decryptToken } from "@/lib/crypto/token-encryption";
import { can } from "@/lib/permissions";
import { getEffectiveTargetCaption } from "@/lib/platform-validation";
import {
  assertOrgMember,
  assertTenantRecord,
  scopeByOrg,
  scopeRecordByOrg,
  TenantForbiddenError,
  type TenantContext,
} from "@/lib/tenant";
import type { PostItemDTO } from "@/schemas/post";
import { hasFacebookPublishCapability } from "@/services/integrations/facebook-oauth";
import { resolveProviderForPublicId } from "@/services/media/storage";
import { POST_SELECT, serializePostItem } from "@/services/posts/post-service";
import { buildTokenAad } from "@/services/social-accounts/social-account-service";
import {
  FacebookPublishProviderError,
  FacebookPublishValidationError,
  publishToFacebookPage,
  validateFacebookPublishPayload,
  type ValidatedFacebookPublishPayload,
} from "./facebook-publisher";

const TX_OPTIONS = { maxWait: 10000, timeout: 15000 };

const PUBLISHABLE_POST_STATUSES: readonly PostStatus[] = [
  PostStatus.APPROVED,
  PostStatus.FAILED,
  PostStatus.PARTIALLY_FAILED,
];

const PUBLISHABLE_TARGET_STATUSES: readonly PostTargetStatus[] = [
  PostTargetStatus.QUEUED,
  PostTargetStatus.FAILED,
];

export class PublishPreconditionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublishPreconditionError";
  }
}

export class PublishConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublishConflictError";
  }
}

export class PublishUncertainOutcomeError extends Error {
  constructor(
    message = "A previous publishing attempt timed out or returned an ambiguous result. Verify on Facebook before retrying to avoid duplicate posts.",
  ) {
    super(message);
    this.name = "PublishUncertainOutcomeError";
  }
}

export class PublishCapabilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublishCapabilityError";
  }
}

export function computeParentPostStatus(targetStatuses: readonly PostTargetStatus[]): PostStatus {
  if (targetStatuses.length === 0) return PostStatus.APPROVED;
  const publishedCount = targetStatuses.filter((s) => s === PostTargetStatus.PUBLISHED).length;
  const publishingCount = targetStatuses.filter((s) => s === PostTargetStatus.PUBLISHING).length;
  const failedCount = targetStatuses.filter((s) => s === PostTargetStatus.FAILED).length;

  if (publishedCount === targetStatuses.length) return PostStatus.PUBLISHED;
  if (publishedCount > 0) return PostStatus.PARTIALLY_FAILED;
  if (publishingCount > 0) return PostStatus.PUBLISHING;
  if (failedCount > 0) return PostStatus.FAILED;
  return PostStatus.APPROVED;
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

type ClaimedTarget = {
  targetId: string;
  attemptId: string;
  socialAccountId: string;
  platform: "YOUTUBE" | "INSTAGRAM" | "FACEBOOK" | "LINKEDIN" | "X";
  platformAccountId: string;
  displayName: string;
  accessTokenEnc: string | null;
  payload: ValidatedFacebookPublishPayload | null;
};

type MediaRef = {
  id: string;
  organizationId: string;
  publicId: string;
  url: string;
  name: string;
  type: "IMAGE" | "VIDEO";
  mimeType: string;
};

export type PublishMediaReader = (media: {
  publicId: string;
  organizationId: string;
  url: string;
}) => Promise<{ buffer: Buffer }>;

async function defaultReadMedia(media: {
  publicId: string;
  organizationId: string;
  url: string;
}): Promise<{ buffer: Buffer }> {
  const provider = resolveProviderForPublicId(media.publicId);
  return provider.read(media.publicId, media.organizationId, media.url);
}

/**
 * Publishes an APPROVED (or retryable FAILED / PARTIALLY_FAILED) post to its
 * authorized Facebook Page targets using a 2-phase atomic claim pattern:
 *   1. TX 1: Verify approval, permissions, Page capabilities, payload, and
 *      atomically claim parent Post + PostTarget(s) + PublishAttempt row(s).
 *   2. External HTTP: Call Meta Graph API outside any DB transaction.
 *   3. TX 2: Persist real platform post ID / permalink (or sanitized failure /
 *      UNCERTAIN marker) and recompute parent Post status.
 */
export async function publishApprovedPost(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
  options: {
    requestIdempotencyKey?: string;
    fetchImpl?: typeof fetch;
    readMedia?: PublishMediaReader;
  } = {},
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:publish")) {
    throw new TenantForbiddenError("Only workspace Owners and Admins can publish posts.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const readMedia = options.readMedia ?? defaultReadMedia;
  const fetchImpl = options.fetchImpl ?? fetch;

  // Phase 1: Atomic pre-flight & claim transaction.
  let claimedTargets: ClaimedTarget[] = [];
  let postMedia: MediaRef[] = [];

  try {
    const claimResult = await db.$transaction(async (tx) => {
      const post = assertTenantRecord(
        await tx.post.findFirst({
          where: scopeRecordByOrg(ctx, postId),
          select: {
            id: true,
            organizationId: true,
            content: true,
            status: true,
            targets: {
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                socialAccountId: true,
                contentOverride: true,
                status: true,
                publishAttempts: {
                  orderBy: { attemptNumber: "desc" },
                  take: 5,
                  select: {
                    id: true,
                    attemptNumber: true,
                    status: true,
                  },
                },
                socialAccount: {
                  select: {
                    id: true,
                    platform: true,
                    mode: true,
                    status: true,
                    platformAccountId: true,
                    displayName: true,
                    scopes: true,
                    pageTasks: true,
                    accessTokenEnc: true,
                    lastVerifiedAt: true,
                  },
                },
              },
            },
            media: {
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                organizationId: true,
                publicId: true,
                url: true,
                name: true,
                type: true,
                mimeType: true,
              },
            },
          },
        }),
        "Post",
      );

      if (post.status === PostStatus.PUBLISHING) {
        throw new PublishConflictError("Publishing is already in progress for this post.");
      }
      if (post.status === PostStatus.PUBLISHED) {
        throw new PublishPreconditionError("This post has already been published.");
      }
      if (!PUBLISHABLE_POST_STATUSES.includes(post.status)) {
        throw new PublishPreconditionError(
          "Only approved posts can be published. Submit and approve this post first.",
        );
      }

      if (post.targets.length === 0) {
        throw new PublishPreconditionError(
          "Select at least one connected Facebook Page before publishing.",
        );
      }

      // Guard against cross-tenant media references defensively.
      if (post.media.some((m) => m.organizationId !== ctx.organizationId)) {
        throw new TenantForbiddenError("Attached media does not belong to this workspace.");
      }

      const targetsToPublish = post.targets.filter((t) =>
        PUBLISHABLE_TARGET_STATUSES.includes(t.status),
      );
      if (targetsToPublish.length === 0) {
        throw new PublishPreconditionError("All targets on this post are already published.");
      }

      for (const target of targetsToPublish) {
        if (target.publishAttempts.some((a) => a.status === PublishAttemptStatus.CLAIMED)) {
          throw new PublishConflictError(
            `Publishing is already in progress for ${target.socialAccount.displayName}.`,
          );
        }
        if (target.publishAttempts.some((a) => a.status === PublishAttemptStatus.UNCERTAIN)) {
          throw new PublishUncertainOutcomeError();
        }
      }

      const facebookTargets = targetsToPublish.filter(
        (t) => t.socialAccount.platform === "FACEBOOK",
      );
      if (facebookTargets.length === 0) {
        throw new PublishCapabilityError(
          "Stage F1 live publishing currently supports connected Facebook Pages only.",
        );
      }

      // Validate Facebook permissions, Page capabilities, and payload before claiming.
      const validatedPayloads = new Map<string, ValidatedFacebookPublishPayload>();
      for (const target of facebookTargets) {
        const account = target.socialAccount;
        if (
          account.mode !== ConnectionMode.LIVE ||
          account.status !== SocialAccountStatus.ACTIVE ||
          account.lastVerifiedAt === null ||
          !account.accessTokenEnc
        ) {
          throw new PublishCapabilityError(
            `${account.displayName} is not actively connected. Reconnect it in Social Accounts before publishing.`,
          );
        }

        const cap = hasFacebookPublishCapability({
          scopes: account.scopes,
          pageTasks: account.pageTasks,
        });
        if (cap.missingScope) {
          throw new PublishCapabilityError(
            `${account.displayName} is missing Facebook publishing permission (pages_manage_posts). Enable publishing in Social Accounts.`,
          );
        }
        if (cap.missingTask) {
          throw new PublishCapabilityError(
            `Your Facebook account lacks the CREATE_CONTENT capability on ${account.displayName}.`,
          );
        }

        const effectiveCaption = getEffectiveTargetCaption(post.content, target.contentOverride);
        const payload = validateFacebookPublishPayload({
          effectiveCaption,
          media: post.media,
        });
        validatedPayloads.set(target.id, payload);
      }

      // Atomic parent Post claim.
      const claimedPost = await tx.post.updateMany({
        where: scopeByOrg(ctx, {
          id: post.id,
          status: { in: [...PUBLISHABLE_POST_STATUSES] },
        }),
        data: { status: PostStatus.PUBLISHING },
      });
      if (claimedPost.count !== 1) {
        throw new PublishConflictError("Another publish request is already in progress.");
      }

      // Atomic per-target claims + PublishAttempt rows.
      const claimed: ClaimedTarget[] = [];
      for (const target of targetsToPublish) {
        const updatedTarget = await tx.postTarget.updateMany({
          where: scopeByOrg(ctx, {
            id: target.id,
            status: { in: [...PUBLISHABLE_TARGET_STATUSES] },
          }),
          data: {
            status: PostTargetStatus.PUBLISHING,
            attemptCount: { increment: 1 },
            errorMessage: null,
          },
        });
        if (updatedTarget.count !== 1) {
          throw new PublishConflictError(
            `Another publish request already claimed ${target.socialAccount.displayName}.`,
          );
        }

        const latestAttemptNumber = target.publishAttempts[0]?.attemptNumber ?? 0;
        const attemptNumber = latestAttemptNumber + 1;
        const idempotencyKey = options.requestIdempotencyKey
          ? `${ctx.organizationId}:${target.id}:req:${options.requestIdempotencyKey}`
          : `${ctx.organizationId}:${target.id}:attempt:${attemptNumber}`;

        const attempt = await tx.publishAttempt.create({
          data: {
            organizationId: ctx.organizationId,
            postId: post.id,
            postTargetId: target.id,
            attemptNumber,
            idempotencyKey,
            status: PublishAttemptStatus.CLAIMED,
            retryClass: PublishRetryClass.NONE,
          },
          select: { id: true },
        });

        claimed.push({
          targetId: target.id,
          attemptId: attempt.id,
          socialAccountId: target.socialAccount.id,
          platform: target.socialAccount.platform,
          platformAccountId: target.socialAccount.platformAccountId,
          displayName: target.socialAccount.displayName,
          accessTokenEnc: target.socialAccount.accessTokenEnc,
          payload: validatedPayloads.get(target.id) ?? null,
        });
      }

      return { claimed, media: post.media };
    }, TX_OPTIONS);

    claimedTargets = claimResult.claimed;
    postMedia = claimResult.media;
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new PublishConflictError("Duplicate publish request detected.");
    }
    throw err;
  }

  // Phase 2: External provider execution (outside DB transaction).
  for (const target of claimedTargets) {
    if (target.platform !== "FACEBOOK" || !target.payload) {
      await recordTargetFailure(db, ctx, target, {
        status: PublishAttemptStatus.FAILED,
        retryClass: PublishRetryClass.PERMANENT,
        providerErrorCode: "UNSUPPORTED_PLATFORM",
        errorMessage: "Live publishing is not yet supported for this platform in Stage F1.",
      });
      continue;
    }

    if (!target.accessTokenEnc) {
      await recordTargetFailure(db, ctx, target, {
        status: PublishAttemptStatus.FAILED,
        retryClass: PublishRetryClass.AUTH_REQUIRED,
        providerErrorCode: "MISSING_TOKEN",
        errorMessage: "Facebook authorization token is missing. Reconnect this Page in Social Accounts.",
        markAccountReauth: true,
      });
      continue;
    }

    let pageAccessToken: string;
    try {
      pageAccessToken = decryptToken(
        target.accessTokenEnc,
        buildTokenAad(ctx.organizationId, "FACEBOOK"),
      );
    } catch {
      await recordTargetFailure(db, ctx, target, {
        status: PublishAttemptStatus.FAILED,
        retryClass: PublishRetryClass.AUTH_REQUIRED,
        providerErrorCode: "DECRYPTION_FAILED",
        errorMessage:
          "Stored Facebook credentials could not be decrypted. Reconnect this Page in Social Accounts.",
        markAccountReauth: true,
      });
      continue;
    }

    let imagePayload: { buffer: Buffer; mimeType: string; filename: string } | undefined;
    if (target.payload.kind === "photo" && target.payload.photoMediaId) {
      const mediaItem = postMedia.find((m) => m.id === target.payload?.photoMediaId);
      if (!mediaItem) {
        await recordTargetFailure(db, ctx, target, {
          status: PublishAttemptStatus.FAILED,
          retryClass: PublishRetryClass.PERMANENT,
          providerErrorCode: "MEDIA_NOT_FOUND",
          errorMessage: "Attached image could not be found in this workspace.",
        });
        continue;
      }
      try {
        const readResult = await readMedia({
          publicId: mediaItem.publicId,
          organizationId: ctx.organizationId,
          url: mediaItem.url,
        });
        imagePayload = {
          buffer: readResult.buffer,
          mimeType: mediaItem.mimeType,
          filename: mediaItem.name,
        };
      } catch {
        await recordTargetFailure(db, ctx, target, {
          status: PublishAttemptStatus.FAILED,
          retryClass: PublishRetryClass.TRANSIENT,
          providerErrorCode: "MEDIA_READ_FAILED",
          errorMessage: "Could not read attached media from workspace storage.",
        });
        continue;
      }
    }

    try {
      const result = await publishToFacebookPage(
        {
          pageId: target.platformAccountId,
          pageAccessToken,
          payload: {
            kind: target.payload.kind,
            message: target.payload.message,
            link: target.payload.link,
            image: imagePayload,
          },
        },
        fetchImpl,
      );

      const publishedAt = new Date();
      await db.$transaction(async (tx) => {
        await tx.publishAttempt.updateMany({
          where: scopeByOrg(ctx, { id: target.attemptId }),
          data: {
            status: PublishAttemptStatus.SUCCEEDED,
            retryClass: PublishRetryClass.NONE,
            platformPostId: result.platformPostId,
            platformPostUrl: result.platformPostUrl,
            responseMeta: result.responseMeta as Prisma.InputJsonValue,
            errorMessage: null,
            providerErrorCode: null,
            finishedAt: publishedAt,
          },
        });
        await tx.postTarget.updateMany({
          where: scopeByOrg(ctx, { id: target.targetId }),
          data: {
            status: PostTargetStatus.PUBLISHED,
            platformPostId: result.platformPostId,
            platformPostUrl: result.platformPostUrl,
            publishedAt,
            errorMessage: null,
          },
        });
      }, TX_OPTIONS);
    } catch (err) {
      if (err instanceof FacebookPublishValidationError) {
        await recordTargetFailure(db, ctx, target, {
          status: PublishAttemptStatus.FAILED,
          retryClass: PublishRetryClass.PERMANENT,
          providerErrorCode: "VALIDATION_ERROR",
          errorMessage: err.message,
        });
        continue;
      }

      if (err instanceof FacebookPublishProviderError) {
        await recordTargetFailure(db, ctx, target, {
          status: err.isUncertain ? PublishAttemptStatus.UNCERTAIN : PublishAttemptStatus.FAILED,
          retryClass: err.retryClass,
          providerErrorCode: err.providerErrorCode,
          errorMessage: err.message,
          markAccountReauth: err.retryClass === PublishRetryClass.AUTH_REQUIRED,
        });
        continue;
      }

      await recordTargetFailure(db, ctx, target, {
        status: PublishAttemptStatus.UNCERTAIN,
        retryClass: PublishRetryClass.UNCERTAIN,
        providerErrorCode: "UNKNOWN",
        errorMessage:
          "An unexpected error occurred while publishing to Facebook. Verify on Facebook before retrying.",
      });
    }
  }

  // Phase 3: Recompute parent Post status accurately from persisted target statuses.
  const finalized = await db.$transaction(async (tx) => {
    const targets = await tx.postTarget.findMany({
      where: scopeByOrg(ctx, { postId }),
      select: { status: true },
    });
    const nextPostStatus = computeParentPostStatus(targets.map((t) => t.status));

    await tx.post.updateMany({
      where: scopeRecordByOrg(ctx, postId),
      data: { status: nextPostStatus },
    });

    return tx.post.findUniqueOrThrow({
      where: { organizationId_id: { organizationId: ctx.organizationId, id: postId } },
      select: POST_SELECT,
    });
  }, TX_OPTIONS);

  return serializePostItem(finalized);
}

async function recordTargetFailure(
  db: PrismaClient,
  ctx: TenantContext,
  target: ClaimedTarget,
  input: {
    status: PublishAttemptStatus;
    retryClass: PublishRetryClass;
    providerErrorCode: string | null;
    errorMessage: string;
    markAccountReauth?: boolean;
  },
): Promise<void> {
  const finishedAt = new Date();
  await db.$transaction(async (tx) => {
    await tx.publishAttempt.updateMany({
      where: scopeByOrg(ctx, { id: target.attemptId }),
      data: {
        status: input.status,
        retryClass: input.retryClass,
        providerErrorCode: input.providerErrorCode,
        errorMessage: input.errorMessage,
        finishedAt,
      },
    });
    await tx.postTarget.updateMany({
      where: scopeByOrg(ctx, { id: target.targetId }),
      data: {
        status: PostTargetStatus.FAILED,
        errorMessage: input.errorMessage,
      },
    });
    if (input.markAccountReauth) {
      await tx.socialAccount.updateMany({
        where: scopeByOrg(ctx, { id: target.socialAccountId }),
        data: {
          status: SocialAccountStatus.REAUTH_REQUIRED,
          accessTokenEnc: null,
          refreshTokenEnc: null,
          encryptionKeyVersion: null,
          lastError: input.errorMessage,
        },
      });
    }
  }, TX_OPTIONS);
}
