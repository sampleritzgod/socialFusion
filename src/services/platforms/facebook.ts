import "server-only";
import { isFacebookIntegrationConfigured } from "@/config/env";
import { getPlatformCapabilities } from "@/config/platforms";
import { validatePostForTargets } from "@/lib/platform-validation";
import {
  hasFacebookPublishCapability,
  verifyFacebookPageAccess,
} from "@/services/integrations/facebook-oauth";
import {
  FacebookPublishProviderError,
  publishToFacebookPage,
  validateFacebookPublishPayload,
  type ValidatedFacebookPublishPayload,
} from "@/services/publishing/facebook-publisher";
import {
  PlatformUnsupportedOperationError,
  type PlatformIntegration,
} from "./types";

const capabilities = getPlatformCapabilities("FACEBOOK");

export const facebookPlatformIntegration: PlatformIntegration = {
  platform: "FACEBOOK",
  capabilities,
  connection: {
    isImplemented: true,
    isConfigured: isFacebookIntegrationConfigured,
    connectPath: capabilities.connectPath,
    reconnectPath: capabilities.reconnectPath,
    publishUpgradePath: capabilities.publishUpgradePath,
  },
  async verifyAccount(input, overrides) {
    const verifyFn = overrides?.verifyFacebookPage ?? verifyFacebookPageAccess;
    const verified = await verifyFn(input.platformAccountId, input.accessToken);
    return {
      displayName: verified.name,
      handle: verified.username,
      avatarUrl: verified.avatarUrl,
      accountType: verified.category ?? "PAGE",
    };
  },
  validateContent(input) {
    return validatePostForTargets({
      content: input.content,
      targets: [
        {
          socialAccountId: input.socialAccountId,
          platform: "FACEBOOK",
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
        reason: "Reconnect this Facebook Page before publishing.",
        canUpgrade: false,
        upgradePath: null,
      };
    }

    const cap = hasFacebookPublishCapability({
      scopes: account.scopes,
      pageTasks: account.pageTasks,
    });
    if (cap.missingScope) {
      return {
        ready: false,
        state: "connected_not_authorized_for_publishing",
        label: "Read-only",
        reason:
          "Missing Facebook publishing permission (pages_manage_posts). Enable publishing in Channels.",
        canUpgrade: true,
        upgradePath: capabilities.publishUpgradePath,
      };
    }
    if (cap.missingTask) {
      return {
        ready: false,
        state: "connected_not_authorized_for_publishing",
        label: "Read-only",
        reason: "Your Facebook account lacks the CREATE_CONTENT capability on this Page.",
        canUpgrade: false,
        upgradePath: null,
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
    return validateFacebookPublishPayload(input);
  },
  async publish(input) {
    const payload = input.validatedPayload as ValidatedFacebookPublishPayload;
    let imagePayload: { buffer: Buffer; mimeType: string; filename: string } | undefined;

    if (payload.kind === "photo" && payload.photoMediaId) {
      const mediaItem = input.media.find((m) => m.id === payload.photoMediaId);
      if (!mediaItem) {
        throw new FacebookPublishProviderError({
          retryClass: "PERMANENT",
          providerErrorCode: "MEDIA_NOT_FOUND",
          message: "Attached image could not be found in this workspace.",
        });
      }
      try {
        const readResult = await input.readMedia({
          publicId: mediaItem.publicId,
          organizationId: input.organizationId,
          url: mediaItem.url,
        });
        imagePayload = {
          buffer: readResult.buffer,
          mimeType: mediaItem.mimeType,
          filename: mediaItem.name,
        };
      } catch {
        throw new FacebookPublishProviderError({
          retryClass: "TRANSIENT",
          providerErrorCode: "MEDIA_READ_FAILED",
          message: "Could not read attached media from workspace storage.",
        });
      }
    }

    return publishToFacebookPage(
      {
        pageId: input.platformAccountId,
        pageAccessToken: input.accessToken,
        payload: {
          kind: payload.kind,
          message: payload.message,
          link: payload.link,
          image: imagePayload,
        },
        onBeforeDispatch: input.onBeforeDispatch,
      },
      input.fetchImpl,
    );
  },
  analytics: {
    isSupported: false,
    async fetchAccountMetrics() {
      throw new PlatformUnsupportedOperationError("FACEBOOK", "analytics");
    },
  },
};
