import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  bucketPostsByLocalDate,
  buildMonthGrid,
  filterCalendarPosts,
  formatDateKeyInTimeZone,
  formatMonthTitle,
  shiftMonth,
} from "@/features/calendar/calendar-dates";
import { proxy } from "@/proxy";
import type { PostItemDTO } from "@/schemas/post";

function makePost(overrides: Partial<PostItemDTO>): PostItemDTO {
  return {
    id: "p_1",
    title: "Draft post",
    content: "Draft body",
    status: "DRAFT",
    plannedForIso: null,
    createdAtIso: "2026-12-23T10:00:00.000Z",
    updatedAtIso: "2026-12-23T10:00:00.000Z",
    authorId: "u_1",
    authorLabel: "Owner",
    targets: [],
    media: [],
    approvals: [],
    attempts: [],
    ...overrides,
  };
}

describe("proxy route protection for /calendar", () => {
  it("redirects unauthenticated /calendar requests to /login", () => {
    const res = proxy(new NextRequest("http://localhost:3000/calendar"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });
});

describe("calendar month navigation & grid alignment", () => {
  it("steps across December/January year boundaries cleanly", () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth(2027, 0, -1)).toEqual({ year: 2026, month: 11 });
    expect(shiftMonth(2026, 0, -12)).toEqual({ year: 2025, month: 0 });
    expect(formatMonthTitle(2026, 11)).toBe("December 2026");
    expect(formatMonthTitle(2027, 0)).toBe("January 2027");
  });

  it("builds aligned Sunday–Saturday grids including leap-year February 2028", () => {
    // Feb 2026 starts Sunday (0) with 28 days -> exact 28-cell grid
    const feb2026 = buildMonthGrid(2026, 1);
    expect(feb2026).toHaveLength(28);
    expect(feb2026[0].dateKey).toBe("2026-02-01");
    expect(feb2026[27].dateKey).toBe("2026-02-28");

    // Feb 2028 has 29 days (leap year)
    const feb2028 = buildMonthGrid(2028, 1);
    expect(feb2028.some((c) => c.dateKey === "2028-02-29" && c.isCurrentMonth)).toBe(true);

    // Dec 2026 starts Tuesday (2) with 31 days -> 35-cell grid
    const dec2026 = buildMonthGrid(2026, 11);
    expect(dec2026).toHaveLength(35);
    expect(dec2026[0].dateKey).toBe("2026-11-29");
    expect(dec2026[0].isCurrentMonth).toBe(false);
    expect(dec2026[2].dateKey).toBe("2026-12-01");
    expect(dec2026[2].isCurrentMonth).toBe(true);
    expect(dec2026[32].dateKey).toBe("2026-12-31");
  });
});

