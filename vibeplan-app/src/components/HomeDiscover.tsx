"use client";

import { FormEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ArrowUpDown, Search, Tag } from "lucide-react";
import { DealCard } from "@/components/DealCard";
import { DealPanel } from "@/components/DealPanel";
import { getCardPhotoRatio } from "@/components/DealPhoto";
import {
  DiscoverHeading,
  DiscoverMain,
  DiscoverSection,
  PublicPlansNote,
} from "@/components/DiscoverLayout";
import { DiscoverSkeleton } from "@/components/DiscoverSkeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildActivityLoadingHref, buildPlanAroundQuery } from "@/lib/activityPlanning";
import { readCategoryCookie, writeCategoryCookie } from "@/lib/categoryCookie";
import { type HomeActivity } from "@/lib/homeActivities";
import { useSavedActivities } from "@/lib/hooks/useSavedActivities";
import { shuffleWithSeed } from "@/lib/shuffle";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 24;
const EAGER_PHOTOS = 4;

const STAGGER_MS = 45;
const MAX_STAGGERED_CARDS = 12;
const TILTS = [-2.5, 1.5, 2, -1.5, 2.5, -2];

type SortOrder = "random" | "newest" | "price-asc" | "price-desc" | "a-z";

const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "random", label: "Random" },
  { value: "newest", label: "Recently added" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "a-z", label: "A–Z" },
];

function parsePriceValue(price: string): number {
  const match = price.match(/[\d,]+(\.\d+)?/);
  if (!match) return 0;
  return parseFloat(match[0].replace(/,/g, ""));
}

/** `activities` must be newest first. */
function sortActivities(activities: HomeActivity[], sortOrder: SortOrder, shuffleSeed: number) {
  switch (sortOrder) {
    case "random":
      return shuffleWithSeed(activities, shuffleSeed);
    case "newest":
      return activities;
    case "price-asc":
      return [...activities].sort((a, b) => parsePriceValue(a.price) - parsePriceValue(b.price));
    case "price-desc":
      return [...activities].sort((a, b) => parsePriceValue(b.price) - parsePriceValue(a.price));
    case "a-z":
      return [...activities].sort((a, b) => a.title.localeCompare(b.title));
  }
}

const THREE_COLUMNS = "(min-width: 640px)";
const FOUR_COLUMNS = "(min-width: 1280px)";

function subscribeToColumnCount(onChange: () => void) {
  const queries = [THREE_COLUMNS, FOUR_COLUMNS].map((q) => window.matchMedia(q));
  queries.forEach((q) => q.addEventListener("change", onChange));
  return () => queries.forEach((q) => q.removeEventListener("change", onChange));
}

function getColumnCount() {
  if (window.matchMedia(FOUR_COLUMNS).matches) return 4;
  return window.matchMedia(THREE_COLUMNS).matches ? 3 : 2;
}

/** Rough card height in px, only used to pick the shortest column. */
function estimateCardHeight(activity: HomeActivity, columnCount: number) {
  const isMobile = columnCount === 2;
  const width = isMobile ? 165 : 285;
  const lines = (text: string, maxLines: number) =>
    Math.min(maxLines, Math.ceil(text.length / (width / 6.5)));

  const photo = width / getCardPhotoRatio(activity.imageRatio);
  const title = Math.ceil(activity.title.length / (width / 9)) * (isMobile ? 21 : 25);
  const details = lines(activity.discount ?? activity.description, 2) + lines(activity.time, 2);
  return photo + title + details * 19 + 100;
}

/**
 * Puts each card in the shortest column so far, so lower cards fill the gaps.
 * Cards added at the end never move the ones already placed.
 */
function packColumns(activities: HomeActivity[], columnCount: number) {
  const columns = Array.from({ length: columnCount }, () => ({
    height: 0,
    items: [] as { activity: HomeActivity; index: number }[],
  }));
  activities.forEach((activity, index) => {
    const shortest = columns.reduce((a, b) => (b.height < a.height ? b : a));
    shortest.items.push({ activity, index });
    shortest.height += estimateCardHeight(activity, columnCount);
  });
  return columns.map((column) => column.items);
}

