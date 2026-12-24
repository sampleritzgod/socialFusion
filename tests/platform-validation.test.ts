import { describe, expect, it } from "vitest";
import {
  getEffectiveTargetCaption,
  PLATFORM_CONSTRAINTS,
  validatePostForTargets,
} from "@/lib/platform-validation";

const png = (i: number) => ({
  id: `m_png_${i}`,
  name: `image-${i}.png`,
  type: "IMAGE" as const,
  mimeType: "image/png",
});

const jpeg = (i: number) => ({
  id: `m_jpg_${i}`,
  name: `image-${i}.jpg`,
  type: "IMAGE" as const,
  mimeType: "image/jpeg",
});

describe("platform constraints & per-target validation", () => {
  it("exposes documented limits for all supported platforms", () => {
    expect(PLATFORM_CONSTRAINTS.INSTAGRAM.maxCaptionLength).toBe(2200);
    expect(PLATFORM_CONSTRAINTS.X.maxCaptionLength).toBe(280);
    expect(PLATFORM_CONSTRAINTS.LINKEDIN.maxCaptionLength).toBe(3000);
    expect(PLATFORM_CONSTRAINTS.YOUTUBE.maxCaptionLength).toBe(5000);
    expect(PLATFORM_CONSTRAINTS.FACEBOOK.maxCaptionLength).toBe(5000);
  });

  it("uses trimmed override when provided and falls back to base caption otherwise", () => {
    expect(getEffectiveTargetCaption("Base caption", null)).toBe("Base caption");
    expect(getEffectiveTargetCaption("Base caption", "   ")).toBe("Base caption");
    expect(getEffectiveTargetCaption("Base caption", "  Short X post  ")).toBe("Short X post");
  });

  it("blocks over-limit base captions and allows a shorter per-platform override to pass", () => {
    const longCaption = "a".repeat(300);

    const failing = validatePostForTargets({
      content: longCaption,
      targets: [
        { socialAccountId: "a_x", platform: "X", displayName: "Acme X", contentOverride: null },
        {
          socialAccountId: "a_li",
          platform: "LINKEDIN",
          displayName: "Acme LinkedIn",
          contentOverride: null,
        },
      ],
      media: [],
    });
    expect(failing).toHaveLength(1);
    expect(failing[0]).toMatchObject({
      socialAccountId: "a_x",
      severity: "error",
      code: "CAPTION_TOO_LONG",
    });

    const rescued = validatePostForTargets({
      content: longCaption,
      targets: [
        {
          socialAccountId: "a_x",
          platform: "X",
          displayName: "Acme X",
          contentOverride: "Short launch update!",
        },
      ],
      media: [],
    });
    expect(rescued).toEqual([]);

    const badOverride = validatePostForTargets({
      content: "Short base",
      targets: [
        {
          socialAccountId: "a_ig",
          platform: "INSTAGRAM",
          displayName: "Acme IG",
          contentOverride: "b".repeat(2201),
        },
      ],
      media: [jpeg(1)],
    });
    expect(badOverride).toHaveLength(1);
    expect(badOverride[0]).toMatchObject({
      socialAccountId: "a_ig",
      severity: "error",
      code: "CAPTION_TOO_LONG",
    });
  });

  it("enforces X 4-image limit and flags unsupported image media on YouTube", () => {
    const xTooMany = validatePostForTargets({
      content: "Gallery",
      targets: [{ socialAccountId: "a_x", platform: "X", displayName: "Acme X" }],
      media: [jpeg(1), jpeg(2), jpeg(3), jpeg(4), jpeg(5)],
    });
    expect(xTooMany).toHaveLength(1);
    expect(xTooMany[0]).toMatchObject({
      socialAccountId: "a_x",
      severity: "error",
      code: "TOO_MANY_MEDIA",
    });

    const ytImage = validatePostForTargets({
      content: "Video description",
      targets: [{ socialAccountId: "a_yt", platform: "YOUTUBE", displayName: "Acme YT" }],
      media: [jpeg(1)],
    });
    expect(ytImage).toHaveLength(1);
    expect(ytImage[0]).toMatchObject({
      socialAccountId: "a_yt",
      severity: "warning",
      code: "UNSUPPORTED_MEDIA_TYPE",
    });
  });

  it("warns when Instagram has no media or non-JPEG images, and stays clean for JPEG", () => {
    const noMedia = validatePostForTargets({
      content: "Hello IG",
      targets: [{ socialAccountId: "a_ig", platform: "INSTAGRAM", displayName: "Acme IG" }],
      media: [],
    });
    expect(noMedia.map((i) => i.code)).toEqual(["MEDIA_REQUIRED_FOR_PUBLISH"]);
    expect(noMedia[0]?.severity).toBe("warning");

    const pngMedia = validatePostForTargets({
      content: "Hello IG",
      targets: [{ socialAccountId: "a_ig", platform: "INSTAGRAM", displayName: "Acme IG" }],
      media: [png(1)],
    });
    expect(pngMedia.map((i) => i.code)).toEqual(["MEDIA_FORMAT_ADVISORY"]);
    expect(pngMedia[0]?.severity).toBe("warning");

    const jpgMedia = validatePostForTargets({
      content: "Hello IG",
      targets: [{ socialAccountId: "a_ig", platform: "INSTAGRAM", displayName: "Acme IG" }],
      media: [jpeg(1)],
    });
    expect(jpgMedia).toEqual([]);
  });
});
