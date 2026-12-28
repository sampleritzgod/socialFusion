import { Skeleton } from "@/components/ui/skeleton";

export default function PostsLoading() {
  return (
    <div aria-busy="true" aria-label="Loading publish">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-32 rounded-[10px]" />
      </div>
      <Skeleton className="mb-5 h-10 w-44 rounded-xl" />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-10 w-full max-w-sm rounded-[10px]" />
        <Skeleton className="h-9 w-64 rounded-[10px]" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-56 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}
