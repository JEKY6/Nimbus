# Nimbus Anime 70

Nimbus is a browser-based anime recommender using a trained collaborative model when its four model files are present, plus a MyAnimeList catalogue feed for recent releases. Anime catalogue/profile data comes directly from the official MyAnimeList API v2 and MAL pages. Trailer lookup first checks MyAnimeList and uses Tenrai only as a trailer fallback; Nimbus does not use AniList, Jikan or Sprout.

## Automatic catalogue preload

When the page opens, Nimbus starts loading the 1,500 newest released anime from MAL, ordered by release date (newest first), before the user needs to press Search. The Worker removes anime below MAL mean score 6.0 before sending the catalogue to the browser. Nimbus also applies the same 6.0 minimum to any additional model-based candidates. Upcoming titles without a release date are not part of this released-title index.

The first successful preload is stored in IndexedDB. Existing anime IDs are kept and are never replaced or expired by Nimbus. On the first user interaction, Nimbus asks the browser to grant persistent storage; when granted, the browser does not automatically evict this data. If persistence is declined or unsupported, the browser may still clear local data under its own storage policies. Ordinary searches use the saved catalogue directly; the Worker is not asked to rebuild the whole list for each search. When the saved catalogue is at least 30 days old, Nimbus checks MAL again and appends unseen qualifying IDs only. The monthly check runs the next time the site is opened; a closed browser cannot run a background refresh. Nimbus requests persistent browser storage where the browser supports it, but clearing site data or using a different browser/device will remove or not share that local catalogue.

## Recommendations and filters

Nimbus imports all Completed and Dropped list pages from the public MAL profile. Completed ratings are positive/weak-positive signals; Dropped titles are negative signals for the content-ranking path. If the trained model assets are present, its collaborative results are combined with the recent MAL catalogue. Genre metadata is included with the preload. Most genre searches are local; theme/demographic details are enriched only when the selected filters need them, then cached locally for later searches.

The first result set scans the available pool until it finds 50 titles matching the active filters, or exhausts the eligible pool. Strict filters can result in fewer than 50 matches; Nimbus does not invent results or relax filters silently.


## Franchise-level hiding

Using the X action on a recommendation now hides its full MyAnimeList-linked anime family, including sequels, prequels, side stories, spin-offs and alternate versions. Nimbus walks the official MAL `related_anime` graph (up to 60 titles / 5 relation levels), caches complete family maps in IndexedDB and stores the family IDs in the existing Hidden Anime settings. One Restore action reveals the whole family again. If MAL cannot return a complete relation graph, Nimbus hides only the clicked title and says so instead of claiming the franchise was hidden.

## Built-in MyAnimeList Client ID

The official MyAnimeList API requires an application Client ID for public catalogue reads. Nimbus 70 includes the public Client ID as a fallback constant in `src/index.js`, so a Cloudflare build/deploy that clears dashboard secrets or variables will not disable the catalogue. The identifier is used only by the Worker and is not sent to the browser. A dashboard `MAL_CLIENT_ID` or `MAL_API_CLIENT_ID`, when present, takes precedence over the built-in fallback. No manual Cloudflare secret setup is required.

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

## Nimbus 65: recommendations for new titles
- The trained model (`site/model/nimbus-model.bin`) knows 6,000 titles with ratings up to early 2025. New titles are scored by the same model through a content bridge (`bridge.bin`, `bridge-config.json`, `nimbus-algo.js`).
- The bridge turns MyAnimeList genres, studios, format, mean score and episode count of any title into model rows. It runs in the browser in about 0.1 s for 1,230 titles and nothing is retrained. Each monthly catalogue refresh is picked up automatically.
- Measured on known titles treated as unknown (`site/model/evaluation-new-titles.json`): NDCG@10 0.158 (MAL score only: 0.079, genre profile: 0.066, random: 0.008). The ratings predicted for new titles are not used because they were not better than a content average.
- If the bridge files are missing or fail to load, Nimbus falls back to the previous genre/studio taste ranking.
- Filters, the 6.0 minimum score, the release-year filter and the 50-per-batch fill logic are unchanged; they run on the ranked list.
- Limits: accuracy for 2025-2026 titles cannot be measured without their ratings. Themes and demographics are not part of the bridge because they are not in the preloaded catalogue.
- Credits: ID mapping from github.com/MRamazan/AnimeRecBERT (dataset author); studio names from anime-offline-database (ODbL).

