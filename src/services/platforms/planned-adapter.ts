import "server-only";
import { getPlatformCapabilities, PLATFORM_META } from "@/config/platforms";
import { validatePostForTargets } from "@/lib/platform-validation";
import {
  PlatformUnsupportedOperationError,
  type PlatformIntegration,
} from "./types";

/**
 * Fail-closed adapter factory for planned platforms whose OAuth and publishing
 * APIs are not implemented yet. Never marks accounts connected or publishes.
 */
export function createPlannedPlatformIntegration(
  platform: "LINKEDIN" | "YOUTUBE" | "X",
): PlatformIntegration {
  const capabilities = getPlatformCapabilities(platform);
  const label = PLATFORM_META[platform].label;

  return {
    platform,
    capabilities,
    connection: {
      isImplemented: false,
      isConfigured: () => false,
      connectPath: null,
      reconnectPath: null,
      publishUpgradePath: null,
    },
    async verifyAccount() {
      throw new PlatformUnsupportedOperationError(platform, "verify");
    },
    validateContent(input) {
      return validatePostForTargets({
        content: input.content,
        targets: [
          {
            socialAccountId: input.socialAccountId,
            platform,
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
        state: "planned_unavailable",
        label: "Not available",
        reason: `${label} live publishing is not available yet.`,
        canUpgrade: false,
        upgradePath: null,
      };
    },
    validatePublishPayload() {
      throw new PlatformUnsupportedOperationError(platform, "publish");
    },
    async publish() {
      throw new PlatformUnsupportedOperationError(platform, "publish");
    },
    analytics: {
      isSupported: false,
      async fetchAccountMetrics() {
        throw new PlatformUnsupportedOperationError(platform, "analytics");
      },
    },
  };
}
