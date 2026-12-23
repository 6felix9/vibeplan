import type { CSSProperties } from "react";
import { Clock, MapPin } from "lucide-react";
import { DealFact } from "@/components/DealFact";
import { CARD_PHOTO_SIZES, DealPhoto, getCardPhotoRatio } from "@/components/DealPhoto";
import { SaveButton } from "@/components/SaveButton";
import { getPriceLabel, type HomeActivity } from "@/lib/homeActivities";

export function DealCard({
  activity,
  isSaved,
  eager,
  delayMs,
  tiltDeg,
  onOpen,
  onToggleSaved,
}: {
  activity: HomeActivity;
  isSaved: boolean;
  eager: boolean;
  /** Entrance: how long to wait, and the angle the card settles from. */
  delayMs: number;
  tiltDeg: number;
  onOpen: () => void;
  onToggleSaved: () => void;
}) {
  return (
    <article
      style={{ "--delay": `${delayMs}ms`, "--tilt": `${tiltDeg}deg` } as CSSProperties}
      className="rise-in group relative rounded-xl border border-border bg-white p-1.5 shadow-card transition duration-300 ease-smooth focus-within:border-primary/40 hover:-translate-y-1 hover:border-primary/30 hover:shadow-card-hover sm:p-2"
    >
      <DealPhoto
        src={activity.image}
        alt=""
        imageRatio={activity.imageRatio}
        frameRatio={getCardPhotoRatio(activity.imageRatio)}
        sizes={CARD_PHOTO_SIZES}
        eager={eager}
        // The first photos can arrive before JavaScript, so they must not wait for it to show.
        fadeIn={!eager}
        className="rounded-lg"
      />

      <div className="px-1 pb-1.5 pt-2.5 sm:px-2 sm:pb-2 sm:pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <p className="line-clamp-2 min-w-0 text-sm font-semibold leading-snug text-primary sm:text-base">
            {getPriceLabel(activity.price)}
          </p>
          <p className="shrink-0 text-xs text-muted-foreground">{activity.category}</p>
        </div>

        <h2 className="mt-1 font-serif text-lg italic leading-[1.15] sm:text-[1.375rem]">
          {/* The button covers the whole card; the save button sits above it. */}
          <button
            type="button"
            onClick={onOpen}
            className="text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-offset-2"
          >
            {activity.title}
          </button>
        </h2>

        <p className="mt-1.5 line-clamp-2 text-xs leading-[1.5] text-foreground/80 sm:text-[13px]">
          {activity.discount ?? activity.description}
        </p>

        <div className="mt-2.5 grid gap-1 border-t border-border pt-2.5 text-xs leading-[1.45] text-muted-foreground">
          <DealFact icon={Clock} text={activity.time} textClassName="line-clamp-2" />
          <DealFact icon={MapPin} text={activity.location} textClassName="line-clamp-1" />
        </div>
      </div>

      <SaveButton
        title={activity.title}
        isSaved={isSaved}
        onToggle={onToggleSaved}
        className="absolute right-2.5 top-2.5 z-10 sm:right-4 sm:top-4"
      />
    </article>
  );
}
