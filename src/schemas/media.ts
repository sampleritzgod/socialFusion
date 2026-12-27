import { z } from "zod";
import type { MediaAspectPreset } from "./media-adaptation";

export const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const mediaIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, "Invalid media ID.");

export const mediaListFilterSchema = z.object({
  q: z.string().trim().max(120, "Search query is too long.").optional(),
  mimeType: z
    .enum(["all", "image/jpeg", "image/png", "image/webp"])
    .optional()
    .default("all"),
});

export type MediaListFilter = z.infer<typeof mediaListFilterSchema>;

export type MediaItemDTO = {
  id: string;
  name: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  /** Always routed through the authenticated, tenant-authorized file endpoint. */
  fileUrl: string;
  storageProvider: "cloudinary" | "local";
  attachedPostCount: number;
  uploadedByLabel: string;
  createdAtIso: string;
  createdAtLabel: string;
  /** Original asset ID when this item is an adapted derivative. */
  sourceMediaId?: string | null;
  /** Aspect-ratio preset used to create this adapted derivative. */
  aspectPreset?: MediaAspectPreset | null;
};

export type MediaSummaryDTO = {
  totalCount: number;
  totalBytes: number;
  attachedCount: number;
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
}

export function formatMimeLabel(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case "image/jpeg":
      return "JPEG";
    case "image/png":
      return "PNG";
    case "image/webp":
      return "WebP";
    default:
      return mimeType.toUpperCase();
  }
}
