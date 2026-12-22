import { getDb } from "@/lib/db";
import { getActiveDeals, singaporeToday, type DealRow } from "@/lib/deals";
import { buildIndex, hybridSearch } from "@/lib/itinerary/hybridSearch";
import { getLlmConfig } from "@/lib/itinerary/llm";
import { logItineraryStep, summarizeDeals } from "@/lib/itinerary/logging";
import {
  DEAL_CATEGORIES,
  type Deal,
  type DealSearchInput,
  type RetrievalMode,
} from "@/lib/itinerary/types";

export interface DealRepository {
  readonly mode: RetrievalMode;
  searchDeals(input: DealSearchInput, debugId?: string): Promise<Deal[]>;
}

const DEFAULT_LIMIT = 8;
const MIN_SIMILARITY = 0.45;
// Deals are embedded with this model too; vectors from another model are not comparable.
const EMBEDDING_MODEL = "bge-m3";
const EMBEDDING_TIMEOUT_MS = 8000;

const KNOWN_CATEGORIES = new Set<string>(DEAL_CATEGORIES);

// The scraper files plenty of food and activity deals under these catch-all labels,
// so a category filter always lets them through and leaves relevance to the ranking.
const CATCH_ALL_CATEGORIES = new Set(["Offer", "Promo"]);

const TELEGRAM_LINK = /^https?:\/\/(www\.)?(t|telegram)\.me\//i;
const PUBLIC_TELEGRAM_POST = /\.me\/(?!c\/|joinchat\/|invite_)\w+\/\d+$/i;

/** Dollar amount when the text plainly states what you pay; null for "1-for-1", "50% off", etc. */
export function parseDealPrice(text?: string | null) {
  if (!text) return null;
  if (/^free( entry)?$/i.test(text.trim())) return 0;
  if (/\b(off|prize|reward)\b/i.test(text)) return null;
  const dollars = text.match(/^\s*(?:from |starting at )?S?\$(\d+(?:\.\d+)?)/i);
  if (dollars) return Number(dollars[1]);
  const cents = text.match(/^\s*(\d+)¢/);
  return cents ? Number(cents[1]) / 100 : null;
}

