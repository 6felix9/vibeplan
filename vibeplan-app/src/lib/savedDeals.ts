import { getDb } from "@/lib/db";
import { singaporeToday, toActivities, type DealRow } from "@/lib/deals";
import type { SavedDeal } from "@/lib/homeActivities";

const MAX_DEALS = 60;

/** Deals saved by anyone: current ones first, then by how many people saved them. */
export async function getSavedDeals(): Promise<SavedDeal[]> {
  const rows = await getDb()`
    select d.id, d.title, d.category, d.description, d.image_url, d.price, d.time_info,
      d.location, d.discount, d.vibe, d.tags, s.save_count,
      coalesce(d.expires_on < ${singaporeToday()}::date, false) as expired
    from (
      select deal_id, count(*)::int as save_count, max(created_at) as last_saved_at
      from saved_activities
      group by deal_id
    ) s join deals d on d.id = s.deal_id
    order by expired, s.save_count desc, s.last_saved_at desc, d.id
    limit ${MAX_DEALS}`;

  const activities = await toActivities(rows as DealRow[]);
  return activities.map((activity, index) => ({
    ...activity,
    expired: rows[index].expired,
    saveCount: rows[index].save_count,
  }));
}
