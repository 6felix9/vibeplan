import { unstable_cache } from "next/cache";
import { getDb } from "@/lib/db";
import type { HomeActivity } from "@/lib/homeActivities";
import { getPhotoRatio } from "@/lib/photoRatio";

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

async function queryActivities(today: string) {
  return toActivities(await queryActiveDeals(today));
}

const loadCachedActivities = unstable_cache(queryActivities, ["active-activities"], { revalidate: 3600 });

/** Active deals for the home page, newest first. */
export function getDeals(): Promise<HomeActivity[]> {
  const load = process.env.NODE_ENV === "development" ? queryActivities : loadCachedActivities;
  return load(singaporeToday());
}

/** Shown when a post had no photo. All are square. */
const stockPhoto = (id: string) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=900&h=900&q=80`;

const DEFAULT_IMAGE = stockPhoto("1500534314209-a25ddb2bd429");
const CATEGORY_IMAGES: Record<string, string> = {
  Food: stockPhoto("1557872943-16a5ac26437e"),
  Sports: stockPhoto("1522163182402-834f871fd851"),
  Event: stockPhoto("1489599849927-2ee91cede3ba"),
  Culture: stockPhoto("1545987796-200677ee1011"),
  Shopping: stockPhoto("1512909006721-3d6018887383"),
};

export function toActivities(deals: DealRow[]): Promise<HomeActivity[]> {
  return Promise.all(
    deals.map(async (deal) => ({
      id: deal.id,
      title: deal.title,
      category: deal.category,
      description: deal.description ?? "",
      image: deal.image_url || CATEGORY_IMAGES[deal.category] || DEFAULT_IMAGE,
      imageRatio: deal.image_url ? await getPhotoRatio(deal.image_url) : 1,
      price: deal.price ?? "Free entry",
      time: deal.time_info ?? "Daily",
      location: deal.location ?? "Singapore",
      discount: deal.discount || undefined,
      vibe: deal.vibe ?? "Tasty, spontaneous, cozy",
      tags: deal.tags.length ? deal.tags : [deal.category],
    }))
  );
}
