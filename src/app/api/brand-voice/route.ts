import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError } from "@/lib/tenant";
import {
  getWorkspaceBrandVoice,
  upsertWorkspaceBrandVoice,
} from "@/services/ai/brand-voice-service";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET() {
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
  if (!can(apiCtx.role, "read")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  try {
    const brandVoice = await getWorkspaceBrandVoice(getDb(), {
      organizationId: apiCtx.organizationId,
      role: apiCtx.role,
    });
    return NextResponse.json({ brandVoice }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("GET /api/brand-voice failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not load Brand Voice." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function PUT(request: NextRequest) {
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
  if (!can(apiCtx.role, "brand_voice:manage")) {
    return NextResponse.json(
      { error: "Only workspace Owners and Admins can update Brand Voice." },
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
    const brandVoice = await upsertWorkspaceBrandVoice(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      body,
    );
    revalidatePath("/posts");
    revalidatePath("/calendar");
    return NextResponse.json({ brandVoice }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message ?? "Invalid Brand Voice input." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    console.error("PUT /api/brand-voice failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not save Brand Voice." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
