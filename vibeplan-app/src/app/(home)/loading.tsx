import { DiscoverSkeleton } from "@/components/DiscoverSkeleton";
import {
  DiscoverHeading,
  DiscoverMain,
  DiscoverSection,
  PublicPlansNote,
} from "@/components/DiscoverLayout";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <DiscoverMain>
      <DiscoverSection>
        <DiscoverHeading />
        <Skeleton className="h-[3.375rem] w-full rounded-full sm:h-[3.875rem]" />
        <PublicPlansNote />
        <div className="mt-5 flex gap-2 overflow-hidden px-1 pb-1 sm:mt-6 sm:justify-center">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-20 shrink-0 rounded-full" />
          ))}
        </div>
      </DiscoverSection>

      <div className="mx-auto max-w-7xl">
        <div className="mb-4 flex h-9 items-center sm:mb-6">
          <Skeleton className="h-7 w-72" />
        </div>
        <DiscoverSkeleton />
      </div>
    </DiscoverMain>
  );
}
