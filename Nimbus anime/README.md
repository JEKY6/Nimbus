# Nimbus Anime 58

Nimbus is a browser-based anime recommender using a trained collaborative model plus a live recent-title discovery feed. Anime catalogue/profile data comes directly from MyAnimeList (MAL); Nimbus does not use AniList, Jikan, Tenrai or Sprout.

## Cache policy

Nimbus keeps the newest-title catalogue fresh once per day (24 hours). This allows new seasonal and upcoming titles to appear daily without repeatedly requesting the same MAL data. More stable information is cached much longer: anime detail pages, taxonomy and genre pages are cached for 30 days. The browser keeps resolved anime detail records for 30 days and recent catalogue snapshots for 24 hours. Successful responses only are cached; errors such as HTTP 429 are not stored as successful metadata.

## Recommendation sources

1. **Trained titles:** if the model files are uploaded to `site/model/`, `inference.js` runs the collaborative denoising autoencoder in the browser for the 6,000 anime in its trained catalogue.
2. **Recent titles:** the Worker requests 24 MAL season endpoints (including the next upcoming season), plus MAL's current airing/upcoming rankings. It merges/deduplicates results, orders them by release date and returns up to the newest 1,000 candidates. Nimbus keeps new-catalogue titles with a MAL mean score of at least 6.0 and ranks them using a content-similarity heuristic based on the public MAL profile.
3. **Metadata:** titles, covers, scores, release dates, genres, studios and sequel/prequel relationships come from the official MAL API v2. MAL's own anime pages are used for Themes and Demographics where needed.
4. **Filters:** genre/theme filters, format, season relations and year filters work against the combined trained-model and recent-title candidate pool.

## Required Worker secret

The official MyAnimeList API requires an application Client ID for public catalogue reads. The Client ID is only stored as a Cloudflare Worker secret named `MAL_CLIENT_ID`; it is not stored in GitHub or exposed in browser code. If the secret already exists, keep it.

## Profile import

The app asks only for a public MAL username. It imports the user's Completed and Dropped list pages directly from MyAnimeList. Completed ratings are used as positive/weak-positive signals; Dropped titles are passed to the trained model with rating 1 as a negative proxy.

## Trained model files

Upload `nimbus-model.bin`, `model-config.json`, `anime-mapping.json` and `inference.js` into `site/model/`. `evaluation.json` is optional and for reference only.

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
