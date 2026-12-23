import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  getCloudinaryConfig,
  getLocalMediaStorageDir,
  isCloudinaryConfigured,
} from "@/config/env";
import type { AllowedImageMimeType } from "@/schemas/media";
import type { AllowedImageExtension } from "./validation";

export class MediaStorageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaStorageConfigError";
  }
}

export class MediaStorageNotFoundError extends Error {
  constructor(message = "Stored media file not found.") {
    super(message);
    this.name = "MediaStorageNotFoundError";
  }
}

export class MediaStorageError extends Error {
  constructor(message = "Media storage operation failed.") {
    super(message);
    this.name = "MediaStorageError";
  }
}

export type StoredMediaResult = {
  provider: "cloudinary" | "local";
  publicId: string;
  url: string;
};

export interface MediaStorageProvider {
  readonly name: "cloudinary" | "local";
  put(input: {
    mediaId: string;
    organizationId: string;
    buffer: Buffer;
    mimeType: AllowedImageMimeType;
    extension: AllowedImageExtension;
  }): Promise<StoredMediaResult>;
  read(
    publicId: string,
    organizationId: string,
    storedUrl?: string,
  ): Promise<{ buffer: Buffer }>;
  delete(publicId: string, organizationId: string): Promise<void>;
}

const ORG_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const LOCAL_KEY_PATTERN = /^local:([a-zA-Z0-9_-]{1,64})\/([0-9a-f-]{36}\.(jpg|png|webp))$/;

export class LocalMediaStorageProvider implements MediaStorageProvider {
  readonly name = "local" as const;
  private readonly rootDir: string;

  constructor(rootDir: string = getLocalMediaStorageDir()) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(organizationId: string, filename: string): string {
    if (!ORG_ID_PATTERN.test(organizationId)) {
      throw new MediaStorageError("Invalid organization identifier for storage.");
    }
    const target = path.resolve(this.rootDir, organizationId, filename);
    const rootWithSep = this.rootDir.endsWith(path.sep) ? this.rootDir : `${this.rootDir}${path.sep}`;
    if (!target.startsWith(rootWithSep)) {
      throw new MediaStorageError("Refusing to access storage path outside root directory.");
    }
    return target;
  }

  private parseAndVerifyKey(publicId: string, organizationId: string): string {
    const match = LOCAL_KEY_PATTERN.exec(publicId);
    if (!match) {
      throw new MediaStorageError("Invalid local media storage key.");
    }
    const [, keyOrgId, filename] = match;
    if (keyOrgId !== organizationId) {
      throw new MediaStorageNotFoundError();
    }
    return this.resolveSafePath(keyOrgId, filename);
  }

  async put(input: {
    mediaId: string;
    organizationId: string;
    buffer: Buffer;
    mimeType: AllowedImageMimeType;
    extension: AllowedImageExtension;
  }): Promise<StoredMediaResult> {
    if (!ORG_ID_PATTERN.test(input.organizationId)) {
      throw new MediaStorageError("Invalid organization identifier for storage.");
    }
    const filename = `${randomUUID()}.${input.extension}`;
    const fullPath = this.resolveSafePath(input.organizationId, filename);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, input.buffer, { flag: "wx" });

    return {
      provider: "local",
      publicId: `local:${input.organizationId}/${filename}`,
      url: `/api/media/${encodeURIComponent(input.mediaId)}/file`,
    };
  }

  async read(publicId: string, organizationId: string): Promise<{ buffer: Buffer }> {
    const fullPath = this.parseAndVerifyKey(publicId, organizationId);
    try {
      const buffer = await readFile(fullPath);
      return { buffer };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        throw new MediaStorageNotFoundError();
      }
      throw new MediaStorageError("Could not read media file from local storage.");
    }
  }

  async delete(publicId: string, organizationId: string): Promise<void> {
    const fullPath = this.parseAndVerifyKey(publicId, organizationId);
    try {
      await unlink(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
        throw new MediaStorageError("Could not delete media file from local storage.");
      }
    }
  }
}

