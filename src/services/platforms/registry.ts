import "server-only";
import {
  getPlatformAvailabilityState,
  PLATFORM_DISPLAY_ORDER,
  PLATFORM_META,
  type SupportedPlatform,
} from "@/config/platforms";
import { isTokenEncryptionConfigured } from "@/lib/crypto/token-encryption";
import { facebookPlatformIntegration } from "./facebook";
import { instagramPlatformIntegration } from "./instagram";
import { linkedinPlatformIntegration } from "./linkedin";
import type { PlatformAvailabilitySnapshot, PlatformIntegration } from "./types";
import { xPlatformIntegration } from "./x";
import { youtubePlatformIntegration } from "./youtube";

export const PLATFORM_REGISTRY: Record<SupportedPlatform, PlatformIntegration> = {
  FACEBOOK: facebookPlatformIntegration,
  INSTAGRAM: instagramPlatformIntegration,
  LINKEDIN: linkedinPlatformIntegration,
  YOUTUBE: youtubePlatformIntegration,
  X: xPlatformIntegration,
};

export function getPlatformIntegration(platform: SupportedPlatform): PlatformIntegration {
  return PLATFORM_REGISTRY[platform];
}

export function listPlatformIntegrations(): readonly PlatformIntegration[] {
  return PLATFORM_DISPLAY_ORDER.map((platform) => PLATFORM_REGISTRY[platform]);
}

export function listPlatformAvailabilitySnapshots(): PlatformAvailabilitySnapshot[] {
  const encryptionReady = isTokenEncryptionConfigured();

  return listPlatformIntegrations().map((integration) => {
    const isConfigured = encryptionReady && integration.connection.isConfigured();
    const meta = PLATFORM_META[integration.platform];
    const caps = integration.capabilities;

    return {
      platform: integration.platform,
      label: meta.label,
      shortLabel: meta.shortLabel,
      availability: getPlatformAvailabilityState(integration.platform, isConfigured),
      connectImplemented: caps.connectImplemented,
      verifyImplemented: caps.verifyImplemented,
      publishImplemented: caps.publishImplemented,
      analyticsImplemented: caps.analyticsImplemented,
      isConfigured,
      connectPath: integration.connection.connectPath,
      reconnectPath: integration.connection.reconnectPath,
      publishUpgradePath: integration.connection.publishUpgradePath,
      capabilitySummary: caps.capabilitySummary,
    };
  });
}
