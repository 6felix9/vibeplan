// Embeds every deal in src/data/deals.json into src/data/deal-embeddings.json.
// Run after changing deals.json: npm run embed:deals
import { readFile, writeFile } from "node:fs/promises";

const MODEL = "bge-m3";
const BASE_URL = process.env.SOCLAAS_BASE_URL || "https://soclaas-api.comp.nus.edu.sg/v1";
const BATCH_SIZE = 32;
const dataDir = new URL("../src/data/", import.meta.url);

if (!process.env.SOCLAAS_API_KEY) throw new Error("SOCLAAS_API_KEY is required.");

// Same fields as build_embedding_text in telegram-scraper-python/scrape_to_supabase.py.
const embeddingText = (deal) =>
  [
    deal.title,
    deal.description ?? "",
    `Category: ${deal.category}`,
    `Location: ${deal.location ?? "Singapore"}`,
    `Price: ${deal.price ?? ""}`,
    `Discount: ${deal.discount ?? ""}`,
    `Vibe: ${deal.vibe ?? ""}`,
    `Tags: ${(deal.tags ?? []).join(", ")}`,
  ].join("\n");

const deals = JSON.parse(await readFile(new URL("deals.json", dataDir), "utf8"));
const vectors = {};
let dimensions = 0;

for (let start = 0; start < deals.length; start += BATCH_SIZE) {
  const batch = deals.slice(start, start + BATCH_SIZE);
  const response = await fetch(`${BASE_URL}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.SOCLAAS_API_KEY}`,
    },
    body: JSON.stringify({ model: MODEL, input: batch.map(embeddingText) }),
  });
  if (!response.ok) throw new Error(`Embedding failed: ${response.status} ${await response.text()}`);
  const { data } = await response.json();
  for (const { index, embedding } of data) {
    dimensions = embedding.length;
    // Stored as base64 float32, which the app decodes directly.
    vectors[batch[index].id] = Buffer.from(new Float32Array(embedding).buffer).toString("base64");
  }
}

await writeFile(
  new URL("deal-embeddings.json", dataDir),
  `${JSON.stringify({ model: MODEL, dimensions, vectors }, null, 1)}\n`
);
console.log(`Embedded ${Object.keys(vectors).length} deals with ${MODEL} (${dimensions} dimensions).`);
