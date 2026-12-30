import { PLATFORM_META, type SupportedPlatform } from "@/config/platforms";

export type PlatformMediaType = "IMAGE" | "VIDEO";

export type PlatformConstraint = {
  /** Maximum caption/commentary character count enforced by the platform (or composer cap). */
  maxCaptionLength: number;
  /** Note documenting the source/basis of the character limit. */
  captionLimitNote: string;
  /** Maximum number of images supported in a single post (0 = images not supported). */
  maxImages: number;
  /** Media types supported by the platform API. */
  supportedMediaTypes: readonly PlatformMediaType[];
  /** Whether publishing a feed post requires at least one media item. */
  requiresMediaForPublish: boolean;
  /** Recommended/required image MIME types for live API publishing, when constrained. */
  recommendedImageMimes?: readonly string[];
};

/**
 * Documented platform constraints used for honest, per-target composer validation.
 * Limits are never invented — where a platform's API allows far more than the
 * app's composer cap (e.g. Facebook Graph API 63,206 chars), `captionLimitNote` states it.
 */
export const PLATFORM_CONSTRAINTS: Record<SupportedPlatform, PlatformConstraint> = {
  INSTAGRAM: {
    maxCaptionLength: 2200,
    captionLimitNote: "Instagram Graph API caption limit",
    maxImages: 10,
    supportedMediaTypes: ["IMAGE", "VIDEO"],
    requiresMediaForPublish: true,
    recommendedImageMimes: ["image/jpeg"],
  },
  FACEBOOK: {
    maxCaptionLength: 5000,
    captionLimitNote: "App composer cap (Meta Graph API allows up to 63,206 characters)",
    maxImages: 10,
    supportedMediaTypes: ["IMAGE", "VIDEO"],
    requiresMediaForPublish: false,
  },
  LINKEDIN: {
    maxCaptionLength: 3000,
    captionLimitNote: "LinkedIn Posts API commentary limit",
    maxImages: 9,
    supportedMediaTypes: ["IMAGE", "VIDEO"],
    requiresMediaForPublish: false,
  },
  YOUTUBE: {
    maxCaptionLength: 5000,
    captionLimitNote: "YouTube Data API v3 description limit",
    maxImages: 0,
    supportedMediaTypes: ["VIDEO"],
    requiresMediaForPublish: true,
  },
  X: {
    maxCaptionLength: 280,
    captionLimitNote: "Standard X post limit",
    maxImages: 4,
    supportedMediaTypes: ["IMAGE", "VIDEO"],
    requiresMediaForPublish: false,
  },
};

export type PlatformValidationIssueCode =
  | "CAPTION_TOO_LONG"
  | "TOO_MANY_MEDIA"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "MEDIA_FORMAT_ADVISORY"
  | "MEDIA_REQUIRED_FOR_PUBLISH";

export type PlatformValidationIssue = {
  socialAccountId: string;
  platform: SupportedPlatform;
  displayName: string;
  severity: "error" | "warning";
  code: PlatformValidationIssueCode;
  message: string;
};

export function getEffectiveTargetCaption(
  baseContent: string,
  contentOverride: string | null | undefined,
): string {
  const trimmedOverride = contentOverride?.trim() ?? "";
  return trimmedOverride.length > 0 ? trimmedOverride : baseContent.trim();
}

function formatMimeShortLabel(mime: string): string {
  const slash = mime.indexOf("/");
  return (slash >= 0 ? mime.slice(slash + 1) : mime).toUpperCase();
}

export function validatePostForTargets(input: {
  content: string;
  targets: readonly {
    socialAccountId: string;
    platform: SupportedPlatform;
    displayName: string;
    contentOverride?: string | null;
  }[];
  media: readonly {
    id: string;
    name: string;
    type: PlatformMediaType;
    mimeType: string;
  }[];
}): PlatformValidationIssue[] {
  const issues: PlatformValidationIssue[] = [];
  const imageMedia = input.media.filter((m) => m.type === "IMAGE");
  const imageCount = imageMedia.length;

  for (const target of input.targets) {
    const constraint = PLATFORM_CONSTRAINTS[target.platform];
    const platformLabel = PLATFORM_META[target.platform].shortLabel;
    const effectiveCaption = getEffectiveTargetCaption(input.content, target.contentOverride);

    if (effectiveCaption.length > constraint.maxCaptionLength) {
      issues.push({
        socialAccountId: target.socialAccountId,
        platform: target.platform,
        displayName: target.displayName,
        severity: "error",
        code: "CAPTION_TOO_LONG",
        message: `${target.displayName} caption is ${effectiveCaption.length.toLocaleString()} characters, exceeding the ${constraint.maxCaptionLength.toLocaleString()}-character limit (${constraint.captionLimitNote}).`,
      });
    }

    if (!constraint.supportedMediaTypes.includes("IMAGE") && imageCount > 0) {
      issues.push({
        socialAccountId: target.socialAccountId,
        platform: target.platform,
        displayName: target.displayName,
        severity: "warning",
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: `${target.displayName} (${platformLabel}) requires video uploads. Attached images are not supported for ${platformLabel} publishing.`,
      });
    } else if (constraint.maxImages > 0 && imageCount > constraint.maxImages) {
      issues.push({
        socialAccountId: target.socialAccountId,
        platform: target.platform,
        displayName: target.displayName,
        severity: "error",
        code: "TOO_MANY_MEDIA",
        message: `${target.displayName} supports at most ${constraint.maxImages} images per post (${imageCount} attached).`,
      });
    }

    if (constraint.requiresMediaForPublish && input.media.length === 0) {
      issues.push({
        socialAccountId: target.socialAccountId,
        platform: target.platform,
        displayName: target.displayName,
        severity: "warning",
        code: "MEDIA_REQUIRED_FOR_PUBLISH",
        message: `${platformLabel} feed posts require at least 1 media attachment before publishing.`,
      });
    }

    if (constraint.recommendedImageMimes && constraint.recommendedImageMimes.length > 0) {
      const allowed = new Set(constraint.recommendedImageMimes.map((m) => m.toLowerCase()));
      if (imageMedia.some((m) => !allowed.has(m.mimeType.toLowerCase()))) {
        const expected = constraint.recommendedImageMimes.map(formatMimeShortLabel).join("/");
        issues.push({
          socialAccountId: target.socialAccountId,
          platform: target.platform,
          displayName: target.displayName,
          severity: "warning",
          code: "MEDIA_FORMAT_ADVISORY",
          message: `${platformLabel} Graph API requires ${expected} for live image publishing; PNG/WebP files will be automatically converted to JPEG on publish.`,
        });
      }
    }
  }

  return issues;
}
