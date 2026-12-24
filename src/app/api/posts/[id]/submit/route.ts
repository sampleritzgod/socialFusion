import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { postIdSchema } from "@/schemas/post";
import {
  InvalidApprovalTransitionError,
  submitPostForApproval,
} from "@/services/approvals/approval-service";
import { PlatformContentValidationError } from "@/services/posts/post-service";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

export async function POST(
  _request: NextRequest,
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
  if (!can(apiCtx.role, "post:write")) {
    return NextResponse.json(
      { error: "You do not have permission to submit posts for approval in this workspace." },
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

  try {
    const item = await submitPostForApproval(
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
    return NextResponse.json({ item }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof PlatformContentValidationError) {
      return NextResponse.json(
        { error: err.message, issues: err.issues },
        { status: 422, headers: NO_STORE_HEADERS },
      );
    }
    if (err instanceof InvalidApprovalTransitionError) {
      return NextResponse.json({ error: err.message }, { status: 409, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantForbiddenError) {
      return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE_HEADERS });
    }
    if (err instanceof TenantNotFoundError) {
      return NextResponse.json({ error: "Post not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    console.error("POST /api/posts/[id]/submit failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not submit post for approval." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
