<div align="center">

# Vibeplan

<img src="vibeplan-app/src/app/assets/icon-logo.png" alt="Vibeplan Icon" height="120" style="vertical-align: middle;" />&nbsp;&nbsp;<img src="vibeplan-app/src/app/assets/full-logo.png" alt="Vibeplan" height="120" style="vertical-align: middle;" />

*Find deals like never before*

</div>

A Singapore deals discovery and itinerary planner. Users browse live deals scraped from Telegram channels and generate AI-powered activity plans.

## How it works

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 SCRAPER  ·  GitHub Actions cron, once a day
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

 Telegram channels
   (deal messages)
         │
         ▼
   DeepSeek extraction (SoCLaaS)
   (name, price, location,
    category, expiry…)
         │
         ▼
   Neon Postgres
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
 │  deal catalogue                  │  ◄── Neon read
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
  │    → hybrid search over active deals            │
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

The AI agent calls `search_deals` to find deals. Each search looks for deals in two ways, then combines the results:

```
search_deals("1-for-1 matcha", area: "Orchard", max_price: 20)
       │
       ▼
1. Filter      remove deals with the wrong area, price or category
       │
       ├──────────────────────────────┐
       ▼                              ▼
2a. Keyword search (BM25)      2b. Vector search
    finds the same words           finds similar meaning
    "matcha" → "matcha latte"      "sweet treat" → desserts
       │                              │
       └──────────────┬───────────────┘
                      ▼
3. Merge (RRF)   score = 1 / (60 + rank), added up from both lists
                 so deals ranked high in both come first
                      │
                      ▼
               top 8 deals → agent picks the stops
```

**How RRF works.** Reciprocal Rank Fusion scores each deal by its position in the two lists, because the raw keyword and vector scores can't be compared.

- Each list gives a deal `1 / (60 + rank)` points, and the points are added up.
- A deal missing from one list gets no points from it, but can still make the top 8.
- Deals that name the requested area get a small bonus.

| Deal | Keyword rank | Vector rank | Score |
| --- | --- | --- | --- |
| A | 2nd | 2nd | 1/62 + 1/62 = **0.032** |
| B | 1st | not found | 1/61 = **0.016** |

Deal A wins because both searches ranked it high.

## Scraped channels

The scraper currently pulls from these Telegram channels (defined in `TARGET_CHANNELS` in `telegram-scraper-python/scrape_deals.py`):

| Channel | Type | Handle / Link |
|---|---|---|
| NUS Foodies | Public | `@nusfoodies` |
| This Counted | Public | `@ThisCounted` |
| goodlobang | Public | `@goodlobang` |
| confirmgood | Public | `@confirmgood` |
| *(private channel)* | Private | `https://t.me/+K0Cj1uIDRDtjM2U1` |
| *(private channel)* | Private | `https://t.me/joinchat/TxqQuSdtT1fWlFFt` |

To add a new channel, append to `TARGET_CHANNELS` — bare username for public channels, full `https://t.me/+...` URL for private invite links.

## Origin

This project is adapted from a [Cursor hackathon](https://github.com/cursor-hackathon-19ju) project, then extended into the current monorepo with a live Telegram scraper, RAG on Neon Postgres, and automated cache revalidation.

## License

MIT — see [`LICENSE`](LICENSE).
