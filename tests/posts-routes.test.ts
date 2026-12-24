import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getApiTenantContext: vi.fn(),
  listWorkspacePosts: vi.fn(),
  getWorkspacePostSummary: vi.fn(),
  createDraftPost: vi.fn(),
  getWorkspacePostById: vi.fn(),
  updateDraftPost: vi.fn(),
  deleteDraftPost: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/dal", () => ({
  getApiTenantContext: mocks.getApiTenantContext,
}));

vi.mock("@/lib/db", () => ({
  getDb: () => ({}),
}));

vi.mock("@/services/posts/post-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/posts/post-service")>();
  return {
    ...actual,
    listWorkspacePosts: mocks.listWorkspacePosts,
    getWorkspacePostSummary: mocks.getWorkspacePostSummary,
    createDraftPost: mocks.createDraftPost,
    getWorkspacePostById: mocks.getWorkspacePostById,
    updateDraftPost: mocks.updateDraftPost,
    deleteDraftPost: mocks.deleteDraftPost,
  };
});

import { GET as listGet, POST as createPost } from "@/app/api/posts/route";
import { DELETE as removePost, GET as getPost, PATCH as patchPost } from "@/app/api/posts/[id]/route";
import { proxy } from "@/proxy";
import { createDraftPostSchema, POST_CAPTION_MAX, POST_TARGET_OVERRIDE_MAX } from "@/schemas/post";
import { PlatformContentValidationError, PostNotEditableError } from "@/services/posts/post-service";
import { TenantNotFoundError } from "@/lib/tenant";

const OWNER = {
  user: { id: "u_owner", email: "o@test", name: "Owner", image: null },
  active: { organization: { id: "org_a", name: "Org A", slug: "org-a" }, role: "OWNER" as const },
  userId: "u_owner",
  organizationId: "org_a",
  role: "OWNER" as const,
};

const EDITOR = { ...OWNER, userId: "u_editor", role: "EDITOR" as const };
const VIEWER = { ...OWNER, userId: "u_viewer", role: "VIEWER" as const };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("post schema validation", () => {
  it("rejects empty captions, overly long captions, and invalid plannedFor dates", () => {
    expect(createDraftPostSchema.safeParse({ content: "   " }).success).toBe(false);
    expect(
      createDraftPostSchema.safeParse({ content: "a".repeat(POST_CAPTION_MAX + 1) }).success,
    ).toBe(false);
    expect(
      createDraftPostSchema.safeParse({ content: "Valid", plannedFor: "not-a-date" }).success,
    ).toBe(false);
    expect(
      createDraftPostSchema.safeParse({
        content: "Valid",
        socialAccountIds: ["acc_1", "acc_1"],
        targetOverrides: { acc_1: "  Custom IG caption  " },
        mediaIds: ["m_1", "m_1"],
      }),
    ).toMatchObject({
      success: true,
      data: {
        socialAccountIds: ["acc_1"],
        targetOverrides: { acc_1: "Custom IG caption" },
        mediaIds: ["m_1"],
        plannedFor: null,
      },
    });
    expect(
      createDraftPostSchema.safeParse({
        content: "Valid",
        targetOverrides: { acc_1: "   " },
      }),
    ).toMatchObject({
      success: true,
      data: { targetOverrides: { acc_1: null } },
    });
    expect(
      createDraftPostSchema.safeParse({
        content: "Valid",
        targetOverrides: { acc_1: "x".repeat(POST_TARGET_OVERRIDE_MAX + 1) },
      }).success,
    ).toBe(false);
  });
});

describe("proxy route protection for /posts", () => {
  it("redirects unauthenticated /posts requests to /login", () => {
    const res = proxy(new NextRequest("http://localhost:3000/posts"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });
});

describe("posts API route handlers", () => {
  it("returns 401 when unauthenticated", async () => {
    mocks.getApiTenantContext.mockResolvedValue(null);
    expect((await listGet(new NextRequest("http://localhost:3000/api/posts"))).status).toBe(401);
    expect(
      (await createPost(new NextRequest("http://localhost:3000/api/posts", { method: "POST" }))).status,
    ).toBe(401);
    expect(
      (
        await patchPost(new NextRequest("http://localhost:3000/api/posts/p_1", { method: "PATCH" }), {
          params: Promise.resolve({ id: "p_1" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await removePost(new NextRequest("http://localhost:3000/api/posts/p_1", { method: "DELETE" }), {
          params: Promise.resolve({ id: "p_1" }),
        })
      ).status,
    ).toBe(401);
  });

  it("enforces VIEWER read-only and EDITOR no-delete", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect(
      (await createPost(new NextRequest("http://localhost:3000/api/posts", { method: "POST" }))).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    expect(
      (
        await removePost(new NextRequest("http://localhost:3000/api/posts/p_1", { method: "DELETE" }), {
          params: Promise.resolve({ id: "p_1" }),
        })
      ).status,
    ).toBe(403);
  });

  it("returns 409 for non-draft mutations, 404 for foreign posts, and private no-store header", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.deleteDraftPost.mockRejectedValueOnce(new PostNotEditableError());
    const conflict = await removePost(
      new NextRequest("http://localhost:3000/api/posts/p_approved", { method: "DELETE" }),
      { params: Promise.resolve({ id: "p_approved" }) },
    );
    expect(conflict.status).toBe(409);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.getWorkspacePostById.mockRejectedValueOnce(new TenantNotFoundError("Post"));
    const notFound = await getPost(new NextRequest("http://localhost:3000/api/posts/p_other"), {
      params: Promise.resolve({ id: "p_other" }),
    });
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("Cache-Control")).toContain("no-store");

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.createDraftPost.mockResolvedValueOnce({ id: "p_new", status: "DRAFT" });
    const created = await createPost(
      new NextRequest("http://localhost:3000/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Draft hello" }),
      }),
    );
    expect(created.status).toBe(201);
  });

  it("returns 422 with per-target issues when platform constraints are violated", async () => {
    const issue = {
      socialAccountId: "a_ig",
      platform: "INSTAGRAM" as const,
      displayName: "Acme IG",
      severity: "error" as const,
      code: "CAPTION_TOO_LONG" as const,
      message: "Acme IG caption exceeds 2,200 characters.",
    };

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.createDraftPost.mockRejectedValueOnce(new PlatformContentValidationError([issue]));
    const createRes = await createPost(
      new NextRequest("http://localhost:3000/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "x".repeat(2201), socialAccountIds: ["a_ig"] }),
      }),
    );
    expect(createRes.status).toBe(422);
    expect(await createRes.json()).toEqual({ error: issue.message, issues: [issue] });

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.updateDraftPost.mockRejectedValueOnce(new PlatformContentValidationError([issue]));
    const patchRes = await patchPost(
      new NextRequest("http://localhost:3000/api/posts/p_1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "x".repeat(2201), socialAccountIds: ["a_ig"] }),
      }),
      { params: Promise.resolve({ id: "p_1" }) },
    );
    expect(patchRes.status).toBe(422);
    expect(await patchRes.json()).toEqual({ error: issue.message, issues: [issue] });
  });
});
