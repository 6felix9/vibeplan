# telegram-scraper-python

## Scope & Target
- Only job: turn Singapore deal posts from Telegram into rows in the Neon Postgres `deals` table that the Next.js app reads. The table is defined in `db/schema.sql`; a schema change means a matching change here and in `vibeplan-app/`.
- Precision matters more than recall: skip a message rather than write a bad row. Extraction uses `deepseek-v4.1-flash` on SoCLaaS only, with no fallback parser. It answers through a `save_deal` tool call because SoCLaaS does not enforce response schemas.

## Architecture Decisions
- `id` = `{channel_name}:{message_id}` is the dedup key. Don't change its format, or every existing row gets inserted again as a duplicate.
- When geocoding fails, `lat`/`lng` are **null**, never a centroid or guessed point. The app treats null as "not on the map".
- `price` is a contract with the app: `"Free"`, `"1-for-1"`, a concrete price or discount, or `""` only when a price exists but can't be read. The model answers `"Not Applicable"` for posts that are not actionable deals (guides, roundups, menu launches). Those posts are skipped, as are posts without a real title, so new rows never have that price.
- Tags are always lowercase. Categories outside the allowed set become `"Offer"`.
- Expiry: `expires_on` is the last valid date in the post, worked out from the post date in Singapore time. Without a usable date it is the post date + 14 days for limited stock, else + 30 days. Never delete expired deals: the app hides them by `expires_on`, saved deals reference them, and a deleted post could be imported again.
- Progress: a run reads the posts after the channel's newest saved `message_id`, oldest first, up to 200. Posts older than 45 days are ignored. On a temporary failure it stops that channel at the failed post and the next run resumes there, so never save a post newer than one that failed. Skipped posts leave no row and may be read again.
- Embeddings use `bge-m3` on SoCLaaS because the app embeds queries with it. `build_embedding_text` must match `embeddingText` in `vibeplan-app/scripts/embed-deals.mjs`. A deal is still saved if its embedding fails.
- `image_url` is the post's photo or link preview, shrunk to WebP in the public `deal-photos` bucket on Neon Object Storage. Null means no photo, and the app shows a category image. A deal is still saved if its photo fails. Files are named after their content, never after the deal id, because the id of a private channel's deal contains the invite hash.

## Deployment Conventions
- Runs only as the GitHub Actions cron job (`.github/workflows/scrape.yml`, once a day, 7:17 AM in Singapore). It is not a long-running service. The run fails (non-zero exit) if any channel failed, after finishing the others.
- The Telegram session is restored from a base64 secret in CI. Creating a new session needs an interactive phone and OTP login on a local machine.
- After every run, it POSTs to the app's `/api/revalidate` with `REVALIDATE_SECRET`. That secret must match the Vercel env var.
- Run `backfill-embeddings` by hand after an embedding failure or a change of embedding model, and `backfill-coordinates` after changing the geocoding logic.

## Others
- Never print invite links, or ids and channel names of private channels (they contain the invite hash).
- Never commit `.env.local` or `scraper_session.session`: the session file is a logged-in Telegram account.
