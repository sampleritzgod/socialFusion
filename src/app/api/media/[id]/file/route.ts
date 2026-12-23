import { NextResponse, type NextRequest } from "next/server";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { mediaIdSchema } from "@/schemas/media";
import { readWorkspaceMediaFile } from "@/services/media/media-service";
import {
  MediaStorageConfigError,
  MediaStorageError,
  MediaStorageNotFoundError,
} from "@/services/media/storage";

function toAsciiFilename(name: string): string {
  const cleaned = name
    .replace(/[\r\n"\\]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .trim();
  return cleaned || "image";
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const apiCtx = await getApiTenantContext();
  if (!apiCtx) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  if (!apiCtx.active) {
    return NextResponse.json({ error: "No active workspace selected." }, { status: 404 });
  }
  if (!can(apiCtx.role, "read")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id } = await context.params;
  const parsed = mediaIdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid media ID." }, { status: 400 });
  }

  const forceDownload = request.nextUrl.searchParams.get("download") === "1";

  try {
    const file = await readWorkspaceMediaFile(
      getDb(),
      { organizationId: apiCtx.organizationId, role: apiCtx.role },
      parsed.data,
    );

    const asciiName = toAsciiFilename(file.name);
    const encodedName = encodeURIComponent(file.name);
    const disposition = forceDownload ? "attachment" : "inline";

    return new Response(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(file.buffer.byteLength),
        "Content-Disposition": `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    if (err instanceof TenantNotFoundError || err instanceof MediaStorageNotFoundError) {
      return NextResponse.json({ error: "Media file not found." }, { status: 404 });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
    if (err instanceof MediaStorageConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof MediaStorageError) {
      return NextResponse.json({ error: "Could not read media file." }, { status: 502 });
    }
    console.error("GET /api/media/[id]/file failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json({ error: "Could not serve media file." }, { status: 500 });
  }
}
