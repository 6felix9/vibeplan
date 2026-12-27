// Runs both pipelines on the same queries and records what each one did.
// node --env-file=.env.local bench/run-agents.mjs <repeats> <out.jsonl> [query limit] [workers]
import "./hooks.mjs";
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const { frozen } = await import("./frozen-deals.ts");
const als = new AsyncLocalStorage();

// "Today" is the freeze date for prompts. Date.now() stays real, so nothing timing-related changes.
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [`${frozen.date}T12:00:00+08:00`])); }
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const rec = als.getStore();
  const t = performance.now();
  const res = await realFetch(url, init);
  if (rec) {
    const kind = String(url?.url ?? url).includes("/embeddings") ? "embed" : "chat";
    const call = { kind, status: res.status };
    rec.calls.push(call);
    if (kind === "chat" && res.ok) {
      const u = (await res.clone().json()).usage ?? {};
      Object.assign(call, { in: u.prompt_tokens, out: u.completion_tokens });
    }
    call.ms = Math.round(performance.now() - t);
  }
  return res;
};
console.info = (line) => {
  const rec = als.getStore();
  const m = /^\[itinerary:[^\]]+\] (\S+) (.*)$/s.exec(line);
  if (rec && m) rec.steps.push([m[1], JSON.parse(m[2])]);
};

const { createDealRepository } = await import("../src/lib/itinerary/repository.ts");
const pipelines = {
  old: (await import("./old-pipeline.ts")).generateItinerary,
  new: (await import("../src/lib/itinerary/pipeline.ts")).generateItinerary,
};
const [repeats, out, limit = 99, workers = 2] = process.argv.slice(2);
const queries = JSON.parse(readFileSync(new URL("queries.json", import.meta.url))).slice(0, +limit);
const jobs = [];
for (let r = 0; r < +repeats; r++)
  queries.forEach(([group, query], i) => {
    const order = (r + i) % 2 ? ["old", "new"] : ["new", "old"]; // alternate which goes first
    for (const version of order) jobs.push({ version, group, query, repeat: r });
  });
writeFileSync(out, "");

// Stay under SoCLaaS's 90 requests a minute without pausing mid-run
let recent = [];
async function pace() {
  for (;;) {
    recent = recent.filter((t) => performance.now() - t < 60_000);
    if (recent.length <= 70) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}
await Promise.all(Array.from({ length: +workers }, async () => {
  while (jobs.length) {
    const job = jobs.shift();
    await pace();
    const rec = { ...job, calls: [], steps: [] };
    const push = rec.calls.push.bind(rec.calls);
    rec.calls.push = (c) => (recent.push(performance.now()), push(c));
    const t = performance.now();
    await als.run(rec, async () => {
      try {
        const cap = new Promise((_, rej) => setTimeout(() => rej(new Error("no plan after 180s")), 180_000).unref());
        const res = await Promise.race([pipelines[job.version]({ query: job.query }, createDealRepository()), cap]);
        rec.itinerary = res.itinerary; rec.constraints = res.constraints;
      } catch (e) { rec.error = String(e?.message ?? e).slice(0, 500); }
    });
    rec.ms = Math.round(performance.now() - t);
    delete rec.calls.push;
    appendFileSync(out, JSON.stringify(rec) + "\n");
    console.log(job.version, (rec.ms / 1000).toFixed(1) + "s", rec.calls.filter((c) => c.kind === "chat").length + " calls", rec.error ?? rec.itinerary.activities.length + " stops", "|", job.query);
  }
}));
process.exit(0);
