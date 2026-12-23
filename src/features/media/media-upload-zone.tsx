"use client";

import { useRef, useState, type DragEvent } from "react";
import { UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  formatBytes,
  MAX_MEDIA_BYTES,
  type MediaItemDTO,
} from "@/schemas/media";

const ACCEPT_ATTR = ALLOWED_IMAGE_MIME_TYPES.join(",");

function validateFileClientSide(file: File): string | null {
  const lowerName = file.name.toLowerCase();
  if (file.type === "image/svg+xml" || lowerName.endsWith(".svg") || lowerName.endsWith(".svgz")) {
    return "SVG uploads are not supported. Upload a JPEG, PNG, or WebP image.";
  }
  if (file.type && !ALLOWED_IMAGE_MIME_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
    return "Unsupported file type. Only JPEG, PNG, and WebP images are allowed.";
  }
  if (file.size === 0) {
    return "The selected file is empty.";
  }
  if (file.size > MAX_MEDIA_BYTES) {
    return `Image exceeds the 10 MB limit (${formatBytes(file.size)} selected).`;
  }
  return null;
}

export function MediaUploadZone({
  disabled,
  fileInputRef,
  onUploaded,
  onError,
}: {
  disabled: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onUploaded: (item: MediaItemDTO) => void;
  onError: (message: string) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const dragDepth = useRef(0);

  function uploadFile(file: File) {
    const clientError = validateFileClientSide(file);
    if (clientError) {
      onError(clientError);
      return;
    }

    setUploading(true);
    setProgress(0);
    setActiveFileName(file.name);

    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/media", true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        setProgress(pct);
      }
    };

    xhr.onload = () => {
      setUploading(false);
      setActiveFileName(null);
      setProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      let payload: { item?: MediaItemDTO; error?: string } = {};
      try {
        payload = JSON.parse(xhr.responseText) as { item?: MediaItemDTO; error?: string };
      } catch {
        // Ignore invalid JSON and fall back to status message.
      }

      if (xhr.status >= 200 && xhr.status < 300 && payload.item) {
        onUploaded(payload.item);
        return;
      }
      onError(payload.error ?? "Upload failed. Please verify the file and try again.");
    };

    xhr.onerror = () => {
      setUploading(false);
      setActiveFileName(null);
      setProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      onError("Network error during upload. Please try again.");
    };

    xhr.send(formData);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (disabled || uploading) return;
    const file = event.dataTransfer.files?.[0];
    if (file) uploadFile(file);
  }

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepth.current += 1;
        if (!disabled && !uploading) setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={handleDrop}
      className={cn(
        "sf-card-surface rounded-2xl border border-dashed px-5 py-6 transition-[border-color,background-color] duration-150",
        dragging
          ? "border-primary bg-accent/60 dark:border-[#5EBE97] dark:bg-[#103227]/60"
          : "border-border bg-card",
        (disabled || uploading) && "opacity-90",
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT_ATTR}
        aria-label="Upload image file"
        className="sr-only"
        disabled={disabled || uploading}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) uploadFile(file);
        }}
      />

      <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
        <div className="flex flex-col items-center gap-3 sm:flex-row">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground ring-1 ring-inset ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25">
            <UploadCloud className="size-5" aria-hidden />
          </span>
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-foreground">
              {uploading && activeFileName
                ? `Uploading ${activeFileName}…`
                : dragging
                  ? "Drop image to upload"
                  : "Drag and drop an image here"}
            </p>
            <p className="text-xs text-muted-foreground">
              JPEG, PNG, or WebP up to 10 MB. SVG uploads are not supported.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={disabled || uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? `Uploading ${progress}%` : "Choose file"}
        </Button>
      </div>

      {uploading ? (
        <div className="mt-4 space-y-1.5">
          <div
            role="progressbar"
            aria-label="Upload progress"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-150 dark:bg-[#5EBE97]"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-right text-[11px] font-medium text-muted-foreground tabular-nums">
            {progress}%
          </p>
        </div>
      ) : null}
    </div>
  );
}
