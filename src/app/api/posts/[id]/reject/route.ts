import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getApiTenantContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { TenantForbiddenError, TenantNotFoundError } from "@/lib/tenant";
import { rejectPostSchema } from "@/schemas/approval";
import { postIdSchema } from "@/schemas/post";
import {
  InvalidApprovalTransitionError,
  rejectSubmittedPost,
} from "@/services/approvals/approval-service";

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
  if (!can(apiCtx.role, "post:approve")) {
    return NextResponse.json(
      { error: "Only workspace Owners and Admins can reject posts." },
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload. Expected JSON with a rejection reason." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsedBody = rejectPostSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: parsedBody.error.issues[0]?.message ?? "A rejection reason is required." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const item = await rejectSubmittedPost(
      getDb(),
      {
        userId: apiCtx.userId,
        organizationId: apiCtx.organizationId,
        role: apiCtx.role,
      },
      parsedId.data,
      parsedBody.data,
    );
    revalidatePath("/posts");
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return NextResponse.json({ item }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message ?? "A rejection reason is required." },
        { status: 400, headers: NO_STORE_HEADERS },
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
    console.error("POST /api/posts/[id]/reject failed", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Could not reject post." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
