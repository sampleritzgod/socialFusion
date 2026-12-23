import type { SupportedPlatform } from "@/config/platforms";
import type { PostItemDTO, PostStatusValue } from "@/schemas/post";

export type CalendarDayCell = {
  dateKey: string;
  year: number;
  month: number; // 0-indexed (0 = Jan, 11 = Dec)
  day: number;
  isCurrentMonth: boolean;
};

/**
 * Formats an instant into a strict `YYYY-MM-DD` date key in the given IANA
 * timezone (or browser local timezone when omitted). Uses `formatToParts` to
 * avoid locale-dependent ordering and UTC off-by-one shifts.
 */
export function formatDateKeyInTimeZone(
  input: Date | string,
  timeZone?: string,
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid date supplied to formatDateKeyInTimeZone.");
  }
  const formatter = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error("Failed to extract calendar date parts.");
  }
  return `${year}-${month}-${day}`;
}

export function formatTimeInTimeZone(
  input: Date | string,
  timeZone?: string,
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function parseDateKey(dateKey: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid date key: ${dateKey}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  };
}

/** Steps `(year, 0-indexed month)` cleanly across year boundaries. */
export function shiftMonth(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const total = year * 12 + month + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12;
  return { year: nextYear, month: nextMonth };
}

function toUtcDateKey(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month, day));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

/**
 * Generates a pure UTC Sunday–Saturday month grid (35 or 42 cells) so cell
 * alignment never depends on server or client timezone offsets.
 */
export function buildMonthGrid(year: number, month: number): CalendarDayCell[] {
  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const startWeekday = firstOfMonth.getUTCDay(); // 0 = Sun
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cellCount = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < cellCount; i++) {
    const dayOffset = i - startWeekday + 1;
    const cellDate = new Date(Date.UTC(year, month, dayOffset));
    const cellYear = cellDate.getUTCFullYear();
    const cellMonth = cellDate.getUTCMonth();
    const cellDay = cellDate.getUTCDate();
    cells.push({
      dateKey: toUtcDateKey(cellYear, cellMonth, cellDay),
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      isCurrentMonth: cellYear === year && cellMonth === month,
    });
  }
  return cells;
}

export function formatMonthTitle(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month, 15));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export function formatDateKeyLong(dateKey: string): string {
  const { year, month, day } = parseDateKey(dateKey);
  const d = new Date(Date.UTC(year, month, day));
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export function filterCalendarPosts(
  posts: PostItemDTO[],
  filters: {
    status: "all" | PostStatusValue;
    platform: "all" | SupportedPlatform;
  },
): PostItemDTO[] {
  return posts.filter((post) => {
    if (filters.status !== "all" && post.status !== filters.status) return false;
    if (
      filters.platform !== "all" &&
      !post.targets.some((t) => t.platform === filters.platform)
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Splits posts into date-bucketed planned entries (sorted chronologically per
 * day) and unscheduled drafts (`plannedForIso === null`).
 */
export function bucketPostsByLocalDate(
  posts: PostItemDTO[],
  timeZone?: string,
): { byDate: Record<string, PostItemDTO[]>; unscheduled: PostItemDTO[] } {
  const byDate: Record<string, PostItemDTO[]> = {};
  const unscheduled: PostItemDTO[] = [];

  for (const post of posts) {
    if (!post.plannedForIso) {
      unscheduled.push(post);
      continue;
    }
    const key = formatDateKeyInTimeZone(post.plannedForIso, timeZone);
    if (!byDate[key]) {
      byDate[key] = [];
    }
    byDate[key].push(post);
  }

  for (const key of Object.keys(byDate)) {
    byDate[key].sort((a, b) => {
      const at = a.plannedForIso ? new Date(a.plannedForIso).getTime() : 0;
      const bt = b.plannedForIso ? new Date(b.plannedForIso).getTime() : 0;
      return at - bt;
    });
  }

  return { byDate, unscheduled };
}
