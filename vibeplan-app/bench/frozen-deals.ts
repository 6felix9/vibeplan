// Stands in for src/lib/deals.ts: same deals and date on every run.
import { readFileSync } from "node:fs";
export const frozen = JSON.parse(readFileSync(new URL("data/deals.json", import.meta.url), "utf8"));
export const singaporeToday = () => frozen.date as string;
export const getActiveDeals = async () => frozen.deals;
