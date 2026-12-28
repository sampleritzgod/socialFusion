import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { mediaIdSchema } from "@/schemas/media";
import { ImageProcessingError } from "@/services/media/image-processor";
import { adaptWorkspaceMedia } from "@/services/media/media-service";
import {
  MediaStorageConfigError,
  MediaStorageError,
  MediaStorageNotFoundError,
} from "@/services/media/storage";
import { MediaValidationError } from "@/services/media/validation";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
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
  if (!can(apiCtx.role, "media:write")) {
    return NextResponse.json(
      { error: "You do not have permission to adapt media in this workspace." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const parsedId = mediaIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid media ID." },
      { status: 400, headers: NO_STORE_HEADERS },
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
    const item = await adaptWorkspaceMedia(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      parsedId.data,
      body,
    );
    revalidatePath("/media");
    revalidatePath("/posts");
    revalidatePath("/calendar");
    return NextResponse.json({ item }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message ?? "Invalid adaptation parameters." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof MediaValidationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof ImageProcessingError) {
      const status =
        err.code === "output_too_large" || err.code === "processing_failed" ? 422 : 400;
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantNotFoundError || err instanceof MediaStorageNotFoundError) {
      return NextResponse.json(
        { error: "Source media not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof MediaStorageConfigError) {
      return NextResponse.json(
        { error: err.message, code: "storage_not_configured" },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof MediaStorageError) {
      return NextResponse.json(
        { error: "Could not store the adapted image. Please try again." },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST /api/media/[id]/adapt failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not adapt image right now." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
