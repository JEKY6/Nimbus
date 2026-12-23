# Cloudflare Builds settings — Nimbus Anime 73

- Production branch: `main`
- Root directory: the Nimbus project folder containing `wrangler.jsonc`
- Build command: leave empty
- Deploy command: `npm run deploy`
- The Wrangler config creates the SQLite-backed `NimbusCatalogStore` Durable Object through migration `v1` and enables a one-minute Cron Trigger. No R2 bucket, KV namespace, or dashboard MAL secret is required.
- The public MAL Client ID fallback is included in `src/index.js`.
- Production workers.dev address remains `https://jolly-cloud-642c.lalikjakub613.workers.dev`.
