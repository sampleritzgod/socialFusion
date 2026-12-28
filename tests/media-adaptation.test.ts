import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  buildAdaptedFilename,
  computeCropRegion,
  MEDIA_ASPECT_PRESET_META,
  MEDIA_ASPECT_PRESETS,
  validateCropRegion,
} from "@/schemas/media-adaptation";
import {
  adaptImageBuffer,
  ImageProcessingError,
  MAX_ADAPT_OUTPUT_DIMENSION,
} from "@/services/media/image-processor";
import { adaptWorkspaceMedia } from "@/services/media/media-service";
import { LocalMediaStorageProvider, MediaStorageError } from "@/services/media/storage";

let tempDir: string;
let storage: LocalMediaStorageProvider;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), "sf-adapt-unit-"));
  storage = new LocalMediaStorageProvider(tempDir);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(tempDir, { recursive: true, force: true });
});

async function makeSourcePng(width = 800, height = 400, alpha = false): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: alpha ? { r: 23, g: 77, b: 56, alpha: 0.4 } : { r: 23, g: 77, b: 56 },
    },
  })
    .png()
    .toBuffer();
}

describe("crop math, validation, and filename helpers", () => {
  it("computes valid non-stretched crop regions for all 6 presets", () => {
    for (const preset of MEDIA_ASPECT_PRESETS) {
      const region = computeCropRegion({
        sourceWidth: 1200,
        sourceHeight: 800,
        preset,
        offsetX: 0.5,
        offsetY: 0.5,
        zoom: 1,
      });
      expect(validateCropRegion(region, 1200, 800).ok).toBe(true);
      const targetRatio = MEDIA_ASPECT_PRESET_META[preset].ratio;
      if (targetRatio !== null) {
        expect(region.width / region.height).toBeCloseTo(targetRatio, 1);
      } else {
        expect(region).toEqual({ left: 0, top: 0, width: 1200, height: 800 });
      }
    }
  });

  it("rejects zero-sized, negative, out-of-bounds, and non-integer crop regions", () => {
    expect(validateCropRegion({ left: 0, top: 0, width: 0, height: 100 }, 400, 400).ok).toBe(false);
    expect(validateCropRegion({ left: -1, top: 0, width: 100, height: 100 }, 400, 400).ok).toBe(false);
    expect(validateCropRegion({ left: 350, top: 0, width: 100, height: 100 }, 400, 400).ok).toBe(false);
    expect(validateCropRegion({ left: 0, top: 0, width: 100.5, height: 100 }, 400, 400).ok).toBe(false);
    expect(validateCropRegion({ left: Number.NaN, top: 0, width: 100, height: 100 }, 400, 400).ok).toBe(
      false,
    );
  });

  it("builds clean derivative filenames", () => {
    expect(buildAdaptedFilename("hero-banner.png", "square", "png")).toBe("hero-banner-square.png");
    expect(buildAdaptedFilename("photo.jpg", "portrait", "webp", "Launch Feed")).toBe(
      "Launch Feed.webp",
    );
  });
});

describe("Sharp server-side image processor", () => {
  it("adapts an image cleanly into every supported aspect ratio preset", async () => {
    const src = await makeSourcePng(1000, 600);

    for (const preset of MEDIA_ASPECT_PRESETS) {
      const result = await adaptImageBuffer({
        buffer: src,
        preset,
        offsetX: 0.25,
        offsetY: 0.75,
        zoom: 1,
      });
      expect(result.mimeType).toBe("image/png");
      expect(result.bytes).toBeGreaterThan(0);
      const targetRatio = MEDIA_ASPECT_PRESET_META[preset].ratio;
      if (targetRatio !== null) {
        expect(result.width / result.height).toBeCloseTo(targetRatio, 1);
      } else {
        expect(result.width).toBe(1000);
        expect(result.height).toBe(600);
      }
    }
  });

  it("auto-applies EXIF orientation before computing and extracting crops", async () => {
    // Raw 400x200 JPEG tagged with EXIF orientation 6 (90° CW -> upright 200x400).
    const rotatedJpg = await sharp({
      create: { width: 400, height: 200, channels: 3, background: { r: 46, g: 125, b: 91 } },
    })
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 90 })
      .toBuffer();

    const originalMeta = await sharp(rotatedJpg).metadata();
    expect(originalMeta.orientation).toBe(6);

    const adapted = await adaptImageBuffer({
      buffer: rotatedJpg,
      preset: "original",
    });
    expect(adapted.width).toBe(200);
    expect(adapted.height).toBe(400);
  });

  it("preserves alpha transparency for PNG/WebP and flattens cleanly for JPEG", async () => {
    const rgbaPng = await makeSourcePng(400, 400, true);

    const pngOut = await adaptImageBuffer({
      buffer: rgbaPng,
      preset: "square",
      outputMimeType: "image/png",
    });
    expect(pngOut.hasAlpha).toBe(true);
    expect((await sharp(pngOut.buffer).metadata()).hasAlpha).toBe(true);

    const webpOut = await adaptImageBuffer({
      buffer: rgbaPng,
      preset: "square",
      outputMimeType: "image/webp",
    });
    expect(webpOut.hasAlpha).toBe(true);
    expect((await sharp(webpOut.buffer).metadata()).hasAlpha).toBe(true);

    const jpgOut = await adaptImageBuffer({
      buffer: rgbaPng,
      preset: "square",
      outputMimeType: "image/jpeg",
    });
    expect(jpgOut.mimeType).toBe("image/jpeg");
    expect((await sharp(jpgOut.buffer).metadata()).hasAlpha).toBe(false);
  });

  it("rejects corrupt, empty, SVG, GIF, and out-of-bounds crop requests", async () => {
    await expect(adaptImageBuffer({ buffer: Buffer.alloc(0), preset: "square" })).rejects.toThrow(
      ImageProcessingError,
    );
    await expect(
      adaptImageBuffer({
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        preset: "square",
      }),
    ).rejects.toThrow(ImageProcessingError);
    await expect(
      adaptImageBuffer({ buffer: Buffer.from("GIF89a"), preset: "square" }),
    ).rejects.toThrow(ImageProcessingError);
    await expect(
      adaptImageBuffer({
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02]),
        preset: "square",
      }),
    ).rejects.toThrow(ImageProcessingError);

    const valid = await makeSourcePng(300, 200);
    await expect(
      adaptImageBuffer({
        buffer: valid,
        preset: "square",
        cropRect: { left: 250, top: 0, width: 200, height: 200 },
      }),
    ).rejects.toMatchObject({ code: "invalid_crop" });
  });

  it("downscales oversized images proportionally to MAX_ADAPT_OUTPUT_DIMENSION", async () => {
    const huge = await sharp({
      create: { width: 4500, height: 4500, channels: 3, background: { r: 20, g: 80, b: 60 } },
    })
      .jpeg({ quality: 60 })
      .toBuffer();

    const adapted = await adaptImageBuffer({
      buffer: huge,
      preset: "square",
      outputMimeType: "image/jpeg",
    });
    expect(adapted.width).toBe(MAX_ADAPT_OUTPUT_DIMENSION);
    expect(adapted.height).toBe(MAX_ADAPT_OUTPUT_DIMENSION);
  });
});

