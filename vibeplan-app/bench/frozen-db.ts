// Stands in for src/lib/db.ts: answers the repository's one query, cosine similarity per deal.
import { frozen } from "./frozen-deals.ts";
const norm = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
export const getDb = () => async (_sql: TemplateStringsArray, ...values: unknown[]) => {
  const q = JSON.parse(values[0] as string) as number[];
  return frozen.deals.map((d: { id: string; embedding: number[] }) => ({
    id: d.id,
    similarity: q.reduce((s, x, i) => s + x * d.embedding[i], 0) / (norm(q) * norm(d.embedding)),
  }));
};
