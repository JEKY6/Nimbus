# Cloudflare Workers Builds settings — Nimbus 60

- Production branch: `main`
- Root directory: the folder that directly contains `wrangler.jsonc`, `package.json`, `src/` and `site/`
- Build command: leave empty
- Deploy command: `npm run deploy`

Keep the existing `MAL_CLIENT_ID` Worker secret. Do not put it in GitHub or frontend code.

## Cache durations

- Browser catalogue: append-only IndexedDB records; monthly update on the next site visit. Nimbus requests persistent browser storage when supported; browser policy still governs local retention.
- Recent catalogue Worker response cache: 27 days.
- MAL API feeds: 24 hours.
- Anime detail pages, taxonomy and genre pages: 30 days at the edge; resolved anime details are retained in browser IndexedDB.
