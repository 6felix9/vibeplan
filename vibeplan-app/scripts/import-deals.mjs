// Upserts the deals snapshot into Neon. Safe to run again:
//   node --env-file=.env.local scripts/import-deals.mjs
import { readFile } from "node:fs/promises";
import { neon } from "@neondatabase/serverless";

const PUBLIC_CHANNELS = new Set(["confirmgood", "goodlobang", "nusfoodies", "ThisCounted"]);

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const sql = neon(process.env.DATABASE_URL);

const readJson = async (name) =>
  JSON.parse(await readFile(new URL(`../src/data/${name}`, import.meta.url), "utf8"));
const [allDeals, embeddings, expiry] = await Promise.all(
  ["deals.json", "deal-embeddings.json", "deal-expiry.json"].map(readJson)
);

// Posts the scraper could not parse; the app never searched them.
const deals = allDeals.filter((deal) => deal.description && deal.title !== "Featured Deal");

function toVector(base64) {
  if (!base64) return null;
  const bytes = Buffer.from(base64, "base64");
  const values = Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4));
  return `[${values.join(",")}]`;
}

function upsert(deal) {
  const separator = deal.id.indexOf(":");
  const channel = deal.id.slice(0, separator);
  const rest = deal.id.slice(separator + 1);
  const messageId = /^\d+$/.test(rest) ? rest : null;
  const sourceLink =
    messageId && PUBLIC_CHANNELS.has(channel) ? `https://t.me/${channel}/${messageId}` : null;
  const embedding = toVector(embeddings.vectors[deal.id]);

  return sql`
    insert into deals (
      id, title, category, description, image_url, price, time_info, location, discount, vibe,
      tags, source_link, channel_name, message_id, expires_on, embedding_model, embedding
    ) values (
      ${deal.id}, ${deal.title}, ${deal.category}, ${deal.description}, ${deal.image ?? null},
      ${deal.price ?? null}, ${deal.time ?? null}, ${deal.location ?? null},
      ${deal.discount ?? null}, ${deal.vibe ?? null}, ${deal.tags ?? []}, ${sourceLink},
      ${channel}, ${messageId}, ${expiry[deal.id] ?? null},
      ${embedding && embeddings.model}, ${embedding}::vector
    )
    on conflict (id) do update set
      title = excluded.title,
      category = excluded.category,
      description = excluded.description,
      image_url = excluded.image_url,
      price = excluded.price,
      time_info = excluded.time_info,
      location = excluded.location,
      discount = excluded.discount,
      vibe = excluded.vibe,
      tags = excluded.tags,
      source_link = excluded.source_link,
      channel_name = excluded.channel_name,
      message_id = excluded.message_id,
      expires_on = excluded.expires_on,
      embedding_model = excluded.embedding_model,
      embedding = excluded.embedding`;
}

await sql.transaction(deals.map(upsert));

const count = (test) => deals.filter(test).length;
console.log(`Imported ${deals.length} deals, skipped ${allDeals.length - deals.length}.`);
console.log(`Without an embedding: ${count((d) => !embeddings.vectors[d.id])}.`);
console.log(`Not in deal-expiry.json: ${count((d) => !(d.id in expiry))}.`);
