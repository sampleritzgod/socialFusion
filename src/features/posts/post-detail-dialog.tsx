"use client";

import { useState } from "react";
import { CalendarDays, Pencil, Trash2 } from "lucide-react";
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
import { formatAccountHandle, PLATFORM_META } from "@/config/platforms";
import { MediaPreviewDialog } from "@/features/media/media-preview-dialog";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import type { MediaItemDTO } from "@/schemas/media";
import { POST_STATUS_LABELS, type PostItemDTO } from "@/schemas/post";

export function PostDetailDialog({
  post,
  open,
  onOpenChange,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}: {
  post: PostItemDTO | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (post: PostItemDTO) => void;
  onDelete: (post: PostItemDTO) => void;
}) {
  const [previewMedia, setPreviewMedia] = useState<MediaItemDTO | null>(null);

  if (!post) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-border px-6 py-4">
            <div className="flex flex-wrap items-center gap-2 pr-6">
              <DialogTitle>{post.title ?? "Untitled draft"}</DialogTitle>
              <Badge variant={post.status === "DRAFT" ? "muted" : "secondary"}>
                {POST_STATUS_LABELS[post.status]}
              </Badge>
            </div>
            <DialogDescription>
              Draft content details and editorial planning metadata. This post has not been
              approved, scheduled, or published.
            </DialogDescription>
          </DialogHeader>

          <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 py-5">
            <section className="space-y-1.5">
              <h3 className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Caption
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
                <div className="flex flex-wrap gap-2">
                  {post.targets.map((target) => {
                    const handle = formatAccountHandle(target.platform, target.handle);
                    return (
                      <div
                        key={target.id}
                        className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                      >
                        <PlatformIcon platform={target.platform} className="size-3.5" />
                        <span className="font-semibold text-foreground">{target.displayName}</span>
                        <span className="text-muted-foreground">
                          {handle ?? PLATFORM_META[target.platform].shortLabel}
                        </span>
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

            <dl className="grid gap-3 rounded-xl border border-border bg-secondary/25 p-4 text-xs sm:grid-cols-2">
              <div className="space-y-0.5">
                <dt className="inline-flex items-center gap-1 text-muted-foreground">
                  <CalendarDays className="size-3.5" aria-hidden />
                  Planned date
                </dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {post.plannedForIso ? (
                    <LocalDateTime iso={post.plannedForIso} />
                  ) : (
                    "Not set"
                  )}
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
            <div>
              {canDelete ? (
                <Button
                  type="button"
                  variant="outline"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => onDelete(post)}
                >
                  <Trash2 className="size-4" aria-hidden />
                  Delete draft
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {canEdit ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    onOpenChange(false);
                    onEdit(post);
                  }}
                >
                  <Pencil className="size-4" aria-hidden />
                  Edit draft
                </Button>
              ) : null}
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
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
