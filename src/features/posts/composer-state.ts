import { SUPPORTED_PLATFORMS, type SupportedPlatform } from "@/config/platforms";
import { PLATFORM_CONSTRAINTS, type PlatformValidationIssue } from "@/lib/platform-validation";
import type { AiPlatformSuggestionDTO } from "@/schemas/ai";
import type { EligibleSocialAccountDTO, PostItemDTO } from "@/schemas/post";

/**
 * Per-account caption override map keyed by `socialAccountId`.
 * Presence of a key indicates the user has customized that platform's version
 * independently of the original post caption.
 */
export type ComposerTargetOverrideMap = Record<string, string>;

/**
 * Clean seam for a future AI caption-adaptation integration.
 * No AI generation is wired in Stage 2; this type only defines the contract.
 */
export type PlatformCaptionSuggestion = {
  socialAccountId: string;
  caption: string;
};

export type RemovedTargetAccount = {
  id: string;
  displayName: string;
  platform: SupportedPlatform;
};

/**
 * Populates the override map only for targets that already have a non-empty
 * persisted `contentOverride`.
 */
export function initializeComposerOverrides(
  targets: readonly { socialAccountId: string; contentOverride: string | null }[],
): ComposerTargetOverrideMap {
  const initial: ComposerTargetOverrideMap = {};
  for (const target of targets) {
    if (target.contentOverride && target.contentOverride.trim().length > 0) {
      initial[target.socialAccountId] = target.contentOverride;
    }
  }
  return initial;
}

/**
 * Filters an edited post's target accounts against the workspace's currently
 * eligible connected accounts so disconnected/ineligible accounts are surfaced
 * honestly instead of causing opaque save errors.
 */
export function resolveInitialSelectedAccounts(
  editingPost: PostItemDTO | null,
  eligibleAccounts: readonly EligibleSocialAccountDTO[],
): {
  selectedIds: string[];
  removedAccounts: RemovedTargetAccount[];
} {
  if (!editingPost) {
    return { selectedIds: [], removedAccounts: [] };
  }

  const eligibleIdSet = new Set(eligibleAccounts.map((account) => account.id));
  const selectedIds: string[] = [];
  const removedAccounts: RemovedTargetAccount[] = [];

  for (const target of editingPost.targets) {
    if (eligibleIdSet.has(target.socialAccountId)) {
      if (!selectedIds.includes(target.socialAccountId)) {
        selectedIds.push(target.socialAccountId);
      }
    } else {
      removedAccounts.push({
        id: target.socialAccountId,
        displayName: target.displayName,
        platform: target.platform,
      });
    }
  }

  return { selectedIds, removedAccounts };
}

/**
 * Returns true when the given account has been independently customized.
 */
export function isPlatformCustomized(
  overrides: ComposerTargetOverrideMap,
  accountId: string,
): boolean {
  return Object.prototype.hasOwnProperty.call(overrides, accountId);
}

/**
 * Returns the text shown in the per-platform editor textarea.
 * Uncustomized platforms dynamically mirror `baseContent`.
 */
export function getPlatformEditorValue(
  baseContent: string,
  overrides: ComposerTargetOverrideMap,
  accountId: string,
): string {
  return isPlatformCustomized(overrides, accountId) ? overrides[accountId] : baseContent;
}

/**
 * Immutably sets a single platform's caption override without affecting any
 * other platform's version or the original caption.
 */
export function setPlatformCaptionOverride(
  overrides: ComposerTargetOverrideMap,
  accountId: string,
  nextValue: string,
): ComposerTargetOverrideMap {
  return {
    ...overrides,
    [accountId]: nextValue,
  };
}

/**
 * Immutably removes a single platform's override so it inherits the original
 * caption again.
 */
export function resetPlatformCaptionOverride(
  overrides: ComposerTargetOverrideMap,
  accountId: string,
): ComposerTargetOverrideMap {
  if (!isPlatformCustomized(overrides, accountId)) {
    return overrides;
  }
  const next: ComposerTargetOverrideMap = { ...overrides };
  delete next[accountId];
  return next;
}

/**
 * Applies a caption suggestion for a single target account.
 * Delegates to `setPlatformCaptionOverride` so future AI integrations reuse
 * the exact same isolated override model.
 */
export function applyPlatformCaptionSuggestion(
  overrides: ComposerTargetOverrideMap,
  suggestion: PlatformCaptionSuggestion,
): ComposerTargetOverrideMap {
  return setPlatformCaptionOverride(overrides, suggestion.socialAccountId, suggestion.caption);
}

