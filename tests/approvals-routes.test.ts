import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getApiTenantContext: vi.fn(),
  submitPostForApproval: vi.fn(),
  withdrawPostFromApproval: vi.fn(),
  approveSubmittedPost: vi.fn(),
  rejectSubmittedPost: vi.fn(),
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

vi.mock("@/services/approvals/approval-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/approvals/approval-service")>();
  return {
    ...actual,
    submitPostForApproval: mocks.submitPostForApproval,
    withdrawPostFromApproval: mocks.withdrawPostFromApproval,
    approveSubmittedPost: mocks.approveSubmittedPost,
    rejectSubmittedPost: mocks.rejectSubmittedPost,
  };
});

import { POST as submitPost } from "@/app/api/posts/[id]/submit/route";
import { POST as withdrawPost } from "@/app/api/posts/[id]/withdraw/route";
import { POST as approvePost } from "@/app/api/posts/[id]/approve/route";
import { POST as rejectPost } from "@/app/api/posts/[id]/reject/route";
import {
  APPROVAL_COMMENT_MAX,
  approvePostSchema,
  rejectPostSchema,
} from "@/schemas/approval";
import { InvalidApprovalTransitionError } from "@/services/approvals/approval-service";
import { PlatformContentValidationError } from "@/services/posts/post-service";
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

const params = (id = "p_1") => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("approval schema validation", () => {
  it("normalizes optional approval notes and requires non-empty rejection reasons", () => {
    expect(approvePostSchema.safeParse({})).toMatchObject({ success: true, data: { comment: null } });
    expect(approvePostSchema.safeParse({ comment: "  Looks great  " })).toMatchObject({
      success: true,
      data: { comment: "Looks great" },
    });
    expect(
      approvePostSchema.safeParse({ comment: "a".repeat(APPROVAL_COMMENT_MAX + 1) }).success,
    ).toBe(false);

    expect(rejectPostSchema.safeParse({}).success).toBe(false);
    expect(rejectPostSchema.safeParse({ comment: "no" }).success).toBe(false);
    expect(rejectPostSchema.safeParse({ comment: "  Needs stronger hook  " })).toMatchObject({
      success: true,
      data: { comment: "Needs stronger hook" },
    });
  });
});

describe("approval API route handlers", () => {
  it("returns 401 when unauthenticated across all approval routes", async () => {
    mocks.getApiTenantContext.mockResolvedValue(null);
    expect(
      (await submitPost(new NextRequest("http://localhost:3000/api/posts/p_1/submit", { method: "POST" }), params())).status,
    ).toBe(401);
    expect(
      (await withdrawPost(new NextRequest("http://localhost:3000/api/posts/p_1/withdraw", { method: "POST" }), params())).status,
    ).toBe(401);
    expect(
      (await approvePost(new NextRequest("http://localhost:3000/api/posts/p_1/approve", { method: "POST" }), params())).status,
    ).toBe(401);
    expect(
      (await rejectPost(new NextRequest("http://localhost:3000/api/posts/p_1/reject", { method: "POST" }), params())).status,
    ).toBe(401);
  });

  it("enforces role permissions: VIEWER cannot submit/withdraw, EDITOR cannot approve/reject", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect(
      (await submitPost(new NextRequest("http://localhost:3000/api/posts/p_1/submit", { method: "POST" }), params())).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect(
      (await withdrawPost(new NextRequest("http://localhost:3000/api/posts/p_1/withdraw", { method: "POST" }), params())).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    expect(
      (await approvePost(new NextRequest("http://localhost:3000/api/posts/p_1/approve", { method: "POST" }), params())).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    expect(
      (
        await rejectPost(
          new NextRequest("http://localhost:3000/api/posts/p_1/reject", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ comment: "Reason text" }),
          }),
          params(),
        )
      ).status,
    ).toBe(403);
  });

  it("returns 400 for invalid reject payload, 404 for foreign post, 409 for invalid transition, and 200 on success", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    const badReject = await rejectPost(
      new NextRequest("http://localhost:3000/api/posts/p_1/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not-json",
      }),
      params(),
    );
    expect(badReject.status).toBe(400);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.approveSubmittedPost.mockRejectedValueOnce(new TenantNotFoundError("Post"));
    const notFound = await approvePost(
      new NextRequest("http://localhost:3000/api/posts/p_foreign/approve", { method: "POST" }),
      params("p_foreign"),
    );
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("Cache-Control")).toContain("no-store");

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.submitPostForApproval.mockRejectedValueOnce(
      new InvalidApprovalTransitionError("Already pending."),
    );
    const conflict = await submitPost(
      new NextRequest("http://localhost:3000/api/posts/p_1/submit", { method: "POST" }),
      params(),
    );
    expect(conflict.status).toBe(409);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.approveSubmittedPost.mockResolvedValueOnce({ id: "p_1", status: "APPROVED" });
    const ok = await approvePost(
      new NextRequest("http://localhost:3000/api/posts/p_1/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: "Ready!" }),
      }),
      params(),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toContain("no-store");
  });

  it("returns 422 on submit platform validation error, 400 on blank reject comment, and safe 500 on DB failure", async () => {
    const issue = {
      socialAccountId: "a_x",
      platform: "X" as const,
      displayName: "Acme X",
      severity: "error" as const,
      code: "CAPTION_TOO_LONG" as const,
      message: "Acme X caption exceeds 280 characters.",
    };

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.submitPostForApproval.mockRejectedValueOnce(new PlatformContentValidationError([issue]));
    const unprocessable = await submitPost(
      new NextRequest("http://localhost:3000/api/posts/p_1/submit", { method: "POST" }),
      params(),
    );
    expect(unprocessable.status).toBe(422);
    expect(await unprocessable.json()).toEqual({ error: issue.message, issues: [issue] });

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    const blankReject = await rejectPost(
      new NextRequest("http://localhost:3000/api/posts/p_1/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: "   " }),
      }),
      params(),
    );
    expect(blankReject.status).toBe(400);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.approveSubmittedPost.mockRejectedValueOnce(new Error("sensitive database connection string"));
    const serverErr = await approvePost(
      new NextRequest("http://localhost:3000/api/posts/p_1/approve", { method: "POST" }),
      params(),
    );
    expect(serverErr.status).toBe(500);
    const errBody = await serverErr.json();
    expect(errBody).toEqual({ error: "Could not approve post." });
    expect(JSON.stringify(errBody)).not.toContain("sensitive database");
  });
});
