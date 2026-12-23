import { Heart } from "lucide-react";
import { cn } from "@/lib/utils";

export function SaveButton({
  title,
  isSaved,
  onToggle,
  className,
}: {
  title: string;
  isSaved: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={isSaved ? `Unsave ${title}` : `Save ${title}`}
      onClick={onToggle}
      className={cn(
        // Small on phones so it hides less of the photo; `before` keeps the tap area large.
        "flex h-7 w-7 items-center justify-center rounded-full bg-white/95 text-primary shadow-sm transition duration-300 ease-smooth before:absolute before:-inset-2 hover:scale-110 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:h-9 sm:w-9",
        className
      )}
    >
      <Heart
        className={cn(
          "h-4 w-4 transition-[fill] duration-300 sm:h-[18px] sm:w-[18px]",
          isSaved ? "fill-current" : "fill-transparent"
        )}
      />
    </button>
  );
}
