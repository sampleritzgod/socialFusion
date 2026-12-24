import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { postListFilterSchema } from "@/schemas/post";
import {
  createDraftPost,
  getWorkspacePostSummary,
  IneligibleSocialAccountError,
  listWorkspacePosts,
  PlatformContentValidationError,
} from "@/services/posts/post-service";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(request: NextRequest) {
  const apiCtx = await getApiTenantContext();
  if (!apiCtx) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers: NO_STORE_HEADERS });
  }
  if (!apiCtx.active) {
    return NextResponse.json({ error: "No active workspace selected." }, { status: 404, headers: NO_STORE_HEADERS });
  }
  if (!can(apiCtx.role, "read")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  const parsed = postListFilterSchema.safeParse({
    q: request.nextUrl.searchParams.get("q") ?? undefined,
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    platform: request.nextUrl.searchParams.get("platform") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid filter parameters." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const db = getDb();
  const ctx = { organizationId: apiCtx.organizationId, role: apiCtx.role };
  try {
    const [items, summary] = await Promise.all([
      listWorkspacePosts(db, ctx, parsed.data),
      getWorkspacePostSummary(db, ctx),
    ]);

    return NextResponse.json({ items, summary }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("GET /api/posts failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not load posts." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: NextRequest) {
  const apiCtx = await getApiTenantContext();
  if (!apiCtx) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers: NO_STORE_HEADERS });
  }
  if (!apiCtx.active) {
    return NextResponse.json({ error: "No active workspace selected." }, { status: 404, headers: NO_STORE_HEADERS });
  }
  if (!can(apiCtx.role, "post:write")) {
    return NextResponse.json(
      { error: "You do not have permission to create drafts in this workspace." },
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
    const item = await createDraftPost(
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
    revalidatePath("/dashboard");
    return NextResponse.json({ item }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message ?? "Invalid draft input." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof PlatformContentValidationError) {
      return NextResponse.json(
        { error: err.message, issues: err.issues },
        { status: 422, headers: NO_STORE_HEADERS },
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
        { error: `${err.message}. Verify selected accounts and media belong to this workspace.` },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST /api/posts failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "An unexpected error occurred while saving the draft." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
