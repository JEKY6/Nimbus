# Cloudflare Workers Builds settings — Nimbus 58

- Production branch: `main`
- Root directory: the folder that directly contains `wrangler.jsonc`, `package.json`, `src/` and `site/`
- Build command: leave empty
- Deploy command: `npm run deploy`

Keep the existing `MAL_CLIENT_ID` Worker secret. Do not put it in GitHub or frontend code.

## Cache durations

- Recent catalogue: 24 hours (daily refresh).
- MAL API responses: 24 hours.
- Anime detail pages, taxonomy and genre pages: 30 days.
- Browser anime details: 30 days.
- Browser recent catalogue: 24 hours.
