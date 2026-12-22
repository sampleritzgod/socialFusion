import { CalendarClock, CheckCircle2, FileText, Link2, ShieldCheck } from "lucide-react";
import { Suspense } from "react";
import { GettingStartedCard } from "@/components/dashboard/getting-started-card";
import { UpcomingPostsCard } from "@/components/dashboard/upcoming-posts-card";
import { WorkflowOverviewCard } from "@/components/dashboard/workflow-overview-card";
import { WorkspaceActivityCard } from "@/components/dashboard/workspace-activity-card";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceBanner } from "@/features/workspace/workspace-banner";

export const metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <>
      <div className="sf-enter">
        <PageHeader
          title="Dashboard"
          description="Plan, review, and schedule social content across your workspace channels."
          actions={
            <div className="flex items-center gap-2">
              <Button disabled aria-disabled="true">
                <FileText aria-hidden />
                New post
              </Button>
              <Badge variant="muted" className="py-1 text-[11px]">
                Composer planned
              </Badge>
            </div>
          }
        />
      </div>

      <Suspense fallback={<Skeleton className="mb-6 h-12 rounded-2xl" />}>
        <WorkspaceBanner />
      </Suspense>

      <section aria-label="Key metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Connected Accounts"
          value={null}
          icon={Link2}
          tone="teal"
          statusLabel="Planned"
          hint="No connected accounts yet — Demo Mode channels come next"
          className="sf-enter sf-delay-1"
        />
        <StatCard
          title="Scheduled Posts"
          value={null}
          icon={CalendarClock}
          tone="neutral"
          statusLabel="Planned"
          hint="No scheduled posts yet — UTC queue arrives with scheduling"
          className="sf-enter sf-delay-2"
        />
        <StatCard
          title="Published Posts"
          value={null}
          icon={CheckCircle2}
          tone="success"
          statusLabel="Live only"
          hint="No published posts yet — counts real external publishes only"
          className="sf-enter sf-delay-3"
        />
        <StatCard
          title="Pending Approvals"
          value={null}
          icon={ShieldCheck}
          tone="warning"
          statusLabel="Planned"
          hint="No pending approvals — review workflow arrives next"
          className="sf-enter sf-delay-4"
        />
      </section>

      <section
        aria-label="Workspace overview"
        className="mt-6 grid items-start gap-6 lg:grid-cols-12"
      >
        <div className="flex flex-col gap-6 lg:col-span-7 xl:col-span-8">
          <UpcomingPostsCard items={[]} />
          <WorkflowOverviewCard />
        </div>

        <div className="flex flex-col gap-6 lg:col-span-5 xl:col-span-4">
          <Suspense fallback={<Skeleton className="h-[390px] rounded-2xl" />}>
            <GettingStartedCard />
          </Suspense>
          <Suspense fallback={<Skeleton className="h-[220px] rounded-2xl" />}>
            <WorkspaceActivityCard />
          </Suspense>
        </div>
      </section>
    </>
  );
}
