"use client";

import { AlertTriangle, ArrowRight, FileText, Image as ImageIcon, Video } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { formatAccountHandle, PLATFORM_META } from "@/config/platforms";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import { analyzeInstagramImageForFeed } from "@/lib/instagram-media-adaptation";
import {
  PLATFORM_CONSTRAINTS,
  type PlatformValidationIssue,
} from "@/lib/platform-validation";
import { cn } from "@/lib/utils";
import type { MediaItemDTO } from "@/schemas/media";
import type { EligibleSocialAccountDTO } from "@/schemas/post";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function isVideoMedia(media: MediaItemDTO): boolean {
  return media.mimeType.startsWith("video/");
}

function MediaItemView({
  media,
  className,
  onPreviewMedia,
}: {
  media: MediaItemDTO;
  className?: string;
  onPreviewMedia?: (item: MediaItemDTO) => void;
}) {
  if (isVideoMedia(media)) {
    return (
      <div className={cn("overflow-hidden bg-secondary/50", className)}>
        <video
          src={media.fileUrl}
          controls
          muted
          preload="metadata"
          aria-label={media.name}
          className="size-full object-cover"
        />
      </div>
    );
  }

  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={media.fileUrl} alt={media.name} className="size-full object-cover" />
  );

  if (!onPreviewMedia) {
    return <div className={cn("overflow-hidden bg-secondary/50", className)}>{image}</div>;
  }

  return (
    <button
      type="button"
      onClick={() => onPreviewMedia(media)}
      aria-label={`Preview ${media.name}`}
      className={cn(
        "block w-full cursor-pointer overflow-hidden bg-secondary/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {image}
    </button>
  );
}

function MediaGrid({
  media,
  maxSlots = 4,
  onPreviewMedia,
}: {
  media: readonly MediaItemDTO[];
  maxSlots?: number;
  onPreviewMedia?: (item: MediaItemDTO) => void;
}) {
  if (media.length === 0) return null;

  const visible = media.slice(0, maxSlots);
  const overflow = media.length - visible.length;

  if (visible.length === 1) {
    return (
      <div className="overflow-hidden rounded-xl border border-border">
        <MediaItemView
          media={visible[0]}
          className="aspect-[16/10]"
          onPreviewMedia={onPreviewMedia}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-1 overflow-hidden rounded-xl border border-border bg-border/40">
      {visible.map((item, idx) => {
        const showOverflow = overflow > 0 && idx === visible.length - 1;
        return (
          <div key={item.id} className="relative aspect-square overflow-hidden">
            <MediaItemView
              media={item}
              className="size-full"
              onPreviewMedia={onPreviewMedia}
            />
            {showOverflow ? (
              <span
                aria-label={`${overflow} more attachments`}
                className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#071D16]/60 text-sm font-semibold text-white"
              >
                +{overflow}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function CaptionText({ caption, className }: { caption: string; className?: string }) {
  if (!caption.trim()) {
    return (
      <p className={cn("text-xs text-muted-foreground italic", className)}>
        Write a caption to preview how your post will read.
      </p>
    );
  }
  return (
    <p
      className={cn(
        "text-[13px] leading-relaxed break-words whitespace-pre-wrap text-foreground",
        className,
      )}
    >
      {caption}
    </p>
  );
}

export function PlatformPreviewCard({
  account,
  caption,
  isCustomized,
  media,
  issues,
  onPreviewMedia,
  title,
}: {
  account: EligibleSocialAccountDTO;
  caption: string;
  isCustomized: boolean;
  media: readonly MediaItemDTO[];
  issues: readonly PlatformValidationIssue[];
  onPreviewMedia?: (item: MediaItemDTO) => void;
  title?: string;
}) {
  const constraint = PLATFORM_CONSTRAINTS[account.platform];
  const handle = formatAccountHandle(account.platform, account.handle);
  const effectiveLength = caption.length;
  const exceedsLimit = effectiveLength > constraint.maxCaptionLength;
  const platformLabel = PLATFORM_META[account.platform].shortLabel;
  const subtitle =
    account.platform === "FACEBOOK"
      ? (account.accountType ?? "Page")
      : account.platform === "LINKEDIN"
        ? (account.accountType ?? "Profile or Page")
        : (handle ?? platformLabel);

  const hasErrors = issues.some((issue) => issue.severity === "error");

  const accountHeader = (
    <div className="flex items-center gap-2.5">
      <Avatar className="size-9 border border-border">
        {account.avatarUrl ? <AvatarImage src={account.avatarUrl} alt={account.displayName} /> : null}
        <AvatarFallback className="text-[11px] font-semibold">
          {getInitials(account.displayName)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold text-foreground">{account.displayName}</p>
        <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );

  return (
    <article
      aria-label={`${platformLabel} preview for ${account.displayName}`}
      className={cn(
        "sf-card-surface flex flex-col overflow-hidden rounded-2xl border bg-card",
        hasErrors ? "border-destructive/50" : "border-border",
      )}
    >
      {/* Card meta bar: platform identity, customization state, character count */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/35 px-4 py-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <span className="flex size-5 items-center justify-center rounded-md bg-accent text-accent-foreground dark:text-[#5EBE97]">
            <PlatformIcon platform={account.platform} className="size-3.5" />
          </span>
          <span>{platformLabel}</span>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={isCustomized ? "default" : "outline"} className="text-[10px]">
            {isCustomized ? "Custom version" : "Original caption"}
          </Badge>
          <span
            className={cn(
              "text-[11px] tabular-nums",
              exceedsLimit ? "font-semibold text-destructive" : "text-muted-foreground",
            )}
          >
            {effectiveLength.toLocaleString()}/{constraint.maxCaptionLength.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Platform-aware layout (no fabricated engagement metrics) */}
      <div className="space-y-3 p-4">
        {account.platform === "INSTAGRAM" ? (
          <>
            {accountHeader}
            {media.length === 0 ? (
              <div className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-secondary/30 px-4 text-center text-xs text-muted-foreground">
                <ImageIcon className="size-5 opacity-60" aria-hidden />
                <span>No media selected. Instagram feed posts require at least one image or video.</span>
              </div>
            ) : media.length === 1 && !isVideoMedia(media[0]) ? (
              (() => {
                const igMedia = media[0];
                const igAnalysis = analyzeInstagramImageForFeed({
                  width: igMedia.width,
                  height: igMedia.height,
                  mimeType: igMedia.mimeType,
                  bytes: igMedia.bytes,
                });
                const badgeVariant =
                  igAnalysis.status === "auto_adapted"
                    ? "warning"
                    : igAnalysis.status === "jpeg_optimized"
                      ? "outline"
                      : "success";
                const frameClass =
                  igAnalysis.targetPreset === "portrait"
                    ? "aspect-[4/5] max-h-80"
                    : igAnalysis.targetPreset === "wide"
                      ? "aspect-[191/100]"
                      : igMedia.width && igMedia.height
                        ? "max-h-80 w-full"
                        : "aspect-square max-h-80";
                const frameStyle =
                  igAnalysis.targetPreset === "original" && igMedia.width && igMedia.height
                    ? { aspectRatio: `${igMedia.width} / ${igMedia.height}` }
                    : undefined;
                const dimensionHint =
                  igMedia.width && igMedia.height
                    ? igAnalysis.needsAspectCrop
                      ? `${igMedia.width}×${igMedia.height} → ${igAnalysis.targetRatioLabel}`
                      : `${igMedia.width}×${igMedia.height}`
                    : null;

                return (
                  <div className="space-y-2">
                    <div
                      className="flex items-center gap-2.5 rounded-xl border border-border bg-secondary/30 px-3 py-2"
                      aria-label="Instagram image adaptation summary"
                    >
                      <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background/70">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={igMedia.fileUrl}
                          alt={`Original ${igMedia.name}`}
                          className="size-full object-contain"
                        />
                      </div>
                      <ArrowRight
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={badgeVariant} className="text-[10px]">
                            {igAnalysis.statusLabel}
                          </Badge>
                          {igAnalysis.needsAspectCrop && igAnalysis.needsJpegOptimization ? (
                            <Badge variant="outline" className="text-[10px]">
                              JPEG optimized for Instagram
                            </Badge>
                          ) : null}
                          {dimensionHint ? (
                            <span className="text-[10px] text-muted-foreground tabular-nums">
                              {dimensionHint}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] leading-snug text-muted-foreground">
                          {igAnalysis.statusDetail}
                        </p>
                      </div>
                    </div>

                    <div
                      className={cn(
                        "relative overflow-hidden rounded-xl border border-border bg-secondary/40",
                        frameClass,
                      )}
                      style={frameStyle}
                    >
                      <MediaItemView
                        media={igMedia}
                        className="size-full [&_img]:object-cover [&_img]:object-center"
                        onPreviewMedia={onPreviewMedia}
                      />
                    </div>
                  </div>
                );
              })()
            ) : media.length === 1 ? (
              <div className="overflow-hidden rounded-xl border border-border">
                <MediaItemView
                  media={media[0]}
                  className="aspect-[4/5] max-h-72"
                  onPreviewMedia={onPreviewMedia}
                />
              </div>
            ) : (
              <MediaGrid media={media} maxSlots={4} onPreviewMedia={onPreviewMedia} />
            )}
            <div className="text-[13px] leading-relaxed break-words text-foreground">
              {caption.trim() ? (
                <p className="whitespace-pre-wrap">
                  <span className="mr-1.5 font-semibold">{handle ?? account.displayName}</span>
                  {caption}
                </p>
              ) : (
                <CaptionText caption="" />
              )}
            </div>
          </>
        ) : account.platform === "YOUTUBE" ? (
          <>
            {media.length > 0 ? (
              <div className="overflow-hidden rounded-xl border border-border">
                <MediaItemView
                  media={media[0]}
                  className="aspect-video"
                  onPreviewMedia={onPreviewMedia}
                />
              </div>
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-secondary/30 px-4 text-center text-xs text-muted-foreground">
                <Video className="size-5 opacity-60" aria-hidden />
                <span>No video attached. YouTube uploads require a video file.</span>
              </div>
            )}
            <div className="space-y-2">
              {title?.trim() ? (
                <p className="text-sm leading-snug font-semibold text-foreground">{title.trim()}</p>
              ) : null}
              {accountHeader}
              <CaptionText caption={caption} className="text-xs text-muted-foreground" />
            </div>
          </>
        ) : account.platform === "X" ? (
          <div className="flex items-start gap-2.5">
            <Avatar className="size-9 shrink-0 border border-border">
              {account.avatarUrl ? (
                <AvatarImage src={account.avatarUrl} alt={account.displayName} />
              ) : null}
              <AvatarFallback className="text-[11px] font-semibold">
                {getInitials(account.displayName)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <span className="truncate text-[13px] font-semibold text-foreground">
                  {account.displayName}
                </span>
                {handle ? (
                  <span className="truncate text-xs text-muted-foreground">{handle}</span>
                ) : null}
              </div>
              <CaptionText caption={caption} />
              <MediaGrid media={media} maxSlots={4} onPreviewMedia={onPreviewMedia} />
            </div>
          </div>
        ) : (
          /* Facebook & LinkedIn */
          <>
            {accountHeader}
            <CaptionText caption={caption} />
            <MediaGrid media={media} maxSlots={4} onPreviewMedia={onPreviewMedia} />
          </>
        )}

        {/* Validation warnings/errors */}
        {issues.length > 0 ? (
          <ul className="space-y-1.5 border-t border-border pt-3">
            {issues.map((issue) => (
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
            ))}
          </ul>
        ) : null}
      </div>

      {/* Honest approximation notice */}
      <div className="border-t border-border bg-secondary/20 px-4 py-2 text-[10.5px] text-muted-foreground">
        Approximate preview — actual display may vary by platform and device.
      </div>
    </article>
  );
}

export function GeneralDraftPreviewCard({
  title,
  content,
  media,
  onPreviewMedia,
}: {
  title: string;
  content: string;
  media: readonly MediaItemDTO[];
  onPreviewMedia?: (item: MediaItemDTO) => void;
}) {
  return (
    <article
      aria-label="Draft preview"
      className="sf-card-surface flex flex-col overflow-hidden rounded-2xl border border-dashed border-border bg-card"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/35 px-4 py-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <FileText className="size-3.5 text-muted-foreground" aria-hidden />
          <span>{title.trim() || "General draft"}</span>
        </div>
        <span className="text-[11px] text-muted-foreground">No account selected</span>
      </div>

      <div className="space-y-3 p-4">
        <CaptionText caption={content} />
        <MediaGrid media={media} maxSlots={4} onPreviewMedia={onPreviewMedia} />
      </div>

      <div className="border-t border-border bg-secondary/20 px-4 py-2 text-[11px] text-muted-foreground">
        Select a connected account to see platform-specific previews.
      </div>
    </article>
  );
}
