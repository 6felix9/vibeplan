import type { ReactNode } from "react";

// Shared by the home page and its loading state, so nothing moves when one replaces the other.

export function DiscoverMain({ children }: { children: ReactNode }) {
  return <main className="min-h-screen px-2.5 pb-14 pt-5 sm:px-6 sm:pt-7 md:px-10">{children}</main>;
}

export function DiscoverSection({ children }: { children: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-4xl pb-9 pt-4 sm:pb-12 sm:pt-8">{children}</section>
  );
}

export function DiscoverHeading() {
  return (
    <h1 className="mb-5 text-center font-serif text-[min(2.25rem,10vw)] italic leading-tight sm:mb-7 sm:text-6xl">
      Discover what fits today
    </h1>
  );
}

export function PublicPlansNote() {
  return (
    <p className="mt-2.5 text-center text-xs text-muted-foreground">
      Plans are public. Everyone can see them in History.
    </p>
  );
}
