# Cloudflare Builds settings — Nimbus Anime 97

- Production branch: `main`
- Root directory: the Nimbus project folder containing `wrangler.jsonc`
- Build command: leave empty
- Deploy command: `npm run deploy`
- The Wrangler config creates the SQLite-backed `NimbusCatalogStore` Durable Object through migration `v1` and enables a one-minute Cron Trigger. No R2 bucket, KV namespace, or dashboard MAL secret is required.
- The public MAL Client ID fallback is included in `src/index.js`.
- Production workers.dev address is `https://nimbus.lalikjakub613.workers.dev`. Wrangler now uses the matching Worker name `nimbus`, so Workers Builds no longer needs to override the configured name.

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
Deploy from the project folder containing `wrangler.jsonc` with `npm run deploy`. The Worker name matches the Workers Builds target `nimbus`. The `NIMBUS_CATALOG` binding, `NimbusCatalogStore` SQLite Durable Object class, and existing `v1` migration are unchanged. No new Cloudflare secret is required. The Worker now verifies the request's own origin rather than a hard-coded workers.dev hostname.


## v87 in-memory performance limits
- Detailed MAL responses are retained in a bounded in-memory LRU (350 entries); MAL relation/taxonomy responses are bounded to 800 entries. IndexedDB remains the persistent source, so evicted memory entries are simply read back when needed.
- Concurrent reads for the same MAL cache key share one IndexedDB request.
- Metadata batch loading clears per-item loading flags in `finally`, including on unexpected storage/network errors, and records the error for diagnostics.
- Candidate scanning yields through a visible animation frame where supported, with a timed fallback for hidden/background tabs.
- System Diagnostics reports in-memory cache sizes and browser long tasks when the PerformanceObserver API supports them.


## Nimbus 88 deployment name alignment

`wrangler.jsonc` now declares `name: "nimbus"`, matching the name Cloudflare Workers Builds reported in the deployment log. This removes the warning that previously overrode `jolly-cloud-642c` with `nimbus`. No new binding, Durable Object migration, Cron Trigger, or MAL dashboard secret is introduced.


## Nimbus 89 catalogue error reporting

The Worker wraps Durable Object invocation and SQLite request handling in structured error responses. If the cloud catalogue fails, the browser continues using a previously saved IndexedDB catalogue and reports the cloud error in System Diagnostics. No Durable Object binding, class, migration, or Cron Trigger changes are introduced.


## Nimbus 97 category index update

No Cloudflare binding or migration changes are required. The Worker now accepts MyAnimeList genre pages through page 200, matching the browser's bounded category index. The frontend cache namespace is `genre-membership-v5`; old positive-only or threshold-terminated indexes are intentionally ignored because all active included and excluded themes now share one membership index. Short non-empty MAL pages no longer terminate pagination; an empty page is accepted only when the Worker confirms a genuine MAL genre page with no later-page link. Partial indexes persist every five pages and resume after temporary failures. The hard cap is 200 pages / up to 10,000 category IDs to prevent unbounded scans.

If the Durable Objects free-tier row limit is reached, the browser records a cooldown until the next UTC daily reset and uses its saved IndexedDB catalogue in the meantime. This is a client-side fallback only; it does not clear or expand Cloudflare's quota.


## Nimbus 92 release-year range

No Cloudflare settings or migrations change. The release-year slider includes the upcoming calendar year, allowing 2027 to be selected during 2026. The maximum advances automatically each year. This does not bypass the Finished Airing catalogue requirement.
