import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { can } from "@/lib/permissions";
import {
  assertOrgMember,
  scopeByOrg,
  TenantForbiddenError,
  type TenantContext,
} from "@/lib/tenant";
import {
  brandVoiceInputSchema,
  EMPTY_BRAND_VOICE,
  type BrandVoiceDTO,
} from "@/schemas/ai";

type Db = PrismaClient | Prisma.TransactionClient;

const BRAND_VOICE_SELECT = {
  businessDescription: true,
  industry: true,
  targetAudience: true,
  preferredTone: true,
  preferredLanguage: true,
  defaultCallToAction: true,
  preferredKeywords: true,
  avoidWords: true,
  updatedAt: true,
} satisfies Prisma.BrandVoiceSelect;

type BrandVoiceRecord = Prisma.BrandVoiceGetPayload<{ select: typeof BRAND_VOICE_SELECT }>;

export function serializeBrandVoice(record: BrandVoiceRecord | null): BrandVoiceDTO {
  if (!record) return EMPTY_BRAND_VOICE;
  return {
    businessDescription: record.businessDescription,
    industry: record.industry,
    targetAudience: record.targetAudience,
    preferredTone: record.preferredTone,
    preferredLanguage: record.preferredLanguage,
    defaultCallToAction: record.defaultCallToAction,
    preferredKeywords: record.preferredKeywords,
    avoidWords: record.avoidWords,
    updatedAtIso: record.updatedAt.toISOString(),
  };
}

export async function getWorkspaceBrandVoice(
  db: Db,
  ctx: Pick<TenantContext, "organizationId" | "role">,
): Promise<BrandVoiceDTO> {
  if (!can(ctx.role, "read")) {
    throw new TenantForbiddenError();
  }
  const record = await db.brandVoice.findUnique({
    where: scopeByOrg(ctx) as { organizationId: string },
    select: BRAND_VOICE_SELECT,
  });
  return serializeBrandVoice(record);
}

export async function upsertWorkspaceBrandVoice(
  db: PrismaClient,
  ctx: TenantContext,
  rawInput: unknown,
): Promise<BrandVoiceDTO> {
  if (!can(ctx.role, "brand_voice:manage")) {
    throw new TenantForbiddenError("Only workspace Owners and Admins can update Brand Voice.");
  }
  await assertOrgMember(db, ctx.organizationId, ctx.userId);

  const parsed = brandVoiceInputSchema.parse(rawInput);

  const record = await db.brandVoice.upsert({
    where: { organizationId: ctx.organizationId },
    create: {
      organizationId: ctx.organizationId,
      businessDescription: parsed.businessDescription,
      industry: parsed.industry,
      targetAudience: parsed.targetAudience,
      preferredTone: parsed.preferredTone,
      preferredLanguage: parsed.preferredLanguage,
      defaultCallToAction: parsed.defaultCallToAction,
      preferredKeywords: parsed.preferredKeywords,
      avoidWords: parsed.avoidWords,
      updatedById: ctx.userId,
    },
    update: {
      businessDescription: parsed.businessDescription,
      industry: parsed.industry,
      targetAudience: parsed.targetAudience,
      preferredTone: parsed.preferredTone,
      preferredLanguage: parsed.preferredLanguage,
      defaultCallToAction: parsed.defaultCallToAction,
      preferredKeywords: parsed.preferredKeywords,
      avoidWords: parsed.avoidWords,
      updatedById: ctx.userId,
    },
    select: BRAND_VOICE_SELECT,
  });

  return serializeBrandVoice(record);
}
