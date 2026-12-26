import "server-only";
import { isInstagramIntegrationConfigured } from "@/config/env";
import { getPlatformCapabilities } from "@/config/platforms";
import { validatePostForTargets } from "@/lib/platform-validation";
import { MetaTokenInvalidError } from "@/services/integrations/facebook-oauth";
import {
  refreshInstagramLongLivedToken,
  verifyInstagramProfessionalProfile,
} from "@/services/integrations/instagram-oauth";
import {
  PlatformUnsupportedOperationError,
  type PlatformIntegration,
} from "./types";

const capabilities = getPlatformCapabilities("INSTAGRAM");
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export const instagramPlatformIntegration: PlatformIntegration = {
  platform: "INSTAGRAM",
  capabilities,
  connection: {
    isImplemented: true,
    isConfigured: isInstagramIntegrationConfigured,
    connectPath: capabilities.connectPath,
    reconnectPath: capabilities.reconnectPath,
    publishUpgradePath: null,
  },
  async verifyAccount(input, overrides) {
    const verifyFn = overrides?.verifyInstagramProfile ?? verifyInstagramProfessionalProfile;
    const refreshFn = overrides?.refreshInstagramToken ?? refreshInstagramLongLivedToken;
    let accessToken = input.accessToken;
    let refreshedToken: { accessToken: string; expiresAt: Date | null } | undefined;

    // Refresh Instagram long-lived token if within 14 days of expiry and >= 24h old.
    if (
      input.tokenExpiresAt &&
      input.tokenExpiresAt.getTime() - Date.now() < FOURTEEN_DAYS_MS &&
      Date.now() - input.createdAt.getTime() >= ONE_DAY_MS
    ) {
      try {
        const refreshed = await refreshFn(accessToken);
        accessToken = refreshed.accessToken;
        refreshedToken = {
          accessToken: refreshed.accessToken,
          expiresAt: refreshed.expiresAt,
        };
      } catch (refreshErr) {
        if (refreshErr instanceof MetaTokenInvalidError) {
          throw refreshErr;
        }
        // Non-fatal refresh failure; still proceed with verification call below.
      }
    }

    const verified = await verifyFn(accessToken);
    return {
      displayName: verified.displayName,
      handle: verified.username,
      avatarUrl: verified.avatarUrl,
      accountType: verified.accountType,
      refreshedToken,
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
  evaluatePublishAuth() {
    return {
      ready: false,
      state: "connected_not_authorized_for_publishing",
      label: "Connected (read-only)",
      reason: "Instagram live publishing is not enabled yet.",
      canUpgrade: false,
      upgradePath: null,
    };
  },
  validatePublishPayload() {
    throw new PlatformUnsupportedOperationError("INSTAGRAM", "publish");
  },
  async publish() {
    throw new PlatformUnsupportedOperationError("INSTAGRAM", "publish");
  },
  analytics: {
    isSupported: false,
    async fetchAccountMetrics() {
      throw new PlatformUnsupportedOperationError("INSTAGRAM", "analytics");
    },
  },
};
