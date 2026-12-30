import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeInstagramImageForFeed,
  computeInstagramFeedCropRegion,
} from "@/lib/instagram-media-adaptation";
import {
  ImageProcessingError,
  prepareInstagramFeedImageBuffer,
} from "@/services/media/image-processor";
import { getPlatformIntegration } from "@/services/platforms/registry";
import {
  classifyInstagramError,
  fetchInstagramPublishingLimit,
  INSTAGRAM_MAX_ASPECT_RATIO,
  INSTAGRAM_MAX_IMAGE_BYTES,
  INSTAGRAM_MIN_ASPECT_RATIO,
  InstagramPublishProviderError,
  InstagramPublishValidationError,
  publishToInstagramFeed,
  validateInstagramPublishPayload,
} from "@/services/publishing/instagram-publisher";

const savedVersion = process.env.META_GRAPH_API_VERSION;

beforeEach(() => {
  process.env.META_GRAPH_API_VERSION = "v25.0";
});

afterEach(() => {
  if (savedVersion === undefined) delete process.env.META_GRAPH_API_VERSION;
  else process.env.META_GRAPH_API_VERSION = savedVersion;
  vi.restoreAllMocks();
});

const cloudinaryJpeg = {
  id: "m_ig_jpg",
  name: "photo.jpg",
  type: "IMAGE" as const,
  mimeType: "image/jpeg",
  publicId: "cloudinary:socialfusion/org_a/photo",
  url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/photo.jpg",
  bytes: 120_000,
  width: 1080,
  height: 1080,
};

describe("Instagram publisher payload validation & HTTPS requirements", () => {
  it("accepts valid Cloudinary JPEG and flags PNG/WebP, >8MB JPEG, and out-of-range ratios for automatic adaptation", () => {
    expect(
      validateInstagramPublishPayload({
        effectiveCaption: "Hello Instagram!",
        media: [cloudinaryJpeg],
      }),
    ).toEqual({
      kind: "image",
      caption: "Hello Instagram!",
      photoMediaId: "m_ig_jpg",
      sourceMimeType: "image/jpeg",
      sourceUrl: cloudinaryJpeg.url,
      sourcePublicId: cloudinaryJpeg.publicId,
      needsJpegConversion: false,
      needsAspectAdaptation: false,
      targetAspectPreset: "original",
      dimensionsUnknown: false,
    });

    const pngValidated = validateInstagramPublishPayload({
      effectiveCaption: "PNG post",
      media: [
        {
          ...cloudinaryJpeg,
          id: "m_ig_png",
          name: "photo.png",
          mimeType: "image/png",
          url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/photo.png",
        },
      ],
    });
    expect(pngValidated.needsJpegConversion).toBe(true);
    expect(pngValidated.needsAspectAdaptation).toBe(false);
    expect(pngValidated.targetAspectPreset).toBe("original");

    const largeJpeg = validateInstagramPublishPayload({
      effectiveCaption: "Oversized JPEG",
      media: [{ ...cloudinaryJpeg, bytes: INSTAGRAM_MAX_IMAGE_BYTES + 1024 }],
    });
    expect(largeJpeg.needsJpegConversion).toBe(true);
    expect(largeJpeg.needsAspectAdaptation).toBe(false);

    const tall916 = validateInstagramPublishPayload({
      effectiveCaption: "Tall 9:16",
      media: [{ ...cloudinaryJpeg, width: 1080, height: 1920 }],
    });
    expect(tall916.needsAspectAdaptation).toBe(true);
    expect(tall916.targetAspectPreset).toBe("portrait");
    expect(tall916.needsJpegConversion).toBe(false);

    const widePanoramic = validateInstagramPublishPayload({
      effectiveCaption: "Panoramic",
      media: [{ ...cloudinaryJpeg, width: 2400, height: 800 }],
    });
    expect(widePanoramic.needsAspectAdaptation).toBe(true);
    expect(widePanoramic.targetAspectPreset).toBe("wide");
    expect(widePanoramic.needsJpegConversion).toBe(false);

    const unknownDims = validateInstagramPublishPayload({
      effectiveCaption: "Unknown dimensions",
      media: [{ ...cloudinaryJpeg, width: null, height: null }],
    });
    expect(unknownDims.dimensionsUnknown).toBe(true);
  });

  it("rejects empty media, video, multi-image, >2200 chars, unsupported MIME, and local storage", () => {
    expect(() =>
      validateInstagramPublishPayload({ effectiveCaption: "No image", media: [] }),
    ).toThrow(InstagramPublishValidationError);

    expect(() =>
      validateInstagramPublishPayload({
        effectiveCaption: "Video post",
        media: [{ ...cloudinaryJpeg, type: "VIDEO", mimeType: "video/mp4" }],
      }),
    ).toThrow(InstagramPublishValidationError);

    expect(() =>
      validateInstagramPublishPayload({
        effectiveCaption: "Two photos",
        media: [cloudinaryJpeg, { ...cloudinaryJpeg, id: "m_2" }],
      }),
    ).toThrow(InstagramPublishValidationError);

    expect(() =>
      validateInstagramPublishPayload({
        effectiveCaption: "x".repeat(2201),
        media: [cloudinaryJpeg],
      }),
    ).toThrow(InstagramPublishValidationError);

    expect(() =>
      validateInstagramPublishPayload({
        effectiveCaption: "SVG",
        media: [{ ...cloudinaryJpeg, mimeType: "image/svg+xml" }],
      }),
    ).toThrow(InstagramPublishValidationError);

    expect(() =>
      validateInstagramPublishPayload({
        effectiveCaption: "Local dev asset",
        media: [
          {
            ...cloudinaryJpeg,
            publicId: "local:org_a/12345678-1234-1234-1234-123456789abc.jpg",
            url: "/api/media/m_ig_jpg/file",
          },
        ],
      }),
    ).toThrow(/HTTPS/i);
  });
});

