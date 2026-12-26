import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  getPlatformAvailabilityState,
  PLATFORM_DISPLAY_ORDER,
  SUPPORTED_PLATFORMS,
} from "@/config/platforms";
import {
  getPlatformIntegration,
  listPlatformAvailabilitySnapshots,
  listPlatformIntegrations,
  PLATFORM_REGISTRY,
} from "@/services/platforms/registry";
import { PlatformUnsupportedOperationError } from "@/services/platforms/types";
import {
  persistVerifiedLiveSocialAccount,
  UnsupportedIntegrationPlatformError,
  verifySocialAccountConnection,
} from "@/services/social-accounts/social-account-service";
import {
  publishApprovedPost,
  PublishCapabilityError,
} from "@/services/publishing/publish-service";
import { FacebookPublishValidationError } from "@/services/publishing/facebook-publisher";

const VALID_KEY = randomBytes(32).toString("base64");
const ENV_KEYS = [
  "META_APP_ID",
  "META_APP_SECRET",
  "META_FACEBOOK_REDIRECT_URI",
  "META_INSTAGRAM_APP_ID",
  "META_INSTAGRAM_APP_SECRET",
  "META_INSTAGRAM_REDIRECT_URI",
  "TOKEN_ENCRYPTION_KEY",
  "META_GRAPH_API_VERSION",
] as const;

const savedEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((k) => [k, process.env[k]]),
);

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  vi.restoreAllMocks();
});

describe("Platform-agnostic integration registry & capability metadata", () => {
  it("registers a dedicated adapter module for every Platform enum value", () => {
    expect(Object.keys(PLATFORM_REGISTRY).sort()).toEqual([...SUPPORTED_PLATFORMS].sort());
    expect(listPlatformIntegrations().map((p) => p.platform)).toEqual([...PLATFORM_DISPLAY_ORDER]);

    // Each platform must be a distinct adapter instance (no single monolithic handler).
    const uniqueInstances = new Set(listPlatformIntegrations());
    expect(uniqueInstances.size).toBe(SUPPORTED_PLATFORMS.length);
  });

  it("distinguishes supported_available vs planned_unavailable accurately based on implementation and config", () => {
    for (const k of ENV_KEYS) delete process.env[k];

    expect(getPlatformAvailabilityState("FACEBOOK", false)).toBe("planned_unavailable");
    expect(getPlatformAvailabilityState("FACEBOOK", true)).toBe("supported_available");
    expect(getPlatformAvailabilityState("INSTAGRAM", true)).toBe("supported_available");
    expect(getPlatformAvailabilityState("LINKEDIN", true)).toBe("planned_unavailable");
    expect(getPlatformAvailabilityState("YOUTUBE", true)).toBe("planned_unavailable");
    expect(getPlatformAvailabilityState("X", true)).toBe("planned_unavailable");

    const unconfiguredSnapshots = listPlatformAvailabilitySnapshots();
    expect(unconfiguredSnapshots.every((s) => s.availability === "planned_unavailable")).toBe(true);

    // Configure only Facebook + encryption key.
    process.env.TOKEN_ENCRYPTION_KEY = VALID_KEY;
    process.env.META_APP_ID = "123456";
    process.env.META_APP_SECRET = "secret";
    process.env.META_FACEBOOK_REDIRECT_URI = "http://localhost:3000/api/integrations/facebook/callback";

    const fbOnlySnapshots = new Map(
      listPlatformAvailabilitySnapshots().map((s) => [s.platform, s]),
    );
    expect(fbOnlySnapshots.get("FACEBOOK")).toMatchObject({
      availability: "supported_available",
      connectImplemented: true,
      verifyImplemented: true,
      publishImplemented: true,
      analyticsImplemented: false,
    });
    expect(fbOnlySnapshots.get("INSTAGRAM")).toMatchObject({
      availability: "planned_unavailable",
      connectImplemented: true,
      verifyImplemented: true,
      publishImplemented: false,
      analyticsImplemented: false,
    });
    for (const planned of ["LINKEDIN", "YOUTUBE", "X"] as const) {
      expect(fbOnlySnapshots.get(planned)).toMatchObject({
        availability: "planned_unavailable",
        connectImplemented: false,
        verifyImplemented: false,
        publishImplemented: false,
        analyticsImplemented: false,
        connectPath: null,
        reconnectPath: null,
        publishUpgradePath: null,
      });
    }
  });

  it("evaluates publishing authorization states cleanly across all platforms", () => {
    const now = new Date();
    const facebook = getPlatformIntegration("FACEBOOK");
    const instagram = getPlatformIntegration("INSTAGRAM");

    expect(
      facebook.evaluatePublishAuth({
        status: "ACTIVE",
        lastVerifiedAt: now,
        scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
        pageTasks: ["CREATE_CONTENT"],
      }),
    ).toMatchObject({ ready: true, state: "ready_for_publishing", canUpgrade: false });

    expect(
      facebook.evaluatePublishAuth({
        status: "ACTIVE",
        lastVerifiedAt: now,
        scopes: ["pages_show_list", "pages_read_engagement"],
        pageTasks: ["CREATE_CONTENT"],
      }),
    ).toMatchObject({
      ready: false,
      state: "connected_not_authorized_for_publishing",
      canUpgrade: true,
      upgradePath: "/api/integrations/facebook/start?intent=publish_upgrade",
    });

    expect(
      facebook.evaluatePublishAuth({
        status: "ACTIVE",
        lastVerifiedAt: now,
        scopes: ["pages_show_list", "pages_manage_posts"],
        pageTasks: ["ANALYZE"],
      }),
    ).toMatchObject({
      ready: false,
      state: "connected_not_authorized_for_publishing",
      canUpgrade: false,
      upgradePath: null,
    });

    expect(
      instagram.evaluatePublishAuth({
        status: "ACTIVE",
        lastVerifiedAt: now,
        scopes: ["instagram_business_basic"],
        pageTasks: [],
      }),
    ).toMatchObject({
      ready: false,
      state: "connected_not_authorized_for_publishing",
      canUpgrade: false,
      upgradePath: null,
    });

    for (const planned of ["LINKEDIN", "YOUTUBE", "X"] as const) {
      expect(
        getPlatformIntegration(planned).evaluatePublishAuth({
          status: "ACTIVE",
          lastVerifiedAt: now,
          scopes: [],
          pageTasks: [],
        }),
      ).toMatchObject({
        ready: false,
        state: "planned_unavailable",
        canUpgrade: false,
        upgradePath: null,
      });
    }
  });
});

