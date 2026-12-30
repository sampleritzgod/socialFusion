import "server-only";
import { z } from "zod";
import { getMetaGraphApiVersion } from "@/config/env";
import type { PublishRetryClass } from "@/generated/prisma/enums";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/schemas/media";
import {
  PlatformPublishProviderError,
  PlatformPublishValidationError,
} from "@/services/platforms/types";

const ALLOWED_SOURCE_IMAGE_MIMES = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);

export const INSTAGRAM_MAX_CAPTION_LENGTH = 2200;
export const INSTAGRAM_MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MiB official Meta limit
export const INSTAGRAM_MIN_ASPECT_RATIO = 0.795; // 4:5 portrait with rounding tolerance
export const INSTAGRAM_MAX_ASPECT_RATIO = 1.915; // 1.91:1 landscape with rounding tolerance

export const DEFAULT_IG_POLL_MAX_ATTEMPTS = 8;
export const DEFAULT_IG_POLL_INTERVAL_MS = 1500;
export const DEFAULT_IG_POLL_TIMEOUT_MS = 25_000;

export type InstagramPublishPhase = "preflight" | "container" | "poll" | "publish";

export type ValidatedInstagramPublishPayload = {
  kind: "image";
  caption: string;
  photoMediaId: string;
  sourceMimeType: string;
  sourceUrl: string;
  sourcePublicId: string;
  needsJpegConversion: boolean;
};

export type InstagramPublishingLimit = {
  quotaUsage: number | null;
  quotaTotal: number | null;
  quotaDuration: number | null;
};

export type InstagramPublishResult = {
  platformPostId: string;
  platformPostUrl: string | null;
  responseMeta: Record<string, unknown>;
};

export class InstagramPublishValidationError extends PlatformPublishValidationError {
  constructor(message: string) {
    super(message);
    this.name = "InstagramPublishValidationError";
  }
}

export class InstagramPublishProviderError extends PlatformPublishProviderError {
  constructor(input: {
    message: string;
    retryClass: PublishRetryClass;
    providerErrorCode?: string | null;
    httpStatus?: number;
    isUncertain?: boolean;
  }) {
    super(input);
    this.name = "InstagramPublishProviderError";
  }
}

