import type { CropRegion } from "@/schemas/media-adaptation";

export const INSTAGRAM_MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MiB official Meta limit
export const INSTAGRAM_MIN_ASPECT_RATIO = 0.795; // 4:5 portrait with rounding tolerance
export const INSTAGRAM_MAX_ASPECT_RATIO = 1.915; // 1.91:1 landscape with rounding tolerance
export const INSTAGRAM_FEED_PORTRAIT_RATIO = 4 / 5; // 0.8
export const INSTAGRAM_FEED_WIDE_RATIO = 1.91;

export type InstagramFeedAspectPreset = "original" | "portrait" | "wide";

export type InstagramImageAdaptationStatus =
  | "original_accepted"
  | "auto_adapted"
  | "jpeg_optimized";

export type InstagramImageAdaptationAnalysis = {
  status: InstagramImageAdaptationStatus;
  statusLabel: string;
  statusDetail: string;
  needsAspectCrop: boolean;
  needsJpegOptimization: boolean;
  needsDerivative: boolean;
  dimensionsUnknown: boolean;
  targetPreset: InstagramFeedAspectPreset;
  targetRatioLabel: string;
  sourceRatio: number | null;
  targetRatio: number | null;
  cropAxis: "vertical" | "horizontal" | "none";
  cropRegion: CropRegion | null;
};

function clamp01(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

/**
 * Computes a deterministic center crop (or offset crop when `offsetX`/`offsetY`
 * are supplied in `[0, 1]`) so any image outside Instagram's 4:5–1.91:1 feed
 * range fits strictly within bounds without stretching or distorting pixels.
 */
export function computeInstagramFeedCropRegion(input: {
  sourceWidth: number;
  sourceHeight: number;
  offsetX?: number;
  offsetY?: number;
}): {
  targetPreset: InstagramFeedAspectPreset;
  targetRatio: number | null;
  targetRatioLabel: string;
  needsAspectCrop: boolean;
  cropAxis: "vertical" | "horizontal" | "none";
  cropRegion: CropRegion;
} {
  const srcW = Math.max(1, Math.round(input.sourceWidth));
  const srcH = Math.max(1, Math.round(input.sourceHeight));
  const offsetX = clamp01(input.offsetX);
  const offsetY = clamp01(input.offsetY);
  const sourceRatio = srcW / srcH;

  if (sourceRatio < INSTAGRAM_MIN_ASPECT_RATIO) {
    // Too tall (e.g. 9:16): trim top/bottom to 4:5 portrait.
    // Floor height so width / height >= 0.8 without rounding below 0.795.
    const width = srcW;
    const height = Math.max(1, Math.min(srcH, Math.floor(srcW / INSTAGRAM_FEED_PORTRAIT_RATIO)));
    const maxTop = Math.max(0, srcH - height);
    return {
      targetPreset: "portrait",
      targetRatio: INSTAGRAM_FEED_PORTRAIT_RATIO,
      targetRatioLabel: "4:5",
      needsAspectCrop: true,
      cropAxis: "vertical",
      cropRegion: {
        left: 0,
        top: Math.round(maxTop * offsetY),
        width,
        height,
      },
    };
  }

  if (sourceRatio > INSTAGRAM_MAX_ASPECT_RATIO) {
    // Too wide (e.g. panoramic): trim left/right to 1.91:1 landscape.
    // Floor width so width / height <= 1.91 without rounding above 1.915.
    const height = srcH;
    const width = Math.max(1, Math.min(srcW, Math.floor(srcH * INSTAGRAM_FEED_WIDE_RATIO)));
    const maxLeft = Math.max(0, srcW - width);
    return {
      targetPreset: "wide",
      targetRatio: INSTAGRAM_FEED_WIDE_RATIO,
      targetRatioLabel: "1.91:1",
      needsAspectCrop: true,
      cropAxis: "horizontal",
      cropRegion: {
        left: Math.round(maxLeft * offsetX),
        top: 0,
        width,
        height,
      },
    };
  }

  return {
    targetPreset: "original",
    targetRatio: null,
    targetRatioLabel: "Original",
    needsAspectCrop: false,
    cropAxis: "none",
    cropRegion: {
      left: 0,
      top: 0,
      width: srcW,
      height: srcH,
    },
  };
}

/**
 * Pure, isomorphic analysis helper shared by the Composer preview UI,
 * publishing validation, and Sharp image preparation pipeline.
 */
export function analyzeInstagramImageForFeed(input: {
  width?: number | null;
  height?: number | null;
  mimeType: string;
  bytes?: number | null;
  maxBytes?: number;
  offsetX?: number;
  offsetY?: number;
}): InstagramImageAdaptationAnalysis {
  const maxBytes = input.maxBytes ?? INSTAGRAM_MAX_IMAGE_BYTES;
  const hasWidth = typeof input.width === "number" && Number.isFinite(input.width) && input.width > 0;
  const hasHeight =
    typeof input.height === "number" && Number.isFinite(input.height) && input.height > 0;
  const dimensionsUnknown = !(hasWidth && hasHeight);
  const needsJpegOptimization =
    input.mimeType.toLowerCase() !== "image/jpeg" ||
    (typeof input.bytes === "number" && Number.isFinite(input.bytes) && input.bytes > maxBytes);

  const crop = dimensionsUnknown
    ? null
    : computeInstagramFeedCropRegion({
        sourceWidth: input.width as number,
        sourceHeight: input.height as number,
        offsetX: input.offsetX,
        offsetY: input.offsetY,
      });

  const needsAspectCrop = crop ? crop.needsAspectCrop : false;
  const sourceRatio = dimensionsUnknown ? null : (input.width as number) / (input.height as number);

  if (needsAspectCrop && crop) {
    const orientationText =
      crop.targetPreset === "portrait" ? "4:5 portrait" : "1.91:1 landscape";
    const jpegNote = needsJpegOptimization
      ? " and optimized to JPEG"
      : "";
    return {
      status: "auto_adapted",
      statusLabel: "Automatically adapted for Instagram",
      statusDetail: `Centered ${orientationText} crop${jpegNote} on publish. Original image stays unchanged.`,
      needsAspectCrop: true,
      needsJpegOptimization,
      needsDerivative: true,
      dimensionsUnknown: false,
      targetPreset: crop.targetPreset,
      targetRatioLabel: crop.targetRatioLabel,
      sourceRatio,
      targetRatio: crop.targetRatio,
      cropAxis: crop.cropAxis,
      cropRegion: crop.cropRegion,
    };
  }

  if (needsJpegOptimization) {
    return {
      status: "jpeg_optimized",
      statusLabel: "JPEG optimized for Instagram",
      statusDetail: "Original framing preserved; optimized to JPEG for Instagram on publish.",
      needsAspectCrop: false,
      needsJpegOptimization: true,
      needsDerivative: true,
      dimensionsUnknown,
      targetPreset: "original",
      targetRatioLabel: "Original",
      sourceRatio,
      targetRatio: null,
      cropAxis: "none",
      cropRegion: crop?.cropRegion ?? null,
    };
  }

  return {
    status: "original_accepted",
    statusLabel: "Original format accepted",
    statusDetail: dimensionsUnknown
      ? "Original JPEG ready; dimensions are verified automatically on publish."
      : "Original framing and JPEG format are ready for Instagram.",
    needsAspectCrop: false,
    needsJpegOptimization: false,
    needsDerivative: false,
    dimensionsUnknown,
    targetPreset: "original",
    targetRatioLabel: "Original",
    sourceRatio,
    targetRatio: null,
    cropAxis: "none",
    cropRegion: crop?.cropRegion ?? null,
  };
}
