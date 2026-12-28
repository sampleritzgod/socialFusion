"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ImagePlus,
  Info,
  Link2,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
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
import { MediaUploadZone } from "@/features/media/media-upload-zone";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import {
  getEffectiveTargetCaption,
  PLATFORM_CONSTRAINTS,
  validatePostForTargets,
  type PlatformValidationIssue,
} from "@/lib/platform-validation";
import { cn } from "@/lib/utils";
import {
  AI_IDEA_MAX_LENGTH,
  AI_IDEA_MIN_LENGTH,
  type AiPlatformSuggestionDTO,
  type AiQuotaStatusDTO,
  type GenerateCaptionsResponseDTO,
} from "@/schemas/ai";
import type { MediaItemDTO } from "@/schemas/media";
import {
  POST_CAPTION_MAX,
  POST_MAX_MEDIA,
  POST_TARGET_OVERRIDE_MAX,
  POST_TITLE_MAX,
  type EligibleSocialAccountDTO,
  type PostItemDTO,
} from "@/schemas/post";
import {
  applyPlatformAiSuggestionToAccounts,
  buildSanitizedTargetOverrides,
  formatAiSuggestionCaption,
  getAccountValidationSummary,
  getFirstInvalidAccountId,
  getPlatformEditorValue,
  initializeComposerOverrides,
  isPlatformCustomized,
  resetPlatformCaptionOverride,
  resolveInitialSelectedAccounts,
  setPlatformCaptionOverride,
  type ComposerTargetOverrideMap,
} from "./composer-state";
import { MediaPickerDialog } from "./media-picker-dialog";
import { GeneralDraftPreviewCard, PlatformPreviewCard } from "./platform-preview-card";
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
  onDraftPersisted,
  defaultPlannedDateKey = null,
  canUploadMedia = false,
  mediaStorageConfigured = false,
  onMediaUploaded,
  aiConfigured = false,
  initialAiQuota = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPost: PostItemDTO | null;
  eligibleAccounts: EligibleSocialAccountDTO[];
  workspaceMedia: MediaItemDTO[];
  onSaved: (post: PostItemDTO, mode: "created" | "updated" | "submitted") => void;
  onDraftPersisted?: (post: PostItemDTO) => void;
  defaultPlannedDateKey?: string | null;
  canUploadMedia?: boolean;
  mediaStorageConfigured?: boolean;
  onMediaUploaded?: (item: MediaItemDTO) => void;
  aiConfigured?: boolean;
  initialAiQuota?: AiQuotaStatusDTO | null;
}) {
  const inlineUploadInputRef = useRef<HTMLInputElement | null>(null);

  const initialSelection = useMemo(
    () => resolveInitialSelectedAccounts(editingPost, eligibleAccounts),
    [editingPost, eligibleAccounts],
  );

  const [mobilePane, setMobilePane] = useState<"write" | "preview">("write");
  const [persistedPostId, setPersistedPostId] = useState<string | null>(editingPost?.id ?? null);
  const [title, setTitle] = useState(editingPost?.title ?? "");
  const [content, setContent] = useState(editingPost?.content ?? "");
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(
    initialSelection.selectedIds,
  );
  const [targetOverrides, setTargetOverrides] = useState<ComposerTargetOverrideMap>(() =>
    editingPost ? initializeComposerOverrides(editingPost.targets) : {},
  );
  const [selectedPlatformId, setSelectedPlatformId] = useState<string | null>(
    initialSelection.selectedIds[0] ?? null,
  );
  const [previewScope, setPreviewScope] = useState<"active" | "all">("all");
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>(
    editingPost?.media.map((m) => m.id) ?? [],
  );
  const [recentlyUploadedMedia, setRecentlyUploadedMedia] = useState<MediaItemDTO[]>([]);
  const [plannedLocal, setPlannedLocal] = useState(() => {
    if (editingPost) {
      return toDateTimeLocalValue(editingPost.plannedForIso);
    }
    if (defaultPlannedDateKey && /^\d{4}-\d{2}-\d{2}$/.test(defaultPlannedDateKey)) {
      return `${defaultPlannedDateKey}T10:00`;
    }
    return "";
  });
  const [busyAction, setBusyAction] = useState<"draft" | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MediaItemDTO | null>(null);

  const [aiIdea, setAiIdea] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiQuota, setAiQuota] = useState<AiQuotaStatusDTO | null>(initialAiQuota);
  const [aiResult, setAiResult] = useState<GenerateCaptionsResponseDTO | null>(null);

  const isBusy = busyAction !== null || aiBusy;

  const mediaPool = useMemo(() => {
    const map = new Map<string, MediaItemDTO>();
    for (const m of recentlyUploadedMedia) map.set(m.id, m);
    for (const m of workspaceMedia) {
      if (!map.has(m.id)) map.set(m.id, m);
    }
    if (editingPost) {
      for (const m of editingPost.media) {
        if (!map.has(m.id)) map.set(m.id, m);
      }
    }
    return map;
  }, [recentlyUploadedMedia, workspaceMedia, editingPost]);

  const pickerMediaItems = useMemo(() => {
    const seen = new Set<string>();
    const merged: MediaItemDTO[] = [];
    for (const item of [...recentlyUploadedMedia, ...workspaceMedia]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  }, [recentlyUploadedMedia, workspaceMedia]);

  const accountMap = useMemo(() => {
    const map = new Map<string, EligibleSocialAccountDTO>();
    for (const a of eligibleAccounts) map.set(a.id, a);
    return map;
  }, [eligibleAccounts]);

  const attachedMedia = useMemo(
    () =>
      selectedMediaIds
        .map((id) => mediaPool.get(id))
        .filter((item): item is MediaItemDTO => Boolean(item)),
    [selectedMediaIds, mediaPool],
  );

  const activeAccountId =
    selectedPlatformId && selectedAccountIds.includes(selectedPlatformId)
      ? selectedPlatformId
      : (selectedAccountIds[0] ?? null);

  const validationIssues = useMemo(() => {
    const targets = selectedAccountIds
      .map((accountId) => {
        const account = accountMap.get(accountId);
        if (!account) return null;
        return {
          socialAccountId: account.id,
          platform: account.platform,
          displayName: account.displayName,
          contentOverride: isPlatformCustomized(targetOverrides, accountId)
            ? targetOverrides[accountId]
            : null,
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

  const blockingErrors = useMemo(
    () => validationIssues.filter((issue) => issue.severity === "error"),
    [validationIssues],
  );
  const warningCount = useMemo(
    () => validationIssues.filter((issue) => issue.severity === "warning").length,
    [validationIssues],
  );
  const hasBlockingErrors = blockingErrors.length > 0;

  function toggleAccount(accountId: string) {
    setSelectedAccountIds((prev) => {
      if (prev.includes(accountId)) {
        return prev.filter((id) => id !== accountId);
      }
      setSelectedPlatformId(accountId);
      return [...prev, accountId];
    });
  }

  function removeMedia(mediaId: string) {
    setSelectedMediaIds((prev) => prev.filter((id) => id !== mediaId));
  }

  function handleInlineMediaUploaded(item: MediaItemDTO) {
    setUploadError(null);
    setRecentlyUploadedMedia((prev) => [item, ...prev.filter((m) => m.id !== item.id)]);
    onMediaUploaded?.(item);
    setSelectedMediaIds((prev) => {
      if (prev.includes(item.id) || prev.length >= POST_MAX_MEDIA) return prev;
      return [...prev, item.id];
    });
  }

  async function handleGenerateCaptions() {
    if (isBusy || !aiConfigured) return;
    setAiError(null);

    const effectiveIdea = aiIdea.trim() || content.trim();
    if (effectiveIdea.length < AI_IDEA_MIN_LENGTH) {
      setAiError(
        `Enter at least ${AI_IDEA_MIN_LENGTH} characters in the content idea or original caption first.`,
      );
      return;
    }

    setAiBusy(true);
    try {
      const res = await fetch("/api/ai/captions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idea: effectiveIdea,
          existingCaption: content.trim() || null,
          socialAccountIds: selectedAccountIds,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Partial<GenerateCaptionsResponseDTO> & {
        error?: string;
      };

      if (payload.quota) {
        setAiQuota(payload.quota);
      }

      if (!res.ok || !payload.originalCaption || !Array.isArray(payload.suggestions)) {
        setAiError(payload.error ?? "Could not generate captions right now.");
        return;
      }

      setAiResult({
        originalCaption: payload.originalCaption,
        suggestions: payload.suggestions,
        quota: payload.quota ?? aiQuota ?? { usedToday: 0, dailyLimit: 0, remainingToday: 0, usageDate: "" },
        warnings: payload.warnings ?? [],
      });
    } catch {
      setAiError("Network error while contacting the AI caption assistant. Please try again.");
    } finally {
      setAiBusy(false);
    }
  }

  function handleApplyOriginalSuggestion() {
    if (!aiResult) return;
    setContent(aiResult.originalCaption);
  }

  function handleApplyPlatformSuggestion(suggestion: AiPlatformSuggestionDTO) {
    const formatted = formatAiSuggestionCaption(suggestion);
    setTargetOverrides((prev) =>
      applyPlatformAiSuggestionToAccounts(
        prev,
        eligibleAccounts,
        selectedAccountIds,
        suggestion.platform,
        formatted,
      ),
    );
    const matchingSelected = selectedAccountIds.find(
      (id) => accountMap.get(id)?.platform === suggestion.platform,
    );
    if (matchingSelected) {
      setSelectedPlatformId(matchingSelected);
    }
  }

  function handleApplyAllSuggestions() {
    if (!aiResult) return;
    setContent(aiResult.originalCaption);
    setTargetOverrides((prev) => {
      let next = prev;
      for (const suggestion of aiResult.suggestions) {
        const formatted = formatAiSuggestionCaption(suggestion);
        next = applyPlatformAiSuggestionToAccounts(
          next,
          eligibleAccounts,
          selectedAccountIds,
          suggestion.platform,
          formatted,
        );
      }
      return next;
    });
    setAiResult(null);
  }

  async function handlePersist(intent: "draft" | "submit") {
    if (isBusy) return;
    setError(null);

    const trimmedCaption = content.trim();
    if (!trimmedCaption) {
      setMobilePane("write");
      setError("Original caption is required before saving.");
      return;
    }
    if (trimmedCaption.length > POST_CAPTION_MAX) {
      setMobilePane("write");
      setError(`Original caption must be ${POST_CAPTION_MAX} characters or fewer.`);
      return;
    }

    const sanitizedOverrides = buildSanitizedTargetOverrides(selectedAccountIds, targetOverrides);
    for (const [accountId, value] of Object.entries(sanitizedOverrides)) {
      if (value && value.length > POST_TARGET_OVERRIDE_MAX) {
        setSelectedPlatformId(accountId);
        setMobilePane("write");
        setError(
          `Platform caption override must be ${POST_TARGET_OVERRIDE_MAX} characters or fewer.`,
        );
        return;
      }
    }

    if (hasBlockingErrors) {
      const firstInvalidId = getFirstInvalidAccountId(selectedAccountIds, validationIssues);
      if (firstInvalidId) {
        setSelectedPlatformId(firstInvalidId);
      }
      setMobilePane("write");
      setError(
        blockingErrors[0]?.message ?? "Fix platform validation errors before continuing.",
      );
      return;
    }

    let plannedForIso: string | null = null;
    if (plannedLocal.trim()) {
      plannedForIso = fromDateTimeLocalValue(plannedLocal);
      if (!plannedForIso) {
        setMobilePane("write");
        setError("Enter a valid planned date and time.");
        return;
      }
    }

    setBusyAction(intent);
    try {
      const isEdit = Boolean(persistedPostId);
      const endpoint = isEdit
        ? `/api/posts/${encodeURIComponent(persistedPostId!)}`
        : "/api/posts";

      const saveRes = await fetch(endpoint, {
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
      const savePayload = (await saveRes.json().catch(() => ({}))) as {
        item?: PostItemDTO;
        error?: string;
        issues?: PlatformValidationIssue[];
      };

      if (!saveRes.ok || !savePayload.item) {
        const issueAccountId = savePayload.issues?.[0]?.socialAccountId;
        if (issueAccountId && selectedAccountIds.includes(issueAccountId)) {
          setSelectedPlatformId(issueAccountId);
        }
        setMobilePane("write");
        setError(
          savePayload.error ?? "Could not save draft. Please check your input and try again.",
        );
        return;
      }

      const savedPost = savePayload.item;
      setPersistedPostId(savedPost.id);

      if (intent === "draft") {
        onSaved(savedPost, isEdit ? "updated" : "created");
        onOpenChange(false);
        return;
      }

      // Immediately sync the persisted draft with the parent before submitting
      // so a transient submit error never leaves UI out of sync with the DB.
      onDraftPersisted?.(savedPost);

      const submitRes = await fetch(`/api/posts/${encodeURIComponent(savedPost.id)}/submit`, {
        method: "POST",
      });
      const submitPayload = (await submitRes.json().catch(() => ({}))) as {
        item?: PostItemDTO;
        error?: string;
        issues?: PlatformValidationIssue[];
      };

      if (!submitRes.ok || !submitPayload.item) {
        const issueAccountId = submitPayload.issues?.[0]?.socialAccountId;
        if (issueAccountId && selectedAccountIds.includes(issueAccountId)) {
          setSelectedPlatformId(issueAccountId);
        }
        setMobilePane("write");
        setError(
          `Draft saved, but could not submit for approval: ${submitPayload.error ?? "Please try again."}`,
        );
        return;
      }

      onSaved(submitPayload.item, "submitted");
      onOpenChange(false);
    } catch {
      setError(
        intent === "submit"
          ? "Network error while saving or submitting. Your draft may already be saved — please try again."
          : "Network error while saving draft. Please try again.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handlePersist("submit");
  }

  const captionLength = content.length;
  const resetsApprovalOnSave =
    editingPost?.status === "APPROVED" || editingPost?.status === "REJECTED";
  const currentStatusBadge =
    persistedPostId && persistedPostId !== editingPost?.id
      ? "DRAFT"
      : (editingPost?.status ?? "DRAFT");

  const activeAccount = activeAccountId ? (accountMap.get(activeAccountId) ?? null) : null;
  const activeValidation = activeAccount
    ? getAccountValidationSummary(validationIssues, activeAccount.id)
    : null;
  const activeIsCustomized = activeAccount
    ? isPlatformCustomized(targetOverrides, activeAccount.id)
    : false;
  const activeEditorValue = activeAccount
    ? getPlatformEditorValue(content, targetOverrides, activeAccount.id)
    : "";
  const activeEffectiveCaption = activeAccount
    ? getEffectiveTargetCaption(
        content,
        activeIsCustomized ? targetOverrides[activeAccount.id] : null,
      )
    : "";
  const activeConstraint = activeAccount ? PLATFORM_CONSTRAINTS[activeAccount.platform] : null;

  const previewAccountIds =
    selectedAccountIds.length > 1 && previewScope === "active" && activeAccountId
      ? [activeAccountId]
      : selectedAccountIds;

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !isBusy && onOpenChange(next)}>
        <DialogContent className="flex max-h-[92vh] w-[calc(100%-1rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100%-2rem)]">
          <DialogHeader className="border-b border-border px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-2 pr-8">
              <DialogTitle>{editingPost ? "Edit post" : "Create post"}</DialogTitle>
              <PostStatusBadge status={currentStatusBadge} />
            </div>
            <DialogDescription>
              Write once, adapt per platform, preview everything, and save a draft or submit for
              approval.
            </DialogDescription>

            {/* Mobile/tablet pane switcher */}
            <div
              role="tablist"
              aria-label="Composer view"
              className="mt-2 inline-flex w-fit items-center gap-1 rounded-xl border border-border bg-secondary/50 p-1 lg:hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === "write"}
                onClick={() => setMobilePane("write")}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors",
                  mobilePane === "write"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Compose
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === "preview"}
                onClick={() => setMobilePane("preview")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors",
                  mobilePane === "preview"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>Preview</span>
                {hasBlockingErrors ? (
                  <span
                    aria-label="Has validation errors"
                    className="size-1.5 rounded-full bg-destructive"
                  />
                ) : warningCount > 0 ? (
                  <span
                    aria-label="Has validation warnings"
                    className="size-1.5 rounded-full bg-warning"
                  />
                ) : null}
              </button>
            </div>
          </DialogHeader>

          <form onSubmit={handleFormSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-hidden lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:divide-x lg:divide-border">
              {/* Left pane: Compose */}
              <div
                className={cn(
                  "h-full space-y-5 overflow-y-auto px-5 py-5 sm:px-6",
                  mobilePane === "preview" ? "hidden lg:block" : "block",
                )}
              >
                {error ? <FormAlert>{error}</FormAlert> : null}

                {editingPost?.status === "APPROVED" ? (
                  <div
                    role="note"
                    className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-xs leading-relaxed text-warning"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <p>
                      Saving changes to an approved post resets its status to{" "}
                      <strong>Draft</strong> so updated content can be re-approved. Approval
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
                      Saving changes resets this rejected post to <strong>Draft</strong> so it can
                      be resubmitted. The rejection reason stays in approval history.
                    </p>
                  </div>
                ) : null}

                {initialSelection.removedAccounts.length > 0 ? (
                  <div
                    role="note"
                    className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-xs leading-relaxed text-warning"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <p>
                      Previously targeted account(s) are no longer active and were removed from
                      this selection:{" "}
                      <strong>
                        {initialSelection.removedAccounts
                          .map(
                            (a) => `${a.displayName} (${PLATFORM_META[a.platform].shortLabel})`,
                          )
                          .join(", ")}
                      </strong>
                      .
                    </p>
                  </div>
                ) : null}

                {/* 1. Connected accounts */}
                <section aria-label="Connected accounts" className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label>Connected accounts</Label>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {selectedAccountIds.length} selected
                    </span>
                  </div>

                  {eligibleAccounts.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-secondary/35 px-4 py-3 text-xs text-muted-foreground">
                      <div className="flex items-start gap-2">
                        <Link2 className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                        <p>
                          No verified, active accounts are connected yet. You can still save a
                          draft or connect a channel first.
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
                                {account.publishCapabilityLabel ? (
                                  <Badge
                                    variant={
                                      account.publishCapabilityState === "ready_for_publishing"
                                        ? "outline"
                                        : account.publishCapabilityState ===
                                            "connected_not_authorized_for_publishing"
                                          ? "warning"
                                          : "muted"
                                    }
                                    className="text-[10px]"
                                  >
                                    {account.publishCapabilityLabel}
                                  </Badge>
                                ) : null}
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
                </section>

                {/* 2. AI Caption Assistant */}
                <section
                  aria-label="AI caption assistant"
                  className="space-y-2.5 rounded-2xl border border-border bg-secondary/25 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Sparkles
                        className="size-3.5 text-primary dark:text-[#5EBE97]"
                        aria-hidden
                      />
                      <h3 className="text-xs font-semibold text-foreground">AI caption assistant</h3>
                    </div>
                    {aiConfigured && aiQuota && aiQuota.dailyLimit > 0 ? (
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {aiQuota.remainingToday}/{aiQuota.dailyLimit} left today
                      </span>
                    ) : null}
                  </div>

                  {!aiConfigured ? (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      AI caption generation is not configured on this server. Set{" "}
                      <code className="font-mono text-[11px]">AI_API_KEY</code>,{" "}
                      <code className="font-mono text-[11px]">AI_BASE_URL</code>, and{" "}
                      <code className="font-mono text-[11px]">AI_MODEL</code> to enable it.
                    </p>
                  ) : (
                    <>
                      <div className="grid gap-2">
                        <Label htmlFor="ai-content-idea" className="sr-only">
                          Content idea
                        </Label>
                        <Textarea
                          id="ai-content-idea"
                          value={aiIdea}
                          maxLength={AI_IDEA_MAX_LENGTH}
                          disabled={isBusy}
                          onChange={(e) => setAiIdea(e.target.value)}
                          placeholder="Describe your post idea, or leave blank to refine your current caption…"
                          rows={2}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-muted-foreground">
                            {selectedAccountIds.length > 0
                              ? "Drafts an original caption plus versions for your selected platforms."
                              : "Select connected accounts above to also draft platform versions."}
                          </span>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={
                              isBusy ||
                              (aiQuota !== null &&
                                aiQuota.dailyLimit > 0 &&
                                aiQuota.remainingToday <= 0)
                            }
                            onClick={() => void handleGenerateCaptions()}
                          >
                            <Sparkles className="size-3.5" aria-hidden />
                            {aiBusy ? "Generating…" : "Generate captions"}
                          </Button>
                        </div>
                      </div>

                      {aiError ? <FormAlert>{aiError}</FormAlert> : null}

                      {aiResult ? (
                        <div className="space-y-3 rounded-xl border border-primary/25 bg-card p-3.5 dark:border-[#5EBE97]/25">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-foreground">
                              Review AI suggestions
                            </p>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                                onClick={() => setAiResult(null)}
                              >
                                Dismiss
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                onClick={handleApplyAllSuggestions}
                              >
                                Apply all
                              </Button>
                            </div>
                          </div>

                          {aiResult.warnings.length > 0 ? (
                            <p className="text-[11px] text-muted-foreground">
                              {aiResult.warnings.join(" ")}
                            </p>
                          ) : null}

                          <div className="space-y-1.5 rounded-lg border border-border bg-secondary/25 p-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-foreground">
                                Original caption
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                                onClick={handleApplyOriginalSuggestion}
                              >
                                Apply original
                              </Button>
                            </div>
                            <p className="text-xs leading-relaxed whitespace-pre-wrap text-foreground/90">
                              {aiResult.originalCaption}
                            </p>
                          </div>

                          {aiResult.suggestions.map((suggestion) => {
                            const label = PLATFORM_META[suggestion.platform].shortLabel;
                            return (
                              <div
                                key={suggestion.platform}
                                className="space-y-1.5 rounded-lg border border-border bg-secondary/25 p-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                                    <PlatformIcon
                                      platform={suggestion.platform}
                                      className="size-3.5"
                                    />
                                    {label}
                                  </span>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-6 px-2 text-[11px]"
                                    onClick={() => handleApplyPlatformSuggestion(suggestion)}
                                  >
                                    Apply to {label}
                                  </Button>
                                </div>
                                {suggestion.hook ? (
                                  <p className="text-[11px] text-muted-foreground">
                                    <span className="font-medium text-foreground/80">Hook:</span>{" "}
                                    {suggestion.hook}
                                  </p>
                                ) : null}
                                <p className="text-xs leading-relaxed whitespace-pre-wrap text-foreground/90">
                                  {suggestion.caption}
                                </p>
                                {suggestion.hashtags.length > 0 ? (
                                  <p className="text-[11px] text-primary dark:text-[#5EBE97]">
                                    {suggestion.hashtags.join(" ")}
                                  </p>
                                ) : null}
                              </div>
                            );
                          })}
                          <p className="text-[10.5px] text-muted-foreground">
                            Suggestions are not saved automatically. Review facts before applying.
                          </p>
                        </div>
                      ) : null}
                    </>
                  )}
                </section>

                {/* 3. Original caption */}
                <section aria-label="Original caption" className="grid gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="post-caption">Original caption</Label>
                    <span
                      className={cn(
                        "text-[11px] tabular-nums",
                        captionLength > POST_CAPTION_MAX
                          ? "font-semibold text-destructive"
                          : "text-muted-foreground",
                      )}
                    >
                      {captionLength.toLocaleString()}/{POST_CAPTION_MAX.toLocaleString()}
                    </span>
                  </div>
                  <Textarea
                    id="post-caption"
                    value={content}
                    maxLength={POST_CAPTION_MAX}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Write your post once here…"
                    rows={4}
                    required
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Default caption for all selected platforms unless customized below.
                  </p>
                </section>

                {/* 3. Media */}
                <section aria-label="Media attachments" className="grid gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Label>Media</Label>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {attachedMedia.length}/{POST_MAX_MEDIA}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPickerOpen(true)}
                    >
                      <ImagePlus className="size-3.5" aria-hidden />
                      Media library
                    </Button>
                  </div>

                  {uploadError ? <FormAlert>{uploadError}</FormAlert> : null}

                  {canUploadMedia && mediaStorageConfigured && attachedMedia.length < POST_MAX_MEDIA ? (
                    <MediaUploadZone
                      compact
                      disabled={isBusy}
                      fileInputRef={inlineUploadInputRef}
                      onUploaded={handleInlineMediaUploaded}
                      onError={setUploadError}
                    />
                  ) : canUploadMedia && !mediaStorageConfigured ? (
                    <p className="text-[11px] text-muted-foreground">
                      Direct media upload is not configured on this server. You can still attach
                      existing library items.
                    </p>
                  ) : null}

                  {attachedMedia.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border bg-secondary/20 px-4 py-3 text-xs text-muted-foreground">
                      No media attached yet. Upload an image above or select from the Media
                      library.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {attachedMedia.map((media) => {
                        const isVideo = media.mimeType.startsWith("video/");
                        return (
                          <div
                            key={media.id}
                            className="flex flex-col overflow-hidden rounded-xl border border-border bg-secondary/40"
                          >
                            {isVideo ? (
                              <div className="aspect-square w-full overflow-hidden bg-secondary/50">
                                <video
                                  src={media.fileUrl}
                                  controls
                                  muted
                                  preload="metadata"
                                  aria-label={media.name}
                                  className="size-full object-cover"
                                />
                              </div>
                            ) : (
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
                            )}
                            <div className="flex flex-col gap-1 border-t border-border bg-card p-2">
                              <p className="truncate text-[10px] font-medium text-foreground">
                                {media.name}
                              </p>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Remove ${media.name}`}
                                onClick={() => removeMedia(media.id)}
                                className="h-6 justify-center gap-1 px-1.5 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="size-3" aria-hidden />
                                Remove
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* 4. Platform versions */}
                {selectedAccountIds.length > 0 && activeAccount && activeConstraint && activeValidation ? (
                  <section
                    aria-label="Platform versions"
                    className="space-y-3 rounded-2xl border border-border bg-secondary/20 p-4"
                  >
                    <div className="space-y-0.5">
                      <h3 className="text-xs font-semibold text-foreground">Platform versions</h3>
                      <p className="text-[11px] text-muted-foreground">
                        Adapt captions per platform without changing your original caption or other
                        selected channels.
                      </p>
                    </div>

                    <div
                      role="tablist"
                      aria-label="Selected platforms"
                      className="flex flex-wrap gap-1.5"
                    >
                      {selectedAccountIds.map((accountId) => {
                        const account = accountMap.get(accountId);
                        if (!account) return null;
                        const active = accountId === activeAccount.id;
                        const customized = isPlatformCustomized(targetOverrides, accountId);
                        const summary = getAccountValidationSummary(validationIssues, accountId);
                        return (
                          <button
                            key={accountId}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            id={`platform-tab-${accountId}`}
                            aria-controls={`platform-panel-${accountId}`}
                            onClick={() => setSelectedPlatformId(accountId)}
                            className={cn(
                              "inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                              active
                                ? "border-primary/45 bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:border-[#5EBE97]/45 dark:bg-[#103227] dark:text-[#5EBE97]"
                                : "border-border bg-card/60 text-muted-foreground hover:bg-card hover:text-foreground",
                            )}
                          >
                            <PlatformIcon platform={account.platform} className="size-3.5" />
                            <span className="max-w-[140px] truncate">{account.displayName}</span>
                            {customized ? (
                              <span className="rounded bg-accent px-1.5 py-0.5 text-[9.5px] font-semibold text-accent-foreground dark:bg-[#143d30] dark:text-[#5EBE97]">
                                Custom
                              </span>
                            ) : null}
                            {summary.errors.length > 0 ? (
                              <AlertTriangle
                                className="size-3 shrink-0 text-destructive"
                                aria-label="Validation error"
                              />
                            ) : summary.warnings.length > 0 ? (
                              <AlertTriangle
                                className="size-3 shrink-0 text-warning"
                                aria-label="Validation warning"
                              />
                            ) : (
                              <Check
                                className="size-3 shrink-0 text-success"
                                aria-label="Valid"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div
                      role="tabpanel"
                      id={`platform-panel-${activeAccount.id}`}
                      aria-labelledby={`platform-tab-${activeAccount.id}`}
                      className="grid gap-2.5 rounded-xl border border-border bg-card p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <PlatformIcon
                            platform={activeAccount.platform}
                            className="size-3.5 text-foreground"
                          />
                          <Label
                            htmlFor={`post-override-${activeAccount.id}`}
                            className="text-xs font-semibold"
                          >
                            {activeAccount.displayName}
                          </Label>
                          {formatAccountHandle(activeAccount.platform, activeAccount.handle) ? (
                            <span className="text-[11px] text-muted-foreground">
                              {formatAccountHandle(activeAccount.platform, activeAccount.handle)}
                            </span>
                          ) : null}
                          <Badge
                            variant={activeIsCustomized ? "default" : "outline"}
                            className="text-[10px]"
                          >
                            {activeIsCustomized ? "Custom version" : "Using original caption"}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-2">
                          {activeIsCustomized ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                setTargetOverrides((prev) =>
                                  resetPlatformCaptionOverride(prev, activeAccount.id),
                                )
                              }
                            >
                              <RotateCcw className="size-3" aria-hidden />
                              Reset to original
                            </Button>
                          ) : null}
                          <span
                            className={cn(
                              "text-[11px] tabular-nums",
                              activeEffectiveCaption.length > activeConstraint.maxCaptionLength
                                ? "font-semibold text-destructive"
                                : "text-muted-foreground",
                            )}
                          >
                            {activeEffectiveCaption.length.toLocaleString()} /{" "}
                            {activeConstraint.maxCaptionLength.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <Textarea
                        id={`post-override-${activeAccount.id}`}
                        value={activeEditorValue}
                        maxLength={POST_TARGET_OVERRIDE_MAX}
                        aria-invalid={activeValidation.errors.length > 0}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setTargetOverrides((prev) =>
                            setPlatformCaptionOverride(prev, activeAccount.id, nextVal),
                          );
                        }}
                        placeholder={`Customize caption for ${PLATFORM_META[activeAccount.platform].shortLabel}`}
                        rows={3}
                      />

                      <p className="text-[11px] text-muted-foreground">
                        {activeIsCustomized && activeEditorValue.trim().length === 0
                          ? "Empty override falls back to the original caption. "
                          : null}
                        {activeConstraint.captionLimitNote}.
                      </p>

                      {activeValidation.errors.length > 0 ||
                      activeValidation.warnings.length > 0 ? (
                        <ul className="space-y-1.5 pt-0.5">
                          {[...activeValidation.errors, ...activeValidation.warnings].map(
                            (issue) => (
                              <li
                                key={`${issue.socialAccountId}-${issue.code}`}
                                role={issue.severity === "error" ? "alert" : "note"}
                                className={cn(
                                  "flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] leading-snug",
                                  issue.severity === "error"
                                    ? "border-destructive/25 bg-destructive/10 font-medium text-destructive"
                                    : "border-warning/25 bg-warning/10 text-warning",
                                )}
                              >
                                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                                <span>{issue.message}</span>
                              </li>
                            ),
                          )}
                        </ul>
                      ) : null}
                    </div>
                  </section>
                ) : null}

                {/* 5. Optional details */}
                <section aria-label="Optional details" className="grid gap-4 sm:grid-cols-2">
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
                      placeholder="Short internal label"
                    />
                  </div>

                  <div className="grid gap-1.5">
                    <Label htmlFor="post-planned-for" className="inline-flex items-center gap-1.5">
                      <CalendarDays className="size-3.5 text-muted-foreground" aria-hidden />
                      Planned date &amp; time (optional)
                    </Label>
                    <div className="flex items-center gap-1.5">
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
                    <p className="text-[11px] text-muted-foreground">
                      Editorial planning date only — does not auto-publish.
                    </p>
                  </div>
                </section>
              </div>

              {/* Right pane: Live Preview */}
              <div
                className={cn(
                  "h-full space-y-4 overflow-y-auto bg-secondary/20 px-5 py-5 sm:px-6",
                  mobilePane === "write" ? "hidden lg:block" : "block",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">Live preview</h3>
                    <p className="text-[11px] text-muted-foreground">
                      Approximate preview — actual display may vary.
                    </p>
                  </div>

                  {selectedAccountIds.length > 1 ? (
                    <div
                      role="group"
                      aria-label="Preview filter"
                      className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1"
                    >
                      <button
                        type="button"
                        aria-pressed={previewScope === "all"}
                        onClick={() => setPreviewScope("all")}
                        className={cn(
                          "cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium transition-colors",
                          previewScope === "all"
                            ? "bg-accent text-accent-foreground dark:bg-[#103227] dark:text-[#5EBE97]"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        All ({selectedAccountIds.length})
                      </button>
                      {selectedAccountIds.map((accountId) => {
                        const account = accountMap.get(accountId);
                        if (!account) return null;
                        const active = previewScope === "active" && activeAccountId === accountId;
                        return (
                          <button
                            key={accountId}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSelectedPlatformId(accountId);
                              setPreviewScope("active");
                            }}
                            aria-label={`Preview ${account.displayName}`}
                            className={cn(
                              "inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors",
                              active
                                ? "bg-accent text-accent-foreground dark:bg-[#103227] dark:text-[#5EBE97]"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <PlatformIcon platform={account.platform} className="size-3" />
                            <span className="max-w-[80px] truncate">{account.displayName}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {selectedAccountIds.length === 0 ? (
                  <GeneralDraftPreviewCard
                    title={title}
                    content={content}
                    media={attachedMedia}
                    onPreviewMedia={setPreviewItem}
                  />
                ) : (
                  <div className="space-y-4">
                    {previewAccountIds.map((accountId) => {
                      const account = accountMap.get(accountId);
                      if (!account) return null;
                      const customized = isPlatformCustomized(targetOverrides, accountId);
                      const effectiveCaption = getEffectiveTargetCaption(
                        content,
                        customized ? targetOverrides[accountId] : null,
                      );
                      const summary = getAccountValidationSummary(validationIssues, accountId);
                      return (
                        <PlatformPreviewCard
                          key={accountId}
                          account={account}
                          caption={effectiveCaption}
                          isCustomized={customized}
                          media={attachedMedia}
                          issues={[...summary.errors, ...summary.warnings]}
                          onPreviewMedia={setPreviewItem}
                          title={title}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="flex-col gap-3 border-t border-border bg-card/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="text-xs">
                {hasBlockingErrors ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-destructive">
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                    {blockingErrors.length}{" "}
                    {blockingErrors.length === 1
                      ? "validation error to fix"
                      : "validation errors to fix"}
                  </span>
                ) : warningCount > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-warning">
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                    {warningCount} {warningCount === 1 ? "advisory warning" : "advisory warnings"}
                  </span>
                ) : resetsApprovalOnSave ? (
                  <span className="text-muted-foreground">Resets to draft on save</span>
                ) : (
                  <span className="text-muted-foreground">Drafts are not published automatically</span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isBusy}
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => void handlePersist("draft")}
                >
                  {busyAction === "draft"
                    ? "Saving…"
                    : resetsApprovalOnSave
                      ? "Save & reset to draft"
                      : "Save draft"}
                </Button>
                <Button type="submit" disabled={isBusy}>
                  {busyAction === "submit" ? "Submitting…" : "Submit for approval"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <MediaPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        mediaItems={pickerMediaItems}
        selectedIds={selectedMediaIds}
        onConfirm={setSelectedMediaIds}
        canUpload={canUploadMedia}
        storageConfigured={mediaStorageConfigured}
        onMediaUploaded={handleInlineMediaUploaded}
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
