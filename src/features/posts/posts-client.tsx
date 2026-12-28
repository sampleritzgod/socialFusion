"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Pencil,
  Plus,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { FormAlert } from "@/components/shared/form-alert";
import { LocalDateTime } from "@/components/shared/local-date-time";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PLATFORM_META, type SupportedPlatform } from "@/config/platforms";
import {
  MediaLibraryClient,
  type MediaStorageStatus,
} from "@/features/media/media-library-client";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import { cn } from "@/lib/utils";
import type { AiQuotaStatusDTO, BrandVoiceDTO } from "@/schemas/ai";
import type { MediaItemDTO } from "@/schemas/media";
import type {
  EligibleSocialAccountDTO,
  PostItemDTO,
  PostStatusValue,
  PostSummaryDTO,
} from "@/schemas/post";
import { BrandVoicePanel } from "./brand-voice-panel";
import { formatAvailableFilterPlatforms } from "./composer-state";
import { PostComposerDialog } from "./post-composer-dialog";
import { PostDetailDialog } from "./post-detail-dialog";
import { PostStatusBadge } from "./post-status-badge";

const STATUS_TABS: { value: "all" | PostStatusValue; label: string }[] = [
  { value: "all", label: "All" },
  { value: "DRAFT", label: "Drafts" },
  { value: "PENDING_APPROVAL", label: "Pending approval" },
  { value: "APPROVED", label: "Approved" },
  { value: "PUBLISHED", label: "Published" },
  { value: "FAILED", label: "Failed" },
  { value: "REJECTED", label: "Rejected" },
];

const EDITABLE_STATUSES: readonly PostStatusValue[] = ["DRAFT", "REJECTED", "APPROVED"];
const DELETABLE_STATUSES: readonly PostStatusValue[] = ["DRAFT", "REJECTED"];

