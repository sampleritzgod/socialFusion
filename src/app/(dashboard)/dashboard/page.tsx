import { CalendarClock, CheckCircle2, FileText, Link2, Plug, ShieldCheck } from "lucide-react";
import { Suspense } from "react";
import { WorkspaceBanner } from "@/features/workspace/workspace-banner";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="An overview of your workspace activity will appear here."
        actions={
          <Button disabled>
            <FileText aria-hidden />
            New post
          </Button>
        }
      />

      <Suspense fallback={<div className="mb-6 h-5" />}>
        <WorkspaceBanner />
      </Suspense>

      <section aria-label="Key metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Connected accounts" value={null} icon={Link2} hint="Available after accounts are connected" />
        <StatCard title="Scheduled posts" value={null} icon={CalendarClock} hint="Scheduling arrives in a later phase" />
        <StatCard title="Published" value={null} icon={CheckCircle2} hint="Only real publishes are counted" />
        <StatCard title="Pending approval" value={null} icon={ShieldCheck} hint="Approval workflow is not built yet" />
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Upcoming posts</CardTitle>
            <CardDescription>Your next scheduled content across all channels.</CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={CalendarClock}
              title="Nothing scheduled"
              description="Once posting is available, scheduled content will show up here."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Get started</CardTitle>
            <CardDescription>Foundation phase — features are being built in order.</CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={Plug}
              title="No accounts connected"
              description="YouTube, Instagram, Facebook Pages, LinkedIn and X connections come with the integrations phase."
            />
          </CardContent>
        </Card>
      </section>
    </>
  );
}
