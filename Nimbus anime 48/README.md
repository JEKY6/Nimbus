# Nimbus Anime 48

Complete source repository for Nimbus Anime, deployed as one full-stack Cloudflare Worker.

## Repository contents

- `site/index.html` — complete Nimbus Anime frontend.
- `src/index.js` — Worker API: official MyAnimeList proxy, Sprout recommendation proxy, trailer lookup, health endpoint, and static-asset serving.
- `wrangler.jsonc` — Worker name, entry point, compatibility date, and static-assets binding.
- `package.json` — Wrangler dependency and project check/deploy scripts.
- `tests/smoke.mjs` — local route and integration-shape smoke tests using mocked upstream responses.

## Upload to GitHub

Create a repository for Nimbus Anime and upload the **contents of this folder** to the repository root. Do not upload the ZIP as a single file. The root of the GitHub repository must contain `wrangler.jsonc`, `package.json`, `src/`, `site/`, and `tests/`.

## Cloudflare Workers Builds settings

Connect the existing Cloudflare Worker `jolly-cloud-642c` to this GitHub repository. Do not create a second Worker.

Set the Workers Builds values as follows:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Root directory | `/` (repository root) |
| Build command | Leave empty |
| Deploy command | `npx wrangler deploy` |
| Preview command | Leave the Cloudflare default, or disable previews if not needed |

The Worker name in `wrangler.jsonc` is deliberately `jolly-cloud-642c`. It must match the existing Cloudflare Worker name or the deployment will fail.

## How deployment works

Cloudflare Workers Builds installs the project dependencies and runs Wrangler when a commit is pushed to the production branch. Wrangler deploys both `src/index.js` and the `site/` static assets as one Worker. The `ASSETS` binding serves the website, while `/api/*` requests are handled by the Worker script.

Do not use the Cloudflare static-only ZIP uploader for this project. The GitHub-connected Workers Build is the deployment route for this full-stack project.

## Local checks

With Node.js installed, run:

```bash
npm install
npm run check
```

The smoke tests mock external MyAnimeList and Sprout responses. Passing them verifies the local route logic and expected response shapes; it does not prove that the live Sprout service is currently available.

## Runtime endpoints

- `GET /api/health`
- `POST /api/mal`
- `POST /api/sprout`
- `GET /api/mal-videos?id=ANIME_ID`

The browser sends the MAL Client ID to the Nimbus Worker, which uses it only for the official MAL API request. It is not sent to Sprout.
