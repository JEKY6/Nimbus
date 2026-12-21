# Nimbus Anime 51

Nimbus uses its own trained collaborative denoising autoencoder. The Sprout service integration and user-entered MAL API Client ID are removed.

## Project layout

- `site/index.html` — Nimbus interface and browser-side recommender integration.
- `site/model/` — upload location for the trained model files.
- `src/index.js` — Cloudflare Worker API.
- `wrangler.jsonc` — Worker identity and static assets configuration.
- `tests/smoke.mjs` — local Worker smoke tests.

## Model files

Upload `nimbus-model.bin`, `model-config.json`, `anime-mapping.json`, and `inference.js` into `site/model/`. `evaluation.json` is optional. The browser code expects `inference.js` to export `loadModel(buffer, config, mapping)` and `predict(model, profile)`.

## Profile import

Only the public MyAnimeList username is required. Nimbus reads Completed and Dropped list pages from MAL's public `load.json` endpoint through the Worker. It does not request or store a MAL API Client ID. Anime metadata is retrieved from AniList GraphQL and cached in browser IndexedDB. MAL anime IDs remain internal model identifiers.

The training data did not include a separate Dropped status signal. A Dropped item with an explicit score sends that score; an unscored Dropped item is passed as watched-but-unrated (`rating: 0`).

## Cloudflare Workers Builds

Keep this project inside the existing GitHub folder `Nimbus anime 50` to avoid changing the configured Cloudflare root directory.

- Production branch: `main`
- Root directory: `/Nimbus anime 50`
- Build command: empty
- Deploy command: `npm run deploy`
- Preview command: default or disabled

Keep `wrangler.jsonc`, `package.json`, `src/`, and `site/` directly inside this folder.

## Nimbus 51 fix

The recommendation scan now preserves metadata and filter errors instead of overwriting them with a success message. The UI distinguishes between a metadata lookup failure, candidates excluded by filters, and recommendations already shown or hidden. It also resets the metadata pagination counter on each profile load.

## Local checks

```bash
npm install
npm run check
```
