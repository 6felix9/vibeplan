import { ArrowRight, CalendarDays, MapPin, Sparkles } from "lucide-react";
import { DealFact } from "@/components/DealFact";
import { CARD_PHOTO_SIZES, DealPhoto } from "@/components/DealPhoto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { getPriceLabel, type HomeActivity } from "@/lib/homeActivities";

export function DealPanel({
  activity,
  open,
  onClose,
  onPlan,
}: {
  /** Stays set while the panel closes, so it does not empty as it slides away. */
  activity: HomeActivity | null;
  open: boolean;
  onClose: () => void;
  onPlan: (activity: HomeActivity) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col border-border bg-white p-0 sm:max-w-xl"
      >
        {activity && (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <DealPhoto
                key={activity.id}
                src={activity.image}
                alt={activity.title}
                imageRatio={activity.imageRatio}
                frameRatio={Math.max(1.35, activity.imageRatio ?? 1)}
                sizes="(min-width: 640px) 36rem, 100vw"
                backdropSizes={CARD_PHOTO_SIZES}
                eager
              />

              <div className="space-y-6 p-6">
                <SheetHeader className="space-y-3 text-left">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-xl font-semibold leading-snug text-primary">
                      {getPriceLabel(activity.price)}
                    </p>
                    <p className="shrink-0 text-sm text-muted-foreground">{activity.category}</p>
                  </div>
                  <SheetTitle className="font-serif text-4xl font-normal italic leading-[1.1]">
                    {activity.title}
                  </SheetTitle>
                  <SheetDescription className="text-base leading-7 text-foreground/80">
                    {activity.description}
                  </SheetDescription>
                </SheetHeader>

                <div className="grid gap-3 rounded-xl bg-secondary p-4 text-[15px] leading-6">
                  <DealFact icon={Sparkles} text={activity.discount} className="gap-3 font-medium" />
                  <DealFact icon={CalendarDays} text={activity.time} className="gap-3" />
                  <DealFact icon={MapPin} text={activity.location} className="gap-3" />
                </div>

                <p className="text-[15px] leading-6">
                  <span className="text-muted-foreground">Best for: </span>
                  {activity.vibe}
                </p>

                <div className="flex flex-wrap gap-2">
                  {activity.tags.map((tag) => (
                    <Badge key={tag} variant="outline" className="font-medium">
                      {tag}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t border-border p-4 sm:px-6">
              <Button
                type="button"
                onClick={() => onPlan(activity)}
                className="h-12 w-full rounded-full text-base"
              >
                Plan around this
                <ArrowRight className="ml-2 h-5 w-5" />
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
