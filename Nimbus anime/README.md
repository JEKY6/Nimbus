# Nimbus Anime 129

Nimbus 97 keeps the MAL profile split: **Completed + Dropped** train the recommendation profile; **Watching** is loaded only to prevent already-started titles from being recommended. Plan to Watch and On Hold are not used in the profile.

Recommendations use only unseen anime rated 6.0 or higher. The permanent Cloudflare SQLite catalogue stores only anime with MAL mean **6.0 or higher** and MAL status **Finished Airing**. The first build uses the trained model mapping and monthly refresh adds up to **10,000** newly discovered, finished titles that meet the score threshold. Existing saved titles are not rescored. The expanded v5 feed is refreshed once after upgrading from the previous 5,500-title catalogue. A one-time migration removes older non-finished catalogue entries.

Formats and seasons use the same three-state controls as genres and themes. Grey leaves the filter inactive, green includes the selection, and red excludes it. A title must meet every included condition. Selecting TV and OVA together yields no matches because each title has one media format. Multiple season conditions can match the same title. All filters start neutral.

The Minimum MAL score slider displays the full 0–10 scale. The selectable range starts at 6.0 and advances by 0.1. Nimbus remembers the threshold in the current browser for each MyAnimeList username. Clear Filters resets it to 6.0.

When adding a control that has an equivalent in Nimbus, reuse its existing styles and interaction patterns. The release-year and minimum-score sliders share their track, thumb, value bubble and scale styles.

Display names prefer the English title. If MAL has no English title, Nimbus falls back to the main/romanized title instead of dropping the anime.

Deploy the full package to the Cloudflare Worker `nimbus`, matching the Cloudflare Workers Builds target name and the deployed address `https://nimbus.lalikjakub613.workers.dev`. The `MAL_CLIENT_ID` fallback remains embedded in `src/index.js`; no dashboard secret is required. The catalogue is sourced through the official MyAnimeList API v2. Cloudflare Cron Triggers continue the cloud catalogue build and monthly refresh while the website is closed.

Trailer lookup first checks MyAnimeList and uses Tenrai only as a trailer fallback. Tenrai is not used for catalogue, profile, filtering or recommendation data.

The hamburger menu ends with a copyable System Diagnostics report. Refresh collects Worker health, Cloudflare catalogue progress/errors, IndexedDB store counts, browser storage, model/bridge status, recommendation counters, active/finished/failed process states, recent API timings and captured client errors. The report never includes the embedded MAL Client ID. The home progress bar is reserved for recommendation preparation and recommendation-card filling; background catalogue/model downloads remain visible in Diagnostics only.


## Home recommendation progress
The recommendation progress area remains visible after the first recommendation run. When idle it shows `Recommendations ready`; during filter refreshes it stays in place and switches back to live progress. The label and percent remain stable instead of hiding between task phases. The heading-to-track spacing has been increased.


## Theme-filter reliability

Theme filters now require a successfully parsed MyAnimeList Themes section. An attempted or unavailable page fetch is treated as unknown metadata, not as evidence that the anime lacks a theme. Legacy v78 cache entries with no verified Themes section are rechecked once. A failed parse is retried after a cooldown; empty-result messaging distinguishes a genuine no-match from incomplete MAL theme metadata. Fantasy + Isekai include filters are combined with AND semantics and have regression coverage.

## Model-ID MAL scan (v81)

The Cloudflare SQLite Durable Object now records a persistent status for each unique MAL ID in the trained-model mapping: `NEW`, `CHECKED`, `SKIPPED`, or `ERROR`. It queries each model ID through the official MAL anime detail endpoint, stores successful qualified titles, skips titles below MAL score 6.0 or not marked Finished Airing, and makes at most three actual MAL fetch attempts per transiently failing ID (one request per attempt). HTTP 403/429 pauses the whole scanner without consuming an individual title's retry budget. The monthly sync appends new qualified titles and reopens only terminal `ERROR` IDs for another bounded retry cycle. Diagnostics distinguish unique IDs processed from MAL API fetch attempts (including retries; Cloudflare may serve some responses from cache).

## Recommendation fallback (v82)

The current trained model and content bridge ranking are preserved. The first 500 ranked candidates form the primary recommendation shortlist. If the active filters yield fewer than 50 matches there, Nimbus continues into the remaining eligible catalogue and fills the same grid without a visual divider. Fallback candidates are ordered by MAL mean score, list-user count, popularity rank, and release year. The card design does not mark fallback candidates.

