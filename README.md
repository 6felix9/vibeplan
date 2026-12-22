<div align="center">

# Vibeplan

<img src="vibeplan-app/src/app/assets/icon-logo.png" alt="Vibeplan Icon" height="120" style="vertical-align: middle;" />&nbsp;&nbsp;<img src="vibeplan-app/src/app/assets/full-logo.png" alt="Vibeplan" height="120" style="vertical-align: middle;" />

*Find deals like never before*

</div>

A Singapore deals discovery and itinerary planner. Users browse live deals scraped from Telegram channels and generate AI-powered activity plans.

## How it works

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 SCRAPER  ·  GitHub Actions cron every 6h
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

 Telegram channels
   (deal messages)
         │
         ▼
   OpenAI extraction
   (name, price, location,
    category, expiry…)
         │
         ▼
   Supabase
   ┌──────────────────────────────────┐
   │  deals table                     │
   │  pgvector embeddings             │  ◄── written here
   └──────────────────────────────────┘
         │
         ▼
   POST /api/revalidate
   (bust the home page cache
    so new deals appear live)


━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 WEB APP  ·  Next.js on Vercel
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

 / (home page)
 ┌──────────────────────────────────┐
 │  deal catalogue                  │  ◄── Supabase read
 │  cached 1h, busted by scraper    │
 └──────────────────────────────────┘

 User types a query
 e.g. "date night in Tiong Bahru under $80"
         │
         ▼
   /loading  →  POST /api/itinerary
         │
         ▼
  ┌─────────────────────────────────────────────────┐
  │  Itinerary Agent (single agent)                 │
  │  · calls search_deals 1–3 times, one focused    │
  │    search per kind of stop                      │
  │    → hybrid search over deals.json              │
  │  · picks 2–5 deals by area, budget, timing      │
  │  · returns constraints, deal IDs, times, copy   │
  └───────────────────┬─────────────────────────────┘
                      │  deal IDs + wording
                      ▼
  ┌─────────────────────────────────────────────────┐
  │  Code                                           │
  │  · fills price, link, coordinates from deals    │
  │  · rejects IDs the agent never retrieved        │
  │  · adds budget totals                           │
  │  · falls back to deterministic build if needed  │
  └───────────────────┬─────────────────────────────┘
                      │
                      ▼
            /results page
            (save, swap stops, view map)
```

## How the hybrid RAG works

**Current data source:** the Supabase project has been retired. Until the [Neon migration](https://github.com/6felix9/vibeplan/issues/3), the app searches the deals saved in `vibeplan-app/src/data/deals.json`, in memory. The scraper and `supabase/` still target the old database.

Each `search_deals` call finds deals in two ways and merges the results:

```
search_deals("1-for-1 matcha", area: "Orchard", max_price: 20)
        │
        ▼
 1. Filter      drop deals in the wrong category, over budget or elsewhere
        │
        ├──────────────────────────────┐
        ▼                              ▼
 2a. Keyword (BM25)             2b. Vector (cosine)
     exact words: brands,           similar meaning: "sweet treat"
     places, "1-for-1"              finds desserts
     top 20                         top 20, similarity ≥ 0.25
        │                              │
        └──────────────┬───────────────┘
                       ▼
 3. Merge       Reciprocal Rank Fusion: score = Σ 1 / (60 + rank)
                       │
                       ▼
                top 8 deals → agent picks the stops
```

1. **Filter.** Filters run before ranking, so a filtered deal never takes up a slot.
   - *Category:* `Offer` and `Promo` always pass, because the scraper files many food deals under them.
   - *Price:* deals with no stated amount ("1-for-1", "50% off") pass.
   - *Area:* chain-wide deals ("All outlets") and deals with no address pass. "All outlets excl. Jewel" does not match Jewel.
2. **Rank twice.**
   - *BM25* gives rare words more weight than common ones. Title words count three times, and tags and location twice. "1-for-1", "buy 1 get 1", "b1g1" and "bogo" are indexed as the same term.
   - *Vector search* compares `text-embedding-3-small` embeddings (512 dimensions). Deals are embedded ahead of time; only the query is embedded per search.
3. **Merge by rank.** BM25 and cosine scores are on different scales, so only positions are combined. A deal that ranks well in both lists beats one that ranks well in one. Deals that name the requested area get a boost equal to one extra first place.

If the query embedding fails or there is no OpenAI key, search runs on keywords alone.

**Results.** Share of the right deals found in the top 8, on the saved deals:

| Queries | Vector only | Keyword only | Hybrid |
| --- | --- | --- | --- |
| All 30 | 80% | 82% | **87%** |
| 12 not used for tuning | 80% | 82% | **89%** |

"Right" was decided by text-matching rules, which slightly favours keyword search. Vector search alone still did better on a few loosely worded queries, such as "sweet treat after dinner".

**Code** (in `vibeplan-app/`): ranking is in `src/lib/itinerary/hybridSearch.ts`; filters and data loading are in `src/lib/itinerary/repository.ts`. After changing `deals.json`, run `npm run embed:deals` to refresh `src/data/deal-embeddings.json`. Deals without an embedding can still be found by keyword.

## Repo structure

```
.
├── vibeplan-app/              Next.js app — deployed to Vercel
├── telegram-scraper-python/   Telegram deal scraper — runs as GitHub Action
├── supabase/                  Supabase migrations and config
└── .github/workflows/
    └── scrape.yml             Cron job: scrape + revalidate every 6h
```

## Scraped channels

The scraper currently pulls from these Telegram channels (defined in `TARGET_CHANNELS` in `telegram-scraper-python/scrape_to_supabase.py`):

| Channel | Type | Handle / Link |
|---|---|---|
| NUS Foodies | Public | `@nusfoodies` |
| This Counted | Public | `@ThisCounted` |
| goodlobang | Public | `@goodlobang` |
| confirmgood | Public | `@confirmgood` |
| *(private channel)* | Private | `https://t.me/+K0Cj1uIDRDtjM2U1` |
| *(private channel)* | Private | `https://t.me/joinchat/TxqQuSdtT1fWlFFt` |

To add a new channel, append to `TARGET_CHANNELS` — bare username for public channels, full `https://t.me/+...` URL for private invite links.

## Quick start

### App

See [`vibeplan-app/README.md`](vibeplan-app/README.md) for local setup, env vars, and commands.

```bash
cd vibeplan-app
npm install
npm run dev        # http://localhost:3000
```

### Scraper

See [`telegram-scraper-python/AGENTS.md`](telegram-scraper-python/AGENTS.md) for full details.

```bash
cd telegram-scraper-python
source venv/bin/activate
python scrape_to_supabase.py
```

## Deployment

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for the complete Vercel + GitHub Actions setup, required secrets, and RAG initialisation.

## Origin

This project is adapted from a [Cursor hackathon](https://github.com/cursor-hackathon-19ju) project, then extended into the current monorepo with a live Telegram scraper, Supabase RAG, and automated cache revalidation.

## License

MIT — see [`LICENSE`](LICENSE).
