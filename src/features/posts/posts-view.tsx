import { connection } from "next/server";
import { PageHeader } from "@/components/shared/page-header";
import { BusinessSetupCard } from "@/features/workspace/business-setup-card";
import { PostStatus } from "@/generated/prisma/enums";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { isAiProviderConfigured } from "@/config/env";
import { getWorkspaceBrandVoice } from "@/services/ai/brand-voice-service";
import { getWorkspaceAiQuotaStatus } from "@/services/ai/caption-service";
import { listWorkspaceMedia } from "@/services/media/media-service";
import { getMediaStorageStatus } from "@/services/media/storage";
import { POST_STATUS_VALUES, type PostStatusValue } from "@/schemas/post";
import {
  listEligibleSocialAccounts,
  listWorkspacePosts,
} from "@/services/posts/post-service";
import { PostsClient } from "./posts-client";

/** Reads authenticated business-scoped posts, eligible accounts, and media; render inside <Suspense>. */
export async function PostsView({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; status?: string; tab?: string }>;
}) {
  await connection();
  const [{ active, user }, params] = await Promise.all([getOrgContext(), searchParams]);

  if (!active) {
    return (
      <>
        <PageHeader
          title="Publish"
          description="Create, review, and publish content for your business."
        />
        <BusinessSetupCard />
      </>
    );
  }

  const db = getDb();
  const ctx = {
    organizationId: active.organization.id,
    role: active.role,
  };

  const [initialPosts, eligibleAccounts, workspaceMedia, brandVoice, aiQuota] = await Promise.all([
    listWorkspacePosts(db, ctx),
    listEligibleSocialAccounts(db, ctx),
    listWorkspaceMedia(db, ctx),
    getWorkspaceBrandVoice(db, ctx),
    getWorkspaceAiQuotaStatus(db, ctx),
  ]);

  const initialSummary = {
    totalCount: initialPosts.length,
    draftCount: initialPosts.filter((p) => p.status === PostStatus.DRAFT).length,
    pendingApprovalCount: initialPosts.filter((p) => p.status === PostStatus.PENDING_APPROVAL)
      .length,
    approvedCount: initialPosts.filter((p) => p.status === PostStatus.APPROVED).length,
    rejectedCount: initialPosts.filter((p) => p.status === PostStatus.REJECTED).length,
    publishedCount: initialPosts.filter((p) => p.status === PostStatus.PUBLISHED).length,
    failedCount: initialPosts.filter(
      (p) => p.status === PostStatus.FAILED || p.status === PostStatus.PARTIALLY_FAILED,
    ).length,
    plannedCount: initialPosts.filter((p) => p.plannedForIso !== null).length,
    withMediaCount: initialPosts.filter((p) => p.media.length > 0).length,
  };

  const canCreate = can(active.role, "post:write");
  const canManage = can(active.role, "post:manage");
  const canApprove = can(active.role, "post:approve");
  const canPublish = can(active.role, "post:publish");
  const canUploadMedia = can(active.role, "media:write");
  const canManageMedia = can(active.role, "media:manage");
  const canManageBrandVoice = can(active.role, "brand_voice:manage");
  const mediaStorageStatus = getMediaStorageStatus();
  const aiConfigured = isAiProviderConfigured();

  const requestedStatus = params.status?.toUpperCase();
  const initialStatusFilter: "all" | PostStatusValue =
    requestedStatus && (POST_STATUS_VALUES as readonly string[]).includes(requestedStatus)
      ? (requestedStatus as PostStatusValue)
      : "all";

  return (
    <PostsClient
      initialPosts={initialPosts}
      initialSummary={initialSummary}
      eligibleAccounts={eligibleAccounts}
      workspaceMedia={workspaceMedia}
      currentUserId={user.id}
      canCreate={canCreate}
      canManage={canManage}
      canApprove={canApprove}
      canPublish={canPublish}
      canUploadMedia={canUploadMedia}
      canManageMedia={canManageMedia}
      canManageBrandVoice={canManageBrandVoice}
      mediaStorageStatus={mediaStorageStatus}
      brandVoice={brandVoice}
      aiConfigured={aiConfigured}
      initialAiQuota={aiQuota}
      roleLabel={active.role.toLowerCase()}
      initialOpenComposer={canCreate && params.new === "1"}
      initialStatusFilter={initialStatusFilter}
      initialTab={params.tab === "media" ? "media" : "posts"}
    />
  );
}
