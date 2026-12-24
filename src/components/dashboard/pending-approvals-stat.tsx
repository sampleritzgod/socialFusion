import Link from "next/link";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { StatCard } from "@/components/shared/stat-card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { getWorkspacePostSummary } from "@/services/posts/post-service";

/** Reads verified workspace-scoped approval counts; render inside <Suspense>. */
export async function PendingApprovalsStat() {
  await connection();
  const { active } = await getOrgContext();

  if (!active) {
    return (
      <StatCard
        title="Pending Approvals"
        value={null}
        icon={ShieldCheck}
        tone="warning"
        statusLabel="No workspace"
        hint="Create or select a workspace to review post approvals"
        className="sf-enter sf-delay-4"
      />
    );
  }

  const summary = await getWorkspacePostSummary(getDb(), {
    organizationId: active.organization.id,
    role: active.role,
  });

  const statusLabel = summary.pendingApprovalCount > 0 ? "Action needed" : "All clear";
  const hint =
    summary.approvedCount > 0
      ? `${summary.approvedCount} approved & ready for future scheduling`
      : summary.pendingApprovalCount > 0
        ? "Waiting for Owner or Admin review"
        : "No posts awaiting review right now";

  return (
    <Link
      href="/posts?status=PENDING_APPROVAL"
      className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <StatCard
        title="Pending Approvals"
        value={summary.pendingApprovalCount}
        icon={ShieldCheck}
        tone="warning"
        statusLabel={statusLabel}
        hint={hint}
        className="sf-enter sf-delay-4"
      />
    </Link>
  );
}
