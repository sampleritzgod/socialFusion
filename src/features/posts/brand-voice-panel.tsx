"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { FormAlert } from "@/components/shared/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  BRAND_VOICE_DESCRIPTION_MAX,
  BRAND_VOICE_FIELD_MAX,
  BRAND_VOICE_LANGUAGE_MAX,
  BRAND_VOICE_MAX_AVOID_WORDS,
  BRAND_VOICE_MAX_KEYWORDS,
  hasBrandVoiceContent,
  type BrandVoiceDTO,
} from "@/schemas/ai";

function parseCommaList(raw: string, maxItems: number): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

/**
 * Compact expandable Brand Voice profile inside the Publish experience.
 * One profile per organization; Owners/Admins can edit, Editors/Viewers see read-only.
 */
export function BrandVoicePanel({
  initialBrandVoice,
  canManage,
  onUpdated,
}: {
  initialBrandVoice: BrandVoiceDTO;
  canManage: boolean;
  onUpdated?: (voice: BrandVoiceDTO) => void;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [savedVoice, setSavedVoice] = useState<BrandVoiceDTO>(initialBrandVoice);

  const [businessDescription, setBusinessDescription] = useState(
    initialBrandVoice.businessDescription ?? "",
  );
  const [industry, setIndustry] = useState(initialBrandVoice.industry ?? "");
  const [targetAudience, setTargetAudience] = useState(initialBrandVoice.targetAudience ?? "");
  const [preferredTone, setPreferredTone] = useState(initialBrandVoice.preferredTone ?? "");
  const [preferredLanguage, setPreferredLanguage] = useState(
    initialBrandVoice.preferredLanguage || "English",
  );
  const [defaultCallToAction, setDefaultCallToAction] = useState(
    initialBrandVoice.defaultCallToAction ?? "",
  );
  const [keywordsText, setKeywordsText] = useState(
    initialBrandVoice.preferredKeywords.join(", "),
  );
  const [avoidWordsText, setAvoidWordsText] = useState(initialBrandVoice.avoidWords.join(", "));

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const configured = hasBrandVoiceContent(savedVoice);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || saving) return;
    setError(null);
    setSuccess(null);
    setSaving(true);

    try {
      const res = await fetch("/api/brand-voice", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessDescription: businessDescription.trim() || null,
          industry: industry.trim() || null,
          targetAudience: targetAudience.trim() || null,
          preferredTone: preferredTone.trim() || null,
          preferredLanguage: preferredLanguage.trim() || "English",
          defaultCallToAction: defaultCallToAction.trim() || null,
          preferredKeywords: parseCommaList(keywordsText, BRAND_VOICE_MAX_KEYWORDS),
          avoidWords: parseCommaList(avoidWordsText, BRAND_VOICE_MAX_AVOID_WORDS),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        brandVoice?: BrandVoiceDTO;
        error?: string;
      };
      if (!res.ok || !payload.brandVoice) {
        setError(payload.error ?? "Could not save Brand Voice.");
        return;
      }

      setSavedVoice(payload.brandVoice);
      setKeywordsText(payload.brandVoice.preferredKeywords.join(", "));
      setAvoidWordsText(payload.brandVoice.avoidWords.join(", "));
      setSuccess("Brand Voice saved.");
      onUpdated?.(payload.brandVoice);
      router.refresh();
    } catch {
      setError("Network error while saving Brand Voice. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const summaryParts = [
    savedVoice.preferredTone,
    savedVoice.industry,
    savedVoice.preferredLanguage || "English",
  ].filter(Boolean);

  return (
    <section
      aria-label="Brand Voice"
      className="sf-card-surface mb-5 overflow-hidden rounded-2xl border border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          setExpanded((prev) => !prev);
          setError(null);
          setSuccess(null);
        }}
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground dark:text-[#5EBE97]">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-foreground">Brand Voice</span>
              <Badge variant={configured ? "success" : "muted"} className="text-[10px]">
                {configured ? "Configured" : "Not set"}
              </Badge>
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {configured
                ? summaryParts.join(" · ")
                : "Guide tone, audience, keywords, and avoided claims for AI caption drafts."}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        ) : (
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        )}
      </button>

      {expanded ? (
        <form onSubmit={handleSave} className="space-y-4 border-t border-border px-4 py-4">
          {error ? <FormAlert>{error}</FormAlert> : null}
          {success ? (
            <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-success">
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
              {success}
            </p>
          ) : null}

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="bv-description">Business description</Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {businessDescription.length}/{BRAND_VOICE_DESCRIPTION_MAX}
              </span>
            </div>
            <Textarea
              id="bv-description"
              value={businessDescription}
              maxLength={BRAND_VOICE_DESCRIPTION_MAX}
              disabled={!canManage || saving}
              onChange={(e) => setBusinessDescription(e.target.value)}
              placeholder="Briefly describe what your business does and what makes it trustworthy."
              rows={2}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="bv-industry">Industry</Label>
              <Input
                id="bv-industry"
                value={industry}
                maxLength={BRAND_VOICE_FIELD_MAX}
                disabled={!canManage || saving}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="e.g. Specialty coffee, B2B SaaS"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="bv-audience">Target audience</Label>
              <Input
                id="bv-audience"
                value={targetAudience}
                maxLength={BRAND_VOICE_FIELD_MAX}
                disabled={!canManage || saving}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="e.g. Small business owners"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="bv-tone">Preferred tone</Label>
              <Input
                id="bv-tone"
                value={preferredTone}
                maxLength={BRAND_VOICE_FIELD_MAX}
                disabled={!canManage || saving}
                onChange={(e) => setPreferredTone(e.target.value)}
                placeholder="e.g. Clear, warm, practical"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="bv-language">Preferred language</Label>
              <Input
                id="bv-language"
                value={preferredLanguage}
                maxLength={BRAND_VOICE_LANGUAGE_MAX}
                disabled={!canManage || saving}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                placeholder="English"
              />
            </div>

            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="bv-cta">Default call to action</Label>
              <Input
                id="bv-cta"
                value={defaultCallToAction}
                maxLength={BRAND_VOICE_FIELD_MAX}
                disabled={!canManage || saving}
                onChange={(e) => setDefaultCallToAction(e.target.value)}
                placeholder="e.g. Visit our website to learn more"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="bv-keywords">Preferred keywords (comma-separated)</Label>
              <Input
                id="bv-keywords"
                value={keywordsText}
                disabled={!canManage || saving}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="handcrafted, reliable, local"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="bv-avoid">Words or claims to avoid (comma-separated)</Label>
              <Input
                id="bv-avoid"
                value={avoidWordsText}
                disabled={!canManage || saving}
                onChange={(e) => setAvoidWordsText(e.target.value)}
                placeholder="guaranteed, #1, cheapest"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-muted-foreground">
              {canManage
                ? "Used as guidance whenever team members generate captions."
                : "Read-only — ask a business Owner or Admin to update Brand Voice."}
            </p>
            {canManage ? (
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Saving…" : "Save Brand Voice"}
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}
    </section>
  );
}