The recent finished-title catalogue has been expanded from 5,500 to 10,000 candidates across 24 seasonal snapshots. Upgrading to v82 triggers one immediate v5 catalogue refresh on Cloudflare, even if the previous monthly sync happened recently; future refreshes remain monthly. All titles still must be Finished Airing and have MAL mean at least 6.0.


## Season filters (v83)

- **Sequels & Later Seasons** discovers direct TV sequel links from the user's MAL Completed TV list, independently of the neural/Claude ranking. It adds only unseen, finished TV titles rated 6.0 or higher. Completed, Dropped, and Watching titles are excluded from recommendations.
- **2+ Seasons** shows only a series' first full TV season when MAL identifies another full TV season as its sequel. A title with a full-TV prequel is not used as the series preview. Movies, OVAs, ONAs, Specials, and Music Videos do not count as seasons.
- Both season filters resolve missing MAL relation media types, so Movies / OVAs / Specials cannot accidentally count as seasons. If a relevant prequel/sequel type remains unknown after lookup, Nimbus fails closed for the season filters rather than guessing.
- The first use can take longer while MAL relations are fetched; resolved relations are saved in IndexedDB and reused on later runs.
- The old `Unwatched Sequels` chip is migrated into `Sequels & Later Seasons` and removed from the UI.


## v84 recommendation metadata fill reliability

When filters change, the local matcher no longer treats a stale transient metadata failure as permanent. Successfully cached records clear `_noMetadata` and retry flags. Background metadata hydration can now expand across the ranked candidate pool (rather than stopping at 600) until 50 valid matches are found or the pool is exhausted. Candidates with unresolved MAL theme/relation metadata remain pending and are reported separately from genuine filter rejections. Temporary relation failures are no longer counted as definitive filter failures.


## v84 recommendation metadata reliability

Filter refreshes no longer mistake an incomplete local metadata cache for a confirmed filter mismatch. A stale transient `_noMetadata` flag is cleared when complete metadata is available again. Candidate hydration now advances through the ranked candidate pool once, reuses complete IndexedDB records immediately, and continues past the former 600-candidate ceiling until 50 valid matches are found or the pool is exhausted. Failed theme or relation lookups remain pending and are reported separately from genuine filter rejections.

Diagnostics now exposes live fill counters while recommendations are being prepared, including unresolved metadata, confirmed filter rejections, and unresolved relation metadata.


## Nimbus 87 performance and refresh behavior

- Core filters (genres, format, release year and score) read directly from the permanent local catalogue; they do not request full MAL details for every candidate.
- Theme and season-relation metadata is enriched in bounded 96-title slices, expanding only while the active filters still need more matches.
- Recommendation fill scans candidates in a single pass, yields to the browser between small groups, and renders cards in batches.
- The persistent 'already shown' exclusion has been removed. Only titles explicitly hidden by the user remain suppressed. Refresh reruns recommendations and may show the same title again.
- Safari BFCache restoration refreshes the UI and resumes only a bounded set of interrupted metadata tasks.


## Nimbus 87 Safari responsiveness and recommendation fill

- Candidate scanning yields to the browser every eight checked candidates even when they are rejected, so a no-match scan cannot monopolise Safari's main thread.
- Theme and season metadata are processed in bounded eight-title concurrent slices. Each completed slice triggers another recommendation-fill pass on both the first load and later filter changes. The queue expands in 96-title steps until 50 matching cards are visible or the full ranked pool has been checked.
- A candidate is marked ready only after the active optional metadata requirements are met. Season filters require loaded relation metadata; theme filters require a verified MAL Themes section.
- The first fill for theme/season filters is cache-only. The metadata queue enriches candidates separately, then refreshes the same recommendation grid as each slice completes.
- Safari `pagehide`/`pageshow` cleanup removes stale drawer, backdrop, modal and body scroll-lock state. On return, a missing grid is rebuilt from the in-memory results and interrupted work resumes.
- The recommendation scan yields after each eight candidates, and the renderer uses an indexed MAL-ID map. The refresh button reruns recommendations without excluding previously shown items. Only the user's Hidden Anime list suppresses titles.

## Nimbus 87 main-thread responsiveness fixes

