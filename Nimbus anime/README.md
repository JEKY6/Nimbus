# Nimbus Anime 60

Nimbus is a browser-based anime recommender using a trained collaborative model when its four model files are present, plus a MyAnimeList catalogue feed for recent releases. Anime catalogue/profile data comes directly from the official MyAnimeList API v2 and MAL pages; Nimbus does not use AniList, Jikan, Tenrai or Sprout.

## Automatic catalogue preload

When the page opens, Nimbus starts loading the 1,500 newest released anime from MAL, ordered by release date (newest first), before the user needs to press Search. The Worker removes anime below MAL mean score 6.0 before sending the catalogue to the browser. Nimbus also applies the same 6.0 minimum to any additional model-based candidates. Upcoming titles without a release date are not part of this released-title index.

The first successful preload is stored in IndexedDB. Existing anime IDs are kept and are never replaced or expired by Nimbus. On the first user interaction, Nimbus asks the browser to grant persistent storage; when granted, the browser does not automatically evict this data. If persistence is declined or unsupported, the browser may still clear local data under its own storage policies. Ordinary searches use the saved catalogue directly; the Worker is not asked to rebuild the whole list for each search. When the saved catalogue is at least 30 days old, Nimbus checks MAL again and appends unseen qualifying IDs only. The monthly check runs the next time the site is opened; a closed browser cannot run a background refresh. Nimbus requests persistent browser storage where the browser supports it, but clearing site data or using a different browser/device will remove or not share that local catalogue.

## Recommendations and filters

Nimbus imports all Completed and Dropped list pages from the public MAL profile. Completed ratings are positive/weak-positive signals; Dropped titles are negative signals for the content-ranking path. If the trained model assets are present, its collaborative results are combined with the recent MAL catalogue. Genre metadata is included with the preload. Most genre searches are local; theme/demographic details are enriched only when the selected filters need them, then cached locally for later searches.

The first result set scans the available pool until it finds 50 titles matching the active filters, or exhausts the eligible pool. Strict filters can result in fewer than 50 matches; Nimbus does not invent results or relax filters silently.

## Required Worker secret

The official MyAnimeList API requires an application Client ID for public catalogue reads. The Client ID is stored in `wrangler.jsonc` under `vars` (name `MAL_CLIENT_ID`) so it survives every deployment. It is an identifier, not a password, and is only used by the Worker; it is not sent to the browser. Do not also add a dashboard variable with the same name.

## Trained model files

The optional local inference model files are `nimbus-model.bin`, `model-config.json`, `anime-mapping.json` and `inference.js` in `site/model/`. `evaluation.json` is optional and for reference only. If those files are absent, recent-title discovery and content ranking still work.

## Cloudflare Workers Builds

- Production branch: `main`
- Root directory: the folder that directly contains `wrangler.jsonc`, `package.json`, `src/` and `site/`
- Build command: empty
- Deploy command: `npm run deploy`

## Local checks

```bash
npm install
npm run check
```

## Nimbus 60: recommendations for new titles
- The trained model (`site/model/nimbus-model.bin`) knows 6,000 titles with ratings up to early 2025. New titles are scored by the same model through a content bridge (`bridge.bin`, `bridge-config.json`, `nimbus-algo.js`).
- The bridge turns MyAnimeList genres, studios, format, mean score and episode count of any title into model rows. It runs in the browser in about 0.1 s for 1,230 titles and nothing is retrained. Each monthly catalogue refresh is picked up automatically.
- Measured on known titles treated as unknown (`site/model/evaluation-new-titles.json`): NDCG@10 0.158 (MAL score only: 0.079, genre profile: 0.066, random: 0.008). The ratings predicted for new titles are not used because they were not better than a content average.
- If the bridge files are missing or fail to load, Nimbus falls back to the previous genre/studio taste ranking.
- Filters, the 6.0 minimum score, the release-year filter and the 50-per-batch fill logic are unchanged; they run on the ranked list.
- Limits: accuracy for 2025-2026 titles cannot be measured without their ratings. Themes and demographics are not part of the bridge because they are not in the preloaded catalogue.
- Credits: ID mapping from github.com/MRamazan/AnimeRecBERT (dataset author); studio names from anime-offline-database (ODbL).

## Background loading and progress bar
- When the page opens, Nimbus starts downloading the trained model (24.6 MB) and the newest-anime catalogue in the background. The first search does not wait for them if they are already done.
- The progress bar above the status line shows: model download (MB and percent), catalogue download (animated bar with elapsed seconds, because MyAnimeList data comes as one server request), preparing and scoring, and finding recommendations ("12 of 50 · 140 checked").
- The model is revalidated on every visit instead of downloaded again (ETag), so returning visitors usually download nothing.
- The catalogue is kept in IndexedDB and refreshed about once a month.
- Work runs only while the page is open in a browser tab. A static site cannot keep working after the tab is closed.
- Working with the tab in the background: delays use a small timer worker, a Web Lock is held while Nimbus is busy (Chrome then does not freeze the tab), and an interrupted model download is retried up to 3 times. Browsers can still pause hidden tabs in power-saving mode; if that happens the work continues when you return to the tab.
