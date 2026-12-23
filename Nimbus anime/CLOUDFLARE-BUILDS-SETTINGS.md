# Cloudflare Workers Builds settings — Nimbus 65

- Production branch: `main`
- Root directory: the folder that directly contains `wrangler.jsonc`, `package.json`, `src/` and `site/`
- Build command: leave empty
- Deploy command: `npm run deploy`

`MAL_CLIENT_ID` must remain a Production secret in the existing Cloudflare Worker settings (Settings → Variables and Secrets). It is deliberately not stored in `wrangler.jsonc`; deployments must not replace the dashboard secret with a plain variable. The Worker name is `jolly-cloud-642c` so the deployment keeps the existing `jolly-cloud-642c.lalikjakub613.workers.dev` address.

## Cache durations

- Browser catalogue: append-only IndexedDB records; monthly update on the next site visit. Nimbus requests persistent browser storage when supported; browser policy still governs local retention.
- Recent catalogue Worker response cache: 27 days.
- MAL API feeds: 24 hours.
- Anime detail pages, taxonomy and genre pages: 30 days at the edge; resolved anime details are retained in browser IndexedDB.
