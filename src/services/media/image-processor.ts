import "server-only";
import sharp, { type Metadata, type OutputInfo } from "sharp";
import {
  analyzeInstagramImageForFeed,
  computeInstagramFeedCropRegion,
  INSTAGRAM_MAX_ASPECT_RATIO,
  INSTAGRAM_MAX_IMAGE_BYTES,
  INSTAGRAM_MIN_ASPECT_RATIO,
  type InstagramFeedAspectPreset,
} from "@/lib/instagram-media-adaptation";
import { MAX_MEDIA_BYTES, type AllowedImageMimeType } from "@/schemas/media";
import {
  computeCropRegion,
  validateCropRegion,
  type CropRegion,
  type MediaAspectPreset,
} from "@/schemas/media-adaptation";
import { detectImageFormat, type AllowedImageExtension } from "./validation";

export const MAX_ADAPT_INPUT_BYTES = MAX_MEDIA_BYTES;
export const MAX_ADAPT_OUTPUT_BYTES = MAX_MEDIA_BYTES;
export const MAX_ADAPT_INPUT_PIXELS = 40_000_000; // 40 MP memory guard
export const MAX_ADAPT_OUTPUT_DIMENSION = 4096;

export type ImageProcessingErrorCode =
  | "unsupported_format"
  | "corrupt_image"
  | "invalid_crop"
  | "image_too_large"
  | "output_too_large"
  | "processing_failed";

export class ImageProcessingError extends Error {
  readonly code: ImageProcessingErrorCode;

  constructor(code: ImageProcessingErrorCode, message: string) {
    super(message);
    this.name = "ImageProcessingError";
    this.code = code;
  }
}

export type AdaptedImageResult = {
  buffer: Buffer;
  mimeType: AllowedImageMimeType;
  extension: AllowedImageExtension;
  bytes: number;
  width: number;
  height: number;
  cropRegion: CropRegion;
  hasAlpha: boolean;
};