describe("adaptWorkspaceMedia service (mocked DB + temp local storage)", () => {
  it("preserves original asset, links derivative via sourceMediaId, enforces RBAC/tenant isolation, and cleans up on DB failure", async () => {
    const srcBuf = await makeSourcePng(600, 400);
    const storedOriginal = await storage.put({
      mediaId: "media_orig",
      organizationId: "org_a",
      buffer: srcBuf,
      mimeType: "image/png",
      extension: "png",
    });

    const createMock = vi.fn().mockImplementation(async ({ data }) => ({
      ...data,
      createdAt: new Date("2026-12-27T06:00:00.000Z"),
      uploadedBy: { id: "u_editor", name: "Editor", email: "e@test" },
      _count: { posts: 0 },
    }));

    const fakeDb = {
      organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: "EDITOR" }) },
      media: {
        findFirst: vi.fn().mockImplementation(async ({ where }) => {
          if (where.id === "media_orig" && where.organizationId === "org_a") {
            return {
              id: "media_orig",
              organizationId: "org_a",
              publicId: storedOriginal.publicId,
              url: storedOriginal.url,
              type: "IMAGE",
              mimeType: "image/png",
              name: "hero.png",
            };
          }
          return null;
        }),
        create: createMock,
      },
    } as unknown as PrismaClient;

    // Viewer denied.
    await expect(
      adaptWorkspaceMedia(
        fakeDb,
        { userId: "u_viewer", organizationId: "org_a", role: "VIEWER" },
        "media_orig",
        { preset: "square" },
        storage,
      ),
    ).rejects.toBeInstanceOf(TenantForbiddenError);

    // Cross-org source denied.
    await expect(
      adaptWorkspaceMedia(
        fakeDb,
        { userId: "u_owner_b", organizationId: "org_b", role: "OWNER" },
        "media_orig",
        { preset: "square" },
        storage,
      ),
    ).rejects.toBeInstanceOf(TenantNotFoundError);

    // Editor creates derivative; original bytes remain identical.
    const derivative = await adaptWorkspaceMedia(
      fakeDb,
      { userId: "u_editor", organizationId: "org_a", role: "EDITOR" },
      "media_orig",
      { preset: "square", outputMimeType: "image/webp" },
      storage,
    );
    expect(derivative.id).not.toBe("media_orig");
    expect(derivative.sourceMediaId).toBe("media_orig");
    expect(derivative.aspectPreset).toBe("square");
    expect(derivative.mimeType).toBe("image/webp");
    expect(derivative.width).toBe(400);
    expect(derivative.height).toBe(400);
    expect((await storage.read(storedOriginal.publicId, "org_a")).buffer.equals(srcBuf)).toBe(true);

    // DB failure cleans up the newly uploaded blob (no orphaned file).
    const deleteSpy = vi.spyOn(storage, "delete");
    createMock.mockRejectedValueOnce(new Error("DB write failed"));
    await expect(
      adaptWorkspaceMedia(
        fakeDb,
        { userId: "u_editor", organizationId: "org_a", role: "EDITOR" },
        "media_orig",
        { preset: "portrait" },
        storage,
      ),
    ).rejects.toThrow("DB write failed");
    expect(deleteSpy).toHaveBeenCalledTimes(1);

    // Storage write failure skips DB create completely.
    const failingStorage = {
      name: "local" as const,
      read: storage.read.bind(storage),
      delete: storage.delete.bind(storage),
      put: vi.fn().mockRejectedValueOnce(new MediaStorageError("Disk full")),
    };
    createMock.mockClear();
    await expect(
      adaptWorkspaceMedia(
        fakeDb,
        { userId: "u_editor", organizationId: "org_a", role: "EDITOR" },
        "media_orig",
        { preset: "landscape" },
        failingStorage,
      ),
    ).rejects.toBeInstanceOf(MediaStorageError);
    expect(createMock).not.toHaveBeenCalled();
  });
});