export function PostsClient({
  initialPosts,
  initialSummary,
  eligibleAccounts,
  workspaceMedia,
  currentUserId,
  canCreate,
  canManage,
  canApprove,
  canPublish,
  canUploadMedia,
  canManageMedia,
  canManageBrandVoice = false,
  mediaStorageStatus,
  brandVoice,
  aiConfigured = false,
  initialAiQuota = null,
  roleLabel,
  initialOpenComposer,
  initialStatusFilter = "all",
  initialTab = "posts",
}: {
  initialPosts: PostItemDTO[];
  initialSummary: PostSummaryDTO;
  eligibleAccounts: EligibleSocialAccountDTO[];
  workspaceMedia: MediaItemDTO[];
  currentUserId: string;
  canCreate: boolean;
  canManage: boolean;
  canApprove: boolean;
  canPublish: boolean;
  canUploadMedia: boolean;
  canManageMedia: boolean;
  canManageBrandVoice?: boolean;
  mediaStorageStatus: MediaStorageStatus;
  brandVoice?: BrandVoiceDTO;
  aiConfigured?: boolean;
  initialAiQuota?: AiQuotaStatusDTO | null;
  roleLabel: string;
  initialOpenComposer: boolean;
  initialStatusFilter?: "all" | PostStatusValue;
  initialTab?: "posts" | "media";
}) {
  const router = useRouter();
  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<"posts" | "media">(initialTab);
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

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | PostStatusValue>(initialStatusFilter);
  const [platformFilter, setPlatformFilter] = useState<"all" | SupportedPlatform>("all");

  const [composerOpen, setComposerOpen] = useState(initialOpenComposer);
  const [composerKey, setComposerKey] = useState(0);
  const [editingPost, setEditingPost] = useState<PostItemDTO | null>(null);

  const [detailPost, setDetailPost] = useState<PostItemDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PostItemDTO | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittingPostId, setSubmittingPostId] = useState<string | null>(null);

  const statusCounts = useMemo<Record<"all" | PostStatusValue, number>>(() => {
    const counts =
      posts === initialPosts
        ? {
            total: initialSummary.totalCount,
            draft: initialSummary.draftCount,
            pending: initialSummary.pendingApprovalCount,
            approved: initialSummary.approvedCount,
            rejected: initialSummary.rejectedCount,
            published: initialSummary.publishedCount,
            failed: initialSummary.failedCount,
          }
        : {
            total: posts.length,
            draft: posts.filter((p) => p.status === "DRAFT").length,
            pending: posts.filter((p) => p.status === "PENDING_APPROVAL").length,
            approved: posts.filter((p) => p.status === "APPROVED").length,
            rejected: posts.filter((p) => p.status === "REJECTED").length,
            published: posts.filter((p) => p.status === "PUBLISHED").length,
            failed: posts.filter(
              (p) => p.status === "FAILED" || p.status === "PARTIALLY_FAILED",
            ).length,
          };

    return {
      all: counts.total,
      DRAFT: counts.draft,
      PENDING_APPROVAL: counts.pending,
      APPROVED: counts.approved,
      REJECTED: counts.rejected,
      SCHEDULED: 0,
      PUBLISHING: 0,
      PUBLISHED: counts.published,
      PARTIALLY_FAILED: 0,
      FAILED: counts.failed,
      CANCELLED: 0,
    };
  }, [posts, initialPosts, initialSummary]);

  const availableFilterPlatforms = useMemo(
    () => formatAvailableFilterPlatforms(eligibleAccounts, posts),
    [eligibleAccounts, posts],
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (statusFilter !== "all" && post.status !== statusFilter) return false;
      if (
        platformFilter !== "all" &&
        !post.targets.some((t) => t.platform === platformFilter)
      ) {
        return false;
      }
      if (q) {
        const hay = `${post.title ?? ""} ${post.content}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [posts, searchQuery, statusFilter, platformFilter]);

  function canEditPost(post: PostItemDTO): boolean {
    if (!EDITABLE_STATUSES.includes(post.status)) return false;
    if (canManage) return true;
    return canCreate && post.authorId === currentUserId;
  }

  function canDeletePost(post: PostItemDTO): boolean {
    return canManage && DELETABLE_STATUSES.includes(post.status);
  }

  function openNewComposer() {
    setEditingPost(null);
    setComposerKey((k) => k + 1);
    setComposerOpen(true);
  }

  function openEditComposer(post: PostItemDTO) {
    setEditingPost(post);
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

  async function submitDraftForApproval(post: PostItemDTO) {
    setSubmittingPostId(post.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(post.id)}/submit`, {
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        item?: PostItemDTO;
      };
      if (!res.ok || !payload.item) {
        setErrorMessage(payload.error ?? "Could not submit this draft for approval.");
        return;
      }
      setPosts((prev) => [payload.item!, ...prev.filter((item) => item.id !== post.id)]);
      setSuccessMessage(`Submitted "${post.title ?? "Untitled draft"}" for approval.`);
      router.refresh();
    } catch {
      setErrorMessage("Network error while submitting this draft for approval.");
    } finally {
      setSubmittingPostId(null);
    }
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

  const hasFilters =
    searchQuery.trim().length > 0 || statusFilter !== "all" || platformFilter !== "all";

  return (
    <>
      <PageHeader
        title="Publish"
        description="Create posts, manage media, review approvals, and publish to connected channels."
        actions={
          activeTab === "posts" ? (
            canCreate ? (
              <Button type="button" onClick={openNewComposer}>
                <Plus className="size-4" aria-hidden />
                Create post
              </Button>
            ) : (
              <Badge variant="muted" className="gap-1.5 py-1 text-xs capitalize">
                <Shield className="size-3.5" aria-hidden />
                Read-only ({roleLabel})
              </Badge>
            )
          ) : canUploadMedia ? (
            mediaStorageStatus.configured ? (
              <Button type="button" onClick={() => mediaFileInputRef.current?.click()}>
                <Upload className="size-4" aria-hidden />
                Upload image
              </Button>
            ) : null
          ) : (
            <Badge variant="muted" className="gap-1.5 py-1 text-xs capitalize">
              <Shield className="size-3.5" aria-hidden />
              Read-only ({roleLabel})
            </Badge>
          )
        }
      />

      {/* Section tabs: Posts | Media */}
      <div
        role="tablist"
        aria-label="Publish sections"
        className="mb-5 inline-flex items-center gap-1 rounded-xl border border-border bg-secondary/50 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "posts"}
          onClick={() => setActiveTab("posts")}
          className={cn(
            "cursor-pointer rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
            activeTab === "posts"
              ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Posts
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "media"}
          onClick={() => setActiveTab("media")}
          className={cn(
            "cursor-pointer rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
            activeTab === "media"
              ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Media ({mediaItems.length})
        </button>
      </div>

      {activeTab === "media" ? (
        <MediaLibraryClient
          embedded
          initialItems={mediaItems}
          canUpload={canUploadMedia}
          canManage={canManageMedia}
          roleLabel={roleLabel}
          storageStatus={mediaStorageStatus}
          externalFileInputRef={mediaFileInputRef}
          onItemsChange={(next) => setMediaItems(next)}
        />
      ) : (
        <>
          {brandVoice ? (
            <BrandVoicePanel initialBrandVoice={brandVoice} canManage={canManageBrandVoice} />
          ) : null}

          {errorMessage ? (
            <div className="mb-5">
              <FormAlert>{errorMessage}</FormAlert>
            </div>
          ) : null}

          {successMessage ? (
            <div
              role="status"
              className="mb-5 flex items-center justify-between gap-2.5 rounded-xl border border-success/25 bg-success/10 px-4 py-3 text-sm text-success"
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

          {/* Filters */}
          <section
            aria-label="Filter posts"
            className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between"
          >
            <div className="relative w-full xl:max-w-sm">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search titles or captions…"
                aria-label="Search posts"
                className="pr-9 pl-9"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter by status"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-secondary/50 p-1"
              >
                {STATUS_TABS.map((tab) => {
                  const active = statusFilter === tab.value;
                  const count = statusCounts[tab.value];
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
                      {tab.value !== "all" && count > 0 ? (
                        <span className="ml-1 text-[11px] opacity-80 tabular-nums">({count})</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {availableFilterPlatforms.length > 0 ? (
                <div className="relative inline-flex items-center">
                  <select
                    aria-label="Filter by platform"
                    value={platformFilter}
                    onChange={(e) => setPlatformFilter(e.target.value as "all" | SupportedPlatform)}
                    className="h-9 appearance-none rounded-[10px] border border-input bg-card pr-8 pl-3 text-xs leading-none font-medium text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:outline-none dark:bg-secondary/50"
                  >
                    <option value="all">All platforms</option>
                    {availableFilterPlatforms.map((platform) => (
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
              ) : null}

              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredPosts.length} {filteredPosts.length === 1 ? "post" : "posts"}
              </span>
            </div>
          </section>

          {/* Post list or empty states */}
          {posts.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No posts yet"
              description={
                canCreate
                  ? "Create your first post to write a caption, choose channels, attach or upload media, and submit for approval."
                  : "No posts have been created for this business yet."
              }
              action={
                canCreate ? (
                  <Button type="button" variant="outline" onClick={openNewComposer}>
                    <Plus className="size-4" aria-hidden />
                    Create post
                  </Button>
                ) : undefined
              }
            />
          ) : filteredPosts.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No matching posts"
              description={
                hasFilters
                  ? "No posts match your current search, status, or platform filters."
                  : "Try adjusting your filters."
              }
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearchQuery("");
                    setStatusFilter("all");
                    setPlatformFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <section aria-label="Business posts" className="grid gap-4 md:grid-cols-2">
              {filteredPosts.map((post) => {
                const allowEdit = canEditPost(post);
                const allowDelete = canDeletePost(post);
                const isReviewAction = canApprove && post.status === "PENDING_APPROVAL";
                const hasPublishCapableTarget = post.targets.some(
                  (t) =>
                    t.canPublishPlatform && (t.status === "QUEUED" || t.status === "FAILED"),
                );
                const hasReadyPublishTarget = post.targets.some(
                  (t) =>
                    t.canPublishPlatform &&
                    t.hasPublishPermission &&
                    t.accountStatus === "ACTIVE" &&
                    (t.status === "QUEUED" || t.status === "FAILED"),
                );
                const isPublishAction =
                  canPublish && post.status === "APPROVED" && hasPublishCapableTarget;
                const isSubmitAction = allowEdit && post.status === "DRAFT";

                return (
                  <Card
                    key={post.id}
                    className="flex h-full flex-col gap-3.5 p-5 hover:border-primary/25 dark:hover:border-[#5EBE97]/25"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                          {post.title ?? "Untitled draft"}
                        </h3>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          By {post.authorLabel} · Updated <LocalDateTime iso={post.updatedAtIso} />
                        </p>
                      </div>
                      <PostStatusBadge status={post.status} className="shrink-0" />
                    </div>

                    <p className="line-clamp-3 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground/90">
                      {post.content}
                    </p>

                    {post.status === "REJECTED"
                      ? (() => {
                          const latestRejection = post.approvals.find(
                            (a) => a.decision === "REJECTED",
                          );
                          if (!latestRejection?.comment) return null;
                          return (
                            <div
                              role="note"
                              className="flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                            >
                              <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                              <div className="min-w-0">
                                <p className="font-semibold">
                                  Rejected
                                  {latestRejection.reviewerLabel
                                    ? ` by ${latestRejection.reviewerLabel}`
                                    : ""}
                                </p>
                                <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-destructive/90">
                                  {latestRejection.comment}
                                </p>
                              </div>
                            </div>
                          );
                        })()
                      : null}

                    {post.status === "APPROVED" ? (
                      hasReadyPublishTarget ? (
                        <div className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-success/25 bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success">
                          <CheckCircle2 className="size-3 shrink-0" aria-hidden />
                          <span>Approved — ready to publish</span>
                        </div>
                      ) : hasPublishCapableTarget ? (
                        <div className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-warning/25 bg-warning/10 px-2.5 py-1 text-[11px] font-medium text-warning">
                          <CheckCircle2 className="size-3 shrink-0" aria-hidden />
                          <span>Approved — publishing authorization required</span>
                        </div>
                      ) : post.targets.length > 0 ? (
                        <div className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-border bg-secondary/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                          <CheckCircle2 className="size-3 shrink-0" aria-hidden />
                          <span>Approved — live publishing unavailable for selected channel(s)</span>
                        </div>
                      ) : (
                        <div className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-border bg-secondary/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                          <CheckCircle2 className="size-3 shrink-0" aria-hidden />
                          <span>Approved — no target channel selected</span>
                        </div>
                      )
                    ) : null}

                    {post.status === "PUBLISHED" || post.status === "PARTIALLY_FAILED" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {post.targets
                          .filter((t) => t.status === "PUBLISHED" && t.platformPostUrl)
                          .map((t) => (
                            <a
                              key={t.id}
                              href={t.platformPostUrl!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-success/25 bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success hover:underline"
                            >
                              <ExternalLink className="size-3 shrink-0" aria-hidden />
                              <span>View on {PLATFORM_META[t.platform].shortLabel}</span>
                            </a>
                          ))}
                      </div>
                    ) : null}

                    {post.status === "FAILED" || post.status === "PARTIALLY_FAILED"
                      ? (() => {
                          const failedTarget = post.targets.find(
                            (t) => t.status === "FAILED" && t.errorMessage,
                          );
                          if (!failedTarget) return null;
                          return (
                            <div
                              role="note"
                              className="flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                            >
                              <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                              <p className="line-clamp-2">{failedTarget.errorMessage}</p>
                            </div>
                          );
                        })()
                      : null}

                    {post.media.length > 0 ? (
                      <div className="flex items-center gap-2 overflow-hidden">
                        {post.media.slice(0, 4).map((media) => (
                          <div
                            key={media.id}
                            className="size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary/45"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={media.fileUrl}
                              alt={media.name}
                              className="size-full object-cover"
                            />
                          </div>
                        ))}
                        {post.media.length > 4 ? (
                          <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-xs font-semibold text-muted-foreground">
                            +{post.media.length - 4}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {post.targets.length === 0 ? (
                        <Badge variant="outline" className="text-[11px]">
                          General draft
                        </Badge>
                      ) : (
                        post.targets.map((target) => (
                          <Badge key={target.id} variant="outline" className="gap-1 text-[11px]">
                            <PlatformIcon platform={target.platform} className="size-3" />
                            {target.displayName}
                          </Badge>
                        ))
                      )}
                      {post.media.length > 0 ? (
                        <Badge variant="outline" className="gap-1 text-[11px]">
                          <ImageIcon className="size-3" aria-hidden />
                          {post.media.length}
                        </Badge>
                      ) : null}
                    </div>

                    <div className="mt-auto flex flex-col gap-2.5 border-t border-border pt-3 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <CalendarDays className="size-3.5" aria-hidden />
                        {post.plannedForIso ? (
                          <>
                            Planned:{" "}
                            <LocalDateTime
                              iso={post.plannedForIso}
                              className="text-foreground/85"
                            />
                          </>
                        ) : (
                          "No planned date"
                        )}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {isSubmitAction ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-8 text-xs"
                            disabled={submittingPostId !== null}
                            onClick={() => void submitDraftForApproval(post)}
                          >
                            <Send className="size-3.5" aria-hidden />
                            {submittingPostId === post.id ? "Submitting…" : "Submit"}
                          </Button>
                        ) : null}
                        {isReviewAction ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => setDetailPost(post)}
                          >
                            <ShieldCheck className="size-3.5" aria-hidden />
                            Review
                          </Button>
                        ) : isPublishAction ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => setDetailPost(post)}
                          >
                            <Globe className="size-3.5" aria-hidden />
                            Publish
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => setDetailPost(post)}
                          >
                            <Eye className="size-3.5" aria-hidden />
                            Details
                          </Button>
                        )}
                        {allowEdit ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => openEditComposer(post)}
                          >
                            <Pencil className="size-3.5" aria-hidden />
                            Edit
                          </Button>
                        ) : null}
                        {allowDelete ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(post);
                            }}
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                            Delete
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </section>
          )}
        </>
      )}

      <PostComposerDialog
        key={`${composerKey}-${editingPost?.id ?? "new"}`}
        open={composerOpen}
        onOpenChange={setComposerOpen}
        editingPost={editingPost}
        eligibleAccounts={eligibleAccounts}
        workspaceMedia={mediaItems}
        onSaved={handleSaved}
        onDraftPersisted={handleDraftPersisted}
        canUploadMedia={canUploadMedia}
        mediaStorageConfigured={mediaStorageStatus.configured}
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
