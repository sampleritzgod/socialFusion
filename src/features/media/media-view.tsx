import { connection } from "next/server";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import {
  getWorkspaceMediaSummary,
  listWorkspaceMedia,
} from "@/services/media/media-service";
import { getMediaStorageStatus } from "@/services/media/storage";
import { MediaLibraryClient } from "./media-library-client";

/** Reads authenticated workspace-scoped media library; render inside <Suspense>. */
export async function MediaView() {
  await connection();
  const { active } = await getOrgContext();

  if (!active) {
    return (
      <>
        <PageHeader
          title="Media Library"
          description="Upload, organize, and reuse approved images across your workspace."
        />
        <EmptyState
          icon={Building2}
          title="No active workspace"
          description="Create or select a workspace from the sidebar menu to view and upload media assets."
        />
      </>
    );
  }

  const db = getDb();
  const ctx = {
    organizationId: active.organization.id,
    role: active.role,
  };

  const [initialItems, initialSummary] = await Promise.all([
    listWorkspaceMedia(db, ctx),
    getWorkspaceMediaSummary(db, ctx),
  ]);
  const storageStatus = getMediaStorageStatus();

  return (
    <MediaLibraryClient
      initialItems={initialItems}
      initialSummary={initialSummary}
      canUpload={can(active.role, "media:write")}
      canManage={can(active.role, "media:manage")}
      roleLabel={active.role.toLowerCase()}
      storageStatus={storageStatus}
    />
  );
}
