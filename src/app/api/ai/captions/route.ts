import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import {
  AiMalformedResponseError,
  AiNotConfiguredError,
  AiProviderError,
  AiRateLimitError,
  AiTimeoutError,
} from "@/services/ai/ai-provider";
import {
  AiDailyLimitExceededError,
  generateWorkspaceCaptions,
} from "@/services/ai/caption-service";
import { IneligibleSocialAccountError } from "@/services/posts/post-service";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

export async function POST(request: NextRequest) {
  const apiCtx = await getApiTenantContext();
  if (!apiCtx) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }
  if (!apiCtx.active) {
    return NextResponse.json(
      { error: "No active workspace selected." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  if (!can(apiCtx.role, "post:write")) {
    return NextResponse.json(
      { error: "You do not have permission to generate captions in this workspace." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload. Expected JSON." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const result = await generateWorkspaceCaptions(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      body,
    );
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message ?? "Invalid caption generation input." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof IneligibleSocialAccountError) {
      return NextResponse.json({ error: err.message }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json(
        { error: "One or more selected accounts were not found in this workspace." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof AiNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503, headers: NO_STORE_HEADERS });
    }
    if (err instanceof AiDailyLimitExceededError) {
      return NextResponse.json(
        { error: err.message, quota: err.quota },
        { status: 429, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof AiRateLimitError) {
      return NextResponse.json({ error: err.message }, { status: 429, headers: NO_STORE_HEADERS });
    }
    if (err instanceof AiTimeoutError) {
      return NextResponse.json({ error: err.message }, { status: 504, headers: NO_STORE_HEADERS });
    }
    if (err instanceof AiMalformedResponseError || err instanceof AiProviderError) {
      return NextResponse.json({ error: err.message }, { status: 502, headers: NO_STORE_HEADERS });
    }
    // Log error class name only — never log prompts, captions, or API keys.
    console.error("POST /api/ai/captions failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not generate captions right now." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
