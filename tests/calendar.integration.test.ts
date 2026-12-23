import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { bucketPostsByLocalDate } from "@/features/calendar/calendar-dates";
import { TenantForbiddenError } from "@/lib/tenant";
import {
  createDraftPost,
  listWorkspacePosts,
  updateDraftPost,
} from "@/services/posts/post-service";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

let testDb: PrismaClient;

async function seedCalendarFixture() {
  const [ownerA, viewerA, ownerB] = await Promise.all([
    testDb.user.create({ data: { email: "cal-owner-a@test.local", name: "Owner A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "cal-viewer-a@test.local", name: "Viewer A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "cal-owner-b@test.local", name: "Owner B", passwordHash: "x" } }),
  ]);

  const orgA = await testDb.organization.create({
    data: {
      name: "Cal Org A",
      slug: "cal-org-a",
      members: {
        create: [
          { userId: ownerA.id, role: "OWNER" },
          { userId: viewerA.id, role: "VIEWER" },
        ],
      },
    },
  });

  const orgB = await testDb.organization.create({
    data: {
      name: "Cal Org B",
      slug: "cal-org-b",
      members: { create: [{ userId: ownerB.id, role: "OWNER" }] },
    },
  });

  return {
    ownerA: { userId: ownerA.id, organizationId: orgA.id, role: "OWNER" as const },
    viewerA: { userId: viewerA.id, organizationId: orgA.id, role: "VIEWER" as const },
    ownerB: { userId: ownerB.id, organizationId: orgB.id, role: "OWNER" as const },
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

describe("calendar planning PostgreSQL integration (socialfusion_test)", () => {
  it("moves drafts from unscheduled to Date A to Date B while enforcing tenant isolation and viewer read-only", async () => {
    const s = await seedCalendarFixture();

    const draftA = await createDraftPost(testDb, s.ownerA, {
      title: "Needs a date",
      content: "Unscheduled draft content",
      plannedFor: null,
    });
    await createDraftPost(testDb, s.ownerB, {
      title: "Org B Planned",
      content: "Secret Org B calendar entry",
      plannedFor: "2026-12-30T10:00:00.000Z",
    });

    // Org A calendar sees only Org A unscheduled draft (no leakage from Org B).
    let viewerPosts = await listWorkspacePosts(testDb, s.viewerA);
    let buckets = bucketPostsByLocalDate(viewerPosts, "Asia/Kolkata");
    expect(buckets.unscheduled.map((p) => p.id)).toEqual([draftA.id]);
    expect(Object.keys(buckets.byDate)).toHaveLength(0);

    // Viewer cannot assign a planned date.
    await expect(
      updateDraftPost(testDb, s.viewerA, draftA.id, {
        content: "Unscheduled draft content",
        plannedFor: "2026-12-30T10:00:00.000Z",
      }),
    ).rejects.toBeInstanceOf(TenantForbiddenError);

    // Owner assigns Date A (2026-12-30T20:00Z -> Dec 31 in Asia/Kolkata, Dec 30 in UTC).
    await updateDraftPost(testDb, s.ownerA, draftA.id, {
      title: "Needs a date",
      content: "Unscheduled draft content",
      plannedFor: "2026-12-30T20:00:00.000Z",
    });
    viewerPosts = await listWorkspacePosts(testDb, s.viewerA);
    expect(bucketPostsByLocalDate(viewerPosts, "UTC").byDate["2026-12-30"].map((p) => p.id)).toEqual([
      draftA.id,
    ]);
    expect(
      bucketPostsByLocalDate(viewerPosts, "Asia/Kolkata").byDate["2026-12-31"].map((p) => p.id),
    ).toEqual([draftA.id]);

    // Owner moves to Date B (2027-01-02T09:00Z).
    await updateDraftPost(testDb, s.ownerA, draftA.id, {
      title: "Needs a date",
      content: "Unscheduled draft content",
      plannedFor: "2027-01-02T09:00:00.000Z",
    });
    buckets = bucketPostsByLocalDate(await listWorkspacePosts(testDb, s.ownerA), "UTC");
    expect(buckets.byDate["2026-12-30"]).toBeUndefined();
    expect(buckets.byDate["2027-01-02"].map((p) => p.id)).toEqual([draftA.id]);
    expect(buckets.unscheduled).toHaveLength(0);
  });
});
