import { Skeleton } from "@/components/ui/skeleton";

/** The usual photo shapes: portrait and square. */
const PHOTO_RATIOS = [4 / 5, 1, 4 / 5, 4 / 5, 1];

export function DiscoverSkeleton() {
  return (
    <div className="columns-2 gap-2.5 sm:columns-3 sm:gap-4 xl:columns-4" aria-hidden>
      {Array.from({ length: 8 }).map((_, i) => (
        <div
          key={i}
          className="mb-2.5 w-full break-inside-avoid rounded-xl border border-border bg-white p-1.5 sm:mb-4 sm:p-2"
        >
          <Skeleton
            className="w-full rounded-lg"
            style={{ aspectRatio: PHOTO_RATIOS[i % PHOTO_RATIOS.length] }}
          />
          <div className="space-y-2.5 px-1 pb-2 pt-3 sm:px-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-6 w-4/5" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
