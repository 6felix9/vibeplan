import type { HomeActivity } from "@/lib/homeActivities";
import { mapDbDealToActivity } from "@/lib/deals";
import snapshot from "@/data/deals.json";

// Supabase is retired: the dashboard reads a frozen snapshot of scraped deals.
const staticDeals: HomeActivity[] = (snapshot as Parameters<typeof mapDbDealToActivity>[0][]).map((deal, idx) =>
  mapDbDealToActivity(deal, idx)
);

export async function getDeals(): Promise<HomeActivity[]> {
  return staticDeals;
}

export async function fetchDealsPage(offset: number, limit: number): Promise<HomeActivity[]> {
  return staticDeals.slice(offset, offset + limit);
}

export function getDealCategories(): string[] {
  return Array.from(new Set(staticDeals.map((deal) => deal.category))).sort();
}
