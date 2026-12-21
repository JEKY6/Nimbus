# Nimbus Discovery

Cloudflare Pages project. Static frontend is in `public/`; the API endpoint is in `functions/api/list.js`.

## Deploy

In Cloudflare Pages, set the build command to empty (no build required) and the build output directory to `public`.

Alternatively, from the project root run:

```bash
npx wrangler pages deploy public --project-name nimbus-discovery
```

Use the exact existing Cloudflare Pages project slug if it differs from `nimbus-discovery`.

## Required setting

Add `MAL_CLIENT_ID` as a Cloudflare Pages environment variable (Production, and Preview if needed). It must be a MyAnimeList API Client ID.

This is a Pages project; do not use `npx wrangler deploy` (Worker deploy).
