import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { postIdSchema } from "@/schemas/post";
import {
  deleteDraftPost,
  getWorkspacePostById,
  IneligibleSocialAccountError,
  PlatformContentValidationError,
  PostNotEditableError,
  updateDraftPost,
} from "@/services/posts/post-service";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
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

  const { id } = await context.params;
  const parsed = postIdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid post ID." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const item = await getWorkspacePostById(
      getDb(),
      { organizationId: apiCtx.organizationId, role: apiCtx.role },
      parsed.data,
    );
    return NextResponse.json({ item }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: "Post not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403, headers: NO_STORE_HEADERS });
    }
    console.error("GET /api/posts/[id] failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json({ error: "Could not load post." }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const apiCtx = await getApiTenantContext();
  if (!apiCtx) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers: NO_STORE_HEADERS });
  }
  if (!apiCtx.active) {
    return NextResponse.json({ error: "No active workspace selected." }, { status: 404, headers: NO_STORE_HEADERS });
  }
  if (!can(apiCtx.role, "post:write")) {
    return NextResponse.json(
      { error: "You do not have permission to edit drafts in this workspace." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const parsedId = postIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid post ID." }, { status: 400, headers: NO_STORE_HEADERS });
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
    const item = await updateDraftPost(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      parsedId.data,
      body,
    );
    revalidatePath("/posts");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return NextResponse.json({ item }, { status: 200, headers: NO_STORE_HEADERS });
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
    if (err instanceof PostNotEditableError) {
      return NextResponse.json({ error: err.message }, { status: 409, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: `${err.message}.` }, { status: 404, headers: NO_STORE_HEADERS });
    }
    console.error("PATCH /api/posts/[id] failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not update draft." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const apiCtx = await getApiTenantContext();
  if (!apiCtx) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers: NO_STORE_HEADERS });
  }
  if (!apiCtx.active) {
    return NextResponse.json({ error: "No active workspace selected." }, { status: 404, headers: NO_STORE_HEADERS });
  }
  if (!can(apiCtx.role, "post:manage")) {
    return NextResponse.json(
      { error: "Only workspace Owners and Admins can delete drafts." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const parsedId = postIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid post ID." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    await deleteDraftPost(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      parsedId.data,
    );
    revalidatePath("/posts");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof PostNotEditableError) {
      return NextResponse.json({ error: err.message }, { status: 409, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: "Post not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    console.error("DELETE /api/posts/[id] failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not delete draft." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
