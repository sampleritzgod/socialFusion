import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { PrismaClient } from "@/generated/prisma/client";

const mocks = vi.hoisted(() => ({
  getApiTenantContext: vi.fn(),
  getWorkspaceBrandVoice: vi.fn(),
  upsertWorkspaceBrandVoice: vi.fn(),
  generateWorkspaceCaptions: vi.fn(),
  createDraftPost: vi.fn(),
  submitPostForApproval: vi.fn(),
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

vi.mock("@/services/ai/brand-voice-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/ai/brand-voice-service")>();
  return {
    ...actual,
    getWorkspaceBrandVoice: mocks.getWorkspaceBrandVoice,
    upsertWorkspaceBrandVoice: mocks.upsertWorkspaceBrandVoice,
  };
});

vi.mock("@/services/ai/caption-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/ai/caption-service")>();
  return {
    ...actual,
    generateWorkspaceCaptions: mocks.generateWorkspaceCaptions,
  };
});

vi.mock("@/services/posts/post-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/posts/post-service")>();
  return {
    ...actual,
    createDraftPost: mocks.createDraftPost,
  };
});

vi.mock("@/services/approvals/approval-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/approvals/approval-service")>();
  return {
    ...actual,
    submitPostForApproval: mocks.submitPostForApproval,
  };
});

import { GET as getBrandVoice, PUT as putBrandVoice } from "@/app/api/brand-voice/route";
import { POST as generateCaptions } from "@/app/api/ai/captions/route";
import { POST as createPost } from "@/app/api/posts/route";
import { POST as submitPost } from "@/app/api/posts/[id]/submit/route";
import { TenantNotFoundError } from "@/lib/tenant";
import {
  AiNotConfiguredError,
  AiRateLimitError,
  AiTimeoutError,
} from "@/services/ai/ai-provider";
import { AiDailyLimitExceededError } from "@/services/ai/caption-service";
import { IneligibleSocialAccountError } from "@/services/posts/post-service";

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

describe("Brand Voice API route handlers", () => {
  it("enforces auth, RBAC (OWNER/ADMIN write only), and no-store cache headers", async () => {
    mocks.getApiTenantContext.mockResolvedValueOnce(null);
    expect((await getBrandVoice()).status).toBe(401);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    expect(
      (
        await putBrandVoice(
          new NextRequest("http://localhost:3000/api/brand-voice", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ preferredTone: "Warm" }),
          }),
        )
      ).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect(
      (
        await putBrandVoice(
          new NextRequest("http://localhost:3000/api/brand-voice", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ preferredTone: "Warm" }),
          }),
        )
      ).status,
    ).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(OWNER);
    mocks.upsertWorkspaceBrandVoice.mockResolvedValueOnce({
      preferredTone: "Warm",
      preferredLanguage: "English",
    });
    const ok = await putBrandVoice(
      new NextRequest("http://localhost:3000/api/brand-voice", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferredTone: "Warm" }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toContain("no-store");
  });
});