const MIME_EXTENSION: Record<AllowedImageMimeType, AllowedImageExtension> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const SHARP_FORMAT_TO_MIME: Record<string, AllowedImageMimeType | undefined> = {
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/**
 * Processes an image buffer into a new cropped/adapted image using Sharp.
 * - Rejects empty, oversized, spoofed, unsupported, or corrupt buffers.
 * - Auto-applies EXIF orientation before computing/extracting crop bounds.
 * - Never stretches an image to force an aspect ratio.
 * - Preserves alpha transparency for PNG and WebP; flattens cleanly onto white for JPEG.
 * - Applies balanced compression and bounds output dimensions & byte size.
 */
export async function adaptImageBuffer(input: {
  buffer: Buffer;
  preset: MediaAspectPreset;
  offsetX?: number;
  offsetY?: number;
  zoom?: number;
  cropRect?: CropRegion;
  outputMimeType?: AllowedImageMimeType;
}): Promise<AdaptedImageResult> {
  if (!input.buffer || input.buffer.length === 0) {
    throw new ImageProcessingError("corrupt_image", "The source image file is empty.");
  }

  if (input.buffer.length > MAX_ADAPT_INPUT_BYTES) {
    throw new ImageProcessingError(
      "image_too_large",
      "Source image exceeds the 10 MB processing limit.",
    );
  }

  const detected = detectImageFormat(input.buffer);
  if (!detected) {
    throw new ImageProcessingError(
      "unsupported_format",
      "Only JPEG, PNG, and WebP images can be adapted.",
    );
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(input.buffer, {
      limitInputPixels: MAX_ADAPT_INPUT_PIXELS,
      failOn: "error",
    }).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/pixel limit/i.test(msg)) {
      throw new ImageProcessingError(
        "image_too_large",
        "Source image dimensions exceed the safe processing limit (40 MP).",
      );
    }
    throw new ImageProcessingError(
      "corrupt_image",
      "Could not read the source image. The file may be corrupted.",
    );
  }

  const formatMime = metadata.format ? SHARP_FORMAT_TO_MIME[metadata.format] : undefined;
  if (!formatMime) {
    throw new ImageProcessingError(
      "unsupported_format",
      "Unsupported image format. Only JPEG, PNG, and WebP images can be adapted.",
    );
  }

  const rawWidth = metadata.width ?? 0;
  const rawHeight = metadata.height ?? 0;
  if (rawWidth <= 0 || rawHeight <= 0) {
    throw new ImageProcessingError(
      "corrupt_image",
      "Source image does not contain valid dimensions.",
    );
  }

  // EXIF orientations 5..8 rotate the image 90/270 degrees, swapping width and height.
  const swapsAxes =
    typeof metadata.orientation === "number" &&
    metadata.orientation >= 5 &&
    metadata.orientation <= 8;
  const orientedWidth = swapsAxes ? rawHeight : rawWidth;
  const orientedHeight = swapsAxes ? rawWidth : rawHeight;

  const candidateRegion = input.cropRect
    ? input.cropRect
    : computeCropRegion({
        sourceWidth: orientedWidth,
        sourceHeight: orientedHeight,
        preset: input.preset,
        offsetX: input.offsetX,
        offsetY: input.offsetY,
        zoom: input.zoom,
      });

  const validatedCrop = validateCropRegion(candidateRegion, orientedWidth, orientedHeight);
  if (!validatedCrop.ok) {
    throw new ImageProcessingError("invalid_crop", validatedCrop.message);
  }

  const targetMime: AllowedImageMimeType = input.outputMimeType ?? detected.mimeType;
  const targetExtension = MIME_EXTENSION[targetMime];
  const region = validatedCrop.region;

  try {
    let pipeline = sharp(input.buffer, {
      limitInputPixels: MAX_ADAPT_INPUT_PIXELS,
      failOn: "error",
    })
      // Auto-orient pixels from EXIF metadata before extracting crop coordinates.
      .rotate()
      .extract(region);

    if (region.width > MAX_ADAPT_OUTPUT_DIMENSION || region.height > MAX_ADAPT_OUTPUT_DIMENSION) {
      pipeline = pipeline.resize({
        width: MAX_ADAPT_OUTPUT_DIMENSION,
        height: MAX_ADAPT_OUTPUT_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      });
    }

    if (targetMime === "image/jpeg") {
      if (metadata.hasAlpha) {
        pipeline = pipeline.flatten({ background: { r: 255, g: 255, b: 255 } });
      }
      pipeline = pipeline.jpeg({ quality: 85, mozjpeg: true });
    } else if (targetMime === "image/png") {
      pipeline = pipeline.png({ compressionLevel: 8, adaptiveFiltering: true });
    } else {
      pipeline = pipeline.webp({ quality: 85 });
    }

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

    if (!data || data.length === 0) {
      throw new ImageProcessingError(
        "processing_failed",
        "Image processing produced an empty file.",
      );
    }

    if (data.length > MAX_ADAPT_OUTPUT_BYTES) {
      throw new ImageProcessingError(
        "output_too_large",
        "The adapted image exceeds the 10 MB limit. Try a smaller crop or JPEG/WebP format.",
      );
    }

    if (info.width <= 0 || info.height <= 0) {
      throw new ImageProcessingError(
        "processing_failed",
        "Image processing produced invalid dimensions.",
      );
    }

    const verifiedOutputFormat = detectImageFormat(data);
    if (!verifiedOutputFormat || verifiedOutputFormat.mimeType !== targetMime) {
      throw new ImageProcessingError(
        "processing_failed",
        "Generated image did not match the requested output format.",
      );
    }

    return {
      buffer: data,
      mimeType: targetMime,
      extension: targetExtension,
      bytes: data.length,
      width: info.width,
      height: info.height,
      cropRegion: region,
      hasAlpha: Boolean(info.channels === 4 || (metadata.hasAlpha && targetMime !== "image/jpeg")),
    };
  } catch (err) {
    if (err instanceof ImageProcessingError) throw err;
    throw new ImageProcessingError(
      "processing_failed",
      "Could not process this image. Please try another crop or format.",
    );
  }
}

export type PreparedInstagramFeedImage = {
  modified: boolean;
  buffer: Buffer;
  mimeType: "image/jpeg";
  extension: "jpg";
  bytes: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  aspectAdapted: boolean;
  jpegOptimized: boolean;
  targetPreset: InstagramFeedAspectPreset;
  cropRegion: CropRegion;
  qualityUsed: number | null;
};

