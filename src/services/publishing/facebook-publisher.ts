import "server-only";
import { z } from "zod";
import { getMetaGraphApiVersion } from "@/config/env";
import type { PublishRetryClass } from "@/generated/prisma/enums";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/schemas/media";

const ALLOWED_PHOTO_MIMES = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);
const FACEBOOK_MAX_MESSAGE_LENGTH = 5000;

export type FacebookPublishKind = "text" | "link" | "photo";

export type ValidatedFacebookPublishPayload = {
  kind: FacebookPublishKind;
  message: string;
  link: string | null;
  photoMediaId: string | null;
};

export type FacebookPublishResult = {
  platformPostId: string;
  platformPostUrl: string | null;
  responseMeta: Record<string, unknown>;
};

export class FacebookPublishValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FacebookPublishValidationError";
  }
}

export class FacebookPublishProviderError extends Error {
  readonly retryClass: PublishRetryClass;
  readonly providerErrorCode: string | null;
  readonly httpStatus?: number;
  readonly isUncertain: boolean;

  constructor(input: {
    message: string;
    retryClass: PublishRetryClass;
    providerErrorCode?: string | null;
    httpStatus?: number;
    isUncertain?: boolean;
  }) {
    super(input.message);
    this.name = "FacebookPublishProviderError";
    this.retryClass = input.retryClass;
    this.providerErrorCode = input.providerErrorCode ?? null;
    this.httpStatus = input.httpStatus;
    this.isUncertain = input.isUncertain ?? input.retryClass === "UNCERTAIN";
  }
}

const feedResponseSchema = z.object({
  id: z.string().min(1),
});

const photoResponseSchema = z.object({
  id: z.string().min(1).optional(),
  post_id: z.string().min(1).optional(),
});

const permalinkResponseSchema = z.object({
  id: z.string().optional(),
  permalink_url: z.string().url().optional(),
});

/**
 * Safely extracts the first valid http(s) URL from caption text for link posts.
 * Strips common trailing punctuation so sentence-ending URLs validate cleanly.
 */
export function extractFirstHttpUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  const cleaned = match[0].replace(/[.,;:!?)\]]+$/, "");
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates that a post + media set matches Stage F1 Facebook Page publishing
 * capabilities before acquiring any claim or sending an external Meta request.
 * Never silently drops unsupported attachments.
 */
export function validateFacebookPublishPayload(input: {
  effectiveCaption: string;
  media: readonly {
    id: string;
    name: string;
    type: "IMAGE" | "VIDEO";
    mimeType: string;
  }[];
}): ValidatedFacebookPublishPayload {
  const message = input.effectiveCaption.trim();

  if (message.length > FACEBOOK_MAX_MESSAGE_LENGTH) {
    throw new FacebookPublishValidationError(
      `Facebook caption exceeds the ${FACEBOOK_MAX_MESSAGE_LENGTH.toLocaleString()}-character composer limit.`,
    );
  }

  if (input.media.some((item) => item.type === "VIDEO")) {
    throw new FacebookPublishValidationError(
      "Video publishing to Facebook Pages is not supported yet in Stage F1.",
    );
  }

  if (input.media.length > 1) {
    throw new FacebookPublishValidationError(
      "Stage F1 Facebook publishing supports text, link, and single-image posts. Remove extra images to publish.",
    );
  }

  if (input.media.length === 1) {
    const photo = input.media[0];
    if (!ALLOWED_PHOTO_MIMES.has(photo.mimeType.toLowerCase())) {
      throw new FacebookPublishValidationError(
        `Unsupported image format (${photo.mimeType}) for Facebook Page publishing. Use JPEG, PNG, or WebP.`,
      );
    }
    return {
      kind: "photo",
      message,
      link: null,
      photoMediaId: photo.id,
    };
  }

  if (message.length === 0) {
    throw new FacebookPublishValidationError(
      "Caption text or an image attachment is required to publish to a Facebook Page.",
    );
  }

  const link = extractFirstHttpUrl(message);
  return {
    kind: link ? "link" : "text",
    message,
    link,
    photoMediaId: null,
  };
}

/**
 * Classifies Meta Graph API errors into safe, token-free user messages and
 * retry categories. Ambiguous network/timeout errors are marked `UNCERTAIN`
 * so the system never blindly retries and duplicates an external post.
 */
export function classifyFacebookError(input: {
  status?: number;
  code?: number;
  subcode?: number;
  isNetworkOrTimeout?: boolean;
}): { retryClass: PublishRetryClass; message: string } {
  if (input.isNetworkOrTimeout) {
    return {
      retryClass: "UNCERTAIN",
      message:
        "Network error or timeout occurred after sending the request to Meta. Verify on Facebook before retrying to avoid duplicate posts.",
    };
  }

  if (input.code === 190) {
    return {
      retryClass: "AUTH_REQUIRED",
      message:
        "Facebook authorization expired or was revoked. Reconnect your Facebook Page and try again.",
    };
  }

  if (input.code === 200 || input.code === 10 || input.code === 283) {
    return {
      retryClass: "PERMANENT",
      message:
        "Missing Facebook Page publishing permission (pages_manage_posts / CREATE_CONTENT). Enable publishing permission in Social Accounts.",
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
      message: "Facebook rate limit reached. Wait before trying again.",
    };
  }

  if ((input.status && input.status >= 500) || input.code === 1 || input.code === 2) {
    return {
      retryClass: "TRANSIENT",
      message: "Meta Graph API returned a temporary error. You may safely retry.",
    };
  }

  if (input.code === 100) {
    return {
      retryClass: "PERMANENT",
      message: "Facebook rejected the Page ID or post payload.",
    };
  }

  return {
    retryClass: "PERMANENT",
    message: "Facebook rejected the publishing request.",
  };
}

