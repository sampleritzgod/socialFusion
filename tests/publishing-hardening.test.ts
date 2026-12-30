import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import type {
  ConnectionMode,
  OrgRole,
  Platform,
  PostStatus,
  PostTargetStatus,
  PublishAttemptStatus,
  PublishIdempotencyStatus,
  PublishRetryClass,
  SocialAccountStatus,
} from "@/generated/prisma/enums";
import { encryptToken } from "@/lib/crypto/token-encryption";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  computeParentPostStatus,
  computePublishPayloadHash,
  evaluateTargetPublishEligibility,
  publishApprovedPost,
  PublishCapabilityError,
  PublishConflictError,
  PublishIdempotencyConflictError,
  PublishPersistenceError,
  PublishPreconditionError,
  PublishUncertainOutcomeError,
  recoverStalePublishClaims,
} from "@/services/publishing/publish-service";
import { buildTokenAad } from "@/services/social-accounts/social-account-service";

const VALID_KEY = randomBytes(32).toString("base64");
const savedKey = process.env.TOKEN_ENCRYPTION_KEY;
const savedVersion = process.env.META_GRAPH_API_VERSION;
const savedIgAppId = process.env.META_INSTAGRAM_APP_ID;
const savedIgSecret = process.env.META_INSTAGRAM_APP_SECRET;
const savedIgConfigId = process.env.META_INSTAGRAM_CONFIG_ID;
const savedIgRedirect = process.env.META_INSTAGRAM_REDIRECT_URI;

type MemUser = { id: string; name: string | null; email: string };
type MemMember = { organizationId: string; userId: string; role: OrgRole };
type MemAccount = {
  id: string;
  organizationId: string;
  platform: Platform;
  mode: ConnectionMode;
  platformAccountId: string;
  displayName: string;
  handle: string | null;
  status: SocialAccountStatus;
  scopes: string[];
  pageTasks: string[];
  accountType?: string | null;
  tokenExpiresAt?: Date | null;
  accessTokenEnc: string | null;
  refreshTokenEnc: string | null;
  encryptionKeyVersion: number | null;
  lastVerifiedAt: Date | null;
  lastError: string | null;
};
type MemMedia = {
  id: string;
  organizationId: string;
  publicId: string;
  url: string;
  type: "IMAGE" | "VIDEO";
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  name: string;
  tags: string[];
  sourceMediaId: string | null;
  aspectPreset: string | null;
  createdAt: Date;
};
type MemPost = {
  id: string;
  organizationId: string;
  authorId: string;
  title: string | null;
  content: string;
  status: PostStatus;
  plannedFor: Date | null;
  scheduledAt: Date | null;
  mediaIds: string[];
  createdAt: Date;
  updatedAt: Date;
};
type MemTarget = {
  id: string;
  organizationId: string;
  postId: string;
  socialAccountId: string;
  contentOverride: string | null;
  status: PostTargetStatus;
  platformPostId: string | null;
  platformPostUrl: string | null;
  publishedAt: Date | null;
  errorMessage: string | null;
  attemptCount: number;
  createdAt: Date;
};
type MemAttempt = {
  id: string;
  organizationId: string;
  postId: string;
  postTargetId: string;
  attemptNumber: number;
  idempotencyKey: string;
  requestIdempotencyKey: string | null;
  status: PublishAttemptStatus;
  retryClass: PublishRetryClass;
  providerErrorCode: string | null;
  errorMessage: string | null;
  platformPostId: string | null;
  platformPostUrl: string | null;
  responseMeta: unknown;
  dispatchedAt: Date | null;
  leaseExpiresAt: Date | null;
  startedAt: Date;
  finishedAt: Date | null;
};
type MemIdempotency = {
  id: string;
  organizationId: string;
  postId: string;
  idempotencyKey: string;
  payloadHash: string;
  status: PublishIdempotencyStatus;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
};

type MemState = {
  users: MemUser[];
  members: MemMember[];
  accounts: MemAccount[];
  media: MemMedia[];
  posts: MemPost[];
  targets: MemTarget[];
  attempts: MemAttempt[];
  idempotencyRecords: MemIdempotency[];
};

