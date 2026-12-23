import { createHash } from "node:crypto";
import { getDb } from "@/lib/db";

// The session ID comes from the client, so it is backed by an IP limit and an overall cap.
export const SESSION_LIMIT = 5;
const IP_LIMIT = 20;
const TOTAL_LIMIT = 200;

// Any fixed number: it only has to be the same for every request.
const LOCK_ID = 72_001;

/** Records a hit unless a limit is reached. Limits cover a rolling 24 hours. */
export async function checkItineraryRateLimit(
  sessionId: string,
  ip: string | null
): Promise<{ allowed: boolean; resetAt: Date | null }> {
  const limits: [string, number][] = [
    [`session:${sessionId}`, SESSION_LIMIT],
    ["total", TOTAL_LIMIT],
  ];
  if (ip) limits.push([`ip:${createHash("sha256").update(ip).digest("hex")}`, IP_LIMIT]);

  const sql = getDb();
  // The lock makes concurrent requests take turns, so two cannot both take the last slot.
  const [, , [row]] = await sql.transaction([
    sql`select pg_advisory_xact_lock(${LOCK_ID})`,
    sql`delete from rate_limit_hits where hit_at <= now() - interval '24 hours'`,
    sql`
      with limits as (
        select * from unnest(
          ${limits.map(([key]) => key)}::text[], ${limits.map(([, max]) => max)}::int[]
        ) as l (key, max_hits)
      ), reached as (
        select min(hit_at) as oldest
        from limits join rate_limit_hits using (key)
        group by key, max_hits
        having count(*) >= max_hits
      ), recorded as (
        insert into rate_limit_hits (key)
        select key from limits where not exists (select from reached)
      )
      select max(oldest) + interval '24 hours' as reset_at from reached`,
  ]);

  const resetAt = row.reset_at as Date | null;
  return { allowed: !resetAt, resetAt };
}
