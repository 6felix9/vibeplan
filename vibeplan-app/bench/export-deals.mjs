// Freezes the deals that were active on FREEZE_DATE. Read-only: one SELECT.
import { neon } from "@neondatabase/serverless";
import { writeFileSync } from "node:fs";
const FREEZE_DATE = "2026-12-23";
const rows = await neon(process.env.DATABASE_URL)`
  select id, title, category, description, image_url, price, time_info, location, discount, vibe,
    tags, source_link, lat, lng, embedding_model, embedding::text as embedding
  from deals where expires_on is null or expires_on >= ${FREEZE_DATE}::date
  order by posted_at desc nulls last, created_at desc, id`;
for (const r of rows) {
  r.embedding = JSON.parse(r.embedding);
  if (/\.me\/(\+|joinchat|c\/)/.test(r.source_link ?? "")) r.source_link = null; // private invites
}
writeFileSync(new URL("data/deals.json", import.meta.url), JSON.stringify({ date: FREEZE_DATE, deals: rows }));
console.log(rows.length, "deals frozen");
