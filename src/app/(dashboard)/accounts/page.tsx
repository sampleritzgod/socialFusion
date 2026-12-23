import { Suspense } from "react";
import { AccountsView } from "@/features/social-accounts/accounts-view";
import AccountsLoading from "./loading";

export const metadata = { title: "Social Accounts" };

export default function AccountsPage() {
  return (
    <Suspense fallback={<AccountsLoading />}>
      <AccountsView />
    </Suspense>
  );
}
