import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { encryptToken } from "@/lib/crypto/token-encryption";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { approveSubmittedPost, submitPostForApproval } from "@/services/approvals/approval-service";
import { createDraftPost } from "@/services/posts/post-service";
import {
  publishApprovedPost,
  PublishCapabilityError,
  PublishConflictError,
  PublishIdempotencyConflictError,
  PublishPreconditionError,
  PublishUncertainOutcomeError,
} from "@/services/publishing/publish-service";
import { buildTokenAad } from "@/services/social-accounts/social-account-service";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;
const VALID_KEY = randomBytes(32).toString("base64");
const savedKey = process.env.TOKEN_ENCRYPTION_KEY;
const savedVersion = process.env.META_GRAPH_API_VERSION;
const savedIgAppId = process.env.META_INSTAGRAM_APP_ID;
const savedIgSecret = process.env.META_INSTAGRAM_APP_SECRET;
const savedIgConfigId = process.env.META_INSTAGRAM_CONFIG_ID;
const savedIgRedirect = process.env.META_INSTAGRAM_REDIRECT_URI;

async function seedFixture() {
  const [ownerA, adminA, editorA, viewerA, ownerB] = await Promise.all([
    testDb.user.create({ data: { email: "owner-a@pub.test", name: "Owner A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "admin-a@pub.test", name: "Admin A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "editor-a@pub.test", name: "Editor A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "viewer-a@pub.test", name: "Viewer A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "owner-b@pub.test", name: "Owner B", passwordHash: "x" } }),
  ]);

  const orgA = await testDb.organization.create({
    data: {
      name: "Publish Org A",
      slug: "publish-org-a",
      members: {
        create: [
          { userId: ownerA.id, role: "OWNER" },
          { userId: adminA.id, role: "ADMIN" },
          { userId: editorA.id, role: "EDITOR" },
          { userId: viewerA.id, role: "VIEWER" },
        ],
      },
    },
  });

  const orgB = await testDb.organization.create({
    data: {
      name: "Publish Org B",
      slug: "publish-org-b",
      members: { create: [{ userId: ownerB.id, role: "OWNER" }] },
    },
  });

  const encA = encryptToken("EAAG_page_token_a_secret", buildTokenAad(orgA.id, "FACEBOOK"));
  const encA2 = encryptToken("EAAG_page_token_a2_secret", buildTokenAad(orgA.id, "FACEBOOK"));

  const fbReadyA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "111000111",
      displayName: "Org A Ready Page",
      status: "ACTIVE",
      scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
      pageTasks: ["CREATE_CONTENT", "MANAGE"],
      accessTokenEnc: encA.ciphertext,
      encryptionKeyVersion: encA.keyVersion,
      lastVerifiedAt: new Date(),
    },
  });

  const fbReadyA2 = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "222000222",
      displayName: "Org A Second Page",
      status: "ACTIVE",
      scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
      pageTasks: ["CREATE_CONTENT"],
      accessTokenEnc: encA2.ciphertext,
      encryptionKeyVersion: encA2.keyVersion,
      lastVerifiedAt: new Date(),
    },
  });

  const fbNoScopeA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "333000333",
      displayName: "Org A ReadOnly Page",
      status: "ACTIVE",
      scopes: ["pages_show_list", "pages_read_engagement"],
      pageTasks: ["CREATE_CONTENT"],
      accessTokenEnc: encA.ciphertext,
      encryptionKeyVersion: encA.keyVersion,
      lastVerifiedAt: new Date(),
    },
  });

  const fbNoTaskA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "444000444",
      displayName: "Org A Analyst Page",
      status: "ACTIVE",
      scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
      pageTasks: ["ANALYZE"],
      accessTokenEnc: encA.ciphertext,
      encryptionKeyVersion: encA.keyVersion,
      lastVerifiedAt: new Date(),
    },
  });

  const mediaA = await testDb.media.create({
    data: {
      organizationId: orgA.id,
      uploadedById: ownerA.id,
      publicId: "local:publish-a/photo-1",
      url: "/api/media/photo-1/file",
      type: "IMAGE",
      mimeType: "image/png",
      bytes: 1024,
      width: 64,
      height: 64,
      name: "photo-1.png",
    },
  });

  return {
    orgA,
    orgB,
    ownerA: { userId: ownerA.id, organizationId: orgA.id, role: "OWNER" as const },
    adminA: { userId: adminA.id, organizationId: orgA.id, role: "ADMIN" as const },
    editorA: { userId: editorA.id, organizationId: orgA.id, role: "EDITOR" as const },
    viewerA: { userId: viewerA.id, organizationId: orgA.id, role: "VIEWER" as const },
    ownerB: { userId: ownerB.id, organizationId: orgB.id, role: "OWNER" as const },
    fbReadyA,
    fbReadyA2,
    fbNoScopeA,
    fbNoTaskA,
    mediaA,
  };
}

