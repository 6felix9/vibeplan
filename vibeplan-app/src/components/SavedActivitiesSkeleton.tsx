import { Skeleton } from "@/components/ui/skeleton";

export function SavedActivitiesSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="rounded-xl border border-border bg-white p-2">
          <Skeleton className="aspect-square w-full rounded-lg" />
          <div className="space-y-3 px-2 pb-2 pt-4">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-7 w-4/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-10 w-full rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
