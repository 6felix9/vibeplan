# vibeplan-app

## Scope & Target
- Reads deals from Neon Postgres (schema in [`../db/schema.sql`](../db/schema.sql)) and turns a free-text request into a short Singapore itinerary of 2–5 stops. The app never writes deals itself.
- An itinerary must always come back. A single agent searches 1–3 times and returns deal IDs plus wording; code fills in every deal fact (price, link, coordinates) and rejects IDs it never retrieved. If the agent fails, the app builds one with fixed code instead, and without an LLM key it uses keyword search plus that same fixed code. The agent returns its plan through the `submit_plan` tool, not `outputType`: some SoCLaaS models invent deal IDs when tools and a response schema are combined.

## Architecture Decisions
- In production the deals list is cached for 1h, so Neon can sleep between visits. New deals appear when that runs out; nothing clears it early. In development it is not cached.
- `lat`/`lng` can be null on purpose: chain-wide, online-only and address-less deals have no coordinates. Never default them to a point. Leave them off the map, and rank them last when swapping stops by distance.
- The `price` values (`"Free"`, `"1-for-1"`, `"Not Applicable"`, …) are set by the scraper. Treat them as a contract and don't parse them loosely.
- Search is hybrid (BM25 + embeddings, merged by rank) and runs only on the server. Queries and stored deals must use the same embedding model (`bge-m3`).
- Deals past `expires_on` are hidden from the home page, search and swaps, never deleted: saved deals still reference them.
- Deal photos are posters with text on them, so never crop them. The server reads each photo's proportions from its first 32 bytes (`photoRatio.ts`), so cards have their final height before the photo loads.
- `primary` (red) is the only accent color: actions, prices and selected states. Text is `foreground`. Use these tokens, not hex values.
- The browser never talks to the database. There are no accounts: the Saved and History pages show what everyone saved and planned.
- The session ID is an anonymous ID per browser. It is used for that browser's hearts, deleting its own plans and the daily limit. Never return anyone's session ID: it is all that is needed to delete their data. Never return the `query` people typed either.

## Deployment Conventions
- Deployed on Vercel. Full setup is in [`../DEPLOYMENT.md`](../DEPLOYMENT.md).

## Others
- There's no test framework. Run `npm run lint`, then check `/loading` → `/results` in the browser for any itinerary change.
- Never commit `.env.local`.
