"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Pencil,
  Plus,
  Shield,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { FormAlert } from "@/components/shared/form-alert";
import { LocalDateTime } from "@/components/shared/local-date-time";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PLATFORM_META, SUPPORTED_PLATFORMS, type SupportedPlatform } from "@/config/platforms";
import { PostComposerDialog } from "@/features/posts/post-composer-dialog";
import { PostDetailDialog } from "@/features/posts/post-detail-dialog";
import {
  POST_STATUS_DOT_CLASSES,
  PostStatusBadge,
} from "@/features/posts/post-status-badge";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import { cn } from "@/lib/utils";
import type { AiQuotaStatusDTO } from "@/schemas/ai";
import type { MediaItemDTO } from "@/schemas/media";
import type {
  EligibleSocialAccountDTO,
  PostItemDTO,
  PostStatusValue,
} from "@/schemas/post";
import {
  bucketPostsByLocalDate,
  buildMonthGrid,
  filterCalendarPosts,
  formatDateKeyInTimeZone,
  formatDateKeyLong,
  formatMonthTitle,
  formatTimeInTimeZone,
  parseDateKey,
  shiftMonth,
} from "./calendar-dates";

const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const WEEKDAYS_MIN = ["S", "M", "T", "W", "T", "F", "S"] as const;

const STATUS_TABS: { value: "all" | PostStatusValue; label: string }[] = [
  { value: "all", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "PENDING_APPROVAL", label: "Pending" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "PUBLISHED", label: "Published" },
];

const EDITABLE_STATUSES: readonly PostStatusValue[] = ["DRAFT", "REJECTED", "APPROVED"];
const DELETABLE_STATUSES: readonly PostStatusValue[] = ["DRAFT", "REJECTED"];

const noopSubscribe = () => () => {};

function postHeadline(post: PostItemDTO): string {
  const title = post.title?.trim();
  if (title) return title;
  const snippet = post.content.trim().replace(/\s+/g, " ");
  return snippet.length > 48 ? `${snippet.slice(0, 48)}…` : snippet;
}

