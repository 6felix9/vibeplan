export type HomeActivity = {
  id: string;
  title: string;
  category: string;
  description: string;
  image: string;
  price: string;
  time: string;
  location: string;
  discount?: string;
  vibe: string;
  tags: string[];
  /** Photo width / height, or null when unknown. */
  imageRatio: number | null;
};

/** A deal at least one person saved. It stays listed after it expires, marked as such. */
export type SavedDeal = HomeActivity & { expired: boolean; saveCount: number };

/** Older deals can have the scraper's "Not Applicable" price, which says nothing to a reader. */
export function getPriceLabel(price: string) {
  return price === "Not Applicable" ? "" : price;
}
