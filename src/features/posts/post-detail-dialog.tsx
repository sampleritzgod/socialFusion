"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { LocalDateTime } from "@/components/shared/local-date-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatAccountHandle, PLATFORM_META } from "@/config/platforms";
import { MediaPreviewDialog } from "@/features/media/media-preview-dialog";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import { validatePostForTargets, type PlatformValidationIssue } from "@/lib/platform-validation";
import { cn } from "@/lib/utils";
import { APPROVAL_COMMENT_MAX, APPROVAL_REJECT_REASON_MIN } from "@/schemas/approval";
import type { MediaItemDTO } from "@/schemas/media";
import type { ApprovalDecisionValue, PostItemDTO } from "@/schemas/post";
import { AccountConnectionBadge, PostStatusBadge } from "./post-status-badge";

const APPROVAL_BADGE_VARIANT: Record<
  ApprovalDecisionValue,
  "warning" | "success" | "destructive"
> = {
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "destructive",
};

const APPROVAL_LABELS: Record<ApprovalDecisionValue, string> = {
  PENDING: "Pending review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

export function PostDetailDialog({
  post,
  open,
  onOpenChange,
  canEdit,
  canDelete,
  canApprove,
  onEdit,
  onDelete,
  onUpdated,
}: {
  post: PostItemDTO | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canEdit: boolean;
  canDelete: boolean;
  canApprove: boolean;
  onEdit: (post: PostItemDTO) => void;
  onDelete: (post: PostItemDTO) => void;
  onUpdated: (post: PostItemDTO, notice: string) => void;
}) {
  const [previewMedia, setPreviewMedia] = useState<MediaItemDTO | null>(null);
  const [reviewMode, setReviewMode] = useState<"none" | "approve" | "reject">("none");
  const [reviewComment, setReviewComment] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<
    "submit" | "withdraw" | "approve" | "reject" | null
  >(null);

  if (!post) return null;

  const issuesByAccount = new Map<string, PlatformValidationIssue[]>();
  const validationIssues = validatePostForTargets({
    content: post.content,
    targets: post.targets.map((target) => ({
      socialAccountId: target.socialAccountId,
      platform: target.platform,
      displayName: target.displayName,
      contentOverride: target.contentOverride,
    })),
    media: post.media.map((media) => ({
      id: media.id,
      name: media.name,
      type: media.mimeType.startsWith("video/") ? "VIDEO" : "IMAGE",
      mimeType: media.mimeType,
    })),
  });
  for (const issue of validationIssues) {
    const existing = issuesByAccount.get(issue.socialAccountId) ?? [];
    existing.push(issue);
    issuesByAccount.set(issue.socialAccountId, existing);
  }

  const canSubmit = canEdit && (post.status === "DRAFT" || post.status === "REJECTED");
  const canWithdraw = canEdit && post.status === "PENDING_APPROVAL";
  const canShowEdit =
    canEdit &&
    (post.status === "DRAFT" || post.status === "REJECTED" || post.status === "APPROVED");
  const canReview = canApprove && post.status === "PENDING_APPROVAL";

  async function runWorkflowAction(
    action: "submit" | "withdraw" | "approve" | "reject",
    body?: Record<string, unknown>,
  ) {
    if (!post) return;
    setActionError(null);
    setActionBusy(action);
    try {
      const res = await fetch(
        `/api/posts/${encodeURIComponent(post.id)}/${action}`,
        {
          method: "POST",
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        },
      );
      const payload = (await res.json().catch(() => ({}))) as {
        item?: PostItemDTO;
        error?: string;
      };
      if (!res.ok || !payload.item) {
        setActionError(payload.error ?? "Could not complete this workflow action.");
        return;
      }

      const label = payload.item.title ?? "Untitled draft";
      const notices: Record<typeof action, string> = {
        submit: `Submitted "${label}" for approval.`,
        withdraw: `Withdrew "${label}" back to draft.`,
        approve: `Approved "${label}".`,
        reject: `Rejected "${label}" with feedback.`,
      };
      setReviewMode("none");
      setReviewComment("");
      onUpdated(payload.item, notices[action]);
    } catch {
      setActionError("Network error while updating approval status. Please try again.");
    } finally {
      setActionBusy(null);
    }
  }

  function handleConfirmReject() {
    const trimmed = reviewComment.trim();
    if (trimmed.length < APPROVAL_REJECT_REASON_MIN) {
      setActionError(
        `Please provide a rejection reason (at least ${APPROVAL_REJECT_REASON_MIN} characters).`,
      );
      return;
    }
    void runWorkflowAction("reject", { comment: trimmed });
  }

  function handleConfirmApprove() {
    const trimmed = reviewComment.trim();
    void runWorkflowAction("approve", { comment: trimmed.length > 0 ? trimmed : null });
  }

  function statusDescription() {
    switch (post?.status) {
      case "PENDING_APPROVAL":
        return "Submitted for workspace review. Withdraw to draft before editing content.";
      case "APPROVED":
        return "Approved by a workspace reviewer. Not yet scheduled or published automatically.";
      case "REJECTED":
        return "Changes requested during review. Edit the content and resubmit for approval.";
      case "SCHEDULED":
        return "Scheduled for publication. Automatic publishing execution is not yet active.";
      default:
        return "Draft content details and editorial planning metadata. This post has not been approved, scheduled, or published.";
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && actionBusy) return;
          if (!next) {
            setReviewMode("none");
            setReviewComment("");
            setActionError(null);
          }
          onOpenChange(next);
        }}
      >
        <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-border px-6 py-4">
            <div className="flex flex-wrap items-center gap-2 pr-6">
              <DialogTitle>{post.title ?? "Untitled draft"}</DialogTitle>
              <PostStatusBadge status={post.status} />
            </div>
            <DialogDescription>{statusDescription()}</DialogDescription>
          </DialogHeader>

          <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 py-5">
            {actionError ? <FormAlert>{actionError}</FormAlert> : null}

            {post.status === "APPROVED" ? (
              <div
                role="note"
                className="flex items-start gap-2.5 rounded-xl border border-success/25 bg-success/10 px-4 py-3 text-xs leading-relaxed text-success"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>
                  Approved and eligible for future scheduling (Stage F). Not yet scheduled or
                  published automatically.
                </p>
              </div>
            ) : null}

            {/* Inline approve / reject panel for reviewers */}
            {canReview && reviewMode !== "none" ? (
              <section className="space-y-3 rounded-xl border border-border bg-secondary/40 p-4">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    {reviewMode === "approve" ? "Approve post" : "Reject post"}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {reviewMode === "approve"
                      ? "Add an optional reviewer note. Approval marks the post ready but does not publish it automatically."
                      : "Explain what needs to change so the author can revise and resubmit."}
                  </p>
                </div>
                <div className="grid gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="approval-review-comment">
                      {reviewMode === "approve" ? "Note (optional)" : "Rejection reason (required)"}
                    </Label>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {reviewComment.length}/{APPROVAL_COMMENT_MAX}
                    </span>
                  </div>
                  <Textarea
                    id="approval-review-comment"
                    value={reviewComment}
                    maxLength={APPROVAL_COMMENT_MAX}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder={
                      reviewMode === "approve"
                        ? "Looks good to go!"
                        : "Please tighten the opening hook and confirm the CTA…"
                    }
                    rows={3}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={Boolean(actionBusy)}
                    onClick={() => {
                      setReviewMode("none");
                      setReviewComment("");
                      setActionError(null);
                    }}
                  >
                    Cancel
                  </Button>
                  {reviewMode === "approve" ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(actionBusy)}
                      onClick={handleConfirmApprove}
                    >
                      <CheckCircle2 className="size-3.5" aria-hidden />
                      {actionBusy === "approve" ? "Approving…" : "Confirm approval"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={Boolean(actionBusy)}
                      onClick={handleConfirmReject}
                    >
                      <XCircle className="size-3.5" aria-hidden />
                      {actionBusy === "reject" ? "Rejecting…" : "Confirm rejection"}
                    </Button>
                  )}
                </div>
              </section>
            ) : null}

            <section className="space-y-1.5">
              <h3 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Base caption
              </h3>
              <p className="rounded-xl border border-border bg-secondary/30 p-4 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                {post.content}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Target accounts
              </h3>
              {post.targets.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No target accounts selected (general workspace draft).
                </p>
              ) : (
                <div className="grid gap-2">
                  {post.targets.map((target) => {
                    const handle = formatAccountHandle(target.platform, target.handle);
                    const targetIssues = issuesByAccount.get(target.socialAccountId) ?? [];
                    return (
                      <div
                        key={target.id}
                        className="rounded-xl border border-border bg-card px-3 py-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <PlatformIcon platform={target.platform} className="size-3.5" />
                          <span className="font-semibold text-foreground">{target.displayName}</span>
                          <span className="text-muted-foreground">
                            {handle ?? PLATFORM_META[target.platform].shortLabel}
                          </span>
                          <AccountConnectionBadge status={target.accountStatus} />
                          {target.contentOverride ? (
                            <Badge variant="outline" className="ml-auto text-[10px]">
                              Custom caption
                            </Badge>
                          ) : null}
                        </div>
                        {target.contentOverride ? (
                          <p className="mt-2 rounded-lg border border-border bg-secondary/35 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-foreground/90">
                            {target.contentOverride}
                          </p>
                        ) : null}
                        {targetIssues.length > 0 ? (
                          <ul className="mt-2 space-y-1">
                            {targetIssues.map((issue) => (
                              <li
                                key={`${issue.socialAccountId}-${issue.code}`}
                                className={cn(
                                  "flex items-start gap-1.5 text-[11px] leading-snug",
                                  issue.severity === "error"
                                    ? "font-medium text-destructive"
                                    : "text-warning",
                                )}
                              >
                                <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
                                <span>{issue.message}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {post.media.length > 0 ? (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                  Attached media ({post.media.length})
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {post.media.map((media) => (
                    <button
                      key={media.id}
                      type="button"
                      onClick={() => setPreviewMedia(media)}
                      className="group cursor-pointer overflow-hidden rounded-xl border border-border bg-secondary/40 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <div className="aspect-square overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={media.fileUrl}
                          alt={media.name}
                          className="size-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                        />
                      </div>
                      <p className="truncate border-t border-border bg-card px-2 py-1 text-[10px] font-medium text-foreground">
                        {media.name}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Approval history timeline */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                  Approval history
                </h3>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {post.approvals.length}{" "}
                  {post.approvals.length === 1 ? "entry" : "entries"}
                </span>
              </div>
              {post.approvals.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border bg-secondary/20 px-4 py-3 text-xs text-muted-foreground">
                  No approval requests recorded yet.
                </p>
              ) : (
                <ol className="space-y-2">
                  {post.approvals.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-xl border border-border bg-secondary/25 px-3.5 py-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant={APPROVAL_BADGE_VARIANT[entry.decision]} className="text-[11px]">
                          {entry.decision === "PENDING" ? (
                            <Clock className="size-3" aria-hidden />
                          ) : entry.decision === "APPROVED" ? (
                            <CheckCircle2 className="size-3" aria-hidden />
                          ) : (
                            <XCircle className="size-3" aria-hidden />
                          )}
                          {APPROVAL_LABELS[entry.decision]}
                        </Badge>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {entry.decidedAtIso ? (
                            <LocalDateTime iso={entry.decidedAtIso} />
                          ) : (
                            <LocalDateTime iso={entry.createdAtIso} />
                          )}
                        </span>
                      </div>
                      <p className="mt-1.5 text-muted-foreground">
                        Requested by <span className="font-medium text-foreground">{entry.requestedByLabel}</span>
                        {entry.reviewerLabel ? (
                          <>
                            {" · "}Reviewed by{" "}
                            <span className="font-medium text-foreground">{entry.reviewerLabel}</span>
                          </>
                        ) : null}
                      </p>
                      {entry.comment ? (
                        <p className="mt-2 rounded-lg border border-border bg-card px-3 py-2 text-foreground/90 whitespace-pre-wrap">
                          {entry.comment}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <dl className="grid gap-3 rounded-xl border border-border bg-secondary/25 p-4 text-xs sm:grid-cols-2">
              <div className="space-y-0.5">
                <dt className="inline-flex items-center gap-1 text-muted-foreground">
                  <CalendarDays className="size-3.5" aria-hidden />
                  Planned date
                </dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {post.plannedForIso ? <LocalDateTime iso={post.plannedForIso} /> : "Not set"}
                </dd>
              </div>
              <div className="space-y-0.5">
                <dt className="text-muted-foreground">Author</dt>
                <dd className="font-medium text-foreground">{post.authorLabel}</dd>
              </div>
              <div className="space-y-0.5">
                <dt className="text-muted-foreground">Created</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  <LocalDateTime iso={post.createdAtIso} />
                </dd>
              </div>
              <div className="space-y-0.5">
                <dt className="text-muted-foreground">Last updated</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  <LocalDateTime iso={post.updatedAtIso} />
                </dd>
              </div>
            </dl>
          </div>

          <DialogFooter className="flex-wrap gap-2 border-t border-border px-6 py-4 sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {canDelete ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(actionBusy)}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => onDelete(post)}
                >
                  <Trash2 className="size-4" aria-hidden />
                  Delete
                </Button>
              ) : null}
              {canWithdraw ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(actionBusy)}
                  onClick={() => void runWorkflowAction("withdraw")}
                >
                  <RotateCcw className="size-4" aria-hidden />
                  {actionBusy === "withdraw" ? "Withdrawing…" : "Withdraw to draft"}
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canReview && reviewMode === "none" ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={Boolean(actionBusy)}
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      setActionError(null);
                      setReviewComment("");
                      setReviewMode("reject");
                    }}
                  >
                    <XCircle className="size-4" aria-hidden />
                    Reject
                  </Button>
                  <Button
                    type="button"
                    disabled={Boolean(actionBusy)}
                    onClick={() => {
                      setActionError(null);
                      setReviewComment("");
                      setReviewMode("approve");
                    }}
                  >
                    <CheckCircle2 className="size-4" aria-hidden />
                    Approve
                  </Button>
                </>
              ) : null}

              {canSubmit ? (
                <Button
                  type="button"
                  disabled={Boolean(actionBusy)}
                  onClick={() => void runWorkflowAction("submit")}
                >
                  <Send className="size-4" aria-hidden />
                  {actionBusy === "submit" ? "Submitting…" : "Submit for approval"}
                </Button>
              ) : null}

              {canShowEdit ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={Boolean(actionBusy)}
                  onClick={() => {
                    onOpenChange(false);
                    onEdit(post);
                  }}
                >
                  <Pencil className="size-4" aria-hidden />
                  Edit
                </Button>
              ) : null}

              <Button
                type="button"
                variant="outline"
                disabled={Boolean(actionBusy)}
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MediaPreviewDialog
        item={previewMedia}
        open={Boolean(previewMedia)}
        onOpenChange={(next) => {
          if (!next) setPreviewMedia(null);
        }}
        canManage={false}
        onRequestDelete={() => {}}
      />
    </>
  );
}
