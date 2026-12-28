import { z } from "zod";
import { ALLOWED_IMAGE_MIME_TYPES } from "./media";

export const MEDIA_ASPECT_PRESETS = [
  "original",
  "square",
  "portrait",
  "landscape",
  "vertical",
  "wide",
] as const;

export type MediaAspectPreset = (typeof MEDIA_ASPECT_PRESETS)[number];

export type MediaAspectPresetMeta = {
  label: string;
  ratioLabel: string;
  ratio: number | null;
  description: string;
};

export const MEDIA_ASPECT_PRESET_META: Record<MediaAspectPreset, MediaAspectPresetMeta> = {
  original: {
    label: "Original",
    ratioLabel: "Original",
    ratio: null,
    description: "Keep original proportions",
  },
  square: {
    label: "Square",
    ratioLabel: "1:1",
    ratio: 1,
    description: "Equal width and height",
  },
  portrait: {
    label: "Portrait",
    ratioLabel: "4:5",
    ratio: 4 / 5,
    description: "Tall feed frame",
  },
  landscape: {
    label: "Landscape",
    ratioLabel: "16:9",
    ratio: 16 / 9,
    description: "Widescreen horizontal frame",
  },
  vertical: {
    label: "Vertical",
    ratioLabel: "9:16",
    ratio: 9 / 16,
    description: "Full-height vertical frame",
  },
  wide: {
    label: "Wide",
    ratioLabel: "1.91:1",
    ratio: 1.91,
    description: "Wide link and banner frame",
  },
};

export type CropRegion = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export const ADAPT_ZOOM_MIN = 1;
export const ADAPT_ZOOM_MAX = 4;
export const ADAPT_NAME_MAX = 120;

export const cropRectSchema = z.object({
  left: z.number().int().nonnegative(),
  top: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const adaptMediaRequestSchema = z.object({
  preset: z.enum(MEDIA_ASPECT_PRESETS),
  offsetX: z.number().finite().min(0).max(1).optional().default(0.5),
  offsetY: z.number().finite().min(0).max(1).optional().default(0.5),
  zoom: z.number().finite().min(ADAPT_ZOOM_MIN).max(ADAPT_ZOOM_MAX).optional().default(1),
  cropRect: cropRectSchema.optional(),
  outputMimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES).optional(),
  name: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= ADAPT_NAME_MAX, {
      message: `Output name must be ${ADAPT_NAME_MAX} characters or fewer.`,
    }),
});

export type AdaptMediaRequestInput = z.infer<typeof adaptMediaRequestSchema>;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes the maximum inscribed integer crop box for the selected aspect ratio
 * without ever stretching the image, then applies zoom and normalized offsets.
 */
export function computeCropRegion(input: {
  sourceWidth: number;
  sourceHeight: number;
  preset: MediaAspectPreset;
  offsetX?: number;
  offsetY?: number;
  zoom?: number;
}): CropRegion {
  const srcW = Math.max(1, Math.round(input.sourceWidth));
  const srcH = Math.max(1, Math.round(input.sourceHeight));
  const offsetX = clamp(Number.isFinite(input.offsetX) ? (input.offsetX as number) : 0.5, 0, 1);
  const offsetY = clamp(Number.isFinite(input.offsetY) ? (input.offsetY as number) : 0.5, 0, 1);
  const zoom = clamp(
    Number.isFinite(input.zoom) ? (input.zoom as number) : 1,
    ADAPT_ZOOM_MIN,
    ADAPT_ZOOM_MAX,
  );

  const targetRatio = MEDIA_ASPECT_PRESET_META[input.preset].ratio;
  const sourceRatio = srcW / srcH;

  let baseW = srcW;
  let baseH = srcH;
  if (targetRatio !== null) {
    if (sourceRatio > targetRatio) {
      // Source is wider than target frame: trim horizontal edges.
      baseH = srcH;
      baseW = srcH * targetRatio;
    } else if (sourceRatio < targetRatio) {
      // Source is taller than target frame: trim vertical edges.
      baseW = srcW;
      baseH = srcW / targetRatio;
    }
  }

  const width = clamp(Math.round(baseW / zoom), 1, srcW);
  const height = clamp(Math.round(baseH / zoom), 1, srcH);
  const maxLeft = Math.max(0, srcW - width);
  const maxTop = Math.max(0, srcH - height);
  const left = clamp(Math.round(maxLeft * offsetX), 0, maxLeft);
  const top = clamp(Math.round(maxTop * offsetY), 0, maxTop);

  return { left, top, width, height };
}

/**
 * Strictly validates an integer crop region against EXIF-oriented source bounds.
 */
export function validateCropRegion(
  region: CropRegion,
  sourceWidth: number,
  sourceHeight: number,
): { ok: true; region: CropRegion } | { ok: false; message: string } {
  const { left, top, width, height } = region;
  if (
    !Number.isFinite(left) ||
    !Number.isFinite(top) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return { ok: false, message: "Crop coordinates must be valid numbers." };
  }
  if (!Number.isInteger(left) || !Number.isInteger(top) || !Number.isInteger(width) || !Number.isInteger(height)) {
    return { ok: false, message: "Crop coordinates must be whole pixel values." };
  }
  if (width <= 0 || height <= 0) {
    return { ok: false, message: "Crop width and height must be greater than zero." };
  }
  if (left < 0 || top < 0) {
    return { ok: false, message: "Crop position cannot be negative." };
  }
  if (left + width > sourceWidth || top + height > sourceHeight) {
    return {
      ok: false,
      message: `Crop region exceeds image dimensions (${sourceWidth} × ${sourceHeight} px).`,
    };
  }
  return { ok: true, region: { left, top, width, height } };
}

/**
 * Builds a clean filename for an adapted image derivative (e.g. `hero-square.png`).
 */
export function buildAdaptedFilename(
  sourceName: string,
  preset: MediaAspectPreset,
  extension: "jpg" | "png" | "webp",
  customName?: string | null,
): string {
  const trimmedCustom = customName?.trim() ?? "";
  if (trimmedCustom.length > 0) {
    const stripped = trimmedCustom.replace(/\.(jpe?g|png|webp)$/i, "").trim();
    const base = stripped || "adapted-image";
    const maxBase = 160 - (extension.length + 1);
    return `${base.slice(0, maxBase).trim() || "adapted-image"}.${extension}`;
  }

  const strippedSource = sourceName.replace(/\.(jpe?g|png|webp)$/i, "").trim() || "image";
  const suffix = `-${preset}`;
  const maxBase = Math.max(1, 160 - suffix.length - (extension.length + 1));
  return `${strippedSource.slice(0, maxBase).trim() || "image"}${suffix}.${extension}`;
}

export function formatAspectPresetLabel(preset: string | null | undefined): string | null {
  if (!preset) return null;
  if (!(MEDIA_ASPECT_PRESETS as readonly string[]).includes(preset)) return null;
  const meta = MEDIA_ASPECT_PRESET_META[preset as MediaAspectPreset];
  return meta.ratio === null ? meta.label : `${meta.label} ${meta.ratioLabel}`;
}
