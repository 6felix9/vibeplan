"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, Heart, MapPin } from "lucide-react";
import { DealFact } from "@/components/DealFact";
import { DealPhoto } from "@/components/DealPhoto";
import { SaveButton } from "@/components/SaveButton";
import { Button } from "@/components/ui/button";
import {
  buildActivityLoadingHref,
  buildPlanAroundQuery,
} from "@/lib/activityPlanning";
import { getPriceLabel, type SavedDeal } from "@/lib/homeActivities";
import { useSavedActivities } from "@/lib/hooks/useSavedActivities";
import { cn } from "@/lib/utils";

export function SavedDeals({ deals }: { deals: SavedDeal[] | null }) {
  const router = useRouter();
  const { error, isSaved, toggleSaved } = useSavedActivities();
  const message = deals ? error : "We couldn't load the saved deals. Please refresh to try again.";

  const planAroundActivity = (activity: SavedDeal) => {
    router.push(buildActivityLoadingHref(buildPlanAroundQuery(activity)));
  };

  const handleToggle = async (id: string) => {
    await toggleSaved(id);
    router.refresh(); // the counts come from the server
  };

  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-14 pt-6 sm:px-6 md:px-10">
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="font-serif text-3xl italic sm:text-5xl">What people are saving</h1>
        <p className="max-w-sm text-sm leading-6 text-muted-foreground">
          Deals saved by everyone, most saved first.
        </p>
      </div>

      {message && (
        <div className="mb-4 rounded-lg border border-primary/25 bg-primary/[0.06] px-4 py-3 text-sm text-primary-dark">
          {message}
        </div>
      )}

      {deals && deals.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {deals.map((activity, index) => (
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
                isSaved={isSaved(activity.id)}
                onToggle={() => handleToggle(activity.id)}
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
                  <DealFact
                    icon={Heart}
                    text={`Saved by ${activity.saveCount} ${activity.saveCount === 1 ? "person" : "people"}`}
                    textClassName="font-medium text-foreground"
                  />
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
      ) : deals && (
        <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-primary/25 bg-white px-6 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/[0.06] text-primary">
            <Heart className="h-7 w-7" />
          </div>
          <h2 className="font-serif text-2xl italic">
            Nothing saved yet
          </h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Tap the heart on a deal in Discover and it shows up here for everyone.
          </p>
          <Button asChild className="mt-5 rounded-full">
            <Link href="/">Browse Discover</Link>
          </Button>
        </div>
      )}
    </main>
  );
}
