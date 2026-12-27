// Recall@8 on the first 100 queries with at least one relevant deal. Relevant = at least 2 of 3 judges say so.
import "./hooks.mjs";
import { readFileSync } from "node:fs";
import { Q } from "./search-queries-100.mjs";
const { buildIndex, hybridSearch } = await import("../src/lib/itinerary/hybridSearch.ts");
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const raw = read("../src/data/deals.json").filter((d) => d.description), emb = read("../src/data/deal-embeddings.json"), labels = read("results/search-labels-100.json");
const MODELS = ["gpt-oss-120b", "qwen4:35b", "glm-5.3-flash"], CHUNKS = [0, 126];
const missing = Q.flatMap((q) => MODELS.flatMap((m) => CHUNKS.filter((i) => !labels[`${m}|${q}|${i}`]).map((i) => `${m}|${q}|${i}`)));
if (missing.length) console.log("MISSING LABELS", missing.length, missing.slice(0, 5));
const votes = Q.map((q) => { const v = new Map(); for (const m of MODELS) for (const i of CHUNKS) for (const id of labels[`${m}|${q}|${i}`] ?? []) v.set(id, (v.get(id) ?? 0) + 1); return v; });
const relevant = votes.map((v) => new Set([...v].filter(([, n]) => n >= 2).map(([id]) => id)));
const withAnswer = Q.map((_, i) => i).filter((i) => relevant[i].size), used = withAnswer.slice(0, 100);
const marked = votes.flatMap((v) => [...v.values()]);
console.log(`${Q.length} queries, ${withAnswer.length} with a relevant deal, scoring ${used.length} (${used.filter((i) => i < 30).length} original, ${used.filter((i) => i >= 30).length} new)`);
console.log(`all 3 judges agree on ${(100 * marked.filter((n) => n === 3).length / marked.length).toFixed(0)}% of deals any judge marked`);
const vec = (b) => new Float32Array(Uint8Array.from(Buffer.from(b, "base64")).buffer);
const vectors = new Map(raw.map((d) => [d.id, vec(emb.vectors[d.id])]));
const cos = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] ** 2; y += b[i] ** 2; } return s / Math.sqrt(x * y); };
const index = buildIndex(raw.map((d) => ({ id: d.id, title: d.title, location: d.location || "", tags: d.tags || [], body: [d.description, d.discount, d.price, d.vibe, d.category].filter(Boolean).join(" ") })));
async function embed(input, tries = 4) {
  try {
    const res = await fetch("https://soclaas-api.comp.nus.edu.sg/v1/embeddings", { method: "POST", signal: AbortSignal.timeout(12000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SOCLAAS_API_KEY}` }, body: JSON.stringify({ model: emb.model, input }) });
    if (!res.ok) throw new Error(`${res.status}`);
    return (await res.json()).data.map((d) => d.embedding);
  } catch (e) { if (tries > 1) return embed(input, tries - 1); throw e; }
}
const qv = (await Promise.all(Array.from({ length: Math.ceil(Q.length / 40) }, (_, k) => embed(Q.slice(k * 40, k * 40 + 40))))).flat();
const methods = { keyword: [true, false], vector: [false, true], "hybrid (live)": [true, true] };
const hits = Object.fromEntries(Object.entries(methods).map(([name, [kw, v]]) => [name, Q.map((q, i) =>
  hybridSearch(index, { queryText: kw ? q : "", similarities: v ? new Map(raw.map((d) => [d.id, cos(vectors.get(d.id), qv[i])])) : null, limit: 8, minSimilarity: 0.45 }).map((r) => r.id))]));
const recall = (m, i) => hits[m][i].filter((id) => relevant[i].has(id)).length / Math.min(8, relevant[i].size);
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const ci = (x) => { const b = Array.from({ length: 10000 }, () => mean(x.map(() => x[Math.floor(Math.random() * x.length)]))).sort((a, c) => a - c); return `${(100 * b[250]).toFixed(1)} to ${(100 * b[9749]).toFixed(1)}`; };
const row = (m, is) => ({ "recall@8 %": +(100 * mean(is.map((i) => recall(m, i)))).toFixed(1), "95% CI": ci(is.map((i) => recall(m, i))), "top hit relevant %": +(100 * mean(is.map((i) => +relevant[i].has(hits[m][i][0])))).toFixed(1), "found at least one %": +(100 * mean(is.map((i) => +(recall(m, i) > 0)))).toFixed(1) });
for (const [name, is] of [["ALL", used], ["original only", used.filter((i) => i < 30)], ["new only", used.filter((i) => i >= 30)]]) {
  console.log(`\n${name}: ${is.length} queries`);
  console.table(Object.fromEntries(Object.keys(methods).map((m) => [m, row(m, is)])));
}
for (const base of ["keyword", "vector"]) { const d = used.map((i) => recall("hybrid (live)", i) - recall(base, i)); console.log(`hybrid minus ${base}: ${(100 * mean(d)).toFixed(1)} points (95% CI ${ci(d)}); better/worse on ${d.filter((x) => x > 0).length}/${d.filter((x) => x < 0).length}`); }
console.log("\nhybrid's worst:", used.map((i) => [Q[i], +recall("hybrid (live)", i).toFixed(2), relevant[i].size]).sort((a, b) => a[1] - b[1]).slice(0, 12));