function extractMetaErrorMeta(body: unknown): { code?: number; subcode?: number } {
  if (typeof body !== "object" || body === null || !("error" in body)) return {};
  const errObj = (body as { error?: { code?: unknown; error_subcode?: unknown } }).error;
  return {
    code: typeof errObj?.code === "number" ? errObj.code : undefined,
    subcode: typeof errObj?.error_subcode === "number" ? errObj.error_subcode : undefined,
  };
}

function parseSafeHttpsPermalink(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchFacebookPermalinkUrl(
  graphVersion: string,
  platformPostId: string,
  pageAccessToken: string,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  try {
    const url = new URL(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(platformPostId)}`,
    );
    url.searchParams.set("fields", "permalink_url");
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${pageAccessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = permalinkResponseSchema.safeParse(json);
    if (!parsed.success) return null;
    return parseSafeHttpsPermalink(parsed.data.permalink_url);
  } catch {
    return null;
  }
}

/**
 * Publishes a validated text, link, or single-image post to an authorized
 * Facebook Page using the official Meta Graph API and a Page Access Token.
 * Never fabricates platform post IDs or permalink URLs.
 */
export async function publishToFacebookPage(
  input: {
    pageId: string;
    pageAccessToken: string;
    payload: {
      kind: FacebookPublishKind;
      message: string;
      link: string | null;
      image?: { buffer: Buffer; mimeType: string; filename: string };
    };
    onBeforeDispatch?: () => Promise<void>;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<FacebookPublishResult> {
  const graphVersion = getMetaGraphApiVersion();
  const isPhoto = input.payload.kind === "photo";
  const endpointPath = isPhoto
    ? `/${encodeURIComponent(input.pageId)}/photos`
    : `/${encodeURIComponent(input.pageId)}/feed`;
  const endpointUrl = `https://graph.facebook.com/${graphVersion}${endpointPath}`;

  let requestInit: RequestInit;
  if (isPhoto) {
    if (!input.payload.image) {
      throw new FacebookPublishValidationError(
        "Image binary payload is missing for Facebook photo publication.",
      );
    }
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(input.payload.image.buffer)], {
      type: input.payload.image.mimeType,
    });
    formData.append("source", blob, input.payload.image.filename);
    formData.append("published", "true");
    if (input.payload.message.length > 0) {
      formData.append("message", input.payload.message);
    }
    requestInit = {
      method: "POST",
      headers: { Authorization: `Bearer ${input.pageAccessToken}` },
      body: formData,
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    };
  } else {
    const form = new URLSearchParams();
    form.set("message", input.payload.message);
    form.set("published", "true");
    if (input.payload.link) {
      form.set("link", input.payload.link);
    }
    requestInit = {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.pageAccessToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    };
  }

  // Fencing hook runs strictly before external dispatch and outside the network catch block
  // so pre-dispatch failures are never misclassified as UNCERTAIN provider timeouts.
  if (input.onBeforeDispatch) {
    await input.onBeforeDispatch();
  }

  let res: Response;
  try {
    res = await fetchImpl(endpointUrl, requestInit);
  } catch (err) {
    if (err instanceof FacebookPublishValidationError) throw err;
    const classified = classifyFacebookError({ isNetworkOrTimeout: true });
    throw new FacebookPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      isUncertain: true,
    });
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    const isAmbiguous = res.ok || res.status >= 500;
    const classified = classifyFacebookError({ status: res.status });
    throw new FacebookPublishProviderError({
      message: isAmbiguous
        ? "Meta Graph API returned an unreadable response after accepting the request. Verify on Facebook before retrying to avoid duplicate posts."
        : "Unexpected non-JSON response from Meta Graph API.",
      retryClass: isAmbiguous ? "UNCERTAIN" : classified.retryClass,
      httpStatus: res.status,
      isUncertain: isAmbiguous,
    });
  }

  if (!res.ok) {
    const { code, subcode } = extractMetaErrorMeta(body);
    const classified = classifyFacebookError({ status: res.status, code, subcode });
    throw new FacebookPublishProviderError({
      message: classified.message,
      retryClass: classified.retryClass,
      providerErrorCode: code !== undefined ? String(code) : String(res.status),
      httpStatus: res.status,
      isUncertain: false,
    });
  }

  let platformPostId: string;
  let photoId: string | undefined;
  if (isPhoto) {
    const parsed = photoResponseSchema.safeParse(body);
    const resolvedId = parsed.success ? (parsed.data.post_id ?? parsed.data.id) : undefined;
    if (!resolvedId) {
      throw new FacebookPublishProviderError({
        message: "Meta Graph API did not return a valid Facebook post ID for the uploaded photo.",
        retryClass: "UNCERTAIN",
        isUncertain: true,
      });
    }
    photoId = parsed.data?.id;
    platformPostId = resolvedId;
  } else {
    const parsed = feedResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new FacebookPublishProviderError({
        message: "Meta Graph API did not return a valid Facebook post ID.",
        retryClass: "UNCERTAIN",
        isUncertain: true,
      });
    }
    platformPostId = parsed.data.id;
  }

  const platformPostUrl = await fetchFacebookPermalinkUrl(
    graphVersion,
    platformPostId,
    input.pageAccessToken,
    fetchImpl,
  );

  return {
    platformPostId,
    platformPostUrl,
    responseMeta: {
      endpoint: isPhoto ? "photos" : "feed",
      kind: input.payload.kind,
      graphVersion,
      ...(photoId ? { photoId } : {}),
    },
  };
}
