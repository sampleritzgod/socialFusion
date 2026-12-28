"use client";

import { useMemo, useRef, useState } from "react";
import { Image as ImageIcon, Search, X } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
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
import { cn } from "@/lib/utils";
import { MediaCard } from "@/features/media/media-card";
import { MediaPreviewDialog } from "@/features/media/media-preview-dialog";
import { MediaUploadZone } from "@/features/media/media-upload-zone";
import type { AllowedImageMimeType, MediaItemDTO } from "@/schemas/media";
import { POST_MAX_MEDIA } from "@/schemas/post";

const TYPE_FILTERS: { value: "all" | AllowedImageMimeType; label: string }[] = [
  { value: "all", label: "All" },
  { value: "image/png", label: "PNG" },
  { value: "image/jpeg", label: "JPEG" },
  { value: "image/webp", label: "WebP" },
];

export function MediaPickerDialog({
  open,
  onOpenChange,
  mediaItems,
  selectedIds,
  onConfirm,
  canUpload = false,
  storageConfigured = false,
  onMediaUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaItems: MediaItemDTO[];
  selectedIds: string[];
  onConfirm: (nextIds: string[]) => void;
  canUpload?: boolean;
  storageConfigured?: boolean;
  onMediaUploaded?: (item: MediaItemDTO) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draftSelection, setDraftSelection] = useState<string[]>(selectedIds);
  const [query, setQuery] = useState("");
  const [mimeFilter, setMimeFilter] = useState<"all" | AllowedImageMimeType>("all");
  const [previewItem, setPreviewItem] = useState<MediaItemDTO | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(draftSelection), [draftSelection]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mediaItems.filter((item) => {
      if (mimeFilter !== "all" && item.mimeType !== mimeFilter) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [mediaItems, query, mimeFilter]);

  function toggleSelect(item: MediaItemDTO) {
    setDraftSelection((prev) => {
      if (prev.includes(item.id)) return prev.filter((id) => id !== item.id);
      if (prev.length >= POST_MAX_MEDIA) return prev;
      return [...prev, item.id];
    });
  }

  function handleUploaded(item: MediaItemDTO) {
    setUploadError(null);
    onMediaUploaded?.(item);
    setDraftSelection((prev) => {
      if (prev.includes(item.id) || prev.length >= POST_MAX_MEDIA) return prev;
      return [...prev, item.id];
    });
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setDraftSelection(selectedIds);
            setUploadError(null);
          }
          onOpenChange(nextOpen);
        }}
      >
        <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-4 overflow-hidden">
          <DialogHeader>
            <DialogTitle>Choose or upload media</DialogTitle>
            <DialogDescription>
              Select up to {POST_MAX_MEDIA} images, or upload a new image right here.
            </DialogDescription>
          </DialogHeader>

          {uploadError ? <FormAlert>{uploadError}</FormAlert> : null}

          {canUpload && storageConfigured ? (
            <MediaUploadZone
              disabled={false}
              fileInputRef={fileInputRef}
              onUploaded={handleUploaded}
              onError={setUploadError}
            />
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by filename…"
                aria-label="Search media"
                className="pr-9 pl-9"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Filter media by type"
                className="inline-flex items-center gap-1 rounded-xl border border-border bg-secondary/50 p-1"
              >
                {TYPE_FILTERS.map((filter) => {
                  const active = mimeFilter === filter.value;
                  return (
                    <button
                      key={filter.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMimeFilter(filter.value)}
                      className={cn(
                        "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                        active
                          ? "bg-card text-foreground shadow-[0_1px_2px_rgba(7,29,22,0.08)] dark:bg-[#103227] dark:text-[#5EBE97]"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {filter.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {draftSelection.length}/{POST_MAX_MEDIA}
              </span>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {mediaItems.length === 0 ? (
              <EmptyState
                icon={ImageIcon}
                title="No media uploaded yet"
                description={
                  canUpload && storageConfigured
                    ? "Upload a JPEG, PNG, or WebP image above to attach it to this post."
                    : "No images have been uploaded for this business yet."
                }
              />
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={Search}
                title="No matching images"
                description="Try clearing your search or format filter."
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setQuery("");
                      setMimeFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((item) => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    canManage={false}
                    selectionMode
                    selected={selectedSet.has(item.id)}
                    onToggleSelect={toggleSelect}
                    onPreview={setPreviewItem}
                  />
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="border-t border-border pt-3">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                onConfirm(draftSelection);
                onOpenChange(false);
              }}
            >
              Attach selected ({draftSelection.length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
