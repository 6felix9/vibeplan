import { SavedActivitiesSkeleton } from "@/components/SavedActivitiesSkeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-14 pt-6 sm:px-6 md:px-10">
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-3">
          <Skeleton className="h-9 w-72 sm:h-12 sm:w-96" />
        </div>
        <Skeleton className="h-4 w-52" />
      </div>

      <SavedActivitiesSkeleton />
    </main>
  );
}
