export const SUPPORTED_PLATFORMS = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE", "X"] as const;

export type SupportedPlatform = (typeof SUPPORTED_PLATFORMS)[number];

/** Consistent UI order for platform lists (confirmed integrations first, then planned). */
export const PLATFORM_DISPLAY_ORDER: readonly SupportedPlatform[] = [
  "FACEBOOK",
  "INSTAGRAM",
  "LINKEDIN",
  "YOUTUBE",
  "X",
] as const;

/** Platform-level availability state (whether OAuth connection is implemented & configured). */
export type PlatformAvailabilityState = "supported_available" | "planned_unavailable";

/** Account-level publishing authorization state for connected channels. */
export type AccountPublishCapabilityState =
  | "ready_for_publishing"
  | "connected_not_authorized_for_publishing"
  | "planned_unavailable";

export type PlatformCapabilities = {
  platform: SupportedPlatform;
  connectImplemented: boolean;
  verifyImplemented: boolean;
  publishImplemented: boolean;
  analyticsImplemented: boolean;
  connectPath: string | null;
  reconnectPath: string | null;
  publishUpgradePath: string | null;
  capabilitySummary: string;
};

export type PlatformMetadata = {
  label: string;
  shortLabel: string;
  handlePlaceholder: string;
  handlePrefix: "@" | "";
  demoDescription: string;
};

export const PLATFORM_META: Record<SupportedPlatform, PlatformMetadata> = {
  INSTAGRAM: {
    label: "Instagram",
    shortLabel: "Instagram",
    handlePlaceholder: "acmestudio",
    handlePrefix: "@",
    demoDescription: "Simulated Instagram profile (no Meta OAuth)",
  },
  FACEBOOK: {
    label: "Facebook Pages",
    shortLabel: "Facebook",
    handlePlaceholder: "acmestudiopage",
    handlePrefix: "",
    demoDescription: "Simulated Facebook Page (no Meta OAuth)",
  },
  LINKEDIN: {
    label: "LinkedIn",
    shortLabel: "LinkedIn",
    handlePlaceholder: "acme-studio",
    handlePrefix: "",
    demoDescription: "Simulated LinkedIn profile or page (no LinkedIn OAuth)",
  },
  YOUTUBE: {
    label: "YouTube",
    shortLabel: "YouTube",
    handlePlaceholder: "acmestudio",
    handlePrefix: "@",
    demoDescription: "Simulated YouTube channel (no Google OAuth)",
  },
  X: {
    label: "X",
    shortLabel: "X",
    handlePlaceholder: "acmestudio",
    handlePrefix: "@",
    demoDescription: "Simulated X account (no X OAuth)",
  },
};

export const PLATFORM_CAPABILITIES: Record<SupportedPlatform, PlatformCapabilities> = {
  FACEBOOK: {
    platform: "FACEBOOK",
    connectImplemented: true,
    verifyImplemented: true,
    publishImplemented: true,
    analyticsImplemented: false,
    connectPath: "/api/integrations/facebook/start",
    reconnectPath: "/api/integrations/facebook/start?intent=reconnect",
    publishUpgradePath: "/api/integrations/facebook/start?intent=publish_upgrade",
    capabilitySummary: "Supports live publishing once publishing permission is enabled.",
  },
  INSTAGRAM: {
    platform: "INSTAGRAM",
    connectImplemented: true,
    verifyImplemented: true,
    publishImplemented: true,
    analyticsImplemented: false,
    connectPath: "/api/integrations/instagram/start",
    reconnectPath: "/api/integrations/instagram/start?intent=reconnect",
    publishUpgradePath: "/api/integrations/instagram/start?intent=publish_upgrade",
    capabilitySummary: "Supports live single-image feed publishing once publishing permission is enabled.",
  },
  LINKEDIN: {
    platform: "LINKEDIN",
    connectImplemented: false,
    verifyImplemented: false,
    publishImplemented: false,
    analyticsImplemented: false,
    connectPath: null,
    reconnectPath: null,
    publishUpgradePath: null,
    capabilitySummary: "Planned integration — not available yet.",
  },
  YOUTUBE: {
    platform: "YOUTUBE",
    connectImplemented: false,
    verifyImplemented: false,
    publishImplemented: false,
    analyticsImplemented: false,
    connectPath: null,
    reconnectPath: null,
    publishUpgradePath: null,
    capabilitySummary: "Planned integration — not available yet.",
  },
  X: {
    platform: "X",
    connectImplemented: false,
    verifyImplemented: false,
    publishImplemented: false,
    analyticsImplemented: false,
    connectPath: null,
    reconnectPath: null,
    publishUpgradePath: null,
    capabilitySummary: "Planned integration — not available yet.",
  },
};

export function getPlatformCapabilities(platform: SupportedPlatform): PlatformCapabilities {
  return PLATFORM_CAPABILITIES[platform];
}

export function getPlatformAvailabilityState(
  platform: SupportedPlatform,
  serverConfigured: boolean,
): PlatformAvailabilityState {
  const capabilities = getPlatformCapabilities(platform);
  return capabilities.connectImplemented && serverConfigured
    ? "supported_available"
    : "planned_unavailable";
}

export function formatAccountHandle(platform: SupportedPlatform, handle: string | null): string | null {
  if (!handle) return null;
  const cleaned = handle.trim().replace(/^@+/, "");
  if (!cleaned) return null;
  const prefix = PLATFORM_META[platform].handlePrefix;
  return `${prefix}${cleaned}`;
}