export class CloudinaryMediaStorageProvider implements MediaStorageProvider {
  readonly name = "cloudinary" as const;
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    config: { cloudName: string; apiKey: string; apiSecret: string },
    fetchImpl: typeof fetch = fetch,
  ) {
    this.cloudName = config.cloudName;
    this.apiKey = config.apiKey;
    this.apiSecret = config.apiSecret;
    this.fetchImpl = fetchImpl;
  }

  private signParams(params: Record<string, string>): string {
    const serialized = Object.keys(params)
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join("&");
    return createHash("sha1").update(`${serialized}${this.apiSecret}`).digest("hex");
  }

  private stripPrefix(publicId: string, organizationId: string): string {
    if (!publicId.startsWith("cloudinary:")) {
      throw new MediaStorageError("Invalid Cloudinary storage identifier.");
    }
    const rawId = publicId.slice("cloudinary:".length);
    const expectedPrefix = `socialfusion/${organizationId}/`;
    if (!rawId.startsWith(expectedPrefix)) {
      throw new MediaStorageNotFoundError();
    }
    return rawId;
  }

  async put(input: {
    mediaId: string;
    organizationId: string;
    buffer: Buffer;
    mimeType: AllowedImageMimeType;
    extension: AllowedImageExtension;
  }): Promise<StoredMediaResult> {
    if (!ORG_ID_PATTERN.test(input.organizationId)) {
      throw new MediaStorageError("Invalid organization identifier for storage.");
    }
    const timestamp = String(Math.floor(Date.now() / 1000));
    const folder = `socialfusion/${input.organizationId}`;
    const objectKey = randomUUID();
    const signature = this.signParams({
      folder,
      public_id: objectKey,
      timestamp,
    });

    const formData = new FormData();
    const blob = new Blob([new Uint8Array(input.buffer)], { type: input.mimeType });
    formData.append("file", blob, `${objectKey}.${input.extension}`);
    formData.append("api_key", this.apiKey);
    formData.append("timestamp", timestamp);
    formData.append("folder", folder);
    formData.append("public_id", objectKey);
    formData.append("signature", signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.cloudName)}/image/upload`;
    const res = await this.fetchImpl(endpoint, { method: "POST", body: formData, cache: "no-store" });
    if (!res.ok) {
      throw new MediaStorageError("Cloudinary upload failed.");
    }
    const json = (await res.json()) as { public_id?: string; secure_url?: string };
    if (!json.public_id || !json.secure_url) {
      throw new MediaStorageError("Unexpected response from Cloudinary upload.");
    }

    return {
      provider: "cloudinary",
      publicId: `cloudinary:${json.public_id}`,
      url: json.secure_url,
    };
  }

  async read(
    publicId: string,
    organizationId: string,
    storedUrl?: string,
  ): Promise<{ buffer: Buffer }> {
    this.stripPrefix(publicId, organizationId);
    if (!storedUrl) {
      throw new MediaStorageNotFoundError();
    }
    let parsed: URL;
    try {
      parsed = new URL(storedUrl);
    } catch {
      throw new MediaStorageError("Invalid stored Cloudinary URL.");
    }
    if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com") {
      throw new MediaStorageError("Refusing to fetch media from an unexpected host.");
    }

    const res = await this.fetchImpl(parsed.toString(), { method: "GET", cache: "no-store" });
    if (res.status === 404) {
      throw new MediaStorageNotFoundError();
    }
    if (!res.ok) {
      throw new MediaStorageError("Could not read media file from Cloudinary.");
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    return { buffer };
  }

  async delete(publicId: string, organizationId: string): Promise<void> {
    const rawId = this.stripPrefix(publicId, organizationId);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = this.signParams({ public_id: rawId, timestamp });

    const formData = new FormData();
    formData.append("public_id", rawId);
    formData.append("api_key", this.apiKey);
    formData.append("timestamp", timestamp);
    formData.append("signature", signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.cloudName)}/image/destroy`;
    const res = await this.fetchImpl(endpoint, { method: "POST", body: formData, cache: "no-store" });
    if (!res.ok) {
      throw new MediaStorageError("Cloudinary deletion failed.");
    }
  }
}

export function resolveMediaStorageProvider(): MediaStorageProvider {
  const cloudinary = getCloudinaryConfig();
  if (cloudinary) {
    return new CloudinaryMediaStorageProvider(cloudinary);
  }
  if (process.env.NODE_ENV === "production") {
    throw new MediaStorageConfigError(
      "Media storage is not configured for production. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on the server.",
    );
  }
  return new LocalMediaStorageProvider();
}

export function resolveProviderForPublicId(publicId: string): MediaStorageProvider {
  if (publicId.startsWith("local:")) {
    if (process.env.NODE_ENV === "production") {
      throw new MediaStorageConfigError(
        "Local filesystem media storage is disabled in production. Migrate assets to Cloudinary.",
      );
    }
    return new LocalMediaStorageProvider();
  }
  if (publicId.startsWith("cloudinary:")) {
    const cloudinary = getCloudinaryConfig();
    if (!cloudinary) {
      throw new MediaStorageConfigError(
        "Cloudinary credentials are missing. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to access Cloudinary assets.",
      );
    }
    return new CloudinaryMediaStorageProvider(cloudinary);
  }
  throw new MediaStorageError("Unsupported media storage provider key.");
}

export function getMediaStorageStatus(): {
  configured: boolean;
  provider: "cloudinary" | "local" | null;
  errorMessage: string | null;
} {
  if (isCloudinaryConfigured()) {
    return { configured: true, provider: "cloudinary", errorMessage: null };
  }
  if (process.env.NODE_ENV === "production") {
    return {
      configured: false,
      provider: null,
      errorMessage:
        "Production media storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on the server.",
    };
  }
  return { configured: true, provider: "local", errorMessage: null };
}
