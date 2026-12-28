import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  getWorkspaceBrandVoice,
  upsertWorkspaceBrandVoice,
} from "@/services/ai/brand-voice-service";
import {
  AiDailyLimitExceededError,
  generateWorkspaceCaptions,
} from "@/services/ai/caption-service";
import { submitPostForApproval } from "@/services/approvals/approval-service";
import { createDraftPost } from "@/services/posts/post-service";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;

const TEST_AI_CONFIG = {
  apiKey: "sk-int-test-secret",
  baseUrl: "https://api.example-ai.test/v1",
  providerHost: "api.example-ai.test",
  model: "test-model-int",
  dailyRequestLimit: 2,
};

async function seedFixture() {
  const [ownerA, editorA, viewerA, ownerB] = await Promise.all([
    testDb.user.create({ data: { email: "owner-a@ai.test", name: "Owner A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "editor-a@ai.test", name: "Editor A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "viewer-a@ai.test", name: "Viewer A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "owner-b@ai.test", name: "Owner B", passwordHash: "x" } }),
  ]);

  const orgA = await testDb.organization.create({
    data: {
      name: "AI Org A",
      slug: "ai-org-a",
      members: {
        create: [
          { userId: ownerA.id, role: "OWNER" },
          { userId: editorA.id, role: "EDITOR" },
          { userId: viewerA.id, role: "VIEWER" },
        ],
      },
    },
  });

  const orgB = await testDb.organization.create({
    data: {
      name: "AI Org B",
      slug: "ai-org-b",
      members: { create: [{ userId: ownerB.id, role: "OWNER" }] },
    },
  });

  const fbA = await testDb.socialAccount.create({
    data: {
      organizationId: orgA.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "fb-ai-a",
      displayName: "Org A FB",
      status: "ACTIVE",
      lastVerifiedAt: new Date(),
    },
  });

  const fbB = await testDb.socialAccount.create({
    data: {
      organizationId: orgB.id,
      platform: "FACEBOOK",
      mode: "LIVE",
      platformAccountId: "fb-ai-b",
      displayName: "Org B FB",
      status: "ACTIVE",
      lastVerifiedAt: new Date(),
    },
  });

  return {
    orgA,
    orgB,
    ownerA: { userId: ownerA.id, organizationId: orgA.id, role: "OWNER" as const },
    editorA: { userId: editorA.id, organizationId: orgA.id, role: "EDITOR" as const },
    viewerA: { userId: viewerA.id, organizationId: orgA.id, role: "VIEWER" as const },
    ownerB: { userId: ownerB.id, organizationId: orgB.id, role: "OWNER" as const },
    fbA,
    fbB,
  };
}

beforeAll(() => {
  testDb = getTestDb();
});

beforeEach(async () => {
  await cleanTestDb(testDb);
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
});

describe("AI Content Intelligence PostgreSQL integration (socialfusion_test)", () => {
  it("persists Brand Voice per organization with RBAC and tenant isolation", async () => {
    const s = await seedFixture();

    await expect(
      upsertWorkspaceBrandVoice(testDb, s.editorA, { preferredTone: "Nope" }),
    ).rejects.toBeInstanceOf(TenantForbiddenError);

    const saved = await upsertWorkspaceBrandVoice(testDb, s.ownerA, {
      businessDescription: "Independent coffee shop",
      industry: "Coffee",
      targetAudience: "Local commuters",
      preferredTone: "Warm",
      preferredLanguage: "English",
      defaultCallToAction: "Visit us today",
      preferredKeywords: ["roasted", "Roasted", "local"],
      avoidWords: ["guaranteed"],
    });
    expect(saved.preferredKeywords).toEqual(["roasted", "local"]);
    expect(saved.avoidWords).toEqual(["guaranteed"]);

    // Org B stays completely isolated.
    const orgBVoice = await getWorkspaceBrandVoice(testDb, s.ownerB);
    expect(orgBVoice.businessDescription).toBeNull();
  });

  it("enforces concurrent daily quota atomically, blocks foreign accounts, and logs metadata only", async () => {
    const s = await seedFixture();
    await upsertWorkspaceBrandVoice(testDb, s.ownerA, {
      preferredTone: "Clear and helpful",
      avoidWords: ["free forever"],
    });

    await expect(
      generateWorkspaceCaptions(
        testDb,
        s.ownerA,
        { idea: "Cross org attempt", socialAccountIds: [s.fbB.id] },
        { config: TEST_AI_CONFIG },
      ),
    ).rejects.toBeInstanceOf(TenantNotFoundError);

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  originalCaption: "Polished launch caption",
                  suggestions: [
                    {
                      platform: "FACEBOOK",
                      caption: "Facebook launch caption",
                      hashtags: ["#Launch"],
                      hook: "New release",
                    },
                  ],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 60 },
        }),
        { status: 200 },
      ),
    );

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        generateWorkspaceCaptions(
          testDb,
          s.editorA,
          { idea: "Unique secret idea phrase", socialAccountIds: [s.fbA.id] },
          { fetchImpl: mockFetch, config: TEST_AI_CONFIG },
        ),
      ),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(
      results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .every((r) => r.reason instanceof AiDailyLimitExceededError),
    ).toBe(true);

    const quotaRow = await testDb.aiDailyQuota.findFirst({ where: { organizationId: s.orgA.id } });
    expect(quotaRow?.requestCount).toBe(2);

    const usageLogs = await testDb.aiUsageLog.findMany({ where: { organizationId: s.orgA.id } });
    expect(usageLogs).toHaveLength(2);
    expect(JSON.stringify(usageLogs)).not.toContain("Unique secret idea phrase");
    expect(JSON.stringify(usageLogs)).not.toContain("Polished launch caption");

    // End-to-end: apply generated result to normal draft and submit for approval.
    const generated = (
      results.find((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof generateWorkspaceCaptions>>> =>
        r.status === "fulfilled",
      )
    )!.value;

    const draft = await createDraftPost(testDb, s.editorA, {
      content: generated.originalCaption,
      socialAccountIds: [s.fbA.id],
      targetOverrides: { [s.fbA.id]: generated.suggestions[0].caption },
    });
    expect(draft.status).toBe("DRAFT");

    const submitted = await submitPostForApproval(testDb, s.editorA, draft.id);
    expect(submitted.status).toBe("PENDING_APPROVAL");
  });
});
