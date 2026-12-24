import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { mediaIdSchema } from "@/schemas/media";
import {
  deleteWorkspaceMedia,
  getWorkspaceMediaById,
  MediaInUseError,
} from "@/services/media/media-service";
import { MediaStorageConfigError } from "@/services/media/storage";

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
  const parsed = mediaIdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid media ID." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const item = await getWorkspaceMediaById(
      getDb(),
      { organizationId: apiCtx.organizationId, role: apiCtx.role },
      parsed.data,
    );
    return NextResponse.json({ item }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: "Media not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403, headers: NO_STORE_HEADERS });
    }
    console.error("GET /api/media/[id] failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json({ error: "Could not load media item." }, { status: 500, headers: NO_STORE_HEADERS });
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
  if (!can(apiCtx.role, "media:manage")) {
    return NextResponse.json(
      { error: "Only workspace Owners and Admins can delete media." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const parsed = mediaIdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid media ID." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    await deleteWorkspaceMedia(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      parsed.data,
    );
    revalidatePath("/media");
    revalidatePath("/posts");
    revalidatePath("/calendar");
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof MediaInUseError) {
      return NextResponse.json(
        {
          error: err.message,
          code: "media_in_use",
          attachedPostCount: err.attachedPostCount,
        },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: "Media not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof MediaStorageConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503, headers: NO_STORE_HEADERS });
    }
    console.error("DELETE /api/media/[id] failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not delete media item." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
