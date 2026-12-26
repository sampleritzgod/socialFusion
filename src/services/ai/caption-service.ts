import "server-only";
import { getAiDailyRequestLimit, getAiProviderConfig, type AiProviderConfig } from "@/config/env";
import type { SupportedPlatform } from "@/config/platforms";
import {
  AiRequestStatus,
  ConnectionMode,
  SocialAccountStatus,
} from "@/generated/prisma/enums";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { can } from "@/lib/permissions";
import {
  assertOrgMember,
  assertOrgSocialAccounts,
  scopeByOrg,
  TenantForbiddenError,
  type TenantContext,
} from "@/lib/tenant";
import {
  generateCaptionsRequestSchema,
  type AiQuotaStatusDTO,
  type GenerateCaptionsResponseDTO,
} from "@/schemas/ai";
import { IneligibleSocialAccountError } from "@/services/posts/post-service";
import {
  AiMalformedResponseError,
  AiNotConfiguredError,
  AiProviderError,
  AiRateLimitError,
  AiTimeoutError,
  requestAiCaptions,
} from "./ai-provider";
import { getWorkspaceBrandVoice } from "./brand-voice-service";

const TX_OPTIONS = { maxWait: 10000, timeout: 15000 };

export class AiDailyLimitExceededError extends Error {
  readonly quota: AiQuotaStatusDTO;
  constructor(quota: AiQuotaStatusDTO) {
    super(
      `Daily AI generation limit reached (${quota.usedToday}/${quota.dailyLimit} used today). Try again tomorrow (UTC).`,
    );
    this.name = "AiDailyLimitExceededError";
    this.quota = quota;
  }
}

export function getTodayUtcDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function safeDailyLimit(): number {
  try {
    return getAiDailyRequestLimit();
  } catch {
    return 0;
  }
}

export async function getWorkspaceAiQuotaStatus(
  db: PrismaClient | Prisma.TransactionClient,
  ctx: Pick<TenantContext, "organizationId" | "role">,
  now: Date = new Date(),
  overrideLimit?: number,
): Promise<AiQuotaStatusDTO> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const usageDate = getTodayUtcDateKey(now);
  const dailyLimit = overrideLimit ?? safeDailyLimit();

  const row = await db.aiDailyQuota.findUnique({
    where: {
      organizationId_usageDate: {
        organizationId: ctx.organizationId,
        usageDate,
      },
    },
    select: { requestCount: true },
  });

  const usedToday = row?.requestCount ?? 0;
  return {
    usedToday,
    dailyLimit,
    remainingToday: Math.max(0, dailyLimit - usedToday),
    usageDate,
  };
}

function errorCodeFromError(err: unknown): string {
  if (err instanceof AiTimeoutError) return "TIMEOUT";
  if (err instanceof AiRateLimitError) return "RATE_LIMITED";
  if (err instanceof AiMalformedResponseError) return "MALFORMED_RESPONSE";
  if (err instanceof AiProviderError) return err.status ? `PROVIDER_${err.status}` : "PROVIDER_ERROR";
  return "UNKNOWN";
}

/**
 * Orchestrates server-side AI caption generation:
 * 1. Verifies membership, `post:write`, Zod input, and AI provider config.
 * 2. Resolves selected connected accounts strictly from DB (never trusts client platform names).
 * 3. Atomically reserves one daily quota slot per organization before calling the provider.
 * 4. Calls OpenAI-compatible provider outside any DB transaction.
 * 5. Updates metadata-only `AiUsageLog` (no prompt or response text stored).
 */
