import "server-only";
import {
  PLATFORM_META,
  type AccountPublishCapabilityState,
  type PlatformAvailabilityState,
  type PlatformCapabilities,
  type SupportedPlatform,
} from "@/config/platforms";
import type { PublishRetryClass, SocialAccountStatus } from "@/generated/prisma/enums";
import type { PlatformMediaType, PlatformValidationIssue } from "@/lib/platform-validation";
import type { verifyFacebookPageAccess } from "@/services/integrations/facebook-oauth";
import type {
  refreshInstagramLongLivedToken,
  verifyInstagramProfessionalProfile,
} from "@/services/integrations/instagram-oauth";

export type PlatformOperation = "connect" | "verify" | "publish" | "analytics";

export class PlatformUnsupportedOperationError extends Error {
  readonly platform: SupportedPlatform;
  readonly operation: PlatformOperation;

  constructor(platform: SupportedPlatform, operation: PlatformOperation, message?: string) {
    super(
      message ??
        `${PLATFORM_META[platform].label} does not support ${operation} yet.`,
    );
    this.name = "PlatformUnsupportedOperationError";
    this.platform = platform;
    this.operation = operation;
  }
}

export class PlatformTokenInvalidError extends Error {
  constructor(message = "Authorization expired or revoked. Please reconnect this account.") {
    super(message);
    this.name = "PlatformTokenInvalidError";
  }
}

export class PlatformPublishValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlatformPublishValidationError";
  }
}

export class PlatformPublishProviderError extends Error {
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
    this.name = "PlatformPublishProviderError";
    this.retryClass = input.retryClass;
    this.providerErrorCode = input.providerErrorCode ?? null;
    this.httpStatus = input.httpStatus;
    this.isUncertain = input.isUncertain ?? input.retryClass === "UNCERTAIN";
  }
}

export type PlatformVerifyInput = {
  platformAccountId: string;
  accessToken: string;
  tokenExpiresAt: Date | null;
  createdAt: Date;
};

export type PlatformVerifyOverrides = {
  verifyFacebookPage?: typeof verifyFacebookPageAccess;
  verifyInstagramProfile?: typeof verifyInstagramProfessionalProfile;
  refreshInstagramToken?: typeof refreshInstagramLongLivedToken;
};

export type PlatformVerifyResult = {
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  accountType: string;
  refreshedToken?: {
    accessToken: string;
    expiresAt: Date | null;
  };
};

export type PlatformPublishAuthAccount = {
  status: SocialAccountStatus;
  lastVerifiedAt: Date | null;
  scopes: readonly string[];
  pageTasks: readonly string[];
  accountType?: string | null;
  tokenExpiresAt?: Date | null;
};

export type PlatformPublishAuthEvaluation = {
  ready: boolean;
  state: AccountPublishCapabilityState;
  label: string;
  reason: string | null;
  canUpgrade: boolean;
  upgradePath: string | null;
};

export type PlatformPublishMediaRef = {
  id: string;
  organizationId: string;
  publicId: string;
  url: string;
  name: string;
  type: PlatformMediaType;
  mimeType: string;
  bytes?: number;
  width?: number | null;
  height?: number | null;
};

export type PlatformMediaReader = (media: {
  publicId: string;
  organizationId: string;
  url: string;
}) => Promise<{ buffer: Buffer }>;

export type PlatformDerivativeUploader = (input: {
  organizationId: string;
  buffer: Buffer;
  mimeType: "image/jpeg";
  extension: "jpg";
}) => Promise<{ url: string; cleanup: () => Promise<void> }>;

export type PlatformPublishExecuteInput = {
  organizationId: string;
  platformAccountId: string;
  accessToken: string;
  validatedPayload: unknown;
  media: readonly PlatformPublishMediaRef[];
  readMedia: PlatformMediaReader;
  fetchImpl: typeof fetch;
  onBeforeDispatch?: () => Promise<void>;
  uploadPublishDerivative?: PlatformDerivativeUploader;
  sleep?: (ms: number) => Promise<void>;
};

export type PlatformPublishExecuteResult = {
  platformPostId: string;
  platformPostUrl: string | null;
  responseMeta: Record<string, unknown>;
};

export type PlatformAvailabilitySnapshot = {
  platform: SupportedPlatform;
  label: string;
  shortLabel: string;
  availability: PlatformAvailabilityState;
  connectImplemented: boolean;
  verifyImplemented: boolean;
  publishImplemented: boolean;
  analyticsImplemented: boolean;
  isConfigured: boolean;
  connectPath: string | null;
  reconnectPath: string | null;
  publishUpgradePath: string | null;
  capabilitySummary: string;
};

/**
 * Common server-side integration contract implemented separately for each
 * platform in `src/services/platforms/<platform>.ts`.
 */
export interface PlatformIntegration {
  readonly platform: SupportedPlatform;
  readonly capabilities: PlatformCapabilities;
  readonly connection: {
    readonly isImplemented: boolean;
    readonly isConfigured: () => boolean;
    readonly connectPath: string | null;
    readonly reconnectPath: string | null;
    readonly publishUpgradePath: string | null;
  };
  verifyAccount(
    input: PlatformVerifyInput,
    overrides?: PlatformVerifyOverrides,
  ): Promise<PlatformVerifyResult>;
  validateContent(input: {
    socialAccountId: string;
    displayName: string;
    content: string;
    contentOverride?: string | null;
    media: readonly {
      id: string;
      name: string;
      type: PlatformMediaType;
      mimeType: string;
    }[];
  }): PlatformValidationIssue[];
  evaluatePublishAuth(account: PlatformPublishAuthAccount): PlatformPublishAuthEvaluation;
  validatePublishPayload(input: {
    effectiveCaption: string;
    media: readonly {
      id: string;
      name: string;
      type: PlatformMediaType;
      mimeType: string;
      publicId?: string;
      url?: string;
      bytes?: number;
      width?: number | null;
      height?: number | null;
    }[];
  }): unknown;
  publish(input: PlatformPublishExecuteInput): Promise<PlatformPublishExecuteResult>;
  readonly analytics: {
    readonly isSupported: boolean;
    readonly fetchAccountMetrics: (input: {
      platformAccountId: string;
      accessToken: string;
    }) => Promise<never>;
  };
}
