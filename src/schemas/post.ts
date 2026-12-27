import { z } from "zod";
import {
  SUPPORTED_PLATFORMS,
  type AccountPublishCapabilityState,
  type SupportedPlatform,
} from "@/config/platforms";
import { mediaIdSchema, type MediaItemDTO } from "./media";

export const POST_TITLE_MAX = 160;
export const POST_CAPTION_MAX = 5000;
export const POST_TARGET_OVERRIDE_MAX = 5000;
export const POST_MAX_MEDIA = 10;
export const POST_MAX_TARGETS = 20;

export const POST_STATUS_VALUES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "SCHEDULED",
  "PUBLISHING",
  "PUBLISHED",
  "PARTIALLY_FAILED",
  "FAILED",
  "CANCELLED",
] as const;

export type PostStatusValue = (typeof POST_STATUS_VALUES)[number];

export const POST_STATUS_LABELS: Record<PostStatusValue, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  SCHEDULED: "Scheduled",
  PUBLISHING: "Publishing",
  PUBLISHED: "Published",
  PARTIALLY_FAILED: "Partially failed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

export type ApprovalDecisionValue = "PENDING" | "APPROVED" | "REJECTED";
export type PostTargetStatusValue =
  | "QUEUED"
  | "PUBLISHING"
  | "PUBLISHED"
  | "DEMO_PUBLISHED"
  | "FAILED"
  | "CANCELLED";
export type PublishAttemptStatusValue = "CLAIMED" | "SUCCEEDED" | "FAILED" | "UNCERTAIN";
export type PublishRetryClassValue =
  | "NONE"
  | "TRANSIENT"
  | "RATE_LIMITED"
  | "AUTH_REQUIRED"
  | "PERMANENT"
  | "UNCERTAIN";

const safeIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, "Invalid identifier.");

export const postIdSchema = safeIdSchema;

const plannedForSchema = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((val) => (val === undefined || val === null || val === "" ? null : val))
  .refine((val) => {
    if (val === null) return true;
    const parsed = new Date(val);
    if (Number.isNaN(parsed.getTime())) return false;
    const year = parsed.getUTCFullYear();
    return year >= 2020 && year <= 2100;
  }, "Planned date must be a valid date between 2020 and 2100.");

const titleSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => val === null || val.length <= POST_TITLE_MAX, {
    message: `Title must be ${POST_TITLE_MAX} characters or fewer.`,
  });

const captionSchema = z
  .string()
  .trim()
  .min(1, "Caption is required to save a draft.")
  .max(POST_CAPTION_MAX, `Caption must be ${POST_CAPTION_MAX} characters or fewer.`);

const socialAccountIdsSchema = z
  .array(safeIdSchema)
  .max(POST_MAX_TARGETS, `Select at most ${POST_MAX_TARGETS} social accounts.`)
  .optional()
  .default([])
  .transform((ids) => [...new Set(ids)]);

const targetOverrideValueSchema = z
  .union([z.string(), z.null()])
  .transform((val) => {
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => val === null || val.length <= POST_TARGET_OVERRIDE_MAX, {
    message: `Platform caption override must be ${POST_TARGET_OVERRIDE_MAX} characters or fewer.`,
  });

const targetOverridesSchema = z
  .record(safeIdSchema, targetOverrideValueSchema)
  .optional()
  .default({})
  .refine((rec) => Object.keys(rec).length <= POST_MAX_TARGETS, {
    message: `Provide at most ${POST_MAX_TARGETS} platform caption overrides.`,
  });

const mediaIdsSchema = z
  .array(mediaIdSchema)
  .max(POST_MAX_MEDIA, `Attach at most ${POST_MAX_MEDIA} media items.`)
  .optional()
  .default([])
  .transform((ids) => [...new Set(ids)]);

export const createDraftPostSchema = z.object({
  title: titleSchema,
  content: captionSchema,
  socialAccountIds: socialAccountIdsSchema,
  targetOverrides: targetOverridesSchema,
  mediaIds: mediaIdsSchema,
  plannedFor: plannedForSchema,
});

export const updateDraftPostSchema = createDraftPostSchema;

export type CreateDraftPostInput = z.infer<typeof createDraftPostSchema>;
export type UpdateDraftPostInput = z.infer<typeof updateDraftPostSchema>;

export const postListFilterSchema = z.object({
  q: z.string().trim().max(120, "Search query is too long.").optional(),
  status: z.enum(["all", ...POST_STATUS_VALUES]).optional().default("all"),
  platform: z.enum(["all", ...SUPPORTED_PLATFORMS]).optional().default("all"),
});

export type PostListFilter = z.infer<typeof postListFilterSchema>;

export type EligibleSocialAccountDTO = {
  id: string;
  platform: SupportedPlatform;
  displayName: string;
  handle: string | null;
  accountType: string | null;
  avatarUrl: string | null;
  status: "ACTIVE" | "REAUTH_REQUIRED" | "REVOKED" | "DISABLED";
  lastVerifiedAtIso: string | null;
  publishCapabilityState?: AccountPublishCapabilityState;
  publishCapabilityLabel?: string;
};

export type PostTargetDTO = {
  id: string;
  socialAccountId: string;
  platform: SupportedPlatform;
  displayName: string;
  handle: string | null;
  contentOverride: string | null;
  accountStatus: "ACTIVE" | "REAUTH_REQUIRED" | "REVOKED" | "DISABLED";
  status: PostTargetStatusValue;
  platformPostId: string | null;
  platformPostUrl: string | null;
  publishedAtIso: string | null;
  errorMessage: string | null;
  attemptCount: number;
  hasPublishPermission: boolean;
  canPublishPlatform: boolean;
  publishCapabilityState: AccountPublishCapabilityState;
  publishCapabilityReason: string | null;
  publishUpgradePath: string | null;
};

export type PublishAttemptDTO = {
  id: string;
  postTargetId: string;
  attemptNumber: number;
  status: PublishAttemptStatusValue;
  retryClass: PublishRetryClassValue;
  providerErrorCode: string | null;
  errorMessage: string | null;
  platformPostId: string | null;
  platformPostUrl: string | null;
  dispatchedAtIso?: string | null;
  startedAtIso: string;
  finishedAtIso: string | null;
};

export type PostApprovalDTO = {
  id: string;
  decision: ApprovalDecisionValue;
  comment: string | null;
  requestedById: string;
  requestedByLabel: string;
  reviewerId: string | null;
  reviewerLabel: string | null;
  createdAtIso: string;
  decidedAtIso: string | null;
};

export type PostItemDTO = {
  id: string;
  title: string | null;
  content: string;
  status: PostStatusValue;
  plannedForIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  authorId: string;
  authorLabel: string;
  targets: PostTargetDTO[];
  media: MediaItemDTO[];
  approvals: PostApprovalDTO[];
  attempts: PublishAttemptDTO[];
};

export type PostSummaryDTO = {
  totalCount: number;
  draftCount: number;
  pendingApprovalCount: number;
  approvedCount: number;
  rejectedCount: number;
  publishedCount: number;
  failedCount: number;
  plannedCount: number;
  withMediaCount: number;
};