## Background loading and progress bar
- When the page opens, Nimbus starts downloading the trained model (24.6 MB) and the newest-anime catalogue. The first search reuses them when available.
- The progress bar above the status line shows model download progress, catalogue download, preparing/scoring, and finding recommendations.
- The model is revalidated on every visit instead of downloaded again (ETag), so returning visitors usually download nothing.
- The catalogue and each successfully fetched anime record are saved in IndexedDB. A later visit continues from saved records instead of repeating completed downloads.
- Safari/macOS may throttle or suspend a background tab while another app or a game is active. Web Workers, timers and Web Locks cannot override that operating-system policy, so Nimbus cannot guarantee continuous background execution. Nimbus 70 adds a main-thread fallback for Worker timers, resumes metadata warm-up on visibility/focus/pageshow, retries transient background-tab timeouts, and only marks a candidate complete after the required metadata has been saved. Bring Safari back to the foreground to continue any work the browser suspended.
- Work cannot continue after the tab is closed. The next visit resumes from the local IndexedDB cache.

## Nimbus 65: speed, progress and what is saved
- One search shows one overall bar: preparing (0-15%) and finding recommendations (15-100%). The text under the bar shows found/50 and "X of Y candidates checked", where Y is the number of candidates the scan can reach.
- MAL theme pages are fetched only while a theme/demographic filter is on, in parallel with the API call, and are paused for 10 minutes after 3 failures. Before this, every new title waited for that page (up to 12 s) one after the other.
- Anime details are saved on the device permanently (IndexedDB `nimbus-anime-model-cache-v6`) and are fetched only the first time a title is checked. The 1,500-title catalogue is saved there too and refreshed about once a month. Deploying a new build does not touch this data. It disappears only if the database name is changed, the browser data is cleared, or a different address (domain) is opened. Never rename the database.


## Nimbus 65: local-first recommendation filtering

Nimbus now treats MyAnimeList metadata as a local search index after it has been fetched once.
The recent 1,500-title catalogue is copied into the existing IndexedDB detail store without replacing richer records. Trained-model candidates hydrate from that store when available.

The first recommendation search still fetches missing metadata, but it uses larger bounded batches. As soon as the ranked candidate pool exists, Nimbus starts enriching the next 120 candidates in the background while the first 50-result fill is running. It fetches only the metadata types currently needed: anime details, optional themes/demographics, and sequel/prequel relations. Each successful record is kept in IndexedDB. Requests are shared between the visible fill and warm-up so one anime is not fetched twice concurrently.

Changing a genre, theme, format, sequel or release-year filter is local-only: Nimbus scans the ranked results and the cached metadata. It does not call MAL taxonomy or anime-detail endpoints during a filter-only refresh. If a candidate's required metadata has not arrived yet, it is skipped temporarily; background warm-up progressively adds it to the local pool and refreshes the visible batch. On a filter change, the warm-up revisits the ranked pool and may enrich up to 600 candidates, stopping once 50 matches are ready. Theme metadata that MAL refuses to provide is not treated as an empty successful result and is not repeatedly downloaded on every filter click. Relation requests are also shared when the visible search and background warm-up overlap.

The initial warm-up is bounded to 120 ranked candidates. After a filter change it can expand to 600, but stops early once 50 matching results are ready. It works in small batches in the background rather than delaying filter interaction.


## Trailer playback
- Trailer metadata is requested only when the user opens a trailer, through `/api/trailer/{malId}`.
- The Worker first checks the matching MyAnimeList video page and extracts YouTube promo IDs.
- If MAL has no usable promo or its video page is unavailable, the Worker falls back to Tenrai's `GET /v1/anime/{id}/videos` endpoint and reads only `data.promo`; episode videos and music videos are ignored.
- Trailer metadata is cached for six hours. Tenrai is not used for catalogue, profile, filtering or recommendation data.
- YouTube embedding is attempted only when the provider marks the video embeddable; an external YouTube link remains available. If no verified trailer is found, Nimbus offers a title-based YouTube trailer search rather than inventing a video ID.
