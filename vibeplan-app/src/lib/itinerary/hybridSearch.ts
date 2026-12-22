// Hybrid retrieval: BM25 keyword ranking + vector ranking, merged with Reciprocal Rank Fusion.
// Pure functions with no I/O, so the same ranking works on any source of deals.

const K1 = 1.2;
const B = 0.75;
const RRF_K = 60;
const CANDIDATES_PER_RANKER = 20;

// Includes words that describe every document here ("deal", "promo"), so they carry no signal.
const STOPWORDS = new Set(
  (
    "a an and are at be by for from i in is it me my near of on or some that the to under want with " +
    "deal deals promo promos promotion offer offers singapore"
  ).split(" ")
);

export type SearchDocument = {
  id: string;
  title: string;
  location: string;
  tags: string[];
  body: string;
  vector: Float32Array | null;
};

type IndexedDocument = {
  id: string;
  vector: Float32Array | null;
  termWeights: Map<string, number>;
  length: number;
};

export type HybridIndex = {
  documents: IndexedDocument[];
  documentFrequency: Map<string, number>;
  averageLength: number;
};

export type HybridResult = {
  id: string;
  score: number;
  keywordRank: number | null;
  vectorRank: number | null;
};

export function tokenize(text: string) {
  return (
    text
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      // The same offer is written many ways; index them all as one term.
      .replace(
        /\b(?:(?:1|one)[\s-]*for[\s-]*(?:1|one)|buy[\s-]*(?:1|one),?[\s-]*(?:get[\s-]*(?:1|one)(?:[\s-]*free)?|free[\s-]*(?:1|one))|b1g1|bogo)\b/g,
        " 1for1 "
      )
      .split(/[^\p{L}\p{N}]+/u)
      .filter((token) => token && !STOPWORDS.has(token))
      .map((token) => (/[^s]s$/.test(token) && token.length > 3 ? token.slice(0, -1) : token))
  );
}

export function buildIndex(documents: SearchDocument[]): HybridIndex {
  const documentFrequency = new Map<string, number>();

  const indexed = documents.map((document) => {
    const termWeights = new Map<string, number>();
    let length = 0;
    const addField = (text: string, weight: number) => {
      for (const token of tokenize(text)) {
        termWeights.set(token, (termWeights.get(token) ?? 0) + weight);
        length += weight;
      }
    };
    addField(document.title, 3);
    addField(document.tags.join(" "), 2);
    addField(document.location, 2);
    addField(document.body, 1);

    for (const term of termWeights.keys()) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
    return { id: document.id, vector: document.vector, termWeights, length };
  });

  const totalLength = indexed.reduce((sum, document) => sum + document.length, 0);
  return {
    documents: indexed,
    documentFrequency,
    averageLength: totalLength / Math.max(indexed.length, 1),
  };
}

function bm25(index: HybridIndex, document: IndexedDocument, queryTerms: string[]) {
  let score = 0;
  for (const term of queryTerms) {
    const frequency = document.termWeights.get(term);
    if (!frequency) continue;
    const matches = index.documentFrequency.get(term) ?? 0;
    const idf = Math.log(1 + (index.documents.length - matches + 0.5) / (matches + 0.5));
    const lengthNorm = 1 - B + (B * document.length) / index.averageLength;
    score += (idf * frequency * (K1 + 1)) / (frequency + K1 * lengthNorm);
  }
  return score;
}

export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA * normB) || 1);
}

function topRanks(scored: Array<{ id: string; score: number }>) {
  return new Map(
    scored
      .sort((a, b) => b.score - a.score)
      .slice(0, CANDIDATES_PER_RANKER)
      .map(({ id }, position) => [id, position + 1])
  );
}

export function hybridSearch(
  index: HybridIndex,
  options: {
    queryText: string;
    /** null runs keyword search alone. */
    queryVector: ArrayLike<number> | null;
    /** Hard filter, applied before ranking so filtered deals never use up a slot. */
    filter?: (id: string) => boolean;
    /** Preferred deals count as if they also came first in a third ranking. */
    prefer?: (id: string) => boolean;
    limit: number;
    /** Vector matches below this cosine similarity are ignored. */
    minSimilarity: number;
  }
): HybridResult[] {
  const { queryVector, filter, prefer } = options;
  const eligible = index.documents.filter((document) => !filter || filter(document.id));
  const queryTerms = Array.from(new Set(tokenize(options.queryText)));

  const keywordRanks = topRanks(
    eligible
      .map((document) => ({ id: document.id, score: bm25(index, document, queryTerms) }))
      .filter(({ score }) => score > 0)
  );
  const vectorRanks = topRanks(
    queryVector
      ? eligible.flatMap(({ id, vector }) => {
          if (!vector) return [];
          const score = cosineSimilarity(vector, queryVector);
          return score >= options.minSimilarity ? [{ id, score }] : [];
        })
      : []
  );

  return Array.from(new Set([...keywordRanks.keys(), ...vectorRanks.keys()]))
    .map((id) => {
      const keywordRank = keywordRanks.get(id) ?? null;
      const vectorRank = vectorRanks.get(id) ?? null;
      const score =
        (keywordRank ? 1 / (RRF_K + keywordRank) : 0) +
        (vectorRank ? 1 / (RRF_K + vectorRank) : 0) +
        (prefer?.(id) ? 1 / (RRF_K + 1) : 0);
      return { id, score, keywordRank, vectorRank };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, options.limit);
}
