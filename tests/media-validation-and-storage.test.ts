import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MEDIA_BYTES } from "@/schemas/media";
import {
  CloudinaryMediaStorageProvider,
  getMediaStorageStatus,
  LocalMediaStorageProvider,
  MediaStorageConfigError,
  MediaStorageError,
  MediaStorageNotFoundError,
  resolveMediaStorageProvider,
  resolveProviderForPublicId,
} from "@/services/media/storage";
import {
  detectImageFormat,
  extractImageDimensions,
  MediaValidationError,
  sanitizeMediaFilename,
  validateUploadedImage,
} from "@/services/media/validation";

/** Valid minimal 1x1 PNG buffer (with IHDR dimensions 128x64). */
function makePngBuffer(width = 128, height = 64): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from("IHDR", "ascii");
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type RGB
  const crc = Buffer.alloc(4);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, crc]);
}

/** Minimal JPEG buffer with SOF0 header carrying dimensions. */
function makeJpegBuffer(width = 320, height = 240): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const sof0 = Buffer.alloc(11);
  sof0[0] = 0xff;
  sof0[1] = 0xc0; // SOF0
  sof0.writeUInt16BE(9, 2); // segment length
  sof0[4] = 8; // precision
  sof0.writeUInt16BE(height, 5);
  sof0.writeUInt16BE(width, 7);
  sof0[9] = 3; // components
  sof0[10] = 0;
  const eoi = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([soi, sof0, eoi]);
}

/** Minimal WebP VP8X buffer carrying dimensions. */
function makeWebpBuffer(width = 640, height = 480): Buffer {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  buf.writeUIntLE(width - 1, 24, 3);
  buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}

const ENV_KEYS = [
  "NODE_ENV",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "MEDIA_STORAGE_DIR",
] as const;

const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
let tempDir: string;

beforeEach(async () => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  delete process.env.MEDIA_STORAGE_DIR;
  tempDir = await mkdtemp(path.join(tmpdir(), "sf-media-unit-"));
});

afterEach(async () => {
  for (const key of ENV_KEYS) {
    const val = savedEnv[key];
    if (val === undefined) delete process.env[key];
    else (process.env as Record<string, string | undefined>)[key] = val;
  }
  vi.restoreAllMocks();
  await rm(tempDir, { recursive: true, force: true });
});

describe("image validation and magic-byte inspection", () => {
  it("accepts valid PNG, JPEG, and WebP images and extracts dimensions", () => {
    const png = makePngBuffer(128, 64);
    expect(detectImageFormat(png)?.mimeType).toBe("image/png");
    expect(extractImageDimensions(png, "image/png")).toEqual({ width: 128, height: 64 });
    expect(
      validateUploadedImage({
        buffer: png,
        declaredMimeType: "image/png",
        originalName: "banner.png",
      }),
    ).toMatchObject({ mimeType: "image/png", extension: "png", width: 128, height: 64, name: "banner.png" });

    const jpg = makeJpegBuffer(320, 240);
    expect(
      validateUploadedImage({
        buffer: jpg,
        declaredMimeType: "image/jpeg",
        originalName: "photo.jpg",
      }),
    ).toMatchObject({ mimeType: "image/jpeg", extension: "jpg", width: 320, height: 240 });

    const webp = makeWebpBuffer(640, 480);
    expect(
      validateUploadedImage({
        buffer: webp,
        declaredMimeType: "image/webp",
        originalName: "hero.webp",
      }),
    ).toMatchObject({ mimeType: "image/webp", extension: "webp", width: 640, height: 480 });
  });

  it("rejects empty files and files over 10 MB", () => {
    expect(() =>
      validateUploadedImage({ buffer: Buffer.alloc(0), declaredMimeType: "image/png", originalName: "a.png" }),
    ).toThrowError(MediaValidationError);

    const tooLarge = Buffer.alloc(MAX_MEDIA_BYTES + 1, 0x00);
    expect(() =>
      validateUploadedImage({ buffer: tooLarge, declaredMimeType: "image/png", originalName: "big.png" }),
    ).toThrowError(/10 MB/i);
  });

  it("rejects SVG, unsupported MIME types, spoofed signatures, and mismatched extensions", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', "utf8");
    expect(() =>
      validateUploadedImage({ buffer: svg, declaredMimeType: "image/svg+xml", originalName: "icon.svg" }),
    ).toThrowError(/SVG/i);

    expect(() =>
      validateUploadedImage({ buffer: svg, declaredMimeType: "image/png", originalName: "spoof.png" }),
    ).toThrowError(/signature/i);

    expect(() =>
      validateUploadedImage({
        buffer: Buffer.from("GIF89a"),
        declaredMimeType: "image/gif",
        originalName: "anim.gif",
      }),
    ).toThrowError(/Unsupported/i);

    // JPEG bytes masquerading as PNG MIME / .png extension.
    const jpg = makeJpegBuffer();
    expect(() =>
      validateUploadedImage({ buffer: jpg, declaredMimeType: "image/png", originalName: "fake.png" }),
    ).toThrowError(/declared image MIME type/i);
    expect(() =>
      validateUploadedImage({ buffer: jpg, declaredMimeType: "image/jpeg", originalName: "wrong.png" }),
    ).toThrowError(/extension/i);
  });

  it("sanitizes path traversal and unsafe characters from filenames", () => {
    expect(sanitizeMediaFilename("../../etc/passwd.png", "png")).toBe("passwd.png");
    expect(sanitizeMediaFilename("..\\.hidden\x00file?.jpg", "jpg")).toBe("hiddenfile.jpg");
    expect(sanitizeMediaFilename("..", "webp")).toBe("image.webp");
  });
});