const subscribeToNothing = () => () => {};

function EmptyDeals({ category, onShowAll }: { category: string; onShowAll: () => void }) {
  const isFiltered = category !== "All";

  return (
    <div className="rise-in rounded-xl border border-dashed border-primary/25 bg-white/80 px-6 py-14 text-center sm:py-20">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Tag className="h-5 w-5" />
      </div>
      <h2 className="font-serif text-2xl italic">
        {isFiltered ? `No ${category} deals right now` : "No deals right now"}
      </h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
        {isFiltered
          ? "Try another category, or browse everything."
          : "New deals are added every day. Check back soon."}
      </p>
      {isFiltered && (
        <Button type="button" onClick={onShowAll} className="mt-5 rounded-full px-5">
          Show all deals
        </Button>
      )}
    </div>
  );
}

function SortMenu({ value, onChange }: { value: SortOrder; onChange: (value: SortOrder) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutsideClick = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen]);

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="flex h-9 items-center gap-1.5 rounded-full border border-border bg-white/80 px-3.5 text-sm font-medium transition-colors duration-200 hover:border-primary/40 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-expanded:border-primary/40 aria-expanded:bg-white"
      >
        <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="sr-only">Sort: </span>
        {SORT_OPTIONS.find((option) => option.value === value)?.label}
      </button>
      {isOpen && (
        <div className="absolute right-0 top-11 z-30 min-w-[190px] origin-top-right rounded-xl border border-border bg-white p-1 shadow-card-hover duration-200 ease-smooth animate-in fade-in-0 zoom-in-95">
          {SORT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={value === option.value}
              onClick={() => {
                onChange(option.value);
                setIsOpen(false);
              }}
              className={cn(
                "w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-secondary",
                value === option.value && "font-semibold text-primary"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function HomeDiscover({
  activities,
  shuffleSeed,
  initialCategory,
  initialColumnCount,
}: {
  /** Newest first. */
  activities: HomeActivity[];
  shuffleSeed: number;
  initialCategory: string | null;
  /** For the server's HTML. 0 when it can't tell how many fit: a skeleton shows until the browser can. */
  initialColumnCount: number;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [chosenCategory, setChosenCategory] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>("random");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [openedActivity, setOpenedActivity] = useState<HomeActivity | null>(null);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const { isSaved, toggleSaved } = useSavedActivities();

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(activities.map((a) => a.category))).sort()],
    [activities]
  );

  const storedCategory = useSyncExternalStore(
    subscribeToNothing,
    readCategoryCookie,
    () => initialCategory
  );
  const wantedCategory = chosenCategory ?? storedCategory ?? "All";
  const selectedCategory = categories.includes(wantedCategory) ? wantedCategory : "All";

  const columnCount = useSyncExternalStore(
    subscribeToColumnCount,
    getColumnCount,
    () => initialColumnCount
  );

  const matchingActivities = useMemo(() => {
    const sorted = sortActivities(activities, sortOrder, shuffleSeed);
    return selectedCategory === "All"
      ? sorted
      : sorted.filter((a) => a.category === selectedCategory);
  }, [activities, sortOrder, shuffleSeed, selectedCategory]);

  const columns = useMemo(
    () => packColumns(matchingActivities.slice(0, visibleCount), columnCount || 1),
    [matchingActivities, visibleCount, columnCount]
  );

  const hasMore = visibleCount < matchingActivities.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setVisibleCount((count) => count + PAGE_SIZE);
      },
      { rootMargin: "600px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
    // visibleCount: observe again after each batch, in case the end is still in view.
  }, [hasMore, visibleCount, columnCount]);

  const selectCategory = (category: string) => {
    setChosenCategory(category);
    setVisibleCount(PAGE_SIZE);
    writeCategoryCookie(category);
  };

  const selectSortOrder = (order: SortOrder) => {
    setSortOrder(order);
    setVisibleCount(PAGE_SIZE);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedQuery = query.trim();
    if (trimmedQuery) router.push(buildActivityLoadingHref(trimmedQuery));
  };

  return (
    <>
      <DiscoverMain>
        <DiscoverSection>
          <DiscoverHeading />

          <form
            role="search"
            onSubmit={handleSubmit}
            className="flex w-full items-center gap-2 rounded-full border border-border bg-white p-1.5 pl-4 shadow-card transition duration-300 ease-smooth focus-within:border-primary/50 focus-within:shadow-card-hover sm:p-2 sm:pl-6"
          >
            <Search className="h-5 w-5 shrink-0 text-primary" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              required
              aria-label="Describe the plan you want"
              placeholder="A date idea under $40, or something artsy tonight"
              className="h-10 min-w-0 flex-1 text-ellipsis border-0 bg-transparent px-1 text-base shadow-none sm:h-11"
            />
            <Button
              type="submit"
              className="h-10 shrink-0 rounded-full px-3 active:scale-[0.97] sm:h-11 sm:px-5"
            >
              <span className="sr-only sm:not-sr-only">Plan it</span>
              <ArrowRight className="h-5 w-5 sm:ml-2" />
            </Button>
          </form>
          <PublicPlansNote />

          {categories.length > 1 && (
            <div className="mt-5 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:mt-6 sm:flex-wrap sm:justify-center sm:overflow-visible">
              {categories.map((category) => {
                const isSelected = selectedCategory === category;

                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectCategory(category)}
                    className={cn(
                      "h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition duration-300 ease-smooth active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                      isSelected
                        ? "border-primary bg-primary text-white"
                        : "border-border bg-white/80 text-foreground/80 hover:border-primary/40 hover:bg-white hover:text-foreground"
                    )}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          )}
        </DiscoverSection>

        <div className="mx-auto max-w-7xl">
          <div className="mb-4 flex min-h-9 items-center justify-between gap-3 px-1.5 sm:mb-6 sm:px-0">
            <p className="font-serif text-xl italic leading-tight sm:text-3xl">
              Activities, promos, and little plans
            </p>
            {matchingActivities.length > 0 && (
              <div className="flex shrink-0 items-center gap-3">
                <p className="hidden text-sm text-muted-foreground sm:block">
                  {matchingActivities.length} deal{matchingActivities.length === 1 ? "" : "s"}
                </p>
                <SortMenu value={sortOrder} onChange={selectSortOrder} />
              </div>
            )}
          </div>

          {matchingActivities.length === 0 ? (
            <EmptyDeals category={selectedCategory} onShowAll={() => selectCategory("All")} />
          ) : columnCount === 0 ? (
            <DiscoverSkeleton />
          ) : (
            <>
              {/* The key replays the entrance when the list changes. */}
              <div
                key={`${selectedCategory}-${sortOrder}`}
                className="flex items-start gap-2.5 sm:gap-4"
              >
                {columns.map((column, columnIndex) => (
                  <div
                    key={columnIndex}
                    className="flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-4"
                  >
                    {column.map(({ activity, index }) => (
                      <DealCard
                        key={activity.id}
                        activity={activity}
                        isSaved={isSaved(activity.id)}
                        eager={index < EAGER_PHOTOS}
                        delayMs={Math.min(index % PAGE_SIZE, MAX_STAGGERED_CARDS) * STAGGER_MS}
                        tiltDeg={TILTS[index % TILTS.length]}
                        onOpen={() => {
                          setOpenedActivity(activity);
                          setIsPanelOpen(true);
                        }}
                        onToggleSaved={() => toggleSaved(activity.id)}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <div ref={sentinelRef} className="h-1" />
            </>
          )}
        </div>
      </DiscoverMain>

      <DealPanel
        activity={openedActivity}
        open={isPanelOpen}
        onClose={() => setIsPanelOpen(false)}
        onPlan={(activity) =>
          router.push(buildActivityLoadingHref(buildPlanAroundQuery(activity)))
        }
      />
    </>
  );
}