export async function generateWorkspaceCaptions(
  db: PrismaClient,
  ctx: TenantContext,
  rawInput: unknown,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    now?: Date;
    config?: AiProviderConfig;
  } = {},
): Promise<GenerateCaptionsResponseDTO> {
  if (!can(ctx.role, "post:write")) {
    throw new TenantForbiddenError("You do not have permission to generate captions in this workspace.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const parsed = generateCaptionsRequestSchema.parse(rawInput);

  let config: AiProviderConfig;
  if (options.config) {
    config = options.config;
  } else {
    try {
      config = getAiProviderConfig();
    } catch (err) {
      throw new AiNotConfiguredError(err instanceof Error ? err.message : undefined);
    }
  }

  // Verify selected accounts belong to this org and are active LIVE accounts.
  const platforms: SupportedPlatform[] = [];
  if (parsed.socialAccountIds.length > 0) {
    await assertOrgSocialAccounts(db, ctx, parsed.socialAccountIds);

    const eligibleRows = await db.socialAccount.findMany({
      where: scopeByOrg(ctx, {
        id: { in: parsed.socialAccountIds },
        mode: ConnectionMode.LIVE,
        status: SocialAccountStatus.ACTIVE,
        lastVerifiedAt: { not: null },
      }),
      select: { id: true, platform: true },
      orderBy: [{ platform: "asc" }],
    });

    if (eligibleRows.length !== parsed.socialAccountIds.length) {
      throw new IneligibleSocialAccountError(
        "One or more selected social accounts are not verified and active.",
      );
    }

    const seen = new Set<SupportedPlatform>();
    for (const row of eligibleRows) {
      if (!seen.has(row.platform)) {
        seen.add(row.platform);
        platforms.push(row.platform);
      }
    }
  }

  const brandVoice = await getWorkspaceBrandVoice(db, ctx);
  const usageDate = getTodayUtcDateKey(options.now);

  // Atomically reserve one daily quota unit inside a short transaction.
  const reservation = await db.$transaction(async (tx) => {
    await tx.aiDailyQuota.createMany({
      data: [{ organizationId: ctx.organizationId, usageDate, requestCount: 0 }],
      skipDuplicates: true,
    });

    const incremented = await tx.aiDailyQuota.updateMany({
      where: {
        organizationId: ctx.organizationId,
        usageDate,
        requestCount: { lt: config.dailyRequestLimit },
      },
      data: { requestCount: { increment: 1 } },
    });

    if (incremented.count !== 1) {
      const current = await tx.aiDailyQuota.findUnique({
        where: {
          organizationId_usageDate: {
            organizationId: ctx.organizationId,
            usageDate,
          },
        },
        select: { requestCount: true },
      });
      const usedToday = current?.requestCount ?? config.dailyRequestLimit;
      throw new AiDailyLimitExceededError({
        usedToday,
        dailyLimit: config.dailyRequestLimit,
        remainingToday: 0,
        usageDate,
      });
    }

    const updatedQuota = await tx.aiDailyQuota.findUniqueOrThrow({
      where: {
        organizationId_usageDate: {
          organizationId: ctx.organizationId,
          usageDate,
        },
      },
      select: { requestCount: true },
    });

    const log = await tx.aiUsageLog.create({
      data: {
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        provider: config.providerHost,
        model: config.model,
        usageDate,
        status: AiRequestStatus.RESERVED,
      },
      select: { id: true },
    });

    return {
      logId: log.id,
      quota: {
        usedToday: updatedQuota.requestCount,
        dailyLimit: config.dailyRequestLimit,
        remainingToday: Math.max(0, config.dailyRequestLimit - updatedQuota.requestCount),
        usageDate,
      } satisfies AiQuotaStatusDTO,
    };
  }, TX_OPTIONS);

  try {
    const generated = await requestAiCaptions(
      {
        idea: parsed.idea,
        existingCaption: parsed.existingCaption,
        brandVoice,
        platforms,
      },
      {
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
        config,
      },
    );

    await db.aiUsageLog.updateMany({
      where: scopeByOrg(ctx, { id: reservation.logId }),
      data: {
        status: AiRequestStatus.SUCCEEDED,
        inputTokens: generated.inputTokens,
        outputTokens: generated.outputTokens,
        errorCode: null,
        finishedAt: new Date(),
      },
    });

    return {
      originalCaption: generated.originalCaption,
      suggestions: generated.suggestions,
      quota: reservation.quota,
      warnings:
        platforms.length === 0
          ? ["No connected accounts selected — generated an original caption only."]
          : [],
    };
  } catch (err) {
    await db.aiUsageLog
      .updateMany({
        where: scopeByOrg(ctx, { id: reservation.logId }),
        data: {
          status: AiRequestStatus.FAILED,
          errorCode: errorCodeFromError(err),
          finishedAt: new Date(),
        },
      })
      .catch(() => {
        // Preserve original provider error without masking it.
      });
    throw err;
  }
}
