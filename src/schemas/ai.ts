import { z } from "zod";
import { SUPPORTED_PLATFORMS, type SupportedPlatform } from "@/config/platforms";
import { POST_CAPTION_MAX, POST_MAX_TARGETS } from "./post";

// ───────────── Brand Voice ─────────────

export const BRAND_VOICE_DESCRIPTION_MAX = 600;
export const BRAND_VOICE_FIELD_MAX = 160;
export const BRAND_VOICE_LANGUAGE_MAX = 80;
export const BRAND_VOICE_MAX_KEYWORDS = 15;
export const BRAND_VOICE_KEYWORD_MAX = 40;
export const BRAND_VOICE_MAX_AVOID_WORDS = 15;
export const BRAND_VOICE_AVOID_WORD_MAX = 60;

function normalizeStringList(items: readonly string[], maxItemLength: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim().slice(0, maxItemLength).trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

const optionalTrimmedText = (max: number, label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= max, {
      message: `${label} must be ${max} characters or fewer.`,
    });

export const brandVoiceInputSchema = z.object({
  businessDescription: optionalTrimmedText(BRAND_VOICE_DESCRIPTION_MAX, "Business description"),
  industry: optionalTrimmedText(BRAND_VOICE_FIELD_MAX, "Industry"),
  targetAudience: optionalTrimmedText(BRAND_VOICE_FIELD_MAX, "Target audience"),
  preferredTone: optionalTrimmedText(BRAND_VOICE_FIELD_MAX, "Preferred tone"),
  preferredLanguage: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      const trimmed = val?.trim() ?? "";
      return trimmed.length > 0 ? trimmed : "English";
    })
    .refine((val) => val.length <= BRAND_VOICE_LANGUAGE_MAX, {
      message: `Preferred language must be ${BRAND_VOICE_LANGUAGE_MAX} characters or fewer.`,
    }),
  defaultCallToAction: optionalTrimmedText(BRAND_VOICE_FIELD_MAX, "Default call to action"),
  preferredKeywords: z
    .array(z.string().trim().max(BRAND_VOICE_KEYWORD_MAX, `Each keyword must be ${BRAND_VOICE_KEYWORD_MAX} characters or fewer.`))
    .max(BRAND_VOICE_MAX_KEYWORDS, `Add at most ${BRAND_VOICE_MAX_KEYWORDS} preferred keywords.`)
    .optional()
    .default([])
    .transform((items) => normalizeStringList(items, BRAND_VOICE_KEYWORD_MAX)),
  avoidWords: z
    .array(z.string().trim().max(BRAND_VOICE_AVOID_WORD_MAX, `Each avoided word/claim must be ${BRAND_VOICE_AVOID_WORD_MAX} characters or fewer.`))
    .max(BRAND_VOICE_MAX_AVOID_WORDS, `Add at most ${BRAND_VOICE_MAX_AVOID_WORDS} avoided words or claims.`)
    .optional()
    .default([])
    .transform((items) => normalizeStringList(items, BRAND_VOICE_AVOID_WORD_MAX)),
});

export type BrandVoiceInput = z.infer<typeof brandVoiceInputSchema>;

export type BrandVoiceDTO = {
  businessDescription: string | null;
  industry: string | null;
  targetAudience: string | null;
  preferredTone: string | null;
  preferredLanguage: string;
  defaultCallToAction: string | null;
  preferredKeywords: string[];
  avoidWords: string[];
  updatedAtIso: string | null;
};

export const EMPTY_BRAND_VOICE: BrandVoiceDTO = {
  businessDescription: null,
  industry: null,
  targetAudience: null,
  preferredTone: null,
  preferredLanguage: "English",
  defaultCallToAction: null,
  preferredKeywords: [],
  avoidWords: [],
  updatedAtIso: null,
};

export function hasBrandVoiceContent(voice: BrandVoiceDTO): boolean {
  return Boolean(
    voice.businessDescription ||
      voice.industry ||
      voice.targetAudience ||
      voice.preferredTone ||
      voice.defaultCallToAction ||
      voice.preferredKeywords.length > 0 ||
      voice.avoidWords.length > 0,
  );
}

// ───────────── Caption Generation ─────────────

export const AI_IDEA_MIN_LENGTH = 3;
export const AI_IDEA_MAX_LENGTH = 1500;
export const AI_MAX_PLATFORMS_PER_REQUEST = 5;
export const AI_MAX_SELECTED_ACCOUNTS = POST_MAX_TARGETS;
export const AI_MAX_OUTPUT_TOKENS = 1400;
export const AI_MAX_HASHTAGS_PER_PLATFORM = 10;
export const AI_MAX_HOOK_LENGTH = 240;

const safeIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, "Invalid account identifier.");

export const generateCaptionsRequestSchema = z.object({
  idea: z
    .string()
    .trim()
    .min(AI_IDEA_MIN_LENGTH, `Enter at least ${AI_IDEA_MIN_LENGTH} characters describing your idea or caption.`)
    .max(AI_IDEA_MAX_LENGTH, `Content idea must be ${AI_IDEA_MAX_LENGTH} characters or fewer.`),
  existingCaption: z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= POST_CAPTION_MAX, {
      message: `Existing caption must be ${POST_CAPTION_MAX} characters or fewer.`,
    }),
  socialAccountIds: z
    .array(safeIdSchema)
    .max(AI_MAX_SELECTED_ACCOUNTS, `Select at most ${AI_MAX_SELECTED_ACCOUNTS} accounts.`)
    .optional()
    .default([])
    .transform((ids) => [...new Set(ids)]),
});

export type GenerateCaptionsRequestInput = z.infer<typeof generateCaptionsRequestSchema>;

export const aiPlatformSuggestionSchema = z.object({
  platform: z.enum(SUPPORTED_PLATFORMS),
  caption: z.string().trim().min(1, "Suggested caption cannot be empty.").max(POST_CAPTION_MAX),
  hashtags: z
    .array(z.string().trim().min(1).max(60))
    .max(AI_MAX_HASHTAGS_PER_PLATFORM)
    .default([]),
  hook: z.string().trim().max(AI_MAX_HOOK_LENGTH).default(""),
});

export const aiCaptionGenerationOutputSchema = z.object({
  originalCaption: z.string().trim().min(1, "Original caption cannot be empty.").max(POST_CAPTION_MAX),
  suggestions: z.array(aiPlatformSuggestionSchema).max(AI_MAX_PLATFORMS_PER_REQUEST),
});

export type AiPlatformSuggestionDTO = {
  platform: SupportedPlatform;
  caption: string;
  hashtags: string[];
  hook: string;
};

export type AiQuotaStatusDTO = {
  usedToday: number;
  dailyLimit: number;
  remainingToday: number;
  usageDate: string;
};

export type GenerateCaptionsResponseDTO = {
  originalCaption: string;
  suggestions: AiPlatformSuggestionDTO[];
  quota: AiQuotaStatusDTO;
  warnings: string[];
};