/**
 * Prepares a source image buffer for Instagram single-image feed publishing:
 * - Validates magic bytes, size, EXIF orientation, and dimensions strictly.
 * - Leaves valid, in-range JPEGs under the byte limit completely untouched.
 * - Automatically applies a deterministic center crop to 4:5 (portrait) or
 *   1.91:1 (landscape) when outside Instagram's supported aspect-ratio range.
 * - Converts PNG/WebP (flattening alpha to white) and optimizes JPEG quality
 *   (with proportional downscaling only if needed) to stay within 8 MB.
 * - Verifies final JPEG magic bytes, byte size, dimensions, and aspect ratio.
 */
export async function prepareInstagramFeedImageBuffer(input: {
  buffer: Buffer;
  offsetX?: number;
  offsetY?: number;
  maxOutputBytes?: number;
}): Promise<PreparedInstagramFeedImage> {
  const maxOutputBytes = input.maxOutputBytes ?? INSTAGRAM_MAX_IMAGE_BYTES;

  if (!input.buffer || input.buffer.length === 0) {
    throw new ImageProcessingError("corrupt_image", "The source image file is empty.");
  }

  if (input.buffer.length > MAX_ADAPT_INPUT_BYTES) {
    throw new ImageProcessingError(
      "image_too_large",
      "Source image exceeds the 10 MB processing limit.",
    );
  }

  const detected = detectImageFormat(input.buffer);
  if (!detected) {
    throw new ImageProcessingError(
      "unsupported_format",
      "Only JPEG, PNG, and WebP images can be prepared for Instagram.",
    );
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(input.buffer, {
      limitInputPixels: MAX_ADAPT_INPUT_PIXELS,
      failOn: "error",
    }).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/pixel limit/i.test(msg)) {
      throw new ImageProcessingError(
        "image_too_large",
        "Source image dimensions exceed the safe processing limit (40 MP).",
      );
    }
    throw new ImageProcessingError(
      "corrupt_image",
      "Could not read the source image. The file may be corrupted.",
    );
  }

  const formatMime = metadata.format ? SHARP_FORMAT_TO_MIME[metadata.format] : undefined;
  if (!formatMime) {
    throw new ImageProcessingError(
      "unsupported_format",
      "Unsupported image format. Only JPEG, PNG, and WebP images can be prepared for Instagram.",
    );
  }

  const rawWidth = metadata.width ?? 0;
  const rawHeight = metadata.height ?? 0;
  if (rawWidth <= 0 || rawHeight <= 0) {
    throw new ImageProcessingError(
      "corrupt_image",
      "Source image does not contain valid dimensions.",
    );
  }

  const swapsAxes =
    typeof metadata.orientation === "number" &&
    metadata.orientation >= 5 &&
    metadata.orientation <= 8;
  const orientedWidth = swapsAxes ? rawHeight : rawWidth;
  const orientedHeight = swapsAxes ? rawWidth : rawHeight;
  const hasExifRotation = typeof metadata.orientation === "number" && metadata.orientation > 1;

  const analysis = analyzeInstagramImageForFeed({
    width: orientedWidth,
    height: orientedHeight,
    mimeType: detected.mimeType,
    bytes: input.buffer.length,
    maxBytes: maxOutputBytes,
    offsetX: input.offsetX,
    offsetY: input.offsetY,
  });

  if (!analysis.needsAspectCrop && !analysis.needsJpegOptimization && !hasExifRotation) {
    return {
      modified: false,
      buffer: input.buffer,
      mimeType: "image/jpeg",
      extension: "jpg",
      bytes: input.buffer.length,
      width: orientedWidth,
      height: orientedHeight,
      originalWidth: orientedWidth,
      originalHeight: orientedHeight,
      aspectAdapted: false,
      jpegOptimized: false,
      targetPreset: "original",
      cropRegion: { left: 0, top: 0, width: orientedWidth, height: orientedHeight },
      qualityUsed: null,
    };
  }

  const crop = computeInstagramFeedCropRegion({
    sourceWidth: orientedWidth,
    sourceHeight: orientedHeight,
    offsetX: input.offsetX,
    offsetY: input.offsetY,
  });

  const validatedCrop = validateCropRegion(crop.cropRegion, orientedWidth, orientedHeight);
  if (!validatedCrop.ok) {
    throw new ImageProcessingError("invalid_crop", validatedCrop.message);
  }

  const region = validatedCrop.region;
  const maxCropEdge = Math.max(region.width, region.height);
  const baseMaxEdge = Math.min(maxCropEdge, MAX_ADAPT_OUTPUT_DIMENSION);

  const attempts: { maxEdge: number; quality: number }[] = [
    { maxEdge: baseMaxEdge, quality: 85 },
    { maxEdge: baseMaxEdge, quality: 78 },
    { maxEdge: baseMaxEdge, quality: 70 },
    { maxEdge: baseMaxEdge, quality: 62 },
    { maxEdge: baseMaxEdge, quality: 54 },
  ];

  if (maxCropEdge > 2048) {
    attempts.push({ maxEdge: 2048, quality: 75 }, { maxEdge: 2048, quality: 62 });
  }
  if (maxCropEdge > 1440) {
    attempts.push({ maxEdge: 1440, quality: 65 });
  }

  try {
    let bestData: Buffer | null = null;
    let bestInfo: OutputInfo | null = null;
    let qualityUsed: number | null = null;

    for (const attempt of attempts) {
      let pipeline = sharp(input.buffer, {
        limitInputPixels: MAX_ADAPT_INPUT_PIXELS,
        failOn: "error",
      })
        .rotate()
        .extract(region);

      if (region.width > attempt.maxEdge || region.height > attempt.maxEdge) {
        pipeline = pipeline.resize({
          width: attempt.maxEdge,
          height: attempt.maxEdge,
          fit: "inside",
          withoutEnlargement: true,
        });
      }

      if (metadata.hasAlpha) {
        pipeline = pipeline.flatten({ background: { r: 255, g: 255, b: 255 } });
      }

      pipeline = pipeline.jpeg({ quality: attempt.quality, mozjpeg: true });

      const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
      bestData = data;
      bestInfo = info;
      qualityUsed = attempt.quality;

      if (data.length <= maxOutputBytes) {
        break;
      }
    }

    if (!bestData || !bestInfo || bestData.length === 0) {
      throw new ImageProcessingError(
        "processing_failed",
        "Image processing produced an empty file for Instagram.",
      );
    }

    if (bestData.length > maxOutputBytes) {
      throw new ImageProcessingError(
        "output_too_large",
        "Adapted image exceeds Instagram's 8 MB maximum file size even after JPEG optimization.",
      );
    }

    if (bestInfo.width <= 0 || bestInfo.height <= 0) {
      throw new ImageProcessingError(
        "processing_failed",
        "Image processing produced invalid dimensions for Instagram.",
      );
    }

    const verifiedOutputFormat = detectImageFormat(bestData);
    if (!verifiedOutputFormat || verifiedOutputFormat.mimeType !== "image/jpeg") {
      throw new ImageProcessingError(
        "processing_failed",
        "Generated image did not match the required JPEG format for Instagram.",
      );
    }

    const finalRatio = bestInfo.width / bestInfo.height;
    if (finalRatio < INSTAGRAM_MIN_ASPECT_RATIO || finalRatio > INSTAGRAM_MAX_ASPECT_RATIO) {
      throw new ImageProcessingError(
        "invalid_crop",
        "Adapted image dimensions could not meet Instagram's supported aspect-ratio range (4:5 to 1.91:1).",
      );
    }

    return {
      modified: true,
      buffer: bestData,
      mimeType: "image/jpeg",
      extension: "jpg",
      bytes: bestData.length,
      width: bestInfo.width,
      height: bestInfo.height,
      originalWidth: orientedWidth,
      originalHeight: orientedHeight,
      aspectAdapted: crop.needsAspectCrop,
      jpegOptimized: true,
      targetPreset: crop.targetPreset,
      cropRegion: region,
      qualityUsed,
    };
  } catch (err) {
    if (err instanceof ImageProcessingError) throw err;
    throw new ImageProcessingError(
      "processing_failed",
      "Could not process this image for Instagram. Please try a different image.",
    );
  }
}
