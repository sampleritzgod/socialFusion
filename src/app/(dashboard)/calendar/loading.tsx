import { Skeleton } from "@/components/ui/skeleton";

export default function CalendarLoading() {
  return (
    <div aria-busy="true" aria-label="Loading content calendar">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <Skeleton className="h-9 w-32 rounded-[10px]" />
      </div>
      <Skeleton className="mb-5 h-14 rounded-2xl" />
      <div className="grid gap-6 lg:grid-cols-12">
        <Skeleton className="h-[540px] rounded-2xl lg:col-span-8" />
        <div className="flex flex-col gap-6 lg:col-span-4">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
