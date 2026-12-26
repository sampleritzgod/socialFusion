"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarDays, Check, ImagePlus, Info, Link2, Trash2, X } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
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
import {
  getEffectiveTargetCaption,
  PLATFORM_CONSTRAINTS,
  validatePostForTargets,
  type PlatformValidationIssue,
} from "@/lib/platform-validation";
import { cn } from "@/lib/utils";
import type { MediaItemDTO } from "@/schemas/media";
import {
  POST_CAPTION_MAX,
  POST_TARGET_OVERRIDE_MAX,
  POST_TITLE_MAX,
  type EligibleSocialAccountDTO,
  type PostItemDTO,
} from "@/schemas/post";
import { MediaPickerDialog } from "./media-picker-dialog";
import { AccountConnectionBadge, PostStatusBadge } from "./post-status-badge";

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
  canUploadMedia = false,
  mediaStorageConfigured = false,
  onMediaUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPost: PostItemDTO | null;
  eligibleAccounts: EligibleSocialAccountDTO[];
  workspaceMedia: MediaItemDTO[];
  onSaved: (post: PostItemDTO, mode: "created" | "updated") => void;
  defaultPlannedDateKey?: string | null;
  canUploadMedia?: boolean;
  mediaStorageConfigured?: boolean;
  onMediaUploaded?: (item: MediaItemDTO) => void;
}) {
  const [composerMode, setComposerMode] = useState<"write" | "preview">("write");
  const [title, setTitle] = useState(editingPost?.title ?? "");
  const [content, setContent] = useState(editingPost?.content ?? "");
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(
    editingPost?.targets.map((t) => t.socialAccountId) ?? [],
  );
  const [targetOverrides, setTargetOverrides] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (editingPost) {
      for (const target of editingPost.targets) {
        if (target.contentOverride) {
          initial[target.socialAccountId] = target.contentOverride;
        }
      }
    }
    return initial;
  });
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

  const accountMap = useMemo(() => {
    const map = new Map<string, EligibleSocialAccountDTO>();
    for (const a of eligibleAccounts) map.set(a.id, a);
    return map;
  }, [eligibleAccounts]);

  const attachedMedia = useMemo(
    () =>
      selectedMediaIds
        .map((id) => mediaMap.get(id))
        .filter((item): item is MediaItemDTO => Boolean(item)),
    [selectedMediaIds, mediaMap],
  );

  const validationIssues = useMemo(() => {
    const targets = selectedAccountIds
      .map((accountId) => {
        const account = accountMap.get(accountId);
        if (!account) return null;
        return {
          socialAccountId: account.id,
          platform: account.platform,
          displayName: account.displayName,
          contentOverride: targetOverrides[accountId] ?? null,
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);

    return validatePostForTargets({
      content,
      targets,
      media: attachedMedia.map((m) => ({
        id: m.id,
        name: m.name,
        type: m.mimeType.startsWith("video/") ? "VIDEO" : "IMAGE",
        mimeType: m.mimeType,
      })),
    });
  }, [content, selectedAccountIds, accountMap, targetOverrides, attachedMedia]);

  const issuesByAccount = useMemo(() => {
    const map = new Map<string, PlatformValidationIssue[]>();
    for (const issue of validationIssues) {
      const existing = map.get(issue.socialAccountId) ?? [];
      existing.push(issue);
      map.set(issue.socialAccountId, existing);
    }
    return map;
  }, [validationIssues]);

  const blockingErrors = useMemo(
    () => validationIssues.filter((issue) => issue.severity === "error"),
    [validationIssues],
  );
  const hasBlockingErrors = blockingErrors.length > 0;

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

    const sanitizedOverrides: Record<string, string | null> = {};
    for (const accountId of selectedAccountIds) {
      const rawOverride = targetOverrides[accountId] ?? "";
      const trimmedOverride = rawOverride.trim();
      if (trimmedOverride.length > POST_TARGET_OVERRIDE_MAX) {
        setError(`Platform caption override must be ${POST_TARGET_OVERRIDE_MAX} characters or fewer.`);
        return;
      }
      sanitizedOverrides[accountId] = trimmedOverride.length > 0 ? trimmedOverride : null;
    }

    if (hasBlockingErrors) {
      setError(blockingErrors[0]?.message ?? "Fix platform validation errors before saving.");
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
          targetOverrides: sanitizedOverrides,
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
  const resetsApprovalOnSave =
    editingPost?.status === "APPROVED" || editingPost?.status === "REJECTED";

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
        <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b border-border px-6 py-4">
            <div className="flex flex-wrap items-center gap-2 pr-6">
              <DialogTitle>{editingPost ? "Edit post" : "Create post"}</DialogTitle>
              <PostStatusBadge status={editingPost?.status ?? "DRAFT"} />
            </div>
            <DialogDescription>
              Write your caption, choose target channels, attach or upload media, and preview before
              saving. Saving does not publish automatically.
            </DialogDescription>
            <div
              role="tablist"
              aria-label="Composer mode"
              className="mt-2 inline-flex w-fit items-center gap-1 rounded-xl border border-border bg-secondary/50 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={composerMode === "write"}
                onClick={() => setComposerMode("write")}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors",
                  composerMode === "write"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Write
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={composerMode === "preview"}
                onClick={() => setComposerMode("preview")}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors",
                  composerMode === "preview"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Preview
              </button>
            </div>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            {composerMode === "preview" ? (
              <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto px-6 py-5">
                {error ? <FormAlert>{error}</FormAlert> : null}
                {selectedAccountIds.length === 0 ? (
                  <div className="rounded-2xl border border-border bg-card p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {title.trim() || "Draft preview"}
                      </span>
                      <span className="text-[11px] text-muted-foreground">No channel selected</span>
                    </div>
                    {content.trim() ? (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                        {content}
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">
                        Write a caption to preview how your post will read.
                      </p>
                    )}
                    {attachedMedia.length > 0 ? (
                      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {attachedMedia.map((media) => (
                          <div
                            key={media.id}
                            className="aspect-square overflow-hidden rounded-xl border border-border bg-secondary/40"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={media.fileUrl}
                              alt={media.name}
                              className="size-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  selectedAccountIds.map((accountId) => {
                    const account = accountMap.get(accountId);
                    if (!account) return null;
                    const effectiveCaption = getEffectiveTargetCaption(
                      content,
                      targetOverrides[accountId] ?? "",
                    );
                    const handle = formatAccountHandle(account.platform, account.handle);
                    return (
                      <div
                        key={accountId}
                        className="rounded-2xl border border-border bg-card p-5"
                      >
                        <div className="mb-3 flex items-center gap-2.5 border-b border-border pb-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground dark:text-[#5EBE97]">
                            <PlatformIcon platform={account.platform} className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {account.displayName}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {handle ?? PLATFORM_META[account.platform].shortLabel}
                            </p>
                          </div>
                          {targetOverrides[accountId]?.trim() ? (
                            <span className="rounded-md bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                              Custom caption
                            </span>
                          ) : null}
                        </div>
                        {effectiveCaption.trim() ? (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                            {effectiveCaption}
                          </p>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">
                            Write a caption to preview how your post will read.
                          </p>
                        )}
                        {attachedMedia.length > 0 ? (
                          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                            {attachedMedia.map((media) => (
                              <div
                                key={media.id}
                                className="aspect-square overflow-hidden rounded-xl border border-border bg-secondary/40"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={media.fileUrl}
                                  alt={media.name}
                                  className="size-full object-cover"
                                />
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
            <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 py-5">
              {error ? <FormAlert>{error}</FormAlert> : null}

              {editingPost?.status === "APPROVED" ? (
                <div
                  role="note"
                  className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-xs leading-relaxed text-warning"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <p>
                    Saving changes to an approved post resets its status to <strong>Draft</strong>{" "}
                    so the updated content can be submitted for re-approval. Previous approval
                    history is preserved.
                  </p>
                </div>
              ) : editingPost?.status === "REJECTED" ? (
                <div
                  role="note"
                  className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/45 px-4 py-3 text-xs leading-relaxed text-muted-foreground"
                >
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <p>
                    Saving changes resets this rejected post to <strong>Draft</strong> so you can
                    resubmit it for approval. The rejection reason stays in the approval history.
                  </p>
                </div>
              ) : null}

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
                  <Label htmlFor="post-caption">Base caption</Label>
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
                        this as a draft or connect an account first.
                      </p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <Link href="/accounts">Channels</Link>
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
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-[11px] text-muted-foreground">
                                {handle ?? PLATFORM_META[account.platform].shortLabel}
                              </p>
                              <AccountConnectionBadge status={account.status} />
                            </div>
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

                {selectedAccountIds.length > 0 ? (
                  <div className="mt-2 space-y-2.5 rounded-xl border border-border bg-secondary/25 p-3.5">
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-foreground">
                        Per-platform caption overrides (optional)
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Leave blank to use the base caption for an account.
                      </p>
                    </div>
                    <div className="grid gap-3">
                      {selectedAccountIds.map((accountId) => {
                        const account = accountMap.get(accountId);
                        if (!account) return null;
                        const constraint = PLATFORM_CONSTRAINTS[account.platform];
                        const overrideValue = targetOverrides[accountId] ?? "";
                        const usingOverride = overrideValue.trim().length > 0;
                        const effectiveLength = getEffectiveTargetCaption(
                          content,
                          overrideValue,
                        ).length;
                        const exceedsLimit = effectiveLength > constraint.maxCaptionLength;
                        const accountIssues = issuesByAccount.get(accountId) ?? [];
                        const handle = formatAccountHandle(account.platform, account.handle);
                        const overrideId = `post-override-${accountId}`;
                        return (
                          <div
                            key={accountId}
                            className="grid gap-1.5 rounded-xl border border-border bg-card/70 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <Label
                                  htmlFor={overrideId}
                                  className="inline-flex items-center gap-1.5 text-xs font-medium"
                                >
                                  <PlatformIcon platform={account.platform} className="size-3.5" />
                                  <span>{account.displayName}</span>
                                </Label>
                                {handle ? (
                                  <span className="text-[11px] text-muted-foreground">
                                    {handle}
                                  </span>
                                ) : null}
                                <AccountConnectionBadge status={account.status} />
                              </div>
                              <span
                                className={cn(
                                  "text-[11px] tabular-nums",
                                  exceedsLimit
                                    ? "font-semibold text-destructive"
                                    : "text-muted-foreground",
                                )}
                              >
                                {effectiveLength.toLocaleString()} /{" "}
                                {constraint.maxCaptionLength.toLocaleString()}{" "}
                                <span className="text-[10px]">
                                  ({usingOverride ? "custom override" : "base caption"})
                                </span>
                              </span>
                            </div>
                            <Textarea
                              id={overrideId}
                              value={overrideValue}
                              maxLength={POST_TARGET_OVERRIDE_MAX}
                              onChange={(e) =>
                                setTargetOverrides((prev) => ({
                                  ...prev,
                                  [accountId]: e.target.value,
                                }))
                              }
                              placeholder={`Optional custom caption for ${PLATFORM_META[account.platform].shortLabel}`}
                              rows={2}
                            />
                            {accountIssues.length > 0 ? (
                              <ul className="space-y-1 pt-0.5">
                                {accountIssues.map((issue) => (
                                  <li
                                    key={`${issue.socialAccountId}-${issue.code}`}
                                    role={issue.severity === "error" ? "alert" : "note"}
                                    className={cn(
                                      "flex items-start gap-1.5 text-[11px] leading-snug",
                                      issue.severity === "error"
                                        ? "font-medium text-destructive"
                                        : "text-warning",
                                    )}
                                  >
                                    <AlertTriangle
                                      className="mt-0.5 size-3 shrink-0"
                                      aria-hidden
                                    />
                                    <span>{issue.message}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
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
                    {attachedMedia.length > 0 ? "Change media" : "Choose or upload media"}
                  </Button>
                </div>

                {attachedMedia.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-secondary/25 px-4 py-3 text-xs text-muted-foreground">
                    No images attached. Choose existing images or upload a new image.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {attachedMedia.map((media) => (
                      <div
                        key={media.id}
                        className="flex flex-col overflow-hidden rounded-xl border border-border bg-secondary/40"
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
                        <div className="flex flex-col gap-1 border-t border-border bg-card p-2">
                          <p className="truncate text-[10px] font-medium text-foreground">
                            {media.name}
                          </p>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeMedia(media.id)}
                            className="h-6 justify-center gap-1 px-1.5 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="size-3" aria-hidden />
                            Remove
                          </Button>
                        </div>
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
            )}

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
                {submitting
                  ? "Saving…"
                  : resetsApprovalOnSave
                    ? "Save & reset to draft"
                    : editingPost
                      ? "Save changes"
                      : "Save draft"}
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
        canUpload={canUploadMedia}
        storageConfigured={mediaStorageConfigured}
        onMediaUploaded={onMediaUploaded}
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
