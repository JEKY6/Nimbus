# Cloudflare Workers Builds settings for Nimbus Anime 49

The existing Worker has been renamed to `nimbus` and should keep the URL:
`https://nimbus.lalikjakub613.workers.dev`.

Set Workers Builds:

- Production branch: `main`
- Root directory: `.` (the repository root containing `wrangler.jsonc`)
- Build command: leave empty
- Deploy command: `npx wrangler deploy --config ./wrangler.jsonc`
- Preview command: leave default or disable previews

Important: the repository root itself must contain `wrangler.jsonc`, `package.json`, `src/`, `site/`, and `tests/`. Do not upload the parent folder as an extra nested directory. Do not set Root directory to `site/` or `src/`.
