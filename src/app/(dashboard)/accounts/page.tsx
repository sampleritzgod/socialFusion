import { Suspense } from "react";
import { AccountsView } from "@/features/social-accounts/accounts-view";
import AccountsLoading from "./loading";

export const metadata = { title: "Social Accounts" };

export default function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string; fb_select?: string }>;
}) {
  return (
    <Suspense fallback={<AccountsLoading />}>
      <AccountsView searchParams={searchParams} />
    </Suspense>
  );
}
