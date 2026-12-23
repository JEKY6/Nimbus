# Cloudflare Builds settings — Nimbus Anime 87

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

## v87 performance and cache tuning

No new Cloudflare settings are required. The browser now warms only metadata still required by the active filters, reuses complete IndexedDB entries, and can continue through the full ranked pool instead of stopping at 600 candidates. Temporary metadata/relation failures remain unresolved rather than being counted as confirmed filter mismatches.


## Nimbus 87

This release does not add or change Cloudflare bindings. Most recommendation filtering now uses the local catalogue without per-title detail requests. Optional theme and season-relation metadata is requested progressively in bounded batches by the browser. The browser no longer keeps a persistent list of already-shown recommendation IDs; the explicit Hidden Anime list is unchanged.

## Nimbus 87 browser behaviour

No new Cloudflare settings are required. Candidate metadata enrichment and recommendation fill run in bounded slices in the browser. The Worker and SQLite schema are unchanged by this release.

## Nimbus 87 browser performance

No Worker schema or Cloudflare binding changes are required. The model bridge extension is chunked on the browser main thread, and the recommendation-fill scheduler safely replays metadata-triggered refill requests. This release does not change the stored cloud catalogue.



## Nimbus 87
Deploy the complete `nimbus87` folder with `npm run deploy`. This is a same-Worker replacement; it retains the existing `jolly-cloud-642c` Durable Object name and SQLite migration. No new Cloudflare secret is required. The Worker now verifies the request's own origin rather than a hard-coded workers.dev hostname.


## v87 in-memory performance limits
- Detailed MAL responses are retained in a bounded in-memory LRU (350 entries); MAL relation/taxonomy responses are bounded to 800 entries. IndexedDB remains the persistent source, so evicted memory entries are simply read back when needed.
- Concurrent reads for the same MAL cache key share one IndexedDB request.
- Metadata batch loading clears per-item loading flags in `finally`, including on unexpected storage/network errors, and records the error for diagnostics.
- Candidate scanning yields through a visible animation frame where supported, with a timed fallback for hidden/background tabs.
- System Diagnostics reports in-memory cache sizes and browser long tasks when the PerformanceObserver API supports them.
