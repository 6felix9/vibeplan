import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** An icon with a line of text. Shows nothing when the deal does not have the text. */
export function DealFact({
  icon: Icon,
  text,
  className,
  textClassName,
}: {
  icon: LucideIcon;
  text: string | undefined;
  className?: string;
  textClassName?: string;
}) {
  if (!text) return null;

  return (
    <div className={cn("flex min-w-0 items-start gap-2", className)}>
      <Icon className="mt-[0.2em] h-[1.1em] w-[1.1em] shrink-0 text-muted-foreground" />
      <span className={cn("min-w-0", textClassName)}>{text}</span>
    </div>
  );
}
