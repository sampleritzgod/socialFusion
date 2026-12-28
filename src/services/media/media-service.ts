import "server-only";
import { randomBytes } from "node:crypto";
import { MediaType } from "@/generated/prisma/enums";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { can } from "@/lib/permissions";
import {
  assertAffectedCount,
  assertOrgMember,
  assertTenantRecord,
  scopeByOrg,
  scopeRecordByOrg,
  TenantForbiddenError,
  type TenantContext,
} from "@/lib/tenant";
import type { AllowedImageMimeType, MediaItemDTO, MediaSummaryDTO } from "@/schemas/media";
import {
  adaptMediaRequestSchema,
  buildAdaptedFilename,
  MEDIA_ASPECT_PRESETS,
  type MediaAspectPreset,
} from "@/schemas/media-adaptation";
import { adaptImageBuffer } from "./image-processor";
import {
  resolveMediaStorageProvider,
  resolveProviderForPublicId,
  type MediaStorageProvider,
} from "./storage";
import { sanitizeMediaFilename, validateUploadedImage } from "./validation";

type Db = PrismaClient | Prisma.TransactionClient;

export class MediaInUseError extends Error {
  readonly attachedPostCount: number;

  constructor(attachedPostCount: number) {
    super(
      `This image is attached to ${attachedPostCount} ${attachedPostCount === 1 ? "post" : "posts"} and cannot be deleted. Remove it from all posts first.`,
    );
    this.name = "MediaInUseError";
    this.attachedPostCount = attachedPostCount;
  }
}

export const MEDIA_SELECT = {
  id: true,
  organizationId: true,
  uploadedById: true,
  sourceMediaId: true,
  aspectPreset: true,
  publicId: true,
  url: true,
  type: true,
  mimeType: true,
  bytes: true,
  width: true,
  height: true,
  name: true,
  tags: true,
  createdAt: true,
  uploadedBy: {
    select: { id: true, name: true, email: true },
  },
  _count: {
    select: { posts: true },
  },
} satisfies Prisma.MediaSelect;

export type MediaRecord = Prisma.MediaGetPayload<{ select: typeof MEDIA_SELECT }>;

function formatUtcDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

export function serializeMediaItem(record: MediaRecord): MediaItemDTO {
  const validPreset =
    record.aspectPreset && (MEDIA_ASPECT_PRESETS as readonly string[]).includes(record.aspectPreset)
      ? (record.aspectPreset as MediaAspectPreset)
      : null;
  return {
    id: record.id,
    name: record.name,
    mimeType: record.mimeType,
    bytes: record.bytes,
    width: record.width,
    height: record.height,
    fileUrl: `/api/media/${encodeURIComponent(record.id)}/file`,
    storageProvider: record.publicId.startsWith("cloudinary:") ? "cloudinary" : "local",
    attachedPostCount: record._count.posts,
    uploadedByLabel: record.uploadedBy?.name ?? record.uploadedBy?.email ?? "Workspace member",
    createdAtIso: record.createdAt.toISOString(),
    createdAtLabel: formatUtcDateTime(record.createdAt),
    sourceMediaId: record.sourceMediaId ?? null,
    aspectPreset: validPreset,
  };
}

export async function listWorkspaceMedia(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
  filters?: { q?: string; mimeType?: "all" | AllowedImageMimeType },
): Promise<MediaItemDTO[]> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const extra: Prisma.MediaWhereInput = { type: MediaType.IMAGE };
  if (filters?.mimeType && filters.mimeType !== "all") {
    extra.mimeType = filters.mimeType;
  }
  const trimmedQ = filters?.q?.trim();
  if (trimmedQ) {
    extra.name = { contains: trimmedQ, mode: "insensitive" };
  }

  const rows = await db.media.findMany({
    where: scopeByOrg(ctx, extra),
    select: MEDIA_SELECT,
    orderBy: [{ createdAt: "desc" }],
  });
  return rows.map(serializeMediaItem);
}

export async function getWorkspaceMediaSummary(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
): Promise<MediaSummaryDTO> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const baseWhere = scopeByOrg(ctx, { type: MediaType.IMAGE });
  const [aggregate, attachedCount] = await Promise.all([
    db.media.aggregate({
      where: baseWhere,
      _count: { id: true },
      _sum: { bytes: true },
    }),
    db.media.count({
      where: scopeByOrg(ctx, { type: MediaType.IMAGE, posts: { some: {} } }),
    }),
  ]);
  return {
    totalCount: aggregate._count.id,
    totalBytes: aggregate._sum.bytes ?? 0,
    attachedCount,
  };
}

export async function getWorkspaceMediaById(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
  mediaId: string,
): Promise<MediaItemDTO> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const record = await db.media.findFirst({
    where: scopeRecordByOrg(ctx, mediaId),
    select: MEDIA_SELECT,
  });
  return serializeMediaItem(assertTenantRecord(record, "Media"));
}