describe("media storage providers and production fail-closed behavior", () => {
  it("stores, reads, and deletes files in LocalMediaStorageProvider with strict org isolation", async () => {
    const storage = new LocalMediaStorageProvider(tempDir);
    const png = makePngBuffer();

    const saved = await storage.put({
      mediaId: "media_1",
      organizationId: "org_alpha",
      buffer: png,
      mimeType: "image/png",
      extension: "png",
    });
    expect(saved.publicId).toMatch(/^local:org_alpha\/[0-9a-f-]{36}\.png$/);
    expect(saved.url).toBe("/api/media/media_1/file");

    const loaded = await storage.read(saved.publicId, "org_alpha");
    expect(loaded.buffer.equals(png)).toBe(true);

    // Cross-org read/delete denied.
    await expect(storage.read(saved.publicId, "org_beta")).rejects.toBeInstanceOf(
      MediaStorageNotFoundError,
    );
    await expect(storage.delete(saved.publicId, "org_beta")).rejects.toBeInstanceOf(
      MediaStorageNotFoundError,
    );

    // Path traversal keys rejected.
    await expect(storage.read("local:org_alpha/../../secret.png", "org_alpha")).rejects.toBeInstanceOf(
      MediaStorageError,
    );

    await storage.delete(saved.publicId, "org_alpha");
    await expect(storage.read(saved.publicId, "org_alpha")).rejects.toBeInstanceOf(
      MediaStorageNotFoundError,
    );
  });

  it("fails closed in production when Cloudinary is not configured", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    expect(() => resolveMediaStorageProvider()).toThrowError(MediaStorageConfigError);
    expect(() =>
      resolveProviderForPublicId("local:org_alpha/00000000-0000-0000-0000-000000000000.png"),
    ).toThrowError(MediaStorageConfigError);

    const status = getMediaStorageStatus();
    expect(status.configured).toBe(false);
    expect(status.provider).toBeNull();
    expect(status.errorMessage).toMatch(/CLOUDINARY_CLOUD_NAME/);
  });

  it("uploads, reads, and deletes via CloudinaryMediaStorageProvider using mocked fetch", async () => {
    const png = makePngBuffer();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            public_id: "socialfusion/org_alpha/abc-123",
            secure_url: "https://res.cloudinary.com/demo/image/upload/v1/socialfusion/org_alpha/abc-123.png",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(new Uint8Array(png), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: "ok" }), { status: 200 }));

    const provider = new CloudinaryMediaStorageProvider(
      { cloudName: "demo", apiKey: "key", apiSecret: "secret" },
      fetchMock,
    );

    const stored = await provider.put({
      mediaId: "media_cl",
      organizationId: "org_alpha",
      buffer: png,
      mimeType: "image/png",
      extension: "png",
    });
    expect(stored.provider).toBe("cloudinary");
    expect(stored.publicId).toBe("cloudinary:socialfusion/org_alpha/abc-123");

    // Refuse unexpected hosts.
    await expect(
      provider.read(stored.publicId, "org_alpha", "https://evil.example/a.png"),
    ).rejects.toBeInstanceOf(MediaStorageError);

    const readRes = await provider.read(stored.publicId, "org_alpha", stored.url);
    expect(readRes.buffer.equals(png)).toBe(true);

    await provider.delete(stored.publicId, "org_alpha");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
