import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyFacebookError,
  extractFirstHttpUrl,
  FacebookPublishProviderError,
  FacebookPublishValidationError,
  publishToFacebookPage,
  validateFacebookPublishPayload,
} from "@/services/publishing/facebook-publisher";

const savedVersion = process.env.META_GRAPH_API_VERSION;

beforeEach(() => {
  process.env.META_GRAPH_API_VERSION = "v25.0";
});

afterEach(() => {
  if (savedVersion === undefined) delete process.env.META_GRAPH_API_VERSION;
  else process.env.META_GRAPH_API_VERSION = savedVersion;
  vi.restoreAllMocks();
});

describe("Facebook publisher payload validation & URL extraction", () => {
  it("classifies text, link, and single-image posts and rejects unsupported media", () => {
    expect(extractFirstHttpUrl("Check out https://example.com/launch!")).toBe(
      "https://example.com/launch",
    );
    expect(extractFirstHttpUrl("No links here")).toBeNull();

    expect(
      validateFacebookPublishPayload({ effectiveCaption: "Hello Page", media: [] }),
    ).toEqual({ kind: "text", message: "Hello Page", link: null, photoMediaId: null });

    expect(
      validateFacebookPublishPayload({
        effectiveCaption: "Read more at https://socialfusion.app/blog.",
        media: [],
      }),
    ).toEqual({
      kind: "link",
      message: "Read more at https://socialfusion.app/blog.",
      link: "https://socialfusion.app/blog",
      photoMediaId: null,
    });

    expect(
      validateFacebookPublishPayload({
        effectiveCaption: "Photo caption",
        media: [{ id: "m_1", name: "hero.png", type: "IMAGE", mimeType: "image/png" }],
      }),
    ).toEqual({ kind: "photo", message: "Photo caption", link: null, photoMediaId: "m_1" });

    expect(() =>
      validateFacebookPublishPayload({ effectiveCaption: "   ", media: [] }),
    ).toThrow(FacebookPublishValidationError);

    expect(() =>
      validateFacebookPublishPayload({
        effectiveCaption: "Video post",
        media: [{ id: "m_v", name: "clip.mp4", type: "VIDEO", mimeType: "video/mp4" }],
      }),
    ).toThrow(FacebookPublishValidationError);

    expect(() =>
      validateFacebookPublishPayload({
        effectiveCaption: "Two photos",
        media: [
          { id: "m_1", name: "a.png", type: "IMAGE", mimeType: "image/png" },
          { id: "m_2", name: "b.png", type: "IMAGE", mimeType: "image/png" },
        ],
      }),
    ).toThrow(FacebookPublishValidationError);

    expect(() =>
      validateFacebookPublishPayload({
        effectiveCaption: "SVG",
        media: [{ id: "m_svg", name: "icon.svg", type: "IMAGE", mimeType: "image/svg+xml" }],
      }),
    ).toThrow(FacebookPublishValidationError);
  });
});

