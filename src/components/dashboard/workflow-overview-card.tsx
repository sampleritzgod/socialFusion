import { WorkflowStageExplorer } from "@/components/dashboard/workflow-stage-explorer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function WorkflowOverviewCard() {
  return (
    <Card className="sf-enter sf-delay-4">
      <CardHeader className="flex-row items-start justify-between gap-4 border-b border-border pb-4">
        <div className="space-y-1">
          <CardTitle className="text-[17px] tracking-[-0.015em]">Content workflow overview</CardTitle>
          <CardDescription>
            Explore how planning, approvals, scheduling, and publishing fit together once built.
          </CardDescription>
        </div>
        <Badge variant="muted" className="shrink-0">
          Roadmap
        </Badge>
      </CardHeader>

      <CardContent>
        <WorkflowStageExplorer />
      </CardContent>
    </Card>
  );
}
