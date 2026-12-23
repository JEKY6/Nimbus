# Nimbus Anime 73

Nimbus is a browser-based anime recommender using a trained collaborative model and a local-first MyAnimeList catalogue. MAL supplies catalogue/profile data through the official MyAnimeList API v2. Trailer lookup first checks MyAnimeList and uses Tenrai only as a trailer fallback. AniList, Jikan and Sprout are not used.

## Cloud catalogue — built automatically

Nimbus 73 preserves the server-side SQLite Durable Object and a Cloudflare Cron Trigger. After deployment, Cloudflare starts building the catalogue even when the website is closed. It reads the 6,000 MAL IDs in `site/model/anime-mapping.json`, walks MyAnimeList's `favorite` ranking in batches, and stores only matching anime with MAL mean **6.0 or higher**. Anime below 6 and anime without a score are not stored.

The initial scan is resumable. Each Cron run processes a small number of MAL ranking pages and saves its offset and results in Durable Object SQLite storage. Temporary MAL/API errors pause the job and are retried automatically. The `* * * * *` Cron runs every minute; once the catalogue is ready it stays idle except for the monthly check.

After the first database build, Cloudflare checks for new releases about once every 30 days. It uses the existing MAL seasonal feed, adds only unseen anime rated 6.0 or higher, and never rechecks or replaces existing records if their score later changes. New records are kept in the same cloud database.

## Browser cache and recommendations

When Nimbus opens, it automatically checks the server catalogue and downloads any missing rows into the existing IndexedDB database `nimbus-anime-model-cache-v6`. The first full download happens once per browser/device. Later visits use IndexedDB. Monthly additions are downloaded as a small delta. Search, genre/format filters and core content ranking use the local records; MAL API is not queried for the full candidate pool on each search.

The local catalogue includes the fields used by the content bridge and standard filtering: MAL ID, titles, cover URL, synopsis, score, rank/popularity, release date/season, format, status, genres, source, studios, episode count and broadcast data. Themes/demographics and full franchise relation graphs remain optional enriched data: the app can request them from MAL when those filters or franchise hiding need them, then cache them locally.

The trained model maps 6,000 MAL IDs. Its predictions are filtered against the score-qualified catalogue, so titles below 6.0 and unscored titles are not recommended through the model path either.

## Background behavior and limits

- Cloudflare Cron continues the first database build and monthly sync when Safari is closed or the Mac is running a game.
- The browser downloads the completed catalogue automatically on page open; it does not have to keep the page active for Cloudflare's catalogue job.
- The browser's IndexedDB copy is local to that browser/profile and workers.dev origin. Another browser/device downloads its own copy.
- Clearing site data removes the local browser copy, but not the Cloudflare Durable Object catalogue; it can be downloaded again.
- If MAL is temporarily unavailable or rate-limits the Worker, the background job records its progress and retries later.
- Themes, demographics, and franchise relation graphs are not part of MAL's ranking feed and are still fetched only when needed.

## MyAnimeList Client ID

The public MAL Client ID is embedded in `src/index.js` as a fallback because Cloudflare dashboard variables can be cleared by builds. It is used only by the Worker. A dashboard `MAL_CLIENT_ID` or `MAL_API_CLIENT_ID`, if present, takes precedence. No manual secret setup is required.

## Cloudflare deployment

- Worker name: `jolly-cloud-642c`
- Production address: `https://jolly-cloud-642c.lalikjakub613.workers.dev`
- Root directory: the folder containing `wrangler.jsonc`, `package.json`, `src/` and `site/`
- Build command: empty
- Deploy command: `npm run deploy`
- `wrangler.jsonc` declares a SQLite-backed Durable Object binding, its first migration, and a one-minute Cron Trigger. Cloudflare provisions the namespace during deployment; no R2 bucket or KV namespace needs to be created manually.

## Local checks

```bash
npm install
npm run check
```

## Model files

The model assets are under `site/model/`: `nimbus-model.bin`, `model-config.json`, `anime-mapping.json`, `inference.js`, `bridge.bin`, `bridge-config.json` and `nimbus-algo.js`. If the trained model assets fail to load, the app retains its content-ranking fallback.

## Trailer lookup

Tenrai is not used for catalogue, profile, filtering or recommendation data. Trailer metadata is requested only when the user opens a trailer. The Worker first checks the MAL video page. If no usable MAL promo is found, it tries Tenrai's promo endpoint; episode videos and music videos are ignored. If no verified trailer is found, Nimbus offers a YouTube trailer search instead of inventing a video ID.


## Version 73 UI and filters

- Desktop recommendation cards in the same grid row stretch to the height of the tallest card; no fixed card height is set. Mobile cards remain content-sized.
- Release year is displayed as the first pill before genres and themes.
- Default excluded categories: Horror, Romance, Sci-Fi, Sports, Mecha, Music, Yaoi / Boys’ Love, Gore, Idols, Band, Robots & Mecha, Gag Humor, and Childcare.
- The first format filter is **TV Series**, enabled by default. Movies, OVA/ONA/Specials, and Music Videos remain excluded by default. These defaults are applied once per username; later manual choices persist.


## Version 73 diagnostics

The bottom of the hamburger menu now contains a live diagnostics panel. It reports the browser's IndexedDB catalogue and metadata cache counts, the Cloudflare catalogue state and MAL scan progress, the neural model load state and trained-title coverage, recommendation counts from the last run, browser storage estimates, and active background tasks. The panel refreshes when the menu is opened and can be refreshed manually. Counts are read from the actual browser database, Cloudflare status endpoint, model config, and current runtime state; unsupported browser storage estimates are shown as unavailable rather than guessed.