- Extending the collaborative model with the recent MAL catalogue now runs in small async chunks and yields to Safari between chunks. This keeps the hamburger menu, controls, and painting responsive during first-load model preparation.
- Recommendation fill scheduling now preserves refill requests that arrive as a prior fill is finishing, so metadata completed in the background reliably triggers another filter pass.
- The first recommendation run and later filter changes both progressively re-check candidates as required Themes or season relations become available.
- Refresh does not suppress previously displayed recommendations. Only explicit Hidden Anime entries remain excluded.
- Page restoration clears stale modal/drawer/scroll-lock state and resumes interrupted work.



## Nimbus 87 performance polish

- The permanent IndexedDB catalogue is read once per page and memoized. A manual recommendation refresh reuses the in-memory snapshot instead of deserializing thousands of catalogue rows again.
- The full `malAnimeDetails` store is no longer copied from or scanned on every catalogue sync. Core fields remain in `persistentCatalog`; detail/theme/relations records are fetched lazily for a bounded candidate window.
- Detail-cache hydration is now limited to the first metadata batch and uses ID-keyed IndexedDB reads instead of `getAll()` over the entire detail store. Existing cached detail records are preserved.
- Candidate fill yields after a larger bounded slice and throttles progress/diagnostics DOM updates. It still yields during no-match scans, so Safari can process menu clicks and other controls.
- Card updates are assembled in a `DocumentFragment` and attached in one DOM operation.
- Rapid filter taps are debounced to avoid restarting metadata queues for every quick click.
- Refresh preserves the previous cards with a subtle busy state until the new batch is ready, avoiding an empty/black-looking page during recalculation.
- On Safari visibility/BFCache restoration, a run inactive for three minutes is treated as stale and the page reloads from durable IndexedDB/Cloudflare state.
- Worker same-origin checks derive the current request origin, so moving the Worker to another `workers.dev` host does not leave a hard-coded old hostname behind.


## Additional v87 tuning
- Added bounded in-memory LRU caches (350 anime detail records; 800 relation/taxonomy records). Persistent IndexedDB entries are not deleted when the RAM cache evicts an item.
- Coalesced concurrent IndexedDB reads for the same MAL cache key.
- Made metadata batch loading exception-safe so `_metadataLoading` is always cleared and transient errors can be retried.
- Candidate scanning now yields for a visible animation frame with a timer fallback, reducing UI jank while processing large result sets.
- System Diagnostics exposes memory cache sizes and supported-browser long-task observations.


## Nimbus 88 deployment identity

The Wrangler Worker name is set to `nimbus`, matching the Cloudflare Workers Builds deployment target. This removes the prior `jolly-cloud-642c` versus `nimbus` name-mismatch warning. The existing `NIMBUS_CATALOG` Durable Object binding, `NimbusCatalogStore` SQLite class, `v1` migration, and one-minute Cron Trigger are unchanged. The built-in MAL Client ID fallback remains in `src/index.js`.


## Nimbus 89 catalogue recovery

If the Cloudflare Durable Object catalogue is temporarily unavailable, Nimbus continues recommendations from the permanent local IndexedDB catalogue already saved on the device. It records the cloud error in Diagnostics and automatically retries cloud synchronization on a later page load/refresh. The Worker now returns structured errors for Durable Object initialization failures and SQLite exceptions instead of an opaque HTTP 500. The frontend and Worker version checks are aligned at 89.


## Nimbus 97 MAL category indexing and quota handling

The MAL theme index now resolves both included and excluded page-backed filters in one reusable lookup. It is cached per category for 30 days and is applied locally to all model candidates, avoiding a separate theme-page request for every anime. The Worker accepts category pages 1–200 (up to 10,000 entries). The browser uses the `genre-membership-v5` IndexedDB namespace so older positive-only or threshold-terminated indexes are not mistaken for complete results. Short non-empty MAL pages never terminate the scan. An empty page is accepted only when the Worker confirms a valid MAL genre page; unrecognised empty responses remain incomplete and retry later. Partial v5 indexes are saved every five pages and resume after temporary errors. Reaching the 200-page ceiling is recorded as a capped terminal result instead of looping.

The browser also detects the Durable Objects free-tier row-limit error and pauses cloud catalogue requests until the next UTC daily reset. Existing IndexedDB catalogue data remains available and recommendation scans continue locally during that cooldown. This avoids repeated failing status requests; it does not increase Cloudflare's free-tier quota. Cloudflare's scheduled task and the existing Durable Object binding / SQLite migration are unchanged.


## Release-year filter — upcoming year support