describe("timezone boundary date bucketing & filtering", () => {
  it("buckets instants accurately across UTC, Asia/Kolkata, and America/New_York including DST", () => {
    // 2026-12-30T20:00:00Z is Dec 30 in UTC, Dec 31 in Asia/Kolkata (+5:30), Dec 30 in New York (-5:00)
    const lateUtc = "2026-12-30T20:00:00.000Z";
    expect(formatDateKeyInTimeZone(lateUtc, "UTC")).toBe("2026-12-30");
    expect(formatDateKeyInTimeZone(lateUtc, "Asia/Kolkata")).toBe("2026-12-31");
    expect(formatDateKeyInTimeZone(lateUtc, "America/New_York")).toBe("2026-12-30");

    // 2026-12-31T02:00:00Z is Dec 31 in UTC, Dec 31 in Kolkata, Dec 30 in New York
    const earlyUtc = "2026-12-31T02:00:00.000Z";
    expect(formatDateKeyInTimeZone(earlyUtc, "UTC")).toBe("2026-12-31");
    expect(formatDateKeyInTimeZone(earlyUtc, "Asia/Kolkata")).toBe("2026-12-31");
    expect(formatDateKeyInTimeZone(earlyUtc, "America/New_York")).toBe("2026-12-30");

    // US Spring DST boundary (2026-03-08): 04:30 UTC is Mar 7 23:30 EST; 07:30 UTC is Mar 8 03:30 EDT
    expect(formatDateKeyInTimeZone("2026-03-08T04:30:00.000Z", "America/New_York")).toBe("2026-03-07");
    expect(formatDateKeyInTimeZone("2026-03-08T07:30:00.000Z", "America/New_York")).toBe("2026-03-08");
  });

  it("separates unscheduled drafts, sorts day posts chronologically, and filters by status/platform", () => {
    const pLate = makePost({
      id: "p_late",
      plannedForIso: "2026-12-30T15:00:00.000Z",
      targets: [
        {
          id: "t_fb",
          socialAccountId: "a_fb",
          platform: "FACEBOOK",
          displayName: "Page",
          handle: null,
          contentOverride: null,
          accountStatus: "ACTIVE",
          status: "QUEUED",
          platformPostId: null,
          platformPostUrl: null,
          publishedAtIso: null,
          errorMessage: null,
          attemptCount: 0,
          hasPublishPermission: false,
          canPublishPlatform: true,
          publishCapabilityState: "connected_not_authorized_for_publishing",
          publishCapabilityReason: "Missing Facebook publishing permission.",
          publishUpgradePath: "/api/integrations/facebook/start?intent=publish_upgrade",
        },
      ],
    });
    const pEarly = makePost({
      id: "p_early",
      plannedForIso: "2026-12-30T08:00:00.000Z",
      targets: [
        {
          id: "t_ig",
          socialAccountId: "a_ig",
          platform: "INSTAGRAM",
          displayName: "IG",
          handle: null,
          contentOverride: null,
          accountStatus: "ACTIVE",
          status: "QUEUED",
          platformPostId: null,
          platformPostUrl: null,
          publishedAtIso: null,
          errorMessage: null,
          attemptCount: 0,
          hasPublishPermission: false,
          canPublishPlatform: false,
          publishCapabilityState: "connected_not_authorized_for_publishing",
          publishCapabilityReason: "Instagram live publishing is not enabled yet.",
          publishUpgradePath: null,
        },
      ],
    });
    const pUnscheduled = makePost({ id: "p_un", plannedForIso: null });
    const pApproved = makePost({
      id: "p_app",
      status: "APPROVED",
      plannedForIso: "2026-12-30T12:00:00.000Z",
    });
    const pPending = makePost({
      id: "p_pend",
      status: "PENDING_APPROVAL",
      plannedForIso: "2026-12-30T13:00:00.000Z",
    });
    const pRejected = makePost({
      id: "p_rej",
      status: "REJECTED",
      plannedForIso: "2026-12-30T14:00:00.000Z",
    });
    const pScheduled = makePost({
      id: "p_sched",
      status: "SCHEDULED",
      plannedForIso: "2026-12-30T16:00:00.000Z",
    });

    const buckets = bucketPostsByLocalDate([pLate, pEarly, pUnscheduled, pApproved], "UTC");
    expect(buckets.unscheduled.map((p) => p.id)).toEqual(["p_un"]);
    expect(buckets.byDate["2026-12-30"].map((p) => p.id)).toEqual(["p_early", "p_app", "p_late"]);

    const allStatuses = [pLate, pEarly, pApproved, pPending, pRejected, pScheduled];
    expect(
      filterCalendarPosts(allStatuses, { status: "DRAFT", platform: "all" }).map((p) => p.id),
    ).toEqual(["p_late", "p_early"]);
    expect(
      filterCalendarPosts(allStatuses, { status: "PENDING_APPROVAL", platform: "all" }).map(
        (p) => p.id,
      ),
    ).toEqual(["p_pend"]);
    expect(
      filterCalendarPosts(allStatuses, { status: "APPROVED", platform: "all" }).map((p) => p.id),
    ).toEqual(["p_app"]);
    expect(
      filterCalendarPosts(allStatuses, { status: "REJECTED", platform: "all" }).map((p) => p.id),
    ).toEqual(["p_rej"]);
    expect(
      filterCalendarPosts(allStatuses, { status: "SCHEDULED", platform: "all" }).map((p) => p.id),
    ).toEqual(["p_sched"]);

    expect(
      filterCalendarPosts([pLate, pEarly, pApproved], {
        status: "all",
        platform: "FACEBOOK",
      }).map((p) => p.id),
    ).toEqual(["p_late"]);
  });
});
