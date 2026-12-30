import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformIntegration } from "@/services/platforms/registry";
import {
  classifyInstagramError,
  fetchInstagramPublishingLimit,
  INSTAGRAM_MAX_IMAGE_BYTES,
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
  it("accepts valid Cloudinary JPEG and flags PNG/WebP or >8MB JPEG for conversion", () => {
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

    const largeJpeg = validateInstagramPublishPayload({
      effectiveCaption: "Oversized JPEG",
      media: [{ ...cloudinaryJpeg, bytes: INSTAGRAM_MAX_IMAGE_BYTES + 1024 }],
    });
    expect(largeJpeg.needsJpegConversion).toBe(true);
  });

  it("rejects empty media, video, multi-image, >2200 chars, unsupported MIME, bad ratio, and local storage", () => {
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
        effectiveCaption: "Too tall 9:16",
        media: [{ ...cloudinaryJpeg, width: 1080, height: 1920 }],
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
