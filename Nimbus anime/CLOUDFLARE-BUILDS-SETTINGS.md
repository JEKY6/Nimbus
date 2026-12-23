# Cloudflare Workers Builds settings — Nimbus 65

- Production branch: `main`
- Root directory: the folder that directly contains `wrangler.jsonc`, `package.json`, `src/` and `site/`
- Build command: leave empty
- Deploy command: `npm run deploy`

The public MAL Client ID is included as a fallback constant in `src/index.js`, so it does not depend on a Cloudflare dashboard secret/variable surviving a build deploy. A dashboard `MAL_CLIENT_ID` or `MAL_API_CLIENT_ID` may override it, but is not required. The Worker name remains `jolly-cloud-642c`, preserving the existing `jolly-cloud-642c.lalikjakub613.workers.dev` address.

## Cache durations

- Browser catalogue: append-only IndexedDB records; monthly update on the next site visit. Nimbus requests persistent browser storage when supported; browser policy still governs local retention.
- Recent catalogue Worker response cache: 27 days.
- MAL API feeds: 24 hours.
- Anime detail pages, taxonomy and genre pages: 30 days at the edge; resolved anime details are retained in browser IndexedDB.
