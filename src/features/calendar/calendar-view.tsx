import { connection } from "next/server";
import { PageHeader } from "@/components/shared/page-header";
import { BusinessSetupCard } from "@/features/workspace/business-setup-card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { isAiProviderConfigured } from "@/config/env";
import { getWorkspaceAiQuotaStatus } from "@/services/ai/caption-service";
import { listWorkspaceMedia } from "@/services/media/media-service";
import { getMediaStorageStatus } from "@/services/media/storage";
import {
  listEligibleSocialAccounts,
  listWorkspacePosts,
} from "@/services/posts/post-service";
import { CalendarClient } from "./calendar-client";

/** Reads business-scoped posts, verified accounts, and media for Calendar; render inside <Suspense>. */
export async function CalendarView() {
  await connection();
  const { active, user } = await getOrgContext();

  if (!active) {
    return (
      <>
        <PageHeader
          title="Calendar"
          description="Organize posts by target date. Planning dates do not auto-publish."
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

  const [initialPosts, eligibleAccounts, workspaceMedia, aiQuota] = await Promise.all([
    listWorkspacePosts(db, ctx),
    listEligibleSocialAccounts(db, ctx),
    listWorkspaceMedia(db, ctx),
    getWorkspaceAiQuotaStatus(db, ctx),
  ]);

  return (
    <CalendarClient
      initialPosts={initialPosts}
      eligibleAccounts={eligibleAccounts}
      workspaceMedia={workspaceMedia}
      serverTodayIso={new Date().toISOString()}
      currentUserId={user.id}
      canCreate={can(active.role, "post:write")}
      canManage={can(active.role, "post:manage")}
      canApprove={can(active.role, "post:approve")}
      canPublish={can(active.role, "post:publish")}
      canUploadMedia={can(active.role, "media:write")}
      mediaStorageConfigured={getMediaStorageStatus().configured}
      aiConfigured={isAiProviderConfigured()}
      initialAiQuota={aiQuota}
      roleLabel={active.role.toLowerCase()}
    />
  );
}
