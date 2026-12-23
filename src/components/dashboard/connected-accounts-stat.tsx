import Link from "next/link";
import { connection } from "next/server";
import { Link2 } from "lucide-react";
import { StatCard } from "@/components/shared/stat-card";
import { getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { countConnectedSocialAccounts } from "@/services/social-accounts/social-account-service";

/** Reads verified workspace-scoped live connected account counts; render inside <Suspense>. */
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
        hint="Create or select a workspace to connect social accounts"
        className="sf-enter sf-delay-1"
      />
    );
  }

  const counts = await countConnectedSocialAccounts(getDb(), {
    organizationId: active.organization.id,
    role: active.role,
  });

  const statusLabel =
    counts.reauthRequired > 0
      ? `${counts.reauthRequired} reconnect`
      : counts.connected > 0
        ? "Verified"
        : "None connected";

  const hint =
    counts.connected > 0
      ? `${counts.connected} verified Facebook/Instagram account${counts.connected === 1 ? "" : "s"}`
      : "Connect Facebook Pages or Instagram Professional accounts";

  return (
    <Link
      href="/accounts"
      className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <StatCard
        title="Connected Accounts"
        value={counts.connected}
        icon={Link2}
        tone="teal"
        statusLabel={statusLabel}
        hint={hint}
        className="sf-enter sf-delay-1"
      />
    </Link>
  );
}
