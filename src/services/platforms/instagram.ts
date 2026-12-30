import "server-only";
import { randomBytes } from "node:crypto";
import { getCloudinaryConfig, isInstagramIntegrationConfigured } from "@/config/env";
import { getPlatformCapabilities } from "@/config/platforms";
import { validatePostForTargets } from "@/lib/platform-validation";
import {
  hasInstagramPublishCapability,
  verifyInstagramAccountAccess,
} from "@/services/integrations/instagram-oauth";
import {
  ImageProcessingError,
  prepareInstagramFeedImageBuffer,
} from "@/services/media/image-processor";
import { CloudinaryMediaStorageProvider } from "@/services/media/storage";
import {
  INSTAGRAM_MAX_ASPECT_RATIO,
  INSTAGRAM_MAX_IMAGE_BYTES,
  INSTAGRAM_MIN_ASPECT_RATIO,
  InstagramPublishProviderError,
  InstagramPublishValidationError,
  publishToInstagramFeed,
  validateInstagramPublishPayload,
  type ValidatedInstagramPublishPayload,
} from "@/services/publishing/instagram-publisher";
import {
  PlatformUnsupportedOperationError,
  type PlatformDerivativeUploader,
  type PlatformIntegration,
} from "./types";

const capabilities = getPlatformCapabilities("INSTAGRAM");

function createDefaultCloudinaryDerivativeUploader(
  fetchImpl: typeof fetch,
): PlatformDerivativeUploader {
  return async ({ organizationId, buffer, mimeType, extension }) => {
    const cloudinary = getCloudinaryConfig();
    if (!cloudinary) {
      throw new InstagramPublishValidationError(
        "Cloudinary must be configured to upload adapted or JPEG-optimized images for Instagram publishing.",
      );
    }
    const provider = new CloudinaryMediaStorageProvider(cloudinary, fetchImpl);
    const tempMediaId = `igtmp_${randomBytes(10).toString("hex")}`;
    const uploaded = await provider.put({
      mediaId: tempMediaId,
      organizationId,
      buffer,
      mimeType,
      extension,
    });
    return {
      url: uploaded.url,
      cleanup: async () => {
        await provider.delete(uploaded.publicId, organizationId).catch(() => {});
      },
    };
  };
}