describe("Instagram Graph API publishing flow, quota check, polling & error classification", () => {
  it("checks content_publishing_limit and blocks pre-dispatch when quota is exhausted", async () => {
    const underLimitFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ quota_usage: 3, config: { quota_total: 100, quota_duration: 86400 } }],
        }),
        { status: 200 },
      ),
    );
    expect(
      await fetchInstagramPublishingLimit(
        { igUserId: "17841400001", accessToken: "ig-secret-token" },
        underLimitFetch,
      ),
    ).toEqual({ quotaUsage: 3, quotaTotal: 100, quotaDuration: 86400 });
    expect(String(underLimitFetch.mock.calls[0]?.[0])).toContain(
      "https://graph.facebook.com/v25.0/17841400001/content_publishing_limit",
    );
    expect(String(underLimitFetch.mock.calls[0]?.[0])).not.toContain("ig-secret-token");

    const exhaustedFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ quota_usage: 100, config: { quota_total: 100, quota_duration: 86400 } }],
        }),
        { status: 200 },
      ),
    );
    const onBeforeDispatch = vi.fn();
    await expect(
      publishToInstagramFeed(
        {
          igUserId: "17841400001",
          accessToken: "ig-secret-token",
          imageUrl: cloudinaryJpeg.url,
          caption: "Blocked by quota",
          onBeforeDispatch,
        },
        exhaustedFetch,
      ),
    ).rejects.toMatchObject({
      name: InstagramPublishProviderError.name,
      retryClass: "RATE_LIMITED",
      providerErrorCode: "PUBLISHING_LIMIT_REACHED",
      isUncertain: false,
    });
    expect(onBeforeDispatch).not.toHaveBeenCalled();
    expect(exhaustedFetch).toHaveBeenCalledTimes(1);
  });

  it("executes limit -> container -> poll (IN_PROGRESS -> FINISHED) -> onBeforeDispatch -> media_publish -> permalink", async () => {
    const events: string[] = [];
    const sleep = vi.fn(async () => {
      events.push("sleep");
    });

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) {
        events.push("limit");
        return new Response(
          JSON.stringify({ data: [{ quota_usage: 2, config: { quota_total: 50 } }] }),
          { status: 200 },
        );
      }
      if (s.endsWith("/17841400001/media")) {
        events.push("container");
        return new Response(JSON.stringify({ id: "container_1" }), { status: 200 });
      }
      if (s.includes("/container_1")) {
        const pollCount = events.filter((e) => e === "poll").length;
        events.push("poll");
        return new Response(
          JSON.stringify({
            id: "container_1",
            status_code: pollCount === 0 ? "IN_PROGRESS" : "FINISHED",
          }),
          { status: 200 },
        );
      }
      if (s.endsWith("/17841400001/media_publish")) {
        events.push("publish");
        return new Response(JSON.stringify({ id: "179000123" }), { status: 200 });
      }
      if (s.includes("/179000123")) {
        events.push("permalink");
        return new Response(
          JSON.stringify({
            id: "179000123",
            permalink: "https://www.instagram.com/p/STAGE7REAL/",
            shortcode: "STAGE7REAL",
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    const result = await publishToInstagramFeed(
      {
        igUserId: "17841400001",
        accessToken: "ig-secret-token",
        imageUrl: cloudinaryJpeg.url,
        caption: "Live caption",
        sleep,
        onBeforeDispatch: async () => {
          events.push("fence");
        },
      },
      mockFetch,
    );

    expect(events).toEqual([
      "limit",
      "container",
      "poll",
      "sleep",
      "poll",
      "fence",
      "publish",
      "permalink",
    ]);
    expect(result).toEqual({
      platformPostId: "179000123",
      platformPostUrl: "https://www.instagram.com/p/STAGE7REAL/",
      responseMeta: {
        endpoint: "media_publish",
        containerId: "container_1",
        graphVersion: "v25.0",
        quotaUsage: 2,
        quotaTotal: 50,
      },
    });
    expect(JSON.stringify(result)).not.toContain("ig-secret-token");
  });

  it("handles missing permalink honestly (null), ERROR/EXPIRED/timeout polling, and UNCERTAIN publish failures", async () => {
    const noPermalinkFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) return new Response(JSON.stringify({ id: "c_1" }), { status: 200 });
      if (s.includes("/c_1")) return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
      if (s.endsWith("/media_publish")) return new Response(JSON.stringify({ id: "ig_post_1" }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 404 });
    });
    const noLinkRes = await publishToInstagramFeed(
      { igUserId: "17841400001", accessToken: "tok", imageUrl: cloudinaryJpeg.url, caption: "Hi" },
      noPermalinkFetch,
    );
    expect(noLinkRes.platformPostId).toBe("ig_post_1");
    expect(noLinkRes.platformPostUrl).toBeNull();

    // Container ERROR -> PERMANENT, fence never called.
    const onFence = vi.fn();
    const errorPollFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) return new Response(JSON.stringify({ id: "c_err" }), { status: 200 });
      return new Response(JSON.stringify({ status_code: "ERROR" }), { status: 200 });
    });
    await expect(
      publishToInstagramFeed(
        {
          igUserId: "17841400001",
          accessToken: "tok",
          imageUrl: cloudinaryJpeg.url,
          caption: "Err",
          onBeforeDispatch: onFence,
        },
        errorPollFetch,
      ),
    ).rejects.toMatchObject({ retryClass: "PERMANENT", providerErrorCode: "CONTAINER_ERROR", isUncertain: false });
    expect(onFence).not.toHaveBeenCalled();

    // Container EXPIRED -> TRANSIENT, fence never called.
    const expiredPollFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) return new Response(JSON.stringify({ id: "c_exp" }), { status: 200 });
      return new Response(JSON.stringify({ status_code: "EXPIRED" }), { status: 200 });
    });
    await expect(
      publishToInstagramFeed(
        {
          igUserId: "17841400001",
          accessToken: "tok",
          imageUrl: cloudinaryJpeg.url,
          caption: "Exp",
          onBeforeDispatch: onFence,
        },
        expiredPollFetch,
      ),
    ).rejects.toMatchObject({ retryClass: "TRANSIENT", providerErrorCode: "CONTAINER_EXPIRED", isUncertain: false });

    // Container already PUBLISHED -> UNCERTAIN, fence never called.
    const alreadyPubFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) return new Response(JSON.stringify({ id: "c_pub" }), { status: 200 });
      return new Response(JSON.stringify({ status_code: "PUBLISHED" }), { status: 200 });
    });
    await expect(
      publishToInstagramFeed(
        {
          igUserId: "17841400001",
          accessToken: "tok",
          imageUrl: cloudinaryJpeg.url,
          caption: "Already",
          onBeforeDispatch: onFence,
        },
        alreadyPubFetch,
      ),
    ).rejects.toMatchObject({ retryClass: "UNCERTAIN", providerErrorCode: "CONTAINER_ALREADY_PUBLISHED", isUncertain: true });

    // Bounded poll timeout -> TRANSIENT, fence never called.
    const timeoutPollFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) return new Response(JSON.stringify({ id: "c_wait" }), { status: 200 });
      return new Response(JSON.stringify({ status_code: "IN_PROGRESS" }), { status: 200 });
    });
    await expect(
      publishToInstagramFeed(
        {
          igUserId: "17841400001",
          accessToken: "tok",
          imageUrl: cloudinaryJpeg.url,
          caption: "Slow",
          pollMaxAttempts: 2,
          pollIntervalMs: 1,
          sleep: async () => {},
          onBeforeDispatch: onFence,
        },
        timeoutPollFetch,
      ),
    ).rejects.toMatchObject({ retryClass: "TRANSIENT", providerErrorCode: "CONTAINER_TIMEOUT", isUncertain: false });
    expect(onFence).not.toHaveBeenCalled();

    // Network timeout on media_publish -> UNCERTAIN.
    const publishTimeoutFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) return new Response(JSON.stringify({ id: "c_ok" }), { status: 200 });
      if (s.includes("/c_ok")) return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
      throw new Error("socket hang up");
    });
    await expect(
      publishToInstagramFeed(
        { igUserId: "17841400001", accessToken: "tok", imageUrl: cloudinaryJpeg.url, caption: "Timeout" },
        publishTimeoutFetch,
      ),
    ).rejects.toMatchObject({ retryClass: "UNCERTAIN", isUncertain: true });

    // Non-JSON HTTP 200 on media_publish -> UNCERTAIN.
    const truncated200Fetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) return new Response(JSON.stringify({ id: "c_ok" }), { status: 200 });
      if (s.includes("/c_ok")) return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
      return new Response("<html>truncated", { status: 200 });
    });
    await expect(
      publishToInstagramFeed(
        { igUserId: "17841400001", accessToken: "tok", imageUrl: cloudinaryJpeg.url, caption: "Trunc" },
        truncated200Fetch,
      ),
    ).rejects.toMatchObject({ retryClass: "UNCERTAIN", isUncertain: true });

    // Error classification table checks.
    expect(classifyInstagramError({ code: 190, phase: "publish" }).retryClass).toBe("AUTH_REQUIRED");
    expect(classifyInstagramError({ code: 10, phase: "container" }).retryClass).toBe("PERMANENT");
    expect(classifyInstagramError({ code: 10, phase: "container" }).message).toContain(
      "instagram_content_publish",
    );
    expect(classifyInstagramError({ subcode: 2207042, phase: "container" }).retryClass).toBe("RATE_LIMITED");
    expect(classifyInstagramError({ subcode: 2207004, phase: "container" }).retryClass).toBe("PERMANENT");
    expect(classifyInstagramError({ subcode: 2207005, phase: "container" }).retryClass).toBe("PERMANENT");
    expect(classifyInstagramError({ subcode: 2207009, phase: "container" }).retryClass).toBe("PERMANENT");
    expect(classifyInstagramError({ subcode: 2207052, phase: "container" }).retryClass).toBe("PERMANENT");
    expect(classifyInstagramError({ subcode: 2207008, phase: "publish" }).retryClass).toBe("TRANSIENT");
    expect(classifyInstagramError({ status: 503, phase: "container" }).retryClass).toBe("TRANSIENT");
    expect(classifyInstagramError({ isNetworkOrTimeout: true, phase: "container" }).isUncertain).toBe(false);
    expect(classifyInstagramError({ isNetworkOrTimeout: true, phase: "publish" }).isUncertain).toBe(true);
  });

  it("converts PNG source images to JPEG derivatives via Sharp without modifying the original and cleans up afterwards", async () => {
    const pngBuffer = await sharp({
      create: { width: 200, height: 200, channels: 4, background: { r: 20, g: 120, b: 80, alpha: 0.5 } },
    })
      .png()
      .toBuffer();

    const originalCopy = Buffer.from(pngBuffer);
    let uploadedMime = "";
    let uploadedHeader: number[] = [];
    const cleanupSpy = vi.fn().mockResolvedValue(undefined);
    let receivedImageUrl = "";

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const s = String(url);
      if (s.includes("/content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/media")) {
        receivedImageUrl = String(init?.body ?? "");
        return new Response(JSON.stringify({ id: "c_png" }), { status: 200 });
      }
      if (s.includes("/c_png")) return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
      if (s.endsWith("/media_publish")) return new Response(JSON.stringify({ id: "ig_png_1" }), { status: 200 });
      return new Response(JSON.stringify({ permalink: "https://www.instagram.com/p/PNGOK/" }), { status: 200 });
    });

    const ig = getPlatformIntegration("INSTAGRAM");
    const pngMedia = {
      ...cloudinaryJpeg,
      organizationId: "org_a",
      id: "m_png",
      name: "logo.png",
      mimeType: "image/png",
      url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/logo.png",
      width: 200,
      height: 200,
    };
    const validatedPayload = ig.validatePublishPayload({
      effectiveCaption: "Converted PNG",
      media: [pngMedia],
    });

    const result = await ig.publish({
      organizationId: "org_a",
      platformAccountId: "17841400001",
      accessToken: "ig-secret-token",
      validatedPayload,
      media: [pngMedia],
      readMedia: async () => ({ buffer: pngBuffer }),
      uploadPublishDerivative: async (input) => {
        uploadedMime = input.mimeType;
        uploadedHeader = [...input.buffer.subarray(0, 3)];
        return {
          url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/temp.jpg",
          cleanup: cleanupSpy,
        };
      },
      fetchImpl: mockFetch,
    });

    expect(result.platformPostId).toBe("ig_png_1");
    expect(uploadedMime).toBe("image/jpeg");
    // JPEG magic bytes FF D8 FF.
    expect(uploadedHeader).toEqual([0xff, 0xd8, 0xff]);
    expect(pngBuffer.equals(originalCopy)).toBe(true);
    expect(receivedImageUrl).toContain("temp.jpg");
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });
});

