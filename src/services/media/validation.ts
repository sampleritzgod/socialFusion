import path from "node:path";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_MEDIA_BYTES,
  type AllowedImageMimeType,
} from "@/schemas/media";

export type AllowedImageExtension = "jpg" | "png" | "webp";

export type MediaValidationErrorCode =
  | "empty_file"
  | "file_too_large"
  | "unsupported_type"
  | "invalid_signature"
  | "extension_mismatch";

export class MediaValidationError extends Error {
  readonly code: MediaValidationErrorCode;

  constructor(code: MediaValidationErrorCode, message: string) {
    super(message);
    this.name = "MediaValidationError";
    this.code = code;
  }
}

export type ValidatedImageUpload = {
  mimeType: AllowedImageMimeType;
  extension: AllowedImageExtension;
  bytes: number;
  width: number | null;
  height: number | null;
  name: string;
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const RIFF_MAGIC = Buffer.from("RIFF", "ascii");
const WEBP_MAGIC = Buffer.from("WEBP", "ascii");

const EXTENSION_MAP: Record<string, AllowedImageMimeType> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const DEFAULT_EXTENSION: Record<AllowedImageMimeType, AllowedImageExtension> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);

/**
 * Inspects file magic bytes to verify the actual binary image format.
 */
export function detectImageFormat(
  buffer: Buffer,
): { mimeType: AllowedImageMimeType; extension: AllowedImageExtension } | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { mimeType: "image/png", extension: "png" };
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).equals(JPEG_SIGNATURE)) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(RIFF_MAGIC) &&
    buffer.subarray(8, 12).equals(WEBP_MAGIC)
  ) {
    return { mimeType: "image/webp", extension: "webp" };
  }
  return null;
}

function parsePngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null;
  const chunkType = buffer.subarray(12, 16).toString("ascii");
  if (chunkType !== "IHDR") return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}

function parseJpegDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    // Skip fill bytes (0xFF padding).
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buffer.length) break;
    const marker = buffer[offset];
    offset += 1;

    // Standalone markers with no length field.
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      continue;
    }
    if (offset + 2 > buffer.length) break;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) break;

    // SOF0 (baseline), SOF1 (extended sequential), SOF2 (progressive).
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (segmentLength < 7) return null;
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      if (width <= 0 || height <= 0) return null;
      return { width, height };
    }
    offset += segmentLength;
  }
  return null;
}

function parseWebpDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 30) return null;
  const chunkType = buffer.subarray(12, 16).toString("ascii");

  if (chunkType === "VP8X") {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    if (width <= 0 || height <= 0) return null;
    return { width, height };
  }

  if (chunkType === "VP8L" && buffer.length >= 25) {
    if (buffer[20] !== 0x2f) return null;
    const b1 = buffer[21];
    const b2 = buffer[22];
    const b3 = buffer[23];
    const b4 = buffer[24];
    const width = 1 + (((b2 & 0x3f) << 8) | b1);
    const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
    if (width <= 0 || height <= 0) return null;
    return { width, height };
  }

  if (chunkType === "VP8 " && buffer.length >= 30) {
    // Check keyframe start code at bytes 23..25.
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    if (width <= 0 || height <= 0) return null;
    return { width, height };
  }

  return null;
}

/**
 * Pure buffer-based image dimension extraction. Returns null safely if unreadable.
 */
export function extractImageDimensions(
  buffer: Buffer,
  mimeType: AllowedImageMimeType,
): { width: number; height: number } | null {
  try {
    if (mimeType === "image/png") return parsePngDimensions(buffer);
    if (mimeType === "image/jpeg") return parseJpegDimensions(buffer);
    if (mimeType === "image/webp") return parseWebpDimensions(buffer);
    return null;
  } catch {
    return null;
  }
}

/**
 * Strips path separators, control characters, quotes, and brackets while
 * keeping a readable display filename (<= 160 characters).
 */
export function sanitizeMediaFilename(rawName: string, fallbackExt: AllowedImageExtension): string {
  const leaf = rawName.split(/[/\\]+/).pop() ?? "";
  const cleaned = leaf
    .replace(/[\u0000-\u001f\u007f<>:"|?*[\]{};`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || cleaned === "." || cleaned === "..") {
    return `image.${fallbackExt}`;
  }

  const ext = path.extname(cleaned);
  const baseRaw = ext ? cleaned.slice(0, -ext.length) : cleaned;
  const normalizedExt = ext.toLowerCase();
  const safeExt =
    normalizedExt === ".jpg" || normalizedExt === ".jpeg" || normalizedExt === ".png" || normalizedExt === ".webp"
      ? normalizedExt
      : `.${fallbackExt}`;

  const safeBase = baseRaw.replace(/^\.+/, "").trim() || "image";
  const maxBaseLength = 160 - safeExt.length;
  const truncatedBase = safeBase.length > maxBaseLength ? safeBase.slice(0, maxBaseLength).trim() : safeBase;

  return `${truncatedBase || "image"}${safeExt}`;
}

export function validateUploadedImage(input: {
  buffer: Buffer;
  declaredMimeType: string;
  originalName: string;
}): ValidatedImageUpload {
  if (!input.buffer || input.buffer.length === 0) {
    throw new MediaValidationError("empty_file", "The uploaded file is empty.");
  }

  if (input.buffer.length > MAX_MEDIA_BYTES) {
    throw new MediaValidationError(
      "file_too_large",
      "Image exceeds the maximum upload size of 10 MB.",
    );
  }

  const declaredMime = input.declaredMimeType.trim().toLowerCase();
  const leafName = (input.originalName.split(/[/\\]+/).pop() ?? "").trim();
  const rawExt = path.extname(leafName).toLowerCase();

  if (declaredMime === "image/svg+xml" || rawExt === ".svg" || rawExt === ".svgz") {
    throw new MediaValidationError(
      "unsupported_type",
      "SVG uploads are not supported. Upload a JPEG, PNG, or WebP image.",
    );
  }

  if (declaredMime && !ALLOWED_MIME_SET.has(declaredMime)) {
    throw new MediaValidationError(
      "unsupported_type",
      "Unsupported file type. Only JPEG, PNG, and WebP images are allowed.",
    );
  }

  const detected = detectImageFormat(input.buffer);
  if (!detected) {
    throw new MediaValidationError(
      "invalid_signature",
      "File contents do not match a valid JPEG, PNG, or WebP image signature.",
    );
  }

  if (declaredMime && declaredMime !== detected.mimeType) {
    throw new MediaValidationError(
      "invalid_signature",
      "File contents do not match the declared image MIME type.",
    );
  }

  if (rawExt) {
    const expectedMime = EXTENSION_MAP[rawExt];
    if (!expectedMime) {
      throw new MediaValidationError(
        "unsupported_type",
        "Unsupported file extension. Only .jpg, .jpeg, .png, and .webp are allowed.",
      );
    }
    if (expectedMime !== detected.mimeType) {
      throw new MediaValidationError(
        "extension_mismatch",
        "File extension does not match the actual image format.",
      );
    }
  }

  const dimensions = extractImageDimensions(input.buffer, detected.mimeType);
  const name = sanitizeMediaFilename(leafName, DEFAULT_EXTENSION[detected.mimeType]);

  return {
    mimeType: detected.mimeType,
    extension: detected.extension,
    bytes: input.buffer.length,
    width: dimensions?.width ?? null,
    height: dimensions?.height ?? null,
    name,
  };
}
