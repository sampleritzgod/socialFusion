"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { CalendarDays, Check, ImagePlus, Info, Link2, Trash2, X } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatAccountHandle, PLATFORM_META } from "@/config/platforms";
import { MediaPreviewDialog } from "@/features/media/media-preview-dialog";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import { cn } from "@/lib/utils";
import type { MediaItemDTO } from "@/schemas/media";
import {
  POST_CAPTION_MAX,
  POST_TITLE_MAX,
  type EligibleSocialAccountDTO,
  type PostItemDTO,
} from "@/schemas/post";
import { MediaPickerDialog } from "./media-picker-dialog";

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDateTimeLocalValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function PostComposerDialog({
  open,
  onOpenChange,
  editingPost,
  eligibleAccounts,
  workspaceMedia,
  onSaved,
  defaultPlannedDateKey = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPost: PostItemDTO | null;
  eligibleAccounts: EligibleSocialAccountDTO[];
  workspaceMedia: MediaItemDTO[];
  onSaved: (post: PostItemDTO, mode: "created" | "updated") => void;
  defaultPlannedDateKey?: string | null;
}) {
  const [title, setTitle] = useState(editingPost?.title ?? "");
  const [content, setContent] = useState(editingPost?.content ?? "");
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(
    editingPost?.targets.map((t) => t.socialAccountId) ?? [],
  );
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>(
    editingPost?.media.map((m) => m.id) ?? [],
  );
  const [plannedLocal, setPlannedLocal] = useState(() => {
    if (editingPost) {
      return toDateTimeLocalValue(editingPost.plannedForIso);
    }
    if (defaultPlannedDateKey && /^\d{4}-\d{2}-\d{2}$/.test(defaultPlannedDateKey)) {
      return `${defaultPlannedDateKey}T10:00`;
    }
    return "";
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MediaItemDTO | null>(null);

  const mediaMap = useMemo(() => {
    const map = new Map<string, MediaItemDTO>();
    for (const m of workspaceMedia) map.set(m.id, m);
    if (editingPost) {
      for (const m of editingPost.media) {
        if (!map.has(m.id)) map.set(m.id, m);
      }
    }
    return map;
  }, [workspaceMedia, editingPost]);

  const attachedMedia = useMemo(
    () =>
      selectedMediaIds
        .map((id) => mediaMap.get(id))
        .filter((item): item is MediaItemDTO => Boolean(item)),
    [selectedMediaIds, mediaMap],
  );

  function toggleAccount(accountId: string) {
    setSelectedAccountIds((prev) =>
      prev.includes(accountId) ? prev.filter((id) => id !== accountId) : [...prev, accountId],
    );
  }

  function removeMedia(mediaId: string) {
    setSelectedMediaIds((prev) => prev.filter((id) => id !== mediaId));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedCaption = content.trim();
    if (!trimmedCaption) {
      setError("Caption is required to save a draft.");
      return;
    }
    if (trimmedCaption.length > POST_CAPTION_MAX) {
      setError(`Caption must be ${POST_CAPTION_MAX} characters or fewer.`);
      return;
    }

    let plannedForIso: string | null = null;
    if (plannedLocal.trim()) {
      plannedForIso = fromDateTimeLocalValue(plannedLocal);
      if (!plannedForIso) {
        setError("Enter a valid planned date and time.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const isEdit = Boolean(editingPost);
      const endpoint = isEdit ? `/api/posts/${encodeURIComponent(editingPost!.id)}` : "/api/posts";
      const res = await fetch(endpoint, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || null,
          content: trimmedCaption,
          socialAccountIds: selectedAccountIds,
          mediaIds: selectedMediaIds,
          plannedFor: plannedForIso,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        item?: PostItemDTO;
        error?: string;
      };
      if (!res.ok || !payload.item) {
        setError(payload.error ?? "Could not save draft. Please check your input and try again.");
        return;
      }
      onSaved(payload.item, isEdit ? "updated" : "created");
      onOpenChange(false);
    } catch {
      setError("Network error while saving draft. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const captionLength = content.length;

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
        <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-border px-6 py-4">
            <div className="flex items-center gap-2 pr-6">
              <DialogTitle>{editingPost ? "Edit draft" : "New draft"}</DialogTitle>
              <Badge variant="muted">Draft</Badge>
            </div>
            <DialogDescription>
              Compose content, select verified accounts, attach library media, and optionally set an
              editorial planning date. Saving never approves, schedules, or publishes a post.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 py-5">
              {error ? <FormAlert>{error}</FormAlert> : null}

              {/* Optional title */}
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="post-title">Title (optional)</Label>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {title.length}/{POST_TITLE_MAX}
                  </span>
                </div>
                <Input
                  id="post-title"
                  value={title}
                  maxLength={POST_TITLE_MAX}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Short internal label for this draft"
                />
              </div>

              {/* Caption */}
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="post-caption">Caption</Label>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      captionLength > POST_CAPTION_MAX ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {captionLength}/{POST_CAPTION_MAX}
                  </span>
                </div>
                <Textarea
                  id="post-caption"
                  value={content}
                  maxLength={POST_CAPTION_MAX}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write your post caption…"
                  rows={5}
                  required
                />
              </div>

              {/* Social account selector */}
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Target social accounts</Label>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {selectedAccountIds.length} selected
                  </span>
                </div>

                {eligibleAccounts.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-secondary/35 px-4 py-3 text-xs text-muted-foreground">
                    <div className="flex items-start gap-2">
                      <Link2 className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                      <p>
                        No verified, active social accounts are connected yet. You can still save
                        this as a general workspace draft or connect an account first.
                      </p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <Link href="/accounts">Social Accounts</Link>
                    </Button>
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {eligibleAccounts.map((account) => {
                      const selected = selectedAccountIds.includes(account.id);
                      const handle = formatAccountHandle(account.platform, account.handle);
                      return (
                        <button
                          key={account.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleAccount(account.id)}
                          className={cn(
                            "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                            selected
                              ? "border-primary/50 bg-accent text-accent-foreground dark:border-[#5EBE97]/45 dark:bg-[#103227]"
                              : "border-border bg-card text-foreground hover:bg-secondary/60",
                          )}
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                            <PlatformIcon platform={account.platform} className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-semibold text-foreground">
                              {account.displayName}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {handle ?? PLATFORM_META[account.platform].shortLabel}
                            </p>
                          </div>
                          <span
                            aria-hidden
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-full border",
                              selected
                                ? "border-primary bg-primary text-primary-foreground dark:border-[#5EBE97] dark:bg-[#5EBE97] dark:text-[#071D16]"
                                : "border-border bg-transparent text-transparent",
                            )}
                          >
                            <Check className="size-3" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Media attachments */}
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Attached media</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPickerOpen(true)}
                  >
                    <ImagePlus className="size-3.5" aria-hidden />
                    {attachedMedia.length > 0 ? "Change media" : "Attach media"}
                  </Button>
                </div>

                {attachedMedia.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-secondary/25 px-4 py-3 text-xs text-muted-foreground">
                    No images attached. Select verified images from your workspace Media Library.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {attachedMedia.map((media) => (
                      <div
                        key={media.id}
                        className="group relative overflow-hidden rounded-xl border border-border bg-secondary/40"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewItem(media)}
                          className="block aspect-square w-full cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                          aria-label={`Preview ${media.name}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={media.fileUrl}
                            alt={media.name}
                            className="size-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeMedia(media.id)}
                          aria-label={`Remove ${media.name}`}
                          className="absolute top-1.5 right-1.5 flex size-6 cursor-pointer items-center justify-center rounded-full border border-border bg-card/90 text-foreground hover:bg-destructive hover:text-destructive-foreground"
                        >
                          <Trash2 className="size-3" aria-hidden />
                        </button>
                        <p className="truncate border-t border-border bg-card px-2 py-1 text-[10px] font-medium text-foreground">
                          {media.name}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Editorial planning date */}
              <div className="grid gap-1.5">
                <Label htmlFor="post-planned-for" className="inline-flex items-center gap-1.5">
                  <CalendarDays className="size-3.5 text-muted-foreground" aria-hidden />
                  Planned date &amp; time (optional)
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="post-planned-for"
                    type="datetime-local"
                    value={plannedLocal}
                    onChange={(e) => setPlannedLocal(e.target.value)}
                    className="flex-1"
                  />
                  {plannedLocal ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Clear planned date"
                      onClick={() => setPlannedLocal("")}
                    >
                      <X className="size-4" />
                    </Button>
                  ) : null}
                </div>
                <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                  <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>
                    Editorial planning date only — saved in your browser&apos;s local timezone and
                    stored in UTC. Does not schedule or publish posts automatically.
                  </span>
                </p>
              </div>
            </div>

            <DialogFooter className="border-t border-border px-6 py-4">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Saving draft…" : editingPost ? "Save changes" : "Save draft"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <MediaPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        mediaItems={workspaceMedia}
        selectedIds={selectedMediaIds}
        onConfirm={setSelectedMediaIds}
      />

      <MediaPreviewDialog
        item={previewItem}
        open={Boolean(previewItem)}
        onOpenChange={(next) => {
          if (!next) setPreviewItem(null);
        }}
        canManage={false}
        onRequestDelete={() => {}}
      />
    </>
  );
}
