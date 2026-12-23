import Link from "next/link";
import { connection } from "next/server";
import { Link2 } from "lucide-react";
import { StatCard } from "@/components/shared/stat-card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { countActiveSocialAccountsByMode } from "@/services/social-accounts/social-account-service";

/** Reads verified workspace-scoped active account counts; render inside <Suspense>. */
export async function ConnectedAccountsStat() {
  await connection();
  const { active } = await getOrgContext();

  if (!active) {
    return (
      <StatCard
        title="Connected Accounts"
        value={null}
        icon={Link2}
        tone="teal"
        statusLabel="No workspace"
        hint="Create or select a workspace to add demo accounts"
        className="sf-enter sf-delay-1"
      />
    );
  }

  const counts = await countActiveSocialAccountsByMode(getDb(), {
    organizationId: active.organization.id,
    role: active.role,
  });

  const statusLabel =
    counts.live > 0 ? "Live + Demo" : counts.demo > 0 ? "Demo only" : "None yet";

  const hint =
    counts.live > 0
      ? `${counts.live} live · ${counts.demo} simulated demo`
      : counts.demo > 0
        ? `${counts.demo} simulated demo · No live OAuth connected`
        : "No accounts yet · Add simulated demo accounts";

  return (
    <Link
      href="/accounts"
      className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <StatCard
        title="Connected Accounts"
        value={counts.total}
        icon={Link2}
        tone="teal"
        statusLabel={statusLabel}
        hint={hint}
        className="sf-enter sf-delay-1"
      />
    </Link>
  );
}