The Release year slider includes the upcoming calendar year as a selectable minimum. In 2026, the slider reaches 2027; in later years it rolls forward to include the next calendar year automatically. Saved settings and imported backups accept that next-year value. This only changes the filter range; it does not make unreleased or currently airing titles eligible, because the catalogue still requires MAL status Finished Airing.


## Nimbus 97 recommendation UI stability

- Recommendation cards use keyed DOM reconciliation. Unchanged cards remain mounted across progress and candidate-fill updates, preserving hover state and avoiding whole-grid flashes.
- Hidden Anime entries are excluded again at candidate-accept time, including titles hidden while a MAL details request is in flight. Hiding a title or a linked franchise refills the removed slots from the remaining ranked candidate pool; restoring hidden titles re-runs the local fill against the updated hidden list.
- The home progress bar shows a full green track and a Done label when recommendations are ready. A new search/fill task removes the completed state.
- Focus, visibility, online, and BFCache restoration handlers no longer start a new recommendation run automatically. An interrupted or failed run remains visible and requires the user to press Refresh Anime. The initial page load and explicit user actions still start recommendations normally.

## Built-in catalogue (v98)
All records are stored in `site/catalog/catalog.json.gz`. Rebuild with `python3 scripts/build-catalog.py nimbus-anime-catalog.json`, then deploy.

## Recommendation filtering (v99)
Included categories must all match. Genres use catalogue genre fields, and themes require verified MAL category membership or MAL page metadata. TV and ONA candidates require relation data before they can be shown. The recommendation batch continues filling from the ranked and fallback catalogue up to 50 valid matches.

## Local category verification (v100)
Built-in records preserve their genre source. Official MyAnimeList API v2 category lists cover genres, themes and demographics and are matched locally. Categories outside the official taxonomy use exact community tags. Unverified official records request the individual MAL detail. The recommendation status reports the number of matches and pending verification separately when fewer than 50 are available.

## Metadata verification (v101)
Cached title details cannot overwrite current catalogue eligibility or official categories. Retry cooldown and completed results are distinguished in the progress display, and unresolved title IDs and errors are recorded in System Diagnostics.

## Resume verification (v102)
When Safari resumes after pausing recommendation metadata work, the app continues the outstanding verification requests, including titles that had no completed attempt. Once the catalogue is fully scanned, only its unresolved IDs are resumed. Diagnostics report hidden candidate counts separately.

## Visual refresh (v104)
Nimbus uses a restrained charcoal palette, a subtle gradient, poster-led rounded cards, uncluttered text metadata and neutral controls. Completed recommendation runs switch from the active progress track to a result confirmation. Pending verification and scheduled retries retain an active status.

## Device sync and moss palette (v105)
Use Device sync in the menu on the device containing your lists, then connect the second device with the same MAL username and private pairing code. Changes to Hidden Anime and Plan to Watch are merged across devices. A lost connection preserves the local journal and retries idempotently; the private code is excluded from diagnostics and settings backups. Cloudflare provisions the separate SQLite NimbusListSyncStore in migration v2.

Cards use a muted moss-green palette, aligned metadata pills and vector source icons. Descriptions load from official MAL on demand. A completed recommendation run retains a full green progress bar and a checkmark. An announced sequel with no confirmed format is rechecked periodically, and does not qualify as a second TV season until its format is confirmed.

## Featured anime artwork

The featured recommendation can use TVmaze background artwork without an API key. It uses landscape artwork close to the card’s proportions. While artwork loads, or if a suitable image is unavailable, the card displays the full MAL poster over a blurred background from the same image. The catalogue and recommendation cards continue using MAL posters.

TMDB is an optional additional provider. To enable it, set `TMDB_READ_ACCESS_TOKEN` as a runtime Secret on the **nimbus** Cloudflare Worker using the API Read Access Token in [TMDB account API settings](https://www.themoviedb.org/settings/api). For local Wrangler development, use a gitignored `.dev.vars` file.

The [featured artwork mapping](src/tmdb-mapping.json) is adapted from [Fribb/anime-lists](https://github.com/Fribb/anime-lists) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). It keeps unambiguous movie and first-season mappings because TVmaze and TMDB backdrops represent the whole show. Run `node scripts/update-tmdb-mapping.mjs <upstream-commit-sha>` to regenerate the mapping. TVmaze responses are available under [CC BY-SA](https://www.tvmaze.com/api#licensing).
