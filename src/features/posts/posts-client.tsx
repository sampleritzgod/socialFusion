"use client";

import { useMemo, useState } from "react";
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
import { PLATFORM_META, SUPPORTED_PLATFORMS, type SupportedPlatform } from "@/config/platforms";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import { cn } from "@/lib/utils";
import type { MediaItemDTO } from "@/schemas/media";
import type {
  EligibleSocialAccountDTO,
  PostItemDTO,
  PostStatusValue,
  PostSummaryDTO,
} from "@/schemas/post";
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
  roleLabel,
  initialOpenComposer,
  initialStatusFilter = "all",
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
  roleLabel: string;
  initialOpenComposer: boolean;
  initialStatusFilter?: "all" | PostStatusValue;
}) {
  const router = useRouter();
  const [prevInitialPosts, setPrevInitialPosts] = useState(initialPosts);
  const [posts, setPosts] = useState<PostItemDTO[]>(initialPosts);
  if (prevInitialPosts !== initialPosts) {
    setPrevInitialPosts(initialPosts);
    setPosts(initialPosts);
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

  const summary = useMemo(() => {
    if (posts === initialPosts) return initialSummary;
    return {
      totalCount: posts.length,
      draftCount: posts.filter((p) => p.status === "DRAFT").length,
      pendingApprovalCount: posts.filter((p) => p.status === "PENDING_APPROVAL").length,
      approvedCount: posts.filter((p) => p.status === "APPROVED").length,
      rejectedCount: posts.filter((p) => p.status === "REJECTED").length,
      publishedCount: posts.filter((p) => p.status === "PUBLISHED").length,
      failedCount: posts.filter((p) => p.status === "FAILED" || p.status === "PARTIALLY_FAILED")
        .length,
      plannedCount: posts.filter((p) => Boolean(p.plannedForIso)).length,
      withMediaCount: posts.filter((p) => p.media.length > 0).length,
    };
  }, [posts, initialPosts, initialSummary]);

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

  function handleSaved(saved: PostItemDTO, mode: "created" | "updated") {
    setErrorMessage(null);
    setSuccessMessage(
      mode === "created"
        ? `Saved draft "${saved.title ?? "Untitled draft"}".`
        : `Updated "${saved.title ?? "Untitled draft"}" (saved as Draft).`,
    );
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
      <div className="sf-enter">
        <PageHeader
          title="Posts"
          description="Submit drafts for approval. After approval, publish them live to connected Facebook Pages."
          actions={
            canCreate ? (
              <Button type="button" onClick={openNewComposer}>
                <Plus className="size-4" aria-hidden />
                New draft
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

      {/* Summary metrics */}
      <section
        aria-label="Posts summary"
        className="sf-enter sf-delay-1 mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Drafts</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {summary.draftCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Saved in workspace, editable</p>
        </div>
        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) =>
              prev === "PENDING_APPROVAL" ? "all" : "PENDING_APPROVAL",
            )
          }
          aria-pressed={statusFilter === "PENDING_APPROVAL"}
          className={cn(
            "sf-card-surface cursor-pointer rounded-2xl border bg-card p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            statusFilter === "PENDING_APPROVAL"
              ? "border-warning/50 ring-1 ring-warning/25"
              : "border-border hover:border-warning/35",
          )}
        >
          <p className="text-xs font-medium text-muted-foreground">Pending approval</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {summary.pendingApprovalCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {statusFilter === "PENDING_APPROVAL"
              ? "Showing pending review queue"
              : "Waiting for Owner/Admin review"}
          </p>
        </button>
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Approved</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {summary.approvedCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Reviewed, not published yet</p>
        </div>
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">With planned date</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {summary.plannedCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Editorial planning target only</p>
        </div>
      </section>

      {canApprove && summary.pendingApprovalCount > 0 && statusFilter !== "PENDING_APPROVAL" ? (
        <div
          role="status"
          className="sf-enter sf-delay-2 mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-xs text-warning"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0" aria-hidden />
            <span>
              <strong>{summary.pendingApprovalCount}</strong>{" "}
              {summary.pendingApprovalCount === 1 ? "post is" : "posts are"} waiting for approval
              review.
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 border-warning/40 bg-card text-xs text-foreground hover:bg-warning/15"
            onClick={() => setStatusFilter("PENDING_APPROVAL")}
          >
            Review pending
          </Button>
        </div>
      ) : null}

      {/* Filters */}
      <section
        aria-label="Filter posts"
        className="sf-enter sf-delay-2 mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between"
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
              aria-label="Filter by platform"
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
            {filteredPosts.length} {filteredPosts.length === 1 ? "post" : "posts"}
          </span>
        </div>
      </section>

      {/* Post list or empty states */}
      {posts.length === 0 ? (
        <div className="sf-enter sf-delay-3">
          <EmptyState
            icon={FileText}
            title="No posts yet"
            description={
              canCreate
                ? "Create your first draft to write a caption, pick verified accounts, attach Media Library images, and submit for approval."
                : "No posts have been created in this workspace yet. Ask an Owner, Admin, or Editor to create a draft."
            }
            action={
              canCreate ? (
                <Button type="button" onClick={openNewComposer}>
                  <Plus className="size-4" aria-hidden />
                  Create first draft
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="sf-enter sf-delay-3">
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
        </div>
      ) : (
        <section aria-label="Workspace posts" className="sf-enter sf-delay-3 grid gap-4 md:grid-cols-2">
          {filteredPosts.map((post) => {
            const allowEdit = canEditPost(post);
            const allowDelete = canDeletePost(post);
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

                {post.status === "REJECTED" ? (() => {
                  const latestRejection = post.approvals.find((a) => a.decision === "REJECTED");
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
                })() : null}

                {post.status === "APPROVED" ? (
                  <div className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-success/25 bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success">
                    <CheckCircle2 className="size-3 shrink-0" aria-hidden />
                    <span>Approved — ready to publish</span>
                  </div>
                ) : null}

                {(post.status === "PUBLISHED" || post.status === "PARTIALLY_FAILED") ? (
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

                {(post.status === "FAILED" || post.status === "PARTIALLY_FAILED") ? (() => {
                  const failedTarget = post.targets.find((t) => t.status === "FAILED" && t.errorMessage);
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
                })() : null}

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

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <CalendarDays className="size-3.5" aria-hidden />
                    {post.plannedForIso ? (
                      <>
                        Planned:{" "}
                        <LocalDateTime iso={post.plannedForIso} className="text-foreground/85" />
                      </>
                    ) : (
                      "No planned date"
                    )}
                  </span>

                  <div className="flex items-center gap-1">
                    {canEditPost(post) && post.status === "DRAFT" ? (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        disabled={submittingPostId !== null}
                        onClick={() => void submitDraftForApproval(post)}
                      >
                        <Send className="size-3.5" aria-hidden />
                        {submittingPostId === post.id ? "Submitting…" : "Submit"}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant={
                        canApprove && post.status === "PENDING_APPROVAL"
                          ? "default"
                          : canPublish && post.status === "APPROVED"
                            ? "default"
                            : "outline"
                      }
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => setDetailPost(post)}
                    >
                      {canApprove && post.status === "PENDING_APPROVAL" ? (
                        <>
                          <ShieldCheck className="size-3.5" aria-hidden />
                          Review
                        </>
                      ) : canPublish && post.status === "APPROVED" ? (
                        <>
                          <Globe className="size-3.5" aria-hidden />
                          Publish…
                        </>
                      ) : (
                        <>
                          <Eye className="size-3.5" aria-hidden />
                          Details
                        </>
                      )}
                    </Button>
                    {allowEdit ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Edit ${post.title ?? "draft"}`}
                        onClick={() => openEditComposer(post)}
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </Button>
                    ) : null}
                    {allowDelete ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Delete ${post.title ?? "draft"}`}
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget(post);
                        }}
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </section>
      )}

      <PostComposerDialog
        key={`${composerKey}-${editingPost?.id ?? "new"}`}
        open={composerOpen}
        onOpenChange={setComposerOpen}
        editingPost={editingPost}
        eligibleAccounts={eligibleAccounts}
        workspaceMedia={workspaceMedia}
        onSaved={handleSaved}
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
              This permanently removes this post and its account target links. Any attached images
              in your Media Library will be preserved.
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
