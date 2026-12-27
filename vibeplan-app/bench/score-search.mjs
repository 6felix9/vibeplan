// Recall and precision in the top 8 for keyword, vector and hybrid search, under three sets of relevance labels.
import "./hooks.mjs";
import { readFileSync } from "node:fs";
import { Q } from "./search-queries.mjs";
const { buildIndex, hybridSearch } = await import("../src/lib/itinerary/hybridSearch.ts");
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const raw = read("../src/data/deals.json").filter((d) => d.description), emb = read("../src/data/deal-embeddings.json"), llm = read("results/search-labels.json");
const vec = (b) => new Float32Array(Uint8Array.from(Buffer.from(b, "base64")).buffer);
const vectors = new Map(raw.map((d) => [d.id, vec(emb.vectors[d.id])]));
const cos = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] ** 2; y += b[i] ** 2; } return s / Math.sqrt(x * y); };
const index = buildIndex(raw.map((d) => ({ id: d.id, title: d.title, location: d.location || "", tags: d.tags || [], body: [d.description, d.discount, d.price, d.vibe, d.category].filter(Boolean).join(" ") })));
const res = await fetch("https://soclaas-api.comp.nus.edu.sg/v1/embeddings", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SOCLAAS_API_KEY}` }, body: JSON.stringify({ model: emb.model, input: Q.map((q) => q[1]) }) });
if (!res.ok) throw new Error(await res.text());
const qv = (await res.json()).data.map((d) => d.embedding);
const methods = { keyword: [true, false, 0], "vector, no cutoff": [false, true, -1], "vector, 0.45 cutoff": [false, true, 0.45], "hybrid (live)": [true, true, 0.45] };
const results = Object.fromEntries(Object.entries(methods).map(([name, [kw, v, min]]) => [name, Q.map(([, q], i) =>
  hybridSearch(index, { queryText: kw ? q : "", similarities: v ? new Map(raw.map((d) => [d.id, cos(vectors.get(d.id), qv[i])])) : null, limit: 8, minSimilarity: min }).map((r) => r.id))]));
const models = Object.keys(llm), set = (m, i) => new Set(llm[m][i] ?? []);
// DeepSeek kept timing out on these broad queries, so its labels are incomplete: judged results skip them.
const INCOMPLETE = new Set([7, 14, 17, 28]);
const labelSets = {
  "keyword patterns (original)": Q.map(([, , rel]) => new Set(raw.filter(rel).map((d) => d.id))),
  "both LLM judges agree": Q.map((_, i) => INCOMPLETE.has(i) ? new Set() : new Set([...set(models[0], i)].filter((id) => set(models[1], i).has(id)))),
  "either LLM judge": Q.map((_, i) => INCOMPLETE.has(i) ? new Set() : new Set([...set(models[0], i), ...set(models[1], i)])),
};
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const quant = (x, p) => [...x].sort((a, b) => a - b)[Math.floor(p * (x.length - 1))];
for (const [name, labels] of Object.entries(labelSets)) {
  const used = Q.map((_, i) => i).filter((i) => labels[i].size);
  const recall = (m, i) => results[m][i].filter((id) => labels[i].has(id)).length / Math.min(8, labels[i].size);
  console.log(`\n${name}: ${used.length} queries with labels, ${mean(used.map((i) => labels[i].size)).toFixed(1)} relevant on average`);
  console.table(Object.fromEntries(Object.keys(methods).map((m) => [m, { "recall@8 %": +(100 * mean(used.map((i) => recall(m, i)))).toFixed(1), "queries with none found": used.filter((i) => recall(m, i) === 0).length }])));
  for (const base of Object.keys(methods).slice(0, 3)) {
    const d = used.map((i) => recall("hybrid (live)", i) - recall(base, i));
    const b = Array.from({ length: 5000 }, () => mean(d.map(() => d[Math.floor(Math.random() * d.length)])));
    console.log(`hybrid minus ${base}: ${(100 * mean(d)).toFixed(1)} points (95% CI ${(100 * quant(b, 0.025)).toFixed(1)} to ${(100 * quant(b, 0.975)).toFixed(1)}); better/worse on ${d.filter((x) => x > 0).length}/${d.filter((x) => x < 0).length}`);
  }
}
