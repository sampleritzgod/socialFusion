import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { postIdSchema } from "@/schemas/post";
import {
  PlatformPublishValidationError,
  PlatformUnsupportedOperationError,
} from "@/services/platforms/types";
import { FacebookPublishValidationError } from "@/services/publishing/facebook-publisher";
import {
  publishApprovedPost,
  PublishCapabilityError,
  PublishConflictError,
  PublishIdempotencyConflictError,
  PublishPersistenceError,
  PublishPreconditionError,
  PublishUncertainOutcomeError,
} from "@/services/publishing/publish-service";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._:-]+$/, "Invalid Idempotency-Key header.");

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
  if (!can(apiCtx.role, "post:publish")) {
    return NextResponse.json(
      { error: "Only workspace Owners and Admins can publish posts." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const { id } = await context.params;
  const parsedId = postIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid post ID." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rawKey = request.headers.get("idempotency-key");
  let requestIdempotencyKey: string | undefined;
  if (rawKey !== null) {
    const parsedKey = idempotencyKeySchema.safeParse(rawKey);
    if (!parsedKey.success) {
      return NextResponse.json(
        { error: "Invalid Idempotency-Key header." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    requestIdempotencyKey = parsedKey.data;
  }

  try {
    const item = await publishApprovedPost(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      parsedId.data,
      { requestIdempotencyKey },
    );
    revalidatePath("/posts");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    revalidatePath("/accounts");
    return NextResponse.json({ item }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (
      err instanceof FacebookPublishValidationError ||
      err instanceof PlatformPublishValidationError ||
      err instanceof PlatformUnsupportedOperationError ||
      err instanceof PublishCapabilityError
    ) {
      return NextResponse.json({ error: err.message }, { status: 422, headers: NO_STORE_HEADERS });
    }
    if (
      err instanceof PublishPreconditionError ||
      err instanceof PublishIdempotencyConflictError ||
      err instanceof PublishConflictError ||
      err instanceof PublishUncertainOutcomeError
    ) {
      return NextResponse.json({ error: err.message }, { status: 409, headers: NO_STORE_HEADERS });
    }
    if (err instanceof PublishPersistenceError) {
      return NextResponse.json({ error: err.message }, { status: 500, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: "Post not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    console.error("POST /api/posts/[id]/publish failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not publish post right now." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
