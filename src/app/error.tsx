"use client";

import { TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";

export default function GlobalRouteError({
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="w-full max-w-md">
        <EmptyState
          icon={TriangleAlert}
          title="Something went wrong"
          description="We couldn't load this page. Try again, and if the issue persists check your database connection."
          action={
            <Button variant="outline" onClick={() => (retry ? retry() : reset?.())}>
              Try again
            </Button>
          }
        />
      </div>
    </main>
  );
}
