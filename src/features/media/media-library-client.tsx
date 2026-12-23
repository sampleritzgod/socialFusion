"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  CircleAlert,
  Cloud,
  HardDrive,
  Image as ImageIcon,
  Paperclip,
  Search,
  Shield,
  Upload,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { FormAlert } from "@/components/shared/form-alert";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import {
  formatBytes,
  type AllowedImageMimeType,
  type MediaItemDTO,
  type MediaSummaryDTO,
} from "@/schemas/media";
import { MediaCard } from "./media-card";
import { MediaPreviewDialog } from "./media-preview-dialog";
import { MediaUploadZone } from "./media-upload-zone";

const TYPE_FILTERS: { value: "all" | AllowedImageMimeType; label: string }[] = [
  { value: "all", label: "All" },
  { value: "image/png", label: "PNG" },
  { value: "image/jpeg", label: "JPEG" },
  { value: "image/webp", label: "WebP" },
];

export type MediaStorageStatus = {
  configured: boolean;
  provider: "cloudinary" | "local" | null;
  errorMessage: string | null;
};

export function MediaLibraryClient({
  initialItems,
  initialSummary,
  canUpload,
  canManage,
  roleLabel,
  storageStatus,
}: {
  initialItems: MediaItemDTO[];
  initialSummary: MediaSummaryDTO;
  canUpload: boolean;
  canManage: boolean;
  roleLabel: string;
  storageStatus: MediaStorageStatus;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [items, setItems] = useState<MediaItemDTO[]>(initialItems);
  const [searchQuery, setSearchQuery] = useState("");
  const [mimeFilter, setMimeFilter] = useState<"all" | AllowedImageMimeType>("all");

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [previewItem, setPreviewItem] = useState<MediaItemDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaItemDTO | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const summary = useMemo(() => {
    if (items === initialItems) return initialSummary;
    return {
      totalCount: items.length,
      totalBytes: items.reduce((acc, item) => acc + item.bytes, 0),
      attachedCount: items.filter((item) => item.attachedPostCount > 0).length,
    };
  }, [items, initialItems, initialSummary]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (mimeFilter !== "all" && item.mimeType !== mimeFilter) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, searchQuery, mimeFilter]);

  function handleUploaded(item: MediaItemDTO) {
    setErrorMessage(null);
    setSuccessMessage(`Uploaded "${item.name}" (${formatBytes(item.bytes)}).`);
    setItems((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
    router.refresh();
  }

  function handleUploadError(message: string) {
    setSuccessMessage(null);
    setErrorMessage(message);
  }

  function openDeleteDialog(item: MediaItemDTO) {
    setDeleteError(null);
    setDeleteTarget(item);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    if (deleteTarget.attachedPostCount > 0) {
      setDeleteError(
        `This image is attached to ${deleteTarget.attachedPostCount} ${deleteTarget.attachedPostCount === 1 ? "post" : "posts"} and cannot be deleted. Remove it from all posts first.`,
      );
      return;
    }

    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/media/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setDeleteError(payload.error ?? "Could not delete this image. Please try again.");
        return;
      }

      const removedName = deleteTarget.name;
      setItems((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      if (previewItem?.id === deleteTarget.id) {
        setPreviewItem(null);
      }
      setDeleteTarget(null);
      setErrorMessage(null);
      setSuccessMessage(`Deleted "${removedName}" from this workspace.`);
      router.refresh();
    } catch {
      setDeleteError("Network error while deleting media. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  const hasFilters = searchQuery.trim().length > 0 || mimeFilter !== "all";

  return (
    <>
      <div className="sf-enter">
        <PageHeader
          title="Media Library"
          description="Upload, preview, and organize verified images for your active workspace."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {storageStatus.provider === "cloudinary" ? (
                <Badge variant="success" className="gap-1.5 py-1 text-xs">
                  <Cloud className="size-3.5" aria-hidden />
                  Cloudinary
                </Badge>
              ) : storageStatus.provider === "local" ? (
                <Badge variant="muted" className="gap-1.5 py-1 text-xs">
                  <HardDrive className="size-3.5" aria-hidden />
                  Local dev storage
                </Badge>
              ) : (
                <Badge variant="warning" className="gap-1.5 py-1 text-xs">
                  <CircleAlert className="size-3.5" aria-hidden />
                  Storage unconfigured
                </Badge>
              )}

              {canUpload ? (
                <Button
                  type="button"
                  disabled={!storageStatus.configured}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="size-4" aria-hidden />
                  Upload image
                </Button>
              ) : (
                <Badge variant="muted" className="gap-1.5 py-1 text-xs capitalize">
                  <Shield className="size-3.5" aria-hidden />
                  Read-only ({roleLabel})
                </Badge>
              )}
            </div>
          }
        />
      </div>

      {!storageStatus.configured && storageStatus.errorMessage ? (
        <div className="sf-enter sf-delay-1 mb-5">
          <FormAlert>{storageStatus.errorMessage}</FormAlert>
        </div>
      ) : null}

      {errorMessage ? (
        <div className="sf-enter sf-delay-1 mb-5 flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <FormAlert>{errorMessage}</FormAlert>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 shrink-0"
            aria-label="Dismiss error"
            onClick={() => setErrorMessage(null)}
          >
            <X className="size-4" />
          </Button>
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
      <section aria-label="Media summary" className="sf-enter sf-delay-1 mb-6 grid gap-4 sm:grid-cols-3">
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Total assets</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {summary.totalCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">JPEG, PNG, and WebP images</p>
        </div>
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Storage used</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {formatBytes(summary.totalBytes)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">10 MB max per image</p>
        </div>
        <div className="sf-card-surface rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Attached to posts</p>
          <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular-nums">
            {summary.attachedCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Protected from accidental deletion</p>
        </div>
      </section>

      {canUpload ? (
        <section aria-label="Upload media" className="sf-enter sf-delay-2 mb-6">
          <MediaUploadZone
            disabled={!storageStatus.configured}
            fileInputRef={fileInputRef}
            onUploaded={handleUploaded}
            onError={handleUploadError}
          />
        </section>
      ) : null}

      {/* Search & type filters */}
      <section
        aria-label="Filter media"
        className="sf-enter sf-delay-2 mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by filename…"
            aria-label="Search media by filename"
            className="pr-9 pl-9"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter by image type"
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
                    "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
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
          <span className="text-xs text-muted-foreground tabular-nums">
            {filteredItems.length} {filteredItems.length === 1 ? "item" : "items"}
          </span>
        </div>
      </section>

      {/* Media grid or empty states */}
      {items.length === 0 ? (
        <div className="sf-enter sf-delay-3">
          <EmptyState
            icon={ImageIcon}
            title="No media uploaded yet"
            description={
              canUpload
                ? "Upload a JPEG, PNG, or WebP image (up to 10 MB) to start building your workspace library."
                : "No images have been uploaded to this workspace yet. Ask an Owner, Admin, or Editor to upload media."
            }
            action={
              canUpload && storageStatus.configured ? (
                <Button type="button" onClick={() => fileInputRef.current?.click()}>
                  <Upload className="size-4" aria-hidden />
                  Upload first image
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="sf-enter sf-delay-3">
          <EmptyState
            icon={Search}
            title="No matching images"
            description={
              hasFilters
                ? "No media files match your current search or format filter."
                : "Try adjusting your filters."
            }
            action={
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearchQuery("");
                  setMimeFilter("all");
                }}
              >
                Clear filters
              </Button>
            }
          />
        </div>
      ) : (
        <section
          aria-label="Workspace media grid"
          className="sf-enter sf-delay-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {filteredItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              canManage={canManage}
              onPreview={setPreviewItem}
              onRequestDelete={openDeleteDialog}
            />
          ))}
        </section>
      )}

      <MediaPreviewDialog
        item={previewItem}
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
        canManage={canManage}
        onRequestDelete={openDeleteDialog}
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
            <DialogTitle>
              {deleteTarget && deleteTarget.attachedPostCount > 0
                ? "Cannot delete image in use"
                : `Delete "${deleteTarget?.name ?? "image"}"?`}
            </DialogTitle>
            <DialogDescription>
              {deleteTarget && deleteTarget.attachedPostCount > 0 ? (
                <span className="inline-flex items-start gap-1.5">
                  <Paperclip className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                  <span>
                    This image is currently attached to {deleteTarget.attachedPostCount}{" "}
                    {deleteTarget.attachedPostCount === 1 ? "post" : "posts"}. Remove it from those
                    posts before deleting to preserve content integrity.
                  </span>
                </span>
              ) : (
                "This permanently removes the image record and stored file from your workspace. This action cannot be undone."
              )}
            </DialogDescription>
          </DialogHeader>

          {deleteError ? <FormAlert>{deleteError}</FormAlert> : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={deleting}>
                {deleteTarget && deleteTarget.attachedPostCount > 0 ? "Close" : "Cancel"}
              </Button>
            </DialogClose>
            {deleteTarget && deleteTarget.attachedPostCount === 0 ? (
              <Button
                type="button"
                variant="destructive"
                disabled={deleting}
                onClick={confirmDelete}
              >
                {deleting ? "Deleting…" : "Delete image"}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
