// Resolves "@/..." for plain Node and swaps the database modules for the frozen ones.
import { registerHooks } from "node:module";
const src = new URL("../src/", import.meta.url), here = new URL("./", import.meta.url);
const swap = { "@/lib/db": "frozen-db.ts", "@/lib/deals": "frozen-deals.ts" };
registerHooks({
  resolve(spec, ctx, next) {
    if (swap[spec]) return next(new URL(swap[spec], here).href, ctx);
    if (spec.startsWith("@/")) return next(new URL(spec.slice(2) + ".ts", src).href, ctx);
    return next(spec, ctx);
  },
});