export async function uploadWorkspaceMedia(
  db: Db,
  ctx: TenantContext,
  input: { buffer: Buffer; declaredMimeType: string; originalName: string },
  storage?: MediaStorageProvider,
): Promise<MediaItemDTO> {
  if (!can(ctx.role, "media:write")) {
    throw new TenantForbiddenError("You do not have permission to upload media in this workspace.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const validated = validateUploadedImage(input);
  const provider = storage ?? resolveMediaStorageProvider();
  const mediaId = `media_${randomBytes(12).toString("hex")}`;

  const stored = await provider.put({
    mediaId,
    organizationId: ctx.organizationId,
    buffer: input.buffer,
    mimeType: validated.mimeType,
    extension: validated.extension,
  });

  try {
    const created = await db.media.create({
      data: {
        id: mediaId,
        organizationId: ctx.organizationId,
        uploadedById: ctx.userId,
        publicId: stored.publicId,
        url: stored.url,
        type: MediaType.IMAGE,
        mimeType: validated.mimeType,
        bytes: validated.bytes,
        width: validated.width,
        height: validated.height,
        name: validated.name,
        tags: [],
      },
      select: MEDIA_SELECT,
    });
    return serializeMediaItem(created);
  } catch (err) {
    // Avoid leaving orphaned blobs when database persistence fails.
    await provider.delete(stored.publicId, ctx.organizationId).catch(() => {});
    throw err;
  }
}

export async function readWorkspaceMediaFile(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
  mediaId: string,
  storage?: MediaStorageProvider,
): Promise<{ buffer: Buffer; mimeType: string; name: string; bytes: number }> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const record = assertTenantRecord(
    await db.media.findFirst({
      where: scopeRecordByOrg(ctx, mediaId),
      select: {
        id: true,
        organizationId: true,
        publicId: true,
        url: true,
        mimeType: true,
        name: true,
        bytes: true,
      },
    }),
    "Media",
  );

  const provider = storage ?? resolveProviderForPublicId(record.publicId);
  const { buffer } = await provider.read(record.publicId, ctx.organizationId, record.url);
  return {
    buffer,
    mimeType: record.mimeType,
    name: record.name,
    bytes: record.bytes,
  };
}

/**
 * Creates a new derivative image asset from an existing workspace image using
 * server-side Sharp processing. The original asset is never overwritten, deleted,
 * or detached from existing posts.
 */
export async function adaptWorkspaceMedia(
  db: PrismaClient,
  ctx: TenantContext,
  sourceMediaId: string,
  rawInput: unknown,
  storage?: MediaStorageProvider,
): Promise<MediaItemDTO> {
  if (!can(ctx.role, "media:write")) {
    throw new TenantForbiddenError("You do not have permission to adapt media in this workspace.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const parsed = adaptMediaRequestSchema.parse(rawInput);

  const source = assertTenantRecord(
    await db.media.findFirst({
      where: scopeRecordByOrg(ctx, sourceMediaId),
      select: {
        id: true,
        organizationId: true,
        publicId: true,
        url: true,
        type: true,
        mimeType: true,
        name: true,
      },
    }),
    "Media",
  );

  if (source.type !== MediaType.IMAGE) {
    throw new TenantForbiddenError("Only image assets can be adapted.");
  }

  const readProvider = storage ?? resolveProviderForPublicId(source.publicId);
  const { buffer: sourceBuffer } = await readProvider.read(
    source.publicId,
    ctx.organizationId,
    source.url,
  );

  const adapted = await adaptImageBuffer({
    buffer: sourceBuffer,
    preset: parsed.preset,
    offsetX: parsed.offsetX,
    offsetY: parsed.offsetY,
    zoom: parsed.zoom,
    cropRect: parsed.cropRect,
    outputMimeType: parsed.outputMimeType,
  });

  const outputName = sanitizeMediaFilename(
    buildAdaptedFilename(source.name, parsed.preset, adapted.extension, parsed.name),
    adapted.extension,
  );

  const writeProvider = storage ?? resolveMediaStorageProvider();
  const newMediaId = `media_${randomBytes(12).toString("hex")}`;

  const stored = await writeProvider.put({
    mediaId: newMediaId,
    organizationId: ctx.organizationId,
    buffer: adapted.buffer,
    mimeType: adapted.mimeType,
    extension: adapted.extension,
  });

  try {
    const created = await db.media.create({
      data: {
        id: newMediaId,
        organizationId: ctx.organizationId,
        uploadedById: ctx.userId,
        sourceMediaId: source.id,
        aspectPreset: parsed.preset,
        publicId: stored.publicId,
        url: stored.url,
        type: MediaType.IMAGE,
        mimeType: adapted.mimeType,
        bytes: adapted.bytes,
        width: adapted.width,
        height: adapted.height,
        name: outputName,
        tags: [],
      },
      select: MEDIA_SELECT,
    });
    return serializeMediaItem(created);
  } catch (err) {
    // Clean up newly uploaded derivative blob if DB persistence fails.
    await writeProvider.delete(stored.publicId, ctx.organizationId).catch(() => {});
    throw err;
  }
}

export async function deleteWorkspaceMedia(
  db: PrismaClient,
  ctx: TenantContext,
  mediaId: string,
  storage?: MediaStorageProvider,
): Promise<void> {
  if (!can(ctx.role, "media:manage")) {
    throw new TenantForbiddenError("Only workspace Owners and Admins can delete media.");
  }

  const deletedRecord = await db.$transaction(async (tx) => {
    const record = assertTenantRecord(
      await tx.media.findFirst({
        where: scopeRecordByOrg(ctx, mediaId),
        select: {
          id: true,
          publicId: true,
          _count: { select: { posts: true } },
        },
      }),
      "Media",
    );

    if (record._count.posts > 0) {
      throw new MediaInUseError(record._count.posts);
    }

    const deleted = await tx.media.deleteMany({
      where: scopeRecordByOrg(ctx, mediaId),
    });
    assertAffectedCount(deleted, "Media");
    return record;
  });

  // Best-effort storage cleanup after commit so DB never references a missing blob.
  try {
    const provider = storage ?? resolveProviderForPublicId(deletedRecord.publicId);
    await provider.delete(deletedRecord.publicId, ctx.organizationId);
  } catch (err) {
    console.error("Media storage cleanup failed after delete", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
  }
}
