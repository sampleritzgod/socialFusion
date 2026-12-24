import { connection } from "next/server";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { listWorkspaceMedia } from "@/services/media/media-service";
import {
  listEligibleSocialAccounts,
  listWorkspacePosts,
} from "@/services/posts/post-service";
import { CalendarClient } from "./calendar-client";

/** Reads workspace-scoped posts, verified accounts, and media for Content Calendar; render inside <Suspense>. */
export async function CalendarView() {
  await connection();
  const { active, user } = await getOrgContext();

  if (!active) {
    return (
      <>
        <PageHeader
          title="Content Calendar"
          description="Plan and review upcoming workspace drafts by editorial planning date."
        />
        <EmptyState
          icon={Building2}
          title="No active workspace"
          description="Create or select a workspace from the sidebar menu to view the content calendar."
        />
      </>
    );
  }

  const db = getDb();
  const ctx = {
    organizationId: active.organization.id,
    role: active.role,
  };

  const [initialPosts, eligibleAccounts, workspaceMedia] = await Promise.all([
    listWorkspacePosts(db, ctx),
    listEligibleSocialAccounts(db, ctx),
    listWorkspaceMedia(db, ctx),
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
      roleLabel={active.role.toLowerCase()}
    />
  );
}