describe("AI captions API route handler", () => {
  it("enforces auth (401), VIEWER read-only (403), and error status mapping", async () => {
    const req = () =>
      new NextRequest("http://localhost:3000/api/ai/captions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea: "Autumn roast launch", socialAccountIds: ["acc_fb"] }),
      });

    mocks.getApiTenantContext.mockResolvedValueOnce(null);
    expect((await generateCaptions(req())).status).toBe(401);

    mocks.getApiTenantContext.mockResolvedValueOnce(VIEWER);
    expect((await generateCaptions(req())).status).toBe(403);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.generateWorkspaceCaptions.mockRejectedValueOnce(new AiNotConfiguredError());
    expect((await generateCaptions(req())).status).toBe(503);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.generateWorkspaceCaptions.mockRejectedValueOnce(
      new AiDailyLimitExceededError({
        usedToday: 25,
        dailyLimit: 25,
        remainingToday: 0,
        usageDate: "2026-12-26",
      }),
    );
    const quotaRes = await generateCaptions(req());
    expect(quotaRes.status).toBe(429);
    expect((await quotaRes.json()).quota.remainingToday).toBe(0);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.generateWorkspaceCaptions.mockRejectedValueOnce(new AiRateLimitError());
    expect((await generateCaptions(req())).status).toBe(429);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.generateWorkspaceCaptions.mockRejectedValueOnce(new AiTimeoutError());
    expect((await generateCaptions(req())).status).toBe(504);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.generateWorkspaceCaptions.mockRejectedValueOnce(new TenantNotFoundError("SocialAccount"));
    expect((await generateCaptions(req())).status).toBe(404);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.generateWorkspaceCaptions.mockRejectedValueOnce(new IneligibleSocialAccountError());
    expect((await generateCaptions(req())).status).toBe(400);
  });

  it("supports concurrent daily quota enforcement and draft -> submit approval flow", async () => {
    const { generateWorkspaceCaptions: realGenerate } = await vi.importActual<
      typeof import("@/services/ai/caption-service")
    >("@/services/ai/caption-service");
    mocks.getWorkspaceBrandVoice.mockResolvedValue(null);

    // Simulate atomic DB quota row under 5 concurrent calls with limit = 2.
    let requestCount = 0;
    const logs: Array<Record<string, unknown>> = [];

    const fakeDb = {
      organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: "EDITOR" }) },
      socialAccount: {
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([{ id: "acc_fb", platform: "FACEBOOK" }]),
      },
      brandVoice: { findUnique: vi.fn().mockResolvedValue(null) },
      aiUsageLog: {
        updateMany: vi.fn().mockImplementation(async ({ data }) => {
          logs.push(data);
          return { count: 1 };
        }),
      },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          aiDailyQuota: {
            createMany: vi.fn().mockResolvedValue({ count: 0 }),
            updateMany: vi.fn().mockImplementation(async ({ where }) => {
              const limit = where.requestCount.lt as number;
              if (requestCount < limit) {
                requestCount += 1;
                return { count: 1 };
              }
              return { count: 0 };
            }),
            findUnique: vi.fn().mockImplementation(async () => ({ requestCount })),
            findUniqueOrThrow: vi.fn().mockImplementation(async () => ({ requestCount })),
          },
          aiUsageLog: {
            create: vi.fn().mockImplementation(async ({ data }) => {
              logs.push(data);
              return { id: `log_${logs.length}` };
            }),
          },
        };
        return cb(tx);
      }),
    } as unknown as PrismaClient;

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  originalCaption: "Freshly brewed autumn roast.",
                  suggestions: [
                    {
                      platform: "FACEBOOK",
                      caption: "Drop by for our autumn roast.",
                      hashtags: ["#Coffee"],
                      hook: "New roast",
                    },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 50, completion_tokens: 30 },
        }),
        { status: 200 },
      );
    });

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        realGenerate(
          fakeDb,
          { userId: "u_editor", organizationId: "org_a", role: "EDITOR" },
          { idea: "Autumn roast launch", socialAccountIds: ["acc_fb"] },
          {
            fetchImpl: mockFetch,
            config: {
              apiKey: "sk-test",
              baseUrl: "https://api.example.test/v1",
              providerHost: "api.example.test",
              model: "model-x",
              dailyRequestLimit: 2,
            },
          },
        ),
      ),
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(3);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(AiDailyLimitExceededError);
    }
    expect(requestCount).toBe(2);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    // Logs must never contain prompt or response text.
    expect(JSON.stringify(logs)).not.toContain("Autumn roast launch");
    expect(JSON.stringify(logs)).not.toContain("Freshly brewed");

    // Verify applying AI result -> POST /api/posts (draft) -> POST /api/posts/[id]/submit.
    const sample = (
      fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof realGenerate>>>
    ).value;
    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.createDraftPost.mockResolvedValueOnce({ id: "p_ai_1", status: "DRAFT" });
    const draftRes = await createPost(
      new NextRequest("http://localhost:3000/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: sample.originalCaption,
          socialAccountIds: ["acc_fb"],
          targetOverrides: { acc_fb: sample.suggestions[0].caption },
        }),
      }),
    );
    expect(draftRes.status).toBe(201);

    mocks.getApiTenantContext.mockResolvedValueOnce(EDITOR);
    mocks.submitPostForApproval.mockResolvedValueOnce({
      id: "p_ai_1",
      status: "PENDING_APPROVAL",
    });
    const submitRes = await submitPost(
      new NextRequest("http://localhost:3000/api/posts/p_ai_1/submit", { method: "POST" }),
      { params: Promise.resolve({ id: "p_ai_1" }) },
    );
    expect(submitRes.status).toBe(200);
    expect((await submitRes.json()).item.status).toBe("PENDING_APPROVAL");
  });
});
