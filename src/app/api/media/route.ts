import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { MAX_MEDIA_BYTES, mediaListFilterSchema } from "@/schemas/media";
import {
  getWorkspaceMediaSummary,
  listWorkspaceMedia,
  uploadWorkspaceMedia,
} from "@/services/media/media-service";
import { MediaStorageConfigError, MediaStorageError } from "@/services/media/storage";
import { MediaValidationError } from "@/services/media/validation";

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

  const parsed = mediaListFilterSchema.safeParse({
    q: request.nextUrl.searchParams.get("q") ?? undefined,
    mimeType: request.nextUrl.searchParams.get("mimeType") ?? undefined,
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
      listWorkspaceMedia(db, ctx, parsed.data),
      getWorkspaceMediaSummary(db, ctx),
    ]);

    return NextResponse.json({ items, summary }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("GET /api/media failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not load media library." },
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
  if (!can(apiCtx.role, "media:write")) {
    return NextResponse.json(
      { error: "You do not have permission to upload media in this workspace." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid upload payload. Expected multipart form data." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Please choose an image file to upload." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (file.size === 0) {
    return NextResponse.json(
      { error: "The uploaded file is empty." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  if (file.size > MAX_MEDIA_BYTES) {
    return NextResponse.json(
      { error: "Image exceeds the maximum upload size of 10 MB." },
      { status: 413, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const item = await uploadWorkspaceMedia(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      {
        buffer,
        declaredMimeType: file.type,
        originalName: file.name,
      },
    );

    revalidatePath("/media");
    revalidatePath("/posts");
    revalidatePath("/calendar");
    return NextResponse.json({ item }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof MediaValidationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.code === "file_too_large" ? 413 : 400, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof MediaStorageConfigError) {
      return NextResponse.json(
        { error: err.message, code: "storage_not_configured" },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404, headers: NO_STORE_HEADERS });
    }
    if (err instanceof MediaStorageError) {
      return NextResponse.json(
        { error: "Could not store the uploaded image. Please try again." },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST /api/media failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "An unexpected error occurred while uploading the image." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
