# Cloudflare Workers Builds settings — Nimbus 60

- Production branch: `main`
- Root directory: the folder that directly contains `wrangler.jsonc`, `package.json`, `src/` and `site/`
- Build command: leave empty
- Deploy command: `npm run deploy`

`MAL_CLIENT_ID` is set in `wrangler.jsonc` (`vars`), so each deployment keeps it. You no longer need to add it in the Cloudflare dashboard.

## Cache durations

- Browser catalogue: append-only IndexedDB records; monthly update on the next site visit. Nimbus requests persistent browser storage when supported; browser policy still governs local retention.
- Recent catalogue Worker response cache: 27 days.
- MAL API feeds: 24 hours.
- Anime detail pages, taxonomy and genre pages: 30 days at the edge; resolved anime details are retained in browser IndexedDB.
