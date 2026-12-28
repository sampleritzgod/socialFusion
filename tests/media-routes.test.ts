import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getApiTenantContext: vi.fn(),
  listWorkspaceMedia: vi.fn(),
  getWorkspaceMediaSummary: vi.fn(),
  uploadWorkspaceMedia: vi.fn(),
  getWorkspaceMediaById: vi.fn(),
  deleteWorkspaceMedia: vi.fn(),
  readWorkspaceMediaFile: vi.fn(),
  adaptWorkspaceMedia: vi.fn(),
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

vi.mock("@/services/media/media-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/media/media-service")>();
  return {
    ...actual,
    listWorkspaceMedia: mocks.listWorkspaceMedia,
    getWorkspaceMediaSummary: mocks.getWorkspaceMediaSummary,
    uploadWorkspaceMedia: mocks.uploadWorkspaceMedia,
    getWorkspaceMediaById: mocks.getWorkspaceMediaById,
    deleteWorkspaceMedia: mocks.deleteWorkspaceMedia,
    readWorkspaceMediaFile: mocks.readWorkspaceMediaFile,
    adaptWorkspaceMedia: mocks.adaptWorkspaceMedia,
  };
});

import { GET as listGet, POST as uploadPost } from "@/app/api/media/route";
import { DELETE as mediaDelete, GET as mediaGet } from "@/app/api/media/[id]/route";
import { GET as fileGet } from "@/app/api/media/[id]/file/route";
import { POST as adaptPost } from "@/app/api/media/[id]/adapt/route";
import { proxy } from "@/proxy";
import { MAX_MEDIA_BYTES } from "@/schemas/media";
import { ImageProcessingError } from "@/services/media/image-processor";
import { MediaInUseError } from "@/services/media/media-service";
import { MediaStorageConfigError } from "@/services/media/storage";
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

describe("proxy route protection for /media", () => {
  it("redirects unauthenticated /media requests to /login", () => {
    const res = proxy(new NextRequest("http://localhost:3000/media"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });
});

describe("media API route handlers", () => {
  it("returns 401 when unauthenticated on list, upload, delete, and file download", async () => {
    mocks.getApiTenantContext.mockResolvedValue(null);

    expect((await listGet(new NextRequest("http://localhost:3000/api/media"))).status).toBe(401);
    expect(
      (await uploadPost(new NextRequest("http://localhost:3000/api/media", { method: "POST" }))).status,
    ).toBe(401);
    expect(
      (
        await mediaDelete(new NextRequest("http://localhost:3000/api/media/m_1", { method: "DELETE" }), {
          params: Promise.resolve({ id: "m_1" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fileGet(new NextRequest("http://localhost:3000/api/media/m_1/file"), {
          params: Promise.resolve({ id: "m_1" }),
        })
      ).status,
    ).toBe(401);
  });

  it("enforces VIEWER read-only and EDITOR no-delete on HTTP routes", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect(
      (await uploadPost(new NextRequest("http://localhost:3000/api/media", { method: "POST" }))).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    expect(
      (
        await mediaDelete(new NextRequest("http://localhost:3000/api/media/m_1", { method: "DELETE" }), {
          params: Promise.resolve({ id: "m_1" }),
        })
      ).status,
    ).toBe(403);
  });

  it("returns 413 for files exceeding 10 MB and 503 when storage is unconfigured", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    const bigForm = new FormData();
    bigForm.append("file", new File([new Uint8Array(MAX_MEDIA_BYTES + 1)], "huge.png", { type: "image/png" }));
    const bigReq = new NextRequest("http://localhost:3000/api/media", {
      method: "POST",
      body: bigForm,
    });
    expect((await uploadPost(bigReq)).status).toBe(413);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.uploadWorkspaceMedia.mockRejectedValueOnce(new MediaStorageConfigError("Missing Cloudinary."));
    const okForm = new FormData();
    okForm.append("file", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "ok.png", { type: "image/png" }));
    const cfgReq = new NextRequest("http://localhost:3000/api/media", {
      method: "POST",
      body: okForm,
    });
    expect((await uploadPost(cfgReq)).status).toBe(503);
  });

  it("returns 409 when deleting attached media and 404 for foreign/missing media", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.deleteWorkspaceMedia.mockRejectedValueOnce(new MediaInUseError(2));
    const inUseRes = await mediaDelete(
      new NextRequest("http://localhost:3000/api/media/m_used", { method: "DELETE" }),
      { params: Promise.resolve({ id: "m_used" }) },
    );
    expect(inUseRes.status).toBe(409);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.getWorkspaceMediaById.mockRejectedValueOnce(new TenantNotFoundError("Media"));
    const foreignRes = await mediaGet(new NextRequest("http://localhost:3000/api/media/m_other"), {
      params: Promise.resolve({ id: "m_other" }),
    });
    expect(foreignRes.status).toBe(404);
  });

  it("serves authorized file bytes with nosniff and sandbox headers", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    mocks.readWorkspaceMediaFile.mockResolvedValueOnce({
      buffer: bytes,
      mimeType: "image/png",
      name: "demo.png",
      bytes: bytes.length,
    });

    const res = await fileGet(new NextRequest("http://localhost:3000/api/media/m_1/file"), {
      params: Promise.resolve({ id: "m_1" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("Cache-Control")).toContain("private");
  });

  it("handles POST /api/media/[id]/adapt auth, RBAC, validation errors, 404, 503, and 201", async () => {
    const adaptReq = (body: unknown = { preset: "square" }) =>
      new NextRequest("http://localhost:3000/api/media/m_1/adapt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const ctx = { params: Promise.resolve({ id: "m_1" }) };

    mocks.getApiTenantContext.mockResolvedValueOnce(null);
    expect((await adaptPost(adaptReq(), ctx)).status).toBe(401);

    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect((await adaptPost(adaptReq(), ctx)).status).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.adaptWorkspaceMedia.mockRejectedValueOnce(
      new ImageProcessingError("invalid_crop", "Crop out of bounds."),
    );
    expect((await adaptPost(adaptReq(), ctx)).status).toBe(400);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.adaptWorkspaceMedia.mockRejectedValueOnce(new TenantNotFoundError("Media"));
    expect((await adaptPost(adaptReq(), ctx)).status).toBe(404);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.adaptWorkspaceMedia.mockRejectedValueOnce(new MediaStorageConfigError("Missing config"));
    expect((await adaptPost(adaptReq(), ctx)).status).toBe(503);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.adaptWorkspaceMedia.mockResolvedValueOnce({
      id: "media_adapted_1",
      name: "hero-square.png",
      sourceMediaId: "m_1",
      aspectPreset: "square",
    });
    const okRes = await adaptPost(adaptReq({ preset: "square", offsetX: 0.5, offsetY: 0.5 }), ctx);
    expect(okRes.status).toBe(201);
    expect(okRes.headers.get("Cache-Control")).toContain("no-store");
    expect((await okRes.json()).item).toMatchObject({
      id: "media_adapted_1",
      sourceMediaId: "m_1",
      aspectPreset: "square",
    });
  });
});
