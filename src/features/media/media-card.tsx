"use client";

import { useState } from "react";
import { Check, Crop, Eye, ImageOff, Paperclip, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatBytes, formatMimeLabel, type MediaItemDTO } from "@/schemas/media";
import { formatAspectPresetLabel } from "@/schemas/media-adaptation";

/**
 * Reusable media card supporting both library browsing and optional selection
 * mode (used inside the Publish Composer media picker).
 */
export function MediaCard({
  item,
  canManage,
  canAdapt = false,
  onPreview,
  onRequestAdapt,
  onRequestDelete,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: {
  item: MediaItemDTO;
  canManage: boolean;
  canAdapt?: boolean;
  onPreview: (item: MediaItemDTO) => void;
  onRequestAdapt?: (item: MediaItemDTO) => void;
  onRequestDelete?: (item: MediaItemDTO) => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (item: MediaItemDTO) => void;
}) {
  const [imgError, setImgError] = useState(false);
  const presetLabel = formatAspectPresetLabel(item.aspectPreset);

  return (
    <Card
      className={cn(
        "group flex h-full flex-col gap-0 overflow-hidden p-0 transition-[border-color,box-shadow] duration-150",
        selected
          ? "border-primary/60 ring-2 ring-primary/20 dark:border-[#5EBE97]/60 dark:ring-[#5EBE97]/25"
          : "hover:border-primary/30 dark:hover:border-[#5EBE97]/30",
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-border bg-secondary/45">
        <button
          type="button"
          onClick={() => (selectionMode && onToggleSelect ? onToggleSelect(item) : onPreview(item))}
          className="block size-full cursor-pointer text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          aria-label={selectionMode ? `Select ${item.name}` : `Preview ${item.name}`}
        >
          {!imgError ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.fileUrl}
              alt={item.name}
              loading="lazy"
              onError={() => setImgError(true)}
              className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
              <ImageOff className="size-6 opacity-70" aria-hidden />
              <span className="text-[11px]">Preview unavailable</span>
            </div>
          )}
        </button>

        <div className="pointer-events-none absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5 pr-10">
          <Badge variant="outline" className="bg-card/90 text-[10px] backdrop-blur-sm">
            {formatMimeLabel(item.mimeType)}
          </Badge>
          {presetLabel ? (
            <Badge variant="secondary" className="bg-card/90 text-[10px] backdrop-blur-sm">
              {presetLabel}
            </Badge>
          ) : null}
          {item.attachedPostCount > 0 ? (
            <Badge variant="default" className="gap-1 bg-card/90 text-[10px] backdrop-blur-sm">
              <Paperclip className="size-2.5" aria-hidden />
              In use ({item.attachedPostCount})
            </Badge>
          ) : null}
        </div>

        {selectionMode ? (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full border transition-colors",
              selected
                ? "border-primary bg-primary text-primary-foreground dark:border-[#5EBE97] dark:bg-[#5EBE97] dark:text-[#071D16]"
                : "border-border bg-card/90 text-transparent backdrop-blur-sm",
            )}
          >
            <Check className="size-3.5" />
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-semibold text-foreground" title={item.name}>
            {item.name}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            {formatBytes(item.bytes)}
            {item.width && item.height ? ` · ${item.width}×${item.height}` : ""}
          </p>
        </div>

        <p className="text-[11px] text-muted-foreground tabular-nums">{item.createdAtLabel}</p>

        <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 flex-1 text-xs"
            onClick={() => onPreview(item)}
          >
            <Eye className="size-3.5" aria-hidden />
            Preview
          </Button>
          {!selectionMode && canAdapt && onRequestAdapt ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 shrink-0 text-xs"
              aria-label={`Adapt ${item.name}`}
              onClick={() => onRequestAdapt(item)}
            >
              <Crop className="size-3.5" aria-hidden />
              Adapt
            </Button>
          ) : null}
          {canManage && onRequestDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              aria-label={`Delete ${item.name}`}
              onClick={() => onRequestDelete(item)}
            >
              <Trash2 className="size-3.5" aria-hidden />
              Delete
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
