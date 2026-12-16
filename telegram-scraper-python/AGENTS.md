# telegram-scraper-python

## Scope & Target
- Only job: turn Singapore deal posts from Telegram into rows in the Supabase `deals` table that the Next.js app reads. The app depends on this table's shape, so a schema change here means a matching change in `vibeplan-app/`.
- Precision matters more than recall: skip a message rather than write a bad row. Extraction uses OpenAI only, with no fallback parser.

## Architecture Decisions
- `id` = `{channel_name}:{message_id}` is the dedup key. Don't change its format, or every existing row gets inserted again as a duplicate.
- When geocoding fails, `lat`/`lng` are **null**, never a centroid or guessed point. The app treats null as "not on the map".
- `price` is a contract with the app: `"Free"`, `"1-for-1"`, a concrete price or discount, `"Not Applicable"` (guides, roundups, menu launches), or `""` only when a price exists but can't be read. `price_amount` is `0` for Free and null for anything non-numeric.
- Tags are always lowercase. Categories outside the allowed set become `"Offer"`.
- Expiry policy: delete when `expiry_at < now`, or when `expiry_at` is null and the row hasn't been refreshed in 20 days. Delete the row's image in Storage too.

## Deployment Conventions
- Runs only as the GitHub Actions cron job (`.github/workflows/scrape.yml`, every 6h). It is not a long-running service.
- The Telegram session is restored from a base64 secret in CI. Creating a new session needs an interactive phone and OTP login on a local machine.
- After a run that inserts new rows, it POSTs to the app's `/api/revalidate` with `REVALIDATE_SECRET`. That secret must match the Vercel env var.
- Run the `backfill-embeddings` / `backfill-coordinates` subcommands by hand after changing the embedding model or the geocoding logic.

## Others
- Never commit `.env` or `scraper_session.session`: the session file is a logged-in Telegram account.