function matchesWhere<T extends Record<string, unknown>>(
  row: T,
  where?: Record<string, unknown>,
): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    const val = row[key];
    if (cond === null) {
      if (val !== null && val !== undefined) return false;
      continue;
    }
    if (typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as { in?: unknown[]; not?: unknown };
      if ("in" in c && Array.isArray(c.in)) {
        if (!c.in.includes(val)) return false;
      }
      if ("not" in c) {
        if (c.not === null) {
          if (val === null || val === undefined) return false;
        } else if (val === c.not) {
          return false;
        }
      }
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function createInMemoryDb(initial: MemState) {
  let state: MemState = structuredClone(initial);
  let seq = 1;
  const hooks: {
    failDispatchMark?: boolean;
    failTx2?: boolean;
    failFallback?: boolean;
  } = {};

  function hydratePost(post: MemPost) {
    const author = state.users.find((u) => u.id === post.authorId)!;
    const targets = state.targets
      .filter((t) => t.postId === post.id && t.organizationId === post.organizationId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((t) => ({
        ...t,
        socialAccount: state.accounts.find((a) => a.id === t.socialAccountId)!,
        publishAttempts: state.attempts
          .filter((a) => a.postTargetId === t.id && a.organizationId === post.organizationId)
          .sort((a, b) => b.attemptNumber - a.attemptNumber),
      }));
    const media = state.media
      .filter((m) => post.mediaIds.includes(m.id))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((m) => ({
        ...m,
        uploadedBy: null,
        _count: {
          posts: state.posts.filter((p) => p.mediaIds.includes(m.id)).length,
        },
      }));
    const publishAttempts = state.attempts
      .filter((a) => a.postId === post.id && a.organizationId === post.organizationId)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    return {
      ...post,
      author,
      targets,
      media,
      approvals: [],
      publishAttempts,
    };
  }

  function makeClient(isTx: boolean) {
    return {
      organizationMember: {
        findUnique: async ({
          where,
        }: {
          where: { organizationId_userId: { organizationId: string; userId: string } };
        }) => {
          const { organizationId, userId } = where.organizationId_userId;
          const m = state.members.find(
            (row) => row.organizationId === organizationId && row.userId === userId,
          );
          return m ? { role: m.role } : null;
        },
      },
      post: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          const found = state.posts.find((p) => matchesWhere(p, where));
          return found ? hydratePost(found) : null;
        },
        findUniqueOrThrow: async ({
          where,
        }: {
          where: { organizationId_id: { organizationId: string; id: string } };
        }) => {
          const { organizationId, id } = where.organizationId_id;
          const found = state.posts.find((p) => p.organizationId === organizationId && p.id === id);
          if (!found) throw new Error("Post not found");
          return hydratePost(found);
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Partial<MemPost>;
        }) => {
          let count = 0;
          for (const p of state.posts) {
            if (matchesWhere(p, where)) {
              Object.assign(p, data);
              count += 1;
            }
          }
          return { count };
        },
      },
      postTarget: {
        findMany: async ({ where }: { where: Record<string, unknown> }) =>
          state.targets.filter((t) => matchesWhere(t, where)).map((t) => ({ ...t })),
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          if (hooks.failFallback && !isTx) {
            throw new Error("DB offline");
          }
          let count = 0;
          for (const t of state.targets) {
            if (matchesWhere(t, where)) {
              for (const [k, v] of Object.entries(data)) {
                if (
                  k === "attemptCount" &&
                  typeof v === "object" &&
                  v !== null &&
                  "increment" in v
                ) {
                  t.attemptCount += (v as { increment: number }).increment;
                } else {
                  (t as Record<string, unknown>)[k] = v;
                }
              }
              count += 1;
            }
          }
          return { count };
        },
      },
      publishAttempt: {
        count: async ({ where }: { where: Record<string, unknown> }) =>
          state.attempts.filter((a) => matchesWhere(a, where)).length,
        create: async ({ data }: { data: Omit<MemAttempt, "id" | "startedAt" | "finishedAt" | "platformPostId" | "platformPostUrl" | "responseMeta" | "providerErrorCode" | "errorMessage"> & Partial<MemAttempt> }) => {
          if (state.attempts.some((a) => a.idempotencyKey === data.idempotencyKey)) {
            throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
          }
          if (
            state.attempts.some(
              (a) =>
                a.postTargetId === data.postTargetId && a.attemptNumber === data.attemptNumber,
            )
          ) {
            throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
          }
          const row: MemAttempt = {
            id: `att_${seq++}`,
            organizationId: data.organizationId,
            postId: data.postId,
            postTargetId: data.postTargetId,
            attemptNumber: data.attemptNumber,
            idempotencyKey: data.idempotencyKey,
            requestIdempotencyKey: data.requestIdempotencyKey ?? null,
            status: data.status,
            retryClass: data.retryClass,
            providerErrorCode: data.providerErrorCode ?? null,
            errorMessage: data.errorMessage ?? null,
            platformPostId: data.platformPostId ?? null,
            platformPostUrl: data.platformPostUrl ?? null,
            responseMeta: data.responseMeta ?? null,
            dispatchedAt: data.dispatchedAt ?? null,
            leaseExpiresAt: data.leaseExpiresAt ?? null,
            startedAt: new Date(),
            finishedAt: data.finishedAt ?? null,
          };
          state.attempts.push(row);
          return { ...row };
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Partial<MemAttempt>;
        }) => {
          if (hooks.failDispatchMark && "dispatchedAt" in data && data.dispatchedAt instanceof Date) {
            throw new Error("DB dispatch marker write failed");
          }
          if (hooks.failTx2 && isTx && data.status === "SUCCEEDED") {
            throw new Error("DB TX2 commit failed");
          }
          if (hooks.failFallback && !isTx && data.providerErrorCode === "PERSISTENCE_FAILED") {
            throw new Error("DB fallback offline");
          }
          let count = 0;
          for (const a of state.attempts) {
            if (matchesWhere(a, where)) {
              Object.assign(a, data);
              count += 1;
            }
          }
          return { count };
        },
      },
      publishIdempotencyRecord: {
        findUnique: async ({
          where,
        }: {
          where: {
            organizationId_idempotencyKey: { organizationId: string; idempotencyKey: string };
          };
        }) => {
          const { organizationId, idempotencyKey } = where.organizationId_idempotencyKey;
          const row = state.idempotencyRecords.find(
            (r) => r.organizationId === organizationId && r.idempotencyKey === idempotencyKey,
          );
          return row ? { ...row } : null;
        },
        create: async ({
          data,
        }: {
          data: {
            organizationId: string;
            postId: string;
            idempotencyKey: string;
            payloadHash: string;
            status: PublishIdempotencyStatus;
          };
        }) => {
          if (
            state.idempotencyRecords.some(
              (r) =>
                r.organizationId === data.organizationId &&
                r.idempotencyKey === data.idempotencyKey,
            )
          ) {
            throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
          }
          const now = new Date();
          const row: MemIdempotency = {
            id: `idem_${seq++}`,
            ...data,
            createdAt: now,
            updatedAt: now,
            completedAt: null,
          };
          state.idempotencyRecords.push(row);
          return { ...row };
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Partial<MemIdempotency>;
        }) => {
          let count = 0;
          for (const r of state.idempotencyRecords) {
            if (matchesWhere(r, where)) {
              Object.assign(r, data, { updatedAt: new Date() });
              count += 1;
            }
          }
          return { count };
        },
      },
      socialAccount: {
        updateMany: async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Partial<MemAccount>;
        }) => {
          let count = 0;
          for (const acc of state.accounts) {
            if (matchesWhere(acc, where)) {
              Object.assign(acc, data);
              count += 1;
            }
          }
          return { count };
        },
      },
      $transaction: async <T>(cb: (tx: PrismaClient) => Promise<T>): Promise<T> => {
        const snapshot = structuredClone(state);
        try {
          return await cb(makeClient(true) as unknown as PrismaClient);
        } catch (err) {
          state = snapshot;
          throw err;
        }
      },
    };
  }

  return {
    db: makeClient(false) as unknown as PrismaClient,
    getState: () => state,
    hooks,
  };
}