describe("Facebook Graph API publishing requests & error classification", () => {
  it("publishes text, link, and single-image posts and fetches real permalink URLs", async () => {
    const textFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "123_456" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "123_456", permalink_url: "https://www.facebook.com/123/posts/456/" }),
          { status: 200 },
        ),
      );

    const textResult = await publishToFacebookPage(
      {
        pageId: "123",
        pageAccessToken: "page-secret-token",
        payload: { kind: "text", message: "Hello live!", link: null },
      },
      textFetch,
    );
    expect(textResult.platformPostId).toBe("123_456");
    expect(textResult.platformPostUrl).toBe("https://www.facebook.com/123/posts/456/");
    expect(textFetch.mock.calls[0]?.[0]).toBe("https://graph.facebook.com/v25.0/123/feed");
    expect(textFetch.mock.calls[0]?.[0]).not.toContain("page-secret-token");

    // Link post includes link param; missing permalink returns null (never fabricated).
    const linkFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "123_789" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 404 }));

    const linkResult = await publishToFacebookPage(
      {
        pageId: "123",
        pageAccessToken: "page-secret-token",
        payload: {
          kind: "link",
          message: "See https://example.com",
          link: "https://example.com/",
        },
      },
      linkFetch,
    );
    expect(linkResult.platformPostId).toBe("123_789");
    expect(linkResult.platformPostUrl).toBeNull();
    expect(String(linkFetch.mock.calls[0]?.[1]?.body)).toContain("link=https%3A%2F%2Fexample.com%2F");

    // Photo post uses /{pageId}/photos multipart FormData with source binary.
    const photoFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "999", post_id: "123_999" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "123_999", permalink_url: "https://www.facebook.com/123/posts/999/" }),
          { status: 200 },
        ),
      );

    const photoResult = await publishToFacebookPage(
      {
        pageId: "123",
        pageAccessToken: "page-secret-token",
        payload: {
          kind: "photo",
          message: "Photo caption",
          link: null,
          image: { buffer: Buffer.from([137, 80, 78, 71]), mimeType: "image/png", filename: "a.png" },
        },
      },
      photoFetch,
    );
    expect(photoResult.platformPostId).toBe("123_999");
    expect(photoResult.responseMeta).toMatchObject({ endpoint: "photos", photoId: "999" });
    expect(photoFetch.mock.calls[0]?.[0]).toBe("https://graph.facebook.com/v25.0/123/photos");
    expect(photoFetch.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);
  });

  it("classifies Meta errors and marks network timeouts UNCERTAIN", async () => {
    expect(classifyFacebookError({ code: 190 }).retryClass).toBe("AUTH_REQUIRED");
    expect(classifyFacebookError({ code: 200 }).retryClass).toBe("PERMANENT");
    expect(classifyFacebookError({ code: 10 }).retryClass).toBe("PERMANENT");
    expect(classifyFacebookError({ code: 100 }).retryClass).toBe("PERMANENT");
    expect(classifyFacebookError({ code: 4 }).retryClass).toBe("RATE_LIMITED");
    expect(classifyFacebookError({ status: 429 }).retryClass).toBe("RATE_LIMITED");
    expect(classifyFacebookError({ status: 503 }).retryClass).toBe("TRANSIENT");
    expect(classifyFacebookError({ isNetworkOrTimeout: true }).retryClass).toBe("UNCERTAIN");

    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("aborted timeout"));
    await expect(
      publishToFacebookPage(
        {
          pageId: "123",
          pageAccessToken: "page-secret-token",
          payload: { kind: "text", message: "Hi", link: null },
        },
        timeoutFetch,
      ),
    ).rejects.toMatchObject({
      name: FacebookPublishProviderError.name,
      retryClass: "UNCERTAIN",
      isUncertain: true,
    });

    const rateLimitFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 613, message: "Rate limit exceeded" } }), {
        status: 429,
      }),
    );
    await expect(
      publishToFacebookPage(
        {
          pageId: "123",
          pageAccessToken: "page-secret-token",
          payload: { kind: "text", message: "Hi", link: null },
        },
        rateLimitFetch,
      ),
    ).rejects.toMatchObject({
      name: FacebookPublishProviderError.name,
      retryClass: "RATE_LIMITED",
      isUncertain: false,
      providerErrorCode: "613",
    });

    const leakedCheck = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { code: 4, message: "Calls exceeded for page-secret-token" } }),
        { status: 429 },
      ),
    );
    await publishToFacebookPage(
      {
        pageId: "123",
        pageAccessToken: "page-secret-token",
        payload: { kind: "text", message: "Hi", link: null },
      },
      leakedCheck,
    ).catch((err: unknown) => {
      expect(err).toBeInstanceOf(FacebookPublishProviderError);
      expect((err as Error).message).not.toContain("page-secret-token");
      expect((err as FacebookPublishProviderError).retryClass).toBe("RATE_LIMITED");
    });
  });

  it("calls onBeforeDispatch before fetch, preserves pre-dispatch errors, and marks non-JSON 2xx as UNCERTAIN", async () => {
    const events: string[] = [];
    const orderFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        events.push("fetch");
        return new Response(JSON.stringify({ id: "123_555" }), { status: 200 });
      })
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 404 }));

    await publishToFacebookPage(
      {
        pageId: "123",
        pageAccessToken: "page-secret-token",
        payload: { kind: "text", message: "Ordered", link: null },
        onBeforeDispatch: async () => {
          events.push("before");
        },
      },
      orderFetch,
    );
    expect(events).toEqual(["before", "fetch"]);

    // Missing photo throws validation error before onBeforeDispatch is called.
    const hookSpy = vi.fn().mockResolvedValue(undefined);
    await expect(
      publishToFacebookPage(
        {
          pageId: "123",
          pageAccessToken: "page-secret-token",
          payload: { kind: "photo", message: "Oops", link: null },
          onBeforeDispatch: hookSpy,
        },
        orderFetch,
      ),
    ).rejects.toBeInstanceOf(FacebookPublishValidationError);
    expect(hookSpy).not.toHaveBeenCalled();

    // Error thrown by onBeforeDispatch propagates untouched (not misclassified as UNCERTAIN).
    const preErr = new Error("pre-dispatch db failure");
    const untouchedFetch = vi.fn<typeof fetch>();
    await expect(
      publishToFacebookPage(
        {
          pageId: "123",
          pageAccessToken: "page-secret-token",
          payload: { kind: "text", message: "Hi", link: null },
          onBeforeDispatch: async () => {
            throw preErr;
          },
        },
        untouchedFetch,
      ),
    ).rejects.toBe(preErr);
    expect(untouchedFetch).not.toHaveBeenCalled();

    // Non-JSON HTTP 200 response may have published on Meta -> UNCERTAIN.
    const truncated200Fetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response("<html>truncated", { status: 200 }),
    );
    await expect(
      publishToFacebookPage(
        {
          pageId: "123",
          pageAccessToken: "page-secret-token",
          payload: { kind: "text", message: "Hi", link: null },
        },
        truncated200Fetch,
      ),
    ).rejects.toMatchObject({
      name: FacebookPublishProviderError.name,
      retryClass: "UNCERTAIN",
      isUncertain: true,
    });
  });
});
