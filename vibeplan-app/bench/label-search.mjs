// Two LLM judges each read all 252 snapshot deals for all 30 queries, without seeing any search results.
import { readFileSync, writeFileSync } from "node:fs";
import { Q } from "./search-queries.mjs";
const deals = JSON.parse(readFileSync(new URL("../src/data/deals.json", import.meta.url))).filter((d) => d.description);
const key = process.env.SOCLAAS_API_KEY, SIZE = +(process.argv[3] ?? 84);
const jobs = [];
for (const model of ["deepseek-v4.1-flash", "gpt-oss-120b"])
  Q.forEach(([, query], q) => { for (let i = 0; i < deals.length; i += SIZE) jobs.push({ model, query, q, i }); });
// Optional: relabel only some queries, e.g. "deepseek-v4.1-flash:7,14", keeping the other labels.
const [onlyModel, onlyQ] = (process.argv[2] ?? "").split(":");
const labels = onlyModel ? JSON.parse(readFileSync(new URL("results/search-labels.json", import.meta.url))) : {};
if (onlyModel) {
  const qs = onlyQ.split(",").map(Number);
  jobs.splice(0, jobs.length, ...jobs.filter((j) => j.model === onlyModel && qs.includes(j.q)));
  for (const q of qs) labels[onlyModel][q] = [];
}
 let next = Date.now(), failed = 0;
const slot = async () => { const t = Math.max(next, Date.now()); next = t + 850; await new Promise((r) => setTimeout(r, Math.max(0, t - Date.now()))); };
async function judge({ model, query, q, i }) {
  const list = deals.slice(i, i + SIZE).map((d, n) => `${n}. ${d.title} | ${d.description.slice(0, 220)} | ${d.price ?? ""} | ${d.discount ?? ""} | ${d.location ?? ""} | ${d.category}`).join("\n");
  for (let a = 0; a < 6; a++) {
    await slot();
    try {
      const r = await fetch("https://soclaas-api.comp.nus.edu.sg/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(45000),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, reasoning_effort: "low", messages: [{ role: "user", content: `Someone searches a Singapore deals app for: "${query}"\n\nWhich deals below are good results for that search? Include a deal only if it really gives them what they asked for: every specific thing named (brand, place, item, 1-for-1) must hold. A chain-wide deal does not count for a named place unless that place is listed.\n\n${list}\n\nReply with only a JSON array of the matching numbers, e.g. [3,17], or [].` }] }) });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 120)}`);
      const text = (await r.json()).choices[0].message.content;
      const nums = JSON.parse(text.match(/\[[\d,\s]*\]/g).at(-1));
      ((labels[model] ??= {})[q] ??= []).push(...nums.filter((n) => deals[i + n]).map((n) => deals[i + n].id));
      return;
    } catch (e) { await new Promise((r) => setTimeout(r, 3000 * (a + 1))); if (a === 5) { failed++; console.log("failed", model, query, String(e)); } }
  }
}
await Promise.all(Array.from({ length: 14 }, async () => { while (jobs.length) await judge(jobs.shift()); }));
writeFileSync(new URL("results/search-labels.json", import.meta.url), JSON.stringify(labels));
console.log("done; failed:", failed);