export function CalendarClient({
  initialPosts,
  eligibleAccounts,
  workspaceMedia,
  serverTodayIso,
  currentUserId,
  canCreate,
  canManage,
  canApprove,
  canPublish,
  canUploadMedia = false,
  mediaStorageConfigured = false,
  aiConfigured = false,
  initialAiQuota = null,
  roleLabel,
}: {
  initialPosts: PostItemDTO[];
  eligibleAccounts: EligibleSocialAccountDTO[];
  workspaceMedia: MediaItemDTO[];
  serverTodayIso: string;
  currentUserId: string;
  canCreate: boolean;
  canManage: boolean;
  canApprove: boolean;
  canPublish: boolean;
  canUploadMedia?: boolean;
  mediaStorageConfigured?: boolean;
  aiConfigured?: boolean;
  initialAiQuota?: AiQuotaStatusDTO | null;
  roleLabel: string;
}) {
  const router = useRouter();
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  // Deterministic UTC during SSR; visitor's local browser timezone after mount.
  const effectiveTimeZone = isClient ? undefined : "UTC";

  const todayKey = useMemo(
    () => formatDateKeyInTimeZone(serverTodayIso, effectiveTimeZone),
    [serverTodayIso, effectiveTimeZone],
  );
  const todayParts = useMemo(() => parseDateKey(todayKey), [todayKey]);

  const [prevInitialPosts, setPrevInitialPosts] = useState(initialPosts);
  const [posts, setPosts] = useState<PostItemDTO[]>(initialPosts);
  if (prevInitialPosts !== initialPosts) {
    setPrevInitialPosts(initialPosts);
    setPosts(initialPosts);
  }

  const [prevWorkspaceMedia, setPrevWorkspaceMedia] = useState(workspaceMedia);
  const [mediaItems, setMediaItems] = useState<MediaItemDTO[]>(workspaceMedia);
  if (prevWorkspaceMedia !== workspaceMedia) {
    setPrevWorkspaceMedia(workspaceMedia);
    setMediaItems(workspaceMedia);
  }

  const [statusFilter, setStatusFilter] = useState<"all" | PostStatusValue>("all");
  const [platformFilter, setPlatformFilter] = useState<"all" | SupportedPlatform>("all");

  const [monthOverride, setMonthOverride] = useState<{ year: number; month: number } | null>(null);
  const [selectedDateOverride, setSelectedDateOverride] = useState<string | null>(null);

  const visibleMonth = monthOverride ?? { year: todayParts.year, month: todayParts.month };
  const selectedDateKey = selectedDateOverride ?? todayKey;

  const [detailPost, setDetailPost] = useState<PostItemDTO | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerKey, setComposerKey] = useState(0);
  const [editingPost, setEditingPost] = useState<PostItemDTO | null>(null);
  const [defaultPlannedDateKey, setDefaultPlannedDateKey] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<PostItemDTO | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filteredPosts = useMemo(
    () => filterCalendarPosts(posts, { status: statusFilter, platform: platformFilter }),
    [posts, statusFilter, platformFilter],
  );

  const { byDate, unscheduled } = useMemo(
    () => bucketPostsByLocalDate(filteredPosts, effectiveTimeZone),
    [filteredPosts, effectiveTimeZone],
  );

  const monthCells = useMemo(
    () => buildMonthGrid(visibleMonth.year, visibleMonth.month),
    [visibleMonth.year, visibleMonth.month],
  );

  const monthTitle = useMemo(
    () => formatMonthTitle(visibleMonth.year, visibleMonth.month),
    [visibleMonth.year, visibleMonth.month],
  );

  const plannedInVisibleMonth = useMemo(
    () =>
      monthCells.reduce(
        (sum, cell) => sum + (cell.isCurrentMonth ? (byDate[cell.dateKey]?.length ?? 0) : 0),
        0,
      ),
    [monthCells, byDate],
  );

  const selectedDatePosts = byDate[selectedDateKey] ?? [];

  function canEditPost(post: PostItemDTO): boolean {
    if (!EDITABLE_STATUSES.includes(post.status)) return false;
    if (canManage) return true;
    return canCreate && post.authorId === currentUserId;
  }

  function canDeletePost(post: PostItemDTO): boolean {
    return canManage && DELETABLE_STATUSES.includes(post.status);
  }

  function handlePrevMonth() {
    setMonthOverride(shiftMonth(visibleMonth.year, visibleMonth.month, -1));
  }

  function handleNextMonth() {
    setMonthOverride(shiftMonth(visibleMonth.year, visibleMonth.month, 1));
  }

  function handleToday() {
    setMonthOverride({ year: todayParts.year, month: todayParts.month });
    setSelectedDateOverride(todayKey);
  }

  function handleSelectDate(dateKey: string) {
    setSelectedDateOverride(dateKey);
    const parsed = parseDateKey(dateKey);
    if (parsed.year !== visibleMonth.year || parsed.month !== visibleMonth.month) {
      setMonthOverride({ year: parsed.year, month: parsed.month });
    }
  }

  function openNewComposer(prefillDateKey: string | null) {
    setEditingPost(null);
    setDefaultPlannedDateKey(prefillDateKey);
    setComposerKey((k) => k + 1);
    setComposerOpen(true);
  }

  function openEditComposer(post: PostItemDTO) {
    setEditingPost(post);
    setDefaultPlannedDateKey(null);
    setComposerKey((k) => k + 1);
    setComposerOpen(true);
  }

  function handleSaved(saved: PostItemDTO, mode: "created" | "updated" | "submitted") {
    setErrorMessage(null);
    setSuccessMessage(
      mode === "submitted"
        ? `Submitted "${saved.title ?? "Untitled draft"}" for approval.`
        : mode === "created"
          ? `Saved draft "${saved.title ?? "Untitled draft"}".`
          : `Updated "${saved.title ?? "Untitled draft"}" (saved as Draft).`,
    );
    setPosts((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    if (detailPost?.id === saved.id) {
      setDetailPost(saved);
    }
    if (saved.plannedForIso) {
      const nextDateKey = formatDateKeyInTimeZone(saved.plannedForIso, effectiveTimeZone);
      const parsed = parseDateKey(nextDateKey);
      setSelectedDateOverride(nextDateKey);
      setMonthOverride({ year: parsed.year, month: parsed.month });
    }
    router.refresh();
  }

  function handleDraftPersisted(saved: PostItemDTO) {
    setPosts((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    if (detailPost?.id === saved.id) {
      setDetailPost(saved);
    }
    router.refresh();
  }

  function handleWorkflowUpdated(updated: PostItemDTO, notice: string) {
    setErrorMessage(null);
    setSuccessMessage(notice);
    setPosts((prev) => [updated, ...prev.filter((p) => p.id !== updated.id)]);
    setDetailPost(updated);
    router.refresh();
  }

  function handleMediaUploaded(item: MediaItemDTO) {
    setMediaItems((prev) => [item, ...prev.filter((m) => m.id !== item.id)]);
    router.refresh();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setDeleteError(payload.error ?? "Could not delete post. Please try again.");
        return;
      }
      const removedLabel = deleteTarget.title ?? "Untitled draft";
      setPosts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      if (detailPost?.id === deleteTarget.id) setDetailPost(null);
      setDeleteTarget(null);
      setErrorMessage(null);
      setSuccessMessage(`Deleted "${removedLabel}".`);
      router.refresh();
    } catch {
      setDeleteError("Network error while deleting post. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <div className="sf-enter">
        <PageHeader
          title="Calendar"
          description="Organize posts by target date. Planning dates do not auto-publish."
          actions={
            canCreate ? (
              <Button type="button" onClick={() => openNewComposer(selectedDateKey)}>
                <Plus className="size-4" aria-hidden />
                Create post
              </Button>
            ) : (
              <Badge variant="muted" className="gap-1.5 py-1 text-xs capitalize">
                <Shield className="size-3.5" aria-hidden />
                Read-only ({roleLabel})
              </Badge>
            )
          }
        />
      </div>

      {errorMessage ? (
        <div className="sf-enter sf-delay-1 mb-5">
          <FormAlert>{errorMessage}</FormAlert>
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="sf-enter sf-delay-1 mb-5 flex items-center justify-between gap-2.5 rounded-xl border border-success/25 bg-success/10 px-4 py-3 text-sm text-success"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            <p className="truncate">{successMessage}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 text-success hover:bg-success/15 hover:text-success"
            aria-label="Dismiss message"
            onClick={() => setSuccessMessage(null)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ) : null}

      {/* Navigation & Filter Toolbar */}
      <section
        aria-label="Calendar navigation and filters"
        className="sf-enter sf-delay-1 sf-card-surface mb-5 flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 xl:flex-row xl:items-center xl:justify-between"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Previous month"
              onClick={handlePrevMonth}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Next month"
              onClick={handleNextMonth}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          <h2
            aria-live="polite"
            className="min-w-[148px] px-1 text-[17px] font-semibold tracking-[-0.015em] text-foreground"
          >
            {monthTitle}
          </h2>

          <Button type="button" variant="secondary" size="sm" onClick={handleToday}>
            Today
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter calendar by status"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-secondary/50 p-1"
          >
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(tab.value)}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                    active
                      ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative inline-flex items-center">
            <select
              aria-label="Filter calendar by platform"
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value as "all" | SupportedPlatform)}
              className="h-9 appearance-none rounded-[10px] border border-input bg-card pr-8 pl-3 text-xs leading-none font-medium text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:outline-none dark:bg-secondary/50"
            >
              <option value="all">All platforms</option>
              {SUPPORTED_PLATFORMS.map((platform) => (
                <option key={platform} value={platform}>
                  {PLATFORM_META[platform].shortLabel}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 size-3.5 text-muted-foreground"
              aria-hidden
            />
          </div>

          <span className="text-xs text-muted-foreground tabular-nums">
            {plannedInVisibleMonth} planned · {unscheduled.length} unscheduled
          </span>
        </div>
      </section>

      {/* Main Calendar + Side Panels */}
      <div className="sf-enter sf-delay-2 grid items-start gap-6 lg:grid-cols-12">
        {/* Monthly Grid */}
        <Card className="overflow-hidden p-0 lg:col-span-8">
          <div role="grid" aria-label={`${monthTitle} content calendar`} className="w-full">
            {/* Weekday headers */}
            <div
              role="row"
              className="grid grid-cols-7 border-b border-border bg-secondary/40"
            >
              {WEEKDAYS_SHORT.map((dayName, idx) => (
                <div
                  key={dayName}
                  role="columnheader"
                  className="px-1.5 py-2.5 text-center text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase sm:px-2.5"
                >
                  <span className="hidden sm:inline">{dayName}</span>
                  <span className="sm:hidden" aria-label={dayName}>
                    {WEEKDAYS_MIN[idx]}
                  </span>
                </div>
              ))}
            </div>

            {/* Day cells */}
            <div className="grid grid-cols-7">
              {monthCells.map((cell, index) => {
                const dayPosts = byDate[cell.dateKey] ?? [];
                const isToday = cell.dateKey === todayKey;
                const isSelected = cell.dateKey === selectedDateKey;
                const isLastRow = index >= monthCells.length - 7;
                const isLastCol = index % 7 === 6;

                return (
                  <div
                    key={cell.dateKey}
                    role="gridcell"
                    aria-selected={isSelected}
                    className={cn(
                      "flex min-h-[58px] flex-col p-1 transition-colors duration-150 sm:min-h-[106px] sm:p-1.5",
                      !isLastRow && "border-b border-border",
                      !isLastCol && "border-r border-border",
                      !cell.isCurrentMonth && "bg-secondary/25",
                      isSelected && "bg-accent/55 dark:bg-[#103227]/70",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectDate(cell.dateKey)}
                      aria-current={isToday ? "date" : undefined}
                      aria-pressed={isSelected}
                      aria-label={`${formatDateKeyLong(cell.dateKey)}, ${dayPosts.length} ${dayPosts.length === 1 ? "post" : "posts"}`}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg p-0.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                    >
                      <span
                        className={cn(
                          "inline-flex size-6 items-center justify-center rounded-full text-xs font-medium tabular-nums transition-colors",
                          isToday
                            ? "bg-primary font-semibold text-primary-foreground dark:bg-[#5EBE97] dark:text-[#071D16]"
                            : isSelected
                              ? "font-semibold text-primary ring-1 ring-primary/45 dark:text-[#5EBE97] dark:ring-[#5EBE97]/55"
                              : cell.isCurrentMonth
                                ? "text-foreground hover:bg-secondary"
                                : "text-muted-foreground/60",
                        )}
                      >
                        {cell.day}
                      </span>

                      {dayPosts.length > 0 ? (
                        <span
                          className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary/15 px-1 text-[10px] font-semibold text-primary tabular-nums sm:hidden dark:bg-[#5EBE97]/20 dark:text-[#5EBE97]"
                          aria-hidden
                        >
                          {dayPosts.length}
                        </span>
                      ) : null}
                    </button>

                    {/* Desktop compact post chips */}
                    {dayPosts.length > 0 ? (
                      <div className="mt-1 hidden flex-col gap-1 sm:flex">
                        {dayPosts.slice(0, 2).map((post) => {
                          const firstPlatform = post.targets[0]?.platform ?? null;
                          return (
                            <button
                              key={post.id}
                              type="button"
                              onClick={() => {
                                handleSelectDate(cell.dateKey);
                                setDetailPost(post);
                              }}
                              className="flex w-full cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-1.5 py-1 text-left text-[11px] leading-tight text-foreground transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring dark:bg-secondary/65 dark:hover:border-[#5EBE97]/40"
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "size-1.5 shrink-0 rounded-full",
                                  POST_STATUS_DOT_CLASSES[post.status],
                                )}
                              />
                              {firstPlatform ? (
                                <PlatformIcon
                                  platform={firstPlatform}
                                  className="size-3 shrink-0 text-primary dark:text-[#5EBE97]"
                                />
                              ) : (
                                <FileText
                                  className="size-3 shrink-0 text-muted-foreground"
                                  aria-hidden
                                />
                              )}
                              <span className="min-w-0 flex-1 truncate font-medium">
                                {postHeadline(post)}
                              </span>
                            </button>
                          );
                        })}
                        {dayPosts.length > 2 ? (
                          <button
                            type="button"
                            onClick={() => handleSelectDate(cell.dateKey)}
                            className="cursor-pointer px-1 text-left text-[10px] font-semibold text-primary hover:underline dark:text-[#5EBE97]"
                          >
                            +{dayPosts.length - 2} more
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </Card>

        {/* Side Column: Selected Date + Unscheduled Drafts */}
        <div className="flex flex-col gap-6 lg:col-span-4">
          {/* Selected Date Panel */}
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <CardTitle className="flex items-center gap-2 text-[16px]">
                    <CalendarDays className="size-4 text-primary dark:text-[#5EBE97]" aria-hidden />
                    <span>{formatDateKeyLong(selectedDateKey)}</span>
                  </CardTitle>
                  <CardDescription>
                    {selectedDateKey === todayKey ? "Today · " : ""}
                    {selectedDatePosts.length}{" "}
                    {selectedDatePosts.length === 1 ? "planned post" : "planned posts"}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent>
              {selectedDatePosts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-secondary/25 px-4 py-6 text-center">
                  <p className="text-sm font-medium text-foreground">No posts planned</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {canCreate
                      ? "Create a draft for this date or assign an unscheduled draft below."
                      : "No content is planned for this date."}
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {selectedDatePosts.map((post) => (
                    <li
                      key={post.id}
                      className="rounded-xl border border-border bg-secondary/25 p-3.5 transition-colors hover:border-primary/30 dark:hover:border-[#5EBE97]/30"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-foreground">
                          {post.title ?? "Untitled draft"}
                        </p>
                        <PostStatusBadge status={post.status} className="shrink-0 text-[10px]" />
                      </div>

                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {post.content}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {post.plannedForIso ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground/85 tabular-nums">
                            <Clock className="size-3 text-muted-foreground" aria-hidden />
                            {formatTimeInTimeZone(post.plannedForIso, effectiveTimeZone)}
                          </span>
                        ) : null}
                        {post.targets.map((target) => (
                          <Badge key={target.id} variant="outline" className="gap-1 text-[10px]">
                            <PlatformIcon platform={target.platform} className="size-2.5" />
                            {PLATFORM_META[target.platform].shortLabel}
                          </Badge>
                        ))}
                        {post.targets.length === 0 ? (
                          <Badge variant="outline" className="text-[10px]">
                            General draft
                          </Badge>
                        ) : null}
                      </div>

                      <div className="mt-3 flex items-center gap-1.5 border-t border-border pt-2.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 flex-1 text-xs"
                          onClick={() => setDetailPost(post)}
                        >
                          <Eye className="size-3" aria-hidden />
                          Details
                        </Button>
                        {canEditPost(post) ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => openEditComposer(post)}
                          >
                            <Pencil className="size-3" aria-hidden />
                            Edit
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Unscheduled Posts Panel */}
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <CardTitle className="text-[16px]">Unscheduled drafts</CardTitle>
                  <CardDescription>
                    Posts without a planned date yet. Assign a date explicitly to place them on the
                    calendar.
                  </CardDescription>
                </div>
                <Badge variant="muted" className="shrink-0 tabular-nums">
                  {unscheduled.length}
                </Badge>
              </div>
            </CardHeader>

            <CardContent>
              {unscheduled.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No unscheduled drafts"
                  description="Every matching post has an editorial planning date, or no posts have been saved yet."
                />
              ) : (
                <ul className="space-y-3">
                  {unscheduled.map((post) => (
                    <li
                      key={post.id}
                      className="rounded-xl border border-border bg-secondary/25 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-foreground">
                          {post.title ?? "Untitled draft"}
                        </p>
                        <PostStatusBadge status={post.status} className="shrink-0 text-[10px]" />
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {post.content}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        {post.targets.map((target) => (
                          <Badge key={target.id} variant="outline" className="gap-1 text-[10px]">
                            <PlatformIcon platform={target.platform} className="size-2.5" />
                            {PLATFORM_META[target.platform].shortLabel}
                          </Badge>
                        ))}
                        <span>
                          Updated <LocalDateTime iso={post.updatedAtIso} />
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-1.5 border-t border-border pt-2.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 flex-1 text-xs"
                          onClick={() => setDetailPost(post)}
                        >
                          Details
                        </Button>
                        {canEditPost(post) ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => openEditComposer(post)}
                          >
                            <CalendarDays className="size-3" aria-hidden />
                            Assign date
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <PostComposerDialog
        key={`${composerKey}-${editingPost?.id ?? "new"}-${defaultPlannedDateKey ?? ""}`}
        open={composerOpen}
        onOpenChange={setComposerOpen}
        editingPost={editingPost}
        defaultPlannedDateKey={defaultPlannedDateKey}
        eligibleAccounts={eligibleAccounts}
        workspaceMedia={mediaItems}
        onSaved={handleSaved}
        onDraftPersisted={handleDraftPersisted}
        canUploadMedia={canUploadMedia}
        mediaStorageConfigured={mediaStorageConfigured}
        onMediaUploaded={handleMediaUploaded}
        aiConfigured={aiConfigured}
        initialAiQuota={initialAiQuota}
      />

      <PostDetailDialog
        post={detailPost}
        open={Boolean(detailPost)}
        onOpenChange={(next) => {
          if (!next) setDetailPost(null);
        }}
        canEdit={
          detailPost
            ? canManage || (canCreate && detailPost.authorId === currentUserId)
            : false
        }
        canDelete={detailPost ? canDeletePost(detailPost) : false}
        canApprove={canApprove}
        canPublish={canPublish}
        onEdit={openEditComposer}
        onDelete={(post) => {
          setDeleteError(null);
          setDeleteTarget(post);
        }}
        onUpdated={handleWorkflowUpdated}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{deleteTarget?.title ?? "Untitled draft"}&rdquo;?</DialogTitle>
            <DialogDescription>
              This permanently removes this post and its channel links. Attached images remain in
              your Media tab.
            </DialogDescription>
          </DialogHeader>

          {deleteError ? <FormAlert>{deleteError}</FormAlert> : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={deleting}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="button" variant="destructive" disabled={deleting} onClick={confirmDelete}>
              {deleting ? "Deleting…" : "Delete post"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
