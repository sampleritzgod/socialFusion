import "server-only";
import sharp, { type Metadata } from "sharp";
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
