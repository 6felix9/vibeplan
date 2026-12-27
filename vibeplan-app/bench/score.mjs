// Scores results/agents.jsonl in code: speed, cost, reliability and whether plan facts match the deal records.
import "./hooks.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const { frozen } = await import("./frozen-deals.ts");
const { parseDealPrice, publicLink } = await import("../src/lib/itinerary/repository.ts");
const file = process.argv[2] ?? new URL("results/agents.jsonl", import.meta.url);
const runs = readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
const deals = new Map(frozen.deals.map((d) => [d.id, d]));
const PRICE_IN = 0.3, PRICE_OUT = 1.2; // US$ per million tokens, muse-glimmer-1.5 list price
const nums = (s) => (String(s ?? "").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
const dollars = (s) => [...String(s ?? "").matchAll(/\$\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));

const examples = [];
for (const r of runs) {
  const chat = r.calls.filter((c) => c.kind === "chat");
  r.chat = chat.filter((c) => c.status === 200).length;
  r.throttled = r.calls.filter((c) => c.status === 429).length;
  r.in = chat.reduce((s, c) => s + (c.in ?? 0), 0);
  r.out = chat.reduce((s, c) => s + (c.out ?? 0), 0);
  r.cost = (r.in * PRICE_IN + r.out * PRICE_OUT) / 1e6;
  const step = (n) => r.steps.filter(([s]) => s === n).map(([, d]) => d);
  r.failed = !r.itinerary;
  r.fallback = step("fallback.deterministic").length > 0 || step("formatter.attempt_2.error").length > 0;
  r.formatterRetry = step("formatter.attempt_1.error").length > 0;
  r.invented = [...step("curation.done").flatMap((d) => d.invalidSelectedDealIds), ...step("agent.plan_checked").flatMap((d) => d.rejectedDealIds)].length;
  r.stops = r.itinerary?.activities.length ?? 0;
  r.badId = r.badPrice = r.badLink = r.inventedCoords = 0;
  for (const a of r.itinerary?.activities ?? []) {
    const d = deals.get(a.source_deal_id);
    const flag = (kind, got, want) => { r[kind]++; examples.push({ kind, version: r.version, query: r.query, deal: a.source_deal_id, got, want }); };
    if (!d) { flag("badId", a.source_deal_id ?? "(missing)", "a real deal ID"); continue; }
    const real = parseDealPrice(d.price);
    // Wrong only if a number in the shown price appears nowhere in the record, or the estimate differs from it.
    const known = new Set(nums([d.price, d.discount, d.title, d.description].join(" ")));
    if (dollars(a.price).some((n) => n && !known.has(n)) || (real != null && a.estimated_price != null && Math.abs(a.estimated_price - real) > 0.01))
      flag("badPrice", `${a.price} / est ${a.estimated_price}`, `${d.price} / ${real}`);
    if (a.source_link && a.source_link !== publicLink(d.source_link)) flag("badLink", a.source_link, publicLink(d.source_link));
    if (a.coordinates && (d.lat == null || Math.abs(a.coordinates.lat - d.lat) + Math.abs(a.coordinates.lng - d.lng) > 0.001)) flag("inventedCoords", a.coordinates, [d.lat, d.lng]);
  }
}
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * p, l = Math.floor(i); return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l); };
const sum = (xs) => xs.reduce((a, b) => a + b, 0), mean = (xs) => sum(xs) / xs.length;
const table = {};
for (const v of ["old", "new"]) {
  const rs = runs.filter((r) => r.version === v), ok = rs.filter((r) => !r.failed), stops = sum(rs.map((r) => r.stops));
  const pct = (k) => `${sum(rs.map((r) => r[k]))}/${stops} (${((100 * sum(rs.map((r) => r[k]))) / stops).toFixed(1)}%)`;
  table[v] = { runs: rs.length, failed: rs.length - ok.length, fallback: rs.filter((r) => r.fallback).length,
    "median s": q(ok.map((r) => r.ms), 0.5) / 1000, "p95 s": q(ok.map((r) => r.ms), 0.95) / 1000, "mean s": mean(ok.map((r) => r.ms)) / 1000,
    "over 30s": ok.filter((r) => r.ms > 30000).length, "LLM calls": mean(ok.map((r) => r.chat)), "tokens in": mean(ok.map((r) => r.in)),
    "tokens out": mean(ok.map((r) => r.out)), "US$ per 1k plans": 1000 * mean(ok.map((r) => r.cost)), "429s": sum(rs.map((r) => r.throttled)),
    "formatter retries": rs.filter((r) => r.formatterRetry).length, "invented IDs caught": sum(rs.map((r) => r.invented)),
    "stops shown": stops, "wrong deal ID": pct("badId"), "wrong price": pct("badPrice"), "wrong link": pct("badLink"), "wrong coordinates": pct("inventedCoords"),
    "plans with any wrong fact": rs.filter((r) => r.badId + r.badPrice + r.badLink + r.inventedCoords).length };
}
console.table(Object.fromEntries(Object.keys(table.old).map((k) => [k, { old: table.old[k], new: table.new[k] }])));
// Paired by query (mean of repeats): bootstrap the drop in latency and tokens over queries.
const queries = [...new Set(runs.map((r) => r.query))];
for (const [name, f] of [["latency", (r) => r.ms], ["total tokens", (r) => r.in + r.out], ["output tokens", (r) => r.out], ["cost", (r) => r.cost]]) {
  const pairs = queries.map((x) => ["old", "new"].map((v) => { const xs = runs.filter((r) => r.query === x && r.version === v && !r.failed).map(f); return xs.length ? mean(xs) : null; })).filter(([a, b]) => a != null && b != null);
  const cut = (ps) => 100 * (1 - sum(ps.map((p) => p[1])) / sum(ps.map((p) => p[0])));
  const boots = Array.from({ length: 5000 }, () => cut(pairs.map(() => pairs[Math.floor(Math.random() * pairs.length)])));
  console.log(`${name}: mean cut ${cut(pairs).toFixed(1)}% (95% CI ${q(boots, 0.025).toFixed(1)} to ${q(boots, 0.975).toFixed(1)}), new lower on ${pairs.filter(([a, b]) => b < a).length}/${pairs.length} queries`);
}
console.log("errors:", runs.filter((r) => r.failed).map((r) => `${r.version}: ${r.error}`));
writeFileSync(new URL("results/wrong-facts.json", import.meta.url), JSON.stringify(examples, null, 1));
