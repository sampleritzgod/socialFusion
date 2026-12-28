import { Suspense } from "react";
import { OverviewContent } from "@/components/dashboard/overview-content";
import DashboardLoading from "../loading";

export const metadata = { title: "Overview" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <OverviewContent />
    </Suspense>
  );
}
