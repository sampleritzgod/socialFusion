import { Suspense } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { Skeleton } from "@/components/ui/skeleton";

function ShellSkeleton() {
  return (
    <div className="flex h-dvh bg-background" aria-busy="true" aria-label="Loading">
      <Skeleton className="hidden w-[260px] shrink-0 rounded-none border-r lg:block" />
      <div className="flex flex-1 flex-col">
        <Skeleton className="h-16 rounded-none border-b" />
        <div className="mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Skeleton className="mb-2 h-9 w-44" />
          <Skeleton className="mb-6 h-4 w-80 max-w-full" />
          <Skeleton className="mb-6 h-12 rounded-2xl" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-36 rounded-2xl" />
            ))}
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="flex flex-col gap-6 lg:col-span-7 xl:col-span-8">
              <Skeleton className="h-72 rounded-2xl" />
              <Skeleton className="h-56 rounded-2xl" />
            </div>
            <div className="flex flex-col gap-6 lg:col-span-5 xl:col-span-4">
              <Skeleton className="h-96 rounded-2xl" />
              <Skeleton className="h-56 rounded-2xl" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
