# Nimbus Anime 83

Nimbus 83 keeps the MAL profile split: **Completed + Dropped** train the recommendation profile; **Watching** is loaded only to prevent already-started titles from being recommended. Plan to Watch and On Hold are not used in the profile.

Recommendations use only unseen anime rated 6.0 or higher. The permanent Cloudflare SQLite catalogue stores only anime with MAL mean **6.0 or higher** and MAL status **Finished Airing**. The first build uses the trained model mapping and monthly refresh adds up to **10,000** newly discovered, finished titles that meet the score threshold. Existing saved titles are not rescored. The expanded v5 feed is refreshed once after upgrading from the previous 5,500-title catalogue. A one-time migration removes older non-finished catalogue entries.

Formats & Seasons now use the same three-state controls as Genres & Themes: grey = no filter, green = include, red = exclude. Every green format and season selection is a required condition (AND), just like Genres & Themes. Because an anime title has one media format, selecting TV and OVA as green at the same time intentionally yields no matches until one selection is changed to grey or red. Multiple green season facets can match together when a title satisfies all of them. Any red selection rejects a title. The default format states remain TV Series included, Movies / OVAs / ONAs / Specials / Music Videos excluded, and season-related filters neutral.

Display names prefer the English title. If MAL has no English title, Nimbus falls back to the main/romanized title instead of dropping the anime.

Deploy the full package to the existing Cloudflare Worker `jolly-cloud-642c`. The `MAL_CLIENT_ID` fallback remains embedded in `src/index.js`; no dashboard secret is required. The catalogue is sourced through the official MyAnimeList API v2. Cloudflare Cron Triggers continue the cloud catalogue build and monthly refresh while the website is closed.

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
