# Cloudflare Builds settings — Nimbus Anime 83

- Production branch: `main`
- Root directory: the Nimbus project folder containing `wrangler.jsonc`
- Build command: leave empty
- Deploy command: `npm run deploy`
- The Wrangler config creates the SQLite-backed `NimbusCatalogStore` Durable Object through migration `v1` and enables a one-minute Cron Trigger. No R2 bucket, KV namespace, or dashboard MAL secret is required.
- The public MAL Client ID fallback is included in `src/index.js`.
- Production workers.dev address remains `https://jolly-cloud-642c.lalikjakub613.workers.dev`.

## v82 model-ID scanner and expanded catalogue

No new Cloudflare settings are required. The existing SQLite Durable Object schema is migrated automatically to add `model_target_status`. It persists each model MAL ID's state, attempts, retry time, and last outcome. Cron processes up to 20 IDs per minute at roughly one request per second. The first pass may take several hours for the full model mapping.

## v82 recommendation fallback

No new Cloudflare bindings are required. On the first scheduled tick after upgrade, the Durable Object detects the new recent-catalogue version and refreshes the recent MAL feed once with a 10,000-title limit. It then returns to the normal 30-day monthly sync schedule. The first 500 model/content-ranked candidates remain the primary shortlist; remaining eligible catalogue titles are used as fallback only when filters leave fewer than 50 primary matches.