async function createApprovedPost(
  s: Awaited<ReturnType<typeof seedFixture>>,
  input: { content: string; socialAccountIds: string[]; mediaIds?: string[] },
) {
  const draft = await createDraftPost(testDb, s.editorA, input);
  await submitPostForApproval(testDb, s.editorA, draft.id);
  return approveSubmittedPost(testDb, s.ownerA, draft.id, { comment: "Approved for publish" });
}

beforeAll(() => {
  testDb = getTestDb();
});

beforeEach(async () => {
  await cleanTestDb(testDb);
  process.env.TOKEN_ENCRYPTION_KEY = VALID_KEY;
  process.env.META_GRAPH_API_VERSION = "v25.0";
});

afterEach(() => {
  if (savedKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
  else process.env.TOKEN_ENCRYPTION_KEY = savedKey;
  if (savedVersion === undefined) delete process.env.META_GRAPH_API_VERSION;
  else process.env.META_GRAPH_API_VERSION = savedVersion;
  if (savedIgAppId === undefined) delete process.env.META_INSTAGRAM_APP_ID;
  else process.env.META_INSTAGRAM_APP_ID = savedIgAppId;
  if (savedIgSecret === undefined) delete process.env.META_INSTAGRAM_APP_SECRET;
  else process.env.META_INSTAGRAM_APP_SECRET = savedIgSecret;
  if (savedIgConfigId === undefined) delete process.env.META_INSTAGRAM_CONFIG_ID;
  else process.env.META_INSTAGRAM_CONFIG_ID = savedIgConfigId;
  if (savedIgRedirect === undefined) delete process.env.META_INSTAGRAM_REDIRECT_URI;
  else process.env.META_INSTAGRAM_REDIRECT_URI = savedIgRedirect;
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
});

describe("Facebook publishing service PostgreSQL integration (socialfusion_test)", () => {
  it("enforces approval, RBAC, tenant isolation, pages_manage_posts, and CREATE_CONTENT gates", async () => {
    const s = await seedFixture();

    const draft = await createDraftPost(testDb, s.editorA, {
      content: "Not approved yet",
      socialAccountIds: [s.fbReadyA.id],
    });
    await expect(publishApprovedPost(testDb, s.ownerA, draft.id)).rejects.toBeInstanceOf(
      PublishPreconditionError,
    );

    const approved = await createApprovedPost(s, {
      content: "Ready post",
      socialAccountIds: [s.fbReadyA.id],
    });
    await expect(publishApprovedPost(testDb, s.editorA, approved.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(publishApprovedPost(testDb, s.viewerA, approved.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(publishApprovedPost(testDb, s.ownerB, approved.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    const missingScopePost = await createApprovedPost(s, {
      content: "No publish scope",
      socialAccountIds: [s.fbNoScopeA.id],
    });
    await expect(
      publishApprovedPost(testDb, s.ownerA, missingScopePost.id),
    ).rejects.toBeInstanceOf(PublishCapabilityError);

    const missingTaskPost = await createApprovedPost(s, {
      content: "No CREATE_CONTENT",
      socialAccountIds: [s.fbNoTaskA.id],
    });
    await expect(publishApprovedPost(testDb, s.ownerA, missingTaskPost.id)).rejects.toBeInstanceOf(
      PublishCapabilityError,
    );
  });

  it("publishes text, link, and single-image posts and persists real IDs, permalinks, and PublishAttempt rows without token leakage", async () => {
    const s = await seedFixture();
    const photoPost = await createApprovedPost(s, {
      content: "Check out our launch photo!",
      socialAccountIds: [s.fbReadyA.id],
      mediaIds: [s.mediaA.id],
    });

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "555", post_id: "111000111_555" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "111000111_555",
            permalink_url: "https://www.facebook.com/111000111/posts/555/",
          }),
          { status: 200 },
        ),
      );
    const readMedia = vi.fn().mockResolvedValueOnce({ buffer: Buffer.from([137, 80, 78, 71]) });

    const published = await publishApprovedPost(testDb, s.ownerA, photoPost.id, {
      requestIdempotencyKey: "req-photo-1",
      fetchImpl: mockFetch,
      readMedia,
    });

    expect(published.status).toBe("PUBLISHED");
    expect(published.targets[0]).toMatchObject({
      status: "PUBLISHED",
      platformPostId: "111000111_555",
      platformPostUrl: "https://www.facebook.com/111000111/posts/555/",
      attemptCount: 1,
    });
    expect(published.targets[0].publishedAtIso).not.toBeNull();
    expect(published.attempts).toHaveLength(1);
    expect(published.attempts[0]).toMatchObject({
      attemptNumber: 1,
      status: "SUCCEEDED",
      platformPostId: "111000111_555",
    });
    expect(JSON.stringify(published)).not.toContain("EAAG_page_token_a_secret");

    // Duplicate idempotency key replays the persisted outcome with zero extra provider calls.
    const replayed = await publishApprovedPost(testDb, s.ownerA, photoPost.id, {
      requestIdempotencyKey: "req-photo-1",
      fetchImpl: mockFetch,
    });
    expect(replayed).toEqual(published);
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // Different key on already-published post is still rejected.
    await expect(
      publishApprovedPost(testDb, s.ownerA, photoPost.id, {
        requestIdempotencyKey: "req-photo-different",
        fetchImpl: mockFetch,
      }),
    ).rejects.toBeInstanceOf(PublishPreconditionError);

    // Reusing the same idempotency key on another post fails with conflict.
    const otherPost = await createApprovedPost(s, {
      content: "Another post",
      socialAccountIds: [s.fbReadyA.id],
    });
    await expect(
      publishApprovedPost(testDb, s.ownerA, otherPost.id, {
        requestIdempotencyKey: "req-photo-1",
        fetchImpl: mockFetch,
      }),
    ).rejects.toBeInstanceOf(PublishIdempotencyConflictError);
  });

  it("handles partial multi-target failure, expired token (190), media read error, concurrency, and UNCERTAIN timeouts", async () => {
    const s = await seedFixture();

    // 1. Partial failure: Page 1 succeeds, Page 2 returns Meta 500 -> PARTIALLY_FAILED.
    const multiPost = await createApprovedPost(s, {
      content: "Multi page post",
      socialAccountIds: [s.fbReadyA.id, s.fbReadyA2.id],
    });
    const partialFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "111000111_1" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/111000111/posts/1/" }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 2, message: "Temp error" } }), { status: 500 }),
      );

    const partialResult = await publishApprovedPost(testDb, s.ownerA, multiPost.id, {
      fetchImpl: partialFetch,
    });
    expect(partialResult.status).toBe("PARTIALLY_FAILED");
    expect(partialResult.targets.filter((t) => t.status === "PUBLISHED")).toHaveLength(1);
    expect(partialResult.targets.filter((t) => t.status === "FAILED")).toHaveLength(1);

    // 2. Concurrent publish race: only ONE publishes to Meta.
    const racePost = await createApprovedPost(s, {
      content: "Concurrent test",
      socialAccountIds: [s.fbReadyA.id],
    });
    let resolveFetch!: (res: Response) => void;
    const raceFetch = vi.fn<typeof fetch>().mockImplementation((url) => {
      if (String(url).includes("/feed")) {
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/111000111/posts/race/" }),
          { status: 200 },
        ),
      );
    });

    const p1 = publishApprovedPost(testDb, s.ownerA, racePost.id, { fetchImpl: raceFetch });
    // Let p1 claim and start fetch.
    await new Promise((r) => setTimeout(r, 30));
    await expect(
      publishApprovedPost(testDb, s.adminA, racePost.id, { fetchImpl: raceFetch }),
    ).rejects.toBeInstanceOf(PublishConflictError);
    resolveFetch(new Response(JSON.stringify({ id: "111000111_race" }), { status: 200 }));
    const raceResult = await p1;
    expect(raceResult.status).toBe("PUBLISHED");
    expect(
      raceFetch.mock.calls.filter(([u]) => String(u).includes("/feed")),
    ).toHaveLength(1);

    // 3. Ambiguous timeout -> UNCERTAIN attempt blocks blind retry.
    const timeoutPost = await createApprovedPost(s, {
      content: "Timeout test",
      socialAccountIds: [s.fbReadyA.id],
    });
    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("socket hang up"));
    const timedOut = await publishApprovedPost(testDb, s.ownerA, timeoutPost.id, {
      fetchImpl: timeoutFetch,
    });
    expect(timedOut.status).toBe("FAILED");
    expect(timedOut.attempts[0]).toMatchObject({ status: "UNCERTAIN", retryClass: "UNCERTAIN" });
    await expect(
      publishApprovedPost(testDb, s.ownerA, timeoutPost.id, { fetchImpl: timeoutFetch }),
    ).rejects.toBeInstanceOf(PublishUncertainOutcomeError);

    // 4. Media read failure marks target FAILED (never PUBLISHED).
    const mediaFailPost = await createApprovedPost(s, {
      content: "Broken image",
      socialAccountIds: [s.fbReadyA.id],
      mediaIds: [s.mediaA.id],
    });
    const mediaFail = await publishApprovedPost(testDb, s.ownerA, mediaFailPost.id, {
      readMedia: async () => {
        throw new Error("storage offline");
      },
    });
    expect(mediaFail.status).toBe("FAILED");
    expect(mediaFail.attempts[0]).toMatchObject({
      status: "FAILED",
      retryClass: "TRANSIENT",
      providerErrorCode: "MEDIA_READ_FAILED",
    });

    // 5. Expired token (error 190) marks SocialAccount REAUTH_REQUIRED and clears dead token.
    const authFailPost = await createApprovedPost(s, {
      content: "Token expired",
      socialAccountIds: [s.fbReadyA.id],
    });
    const authFailFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 190, message: "Expired" } }), { status: 400 }),
    );
    const authFailed = await publishApprovedPost(testDb, s.ownerA, authFailPost.id, {
      fetchImpl: authFailFetch,
    });
    expect(authFailed.status).toBe("FAILED");
    expect(authFailed.attempts[0]).toMatchObject({
      status: "FAILED",
      retryClass: "AUTH_REQUIRED",
    });
    const rawAccount = await testDb.socialAccount.findUniqueOrThrow({ where: { id: s.fbReadyA.id } });
    expect(rawAccount.status).toBe("REAUTH_REQUIRED");
    expect(rawAccount.accessTokenEnc).toBeNull();

    // 6. Retrying before reconnect is blocked; reconnecting allows clean retry.
    await expect(
      publishApprovedPost(testDb, s.ownerA, authFailPost.id, {
        fetchImpl: authFailFetch,
      }),
    ).rejects.toBeInstanceOf(PublishCapabilityError);

    const freshEnc = encryptToken("EAAG_reconnected_token", buildTokenAad(s.orgA.id, "FACEBOOK"));
    await testDb.socialAccount.update({
      where: { id: s.fbReadyA.id },
      data: {
        status: "ACTIVE",
        accessTokenEnc: freshEnc.ciphertext,
        encryptionKeyVersion: freshEnc.keyVersion,
        lastVerifiedAt: new Date(),
      },
    });
    const reconnectedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "111000111_reconn" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/111000111/posts/reconn/" }),
          { status: 200 },
        ),
      );
    const reconnectedResult = await publishApprovedPost(testDb, s.ownerA, authFailPost.id, {
      fetchImpl: reconnectedFetch,
    });
    expect(reconnectedResult.status).toBe("PUBLISHED");
    expect(reconnectedResult.attempts).toHaveLength(2);
  });

  it("recovers stale pre-dispatch claims and blocks stale post-dispatch claims in PostgreSQL", async () => {
    const s = await seedFixture();
    const past = new Date(Date.now() - 180_000);
    const expired = new Date(Date.now() - 60_000);

    // Pre-dispatch crash recovery -> FAILED / TRANSIENT -> succeeds on retry.
    const prePost = await createApprovedPost(s, {
      content: "Stale pre-dispatch",
      socialAccountIds: [s.fbReadyA.id],
    });
    await testDb.post.update({ where: { id: prePost.id }, data: { status: "PUBLISHING" } });
    await testDb.postTarget.update({
      where: { id: prePost.targets[0].id },
      data: { status: "PUBLISHING", attemptCount: 1 },
    });
    await testDb.publishAttempt.create({
      data: {
        organizationId: s.orgA.id,
        postId: prePost.id,
        postTargetId: prePost.targets[0].id,
        attemptNumber: 1,
        idempotencyKey: `${s.orgA.id}:${prePost.targets[0].id}:stale-pre`,
        status: "CLAIMED",
        retryClass: "NONE",
        dispatchedAt: null,
        startedAt: past,
        leaseExpiresAt: expired,
      },
    });
    const recoveryFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "111000111_pre" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/111000111/posts/pre/" }),
          { status: 200 },
        ),
      );
    const recoveredPre = await publishApprovedPost(testDb, s.ownerA, prePost.id, {
      fetchImpl: recoveryFetch,
    });
    expect(recoveredPre.status).toBe("PUBLISHED");
    expect(recoveredPre.attempts.find((a) => a.attemptNumber === 1)).toMatchObject({
      status: "FAILED",
      retryClass: "TRANSIENT",
      providerErrorCode: "ABANDONED_BEFORE_DISPATCH",
    });

    // Post-dispatch crash recovery -> UNCERTAIN -> blocks blind retry.
    const postCrash = await createApprovedPost(s, {
      content: "Stale post-dispatch",
      socialAccountIds: [s.fbReadyA.id],
    });
    await testDb.post.update({ where: { id: postCrash.id }, data: { status: "PUBLISHING" } });
    await testDb.postTarget.update({
      where: { id: postCrash.targets[0].id },
      data: { status: "PUBLISHING", attemptCount: 1 },
    });
    await testDb.publishAttempt.create({
      data: {
        organizationId: s.orgA.id,
        postId: postCrash.id,
        postTargetId: postCrash.targets[0].id,
        attemptNumber: 1,
        idempotencyKey: `${s.orgA.id}:${postCrash.targets[0].id}:stale-post`,
        status: "CLAIMED",
        retryClass: "NONE",
        dispatchedAt: past,
        startedAt: past,
        leaseExpiresAt: expired,
      },
    });
    await expect(
      publishApprovedPost(testDb, s.ownerA, postCrash.id, { fetchImpl: recoveryFetch }),
    ).rejects.toBeInstanceOf(PublishUncertainOutcomeError);
    const crashAttempts = await testDb.publishAttempt.findMany({ where: { postId: postCrash.id } });
    expect(crashAttempts[0]).toMatchObject({
      status: "UNCERTAIN",
      retryClass: "UNCERTAIN",
      providerErrorCode: "CRASH_AFTER_DISPATCH",
    });
  });

  it("publishes Instagram single-image posts end-to-end with idempotency, tenant isolation, RBAC, and mixed FB+IG partial failure", async () => {
    process.env.META_INSTAGRAM_APP_ID = "ig-test-app";
    process.env.META_INSTAGRAM_APP_SECRET = "ig-test-secret";
    process.env.META_INSTAGRAM_CONFIG_ID = "1514132037523802";
    process.env.META_INSTAGRAM_REDIRECT_URI =
      "http://localhost:3000/api/integrations/instagram/callback";

    const s = await seedFixture();
    const encIg = encryptToken("IGAA_test_token_secret", buildTokenAad(s.orgA.id, "INSTAGRAM"));
    const igAccount = await testDb.socialAccount.create({
      data: {
        organizationId: s.orgA.id,
        platform: "INSTAGRAM",
        mode: "LIVE",
        platformAccountId: "17841400099",
        displayName: "Org A IG Business",
        handle: "orgaig",
        accountType: "BUSINESS",
        status: "ACTIVE",
        scopes: ["instagram_basic", "instagram_content_publish"],
        pageTasks: [],
        accessTokenEnc: encIg.ciphertext,
        encryptionKeyVersion: encIg.keyVersion,
        tokenExpiresAt: null,
        lastVerifiedAt: new Date(),
      },
    });
    const cloudJpeg = await testDb.media.create({
      data: {
        organizationId: s.orgA.id,
        uploadedById: s.ownerA.userId,
        publicId: "cloudinary:socialfusion/publish-a/ig-photo",
        url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/publish-a/ig-photo.jpg",
        type: "IMAGE",
        mimeType: "image/jpeg",
        bytes: 40_000,
        width: 1080,
        height: 1080,
        name: "ig-photo.jpg",
      },
    });

    const igPost = await createApprovedPost(s, {
      content: "Stage 7 Instagram test",
      socialAccountIds: [igAccount.id],
      mediaIds: [cloudJpeg.id],
    });

    await expect(publishApprovedPost(testDb, s.editorA, igPost.id)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(publishApprovedPost(testDb, s.ownerB, igPost.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    const igFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("content_publishing_limit")) {
        return new Response(
          JSON.stringify({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] }),
          { status: 200 },
        );
      }
      if (u.endsWith("/17841400099/media")) {
        return new Response(JSON.stringify({ id: "ig_c_1" }), { status: 200 });
      }
      if (u.includes("/ig_c_1")) {
        return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
      }
      if (u.endsWith("/17841400099/media_publish")) {
        return new Response(JSON.stringify({ id: "1799990001" }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ permalink: "https://www.instagram.com/p/STAGE7INT/" }),
        { status: 200 },
      );
    });

    const published = await publishApprovedPost(testDb, s.ownerA, igPost.id, {
      requestIdempotencyKey: "ig-int-1",
      fetchImpl: igFetch,
    });
    expect(published.status).toBe("PUBLISHED");
    expect(published.targets[0]).toMatchObject({
      status: "PUBLISHED",
      platformPostId: "1799990001",
      platformPostUrl: "https://www.instagram.com/p/STAGE7INT/",
    });
    expect(published.attempts[0]).toMatchObject({
      status: "SUCCEEDED",
      retryClass: "NONE",
      platformPostId: "1799990001",
    });
    expect(published.attempts[0].dispatchedAtIso).not.toBeNull();
    expect(JSON.stringify(published)).not.toContain("IGAA_test_token_secret");

    // Idempotency replay returns persisted result with 0 extra fetch calls.
    const calls = igFetch.mock.calls.length;
    const replayed = await publishApprovedPost(testDb, s.ownerA, igPost.id, {
      requestIdempotencyKey: "ig-int-1",
      fetchImpl: igFetch,
    });
    expect(replayed).toEqual(published);
    expect(igFetch).toHaveBeenCalledTimes(calls);

    // Mixed FB + IG post where token 190 expires IG marks IG REAUTH_REQUIRED & keeps FB PUBLISHED.
    const mixedPost = await createApprovedPost(s, {
      content: "Mixed FB + IG",
      socialAccountIds: [s.fbReadyA.id, igAccount.id],
      mediaIds: [cloudJpeg.id],
    });
    const mixedFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/111000111/photos")) {
        return new Response(JSON.stringify({ id: "fb_p", post_id: "111000111_mix" }), { status: 200 });
      }
      if (u.includes("/111000111_mix")) {
        return new Response(JSON.stringify({ permalink_url: "https://www.facebook.com/111/posts/mix/" }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 });
    });
    const mixedRes = await publishApprovedPost(testDb, s.ownerA, mixedPost.id, {
      readMedia: async () => ({ buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]) }),
      fetchImpl: mixedFetch,
    });
    expect(mixedRes.status).toBe("PARTIALLY_FAILED");
    expect(mixedRes.targets.find((t) => t.platform === "FACEBOOK")?.status).toBe("PUBLISHED");
    expect(mixedRes.targets.find((t) => t.platform === "INSTAGRAM")?.status).toBe("FAILED");
    const refreshedIg = await testDb.socialAccount.findUniqueOrThrow({ where: { id: igAccount.id } });
    expect(refreshedIg.status).toBe("REAUTH_REQUIRED");
    expect(refreshedIg.accessTokenEnc).toBeNull();
  });

  it("keeps Facebook on the original 9:16 PNG while Instagram gets a 4:5 JPEG derivative and retry avoids duplicate posts", async () => {
    process.env.META_INSTAGRAM_APP_ID = "ig-test-app";
    process.env.META_INSTAGRAM_APP_SECRET = "ig-test-secret";
    process.env.META_INSTAGRAM_CONFIG_ID = "1514132037523802";
    process.env.META_INSTAGRAM_REDIRECT_URI =
      "http://localhost:3000/api/integrations/instagram/callback";

    const s = await seedFixture();
    const encIg = encryptToken("IGAA_adapt_token", buildTokenAad(s.orgA.id, "INSTAGRAM"));
    const igAccount = await testDb.socialAccount.create({
      data: {
        organizationId: s.orgA.id,
        platform: "INSTAGRAM",
        mode: "LIVE",
        platformAccountId: "17841400123",
        displayName: "Org A IG Adapt",
        handle: "orgaigadapt",
        accountType: "BUSINESS",
        status: "ACTIVE",
        scopes: ["instagram_basic", "instagram_content_publish"],
        pageTasks: [],
        accessTokenEnc: encIg.ciphertext,
        encryptionKeyVersion: encIg.keyVersion,
        tokenExpiresAt: null,
        lastVerifiedAt: new Date(),
      },
    });

    const originalPngBuffer = await sharp({
      create: { width: 540, height: 960, channels: 4, background: { r: 20, g: 120, b: 90, alpha: 0.7 } },
    })
      .png()
      .toBuffer();
    const originalPngCopy = Buffer.from(originalPngBuffer);

    const tallPng = await testDb.media.create({
      data: {
        organizationId: s.orgA.id,
        uploadedById: s.ownerA.userId,
        publicId: "cloudinary:socialfusion/publish-a/tall-916",
        url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/publish-a/tall-916.png",
        type: "IMAGE",
        mimeType: "image/png",
        bytes: originalPngBuffer.length,
        width: 540,
        height: 960,
        name: "tall-916.png",
      },
    });

    const post = await createApprovedPost(s, {
      content: "Cross-platform 9:16 PNG test",
      socialAccountIds: [s.fbReadyA.id, igAccount.id],
      mediaIds: [tallPng.id],
    });

    const fbCapture: { bytes: Buffer | null; mime: string | null; calls: number } = {
      bytes: null,
      mime: null,
      calls: 0,
    };

    const firstFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const u = String(url);
      if (u.includes("/111000111/photos")) {
        fbCapture.calls += 1;
        const form = init?.body as FormData;
        const file = form.get("source") as File;
        fbCapture.mime = file.type;
        fbCapture.bytes = Buffer.from(await file.arrayBuffer());
        return new Response(JSON.stringify({ id: "fb_p_916", post_id: "111000111_916" }), {
          status: 200,
        });
      }
      if (u.includes("/111000111_916")) {
        return new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/111/posts/916/" }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch on attempt 1: ${u}`);
    });

    // Attempt 1: Facebook succeeds with the original 9:16 PNG; Instagram fails on temporary Cloudinary upload.
    const firstResult = await publishApprovedPost(testDb, s.ownerA, post.id, {
      requestIdempotencyKey: "adapt-attempt-1",
      readMedia: async () => ({ buffer: originalPngBuffer }),
      uploadPublishDerivative: async () => {
        throw new Error("Temporary Cloudinary outage");
      },
      fetchImpl: firstFetch,
    });

    expect(firstResult.status).toBe("PARTIALLY_FAILED");
    expect(firstResult.targets.find((t) => t.platform === "FACEBOOK")?.status).toBe("PUBLISHED");
    expect(firstResult.targets.find((t) => t.platform === "INSTAGRAM")?.status).toBe("FAILED");
    expect(fbCapture.calls).toBe(1);
    expect(fbCapture.mime).toBe("image/png");
    expect(fbCapture.bytes?.equals(originalPngCopy)).toBe(true);

    // Attempt 2 (retry): ONLY Instagram runs, receives 4:5 JPEG derivative, cleans up, FB is untouched.
    const cleanupSpy = vi.fn().mockResolvedValue(undefined);
    let igDerivativeMeta: { width?: number; height?: number; mimeType: string; header: number[] } | null = null;
    let igContainerBody = "";

    const retryFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const u = String(url);
      if (u.includes("/111000111/")) {
        throw new Error("Facebook must NOT be re-published on retry!");
      }
      if (u.includes("content_publishing_limit")) {
        return new Response(
          JSON.stringify({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] }),
          { status: 200 },
        );
      }
      if (u.endsWith("/17841400123/media")) {
        igContainerBody = String(init?.body ?? "");
        return new Response(JSON.stringify({ id: "ig_c_adapt" }), { status: 200 });
      }
      if (u.includes("/ig_c_adapt")) {
        return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
      }
      if (u.endsWith("/17841400123/media_publish")) {
        return new Response(JSON.stringify({ id: "1799990916" }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ permalink: "https://www.instagram.com/p/ADAPTED45/" }),
        { status: 200 },
      );
    });

    const uploadRetrySpy = vi.fn(async (input: { buffer: Buffer; mimeType: string }) => {
      const meta = await sharp(input.buffer).metadata();
      igDerivativeMeta = {
        width: meta.width,
        height: meta.height,
        mimeType: input.mimeType,
        header: [...input.buffer.subarray(0, 3)],
      };
      return {
        url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/publish-a/igtmp_45.jpg",
        cleanup: cleanupSpy,
      };
    });

    const retried = await publishApprovedPost(testDb, s.ownerA, post.id, {
      requestIdempotencyKey: "adapt-attempt-2",
      readMedia: async () => ({ buffer: originalPngBuffer }),
      uploadPublishDerivative: uploadRetrySpy,
      fetchImpl: retryFetch,
    });

    expect(retried.status).toBe("PUBLISHED");
    expect(retried.targets.find((t) => t.platform === "FACEBOOK")?.platformPostId).toBe(
      "111000111_916",
    );
    expect(retried.targets.find((t) => t.platform === "INSTAGRAM")?.platformPostId).toBe(
      "1799990916",
    );
    expect(igDerivativeMeta).toEqual({
      width: 540,
      height: 675,
      mimeType: "image/jpeg",
      header: [0xff, 0xd8, 0xff],
    });
    expect(igContainerBody).toContain("igtmp_45.jpg");
    expect(cleanupSpy).toHaveBeenCalledTimes(1);

    // Original Media row and source buffer remain completely untouched.
    const mediaAfter = await testDb.media.findUniqueOrThrow({ where: { id: tallPng.id } });
    expect(mediaAfter.publicId).toBe(tallPng.publicId);
    expect(mediaAfter.url).toBe(tallPng.url);
    expect(mediaAfter.mimeType).toBe("image/png");
    expect(mediaAfter.width).toBe(540);
    expect(mediaAfter.height).toBe(960);
    expect(mediaAfter.bytes).toBe(originalPngCopy.length);
    expect(originalPngBuffer.equals(originalPngCopy)).toBe(true);

    // Replaying the retry idempotency key performs zero extra uploads or provider calls.
    const retryCalls = retryFetch.mock.calls.length;
    const replayed = await publishApprovedPost(testDb, s.ownerA, post.id, {
      requestIdempotencyKey: "adapt-attempt-2",
      readMedia: async () => ({ buffer: originalPngBuffer }),
      uploadPublishDerivative: uploadRetrySpy,
      fetchImpl: retryFetch,
    });
    expect(replayed).toEqual(retried);
    expect(uploadRetrySpy).toHaveBeenCalledTimes(1);
    expect(retryFetch).toHaveBeenCalledTimes(retryCalls);
  });
});
