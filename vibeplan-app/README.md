# VibePlan — Next.js app

This directory holds the Next.js App Router frontend. It is the app half of the [VibePlan monorepo](../README.md).

Users browse a discover feed of live Singapore deals (scraped by the sibling [`telegram-scraper-python/`](../telegram-scraper-python/AGENTS.md) service) and generate AI-powered activity itineraries via a hybrid RAG pipeline (BM25 + embeddings).

## Project structure

```
src/
├── app/
│   ├── (home)/page.tsx       Discover home (server component, cached deals)
│   ├── loading/              Itinerary generation loading page
│   ├── results/              Itinerary results page
│   ├── saved/                Saved activities
│   ├── history/              Past itineraries
│   ├── profile/              User profile
│   ├── about/                About page
│   └── api/
│       ├── itinerary/        POST — generates an itinerary via RAG
│       ├── itinerary/swap/   POST — swaps a single itinerary activity
│       └── history/          GET — fetches saved itinerary history
├── components/               UI components (HomeDiscover, Sidebar, etc.)
└── lib/
    ├── deals.ts              Fetches + caches deals (1 hour, production only)
    ├── itinerary/            RAG pipeline (repository, pipeline, types)
    └── hooks/                Client-side hooks (useSavedActivities)
```

## Deals cache

In production the deals list is cached server-side for 1 hour (`src/lib/deals.ts`), so new deals can take that long to appear. In development it is read from Neon every time.

## Local setup

```bash
npm install
npm run dev        # http://localhost:3000
```

Copy `.env.example` to `.env.local` and fill in your Neon credentials. The itinerary agent and search embeddings both run on SoCLaaS with `SOCLAAS_API_KEY`. Without it, itineraries are built in code from keyword search results. The Mapbox itinerary map is paused: its code is commented out and marked `MAP PAUSED`.

## RAG setup

Itinerary search runs over the active deals in Neon. The scraper embeds each new deal as it saves it. To fill an empty database with the older bundled deals, run (needs `DATABASE_URL` in `.env.local`):

```bash
node --env-file=.env.local scripts/import-deals.mjs
```

See [How the hybrid RAG works](../README.md#how-the-hybrid-rag-works).

## Commands

```bash
npm run dev     # development server
npm run build   # production build
npm run lint    # ESLint
npm run start   # serve production build
```

## Deployment

See the root [`DEPLOYMENT.md`](../DEPLOYMENT.md) for Vercel setup, required env vars, and the full deployment checklist.
