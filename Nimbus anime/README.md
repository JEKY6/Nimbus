# Nimbus Anime 56

Nimbus is a browser-based hybrid anime recommender.

## Recommendation sources

1. **Trained titles:** if the trained Nimbus files are uploaded to `site/model/`, `inference.js` runs the collaborative denoising autoencoder in the browser for the 6,000 anime in its trained catalogue.
2. **Recent and upcoming titles:** titles outside the trained catalogue are discovered from public MyAnimeList catalogue pages and ranked with a content-similarity heuristic based on a small sample of the user's Completed and Dropped list. This is a separate heuristic, not a neural-model prediction.
3. **Filters:** genre, theme, demographic, format and year filters run against the combined candidate list.

The public catalogue reader is Jikan Edge, a third-party, no-key reader of public MyAnimeList pages. It is not the official MyAnimeList API. Nimbus does not use AniList, Sprout, a MAL Client ID or a MAL API token.

## Project layout

- `site/index.html` — Nimbus interface and recommendation flow.
- `site/catalog-normalize.js` — tested MyAnimeList metadata normalization, genre filters and season relations.
- `site/model/` — upload location for the trained model files.
- `src/index.js` — Cloudflare Worker API, public MAL list reader and cached public catalogue proxy.
- `wrangler.jsonc` — Worker identity and static asset configuration.
- `tests/smoke.mjs` — local Worker and frontend smoke tests.

## Trained model files

Upload these four runtime files directly into `site/model/`:

- `nimbus-model.bin`
- `model-config.json`
- `anime-mapping.json`
- `inference.js`

`evaluation.json` is optional and is for reference only. `training_code.zip` is not needed to run recommendations.

If these files are not present, Nimbus still shows recent/upcoming catalogue titles using content similarity and MAL quality metadata. It will explicitly report that the trained model files are missing. The trained 6,000-title predictions are unavailable until the files are uploaded.

The browser expects `inference.js` to export `loadModel(buffer, config, mapping)` and `predict(model, profile)`. Model files are fetched without a persistent browser cache so adding them later does not require changing the asset names.

## Profile import

Only the public MyAnimeList username is required. Nimbus imports Completed and Dropped lists using the public list page endpoint. No Client ID or API token is requested.

## MyAnimeList catalogue

Anime titles, posters, genres, themes, demographics, studios, synopsis, format, score, year and relations are read from public MyAnimeList pages through Jikan Edge's cached catalogue mirror. Jikan Edge is a third-party service; its public documentation states that it mirrors public MAL pages, requires no authentication, uses a cache, and enforces per-IP rate limits. Nimbus proxies only the required catalogue routes through its own Worker and serializes catalogue requests to reduce rate-limit errors.

Current, upcoming and recently completed anime are added even if they are outside the 6,000-title training catalogue. These are ranked with content features from the user's MAL list, not with the collaborative model. MAL upcoming titles without a confirmed start date remain eligible under the default year filter. When an include genre/theme filter is selected, Nimbus queries the MAL catalogue by the selected taxonomy IDs and moves matching titles to the front of the candidate pool. Crucially, matches already present in the trained model are reused with their original neural score instead of being discarded. The pool is limited to the first five score-ranked MAL result pages per selected genre combination, then complete detail records are loaded and cached before local exclusions and cards are prepared. Requests are serialized with a 1.1-second gap, 429 Retry-After values are honored, and the Nimbus Worker caches successful catalogue responses for six hours.

Dropped titles are always passed to the trained model with rating 1 as a negative proxy, even if the public MAL list contains an optional score. Completed titles keep their actual score; an unscored Completed title is passed as 0 (watched, not rated).

## Cloudflare Workers Builds

Keep the project files (`wrangler.jsonc`, `package.json`, `src/`, `site/`) directly inside the configured Cloudflare Root directory. Keep your existing Root directory setting if the project is already deploying successfully.

- Production branch: `main`
- Build command: empty
- Deploy command: `npm run deploy`

## Local checks

```bash
npm install
npm run check
```


## Version 56 filter candidate pipeline

- The Jikan Edge search routes return summary rows without genre/theme/demographic arrays. Nimbus now treats those rows as partial and fetches the full `/anime/:id` detail before rendering cards or applying category filters.
- The IndexedDB cache namespace is bumped to v5 so older partial metadata cached by previous builds is not reused.
- jikan-edge documents relation results as a flat array (`relation`, `malId`, `type`, `title`). The normalizer now supports that shape and the older grouped Jikan relation shape.
- The `2+ Seasons` filter now includes linked TV seasons on both sides of a sequel/prequel relationship, instead of hiding a sequel because its preceding season is not in the profile.
- Pure normalization and filter helpers live in `site/catalog-normalize.js` and have direct fixture tests.

- The metadata normalizer marks a record complete only when all three taxonomy fields (`genres`, `themes`, `demographics`) are present as arrays; incomplete detail responses are not cached as complete.
- `2+ Seasons` includes both the first title (with a Sequel relation) and later seasons (with a Prequel relation).
- Include filters now query MAL's server-side genre/theme search and reuse matching items already scored by the trained model; they are no longer discarded merely because their IDs exist in the training mapping. Matching IDs are placed first so metadata preparation does not walk through thousands of unrelated recommendations.
- Server-matched category markers are authoritative for include filters only; they are never used to satisfy an exclude filter.
- The Isekai taxonomy mapping and server-match path are covered by direct tests.


## Version 56 filter responsiveness

- Changing filters makes previously displayed titles eligible again in the filtered view; ordinary refreshes still avoid repeats.
- Genre/theme include filters fetch and hydrate candidates one at a time so cards appear progressively rather than waiting for a full eight-title metadata batch.
- A failed MAL taxonomy/search request no longer marks the filter as loaded; the next refresh retries instead of silently reusing an empty result.
- Taxonomy id parsing also accepts `id`, `malId` and `mal_id` variants.

- Filter changes re-allow previously displayed titles in the filtered view; regular refreshes continue to avoid repeats.
- Genre/theme matches hydrate one-by-one for progressive display, and failed taxonomy/search requests remain retryable.
- Season filters use the dedicated `/anime/:id/relations` endpoint rather than relying on an embedded relations field.
