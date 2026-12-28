import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  adaptWorkspaceMedia,
  deleteWorkspaceMedia,
  getWorkspaceMediaById,
  getWorkspaceMediaSummary,
  listWorkspaceMedia,
  MediaInUseError,
  readWorkspaceMediaFile,
  uploadWorkspaceMedia,
} from "@/services/media/media-service";
import { LocalMediaStorageProvider } from "@/services/media/storage";
import { cleanTestDb, getTestDb } from "./helpers/test-db";

function makePngBuffer(width = 64, height = 64): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from("IHDR", "ascii");
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;
  ihdrData[9] = 2;
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, Buffer.alloc(4)]);
}

function makeJpegBuffer(width = 100, height = 80): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const sof0 = Buffer.alloc(11);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0.writeUInt16BE(9, 2);
  sof0[4] = 8;
  sof0.writeUInt16BE(height, 5);
  sof0.writeUInt16BE(width, 7);
  sof0[9] = 3;
  return Buffer.concat([soi, sof0, Buffer.from([0xff, 0xd9])]);
}

let testDb: PrismaClient;
let tempDir: string;
let storage: LocalMediaStorageProvider;

async function seedOrgs() {
  const [ownerA, adminA, editorA, viewerA, ownerB] = await Promise.all([
    testDb.user.create({ data: { email: "owner-a@media.test", name: "Owner A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "admin-a@media.test", name: "Admin A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "editor-a@media.test", name: "Editor A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "viewer-a@media.test", name: "Viewer A", passwordHash: "x" } }),
    testDb.user.create({ data: { email: "owner-b@media.test", name: "Owner B", passwordHash: "x" } }),
  ]);

  const orgA = await testDb.organization.create({
    data: {
      name: "Media Org A",
      slug: "media-org-a",
      members: {
        create: [
          { userId: ownerA.id, role: "OWNER" },
          { userId: adminA.id, role: "ADMIN" },
          { userId: editorA.id, role: "EDITOR" },
          { userId: viewerA.id, role: "VIEWER" },
        ],
      },
    },
  });

  const orgB = await testDb.organization.create({
    data: {
      name: "Media Org B",
      slug: "media-org-b",
      members: { create: [{ userId: ownerB.id, role: "OWNER" }] },
    },
  });

  return {
    orgA,
    orgB,
    ownerA: { userId: ownerA.id, organizationId: orgA.id, role: "OWNER" as const },
    adminA: { userId: adminA.id, organizationId: orgA.id, role: "ADMIN" as const },
    editorA: { userId: editorA.id, organizationId: orgA.id, role: "EDITOR" as const },
    viewerA: { userId: viewerA.id, organizationId: orgA.id, role: "VIEWER" as const },
    ownerB: { userId: ownerB.id, organizationId: orgB.id, role: "OWNER" as const },
  };
}

beforeAll(async () => {
  testDb = getTestDb();
  tempDir = await mkdtemp(path.join(tmpdir(), "sf-media-int-"));
  storage = new LocalMediaStorageProvider(tempDir);
});

beforeEach(async () => {
  await cleanTestDb(testDb);
});

afterAll(async () => {
  await cleanTestDb(testDb);
  await testDb.$disconnect();
  await rm(tempDir, { recursive: true, force: true });
});

describe("media library PostgreSQL integration (socialfusion_test)", () => {
  it("persists uploads, supports search and MIME filter, and enforces role permissions", async () => {
    const s = await seedOrgs();
    const png = makePngBuffer(64, 64);
    const jpg = makeJpegBuffer(100, 80);

    const uploadedPng = await uploadWorkspaceMedia(
      testDb,
      s.ownerA,
      { buffer: png, declaredMimeType: "image/png", originalName: "launch-banner.png" },
      storage,
    );
    const uploadedJpg = await uploadWorkspaceMedia(
      testDb,
      s.editorA,
      { buffer: jpg, declaredMimeType: "image/jpeg", originalName: "team-photo.jpg" },
      storage,
    );

    expect(uploadedPng.fileUrl).toBe(`/api/media/${uploadedPng.id}/file`);
    expect(uploadedPng.width).toBe(64);
    expect(uploadedPng.height).toBe(64);

    // Viewer can read & list but cannot upload or delete.
    const viewerList = await listWorkspaceMedia(testDb, s.viewerA);
    expect(viewerList).toHaveLength(2);
    await expect(
      uploadWorkspaceMedia(
        testDb,
        s.viewerA,
        { buffer: png, declaredMimeType: "image/png", originalName: "nope.png" },
        storage,
      ),
    ).rejects.toBeInstanceOf(TenantForbiddenError);

    // Search & filter.
    expect((await listWorkspaceMedia(testDb, s.viewerA, { q: "banner" })).map((i) => i.id)).toEqual([
      uploadedPng.id,
    ]);
    expect(
      (await listWorkspaceMedia(testDb, s.viewerA, { mimeType: "image/jpeg" })).map((i) => i.id),
    ).toEqual([uploadedJpg.id]);

    const summary = await getWorkspaceMediaSummary(testDb, s.ownerA);
    expect(summary.totalCount).toBe(2);
    expect(summary.totalBytes).toBe(png.length + jpg.length);
    expect(summary.attachedCount).toBe(0);

    // Editor cannot delete.
    await expect(deleteWorkspaceMedia(testDb, s.editorA, uploadedJpg.id, storage)).rejects.toBeInstanceOf(
      TenantForbiddenError,
    );

    // Admin can delete unused media.
    await deleteWorkspaceMedia(testDb, s.adminA, uploadedJpg.id, storage);
    expect(await listWorkspaceMedia(testDb, s.ownerA)).toHaveLength(1);
  });

  it("blocks cross-tenant listing, metadata reads, file downloads, and deletions", async () => {
    const s = await seedOrgs();
    const png = makePngBuffer();

    const orgBMedia = await uploadWorkspaceMedia(
      testDb,
      s.ownerB,
      { buffer: png, declaredMimeType: "image/png", originalName: "org-b-secret.png" },
      storage,
    );

    expect(await listWorkspaceMedia(testDb, s.ownerA)).toHaveLength(0);
    await expect(getWorkspaceMediaById(testDb, s.ownerA, orgBMedia.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    await expect(
      readWorkspaceMediaFile(testDb, s.ownerA, orgBMedia.id, storage),
    ).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(
      deleteWorkspaceMedia(testDb, s.ownerA, orgBMedia.id, storage),
    ).rejects.toBeInstanceOf(TenantNotFoundError);

    // Org B can still read its own file bytes intact.
    const file = await readWorkspaceMediaFile(testDb, s.ownerB, orgBMedia.id, storage);
    expect(file.buffer.equals(png)).toBe(true);
  });

  it("prevents deletion of media attached to a post and allows deletion after detaching", async () => {
    const s = await seedOrgs();
    const png = makePngBuffer();

    const media = await uploadWorkspaceMedia(
      testDb,
      s.ownerA,
      { buffer: png, declaredMimeType: "image/png", originalName: "attached.png" },
      storage,
    );

    const post = await testDb.post.create({
      data: {
        organizationId: s.orgA.id,
        authorId: s.ownerA.userId,
        content: "Post referencing media",
        media: { connect: { id: media.id } },
      },
    });

    const summary = await getWorkspaceMediaSummary(testDb, s.ownerA);
    expect(summary.attachedCount).toBe(1);

    await expect(deleteWorkspaceMedia(testDb, s.ownerA, media.id, storage)).rejects.toBeInstanceOf(
      MediaInUseError,
    );

    // File and record remain intact.
    const stillThere = await readWorkspaceMediaFile(testDb, s.ownerA, media.id, storage);
    expect(stillThere.buffer.equals(png)).toBe(true);

    // After detaching, safe deletion succeeds.
    await testDb.post.update({
      where: { id: post.id },
      data: { media: { disconnect: { id: media.id } } },
    });
    await deleteWorkspaceMedia(testDb, s.ownerA, media.id, storage);
    await expect(getWorkspaceMediaById(testDb, s.ownerA, media.id)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
  });

  it("adapts an image into a separate derivative, preserves original, blocks cross-org provenance, and attaches to posts", async () => {
    const s = await seedOrgs();
    const realPng = await sharp({
      create: { width: 800, height: 400, channels: 4, background: { r: 23, g: 77, b: 56, alpha: 0.7 } },
    })
      .png()
      .toBuffer();

    const original = await uploadWorkspaceMedia(
      testDb,
      s.ownerA,
      { buffer: realPng, declaredMimeType: "image/png", originalName: "campaign.png" },
      storage,
    );

    const adapted = await adaptWorkspaceMedia(
      testDb,
      s.editorA,
      original.id,
      { preset: "square", outputMimeType: "image/webp" },
      storage,
    );
    expect(adapted.id).not.toBe(original.id);
    expect(adapted.sourceMediaId).toBe(original.id);
    expect(adapted.aspectPreset).toBe("square");
    expect(adapted.width).toBe(400);
    expect(adapted.height).toBe(400);

    // Original remains untouched in DB and storage.
    expect((await readWorkspaceMediaFile(testDb, s.ownerA, original.id, storage)).buffer.equals(realPng)).toBe(
      true,
    );

    // Both appear in Media Library and derivative can attach to a post.
    const library = await listWorkspaceMedia(testDb, s.viewerA);
    expect(library.map((i) => i.id)).toContain(adapted.id);
    await testDb.post.create({
      data: {
        organizationId: s.orgA.id,
        authorId: s.editorA.userId,
        content: "Post with adapted asset",
        media: { connect: { id: adapted.id } },
      },
    });

    // Cross-org adapt rejected by service guard.
    await expect(
      adaptWorkspaceMedia(testDb, s.ownerB, original.id, { preset: "portrait" }, storage),
    ).rejects.toBeInstanceOf(TenantNotFoundError);

    // Cross-org sourceMediaId rejected by DB trigger.
    await expect(
      testDb.media.create({
        data: {
          organizationId: s.orgB.id,
          uploadedById: s.ownerB.userId,
          sourceMediaId: original.id,
          aspectPreset: "square",
          publicId: "local:bad/cross-org.png",
          url: "/api/media/bad/file",
          type: "IMAGE",
          mimeType: "image/png",
          bytes: 100,
          name: "cross.png",
        },
      }),
    ).rejects.toThrow(/Cross-organization sourceMediaId/i);
  });
});
