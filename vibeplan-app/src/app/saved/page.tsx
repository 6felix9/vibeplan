"use client";

export const dynamic = "force-dynamic";

import type { CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, MapPin, Search } from "lucide-react";
import { DealFact } from "@/components/DealFact";
import { DealPhoto } from "@/components/DealPhoto";
import { SaveButton } from "@/components/SaveButton";
import { SavedActivitiesSkeleton } from "@/components/SavedActivitiesSkeleton";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  buildActivityLoadingHref,
  buildPlanAroundQuery,
} from "@/lib/activityPlanning";
import { getPriceLabel } from "@/lib/homeActivities";
import { useSavedActivities } from "@/lib/hooks/useSavedActivities";
import { cn } from "@/lib/utils";

export default function SavedPage() {
  const router = useRouter();
  const { savedActivities, isLoading, error, toggleSaved } = useSavedActivities();

  const planAroundActivity = (activity: (typeof savedActivities)[number]) => {
    router.push(buildActivityLoadingHref(buildPlanAroundQuery(activity)));
  };

  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-14 pt-6 sm:px-6 md:px-10">
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl italic sm:text-5xl">
            Your saved activities
          </h1>
        </div>
        {isLoading ? (
          <Skeleton className="h-4 w-52" />
        ) : error && savedActivities.length === 0 ? null : (
          <p className="max-w-sm text-sm leading-6 text-muted-foreground">
            {savedActivities.length} saved pick
            {savedActivities.length === 1 ? "" : "s"} from Discover.
          </p>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-primary/25 bg-primary/[0.06] px-4 py-3 text-sm text-primary-dark">
          {error}
        </div>
      )}

      {isLoading ? (
        <SavedActivitiesSkeleton />
      ) : savedActivities.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {savedActivities.map((activity, index) => (
            <article
              key={activity.id}
              style={{ "--delay": `${Math.min(index, 8) * 45}ms` } as CSSProperties}
              className="rise-in relative flex flex-col rounded-xl border border-border bg-white p-2 shadow-card"
            >
              <DealPhoto
                src={activity.image}
                alt=""
                imageRatio={activity.imageRatio}
                frameRatio={1}
                sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 92vw"
                eager={index < 3}
                className={cn("rounded-lg", activity.expired && "opacity-60 grayscale")}
              />
              <SaveButton
                title={activity.title}
                isSaved
                onToggle={() => toggleSaved(activity.id)}
                className="absolute right-4 top-4"
              />

              <div className="flex flex-1 flex-col px-2 pb-2 pt-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 font-semibold leading-snug text-primary">
                    {getPriceLabel(activity.price)}
                  </p>
                  <p className="shrink-0 text-xs text-muted-foreground">
                    {activity.expired ? "Expired" : activity.category}
                  </p>
                </div>
                <h2 className="mt-1 font-serif text-2xl italic leading-tight">
                  {activity.title}
                </h2>
                <p className="mt-2 line-clamp-2 text-sm leading-6 text-foreground/80">
                  {activity.discount ?? activity.description}
                </p>

                <div className="mb-4 mt-3 grid gap-1.5 border-t border-border pt-3 text-sm text-muted-foreground">
                  <DealFact icon={Clock} text={activity.time} textClassName="line-clamp-2" />
                  <DealFact icon={MapPin} text={activity.location} textClassName="line-clamp-1" />
                </div>

                <Button
                  type="button"
                  onClick={() => planAroundActivity(activity)}
                  className="mt-auto h-10 w-full rounded-full"
                >
                  Plan around this
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </article>
          ))}
        </div>
      ) : error ? null : (
        <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-primary/25 bg-white px-6 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/[0.06] text-primary">
            <Search className="h-7 w-7" />
          </div>
          <h2 className="font-serif text-2xl italic">
            No saved activities yet
          </h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Save activities from Discover to build a shortlist for later.
          </p>
          <Button asChild className="mt-5 rounded-full">
            <Link href="/">Browse Discover</Link>
          </Button>
        </div>
      )}
    </main>
  );
}
