import type {
  Deal,
  Itinerary,
  ItineraryActivity,
  ItineraryConstraints,
} from "@/lib/itinerary/types";

export function parseActivityPrice(price?: string | null) {
  if (!price) return 0;
  if (/free/i.test(price)) return 0;

  const values = Array.from(price.matchAll(/(?:S\$|\$)?\s*(\d+(?:\.\d+)?)/gi)).map(
    (match) => Number(match[1])
  );

  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function getActivityEstimate(activity: ItineraryActivity) {
  if (activity.estimated_price != null) return activity.estimated_price;
  // Deal stops without an estimate have no stated amount; "50% off" must not become S$50.
  return activity.source_deal_id ? 0 : parseActivityPrice(activity.price);
}

function hasUnknownPrice(activity: ItineraryActivity) {
  return activity.estimated_price == null && Boolean(activity.source_deal_id);
}

/** What the deal costs after any discount, or null when no amount is stated. */
export function getDealCost(deal: Deal) {
  return deal.price == null ? null : Math.max(deal.price - (deal.discount_amount ?? 0), 0);
}

export function getBudgetTotals(itinerary: Itinerary, budget?: number | null) {
  const activities = itinerary.activities.map((activity) => {
    const estimated = getActivityEstimate(activity);
    const original = activity.original_price ?? estimated;
    const savings = activity.savings ?? Math.max(original - estimated, 0);

    return {
      activity,
      estimated,
      original,
      savings,
    };
  });

  const cents = (value: number) => Math.round(value * 100) / 100;
  const total = cents(activities.reduce((sum, item) => sum + item.estimated, 0));
  const originalTotal = cents(activities.reduce((sum, item) => sum + item.original, 0));
  const savings = cents(activities.reduce((sum, item) => sum + item.savings, 0));

  return {
    activities,
    total,
    originalTotal,
    savings,
    remaining: typeof budget === "number" ? cents(budget - total) : null,
  };
}

function compactArea(area: string | null | undefined, itinerary: Itinerary) {
  if (area) return `${area}-focused`;
  const firstArea = itinerary.summary.area.split(",")[0]?.trim();
  return firstArea ? `${firstArea}-leaning` : "Area-aware";
}

export function buildMatchSignals(
  itinerary: Itinerary,
  constraints?: Partial<ItineraryConstraints> | null
) {
  const totals = getBudgetTotals(itinerary, constraints?.budget);
  const hasSavings = totals.savings > 0 || itinerary.activities.some((activity) => activity.discount);
  const indoorCount = itinerary.activities.filter((activity) =>
    [...(activity.tags ?? []), activity.category ?? ""].some((tag) => /indoor|gallery|museum|arcade/i.test(tag))
  ).length;

  return {
    budgetFit:
      typeof constraints?.budget === "number" &&
      totals.total <= constraints.budget &&
      !itinerary.activities.some(hasUnknownPrice)
        ? "Under budget"
        : typeof constraints?.budget === "number"
          ? "Budget-aware"
          : "Spend-aware",
    areaFit: compactArea(constraints?.area, itinerary),
    timeFit: constraints?.date === "tonight" ? "Tonight-ready" : "Time-fit",
    dealQuality: hasSavings ? "Deal-backed" : "Curated picks",
    travelEffort:
      itinerary.activities.length <= 4 || indoorCount >= itinerary.activities.length - 1
        ? "Low travel"
        : "Route-linked",
  };
}

export function buildPrice(deal: Deal) {
  if (deal.price_text) return deal.price_text;
  const cost = getDealCost(deal);
  if (cost == null) return "Price not listed";
  return deal.discount_amount ? `S$${cost} after promo` : `S$${cost}`;
}

export function dealToActivity(deal: Deal, id: number, time?: string): ItineraryActivity {
  const estimated = getDealCost(deal) ?? undefined;

  return {
    id,
    time: time ?? deal.best_time,
    title: deal.title,
    description: deal.description,
    location: deal.location,
    price: buildPrice(deal),
    estimated_price: estimated,
    original_price: deal.price ?? undefined,
    savings: deal.discount_amount ?? 0,
    discount: deal.discount_amount ? `Save S$${deal.discount_amount}` : undefined,
    source_link: deal.source_url ?? undefined,
    source_type: "web",
    source_deal_id: deal.id,
    category: deal.category,
    tags: deal.tags,
    ...(deal.lat != null && deal.lng != null
      ? { coordinates: { lat: deal.lat, lng: deal.lng } }
      : {}),
  };
}

export function withDerivedItineraryMetadata(
  itinerary: Itinerary,
  constraints?: Partial<ItineraryConstraints> | null
): Itinerary {
  const totals = getBudgetTotals(itinerary, constraints?.budget);
  const unpriced = itinerary.activities.filter(hasUnknownPrice).length;

  return {
    ...itinerary,
    summary: {
      ...itinerary.summary,
      budget: unpriced
        ? `S$${totals.total} for the priced stops; ${unpriced} ${unpriced === 1 ? "stop has" : "stops have"} no fixed price`
        : `Around S$${totals.total} total before optional extras`,
      perks:
        totals.savings > 0
          ? `Estimated S$${totals.savings} in deal savings, short hops, and budget control points`
          : itinerary.summary.perks,
    },
    matchSignals: buildMatchSignals(itinerary, constraints),
  };
}

export function replaceActivity(
  itinerary: Itinerary,
  targetActivityId: number,
  replacement: ItineraryActivity,
  constraints?: Partial<ItineraryConstraints> | null
) {
  const activities = itinerary.activities.map((activity) =>
    activity.id === targetActivityId
      ? {
          ...replacement,
          id: activity.id,
          time: activity.time,
        }
      : activity
  );

  return withDerivedItineraryMetadata(
    {
      ...itinerary,
      activities,
    },
    constraints
  );
}
