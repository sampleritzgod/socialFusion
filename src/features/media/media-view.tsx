import { connection } from "next/server";
import { PageHeader } from "@/components/shared/page-header";
import { BusinessSetupCard } from "@/features/workspace/business-setup-card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { listWorkspaceMedia } from "@/services/media/media-service";
import { getMediaStorageStatus } from "@/services/media/storage";
import { MediaLibraryClient } from "./media-library-client";

/** Reads authenticated business-scoped media library; render inside <Suspense>. */
export async function MediaView() {
  await connection();
  const { active } = await getOrgContext();

  if (!active) {
    return (
      <>
        <PageHeader
          title="Media"
          description="Upload, preview, and reuse images for your business posts."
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

  const initialItems = await listWorkspaceMedia(db, ctx);
  const storageStatus = getMediaStorageStatus();

  return (
    <MediaLibraryClient
      initialItems={initialItems}
      canUpload={can(active.role, "media:write")}
      canManage={can(active.role, "media:manage")}
      roleLabel={active.role.toLowerCase()}
      storageStatus={storageStatus}
    />
  );
}
