"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";

export default function DashboardError({
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset: () => void;
}) {
  return (
    <EmptyState
      icon={TriangleAlert}
      title="Something went wrong"
      description="We couldn't load this page. Try again, and if it keeps happening let your team know."
      action={
        <Button variant="outline" onClick={() => (retry ? retry() : reset())}>
          Try again
        </Button>
      }
    />
  );
}