describe("Fail-closed safety for unsupported platforms & operations", () => {
  it("prevents unsupported platforms from being persisted as connected or verified", async () => {
    const createSpy = vi.fn();
    const findUniqueSpy = vi.fn();
    const findFirstSpy = vi.fn();
    const fakeDb = {
      organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: "OWNER" }) },
      socialAccount: {
        create: createSpy,
        findUnique: findUniqueSpy,
        findFirst: findFirstSpy,
      },
    } as unknown as PrismaClient;

    const ownerCtx = { userId: "u_1", organizationId: "org_1", role: "OWNER" as const };

    for (const unsupported of ["LINKEDIN", "YOUTUBE", "X"] as const) {
      await expect(
        persistVerifiedLiveSocialAccount(fakeDb, ownerCtx, {
          platform: unsupported,
          platformAccountId: "ext_123",
          displayName: `Fake ${unsupported}`,
          handle: "fake",
          avatarUrl: null,
          accountType: "ACCOUNT",
          scopes: [],
          accessToken: "should-never-store",
          tokenExpiresAt: null,
        }),
      ).rejects.toBeInstanceOf(UnsupportedIntegrationPlatformError);

      findFirstSpy.mockResolvedValueOnce({
        id: "acc_1",
        organizationId: "org_1",
        platform: unsupported,
        platformAccountId: "ext_123",
        accessTokenEnc: "v1:dummy",
        tokenExpiresAt: null,
        createdAt: new Date(),
      });
      await expect(
        verifySocialAccountConnection(fakeDb, ownerCtx, "acc_1"),
      ).rejects.toBeInstanceOf(UnsupportedIntegrationPlatformError);
    }

    expect(createSpy).not.toHaveBeenCalled();
    expect(findUniqueSpy).not.toHaveBeenCalled();
  });

  it("fails safely on unsupported publishing and analytics across adapters", async () => {
    for (const platform of ["INSTAGRAM", "LINKEDIN", "YOUTUBE", "X"] as const) {
      const adapter = getPlatformIntegration(platform);
      expect(() =>
        adapter.validatePublishPayload({ effectiveCaption: "Hello", media: [] }),
      ).toThrow(PlatformUnsupportedOperationError);
      await expect(
        adapter.publish({
          organizationId: "org_1",
          platformAccountId: "ext_1",
          accessToken: "tok",
          validatedPayload: {},
          media: [],
          readMedia: async () => ({ buffer: Buffer.alloc(0) }),
          fetchImpl: fetch,
        }),
      ).rejects.toBeInstanceOf(PlatformUnsupportedOperationError);
    }

    for (const platform of SUPPORTED_PLATFORMS) {
      const adapter = getPlatformIntegration(platform);
      expect(adapter.analytics.isSupported).toBe(false);
      await expect(
        adapter.analytics.fetchAccountMetrics({
          platformAccountId: "ext_1",
          accessToken: "tok",
        }),
      ).rejects.toBeInstanceOf(PlatformUnsupportedOperationError);
    }
  });

  it("rejects publishing via publishApprovedPost when targeting only non-publishing platforms", async () => {
    const fakeTx = {
      post: {
        findFirst: vi.fn().mockResolvedValue({
          id: "post_1",
          organizationId: "org_1",
          content: "Hello",
          status: "APPROVED",
          targets: [
            {
              id: "t_ig",
              socialAccountId: "acc_ig",
              contentOverride: null,
              status: "QUEUED",
              publishAttempts: [],
              socialAccount: {
                id: "acc_ig",
                platform: "INSTAGRAM",
                mode: "LIVE",
                status: "ACTIVE",
                platformAccountId: "ig_1",
                displayName: "IG Account",
                scopes: ["instagram_business_basic"],
                pageTasks: [],
                accessTokenEnc: "v1:enc",
                lastVerifiedAt: new Date(),
              },
            },
          ],
          media: [],
        }),
        updateMany: vi.fn(),
      },
      postTarget: { updateMany: vi.fn() },
      publishAttempt: { create: vi.fn() },
    };

    const fakeDb = {
      organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: "OWNER" }) },
      $transaction: vi.fn(async (cb: (tx: typeof fakeTx) => Promise<unknown>) => cb(fakeTx)),
    } as unknown as PrismaClient;

    await expect(
      publishApprovedPost(fakeDb, { userId: "u_1", organizationId: "org_1", role: "OWNER" }, "post_1"),
    ).rejects.toBeInstanceOf(PublishCapabilityError);
    expect(fakeTx.post.updateMany).not.toHaveBeenCalled();
    expect(fakeTx.publishAttempt.create).not.toHaveBeenCalled();
  });

  it("delegates Facebook verification, payload validation, and live publishing cleanly", async () => {
    process.env.META_GRAPH_API_VERSION = "v25.0";
    const fb = getPlatformIntegration("FACEBOOK");

    const verifyFacebookPage = vi.fn().mockResolvedValueOnce({
      pageId: "123",
      name: "Acme Page",
      username: "acmepage",
      category: "Studio",
      avatarUrl: null,
    });
    const verified = await fb.verifyAccount(
      {
        platformAccountId: "123",
        accessToken: "page-secret",
        tokenExpiresAt: null,
        createdAt: new Date(),
      },
      { verifyFacebookPage },
    );
    expect(verified).toEqual({
      displayName: "Acme Page",
      handle: "acmepage",
      avatarUrl: null,
      accountType: "Studio",
    });

    expect(() => fb.validatePublishPayload({ effectiveCaption: "   ", media: [] })).toThrow(
      FacebookPublishValidationError,
    );

    const validatedPayload = fb.validatePublishPayload({
      effectiveCaption: "Launch update",
      media: [],
    });
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "123_456" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "123_456",
            permalink_url: "https://www.facebook.com/123/posts/456/",
          }),
          { status: 200 },
        ),
      );

    const result = await fb.publish({
      organizationId: "org_1",
      platformAccountId: "123",
      accessToken: "page-secret",
      validatedPayload,
      media: [],
      readMedia: async () => ({ buffer: Buffer.alloc(0) }),
      fetchImpl: mockFetch,
    });
    expect(result.platformPostId).toBe("123_456");
    expect(result.platformPostUrl).toBe("https://www.facebook.com/123/posts/456/");
    expect(JSON.stringify(result)).not.toContain("page-secret");
  });
});
