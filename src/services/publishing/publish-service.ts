import "server-only";
import { createHash } from "node:crypto";
import {
  ConnectionMode,
  PostStatus,
  PostTargetStatus,
  PublishAttemptStatus,
  PublishIdempotencyStatus,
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
import { resolveProviderForPublicId } from "@/services/media/storage";
import { getPlatformIntegration } from "@/services/platforms/registry";
import {
  PlatformPublishProviderError,
  PlatformPublishValidationError,
  PlatformUnsupportedOperationError,
  type PlatformDerivativeUploader,
  type PlatformMediaReader,
  type PlatformPublishMediaRef,
} from "@/services/platforms/types";
import { POST_SELECT, serializePostItem } from "@/services/posts/post-service";
import { buildTokenAad } from "@/services/social-accounts/social-account-service";
import {
  FacebookPublishProviderError,
  FacebookPublishValidationError,
} from "./facebook-publisher";

const TX_OPTIONS = { maxWait: 10000, timeout: 15000 };

/**
 * Default lease duration for an in-flight publish claim. Exceeds the longest
 * Meta Graph API HTTP timeout (25s photo upload + 10s permalink fetch) with margin
 * so healthy requests never lose their lease while crashed claims remain recoverable.
 */
export const DEFAULT_PUBLISH_CLAIM_LEASE_MS = 90_000;

const PUBLISHABLE_POST_STATUSES: readonly PostStatus[] = [
  PostStatus.APPROVED,
  PostStatus.FAILED,
  PostStatus.PARTIALLY_FAILED,
];

const PUBLISHABLE_TARGET_STATUSES: readonly PostTargetStatus[] = [
  PostTargetStatus.QUEUED,
  PostTargetStatus.FAILED,
];

const RETRYABLE_FAILURE_CLASSES: readonly PublishRetryClass[] = [
  PublishRetryClass.TRANSIENT,
  PublishRetryClass.RATE_LIMITED,
  PublishRetryClass.AUTH_REQUIRED,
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

export class PublishIdempotencyConflictError extends PublishConflictError {
  constructor(
    message = "This Idempotency-Key was already used with a different post or payload.",
  ) {
    super(message);
    this.name = "PublishIdempotencyConflictError";
  }
}

export class PublishUncertainOutcomeError extends Error {
  constructor(
    message = "A previous publishing attempt timed out or returned an ambiguous result. Verify on the platform before retrying to avoid duplicate posts.",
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

export class PublishPersistenceError extends Error {
  constructor(
    message = "The platform may have accepted this post, but saving the confirmation failed. Verify on the platform before retrying.",
  ) {
    super(message);
    this.name = "PublishPersistenceError";
  }
}

class PublishPreDispatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublishPreDispatchError";
  }
}

class PublishClaimLostError extends Error {
  constructor(message = "Publish claim expired or changed before request dispatch.") {
    super(message);
    this.name = "PublishClaimLostError";
  }
}

/**
 * Computes the parent Post aggregate status from its target statuses.
 * Any active PUBLISHING target keeps the parent in PUBLISHING so concurrent
 * or mixed-state posts cannot appear settled while a request is still running.
 */
export function computeParentPostStatus(targetStatuses: readonly PostTargetStatus[]): PostStatus {
  if (targetStatuses.length === 0) return PostStatus.APPROVED;
  const publishedCount = targetStatuses.filter((s) => s === PostTargetStatus.PUBLISHED).length;
  const publishingCount = targetStatuses.filter((s) => s === PostTargetStatus.PUBLISHING).length;
  const failedCount = targetStatuses.filter((s) => s === PostTargetStatus.FAILED).length;

  if (publishedCount === targetStatuses.length) return PostStatus.PUBLISHED;
  if (publishingCount > 0) return PostStatus.PUBLISHING;
  if (publishedCount > 0) return PostStatus.PARTIALLY_FAILED;
  if (failedCount > 0) return PostStatus.FAILED;
  return PostStatus.APPROVED;
}

export function computePublishPayloadHash(input: {
  postId: string;
  content: string;
  mediaIds: readonly string[];
  targets: readonly {
    id: string;
    socialAccountId: string;
    platform: string;
    contentOverride: string | null;
  }[];
}): string {
  const canonical = JSON.stringify({
    postId: input.postId,
    content: input.content,
    mediaIds: [...input.mediaIds].sort(),
    targets: [...input.targets]
      .map((t) => ({
        id: t.id,
        socialAccountId: t.socialAccountId,
        platform: t.platform,
        contentOverride: t.contentOverride ?? null,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export type TargetEligibilityAttempt = {
  attemptNumber: number;
  status: PublishAttemptStatus;
  retryClass?: PublishRetryClass;
};

export type TargetEligibilityInput = {
  status: PostTargetStatus;
  publishAttempts: readonly TargetEligibilityAttempt[];
  socialAccount: {
    platform: "YOUTUBE" | "INSTAGRAM" | "FACEBOOK" | "LINKEDIN" | "X";
    mode: ConnectionMode;
    status: SocialAccountStatus;
    displayName: string;
    scopes: readonly string[];
    pageTasks: readonly string[];
    accountType?: string | null;
    tokenExpiresAt?: Date | null;
    accessTokenEnc: string | null;
    lastVerifiedAt: Date | null;
  };
};

export type TargetPublishEligibility =
  | { decision: "eligible" }
  | { decision: "skip_terminal" }
  | { decision: "skip_unsupported" }
  | { decision: "unsupported_initial" }
  | { decision: "conflict_in_progress"; reason: string }
  | { decision: "blocked_uncertain"; reason: string }
  | { decision: "blocked_capability"; reason: string }
  | { decision: "blocked_permanent"; reason: string };

/**
 * Evaluates whether a single PostTarget may be claimed for initial publishing
 * or retried. Never allows republishing terminal successes or blindly retrying
 * UNCERTAIN or PERMANENT failures.
 */
export function evaluateTargetPublishEligibility(
  target: TargetEligibilityInput,
  options: { isRetry: boolean },
): TargetPublishEligibility {
  if (
    target.status === PostTargetStatus.PUBLISHED ||
    target.status === PostTargetStatus.DEMO_PUBLISHED ||
    target.status === PostTargetStatus.CANCELLED
  ) {
    return { decision: "skip_terminal" };
  }

  if (
    target.status === PostTargetStatus.PUBLISHING ||
    target.publishAttempts.some((a) => a.status === PublishAttemptStatus.CLAIMED)
  ) {
    return {
      decision: "conflict_in_progress",
      reason: `Publishing is already in progress for ${target.socialAccount.displayName}.`,
    };
  }

  if (
    target.publishAttempts.some(
      (a) =>
        a.status === PublishAttemptStatus.UNCERTAIN ||
        a.retryClass === PublishRetryClass.UNCERTAIN,
    )
  ) {
    return {
      decision: "blocked_uncertain",
      reason: `A previous attempt for ${target.socialAccount.displayName} has an uncertain outcome. Verify on the platform before retrying.`,
    };
  }

  const account = target.socialAccount;
  const integration = getPlatformIntegration(account.platform);

  const checkAccountCapability = (): TargetPublishEligibility | null => {
    if (
      account.mode !== ConnectionMode.LIVE ||
      account.status !== SocialAccountStatus.ACTIVE ||
      account.lastVerifiedAt === null ||
      !account.accessTokenEnc
    ) {
      return {
        decision: "blocked_capability",
        reason: `${account.displayName} is not actively connected. Reconnect it in Channels before publishing.`,
      };
    }

    const authEval = integration.evaluatePublishAuth({
      status: account.status,
      lastVerifiedAt: account.lastVerifiedAt,
      scopes: account.scopes,
      pageTasks: account.pageTasks,
      accountType: account.accountType,
      tokenExpiresAt: account.tokenExpiresAt,
    });
    if (!authEval.ready) {
      return {
        decision: "blocked_capability",
        reason: authEval.reason ?? `${account.displayName} is not authorized for publishing.`,
      };
    }
    return null;
  };

  if (target.status === PostTargetStatus.QUEUED) {
    if (!integration.capabilities.publishImplemented) {
      return options.isRetry ? { decision: "skip_unsupported" } : { decision: "unsupported_initial" };
    }
    const capabilityIssue = checkAccountCapability();
    return capabilityIssue ?? { decision: "eligible" };
  }

  // target.status === PostTargetStatus.FAILED
  if (!integration.capabilities.publishImplemented) {
    return { decision: "skip_unsupported" };
  }

  const sortedAttempts = [...target.publishAttempts].sort(
    (a, b) => b.attemptNumber - a.attemptNumber,
  );
  const latestAttempt = sortedAttempts[0];
  const latestRetryClass = latestAttempt?.retryClass ?? PublishRetryClass.NONE;

  if (!latestAttempt || !RETRYABLE_FAILURE_CLASSES.includes(latestRetryClass)) {
    return {
      decision: "blocked_permanent",
      reason: `${account.displayName} failed permanently and cannot be retried automatically. Edit the post or resolve the underlying issue first.`,
    };
  }

  // TRANSIENT, RATE_LIMITED, and AUTH_REQUIRED all require an active, authorized account.
  // For AUTH_REQUIRED this naturally allows retry only once the user has reconnected.
  const capabilityIssue = checkAccountCapability();
  return capabilityIssue ?? { decision: "eligible" };
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

function isAttemptLeaseExpired(
  attempt: { leaseExpiresAt: Date | null; startedAt: Date },
  now: Date,
  leaseMs: number,
): boolean {
  if (attempt.leaseExpiresAt) {
    return attempt.leaseExpiresAt.getTime() <= now.getTime();
  }
  return attempt.startedAt.getTime() + leaseMs <= now.getTime();
}

export type StaleClaimRecoveryResult = {
  recoveredPreDispatch: number;
  recoveredPostDispatch: number;
};

/**
 * Recovers abandoned CLAIMS whose lease has expired for a single post:
 *   - `dispatchedAt === null`: provably never sent to the provider -> FAILED / TRANSIENT (retryable).
 *   - `dispatchedAt !== null`: may have reached the provider -> UNCERTAIN (blocks blind retry).
 * Never deletes historical PublishAttempt rows.
 */
export async function recoverStalePublishClaims(
  db: PrismaClient,
  ctx: Pick<TenantContext, "organizationId">,
  postId: string,
  options: { now?: Date; leaseMs?: number } = {},
): Promise<StaleClaimRecoveryResult> {
  const now = options.now ?? new Date();
  const leaseMs = options.leaseMs ?? DEFAULT_PUBLISH_CLAIM_LEASE_MS;

  return db.$transaction(async (tx) => {
    const post = await tx.post.findFirst({
      where: scopeRecordByOrg(ctx, postId),
      select: {
        id: true,
        status: true,
        targets: {
          select: {
            id: true,
            status: true,
            publishAttempts: {
              orderBy: { attemptNumber: "desc" },
              select: {
                id: true,
                attemptNumber: true,
                status: true,
                dispatchedAt: true,
                leaseExpiresAt: true,
                startedAt: true,
                finishedAt: true,
                platformPostId: true,
                platformPostUrl: true,
                requestIdempotencyKey: true,
              },
            },
          },
        },
      },
    });

    if (!post) {
      return { recoveredPreDispatch: 0, recoveredPostDispatch: 0 };
    }

    const hasPotentiallyStuckState =
      post.status === PostStatus.PUBLISHING ||
      post.targets.some(
        (t) =>
          t.status === PostTargetStatus.PUBLISHING ||
          t.publishAttempts.some((a) => a.status === PublishAttemptStatus.CLAIMED),
      );
    if (!hasPotentiallyStuckState) {
      return { recoveredPreDispatch: 0, recoveredPostDispatch: 0 };
    }

    let recoveredPreDispatch = 0;
    let recoveredPostDispatch = 0;
    const affectedIdempotencyKeys = new Set<string>();
    const nextTargetStatuses: PostTargetStatus[] = [];

    for (const target of post.targets) {
      let hasActiveClaim = false;
      let recoveredTargetFromAttempt = false;
      let targetStatus = target.status;

      for (const attempt of target.publishAttempts) {
        if (attempt.status !== PublishAttemptStatus.CLAIMED) continue;

        if (!isAttemptLeaseExpired(attempt, now, leaseMs)) {
          hasActiveClaim = true;
          continue;
        }

        if (attempt.dispatchedAt === null) {
          const message =
            "Publishing stopped before the request was sent to the platform. You may safely retry.";
          const res = await tx.publishAttempt.updateMany({
            where: scopeByOrg(ctx, {
              id: attempt.id,
              status: PublishAttemptStatus.CLAIMED,
              dispatchedAt: null,
            }),
            data: {
              status: PublishAttemptStatus.FAILED,
              retryClass: PublishRetryClass.TRANSIENT,
              providerErrorCode: "ABANDONED_BEFORE_DISPATCH",
              errorMessage: message,
              finishedAt: now,
            },
          });
          if (res.count === 1) {
            recoveredPreDispatch += 1;
            recoveredTargetFromAttempt = true;
            if (attempt.requestIdempotencyKey) {
              affectedIdempotencyKeys.add(attempt.requestIdempotencyKey);
            }
            const tRes = await tx.postTarget.updateMany({
              where: scopeByOrg(ctx, {
                id: target.id,
                status: PostTargetStatus.PUBLISHING,
              }),
              data: {
                status: PostTargetStatus.FAILED,
                errorMessage: message,
              },
            });
            if (tRes.count === 1) {
              targetStatus = PostTargetStatus.FAILED;
            }
          }
        } else {
          const message =
            "Publishing was interrupted after sending the request to the platform. Verify on the platform before retrying to avoid duplicate posts.";
          const res = await tx.publishAttempt.updateMany({
            where: scopeByOrg(ctx, {
              id: attempt.id,
              status: PublishAttemptStatus.CLAIMED,
              dispatchedAt: { not: null },
            }),
            data: {
              status: PublishAttemptStatus.UNCERTAIN,
              retryClass: PublishRetryClass.UNCERTAIN,
              providerErrorCode: "CRASH_AFTER_DISPATCH",
              errorMessage: message,
              finishedAt: now,
            },
          });
          if (res.count === 1) {
            recoveredPostDispatch += 1;
            recoveredTargetFromAttempt = true;
            if (attempt.requestIdempotencyKey) {
              affectedIdempotencyKeys.add(attempt.requestIdempotencyKey);
            }
            const tRes = await tx.postTarget.updateMany({
              where: scopeByOrg(ctx, {
                id: target.id,
                status: PostTargetStatus.PUBLISHING,
              }),
              data: {
                status: PostTargetStatus.FAILED,
                errorMessage: message,
              },
            });
            if (tRes.count === 1) {
              targetStatus = PostTargetStatus.FAILED;
            }
          }
        }
      }

      // Reconcile orphaned PUBLISHING target that has no active unexpired CLAIMED attempt.
      if (
        !hasActiveClaim &&
        !recoveredTargetFromAttempt &&
        targetStatus === PostTargetStatus.PUBLISHING
      ) {
        const latestAttempt = target.publishAttempts[0];
        if (
          latestAttempt?.status === PublishAttemptStatus.SUCCEEDED &&
          latestAttempt.platformPostId
        ) {
          const tRes = await tx.postTarget.updateMany({
            where: scopeByOrg(ctx, { id: target.id, status: PostTargetStatus.PUBLISHING }),
            data: {
              status: PostTargetStatus.PUBLISHED,
              platformPostId: latestAttempt.platformPostId,
              platformPostUrl: latestAttempt.platformPostUrl,
              publishedAt: latestAttempt.finishedAt ?? now,
              errorMessage: null,
            },
          });
          if (tRes.count === 1) {
            targetStatus = PostTargetStatus.PUBLISHED;
          }
        } else {
          const tRes = await tx.postTarget.updateMany({
            where: scopeByOrg(ctx, { id: target.id, status: PostTargetStatus.PUBLISHING }),
            data: {
              status: PostTargetStatus.FAILED,
              errorMessage:
                "Publishing was interrupted before completion. Verify on the platform before retrying.",
            },
          });
          if (tRes.count === 1) {
            targetStatus = PostTargetStatus.FAILED;
          }
        }
      }

      nextTargetStatuses.push(targetStatus);
    }

    const anyStillPublishing = nextTargetStatuses.some((s) => s === PostTargetStatus.PUBLISHING);
    if (!anyStillPublishing && post.status === PostStatus.PUBLISHING) {
      const nextPostStatus = computeParentPostStatus(nextTargetStatuses);
      await tx.post.updateMany({
        where: scopeByOrg(ctx, { id: post.id, status: PostStatus.PUBLISHING }),
        data: { status: nextPostStatus },
      });
    }

    for (const key of affectedIdempotencyKeys) {
      const remainingClaims = await tx.publishAttempt.count({
        where: scopeByOrg(ctx, {
          requestIdempotencyKey: key,
          status: PublishAttemptStatus.CLAIMED,
        }),
      });
      if (remainingClaims === 0) {
        await tx.publishIdempotencyRecord.updateMany({
          where: scopeByOrg(ctx, {
            idempotencyKey: key,
            status: PublishIdempotencyStatus.IN_PROGRESS,
          }),
          data: {
            status: PublishIdempotencyStatus.COMPLETED,
            completedAt: now,
          },
        });
      }
    }

    return { recoveredPreDispatch, recoveredPostDispatch };
  }, TX_OPTIONS);
}

type ClaimedTarget = {
  targetId: string;
  attemptId: string;
  socialAccountId: string;
  platform: "YOUTUBE" | "INSTAGRAM" | "FACEBOOK" | "LINKEDIN" | "X";
  platformAccountId: string;
  displayName: string;
  accessTokenEnc: string | null;
  payload: unknown;
};

type MediaRef = PlatformPublishMediaRef;

export type PublishMediaReader = PlatformMediaReader;

async function defaultReadMedia(media: {
  publicId: string;
  organizationId: string;
  url: string;
}): Promise<{ buffer: Buffer }> {
  const provider = resolveProviderForPublicId(media.publicId);
  return provider.read(media.publicId, media.organizationId, media.url);
}

/**
 * Publishes an APPROVED (or retry-eligible FAILED / PARTIALLY_FAILED) post to its
 * authorized Facebook Page targets using a 2-phase atomic claim pattern:
 *   0. Recover any expired stale claims (distinguishing pre- vs post-dispatch).
 *   1. TX 1: Verify idempotency key + payload hash, approval, permissions,
 *      retry eligibility, Page capabilities, payload, and atomically claim
 *      parent Post + PostTarget(s) + PublishAttempt row(s) with lease metadata.
 *   2. External HTTP: Record `dispatchedAt` fencing marker before calling Meta
 *      Graph API outside any DB transaction.
 *   3. TX 2: Persist real platform post ID / permalink (preserving evidence if
 *      the confirmation transaction fails) and recompute parent Post status.
 */
export async function publishApprovedPost(
  db: PrismaClient,
  ctx: TenantContext,
  postId: string,
  options: {
    requestIdempotencyKey?: string;
    fetchImpl?: typeof fetch;
    readMedia?: PublishMediaReader;
    uploadPublishDerivative?: PlatformDerivativeUploader;
    sleep?: (ms: number) => Promise<void>;
    now?: Date;
    leaseMs?: number;
  } = {},
): Promise<PostItemDTO> {
  if (!can(ctx.role, "post:publish")) {
    throw new TenantForbiddenError("Only workspace Owners and Admins can publish posts.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const readMedia = options.readMedia ?? defaultReadMedia;
  const fetchImpl = options.fetchImpl ?? fetch;
  const leaseMs = options.leaseMs ?? DEFAULT_PUBLISH_CLAIM_LEASE_MS;
  const claimNow = options.now ?? new Date();

  // Phase 0: Reclaim any expired abandoned claims in a standalone transaction so
  // recovery persists even if Phase 1 subsequently rejects the publish request.
  await recoverStalePublishClaims(db, ctx, postId, { now: claimNow, leaseMs });

  // Phase 1: Idempotency check + atomic pre-flight & claim transaction.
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
                  select: {
                    id: true,
                    attemptNumber: true,
                    status: true,
                    retryClass: true,
                    dispatchedAt: true,
                    leaseExpiresAt: true,
                    requestIdempotencyKey: true,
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
                    accountType: true,
                    tokenExpiresAt: true,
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
                bytes: true,
                width: true,
                height: true,
              },
            },
          },
        }),
        "Post",
      );

      // Guard against cross-tenant media references defensively.
      if (post.media.some((m) => m.organizationId !== ctx.organizationId)) {
        throw new TenantForbiddenError("Attached media does not belong to this workspace.");
      }

      const payloadHash = computePublishPayloadHash({
        postId: post.id,
        content: post.content,
        mediaIds: post.media.map((m) => m.id),
        targets: post.targets.map((t) => ({
          id: t.id,
          socialAccountId: t.socialAccountId,
          platform: t.socialAccount.platform,
          contentOverride: t.contentOverride,
        })),
      });

      if (options.requestIdempotencyKey) {
        const existingKey = await tx.publishIdempotencyRecord.findUnique({
          where: {
            organizationId_idempotencyKey: {
              organizationId: ctx.organizationId,
              idempotencyKey: options.requestIdempotencyKey,
            },
          },
          select: {
            id: true,
            postId: true,
            payloadHash: true,
            status: true,
          },
        });
        if (existingKey) {
          if (existingKey.postId !== post.id || existingKey.payloadHash !== payloadHash) {
            throw new PublishIdempotencyConflictError();
          }
          if (existingKey.status === PublishIdempotencyStatus.IN_PROGRESS) {
            throw new PublishConflictError(
              "A publish request with this Idempotency-Key is already in progress.",
            );
          }
          const persisted = await tx.post.findUniqueOrThrow({
            where: { organizationId_id: { organizationId: ctx.organizationId, id: post.id } },
            select: POST_SELECT,
          });
          return { replayed: true as const, item: serializePostItem(persisted) };
        }
      }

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
          "Select at least one connected channel before publishing.",
        );
      }

      const isRetry = post.status !== PostStatus.APPROVED;
      const eligibleTargets: typeof post.targets = [];
      const unsupportedInitialTargets: typeof post.targets = [];
      const blockedUncertain: string[] = [];
      const blockedCapability: string[] = [];
      const blockedPermanent: string[] = [];

      for (const target of post.targets) {
        const evalResult = evaluateTargetPublishEligibility(target, { isRetry });
        switch (evalResult.decision) {
          case "conflict_in_progress":
            throw new PublishConflictError(evalResult.reason);
          case "eligible":
            eligibleTargets.push(target);
            break;
          case "unsupported_initial":
            unsupportedInitialTargets.push(target);
            break;
          case "blocked_uncertain":
            blockedUncertain.push(evalResult.reason);
            break;
          case "blocked_capability":
            blockedCapability.push(evalResult.reason);
            break;
          case "blocked_permanent":
            blockedPermanent.push(evalResult.reason);
            break;
          case "skip_terminal":
          case "skip_unsupported":
            break;
        }
      }

      // Preserve Stage F1 all-or-nothing capability check on initial APPROVED publish.
      if (!isRetry && blockedCapability.length > 0) {
        throw new PublishCapabilityError(blockedCapability[0]);
      }

      if (eligibleTargets.length === 0) {
        if (blockedUncertain.length > 0) {
          throw new PublishUncertainOutcomeError();
        }
        if (blockedCapability.length > 0) {
          throw new PublishCapabilityError(blockedCapability[0]);
        }
        if (unsupportedInitialTargets.length > 0) {
          throw new PublishCapabilityError(
            "Live publishing is not yet available for the selected platform(s).",
          );
        }
        if (blockedPermanent.length > 0) {
          throw new PublishPreconditionError(
            "No retry-eligible targets remain. Edit the post or resolve permanent errors before republishing.",
          );
        }
        throw new PublishPreconditionError("All targets on this post are already published.");
      }

      // Validate payload constraints for every eligible target before claiming.
      const validatedPayloads = new Map<string, unknown>();
      for (const target of eligibleTargets) {
        const integration = getPlatformIntegration(target.socialAccount.platform);
        const effectiveCaption = getEffectiveTargetCaption(post.content, target.contentOverride);
        const payload = integration.validatePublishPayload({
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

      if (options.requestIdempotencyKey) {
        await tx.publishIdempotencyRecord.create({
          data: {
            organizationId: ctx.organizationId,
            postId: post.id,
            idempotencyKey: options.requestIdempotencyKey,
            payloadHash,
            status: PublishIdempotencyStatus.IN_PROGRESS,
          },
          select: { id: true },
        });
      }

      const targetsToClaim = [...eligibleTargets, ...unsupportedInitialTargets];
      const leaseExpiresAt = new Date(claimNow.getTime() + leaseMs);

      // Atomic per-target claims + PublishAttempt rows.
      const claimed: ClaimedTarget[] = [];
      for (const target of targetsToClaim) {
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
            requestIdempotencyKey: options.requestIdempotencyKey ?? null,
            status: PublishAttemptStatus.CLAIMED,
            retryClass: PublishRetryClass.NONE,
            dispatchedAt: null,
            leaseExpiresAt,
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

      return { replayed: false as const, claimed, media: post.media };
    }, TX_OPTIONS);

    if (claimResult.replayed) {
      return claimResult.item;
    }

    claimedTargets = claimResult.claimed;
    postMedia = claimResult.media;
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new PublishConflictError("Duplicate publish request detected.");
    }
    throw err;
  }

  // Phase 2: External provider execution (outside DB transaction).
  let abortRemainingDispatch = false;
  let unrecoverablePersistenceError = false;

  for (const target of claimedTargets) {
    if (abortRemainingDispatch) {
      try {
        await recordTargetFailure(db, ctx, target, {
          status: PublishAttemptStatus.FAILED,
          retryClass: PublishRetryClass.TRANSIENT,
          providerErrorCode: "ABANDONED_BEFORE_DISPATCH",
          errorMessage:
            "Publishing stopped before this destination was sent due to a database error. You may safely retry.",
        });
      } catch {
        // Leave dispatchedAt = null so stale claim recovery treats it as safely retryable.
      }
      continue;
    }

    const integration = getPlatformIntegration(target.platform);
    if (!integration.capabilities.publishImplemented || target.payload === null) {
      await recordTargetFailure(db, ctx, target, {
        status: PublishAttemptStatus.FAILED,
        retryClass: PublishRetryClass.PERMANENT,
        providerErrorCode: "UNSUPPORTED_PLATFORM",
        errorMessage: "Live publishing is not yet available for this platform.",
      });
      continue;
    }

    if (!target.accessTokenEnc) {
      await recordTargetFailure(db, ctx, target, {
        status: PublishAttemptStatus.FAILED,
        retryClass: PublishRetryClass.AUTH_REQUIRED,
        providerErrorCode: "MISSING_TOKEN",
        errorMessage: "Authorization token is missing. Reconnect this account in Channels.",
        markAccountReauth: true,
      });
      continue;
    }

    let accessToken: string;
    try {
      accessToken = decryptToken(
        target.accessTokenEnc,
        buildTokenAad(ctx.organizationId, target.platform),
      );
    } catch {
      await recordTargetFailure(db, ctx, target, {
        status: PublishAttemptStatus.FAILED,
        retryClass: PublishRetryClass.AUTH_REQUIRED,
        providerErrorCode: "DECRYPTION_FAILED",
        errorMessage:
          "Stored credentials could not be decrypted. Reconnect this account in Channels.",
        markAccountReauth: true,
      });
      continue;
    }

    let dispatched = false;
    let publishResult: Awaited<ReturnType<typeof integration.publish>>;

    try {
      publishResult = await integration.publish({
        organizationId: ctx.organizationId,
        platformAccountId: target.platformAccountId,
        accessToken,
        validatedPayload: target.payload,
        media: postMedia,
        readMedia,
        fetchImpl,
        uploadPublishDerivative: options.uploadPublishDerivative,
        sleep: options.sleep,
        onBeforeDispatch: async () => {
          let markRes: { count: number };
          try {
            markRes = await db.publishAttempt.updateMany({
              where: scopeByOrg(ctx, {
                id: target.attemptId,
                status: PublishAttemptStatus.CLAIMED,
                dispatchedAt: null,
              }),
              data: { dispatchedAt: new Date() },
            });
          } catch {
            throw new PublishPreDispatchError(
              "Could not record dispatch marker before sending request to the platform. You may safely retry.",
            );
          }
          if (markRes.count !== 1) {
            throw new PublishClaimLostError();
          }
          dispatched = true;
        },
      });
    } catch (err) {
      if (err instanceof PublishClaimLostError) {
        throw new PublishConflictError("Publish claim expired before dispatch.");
      }

      if (err instanceof PublishPreDispatchError) {
        abortRemainingDispatch = true;
        try {
          await recordTargetFailure(db, ctx, target, {
            status: PublishAttemptStatus.FAILED,
            retryClass: PublishRetryClass.TRANSIENT,
            providerErrorCode: "PRE_DISPATCH_ERROR",
            errorMessage: err.message,
          });
        } catch {
          // Leave dispatchedAt = null so stale claim recovery treats it as retryable.
        }
        continue;
      }

      if (err instanceof PlatformUnsupportedOperationError) {
        await recordTargetFailure(db, ctx, target, {
          status: PublishAttemptStatus.FAILED,
          retryClass: PublishRetryClass.PERMANENT,
          providerErrorCode: "UNSUPPORTED_PLATFORM",
          errorMessage: err.message,
        });
        continue;
      }

      if (
        err instanceof FacebookPublishValidationError ||
        err instanceof PlatformPublishValidationError
      ) {
        await recordTargetFailure(db, ctx, target, {
          status: PublishAttemptStatus.FAILED,
          retryClass: PublishRetryClass.PERMANENT,
          providerErrorCode: "VALIDATION_ERROR",
          errorMessage: err.message,
        });
        continue;
      }

      if (
        err instanceof FacebookPublishProviderError ||
        err instanceof PlatformPublishProviderError
      ) {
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
        status: dispatched ? PublishAttemptStatus.UNCERTAIN : PublishAttemptStatus.FAILED,
        retryClass: dispatched ? PublishRetryClass.UNCERTAIN : PublishRetryClass.TRANSIENT,
        providerErrorCode: dispatched ? "UNKNOWN" : "PRE_DISPATCH_ERROR",
        errorMessage: dispatched
          ? "An unexpected error occurred while publishing. Verify on the platform before retrying."
          : "An unexpected error occurred before sending the request to the platform. You may safely retry.",
      });
      continue;
    }

    // TX2 runs strictly outside the provider catch block so a DB persistence failure
    // never discards real provider evidence or triggers a blind retry.
    const publishedAt = new Date();
    try {
      await db.$transaction(async (tx) => {
        await tx.publishAttempt.updateMany({
          where: scopeByOrg(ctx, {
            id: target.attemptId,
            status: PublishAttemptStatus.CLAIMED,
          }),
          data: {
            status: PublishAttemptStatus.SUCCEEDED,
            retryClass: PublishRetryClass.NONE,
            platformPostId: publishResult.platformPostId,
            platformPostUrl: publishResult.platformPostUrl,
            responseMeta: publishResult.responseMeta as Prisma.InputJsonValue,
            errorMessage: null,
            providerErrorCode: null,
            finishedAt: publishedAt,
          },
        });
        await tx.postTarget.updateMany({
          where: scopeByOrg(ctx, {
            id: target.targetId,
            status: PostTargetStatus.PUBLISHING,
          }),
          data: {
            status: PostTargetStatus.PUBLISHED,
            platformPostId: publishResult.platformPostId,
            platformPostUrl: publishResult.platformPostUrl,
            publishedAt,
            errorMessage: null,
          },
        });
      }, TX_OPTIONS);
    } catch (persistErr) {
      abortRemainingDispatch = true;
      console.error("Publish confirmation persistence failed", {
        organizationId: ctx.organizationId,
        postId,
        targetId: target.targetId,
        attemptId: target.attemptId,
        platformPostId: publishResult.platformPostId,
        errorName: persistErr instanceof Error ? persistErr.name : "UnknownError",
      });

      const fallbackMessage =
        "Post may have been published on the platform, but saving the confirmation failed. Verify on the platform before retrying.";
      try {
        await db.publishAttempt.updateMany({
          where: scopeByOrg(ctx, {
            id: target.attemptId,
            status: PublishAttemptStatus.CLAIMED,
          }),
          data: {
            status: PublishAttemptStatus.UNCERTAIN,
            retryClass: PublishRetryClass.UNCERTAIN,
            providerErrorCode: "PERSISTENCE_FAILED",
            platformPostId: publishResult.platformPostId,
            platformPostUrl: publishResult.platformPostUrl,
            responseMeta: publishResult.responseMeta as Prisma.InputJsonValue,
            errorMessage: fallbackMessage,
            finishedAt: publishedAt,
          },
        });
        await db.postTarget.updateMany({
          where: scopeByOrg(ctx, {
            id: target.targetId,
            status: PostTargetStatus.PUBLISHING,
          }),
          data: {
            status: PostTargetStatus.FAILED,
            errorMessage: fallbackMessage,
          },
        });
      } catch {
        unrecoverablePersistenceError = true;
      }
    }
  }

  if (unrecoverablePersistenceError) {
    throw new PublishPersistenceError();
  }

  // Phase 3: Recompute parent Post status accurately from persisted target statuses
  // and mark the idempotency record COMPLETED.
  const finalized = await db.$transaction(async (tx) => {
    const targets = await tx.postTarget.findMany({
      where: scopeByOrg(ctx, { postId }),
      select: { status: true },
    });
    const nextPostStatus = computeParentPostStatus(targets.map((t) => t.status));

    await tx.post.updateMany({
      where: scopeByOrg(ctx, { id: postId, status: PostStatus.PUBLISHING }),
      data: { status: nextPostStatus },
    });

    if (options.requestIdempotencyKey) {
      await tx.publishIdempotencyRecord.updateMany({
        where: scopeByOrg(ctx, {
          idempotencyKey: options.requestIdempotencyKey,
          status: PublishIdempotencyStatus.IN_PROGRESS,
        }),
        data: {
          status: PublishIdempotencyStatus.COMPLETED,
          completedAt: new Date(),
        },
      });
    }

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
      where: scopeByOrg(ctx, {
        id: target.attemptId,
        status: PublishAttemptStatus.CLAIMED,
      }),
      data: {
        status: input.status,
        retryClass: input.retryClass,
        providerErrorCode: input.providerErrorCode,
        errorMessage: input.errorMessage,
        finishedAt,
      },
    });
    await tx.postTarget.updateMany({
      where: scopeByOrg(ctx, {
        id: target.targetId,
        status: PostTargetStatus.PUBLISHING,
      }),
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
