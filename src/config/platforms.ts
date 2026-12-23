export const SUPPORTED_PLATFORMS = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE", "X"] as const;

export type SupportedPlatform = (typeof SUPPORTED_PLATFORMS)[number];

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

export function formatAccountHandle(platform: SupportedPlatform, handle: string | null): string | null {
  if (!handle) return null;
  const cleaned = handle.trim().replace(/^@+/, "");
  if (!cleaned) return null;
  const prefix = PLATFORM_META[platform].handlePrefix;
  return `${prefix}${cleaned}`;
}
