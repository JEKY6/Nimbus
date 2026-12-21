# Nimbus Anime 49

Complete full-stack Nimbus Anime project for the Cloudflare Worker `nimbus`.

Worker URL: `https://nimbus.lalikjakub613.workers.dev`

## Repository structure

- `site/index.html` — Nimbus Anime frontend.
- `src/index.js` — Cloudflare Worker API (MAL proxy, Sprout recommendation proxy, trailer lookup, health endpoint).
- `wrangler.jsonc` — Worker identity, entry point, compatibility date and static assets binding.
- `package.json` — Wrangler dependency and deployment/check scripts.
- `tests/smoke.mjs` — local mocked smoke tests.

## GitHub repository root

Upload the **contents** of this folder to the repository root. The root must directly contain `wrangler.jsonc`, `package.json`, `src/`, `site/`, and `tests/`. Do not upload the ZIP as one file and do not leave these files inside an extra nested folder.

## Cloudflare Workers Builds

Connect this GitHub repository to the existing Worker named `nimbus`.

- Production branch: `main`
- Root directory: `.` (repository root containing `wrangler.jsonc`)
- Build command: leave empty
- Deploy command: `npx wrangler deploy --config ./wrangler.jsonc`
- Preview command: leave default or disable preview builds

The explicit `--config` option ensures Wrangler loads this project's Worker config rather than attempting automatic static-site detection. The `assets.directory` in `wrangler.jsonc` is `./site`.

## Local checks

```bash
npm install
npm run check
```

Tests use mocked MAL and Sprout upstream responses. Passing them does not prove that the live Sprout endpoint is currently available.