function createIgSuccessFetch(onContainerBody?: (body: string) => void) {
  return vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    const s = String(url);
    if (s.includes("/content_publishing_limit")) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (s.endsWith("/media")) {
      onContainerBody?.(String(init?.body ?? ""));
      return new Response(JSON.stringify({ id: "c_auto" }), { status: 200 });
    }
    if (s.includes("/c_auto")) {
      return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
    }
    if (s.endsWith("/media_publish")) {
      return new Response(JSON.stringify({ id: "ig_auto_1" }), { status: 200 });
    }
    return new Response(
      JSON.stringify({ permalink: "https://www.instagram.com/p/AUTOADAPT/" }),
      { status: 200 },
    );
  });
}

describe("Automatic Instagram feed image adaptation & optimization", () => {
  it("accepts 1:1, 4:5, and 1.91:1 JPEGs without reading or uploading derivatives", async () => {
    const cases = [
      { label: "1:1 square", width: 1080, height: 1080 },
      { label: "4:5 portrait", width: 1080, height: 1350 },
      { label: "1.91:1 landscape", width: 1910, height: 1000 },
    ];
    const ig = getPlatformIntegration("INSTAGRAM");

    for (const c of cases) {
      const analysis = analyzeInstagramImageForFeed({
        width: c.width,
        height: c.height,
        mimeType: "image/jpeg",
        bytes: 150_000,
      });
      expect(analysis.status, c.label).toBe("original_accepted");
      expect(analysis.statusLabel, c.label).toBe("Original format accepted");
      expect(analysis.needsDerivative, c.label).toBe(false);

      const media = { ...cloudinaryJpeg, organizationId: "org_a", width: c.width, height: c.height };
      const validatedPayload = ig.validatePublishPayload({
        effectiveCaption: c.label,
        media: [media],
      });
      const readMedia = vi.fn();
      const uploadPublishDerivative = vi.fn();
      let sentBody = "";
      const mockFetch = createIgSuccessFetch((b) => {
        sentBody = b;
      });

      const res = await ig.publish({
        organizationId: "org_a",
        platformAccountId: "17841400001",
        accessToken: "ig-secret",
        validatedPayload,
        media: [media],
        readMedia,
        uploadPublishDerivative,
        fetchImpl: mockFetch,
      });

      expect(res.platformPostId).toBe("ig_auto_1");
      expect(readMedia).not.toHaveBeenCalled();
      expect(uploadPublishDerivative).not.toHaveBeenCalled();
      expect(sentBody).toContain(encodeURIComponent(media.url));
    }
  });

  it("center-crops 9:16 vertical JPEG to exact 4:5 (1080x1350), uploads temp JPEG, cleans up, and keeps original untouched", async () => {
    const analysis = analyzeInstagramImageForFeed({
      width: 1080,
      height: 1920,
      mimeType: "image/jpeg",
      bytes: 200_000,
    });
    expect(analysis.status).toBe("auto_adapted");
    expect(analysis.statusLabel).toBe("Automatically adapted for Instagram");
    expect(analysis.targetPreset).toBe("portrait");
    expect(analysis.targetRatioLabel).toBe("4:5");
    expect(analysis.cropRegion).toEqual({ left: 0, top: 285, width: 1080, height: 1350 });

    const tallJpeg = await sharp({
      create: { width: 1080, height: 1920, channels: 3, background: { r: 15, g: 80, b: 60 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
    const originalCopy = Buffer.from(tallJpeg);

    let uploadedMeta: { width?: number; height?: number; mimeType: string; header: number[] } | null = null;
    const cleanupSpy = vi.fn().mockResolvedValue(undefined);
    let sentBody = "";
    const ig = getPlatformIntegration("INSTAGRAM");
    const media = {
      ...cloudinaryJpeg,
      organizationId: "org_a",
      width: 1080,
      height: 1920,
      bytes: tallJpeg.length,
    };

    const validatedPayload = ig.validatePublishPayload({
      effectiveCaption: "Vertical story adapted",
      media: [media],
    });
    const res = await ig.publish({
      organizationId: "org_a",
      platformAccountId: "17841400001",
      accessToken: "ig-secret",
      validatedPayload,
      media: [media],
      readMedia: async () => ({ buffer: tallJpeg }),
      uploadPublishDerivative: async (input) => {
        const meta = await sharp(input.buffer).metadata();
        uploadedMeta = {
          width: meta.width,
          height: meta.height,
          mimeType: input.mimeType,
          header: [...input.buffer.subarray(0, 3)],
        };
        return {
          url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/igtmp_916.jpg",
          cleanup: cleanupSpy,
        };
      },
      fetchImpl: createIgSuccessFetch((b) => {
        sentBody = b;
      }),
    });

    expect(res.platformPostId).toBe("ig_auto_1");
    expect(uploadedMeta).toEqual({
      width: 1080,
      height: 1350,
      mimeType: "image/jpeg",
      header: [0xff, 0xd8, 0xff],
    });
    expect(sentBody).toContain("igtmp_916.jpg");
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(tallJpeg.equals(originalCopy)).toBe(true);
  });

  it("center-crops wide panoramic JPEG (2400x800) to exact 1.91:1 (1528x800) without distortion", async () => {
    const crop = computeInstagramFeedCropRegion({ sourceWidth: 2400, sourceHeight: 800 });
    expect(crop.targetPreset).toBe("wide");
    expect(crop.cropRegion).toEqual({ left: 436, top: 0, width: 1528, height: 800 });

    const wideJpeg = await sharp({
      create: { width: 2400, height: 800, channels: 3, background: { r: 30, g: 60, b: 140 } },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
    const originalCopy = Buffer.from(wideJpeg);

    const prepared = await prepareInstagramFeedImageBuffer({ buffer: wideJpeg });
    expect(prepared.modified).toBe(true);
    expect(prepared.aspectAdapted).toBe(true);
    expect(prepared.targetPreset).toBe("wide");
    expect(prepared.width).toBe(1528);
    expect(prepared.height).toBe(800);
    expect(prepared.width / prepared.height).toBeGreaterThanOrEqual(INSTAGRAM_MIN_ASPECT_RATIO);
    expect(prepared.width / prepared.height).toBeLessThanOrEqual(INSTAGRAM_MAX_ASPECT_RATIO);
    expect(wideJpeg.equals(originalCopy)).toBe(true);
  });

  it("converts 9:16 PNG (with alpha) and WebP inputs to valid Instagram-compatible JPEGs and cleans up", async () => {
    const pngTall = await sharp({
      create: { width: 540, height: 960, channels: 4, background: { r: 20, g: 120, b: 80, alpha: 0.5 } },
    })
      .png()
      .toBuffer();
    const pngCopy = Buffer.from(pngTall);
    const pngAnalysis = analyzeInstagramImageForFeed({
      width: 540,
      height: 960,
      mimeType: "image/png",
      bytes: pngTall.length,
    });
    expect(pngAnalysis.status).toBe("auto_adapted");
    expect(pngAnalysis.needsJpegOptimization).toBe(true);

    const preparedPng = await prepareInstagramFeedImageBuffer({ buffer: pngTall });
    expect(preparedPng.modified).toBe(true);
    expect(preparedPng.aspectAdapted).toBe(true);
    expect(preparedPng.jpegOptimized).toBe(true);
    expect(preparedPng.width).toBe(540);
    expect(preparedPng.height).toBe(675);
    expect([...preparedPng.buffer.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const pngMeta = await sharp(preparedPng.buffer).metadata();
    expect(pngMeta.hasAlpha).toBe(false);
    expect(pngTall.equals(pngCopy)).toBe(true);

    const webpBuf = await sharp({
      create: { width: 800, height: 800, channels: 3, background: { r: 90, g: 40, b: 120 } },
    })
      .webp({ quality: 90 })
      .toBuffer();
    const webpCopy = Buffer.from(webpBuf);
    const webpAnalysis = analyzeInstagramImageForFeed({
      width: 800,
      height: 800,
      mimeType: "image/webp",
      bytes: webpBuf.length,
    });
    expect(webpAnalysis.status).toBe("jpeg_optimized");
    expect(webpAnalysis.statusLabel).toBe("JPEG optimized for Instagram");

    const cleanupSpy = vi.fn().mockResolvedValue(undefined);
    let uploadedMime = "";
    let uploadedHeader: number[] = [];
    const ig = getPlatformIntegration("INSTAGRAM");
    const webpMedia = {
      ...cloudinaryJpeg,
      organizationId: "org_a",
      id: "m_webp",
      name: "photo.webp",
      mimeType: "image/webp",
      url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/photo.webp",
      width: 800,
      height: 800,
      bytes: webpBuf.length,
    };
    const res = await ig.publish({
      organizationId: "org_a",
      platformAccountId: "17841400001",
      accessToken: "ig-secret",
      validatedPayload: ig.validatePublishPayload({ effectiveCaption: "WebP post", media: [webpMedia] }),
      media: [webpMedia],
      readMedia: async () => ({ buffer: webpBuf }),
      uploadPublishDerivative: async (input) => {
        uploadedMime = input.mimeType;
        uploadedHeader = [...input.buffer.subarray(0, 3)];
        return {
          url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/webp.jpg",
          cleanup: cleanupSpy,
        };
      },
      fetchImpl: createIgSuccessFetch(),
    });
    expect(res.platformPostId).toBe("ig_auto_1");
    expect(uploadedMime).toBe("image/jpeg");
    expect(uploadedHeader).toEqual([0xff, 0xd8, 0xff]);
    expect(webpBuf.equals(webpCopy)).toBe(true);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });

  it("handles oversized JPEG optimization, >8MB rejection, corrupt images, Cloudinary upload failures, and unknown-dimension in-range JPEGs", async () => {
    // Oversized JPEG analysis status.
    expect(
      analyzeInstagramImageForFeed({
        width: 1080,
        height: 1080,
        mimeType: "image/jpeg",
        bytes: INSTAGRAM_MAX_IMAGE_BYTES + 100,
      }),
    ).toMatchObject({
      status: "jpeg_optimized",
      statusLabel: "JPEG optimized for Instagram",
      needsJpegOptimization: true,
      needsAspectCrop: false,
    });

    // Unshrinkable output exceeding maxOutputBytes throws ImageProcessingError("output_too_large").
    const sampleJpeg = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 200, g: 50, b: 50 } },
    })
      .jpeg({ quality: 95 })
      .toBuffer();
    await expect(
      prepareInstagramFeedImageBuffer({ buffer: sampleJpeg, maxOutputBytes: 100 }),
    ).rejects.toMatchObject({
      name: ImageProcessingError.name,
      code: "output_too_large",
    });

    // ig.publish() rejects >8MB-reported JPEG when it cannot stay under limit (no upload / no Meta fetch).
    const ig = getPlatformIntegration("INSTAGRAM");
    const uploadSpy = vi.fn();
    const fetchSpy = vi.fn<typeof fetch>();

    // Corrupt image processing failure -> InstagramPublishValidationError, no upload, no Meta fetch.
    const pngMedia = {
      ...cloudinaryJpeg,
      organizationId: "org_a",
      id: "m_corrupt",
      mimeType: "image/png",
      url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/bad.png",
    };
    await expect(
      ig.publish({
        organizationId: "org_a",
        platformAccountId: "17841400001",
        accessToken: "ig-secret",
        validatedPayload: ig.validatePublishPayload({
          effectiveCaption: "Corrupt",
          media: [pngMedia],
        }),
        media: [pngMedia],
        readMedia: async () => ({ buffer: Buffer.from("not-an-image") }),
        uploadPublishDerivative: uploadSpy,
        fetchImpl: fetchSpy,
      }),
    ).rejects.toBeInstanceOf(InstagramPublishValidationError);
    expect(uploadSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Failed Cloudinary upload -> TRANSIENT DERIVATIVE_UPLOAD_FAILED, isUncertain: false, no Meta fetch.
    const tallJpeg = await sharp({
      create: { width: 360, height: 640, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .jpeg()
      .toBuffer();
    const tallMedia = { ...cloudinaryJpeg, organizationId: "org_a", width: 360, height: 640 };
    await expect(
      ig.publish({
        organizationId: "org_a",
        platformAccountId: "17841400001",
        accessToken: "ig-secret",
        validatedPayload: ig.validatePublishPayload({
          effectiveCaption: "Upload fail",
          media: [tallMedia],
        }),
        media: [tallMedia],
        readMedia: async () => ({ buffer: tallJpeg }),
        uploadPublishDerivative: async () => {
          throw new Error("Cloudinary 503");
        },
        fetchImpl: fetchSpy,
      }),
    ).rejects.toMatchObject({
      name: InstagramPublishProviderError.name,
      retryClass: "TRANSIENT",
      providerErrorCode: "DERIVATIVE_UPLOAD_FAILED",
      isUncertain: false,
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Unknown dimensions on an in-range JPEG reads once to verify, skips upload, sends original URL.
    const unknownMedia = { ...cloudinaryJpeg, organizationId: "org_a", width: null, height: null };
    let sentBody = "";
    const okFetch = createIgSuccessFetch((b) => {
      sentBody = b;
    });
    const res = await ig.publish({
      organizationId: "org_a",
      platformAccountId: "17841400001",
      accessToken: "ig-secret",
      validatedPayload: ig.validatePublishPayload({
        effectiveCaption: "Unknown dims",
        media: [unknownMedia],
      }),
      media: [unknownMedia],
      readMedia: async () => ({ buffer: sampleJpeg }),
      uploadPublishDerivative: uploadSpy,
      fetchImpl: okFetch,
    });
    expect(res.platformPostId).toBe("ig_auto_1");
    expect(uploadSpy).not.toHaveBeenCalled();
    expect(sentBody).toContain(encodeURIComponent(unknownMedia.url));
  });
});
