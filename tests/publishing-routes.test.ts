import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getApiTenantContext: vi.fn(),
  publishApprovedPost: vi.fn(),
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

vi.mock("@/services/publishing/publish-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/publishing/publish-service")>();
  return {
    ...actual,
    publishApprovedPost: mocks.publishApprovedPost,
  };
});

import { POST as publishPost } from "@/app/api/posts/[id]/publish/route";
import { TenantNotFoundError } from "@/lib/tenant";
import { FacebookPublishValidationError } from "@/services/publishing/facebook-publisher";
import {
  PublishCapabilityError,
  PublishConflictError,
  PublishIdempotencyConflictError,
  PublishPersistenceError,
  PublishPreconditionError,
  PublishUncertainOutcomeError,
} from "@/services/publishing/publish-service";

const OWNER = {
  user: { id: "u_owner", email: "o@test", name: "Owner", image: null },
  active: { organization: { id: "org_a", name: "Org A", slug: "org-a" }, role: "OWNER" as const },
  userId: "u_owner",
  organizationId: "org_a",
  role: "OWNER" as const,
};

const EDITOR = { ...OWNER, userId: "u_editor", role: "EDITOR" as const };
const VIEWER = { ...OWNER, userId: "u_viewer", role: "VIEWER" as const };
const params = (id = "p_1") => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/posts/[id]/publish route handler", () => {
  it("returns 401 unauthenticated and 403 for EDITOR and VIEWER", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(null);
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(401);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(403);
  });

  it("maps validation/capability (422), conflicts/uncertain (409), foreign post (404), and success (200)", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new FacebookPublishValidationError("Video unsupported"));
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(422);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new PublishCapabilityError("Missing pages_manage_posts"));
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(422);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new PublishPreconditionError("Not approved"));
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(409);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new PublishConflictError("Already in progress"));
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(409);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new PublishUncertainOutcomeError());
    expect(
      (await publishPost(new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }), params())).status,
    ).toBe(409);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new PublishIdempotencyConflictError());
    const idemConflict = await publishPost(
      new NextRequest("http://localhost:3000/api/posts/p_1/publish", {
        method: "POST",
        headers: { "Idempotency-Key": "reused-key" },
      }),
      params(),
    );
    expect(idemConflict.status).toBe(409);
    expect(idemConflict.headers.get("Cache-Control")).toContain("no-store");

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new PublishPersistenceError());
    const persistErr = await publishPost(
      new NextRequest("http://localhost:3000/api/posts/p_1/publish", { method: "POST" }),
      params(),
    );
    expect(persistErr.status).toBe(500);
    expect(persistErr.headers.get("Cache-Control")).toContain("no-store");
    expect(await persistErr.json()).toEqual({
      error:
        "The platform may have accepted this post, but saving the confirmation failed. Verify on the platform before retrying.",
    });

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockRejectedValueOnce(new TenantNotFoundError("Post"));
    const notFound = await publishPost(
      new NextRequest("http://localhost:3000/api/posts/p_other/publish", { method: "POST" }),
      params("p_other"),
    );
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("Cache-Control")).toContain("no-store");

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.publishApprovedPost.mockResolvedValueOnce({ id: "p_1", status: "PUBLISHED" });
    const ok = await publishPost(
      new NextRequest("http://localhost:3000/api/posts/p_1/publish", {
        method: "POST",
        headers: { "Idempotency-Key": "req-abc-123" },
      }),
      params(),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toContain("no-store");
    expect(mocks.publishApprovedPost).toHaveBeenLastCalledWith(
      {},
      { userId: "u_owner", organizationId: "org_a", role: "OWNER" },
      "p_1",
      { requestIdempotencyKey: "req-abc-123" },
    );
  });
});