function makeBaseState() {
  const enc1 = encryptToken("EAAG_secret_page_1", buildTokenAad("org_a", "FACEBOOK"));
  const enc2 = encryptToken("EAAG_secret_page_2", buildTokenAad("org_a", "FACEBOOK"));
  const enc3 = encryptToken("EAAG_secret_page_3", buildTokenAad("org_a", "FACEBOOK"));
  const now = new Date("2026-12-27T07:00:00.000Z");

  const state: MemState = {
    users: [
      { id: "u_owner_a", name: "Owner A", email: "owner-a@test" },
      { id: "u_admin_a", name: "Admin A", email: "admin-a@test" },
      { id: "u_editor_a", name: "Editor A", email: "editor-a@test" },
      { id: "u_viewer_a", name: "Viewer A", email: "viewer-a@test" },
      { id: "u_owner_b", name: "Owner B", email: "owner-b@test" },
    ],
    members: [
      { organizationId: "org_a", userId: "u_owner_a", role: "OWNER" },
      { organizationId: "org_a", userId: "u_admin_a", role: "ADMIN" },
      { organizationId: "org_a", userId: "u_editor_a", role: "EDITOR" },
      { organizationId: "org_a", userId: "u_viewer_a", role: "VIEWER" },
      { organizationId: "org_b", userId: "u_owner_b", role: "OWNER" },
    ],
    accounts: [
      {
        id: "acc_fb_1",
        organizationId: "org_a",
        platform: "FACEBOOK",
        mode: "LIVE",
        platformAccountId: "111",
        displayName: "Page One",
        handle: "pageone",
        status: "ACTIVE",
        scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
        pageTasks: ["CREATE_CONTENT"],
        accessTokenEnc: enc1.ciphertext,
        refreshTokenEnc: null,
        encryptionKeyVersion: enc1.keyVersion,
        lastVerifiedAt: now,
        lastError: null,
      },
      {
        id: "acc_fb_2",
        organizationId: "org_a",
        platform: "FACEBOOK",
        mode: "LIVE",
        platformAccountId: "222",
        displayName: "Page Two",
        handle: "pagetwo",
        status: "ACTIVE",
        scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
        pageTasks: ["CREATE_CONTENT"],
        accessTokenEnc: enc2.ciphertext,
        refreshTokenEnc: null,
        encryptionKeyVersion: enc2.keyVersion,
        lastVerifiedAt: now,
        lastError: null,
      },
      {
        id: "acc_fb_3",
        organizationId: "org_a",
        platform: "FACEBOOK",
        mode: "LIVE",
        platformAccountId: "333",
        displayName: "Page Three",
        handle: "pagethree",
        status: "ACTIVE",
        scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
        pageTasks: ["CREATE_CONTENT"],
        accessTokenEnc: enc3.ciphertext,
        refreshTokenEnc: null,
        encryptionKeyVersion: enc3.keyVersion,
        lastVerifiedAt: now,
        lastError: null,
      },
    ],
    media: [
      {
        id: "m_1",
        organizationId: "org_a",
        publicId: "local:org_a/img1",
        url: "/api/media/m_1/file",
        type: "IMAGE",
        mimeType: "image/png",
        bytes: 128,
        width: 100,
        height: 100,
        durationSec: null,
        name: "img1.png",
        tags: [],
        sourceMediaId: null,
        aspectPreset: null,
        createdAt: now,
      },
    ],
    posts: [
      {
        id: "post_1",
        organizationId: "org_a",
        authorId: "u_editor_a",
        title: "Launch",
        content: "Hello world!",
        status: "APPROVED",
        plannedFor: null,
        scheduledAt: null,
        mediaIds: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    targets: [
      {
        id: "t_1",
        organizationId: "org_a",
        postId: "post_1",
        socialAccountId: "acc_fb_1",
        contentOverride: null,
        status: "QUEUED",
        platformPostId: null,
        platformPostUrl: null,
        publishedAt: null,
        errorMessage: null,
        attemptCount: 0,
        createdAt: now,
      },
    ],
    attempts: [],
    idempotencyRecords: [],
  };

  return {
    state,
    ownerA: { userId: "u_owner_a", organizationId: "org_a", role: "OWNER" as const },
    adminA: { userId: "u_admin_a", organizationId: "org_a", role: "ADMIN" as const },
    editorA: { userId: "u_editor_a", organizationId: "org_a", role: "EDITOR" as const },
    viewerA: { userId: "u_viewer_a", organizationId: "org_a", role: "VIEWER" as const },
    ownerB: { userId: "u_owner_b", organizationId: "org_b", role: "OWNER" as const },
    now,
    enc1,
  };
}

function fbSuccessFetch(postId: string, permalink?: string) {
  return vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const s = String(url);
    if (s.endsWith("/feed") || s.endsWith("/photos")) {
      return new Response(JSON.stringify({ id: postId }), { status: 200 });
    }
    if (permalink) {
      return new Response(JSON.stringify({ id: postId, permalink_url: permalink }), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 404 });
  });
}