const publishingLimitSchema = z.object({
  data: z
    .array(
      z.object({
        quota_usage: z.number().int().nonnegative().optional(),
        config: z
          .object({
            quota_total: z.number().int().nonnegative().optional(),
            quota_duration: z.number().int().positive().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

const containerCreateSchema = z.object({
  id: z.string().min(1),
});

const containerStatusSchema = z.object({
  id: z.string().optional(),
  status_code: z.enum(["EXPIRED", "ERROR", "FINISHED", "IN_PROGRESS", "PUBLISHED"]).optional(),
  status: z.string().optional(),
});

const mediaPublishSchema = z.object({
  id: z.string().min(1),
});

const mediaPermalinkSchema = z.object({
  id: z.string().optional(),
  permalink: z.string().url().optional(),
  shortcode: z.string().optional(),
});

function parseSafeHttpsUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractMetaErrorMeta(body: unknown): { code?: number; subcode?: number } {
  if (typeof body !== "object" || body === null || !("error" in body)) return {};
  const errObj = (body as { error?: { code?: unknown; error_subcode?: unknown } }).error;
  return {
    code: typeof errObj?.code === "number" ? errObj.code : undefined,
    subcode: typeof errObj?.error_subcode === "number" ? errObj.error_subcode : undefined,
  };
}

/**
 * Validates Stage 7 Instagram single-image feed publishing constraints before
 * acquiring claims or calling Meta. Fails closed for local storage assets
 * because Meta cannot fetch private local filesystem URLs.
 */
export function validateInstagramPublishPayload(input: {
  effectiveCaption: string;
  media: readonly {
    id: string;
    name: string;
    type: "IMAGE" | "VIDEO";
    mimeType: string;
    publicId?: string;
    url?: string;
    bytes?: number;
    width?: number | null;
    height?: number | null;
  }[];
}): ValidatedInstagramPublishPayload {
  const caption = input.effectiveCaption.trim();

  if (caption.length > INSTAGRAM_MAX_CAPTION_LENGTH) {
    throw new InstagramPublishValidationError(
      `Instagram caption exceeds the ${INSTAGRAM_MAX_CAPTION_LENGTH.toLocaleString()}-character limit.`,
    );
  }

  if (input.media.length === 0) {
    throw new InstagramPublishValidationError(
      "Instagram feed posts require a single image attachment.",
    );
  }

  if (input.media.some((item) => item.type === "VIDEO")) {
    throw new InstagramPublishValidationError(
      "Instagram Reels, Stories, and video publishing are not supported yet in Stage 7.",
    );
  }

  if (input.media.length > 1) {
    throw new InstagramPublishValidationError(
      "Stage 7 Instagram publishing supports single-image feed posts only. Remove extra images to publish.",
    );
  }

  const photo = input.media[0];
  const normalizedMime = photo.mimeType.toLowerCase();
  if (!ALLOWED_SOURCE_IMAGE_MIMES.has(normalizedMime)) {
    throw new InstagramPublishValidationError(
      `Unsupported image format (${photo.mimeType}) for Instagram publishing. Use JPEG, PNG, or WebP.`,
    );
  }

  const publicId = photo.publicId ?? "";
  const url = photo.url ?? "";
  if (publicId.startsWith("local:") || !parseSafeHttpsUrl(url)) {
    throw new InstagramPublishValidationError(
      "Instagram requires images hosted on a publicly reachable HTTPS URL (Cloudinary). Local development storage cannot be fetched by Meta.",
    );
  }

  if (
    typeof photo.width === "number" &&
    photo.width > 0 &&
    typeof photo.height === "number" &&
    photo.height > 0
  ) {
    const ratio = photo.width / photo.height;
    if (ratio < INSTAGRAM_MIN_ASPECT_RATIO || ratio > INSTAGRAM_MAX_ASPECT_RATIO) {
      throw new InstagramPublishValidationError(
        "Instagram feed images must have an aspect ratio between 4:5 (portrait) and 1.91:1 (landscape). Use Adapt image in Media Library to crop it.",
      );
    }
  }

  const exceedsByteCap = typeof photo.bytes === "number" && photo.bytes > INSTAGRAM_MAX_IMAGE_BYTES;

  return {
    kind: "image",
    caption,
    photoMediaId: photo.id,
    sourceMimeType: normalizedMime,
    sourceUrl: url,
    sourcePublicId: publicId,
    needsJpegConversion: normalizedMime !== "image/jpeg" || exceedsByteCap,
  };
}

/**
 * Classifies Instagram Graph API errors into sanitized, token-free user messages
 * and explicit `PublishRetryClass` values. Network/timeout failures are ONLY
 * marked `UNCERTAIN` during the final `media_publish` call; earlier read-only
 * or container-creation failures remain safely retryable (`TRANSIENT`).
 */
export function classifyInstagramError(input: {
  status?: number;
  code?: number;
  subcode?: number;
  isNetworkOrTimeout?: boolean;
  phase: InstagramPublishPhase;
}): { retryClass: PublishRetryClass; message: string; isUncertain: boolean } {
  if (input.isNetworkOrTimeout) {
    if (input.phase === "publish") {
      return {
        retryClass: "UNCERTAIN",
        isUncertain: true,
        message:
          "Network error or timeout occurred while publishing to Instagram. Verify on Instagram before retrying to avoid duplicate posts.",
      };
    }
    return {
      retryClass: "TRANSIENT",
      isUncertain: false,
      message:
        "Temporary network error while preparing the Instagram post. Nothing was published; you may safely retry.",
    };
  }

  if (input.code === 190) {
    return {
      retryClass: "AUTH_REQUIRED",
      isUncertain: false,
      message:
        "Instagram authorization expired or was revoked. Reconnect your Instagram account and try again.",
    };
  }

  if (input.code === 10 || input.code === 200) {
    return {
      retryClass: "PERMANENT",
      isUncertain: false,
      message:
        "Missing Instagram publishing permission (instagram_content_publish). Enable publishing in Channels.",
    };
  }

  if (input.subcode === 2207042) {
    return {
      retryClass: "RATE_LIMITED",
      isUncertain: false,
      message:
        "Instagram daily publishing limit has been reached for this account. Wait before trying again.",
    };
  }

  if (
    input.code === 4 ||
    input.code === 17 ||
    input.code === 32 ||
    input.code === 613 ||
    input.status === 429
  ) {
    return {
      retryClass: "RATE_LIMITED",
      isUncertain: false,
      message: "Instagram rate limit reached. Wait before trying again.",
    };
  }

  if (input.subcode === 2207004) {
    return {
      retryClass: "PERMANENT",
      isUncertain: false,
      message: "Image exceeds Instagram's 8 MB maximum file size.",
    };
  }

  if (input.subcode === 2207005 || input.code === 36001) {
    return {
      retryClass: "PERMANENT",
      isUncertain: false,
      message: "Instagram rejected the image format. A valid JPEG image is required.",
    };
  }

  if (input.subcode === 2207009) {
    return {
      retryClass: "PERMANENT",
      isUncertain: false,
      message:
        "Instagram rejected the image aspect ratio. Crop it between 4:5 and 1.91:1 in Media Library.",
    };
  }

  if (input.subcode === 2207052) {
    return {
      retryClass: "PERMANENT",
      isUncertain: false,
      message:
        "Instagram could not download the image from its HTTPS URL. Ensure the asset is reachable.",
    };
  }

  if (input.subcode === 2207008) {
    return {
      retryClass: "TRANSIENT",
      isUncertain: false,
      message: "Instagram media container expired before publishing. You may safely retry.",
    };
  }

  if ((input.status && input.status >= 500) || input.code === 1 || input.code === 2) {
    return {
      retryClass: "TRANSIENT",
      isUncertain: false,
      message: "Instagram Graph API returned a temporary error. You may safely retry.",
    };
  }

  if (input.code === 100) {
    return {
      retryClass: "PERMANENT",
      isUncertain: false,
      message: "Instagram rejected the account ID or post payload.",
    };
  }

  return {
    retryClass: "PERMANENT",
    isUncertain: false,
    message: "Instagram rejected the publishing request.",
  };
}

/**
 * Queries Meta's `content_publishing_limit` endpoint using the real account
 * token and never fabricates quota usage or totals.
 */
export async function fetchInstagramPublishingLimit(
  input: {
    igUserId: string;
    accessToken: string;
    graphVersion?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<InstagramPublishingLimit> {
  const graphVersion = input.graphVersion ?? getMetaGraphApiVersion();
  const url = new URL(
    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(input.igUserId)}/content_publishing_limit`,
  );
  url.searchParams.set("fields", "quota_usage,config");

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${input.accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    const classified = classifyInstagramError({ isNetworkOrTimeout: true, phase: "preflight" });
    throw new InstagramPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      isUncertain: classified.isUncertain,
    });
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    const classified = classifyInstagramError({ status: res.status, phase: "preflight" });
    throw new InstagramPublishProviderError({
      message: "Unexpected non-JSON response while checking Instagram publishing limit.",
      retryClass: res.status >= 500 ? "TRANSIENT" : classified.retryClass,
      httpStatus: res.status,
      isUncertain: false,
    });
  }

  if (!res.ok) {
    const { code, subcode } = extractMetaErrorMeta(body);
    const classified = classifyInstagramError({
      status: res.status,
      code,
      subcode,
      phase: "preflight",
    });
    throw new InstagramPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      providerErrorCode: code !== undefined ? String(code) : String(res.status),
      httpStatus: res.status,
      isUncertain: false,
    });
  }

  const parsed = publishingLimitSchema.safeParse(body);
  const entry = parsed.success ? parsed.data.data?.[0] : undefined;
  const quotaUsage = typeof entry?.quota_usage === "number" ? entry.quota_usage : null;
  const quotaTotal =
    typeof entry?.config?.quota_total === "number" ? entry.config.quota_total : null;
  const quotaDuration =
    typeof entry?.config?.quota_duration === "number" ? entry.config.quota_duration : null;

  if (quotaUsage !== null && quotaTotal !== null && quotaUsage >= quotaTotal) {
    throw new InstagramPublishProviderError({
      message: `Instagram publishing limit reached (${quotaUsage}/${quotaTotal} posts used in the current window). Wait before trying again.`,
      retryClass: "RATE_LIMITED",
      providerErrorCode: "PUBLISHING_LIMIT_REACHED",
      isUncertain: false,
    });
  }

  return { quotaUsage, quotaTotal, quotaDuration };
}

async function fetchInstagramPermalinkUrl(
  graphVersion: string,
  publishedMediaId: string,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  try {
    const url = new URL(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(publishedMediaId)}`,
    );
    url.searchParams.set("fields", "permalink,shortcode");
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = mediaPermalinkSchema.safeParse(json);
    if (!parsed.success) return null;
    return parseSafeHttpsUrl(parsed.data.permalink);
  } catch {
    return null;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Publishes a single-image Instagram feed post using the Meta Graph API
 * (`graph.facebook.com`) with a per-customer Business Integration System User
 * Access Token:
 *   1. Preflight `GET /{ig-user-id}/content_publishing_limit`
 *   2. `POST /{ig-user-id}/media` (create container)
 *   3. Bounded `GET /{container-id}?fields=status_code,status` polling
 *   4. `onBeforeDispatch` fencing marker (outside network try/catch)
 *   5. `POST /{ig-user-id}/media_publish`
 *   6. Best-effort `GET /{media-id}?fields=permalink,shortcode`
 *
 * Never fabricates media IDs or permalink URLs. Never logs access tokens.
 */
export async function publishToInstagramFeed(
  input: {
    igUserId: string;
    accessToken: string;
    imageUrl: string;
    caption: string;
    onBeforeDispatch?: () => Promise<void>;
    pollMaxAttempts?: number;
    pollIntervalMs?: number;
    pollTimeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<InstagramPublishResult> {
  const safeImageUrl = parseSafeHttpsUrl(input.imageUrl);
  if (!safeImageUrl) {
    throw new InstagramPublishValidationError(
      "Instagram requires a valid publicly reachable HTTPS image URL.",
    );
  }

  const graphVersion = getMetaGraphApiVersion();
  const sleep = input.sleep ?? defaultSleep;
  const maxAttempts = input.pollMaxAttempts ?? DEFAULT_IG_POLL_MAX_ATTEMPTS;
  const pollIntervalMs = input.pollIntervalMs ?? DEFAULT_IG_POLL_INTERVAL_MS;
  const pollTimeoutMs = input.pollTimeoutMs ?? DEFAULT_IG_POLL_TIMEOUT_MS;

  // 1. Preflight publishing limit check (read-only, nothing dispatched).
  const limit = await fetchInstagramPublishingLimit(
    { igUserId: input.igUserId, accessToken: input.accessToken, graphVersion },
    fetchImpl,
  );

  // 2. Create media container.
  const containerForm = new URLSearchParams();
  containerForm.set("image_url", safeImageUrl);
  if (input.caption.length > 0) {
    containerForm.set("caption", input.caption);
  }

  let containerRes: Response;
  try {
    containerRes = await fetchImpl(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(input.igUserId)}/media`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: containerForm.toString(),
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      },
    );
  } catch {
    const classified = classifyInstagramError({ isNetworkOrTimeout: true, phase: "container" });
    throw new InstagramPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      isUncertain: false,
    });
  }

  let containerBody: unknown;
  try {
    containerBody = await containerRes.json();
  } catch {
    throw new InstagramPublishProviderError({
      message: "Unexpected non-JSON response while creating Instagram media container.",
      retryClass: containerRes.status >= 500 ? "TRANSIENT" : "PERMANENT",
      httpStatus: containerRes.status,
      isUncertain: false,
    });
  }

  if (!containerRes.ok) {
    const { code, subcode } = extractMetaErrorMeta(containerBody);
    const classified = classifyInstagramError({
      status: containerRes.status,
      code,
      subcode,
      phase: "container",
    });
    throw new InstagramPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      providerErrorCode:
        subcode !== undefined
          ? String(subcode)
          : code !== undefined
            ? String(code)
            : String(containerRes.status),
      httpStatus: containerRes.status,
      isUncertain: false,
    });
  }

  const parsedContainer = containerCreateSchema.safeParse(containerBody);
  if (!parsedContainer.success) {
    throw new InstagramPublishProviderError({
      message: "Instagram did not return a valid media container ID.",
      retryClass: "TRANSIENT",
      providerErrorCode: "CONTAINER_MISSING_ID",
      isUncertain: false,
    });
  }
  const containerId = parsedContainer.data.id;

  // 3. Bounded container status polling.
  const pollDeadline = Date.now() + pollTimeoutMs;
  let containerReady = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (Date.now() > pollDeadline) {
      break;
    }

    const statusUrl = new URL(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(containerId)}`,
    );
    statusUrl.searchParams.set("fields", "status_code,status");

    let statusRes: Response;
    try {
      statusRes = await fetchImpl(statusUrl, {
        method: "GET",
        headers: { Authorization: `Bearer ${input.accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      const classified = classifyInstagramError({ isNetworkOrTimeout: true, phase: "poll" });
      throw new InstagramPublishProviderError({
        message: classified.message,
        retryClass: classified.retryClass,
        isUncertain: false,
      });
    }

    let statusBody: unknown;
    try {
      statusBody = await statusRes.json();
    } catch {
      throw new InstagramPublishProviderError({
        message: "Unexpected non-JSON response while checking Instagram media status.",
        retryClass: "TRANSIENT",
        httpStatus: statusRes.status,
        isUncertain: false,
      });
    }

    if (!statusRes.ok) {
      const { code, subcode } = extractMetaErrorMeta(statusBody);
      const classified = classifyInstagramError({
        status: statusRes.status,
        code,
        subcode,
        phase: "poll",
      });
      throw new InstagramPublishProviderError({
        message: classified.message,
        retryClass: classified.retryClass,
        providerErrorCode: code !== undefined ? String(code) : String(statusRes.status),
        httpStatus: statusRes.status,
        isUncertain: false,
      });
    }

    const parsedStatus = containerStatusSchema.safeParse(statusBody);
    const statusCode = parsedStatus.success ? parsedStatus.data.status_code : undefined;

    if (statusCode === "FINISHED") {
      containerReady = true;
      break;
    }
    if (statusCode === "ERROR") {
      throw new InstagramPublishProviderError({
        message: "Instagram failed to process the uploaded image container.",
        retryClass: "PERMANENT",
        providerErrorCode: "CONTAINER_ERROR",
        isUncertain: false,
      });
    }
    if (statusCode === "EXPIRED") {
      throw new InstagramPublishProviderError({
        message: "Instagram media container expired before publishing. You may safely retry.",
        retryClass: "TRANSIENT",
        providerErrorCode: "CONTAINER_EXPIRED",
        isUncertain: false,
      });
    }
    if (statusCode === "PUBLISHED") {
      throw new InstagramPublishProviderError({
        message:
          "Instagram reported this container as already published. Verify on Instagram before retrying.",
        retryClass: "UNCERTAIN",
        providerErrorCode: "CONTAINER_ALREADY_PUBLISHED",
        isUncertain: true,
      });
    }

    // Wait before polling again if attempts and timeout remain.
    if (attempt < maxAttempts - 1 && Date.now() + pollIntervalMs <= pollDeadline) {
      await sleep(pollIntervalMs);
    }
  }

  if (!containerReady) {
    throw new InstagramPublishProviderError({
      message:
        "Instagram did not finish processing the image within the timeout window. Nothing was published; you may safely retry.",
      retryClass: "TRANSIENT",
      providerErrorCode: "CONTAINER_TIMEOUT",
      isUncertain: false,
    });
  }

  // 4. Pre-dispatch fencing hook runs strictly outside the network catch block
  // right before `media_publish` so pre-dispatch failures remain safely retryable.
  if (input.onBeforeDispatch) {
    await input.onBeforeDispatch();
  }

  // 5. Publish the FINISHED container.
  const publishForm = new URLSearchParams();
  publishForm.set("creation_id", containerId);

  let publishRes: Response;
  try {
    publishRes = await fetchImpl(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(input.igUserId)}/media_publish`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: publishForm.toString(),
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      },
    );
  } catch {
    const classified = classifyInstagramError({ isNetworkOrTimeout: true, phase: "publish" });
    throw new InstagramPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      isUncertain: true,
    });
  }

  let publishBody: unknown;
  try {
    publishBody = await publishRes.json();
  } catch {
    const isAmbiguous = publishRes.ok || publishRes.status >= 500;
    const classified = classifyInstagramError({ status: publishRes.status, phase: "publish" });
    throw new InstagramPublishProviderError({
      message: isAmbiguous
        ? "Instagram returned an unreadable response after accepting the publish request. Verify on Instagram before retrying to avoid duplicate posts."
        : "Unexpected non-JSON response from Instagram Graph API.",
      retryClass: isAmbiguous ? "UNCERTAIN" : classified.retryClass,
      httpStatus: publishRes.status,
      isUncertain: isAmbiguous,
    });
  }

  if (!publishRes.ok) {
    const { code, subcode } = extractMetaErrorMeta(publishBody);
    const classified = classifyInstagramError({
      status: publishRes.status,
      code,
      subcode,
      phase: "publish",
    });
    throw new InstagramPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      providerErrorCode:
        subcode !== undefined
          ? String(subcode)
          : code !== undefined
            ? String(code)
            : String(publishRes.status),
      httpStatus: publishRes.status,
      isUncertain: false,
    });
  }

  const parsedPublish = mediaPublishSchema.safeParse(publishBody);
  if (!parsedPublish.success) {
    throw new InstagramPublishProviderError({
      message: "Instagram did not return a valid published media ID.",
      retryClass: "UNCERTAIN",
      providerErrorCode: "PUBLISH_MISSING_ID",
      isUncertain: true,
    });
  }
  const platformPostId = parsedPublish.data.id;

  // 6. Best-effort permalink lookup (never fabricated).
  const platformPostUrl = await fetchInstagramPermalinkUrl(
    graphVersion,
    platformPostId,
    input.accessToken,
    fetchImpl,
  );

  return {
    platformPostId,
    platformPostUrl,
    responseMeta: {
      endpoint: "media_publish",
      containerId,
      graphVersion,
      ...(limit.quotaUsage !== null ? { quotaUsage: limit.quotaUsage } : {}),
      ...(limit.quotaTotal !== null ? { quotaTotal: limit.quotaTotal } : {}),
    },
  };
}
