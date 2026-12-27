// Three LLM judges each read all 252 snapshot deals for every query, without seeing any search results.
// Saves as it goes; run it again to fill in anything that failed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Q } from "./search-queries-100.mjs";
const deals = JSON.parse(readFileSync(new URL("../src/data/deals.json", import.meta.url))).filter((d) => d.description);
const file = new URL("results/search-labels-100.json", import.meta.url), SIZE = 126;
const labels = existsSync(file) ? JSON.parse(readFileSync(file)) : {}; // "model|query|chunk start" -> deal IDs
const jobs = [];
Q.forEach((query) => { for (let i = 0; i < deals.length; i += SIZE) for (const model of ["gpt-oss-120b", "qwen4:35b", "glm-5.3-flash"]) if (!labels[`${model}|${query}|${i}`]) jobs.push({ model, query, i }); });
let next = Date.now(), failed = 0;
const slot = async () => { const t = Math.max(next, Date.now()); next = t + 780; await new Promise((r) => setTimeout(r, Math.max(0, t - Date.now()))); };
async function judge({ model, query, i }) {
  const chunk = deals.slice(i, i + SIZE);
  const list = chunk.map((d, n) => `${n}. ${d.title} | ${d.description.slice(0, 220)} | ${d.price ?? ""} | ${d.discount ?? ""} | ${d.location ?? ""} | ${d.category}`).join("\n");
  for (let a = 0; a < 5; a++) {
    await slot();
    try {
      const r = await fetch("https://soclaas-api.comp.nus.edu.sg/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(45000),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SOCLAAS_API_KEY}` },
        body: JSON.stringify({ model, reasoning_effort: "low", messages: [{ role: "user", content: `Someone searches a Singapore deals app for: "${query}"\n\nWhich deals below are good results for that search? Include a deal only if it really gives them what they asked for: every specific thing named (brand, place, item, 1-for-1) must hold. A chain-wide deal does not count for a named place unless that place is listed.\n\n${list}\n\nReply with only a JSON array of the matching numbers, e.g. [3,17], or [].` }] }) });
      if (!r.ok) throw new Error(`${r.status}`);
      const nums = JSON.parse((await r.json()).choices[0].message.content.match(/\[[\d,\s]*\]/g).at(-1));
      labels[`${model}|${query}|${i}`] = [...new Set(nums)].filter((n) => chunk[n]).map((n) => chunk[n].id);
      return;
    } catch (e) { await new Promise((r) => setTimeout(r, 4000 * (a + 1))); if (a === 4) { failed++; console.log("failed", model, query, i, String(e)); } }
  }
}
const save = () => writeFileSync(file, JSON.stringify(labels));
const timer = setInterval(save, 10000);
await Promise.all(Array.from({ length: 16 }, async () => { while (jobs.length) await judge(jobs.shift()); }));
clearInterval(timer); save();
console.log("labelled", Object.keys(labels).length, "failed", failed);
