import { describe, expect, it } from "vitest";
import {
  applyPlatformAiSuggestionToAccounts,
  applyPlatformCaptionSuggestion,
  buildSanitizedTargetOverrides,
  formatAiSuggestionCaption,
  formatAvailableFilterPlatforms,
  getAccountValidationSummary,
  getFirstInvalidAccountId,
  getPlatformEditorValue,
  initializeComposerOverrides,
  isPlatformCustomized,
  resetPlatformCaptionOverride,
  resolveInitialSelectedAccounts,
  setPlatformCaptionOverride,
} from "@/features/posts/composer-state";
import type { PlatformValidationIssue } from "@/lib/platform-validation";
import type { EligibleSocialAccountDTO, PostItemDTO } from "@/schemas/post";

function makeAccount(
  overrides: Partial<EligibleSocialAccountDTO> & Pick<EligibleSocialAccountDTO, "id" | "platform">,
): EligibleSocialAccountDTO {
  return {
    displayName: `${overrides.platform} Account`,
    handle: "acme",
    accountType: null,
    avatarUrl: null,
    status: "ACTIVE",
    lastVerifiedAtIso: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
}

function makePost(targets: PostItemDTO["targets"]): PostItemDTO {
  return {
    id: "p_1",
    title: "Test Post",
    content: "Original caption",
    status: "DRAFT",
    plannedForIso: null,
    createdAtIso: "2026-12-20T10:00:00.000Z",
    updatedAtIso: "2026-12-20T10:00:00.000Z",
    authorId: "u_1",
    authorLabel: "Owner",
    targets,
    media: [],
    approvals: [],
    attempts: [],
  };
}

describe("composer-state helper", () => {
  it("strips disconnected/ineligible accounts when editing and reports removedAccounts", () => {
    const fb = makeAccount({ id: "acc_fb", platform: "FACEBOOK", displayName: "Acme FB" });
    const ig = makeAccount({ id: "acc_ig", platform: "INSTAGRAM", displayName: "Acme IG" });

    const post = makePost([
      {
        id: "t_1",
        socialAccountId: "acc_fb",
        platform: "FACEBOOK",
        displayName: "Acme FB",
        handle: "acmefb",
        contentOverride: null,
        accountStatus: "ACTIVE",
        status: "QUEUED",
        platformPostId: null,
        platformPostUrl: null,
        publishedAtIso: null,
        errorMessage: null,
        attemptCount: 0,
        hasPublishPermission: true,
        canPublishPlatform: true,
        publishCapabilityState: "ready_for_publishing",
        publishCapabilityReason: null,
        publishUpgradePath: null,
      },
      {
        id: "t_2",
        socialAccountId: "acc_revoked",
        platform: "LINKEDIN",
        displayName: "Old LinkedIn",
        handle: "old-li",
        contentOverride: "Old custom text",
        accountStatus: "REVOKED",
        status: "QUEUED",
        platformPostId: null,
        platformPostUrl: null,
        publishedAtIso: null,
        errorMessage: null,
        attemptCount: 0,
        hasPublishPermission: false,
        canPublishPlatform: false,
        publishCapabilityState: "planned_unavailable",
        publishCapabilityReason: null,
        publishUpgradePath: null,
      },
    ]);

    expect(resolveInitialSelectedAccounts(null, [fb, ig])).toEqual({
      selectedIds: [],
      removedAccounts: [],
    });

    expect(resolveInitialSelectedAccounts(post, [fb, ig])).toEqual({
      selectedIds: ["acc_fb"],
      removedAccounts: [{ id: "acc_revoked", displayName: "Old LinkedIn", platform: "LINKEDIN" }],
    });
  });

  it("isolates per-platform caption edits and resets cleanly without overwriting other platforms", () => {
    const initial = initializeComposerOverrides([
      { socialAccountId: "acc_fb", contentOverride: null },
      { socialAccountId: "acc_ig", contentOverride: "   " },
      { socialAccountId: "acc_x", contentOverride: "Short X version" },
    ]);

    expect(initial).toEqual({ acc_x: "Short X version" });
    expect(isPlatformCustomized(initial, "acc_fb")).toBe(false);
    expect(isPlatformCustomized(initial, "acc_ig")).toBe(false);
    expect(isPlatformCustomized(initial, "acc_x")).toBe(true);

    // Uncustomized platforms follow baseContent dynamically.
    expect(getPlatformEditorValue("Base v1", initial, "acc_fb")).toBe("Base v1");
    expect(getPlatformEditorValue("Base v2", initial, "acc_fb")).toBe("Base v2");
    expect(getPlatformEditorValue("Base v2", initial, "acc_x")).toBe("Short X version");

    // Editing Instagram does not overwrite Facebook or X.
    const withIg = setPlatformCaptionOverride(initial, "acc_ig", "Custom IG caption");
    expect(withIg).toEqual({
      acc_x: "Short X version",
      acc_ig: "Custom IG caption",
    });
    expect(getPlatformEditorValue("Base v2", withIg, "acc_fb")).toBe("Base v2");
    expect(getPlatformEditorValue("Base v2", withIg, "acc_x")).toBe("Short X version");

    // Suggestion seam delegates cleanly to per-platform override.
    const withSuggestion = applyPlatformCaptionSuggestion(withIg, {
      socialAccountId: "acc_fb",
      caption: "Adapted FB caption",
    });
    expect(withSuggestion.acc_fb).toBe("Adapted FB caption");
    expect(withSuggestion.acc_ig).toBe("Custom IG caption");
    expect(withSuggestion.acc_x).toBe("Short X version");

    // Resetting one platform restores inheritance without touching others.
    const afterReset = resetPlatformCaptionOverride(withSuggestion, "acc_ig");
    expect(isPlatformCustomized(afterReset, "acc_ig")).toBe(false);
    expect(getPlatformEditorValue("Base v3", afterReset, "acc_ig")).toBe("Base v3");
    expect(afterReset.acc_fb).toBe("Adapted FB caption");
    expect(afterReset.acc_x).toBe("Short X version");
  });

  it("keeps empty customized overrides while editing and sanitizes them to null for the API", () => {
    const overrides = setPlatformCaptionOverride(
      { acc_fb: "  FB trimmed  ", acc_unselected: "Should be dropped" },
      "acc_ig",
      "   ",
    );

    expect(isPlatformCustomized(overrides, "acc_ig")).toBe(true);
    expect(getPlatformEditorValue("Original", overrides, "acc_ig")).toBe("   ");

    expect(buildSanitizedTargetOverrides(["acc_fb", "acc_ig", "acc_x"], overrides)).toEqual({
      acc_fb: "FB trimmed",
      acc_ig: null,
      acc_x: null,
    });
  });

  it("isolates validation issues per account and returns the first invalid account ID", () => {
    const issues: PlatformValidationIssue[] = [
      {
        socialAccountId: "acc_ig",
        platform: "INSTAGRAM",
        displayName: "Acme IG",
        severity: "warning",
        code: "MEDIA_REQUIRED_FOR_PUBLISH",
        message: "Instagram requires media.",
      },
      {
        socialAccountId: "acc_x",
        platform: "X",
        displayName: "Acme X",
        severity: "error",
        code: "CAPTION_TOO_LONG",
        message: "Too long for X.",
      },
    ];

    expect(getAccountValidationSummary(issues, "acc_fb")).toEqual({
      errors: [],
      warnings: [],
      isValid: true,
    });
    expect(getAccountValidationSummary(issues, "acc_ig")).toEqual({
      errors: [],
      warnings: [issues[0]],
      isValid: true,
    });
    expect(getAccountValidationSummary(issues, "acc_x")).toEqual({
      errors: [issues[1]],
      warnings: [],
      isValid: false,
    });

    expect(getFirstInvalidAccountId(["acc_fb", "acc_ig", "acc_x"], issues)).toBe("acc_x");
    expect(getFirstInvalidAccountId(["acc_fb", "acc_ig"], issues)).toBeNull();
  });

  it("only returns platforms present in connected accounts or existing posts", () => {
    const fb = makeAccount({ id: "acc_fb", platform: "FACEBOOK" });
    const postWithIg = makePost([
      {
        id: "t_1",
        socialAccountId: "acc_ig",
        platform: "INSTAGRAM",
        displayName: "Old IG",
        handle: "oldig",
        contentOverride: null,
        accountStatus: "ACTIVE",
        status: "QUEUED",
        platformPostId: null,
        platformPostUrl: null,
        publishedAtIso: null,
        errorMessage: null,
        attemptCount: 0,
        hasPublishPermission: false,
        canPublishPlatform: false,
        publishCapabilityState: "connected_not_authorized_for_publishing",
        publishCapabilityReason: null,
        publishUpgradePath: null,
      },
    ]);

    expect(formatAvailableFilterPlatforms([], [])).toEqual([]);
    expect(formatAvailableFilterPlatforms([fb], [])).toEqual(["FACEBOOK"]);
    expect(formatAvailableFilterPlatforms([fb], [postWithIg])).toEqual(["INSTAGRAM", "FACEBOOK"]);
  });

  it("maps platform AI suggestions only to selected accounts of that platform and formats hashtags safely", () => {
    const fb1 = makeAccount({ id: "acc_fb_1", platform: "FACEBOOK" });
    const fb2 = makeAccount({ id: "acc_fb_2", platform: "FACEBOOK" });
    const fbUnselected = makeAccount({ id: "acc_fb_3", platform: "FACEBOOK" });
    const ig = makeAccount({ id: "acc_ig", platform: "INSTAGRAM" });

    const initial = { acc_ig: "Keep my custom Instagram caption" };
    const formatted = formatAiSuggestionCaption({
      platform: "FACEBOOK",
      caption: "Autumn roast arrives Friday.",
      hashtags: ["AutumnRoast", "#autumnroast", "LocalCoffee"],
    });
    expect(formatted).toBe("Autumn roast arrives Friday.\n\n#AutumnRoast #LocalCoffee");

    // Hashtags that would exceed X's 280-char limit are omitted instead of overflowing.
    const longX = "x".repeat(275);
    expect(
      formatAiSuggestionCaption({
        platform: "X",
        caption: longX,
        hashtags: ["#TooLongForX"],
      }),
    ).toBe(longX);

    const updated = applyPlatformAiSuggestionToAccounts(
      initial,
      [fb1, fb2, fbUnselected, ig],
      ["acc_fb_1", "acc_fb_2", "acc_ig"],
      "FACEBOOK",
      formatted,
    );

    expect(updated).toEqual({
      acc_ig: "Keep my custom Instagram caption",
      acc_fb_1: formatted,
      acc_fb_2: formatted,
    });
    expect(updated).not.toHaveProperty("acc_fb_3");
  });
});
