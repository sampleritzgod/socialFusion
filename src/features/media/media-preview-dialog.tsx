"use client";

import { Crop, Download, Paperclip, Trash2 } from "lucide-react";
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
import { formatBytes, formatMimeLabel, type MediaItemDTO } from "@/schemas/media";
import { formatAspectPresetLabel } from "@/schemas/media-adaptation";

export function MediaPreviewDialog({
  item,
  open,
  onOpenChange,
  canManage,
  canAdapt = false,
  onRequestAdapt,
  onRequestDelete,
}: {
  item: MediaItemDTO | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  canAdapt?: boolean;
  onRequestAdapt?: (item: MediaItemDTO) => void;
  onRequestDelete: (item: MediaItemDTO) => void;
}) {
  if (!item) return null;

  const isInUse = item.attachedPostCount > 0;
  const presetLabel = formatAspectPresetLabel(item.aspectPreset);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl gap-5">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">{item.name}</DialogTitle>
          <DialogDescription>
            Image details and preview for your business.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_240px]">
          <div className="flex max-h-[60vh] min-h-[220px] items-center justify-center overflow-hidden rounded-xl border border-border bg-secondary/45 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.fileUrl}
              alt={item.name}
              className="max-h-[56vh] w-auto max-w-full rounded-lg object-contain"
            />
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{formatMimeLabel(item.mimeType)}</Badge>
              {presetLabel ? (
                <Badge variant="secondary">Adapted · {presetLabel}</Badge>
              ) : null}
              <Badge variant={item.storageProvider === "cloudinary" ? "success" : "muted"}>
                {item.storageProvider === "cloudinary" ? "Cloudinary" : "Local dev storage"}
              </Badge>
              {isInUse ? (
                <Badge variant="default" className="gap-1">
                  <Paperclip className="size-3" aria-hidden />
                  {item.attachedPostCount} {item.attachedPostCount === 1 ? "post" : "posts"}
                </Badge>
              ) : null}
            </div>

            <dl className="grid gap-2.5 rounded-xl border border-border bg-secondary/30 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Type</dt>
                <dd className="font-mono text-[11px] text-foreground">{item.mimeType}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Size</dt>
                <dd className="font-medium text-foreground tabular-nums">{formatBytes(item.bytes)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Dimensions</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {item.width && item.height ? `${item.width} × ${item.height} px` : "—"}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">Uploaded</dt>
                <dd className="font-medium text-foreground tabular-nums">{item.createdAtLabel}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">Uploaded by</dt>
                <dd className="truncate font-medium text-foreground">{item.uploadedByLabel}</dd>
              </div>
            </dl>
          </div>
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div>
            {canManage ? (
              <Button
                type="button"
                variant="outline"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => onRequestDelete(item)}
              >
                <Trash2 className="size-4" aria-hidden />
                {isInUse ? "Delete (blocked)" : "Delete image"}
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canAdapt && onRequestAdapt ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onOpenChange(false);
                  onRequestAdapt(item);
                }}
              >
                <Crop className="size-4" aria-hidden />
                Adapt image
              </Button>
            ) : null}
            <Button asChild variant="secondary">
              <a href={`${item.fileUrl}?download=1`} download={item.name}>
                <Download className="size-4" aria-hidden />
                Download
              </a>
            </Button>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
