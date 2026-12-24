import Link from "next/link";
import { connection } from "next/server";
import { CheckCircle2 } from "lucide-react";
import { StatCard } from "@/components/shared/stat-card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { getWorkspacePostSummary } from "@/services/posts/post-service";

/** Reads verified workspace-scoped external PUBLISHED post counts; render inside <Suspense>. */
export async function PublishedPostsStat() {
  await connection();
  const { active } = await getOrgContext();

  if (!active) {
    return (
      <StatCard
        title="Published Posts"
        value={null}
        icon={CheckCircle2}
        tone="success"
        statusLabel="No workspace"
        hint="Create or select a workspace to view published posts"
        className="sf-enter sf-delay-3"
      />
    );
  }

  const summary = await getWorkspacePostSummary(getDb(), {
    organizationId: active.organization.id,
    role: active.role,
  });

  const statusLabel =
    summary.failedCount > 0
      ? `${summary.failedCount} failed`
      : summary.publishedCount > 0
        ? "Live on Meta"
        : "Live only";

  const hint =
    summary.publishedCount > 0
      ? "Confirmed real external publishes only"
      : "No published posts yet — counts real external publishes only";

  return (
    <Link
      href={summary.failedCount > 0 ? "/posts?status=FAILED" : "/posts?status=PUBLISHED"}
      className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <StatCard
        title="Published Posts"
        value={summary.publishedCount}
        icon={CheckCircle2}
        tone="success"
        statusLabel={statusLabel}
        hint={hint}
        className="sf-enter sf-delay-3"
      />
    </Link>
  );
}