beforeEach(() => {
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

describe("Stage 5 publishing engine hardening (all 13 scenarios)", () => {
  it("computes parent post status with PUBLISHING precedence over PARTIALLY_FAILED", () => {
    expect(computeParentPostStatus([])).toBe("APPROVED");
    expect(computeParentPostStatus(["PUBLISHED", "PUBLISHED"])).toBe("PUBLISHED");
    expect(computeParentPostStatus(["PUBLISHED", "PUBLISHING"])).toBe("PUBLISHING");
    expect(computeParentPostStatus(["PUBLISHED", "FAILED"])).toBe("PARTIALLY_FAILED");
    expect(computeParentPostStatus(["FAILED", "QUEUED"])).toBe("FAILED");
    expect(computeParentPostStatus(["QUEUED"])).toBe("APPROVED");
  });

  it("1. prevents concurrent requests from double-claiming or double-publishing the same post", async () => {
    const base = makeBaseState();
    const mem = createInMemoryDb(base.state);
    let resolveFeed!: (res: Response) => void;
    const raceFetch = vi.fn<typeof fetch>().mockImplementation((url) => {
      if (String(url).includes("/feed")) {
        return new Promise<Response>((resolve) => {
          resolveFeed = resolve;
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ permalink_url: "https://www.facebook.com/111/posts/r/" }), {
          status: 200,
        }),
      );
    });

    const p1 = publishApprovedPost(mem.db, base.ownerA, "post_1", {
      requestIdempotencyKey: "race-1",
      fetchImpl: raceFetch,
      now: base.now,
    });
    await new Promise((r) => setTimeout(r, 15));

    await expect(
      publishApprovedPost(mem.db, base.adminA, "post_1", {
        requestIdempotencyKey: "race-2",
        fetchImpl: raceFetch,
        now: base.now,
      }),
    ).rejects.toBeInstanceOf(PublishConflictError);

    resolveFeed(new Response(JSON.stringify({ id: "111_r" }), { status: 200 }));
    const res = await p1;
    expect(res.status).toBe("PUBLISHED");
    expect(raceFetch.mock.calls.filter(([u]) => String(u).includes("/feed"))).toHaveLength(1);
    expect(mem.getState().attempts).toHaveLength(1);
  });

  it("2. replays persisted outcome for duplicate Idempotency-Key without creating new attempts or provider calls", async () => {
    const base = makeBaseState();
    const mem = createInMemoryDb(base.state);
    const fetchMock = fbSuccessFetch("111_1", "https://www.facebook.com/111/posts/1/");

    const first = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      requestIdempotencyKey: "idem-replay-1",
      fetchImpl: fetchMock,
      now: base.now,
    });
    const replay = await publishApprovedPost(mem.db, base.adminA, "post_1", {
      requestIdempotencyKey: "idem-replay-1",
      fetchImpl: fetchMock,
      now: base.now,
    });

    expect(first.status).toBe("PUBLISHED");
    expect(replay).toEqual(first);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/feed"))).toHaveLength(1);
    expect(mem.getState().attempts).toHaveLength(1);

    // Different key on already-PUBLISHED post is still rejected.
    await expect(
      publishApprovedPost(mem.db, base.ownerA, "post_1", {
        requestIdempotencyKey: "idem-other-key",
        fetchImpl: fetchMock,
        now: base.now,
      }),
    ).rejects.toBeInstanceOf(PublishPreconditionError);
  });

  it("3. rejects Idempotency-Key reuse when postId or payload differs", async () => {
    const base = makeBaseState();
    base.state.posts.push({
      ...base.state.posts[0],
      id: "post_2",
      content: "Different post",
    });
    base.state.targets.push({
      ...base.state.targets[0],
      id: "t_2",
      postId: "post_2",
    });
    const mem = createInMemoryDb(base.state);
    const fetchMock = fbSuccessFetch("111_1", "https://www.facebook.com/111/posts/1/");

    await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      requestIdempotencyKey: "shared-key",
      fetchImpl: fetchMock,
      now: base.now,
    });

    // Different postId with same key.
    await expect(
      publishApprovedPost(mem.db, base.ownerA, "post_2", {
        requestIdempotencyKey: "shared-key",
        fetchImpl: fetchMock,
        now: base.now,
      }),
    ).rejects.toBeInstanceOf(PublishIdempotencyConflictError);

    // Same postId but mutated content with same key.
    mem.getState().posts[0].content = "Tampered caption!";
    await expect(
      publishApprovedPost(mem.db, base.ownerA, "post_1", {
        requestIdempotencyKey: "shared-key",
        fetchImpl: fetchMock,
        now: base.now,
      }),
    ).rejects.toBeInstanceOf(PublishIdempotencyConflictError);

    const h1 = computePublishPayloadHash({
      postId: "p",
      content: "a",
      mediaIds: ["m1", "m2"],
      targets: [{ id: "t1", socialAccountId: "a1", platform: "FACEBOOK", contentOverride: null }],
    });
    const h2 = computePublishPayloadHash({
      postId: "p",
      content: "a",
      mediaIds: ["m2", "m1"],
      targets: [{ id: "t1", socialAccountId: "a1", platform: "FACEBOOK", contentOverride: null }],
    });
    expect(h1).toBe(h2);
  });

  it("4. classifies failures before external dispatch as retryable with dispatchedAt = null", async () => {
    const base = makeBaseState();
    base.state.posts[0].mediaIds = ["m_1"];
    const mem = createInMemoryDb(base.state);
    const fetchMock = vi.fn<typeof fetch>();

    // Case A: media read error before dispatch.
    const mediaFail = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      readMedia: async () => {
        throw new Error("storage offline");
      },
      fetchImpl: fetchMock,
      now: base.now,
    });
    expect(mediaFail.status).toBe("FAILED");
    expect(mediaFail.attempts[0]).toMatchObject({
      status: "FAILED",
      retryClass: "TRANSIENT",
      providerErrorCode: "MEDIA_READ_FAILED",
      dispatchedAtIso: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // Case B: onBeforeDispatch DB failure prevents fetchImpl from running and stays retryable.
    mem.hooks.failDispatchMark = true;
    const preDispatchFail = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      readMedia: async () => ({ buffer: Buffer.from([137, 80, 78, 71]) }),
      fetchImpl: fetchMock,
      now: base.now,
    });
    expect(preDispatchFail.status).toBe("FAILED");
    expect(preDispatchFail.attempts[0]).toMatchObject({
      status: "FAILED",
      retryClass: "TRANSIENT",
      providerErrorCode: "PRE_DISPATCH_ERROR",
      dispatchedAtIso: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // Once DB recovers, retrying succeeds cleanly as attempt #3.
    mem.hooks.failDispatchMark = false;
    const okFetch = fbSuccessFetch("111_photo", "https://www.facebook.com/111/posts/photo/");
    const retried = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      readMedia: async () => ({ buffer: Buffer.from([137, 80, 78, 71]) }),
      fetchImpl: okFetch,
      now: base.now,
    });
    expect(retried.status).toBe("PUBLISHED");
    expect(retried.attempts).toHaveLength(3);
    expect(retried.attempts.map((a) => a.attemptNumber).sort()).toEqual([1, 2, 3]);
    expect(retried.attempts.find((a) => a.attemptNumber === 3)?.dispatchedAtIso).not.toBeNull();
  });

  it("5. marks post-dispatch timeout UNCERTAIN (dispatchedAt set) and blocks blind retry", async () => {
    const base = makeBaseState();
    const mem = createInMemoryDb(base.state);
    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("socket hang up"));

    const res = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      fetchImpl: timeoutFetch,
      now: base.now,
    });
    expect(res.status).toBe("FAILED");
    expect(res.attempts[0]).toMatchObject({
      status: "UNCERTAIN",
      retryClass: "UNCERTAIN",
    });
    expect(res.attempts[0].dispatchedAtIso).not.toBeNull();

    await expect(
      publishApprovedPost(mem.db, base.ownerA, "post_1", {
        fetchImpl: fbSuccessFetch("111_dup"),
        now: base.now,
      }),
    ).rejects.toBeInstanceOf(PublishUncertainOutcomeError);
  });

  it("6. preserves provider post ID & URL on TX2 persistence failure and aborts undispatched siblings", async () => {
    const base = makeBaseState();
    base.state.targets.push({
      ...base.state.targets[0],
      id: "t_2",
      socialAccountId: "acc_fb_2",
    });
    const mem = createInMemoryDb(base.state);
    mem.hooks.failTx2 = true;

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = fbSuccessFetch("111_saved_by_fb", "https://www.facebook.com/111/posts/99/");

    const res = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      fetchImpl: fetchMock,
      now: base.now,
    });

    // Only destination 1 should have been sent to Meta; destination 2 aborted pre-dispatch.
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/feed"))).toHaveLength(1);
    const att1 = res.attempts.find((a) => a.postTargetId === "t_1")!;
    const att2 = res.attempts.find((a) => a.postTargetId === "t_2")!;
    expect(att1).toMatchObject({
      status: "UNCERTAIN",
      retryClass: "UNCERTAIN",
      providerErrorCode: "PERSISTENCE_FAILED",
      platformPostId: "111_saved_by_fb",
      platformPostUrl: "https://www.facebook.com/111/posts/99/",
    });
    expect(att2).toMatchObject({
      status: "FAILED",
      retryClass: "TRANSIENT",
      providerErrorCode: "ABANDONED_BEFORE_DISPATCH",
      dispatchedAtIso: null,
    });
    // Logs must never contain the decrypted token or caption text.
    const logged = JSON.stringify(consoleSpy.mock.calls);
    expect(logged).toContain("111_saved_by_fb");
    expect(logged).not.toContain("EAAG_secret_page_1");
    expect(logged).not.toContain("Hello world!");

    // Total DB failure (TX2 + fallback both fail) throws PublishPersistenceError with dispatchedAt intact.
    const base2 = makeBaseState();
    const mem2 = createInMemoryDb(base2.state);
    mem2.hooks.failTx2 = true;
    mem2.hooks.failFallback = true;
    await expect(
      publishApprovedPost(mem2.db, base2.ownerA, "post_1", {
        fetchImpl: fbSuccessFetch("111_fb_ok"),
        now: base2.now,
      }),
    ).rejects.toBeInstanceOf(PublishPersistenceError);
    expect(mem2.getState().attempts[0].dispatchedAt).not.toBeNull();
  });

  it("7, 8, 9, 10. handles partial success, selective retry by retryClass, and protects PUBLISHED/PERMANENT/UNCERTAIN targets", async () => {
    const base = makeBaseState();
    base.state.targets.push(
      { ...base.state.targets[0], id: "t_2", socialAccountId: "acc_fb_2" },
      { ...base.state.targets[0], id: "t_3", socialAccountId: "acc_fb_3" },
    );
    const mem = createInMemoryDb(base.state);

    // Target 1 succeeds, Target 2 fails transiently (500), Target 3 fails permanently (code 100).
    const initialFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("/111/feed")) {
        return new Response(JSON.stringify({ id: "111_ok" }), { status: 200 });
      }
      if (s.includes("/111_ok")) {
        return new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/111/posts/ok/" }),
          { status: 200 },
        );
      }
      if (s.includes("/222/feed")) {
        return new Response(JSON.stringify({ error: { code: 2 } }), { status: 500 });
      }
      return new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 });
    });

    const first = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      fetchImpl: initialFetch,
      now: base.now,
    });
    expect(first.status).toBe("PARTIALLY_FAILED");
    expect(first.targets.find((t) => t.id === "t_1")?.platformPostId).toBe("111_ok");
    expect(first.targets.find((t) => t.id === "t_1")?.platformPostUrl).toBe(
      "https://www.facebook.com/111/posts/ok/",
    );

    // Retry should hit ONLY t_2 (TRANSIENT) — never t_1 (PUBLISHED) or t_3 (PERMANENT).
    const retryFetch = fbSuccessFetch("222_ok", "https://www.facebook.com/222/posts/ok/");
    const second = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      fetchImpl: retryFetch,
      now: base.now,
    });
    const retryUrls = retryFetch.mock.calls.map(([u]) => String(u)).filter((u) => u.endsWith("/feed"));
    expect(retryUrls).toEqual(["https://graph.facebook.com/v25.0/222/feed"]);
    expect(second.status).toBe("PARTIALLY_FAILED");
    expect(second.targets.find((t) => t.id === "t_1")).toMatchObject({
      status: "PUBLISHED",
      platformPostId: "111_ok",
      platformPostUrl: "https://www.facebook.com/111/posts/ok/",
    });
    expect(second.targets.find((t) => t.id === "t_2")).toMatchObject({
      status: "PUBLISHED",
      platformPostId: "222_ok",
      platformPostUrl: "https://www.facebook.com/222/posts/ok/",
    });

    // Next retry with only PERMANENT t_3 remaining is refused cleanly.
    await expect(
      publishApprovedPost(mem.db, base.ownerA, "post_1", {
        fetchImpl: retryFetch,
        now: base.now,
      }),
    ).rejects.toBeInstanceOf(PublishPreconditionError);

    // Also verify UNCERTAIN sibling is skipped while TRANSIENT sibling retries.
    const uBase = makeBaseState();
    uBase.state.posts[0].status = "FAILED";
    uBase.state.targets.push({ ...uBase.state.targets[0], id: "t_2", socialAccountId: "acc_fb_2", status: "FAILED" });
    uBase.state.targets[0].status = "FAILED";
    uBase.state.attempts.push(
      {
        id: "att_u",
        organizationId: "org_a",
        postId: "post_1",
        postTargetId: "t_1",
        attemptNumber: 1,
        idempotencyKey: "k_u",
        requestIdempotencyKey: null,
        status: "UNCERTAIN",
        retryClass: "UNCERTAIN",
        providerErrorCode: "CRASH_AFTER_DISPATCH",
        errorMessage: "Uncertain",
        platformPostId: null,
        platformPostUrl: null,
        responseMeta: null,
        dispatchedAt: uBase.now,
        leaseExpiresAt: null,
        startedAt: uBase.now,
        finishedAt: uBase.now,
      },
      {
        id: "att_r",
        organizationId: "org_a",
        postId: "post_1",
        postTargetId: "t_2",
        attemptNumber: 1,
        idempotencyKey: "k_r",
        requestIdempotencyKey: null,
        status: "FAILED",
        retryClass: "RATE_LIMITED",
        providerErrorCode: "4",
        errorMessage: "Rate limited",
        platformPostId: null,
        platformPostUrl: null,
        responseMeta: null,
        dispatchedAt: uBase.now,
        leaseExpiresAt: null,
        startedAt: uBase.now,
        finishedAt: uBase.now,
      },
    );
    const uMem = createInMemoryDb(uBase.state);
    const uFetch = fbSuccessFetch("222_retry_ok", "https://www.facebook.com/222/posts/r/");
    const uRes = await publishApprovedPost(uMem.db, uBase.ownerA, "post_1", {
      fetchImpl: uFetch,
      now: uBase.now,
    });
    expect(uFetch.mock.calls.map(([u]) => String(u)).filter((u) => u.endsWith("/feed"))).toEqual([
      "https://graph.facebook.com/v25.0/222/feed",
    ]);
    expect(uRes.status).toBe("PARTIALLY_FAILED");

    // Now only UNCERTAIN t_1 remains -> blocked with PublishUncertainOutcomeError.
    await expect(
      publishApprovedPost(uMem.db, uBase.ownerA, "post_1", {
        fetchImpl: uFetch,
        now: uBase.now,
      }),
    ).rejects.toBeInstanceOf(PublishUncertainOutcomeError);
  });

  it("8b. blocks un-reconnected AUTH_REQUIRED targets and allows retry once reconnected", async () => {
    const base = makeBaseState();
    const mem = createInMemoryDb(base.state);
    const authFailFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 }),
    );
    const first = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      fetchImpl: authFailFetch,
      now: base.now,
    });
    expect(first.attempts[0].retryClass).toBe("AUTH_REQUIRED");
    expect(mem.getState().accounts[0].status).toBe("REAUTH_REQUIRED");

    await expect(
      publishApprovedPost(mem.db, base.ownerA, "post_1", {
        fetchImpl: fbSuccessFetch("111_after"),
        now: base.now,
      }),
    ).rejects.toBeInstanceOf(PublishCapabilityError);

    // Simulate user reconnecting the Facebook Page with a fresh encrypted token.
    const freshEnc = encryptToken("EAAG_reconnected_secret", buildTokenAad("org_a", "FACEBOOK"));
    Object.assign(mem.getState().accounts[0], {
      status: "ACTIVE",
      accessTokenEnc: freshEnc.ciphertext,
      encryptionKeyVersion: freshEnc.keyVersion,
      lastVerifiedAt: base.now,
    });

    const retried = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      fetchImpl: fbSuccessFetch("111_after", "https://www.facebook.com/111/posts/after/"),
      now: base.now,
    });
    expect(retried.status).toBe("PUBLISHED");
    expect(retried.attempts).toHaveLength(2);
  });

  it("11. recovers expired pre-dispatch claims safely and marks expired post-dispatch claims UNCERTAIN", async () => {
    // Case A: expired pre-dispatch (dispatchedAt === null) -> retryable FAILED/TRANSIENT.
    const baseA = makeBaseState();
    const past = new Date(baseA.now.getTime() - 120_000);
    const expired = new Date(baseA.now.getTime() - 10_000);
    baseA.state.posts[0].status = "PUBLISHING";
    baseA.state.targets[0].status = "PUBLISHING";
    baseA.state.targets[0].attemptCount = 1;
    baseA.state.attempts.push({
      id: "att_stale_pre",
      organizationId: "org_a",
      postId: "post_1",
      postTargetId: "t_1",
      attemptNumber: 1,
      idempotencyKey: "stale-pre",
      requestIdempotencyKey: "req-stale-pre",
      status: "CLAIMED",
      retryClass: "NONE",
      providerErrorCode: null,
      errorMessage: null,
      platformPostId: null,
      platformPostUrl: null,
      responseMeta: null,
      dispatchedAt: null,
      leaseExpiresAt: expired,
      startedAt: past,
      finishedAt: null,
    });
    baseA.state.idempotencyRecords.push({
      id: "idem_pre",
      organizationId: "org_a",
      postId: "post_1",
      idempotencyKey: "req-stale-pre",
      payloadHash: "old",
      status: "IN_PROGRESS",
      createdAt: past,
      updatedAt: past,
      completedAt: null,
    });

    const memA = createInMemoryDb(baseA.state);
    const published = await publishApprovedPost(memA.db, baseA.ownerA, "post_1", {
      fetchImpl: fbSuccessFetch("111_recovered", "https://www.facebook.com/111/posts/rec/"),
      now: baseA.now,
    });
    expect(published.status).toBe("PUBLISHED");
    expect(published.attempts).toHaveLength(2);
    expect(published.attempts.find((a) => a.attemptNumber === 1)).toMatchObject({
      status: "FAILED",
      retryClass: "TRANSIENT",
      providerErrorCode: "ABANDONED_BEFORE_DISPATCH",
    });
    expect(memA.getState().idempotencyRecords[0].status).toBe("COMPLETED");

    // Case B: expired post-dispatch (dispatchedAt !== null) -> UNCERTAIN, blocks retry.
    const baseB = makeBaseState();
    baseB.state.posts[0].status = "PUBLISHING";
    baseB.state.targets[0].status = "PUBLISHING";
    baseB.state.targets[0].attemptCount = 1;
    baseB.state.attempts.push({
      id: "att_stale_post",
      organizationId: "org_a",
      postId: "post_1",
      postTargetId: "t_1",
      attemptNumber: 1,
      idempotencyKey: "stale-post",
      requestIdempotencyKey: null,
      status: "CLAIMED",
      retryClass: "NONE",
      providerErrorCode: null,
      errorMessage: null,
      platformPostId: null,
      platformPostUrl: null,
      responseMeta: null,
      dispatchedAt: past,
      leaseExpiresAt: expired,
      startedAt: past,
      finishedAt: null,
    });
    const memB = createInMemoryDb(baseB.state);
    await expect(
      publishApprovedPost(memB.db, baseB.ownerA, "post_1", {
        fetchImpl: fbSuccessFetch("111_dup"),
        now: baseB.now,
      }),
    ).rejects.toBeInstanceOf(PublishUncertainOutcomeError);
    expect(memB.getState().attempts[0]).toMatchObject({
      status: "UNCERTAIN",
      retryClass: "UNCERTAIN",
      providerErrorCode: "CRASH_AFTER_DISPATCH",
    });
    expect(memB.getState().posts[0].status).toBe("FAILED");
    expect(memB.getState().targets[0].status).toBe("FAILED");

    // Case C: active unexpired lease is NOT recovered and throws PublishConflictError.
    const baseC = makeBaseState();
    baseC.state.posts[0].status = "PUBLISHING";
    baseC.state.targets[0].status = "PUBLISHING";
    baseC.state.attempts.push({
      id: "att_active",
      organizationId: "org_a",
      postId: "post_1",
      postTargetId: "t_1",
      attemptNumber: 1,
      idempotencyKey: "active",
      requestIdempotencyKey: null,
      status: "CLAIMED",
      retryClass: "NONE",
      providerErrorCode: null,
      errorMessage: null,
      platformPostId: null,
      platformPostUrl: null,
      responseMeta: null,
      dispatchedAt: null,
      leaseExpiresAt: new Date(baseC.now.getTime() + 60_000),
      startedAt: baseC.now,
      finishedAt: null,
    });
    const memC = createInMemoryDb(baseC.state);
    const recovery = await recoverStalePublishClaims(memC.db, baseC.ownerA, "post_1", {
      now: baseC.now,
    });
    expect(recovery).toEqual({ recoveredPreDispatch: 0, recoveredPostDispatch: 0 });
    await expect(
      publishApprovedPost(memC.db, baseC.ownerA, "post_1", { now: baseC.now }),
    ).rejects.toBeInstanceOf(PublishConflictError);
  });

  it("12 & 13. enforces RBAC, cross-tenant isolation, org-scoped Idempotency-Key, and eligibility matrix", async () => {
    const base = makeBaseState();
    const mem = createInMemoryDb(base.state);

    await expect(publishApprovedPost(mem.db, base.editorA, "post_1")).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(publishApprovedPost(mem.db, base.viewerA, "post_1")).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );
    await expect(publishApprovedPost(mem.db, base.ownerB, "post_1")).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    // Org B using the exact same Idempotency-Key on its own post does not collide with Org A.
    const encB = encryptToken("EAAG_secret_page_b", buildTokenAad("org_b", "FACEBOOK"));
    mem.getState().accounts.push({
      ...base.state.accounts[0],
      id: "acc_fb_b",
      organizationId: "org_b",
      platformAccountId: "999",
      displayName: "Org B Page",
      accessTokenEnc: encB.ciphertext,
      encryptionKeyVersion: encB.keyVersion,
    });
    mem.getState().posts.push({
      ...base.state.posts[0],
      id: "post_b",
      organizationId: "org_b",
      authorId: "u_owner_b",
    });
    mem.getState().targets.push({
      ...base.state.targets[0],
      id: "t_b",
      organizationId: "org_b",
      postId: "post_b",
      socialAccountId: "acc_fb_b",
    });

    await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      requestIdempotencyKey: "same-key-diff-org",
      fetchImpl: fbSuccessFetch("111_a"),
      now: base.now,
    });
    const resB = await publishApprovedPost(mem.db, base.ownerB, "post_b", {
      requestIdempotencyKey: "same-key-diff-org",
      fetchImpl: fbSuccessFetch("999_b"),
      now: base.now,
    });
    expect(resB.status).toBe("PUBLISHED");

    // Eligibility matrix checks across NONE / PERMANENT / UNCERTAIN / TRANSIENT / RATE_LIMITED / AUTH_REQUIRED.
    const activeFbAccount = base.state.accounts[0];
    expect(
      evaluateTargetPublishEligibility(
        { status: "PUBLISHED", publishAttempts: [], socialAccount: activeFbAccount },
        { isRetry: true },
      ).decision,
    ).toBe("skip_terminal");
    expect(
      evaluateTargetPublishEligibility(
        {
          status: "FAILED",
          publishAttempts: [{ attemptNumber: 1, status: "FAILED", retryClass: "NONE" }],
          socialAccount: activeFbAccount,
        },
        { isRetry: true },
      ).decision,
    ).toBe("blocked_permanent");
    expect(
      evaluateTargetPublishEligibility(
        {
          status: "FAILED",
          publishAttempts: [{ attemptNumber: 1, status: "FAILED", retryClass: "PERMANENT" }],
          socialAccount: activeFbAccount,
        },
        { isRetry: true },
      ).decision,
    ).toBe("blocked_permanent");
    expect(
      evaluateTargetPublishEligibility(
        {
          status: "FAILED",
          publishAttempts: [{ attemptNumber: 1, status: "FAILED", retryClass: "RATE_LIMITED" }],
          socialAccount: activeFbAccount,
        },
        { isRetry: true },
      ).decision,
    ).toBe("eligible");
    expect(
      evaluateTargetPublishEligibility(
        {
          status: "FAILED",
          publishAttempts: [{ attemptNumber: 1, status: "FAILED", retryClass: "TRANSIENT" }],
          socialAccount: activeFbAccount,
        },
        { isRetry: true },
      ).decision,
    ).toBe("eligible");
    expect(
      evaluateTargetPublishEligibility(
        {
          status: "FAILED",
          publishAttempts: [{ attemptNumber: 1, status: "UNCERTAIN", retryClass: "UNCERTAIN" }],
          socialAccount: activeFbAccount,
        },
        { isRetry: true },
      ).decision,
    ).toBe("blocked_uncertain");
  });

  it("reuses Stage 5 hardening for Instagram single-image publishing and mixed FB+IG partial failures", async () => {
    process.env.META_INSTAGRAM_APP_ID = "ig-app-1";
    process.env.META_INSTAGRAM_APP_SECRET = "ig-secret-1";
    process.env.META_INSTAGRAM_CONFIG_ID = "1514132037523802";
    process.env.META_INSTAGRAM_REDIRECT_URI =
      "http://localhost:3000/api/integrations/instagram/callback";

    const base = makeBaseState();
    const encIg = encryptToken("IGAA_secret_token", buildTokenAad("org_a", "INSTAGRAM"));
    base.state.accounts.push({
      id: "acc_ig_1",
      organizationId: "org_a",
      platform: "INSTAGRAM",
      mode: "LIVE",
      platformAccountId: "17841400001",
      displayName: "IG Studio",
      handle: "igstudio",
      status: "ACTIVE",
      accountType: "BUSINESS",
      scopes: ["instagram_basic", "instagram_content_publish"],
      pageTasks: [],
      accessTokenEnc: encIg.ciphertext,
      refreshTokenEnc: null,
      encryptionKeyVersion: encIg.keyVersion,
      tokenExpiresAt: null,
      lastVerifiedAt: base.now,
      lastError: null,
    });
    base.state.media.push({
      id: "m_cloud_jpg",
      organizationId: "org_a",
      publicId: "cloudinary:socialfusion/org_a/ig1",
      url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_a/ig1.jpg",
      type: "IMAGE",
      mimeType: "image/jpeg",
      bytes: 120_000,
      width: 1080,
      height: 1080,
      durationSec: null,
      name: "ig1.jpg",
      tags: [],
      sourceMediaId: null,
      aspectPreset: null,
      createdAt: base.now,
    });
    base.state.posts[0].mediaIds = ["m_cloud_jpg"];
    base.state.targets.push({
      ...base.state.targets[0],
      id: "t_ig",
      socialAccountId: "acc_ig_1",
    });

    const mem = createInMemoryDb(base.state);
    const mixedFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      // Facebook succeeds.
      if (s.includes("/111/photos")) {
        return new Response(JSON.stringify({ id: "p_1", post_id: "111_igmix" }), { status: 200 });
      }
      if (s.includes("/111_igmix")) {
        return new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/111/posts/igmix/" }),
          { status: 200 },
        );
      }
      // Instagram fails temporarily on first try.
      if (s.includes("content_publishing_limit")) {
        return new Response(
          JSON.stringify({ data: [{ quota_usage: 1, config: { quota_total: 100 } }] }),
          { status: 200 },
        );
      }
      if (s.endsWith("/17841400001/media")) {
        return new Response(JSON.stringify({ error: { code: 2 } }), { status: 500 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    const first = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      requestIdempotencyKey: "ig-mix-1",
      readMedia: async () => ({ buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]) }),
      fetchImpl: mixedFetch,
      now: base.now,
    });
    expect(first.status).toBe("PARTIALLY_FAILED");
    expect(first.targets.find((t) => t.platform === "FACEBOOK")?.status).toBe("PUBLISHED");
    expect(first.targets.find((t) => t.platform === "INSTAGRAM")?.status).toBe("FAILED");
    expect(first.attempts.find((a) => a.postTargetId === "t_ig")?.retryClass).toBe("TRANSIENT");

    // Replaying key returns exact persisted partial failure with 0 extra HTTP calls.
    const callCountAfterFirst = mixedFetch.mock.calls.length;
    const replay = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      requestIdempotencyKey: "ig-mix-1",
      fetchImpl: mixedFetch,
      now: base.now,
    });
    expect(replay).toEqual(first);
    expect(mixedFetch).toHaveBeenCalledTimes(callCountAfterFirst);

    // Retry with new key hits ONLY Instagram (Facebook stays PUBLISHED).
    const igRetryFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes("content_publishing_limit")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      if (s.endsWith("/17841400001/media")) return new Response(JSON.stringify({ id: "c_retry" }), { status: 200 });
      if (s.includes("/c_retry")) return new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 });
      if (s.endsWith("/media_publish")) return new Response(JSON.stringify({ id: "179_ok" }), { status: 200 });
      return new Response(JSON.stringify({ permalink: "https://www.instagram.com/p/IGRETRY/" }), { status: 200 });
    });

    const retried = await publishApprovedPost(mem.db, base.ownerA, "post_1", {
      requestIdempotencyKey: "ig-mix-2",
      fetchImpl: igRetryFetch,
      now: base.now,
    });
    expect(retried.status).toBe("PUBLISHED");
    expect(retried.targets.find((t) => t.platform === "FACEBOOK")?.platformPostId).toBe("111_igmix");
    expect(retried.targets.find((t) => t.platform === "INSTAGRAM")).toMatchObject({
      status: "PUBLISHED",
      platformPostId: "179_ok",
      platformPostUrl: "https://www.instagram.com/p/IGRETRY/",
    });
    expect(igRetryFetch.mock.calls.some(([u]) => String(u).includes("/111/"))).toBe(false);
    expect(igRetryFetch.mock.calls.every(([u]) => String(u).includes("graph.facebook.com"))).toBe(
      true,
    );
    expect(JSON.stringify(retried)).not.toContain("IGAA_secret_token");
  });
});