/**
 * Formats an AI platform suggestion with its hashtags appended when they fit
 * cleanly inside the platform's documented character limit.
 */
export function formatAiSuggestionCaption(
  suggestion: Pick<AiPlatformSuggestionDTO, "platform" | "caption" | "hashtags">,
): string {
  const base = suggestion.caption.trim();
  const maxLen = PLATFORM_CONSTRAINTS[suggestion.platform].maxCaptionLength;
  const lowerBase = base.toLowerCase();
  const newTags: string[] = [];
  const seen = new Set<string>();

  for (const raw of suggestion.hashtags) {
    const cleaned = raw.trim().replace(/^#+/, "").replace(/\s+/g, "");
    if (!cleaned) continue;
    const tag = `#${cleaned}`;
    const key = tag.toLowerCase();
    if (seen.has(key) || lowerBase.includes(key)) continue;
    seen.add(key);
    newTags.push(tag);
  }

  if (newTags.length === 0) return base;
  const withTags = `${base}\n\n${newTags.join(" ")}`;
  return withTags.length <= maxLen ? withTags : base;
}

/**
 * Applies a platform-level AI caption suggestion to every currently selected
 * account of that platform without modifying any other platform's overrides.
 */
export function applyPlatformAiSuggestionToAccounts(
  overrides: ComposerTargetOverrideMap,
  accounts: readonly Pick<EligibleSocialAccountDTO, "id" | "platform">[],
  selectedAccountIds: readonly string[],
  platform: SupportedPlatform,
  caption: string,
): ComposerTargetOverrideMap {
  const selectedSet = new Set(selectedAccountIds);
  let next = overrides;
  for (const account of accounts) {
    if (account.platform === platform && selectedSet.has(account.id)) {
      next = applyPlatformCaptionSuggestion(next, {
        socialAccountId: account.id,
        caption,
      });
    }
  }
  return next;
}

/**
 * Builds the sanitized `targetOverrides` API payload for currently selected
 * accounts only. Trims values and maps empty or unmodified entries to `null`.
 */
export function buildSanitizedTargetOverrides(
  selectedAccountIds: readonly string[],
  overrides: ComposerTargetOverrideMap,
): Record<string, string | null> {
  const sanitized: Record<string, string | null> = {};
  for (const accountId of selectedAccountIds) {
    if (!isPlatformCustomized(overrides, accountId)) {
      sanitized[accountId] = null;
      continue;
    }
    const trimmed = overrides[accountId].trim();
    sanitized[accountId] = trimmed.length > 0 ? trimmed : null;
  }
  return sanitized;
}

/**
 * Summarizes validation issues for a single target account without conflating
 * it with other selected accounts.
 */
export function getAccountValidationSummary(
  issues: readonly PlatformValidationIssue[],
  accountId: string,
): {
  errors: PlatformValidationIssue[];
  warnings: PlatformValidationIssue[];
  isValid: boolean;
} {
  const errors: PlatformValidationIssue[] = [];
  const warnings: PlatformValidationIssue[] = [];

  for (const issue of issues) {
    if (issue.socialAccountId !== accountId) continue;
    if (issue.severity === "error") {
      errors.push(issue);
    } else {
      warnings.push(issue);
    }
  }

  return {
    errors,
    warnings,
    isValid: errors.length === 0,
  };
}

/**
 * Returns the first selected account ID that has a blocking validation error,
 * or `null` if all selected targets are valid.
 */
export function getFirstInvalidAccountId(
  selectedAccountIds: readonly string[],
  issues: readonly PlatformValidationIssue[],
): string | null {
  const errorAccountIds = new Set(
    issues.filter((issue) => issue.severity === "error").map((issue) => issue.socialAccountId),
  );
  for (const accountId of selectedAccountIds) {
    if (errorAccountIds.has(accountId)) {
      return accountId;
    }
  }
  return null;
}

/**
 * Returns only platforms that exist among connected eligible accounts or
 * existing workspace posts, ordered by `SUPPORTED_PLATFORMS`.
 */
export function formatAvailableFilterPlatforms(
  eligibleAccounts: readonly EligibleSocialAccountDTO[],
  posts: readonly PostItemDTO[],
): SupportedPlatform[] {
  const present = new Set<SupportedPlatform>();
  for (const account of eligibleAccounts) {
    present.add(account.platform);
  }
  for (const post of posts) {
    for (const target of post.targets) {
      present.add(target.platform);
    }
  }
  return SUPPORTED_PLATFORMS.filter((platform) => present.has(platform));
}
