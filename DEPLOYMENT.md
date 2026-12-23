# VibePlan Deployment

This monorepo deploys two services: the **Next.js app** to Vercel and the **Telegram scraper** as a GitHub Actions cron job. Both share Neon Postgres as the data store and coordinate cache revalidation via a shared secret.

---

## 1. Vercel (Next.js app)

1. **Import the repo** — in the Vercel dashboard, import `6felix9/vibeplan`.
2. **Set Root Directory** to `vibeplan-app` (Vercel detects Next.js automatically from there).
3. **Add environment variables:**

   | Variable | Required | Notes |
   |---|---|---|
   | `DATABASE_URL` | yes | Neon pooled connection string |
   | `SOCLAAS_API_KEY` | yes | Itinerary agent and search embeddings |
   | `SOCLAAS_MODEL` | optional | Defaults to `muse-glimmer-1.5` |
   | `NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN` | no | Public Mapbox token for itinerary maps (map paused, not used for now) |
   | `REVALIDATE_SECRET` | yes | A random secret string — must match the GitHub secret |

4. **(Optional) Skip rebuilds on scraper-only pushes** — under Settings → Git → Ignored Build Step, set the command to:
   ```
   git diff --quiet HEAD^ HEAD -- vibeplan-app/
   ```
   This prevents a Vercel redeploy when only scraper files change.

---

## 2. GitHub Actions (Telegram scraper)

The workflow at `.github/workflows/scrape.yml` runs once a day and can also be triggered manually from the Actions tab.

### Required repo secrets

Go to **Settings → Secrets and variables → Actions** and add:

| Secret | Value |
|---|---|
| `TELEGRAM_API_ID` | Integer API ID from [my.telegram.org](https://my.telegram.org) |
| `TELEGRAM_API_HASH` | String API hash from my.telegram.org |
| `TELEGRAM_SESSION` | Base64-encoded Telegram session file (see below) |
| `DATABASE_URL` | Neon pooled connection string (same database as Vercel Production) |
| `SOCLAAS_API_KEY` | Reads deal posts into structured fields, and embeds them with the model the app searches with |
| `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Neon Object Storage settings of the production branch (see below). Without them, deals are saved without photos |
| `ONEMAP_API_EMAIL` | OneMap account email (see below) |
| `ONEMAP_API_PASSWORD` | OneMap account password |
| `REVALIDATE_URL` | `https://<your-app>.vercel.app/api/revalidate` |
| `REVALIDATE_SECRET` | Same value as the Vercel env var |

### Deal photos

The scraper stores deal photos in a public Neon Object Storage bucket. Each Neon branch has its own endpoint, so do this once per branch (needs a recent `neon` CLI):

```bash
neon buckets create deal-photos --access-level public_read --project-id <project> --branch <branch>
neon env pull --file storage.env --project-id <project> --branch <branch> -e AWS_ENDPOINT_URL_S3 -e AWS_REGION -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY
```

Copy the values from `storage.env` into the GitHub secrets, or `telegram-scraper-python/.env.local` for dev, then delete the file: it holds a secret key.

### Generating the Telegram session secret

Run the scraper once locally to create the session file, then encode it:

```bash
cd telegram-scraper-python
source venv/bin/activate
python scrape_deals.py   # logs in and creates scraper_session.session
base64 -i scraper_session.session | pbcopy   # macOS: copies to clipboard
```

Paste the output as the `TELEGRAM_SESSION` secret. If the session ever invalidates (Telegram revokes it), re-run the scraper locally to regenerate, then update the secret.

### Getting a OneMap API account

OneMap is Singapore's national geocoding API, used to resolve deal locations to lat/lng coordinates.

1. Go to [https://www.onemap.gov.sg/apidocs/](https://www.onemap.gov.sg/apidocs/) and click **Register**.
2. Sign up with an email address — approval is instant.
3. Your email and password become `ONEMAP_API_EMAIL` and `ONEMAP_API_PASSWORD`.

The scraper authenticates on first use and caches the token (valid 72 hours) in memory for the duration of the run. No API key or OAuth flow — just email/password. The free tier is sufficient.

---

## 3. Database setup (first time)

```bash
psql "$DATABASE_URL" -f db/schema.sql
cd vibeplan-app
node --env-file=.env.local scripts/import-deals.mjs   # optional: the older bundled deals
```

If some deals were saved without an embedding, fill them in with `python scrape_deals.py backfill-embeddings`.

---

## 4. Cache revalidation flow

After a successful scrape run that inserted new deals, the scraper automatically calls:

```
POST https://<app>.vercel.app/api/revalidate
Authorization: Bearer <REVALIDATE_SECRET>
```

This calls `revalidateTag("deals")` in Next.js, causing the next page load to fetch fresh data from Neon instead of serving the 1-hour cached version.

---

## 5. Verification

```bash
# App
cd vibeplan-app
npm run build
npm run lint
```

- Trigger the scrape workflow manually via **Actions → Scrape deals → Run workflow**.
- After it completes, visit the Vercel URL and confirm new deals appear on the home page.
- Verify `/loading → /results` produces an itinerary, and that it then appears on `/history`.
