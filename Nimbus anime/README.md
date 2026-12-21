# Nimbus Anime 50

Nimbus Anime now uses its own trained collaborative denoising autoencoder. The Sprout service integration and user-entered MAL API Client ID have been removed.

## Project layout

- `site/index.html` — Nimbus interface and browser-side recommender integration.
- `site/model/` — upload location for the trained model files.
- `src/index.js` — Cloudflare Worker API.
- `wrangler.jsonc` — Worker identity and static assets configuration.
- `tests/smoke.mjs` — local Worker smoke tests.

## Model files to upload

Upload these four runtime files directly into `site/model/`:

1. `nimbus-model.bin`
2. `model-config.json`
3. `anime-mapping.json`
4. `inference.js`

`evaluation.json` is optional and can also be stored in this folder. The app expects the inference module to export `loadModel(buffer, config, mapping)` and `predict(model, profile)`.

## Profile import

Only the public MyAnimeList username is required. Nimbus reads Completed and Dropped list pages from MAL's public `load.json` endpoint through the Worker. This endpoint is undocumented and is not guaranteed by MAL; it may change or become unavailable. No MAL Client ID is requested or stored.

Anime metadata is retrieved from AniList GraphQL and cached in the browser's IndexedDB. MAL anime IDs remain internal because the trained model maps its catalogue using those IDs; the user never needs to type them.

The model's source dataset is ratings-only. A Dropped entry with an explicit score sends that score; an unscored Dropped entry is sent as watched-but-unrated (`rating: 0`). The model was not trained with a separate Dropped status signal.

## Cloudflare Workers Builds

Existing Cloudflare Worker name: `nimbus`

- Production branch: `main`
- Root directory: `/Nimbus anime 50`
- Build command: leave empty
- Deploy command: `npm run deploy`
- Preview command: default or disabled

Keep `wrangler.jsonc`, `package.json`, `src/`, and `site/` directly in this folder.

## Local checks

```bash
npm install
npm run check
```