// Values that mean "anywhere", including the text "null" that models sometimes send.
export function normalizeArea(area?: string | null) {
  // "VivoCity, 03-09" -> "VivoCity"
  const value = area?.split(/[,(|;]/)[0].trim();
  if (!value || /^(null|none|any|anywhere|everywhere|online|singapore|islandwide)$/i.test(value)) {
    return null;
  }
  return isIslandwide(value) ? null : value;
}

function isIslandwide(location: string) {
  return (
    /^(singapore|everywhere)$/i.test(location) ||
    /^(all|selected|participating)\b/i.test(location) ||
    /\b(outlets|stores|islandwide)\b/i.test(location) ||
    /\bsingapore$/i.test(location) && !/\d|,/.test(location) && !/universal studios/i.test(location)
  );
}

/** "exact" names the area, "possible" is a chain or has no address, "no" is somewhere else. */
export function matchArea(location: string, area: string): "exact" | "possible" | "no" {
  const wanted = area.toLowerCase();
  const [included, ...excluded] = location.toLowerCase().split(/\b(?:excl(?:uding)?|except)\b/);
  if (excluded.join(" ").includes(wanted)) return "no";
  if (included.includes(wanted)) return "exact";
  return isIslandwide(included.replace(/[\s(,]+$/, "")) ? "possible" : "no";
}

/** The deal's link, unless it is not a web page or leads to a private Telegram channel. */
export function publicLink(link: string | null) {
  if (!link || !/^https?:\/\//i.test(link) || !URL.canParse(link)) return null;
  return TELEGRAM_LINK.test(link) && !PUBLIC_TELEGRAM_POST.test(link) ? null : link;
}

function toDeal(deal: DealRow): Deal {
  return {
    id: deal.id,
    title: deal.title,
    description: deal.description ?? deal.discount ?? deal.title,
    category: deal.category,
    source: deal.id.split(":")[0],
    source_url: publicLink(deal.source_link),
    price: parseDealPrice(deal.price),
    price_text: deal.price && deal.price !== "Not Applicable" ? deal.price : null,
    discount_amount: null,
    location: deal.location ?? "Singapore",
    lat: deal.lat,
    lng: deal.lng,
    tags: deal.tags.length ? deal.tags : [deal.category],
    best_time: deal.time_info ?? "Flexible",
  };
}

async function loadCatalog() {
  // Skip records the scraper could not extract: a placeholder title or no description.
  const rows = (await getActiveDeals()).filter(
    (deal) => deal.description && deal.title !== "Featured Deal"
  );
  return {
    dealsById: new Map(rows.map((deal) => [deal.id, toDeal(deal)])),
    index: buildIndex(
      rows.map((deal) => ({
        id: deal.id,
        title: deal.title,
        location: deal.location ?? "",
        tags: deal.tags,
        body: [deal.description, deal.discount, deal.price, deal.vibe, deal.category]
          .filter(Boolean)
          .join(" "),
      }))
    ),
  };
}

/** Embeds the query with the model the deals were embedded with. */
async function embedQuery(text: string): Promise<number[] | null> {
  const llm = getLlmConfig();
  if (!llm) return null;

  const response = await fetch(`${llm.baseURL}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${llm.apiKey}`,
    },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: text }),
    signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Query embedding failed: ${response.status} ${await response.text()}`);
  }

  const data = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
  return data.data?.[0]?.embedding ?? null;
}

/** Cosine similarity of each active deal to the text, or null to search by keyword only. */
async function findSimilarities(text: string) {
  try {
    const vector = await embedQuery(text);
    if (!vector) return null;

    const rows = await getDb()`
      select id, 1 - (embedding <=> ${JSON.stringify(vector)}::vector) as similarity
      from deals
      where embedding_model = ${EMBEDDING_MODEL}
        and embedding is not null
        and (expires_on is null or expires_on >= ${singaporeToday()}::date)`;
    return new Map(rows.map((row) => [row.id as string, row.similarity as number]));
  } catch (error) {
    console.warn("Vector search failed; searching by keyword only.", error);
    return null;
  }
}

/** Searches the active deals in Neon. Create one per request: it keeps the deals it loaded. */
export class NeonDealRepository implements DealRepository {
  readonly mode = "neon" as const;
  private catalog: ReturnType<typeof loadCatalog> | null = null;

  private getCatalog() {
    // Shared by all of a request's searches; a failed load is retried by the next one.
    this.catalog ??= loadCatalog().catch((error) => {
      this.catalog = null;
      throw error;
    });
    return this.catalog;
  }

  async searchDeals(input: DealSearchInput, debugId?: string) {
    const area = normalizeArea(input.area);
    const maxPrice = input.max_price || null;
    const known = input.categories?.filter((name) => KNOWN_CATEGORIES.has(name));
    const categories = known?.length ? new Set(known) : null;
    if (debugId) {
      logItineraryStep({ debugId }, "repository.search_start", { input: { ...input, area } });
    }

    const [{ dealsById, index }, similarities] = await Promise.all([
      this.getCatalog(),
      input.keywordOnly
        ? null
        : findSimilarities([input.query, input.vibe].filter(Boolean).join("\n")),
    ]);

    const results = hybridSearch(index, {
      queryText: [input.query, area].filter(Boolean).join(" "),
      similarities,
      filter: (id) => {
        const deal = dealsById.get(id)!;
        if (categories && !categories.has(deal.category) && !CATCH_ALL_CATEGORIES.has(deal.category)) {
          return false;
        }
        // Deals with no stated price stay in: most are 1-for-1 or percentage offers.
        if (maxPrice != null && deal.price != null && deal.price > maxPrice) return false;
        return !area || matchArea(deal.location, area) !== "no";
      },
      prefer: area ? (id) => matchArea(dealsById.get(id)!.location, area) === "exact" : undefined,
      limit: input.limit ?? DEFAULT_LIMIT,
      minSimilarity: MIN_SIMILARITY,
    });
    const deals = results.map(({ id }) => dealsById.get(id)!);

    if (debugId) {
      logItineraryStep({ debugId }, "repository.search_results", {
        mode: similarities ? "hybrid" : "keyword only",
        count: deals.length,
        topDeals: summarizeDeals(deals),
      });
    }

    return deals;
  }
}

export function createDealRepository(): DealRepository {
  return new NeonDealRepository();
}