export const instagramPlatformIntegration: PlatformIntegration = {
  platform: "INSTAGRAM",
  capabilities,
  connection: {
    isImplemented: true,
    isConfigured: isInstagramIntegrationConfigured,
    connectPath: capabilities.connectPath,
    reconnectPath: capabilities.reconnectPath,
    publishUpgradePath: capabilities.publishUpgradePath,
  },
  async verifyAccount(input, overrides) {
    const verifyFn = overrides?.verifyInstagramAccount ?? verifyInstagramAccountAccess;
    // System User Access Tokens configured with `Never` expiration do not use
    // Instagram Login's 60-day `ig_refresh_token` endpoint.
    const verified = await verifyFn(input.platformAccountId, input.accessToken);
    return {
      displayName: verified.displayName,
      handle: verified.username,
      avatarUrl: verified.avatarUrl,
      accountType: verified.accountType,
    };
  },
  validateContent(input) {
    return validatePostForTargets({
      content: input.content,
      targets: [
        {
          socialAccountId: input.socialAccountId,
          platform: "INSTAGRAM",
          displayName: input.displayName,
          contentOverride: input.contentOverride,
        },
      ],
      media: input.media,
    });
  },
  evaluatePublishAuth(account) {
    if (account.status !== "ACTIVE" || account.lastVerifiedAt === null) {
      return {
        ready: false,
        state: "connected_not_authorized_for_publishing",
        label: "Reconnect required",
        reason: "Reconnect this Instagram account before publishing.",
        canUpgrade: false,
        upgradePath: null,
      };
    }

    if (account.tokenExpiresAt && account.tokenExpiresAt.getTime() <= Date.now()) {
      return {
        ready: false,
        state: "connected_not_authorized_for_publishing",
        label: "Reconnect required",
        reason: "Instagram authorization expired. Reconnect this account in Channels.",
        canUpgrade: false,
        upgradePath: null,
      };
    }

    if (!isInstagramIntegrationConfigured()) {
      return {
        ready: false,
        state: "planned_unavailable",
        label: "Publishing unavailable (not configured)",
        reason:
          "Instagram publishing is unavailable because Instagram OAuth is not configured on this server.",
        canUpgrade: false,
        upgradePath: null,
      };
    }

    const cap = hasInstagramPublishCapability({
      scopes: account.scopes,
      accountType: account.accountType,
    });
    if (cap.invalidAccountType) {
      return {
        ready: false,
        state: "connected_not_authorized_for_publishing",
        label: "Professional account required",
        reason:
          "Instagram publishing requires a verified Professional account (Business or Creator).",
        canUpgrade: false,
        upgradePath: null,
      };
    }
    if (cap.missingScope) {
      return {
        ready: false,
        state: "connected_not_authorized_for_publishing",
        label: "Publishing permission missing",
        reason:
          "Missing Instagram publishing permission (instagram_content_publish). Enable publishing in Channels.",
        canUpgrade: true,
        upgradePath: capabilities.publishUpgradePath,
      };
    }

    return {
      ready: true,
      state: "ready_for_publishing",
      label: "Ready to publish",
      reason: null,
      canUpgrade: false,
      upgradePath: null,
    };
  },
  validatePublishPayload(input) {
    return validateInstagramPublishPayload(input);
  },
  async publish(input) {
    const payload = input.validatedPayload as ValidatedInstagramPublishPayload;
    const mediaItem = input.media.find((m) => m.id === payload.photoMediaId);
    if (!mediaItem) {
      throw new InstagramPublishProviderError({
        retryClass: "PERMANENT",
        providerErrorCode: "MEDIA_NOT_FOUND",
        message: "Attached image could not be found in this workspace.",
      });
    }

    let imageUrl = mediaItem.url;
    let cleanupDerivative: (() => Promise<void>) | null = null;

    const needsProcessing =
      payload.needsAspectAdaptation ||
      payload.needsJpegConversion ||
      payload.dimensionsUnknown;

    if (needsProcessing) {
      let sourceBuffer: Buffer;
      try {
        const readResult = await input.readMedia({
          publicId: mediaItem.publicId,
          organizationId: input.organizationId,
          url: mediaItem.url,
        });
        sourceBuffer = readResult.buffer;
      } catch {
        throw new InstagramPublishProviderError({
          retryClass: "TRANSIENT",
          providerErrorCode: "MEDIA_READ_FAILED",
          message: "Could not read attached media from workspace storage.",
        });
      }

      let prepared: Awaited<ReturnType<typeof prepareInstagramFeedImageBuffer>>;
      try {
        prepared = await prepareInstagramFeedImageBuffer({ buffer: sourceBuffer });
      } catch (err) {
        if (err instanceof ImageProcessingError) {
          throw new InstagramPublishValidationError(err.message);
        }
        throw new InstagramPublishValidationError(
          "Could not process this image for Instagram. Please try a different image.",
        );
      }

      if (prepared.bytes > INSTAGRAM_MAX_IMAGE_BYTES) {
        throw new InstagramPublishValidationError(
          "Adapted image exceeds Instagram's 8 MB maximum file size even after JPEG optimization.",
        );
      }

      const ratio = prepared.width / prepared.height;
      if (ratio < INSTAGRAM_MIN_ASPECT_RATIO || ratio > INSTAGRAM_MAX_ASPECT_RATIO) {
        throw new InstagramPublishValidationError(
          "Adapted image dimensions could not meet Instagram's supported aspect-ratio range (4:5 to 1.91:1).",
        );
      }

      if (prepared.modified) {
        const uploader =
          input.uploadPublishDerivative ??
          createDefaultCloudinaryDerivativeUploader(input.fetchImpl);
        try {
          const uploaded = await uploader({
            organizationId: input.organizationId,
            buffer: prepared.buffer,
            mimeType: "image/jpeg",
            extension: "jpg",
          });
          imageUrl = uploaded.url;
          cleanupDerivative = uploaded.cleanup;
        } catch (err) {
          if (err instanceof InstagramPublishValidationError) throw err;
          throw new InstagramPublishProviderError({
            retryClass: "TRANSIENT",
            providerErrorCode: "DERIVATIVE_UPLOAD_FAILED",
            message: "Could not upload the Instagram-adapted image right now. You may safely retry.",
            isUncertain: false,
          });
        }
      }
    }

    try {
      return await publishToInstagramFeed(
        {
          igUserId: input.platformAccountId,
          accessToken: input.accessToken,
          imageUrl,
          caption: payload.caption,
          onBeforeDispatch: input.onBeforeDispatch,
          sleep: input.sleep,
        },
        input.fetchImpl,
      );
    } finally {
      if (cleanupDerivative) {
        await cleanupDerivative().catch(() => {});
      }
    }
  },
  analytics: {
    isSupported: false,
    async fetchAccountMetrics() {
      throw new PlatformUnsupportedOperationError("INSTAGRAM", "analytics");
    },
  },
};
