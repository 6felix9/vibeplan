"use client";

import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

const TALLEST_RATIO = 4 / 5;
const WIDEST_RATIO = 1.91;

/** Width of a home page card. The panel asks for it too, so it can reuse the loaded photo. */
export const CARD_PHOTO_SIZES =
  "(min-width: 1360px) 300px, (min-width: 1280px) 23vw, (min-width: 640px) 31vw, 47vw";

/** The photo's own shape, except for extreme ones, which would make a card too long or too flat. */
export function getCardPhotoRatio(imageRatio: number | null) {
  return Math.min(WIDEST_RATIO, Math.max(TALLEST_RATIO, imageRatio ?? 1));
}

/**
 * Always shows the whole photo. Where the frame has another shape than the photo, a blurred
 * copy fills the space around it.
 */
export function DealPhoto({
  src,
  alt,
  imageRatio,
  frameRatio,
  sizes,
  backdropSizes = sizes,
  eager = false,
  fadeIn = true,
  className,
}: {
  src: string;
  alt: string;
  imageRatio: number | null;
  /** Frame width / height. */
  frameRatio: number;
  sizes: string;
  backdropSizes?: string;
  eager?: boolean;
  fadeIn?: boolean;
  className?: string;
}) {
  const [isLoaded, setIsLoaded] = useState(false);
  const fillsFrame = imageRatio !== null && Math.abs(imageRatio / frameRatio - 1) < 0.03;

  return (
    <div
      className={cn("relative w-full overflow-hidden bg-primary/[0.06]", className)}
      style={{ aspectRatio: frameRatio }}
    >
      {!fillsFrame && (
        <Image
          src={src}
          alt=""
          aria-hidden
          fill
          sizes={backdropSizes}
          loading={eager ? "eager" : "lazy"}
          className="scale-125 object-cover opacity-70 blur-2xl"
        />
      )}
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
        onLoad={() => setIsLoaded(true)}
        className={cn(
          "transition-opacity duration-500 ease-out",
          fillsFrame ? "object-cover" : "object-contain",
          fadeIn && !isLoaded ? "opacity-0" : "opacity-100"
        )}
      />
    </div>
  );
}
