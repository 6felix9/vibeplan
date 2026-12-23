import { unstable_cache } from "next/cache";
import { getDb } from "@/lib/db";
import type { HomeActivity } from "@/lib/homeActivities";

export type DealRow = {
  id: string;
  title: string;
  category: string;
  description: string | null;
  image_url: string | null;
  price: string | null;
  time_info: string | null;
  location: string | null;
  discount: string | null;
  vibe: string | null;
  tags: string[];
  source_link: string | null;
  lat: number | null;
  lng: number | null;
};

/** Today's date in Singapore as YYYY-MM-DD, whatever the server's time zone. */
export function singaporeToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
}

async function queryActiveDeals(today: string) {
  const rows = await getDb()`
    select id, title, category, description, image_url, price, time_info, location,
      discount, vibe, tags, source_link, lat, lng
    from deals
    where expires_on is null or expires_on >= ${today}::date
    order by posted_at desc nulls last, created_at desc, id`;
  return rows as DealRow[];
}

// No embeddings above: Next refuses to cache items over 2 MB. The date is part of the cache
// key, so expired deals drop out at midnight rather than up to an hour later.
const loadCachedDeals = unstable_cache(queryActiveDeals, ["active-deals"], { revalidate: 3600 });

export function getActiveDeals() {
  // Locally, always show what is in the database now.
  const load = process.env.NODE_ENV === "development" ? queryActiveDeals : loadCachedDeals;
  return load(singaporeToday());
}

export async function getDeals(): Promise<HomeActivity[]> {
  return (await getActiveDeals()).map(mapDbDealToActivity);
}

export async function fetchDealsPage(offset: number, limit: number): Promise<HomeActivity[]> {
  return (await getDeals()).slice(offset, offset + limit);
}

export async function getDealCategories(): Promise<string[]> {
  return Array.from(new Set((await getActiveDeals()).map((deal) => deal.category))).sort();
}

export const mapDbDealToActivity = (deal: DealRow, index: number): HomeActivity => {
  const imageClasses = ["h-28 sm:h-48", "h-32 sm:h-60", "h-24 sm:h-44", "h-[7.5rem] sm:h-56", "h-36 sm:h-72", "h-24 sm:h-40"];
  const noteClasses = ["rotate-[-1.5deg]", "rotate-[1deg]", "rotate-[0.5deg]", "rotate-[-0.5deg]", "rotate-[1.5deg]", "rotate-[-1deg]", "rotate-[0.75deg]", "rotate-[-1.25deg]"];

  const imageClass = imageClasses[index % imageClasses.length];
  const noteClass = noteClasses[index % noteClasses.length];

  const defaultImages: Record<string, string> = {
    "Food": "https://images.unsplash.com/photo-1557872943-16a5ac26437e?auto=format&fit=crop&w=900&q=80",
    "Sports": "https://images.unsplash.com/photo-1522163182402-834f871fd851?auto=format&fit=crop&w=900&q=80",
    "Event": "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=900&q=80",
    "Culture": "https://images.unsplash.com/photo-1545987796-200677ee1011?auto=format&fit=crop&w=900&q=80",
    "Shopping": "https://images.unsplash.com/photo-1512909006721-3d6018887383?auto=format&fit=crop&w=900&q=80",
    "Default": "https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=900&q=80",
  };

  const image = deal.image_url || defaultImages[deal.category] || defaultImages["Default"];

  return {
    id: deal.id,
    title: deal.title,
    category: deal.category,
    description: deal.description ?? "",
    image,
    price: deal.price ?? "Free entry",
    time: deal.time_info ?? "Daily",
    location: deal.location ?? "Singapore",
    discount: deal.discount || undefined,
    vibe: deal.vibe ?? "Tasty, spontaneous, cozy",
    tags: deal.tags.length ? deal.tags : [deal.category],
    imageClass,
    noteClass,
  };
};
