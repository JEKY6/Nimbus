import worker from '../src/index.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const env = { ASSETS: { fetch: async () => new Response('asset') } };
let response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/health'), env);
assert.equal(response.status, 200);
let payload = await response.json();
assert.equal(payload.ok, true);
assert.equal(payload.version, 51);
assert.equal(payload.recommendationProvider, 'Nimbus trained collaborative autoencoder');

response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=bad%20name&status=completed&offset=0'), env);
assert.equal(response.status, 400);
payload = await response.json();
assert.match(payload.message, /username/i);

response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=JEKY06&status=watching&offset=0'), env);
assert.equal(response.status, 400);

response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/anilist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [] }) }), env);
assert.equal(response.status, 400);

response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/anilist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: Array.from({ length: 51 }, (_, i) => i + 1) }) }), env);
assert.equal(response.status, 400);

response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/sprout', { method: 'POST' }), env);
assert.equal(response.status, 404);

response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/'), env);
assert.equal(await response.text(), 'asset');

// The page's inline JavaScript must parse, and all old Sprout / Client ID UI hooks must be gone.
const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'frontend inline script exists');
new Function(script);
assert.doesNotMatch(html, /Sprout|sprout|MAL API Client ID|malClientId|malClientForm/);
assert.match(html, /MyAnimeList username/);

// Validate the real public MAL proxy response mapping and the AniList forwarder with mocked upstream calls.
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === 'myanimelist.net') {
      assert.equal(url.pathname, '/animelist/JEKY06/load.json');
      assert.equal(url.searchParams.get('status'), '2');
      assert.equal(url.searchParams.get('offset'), '0');
      return new Response(JSON.stringify([{ anime_id: 20, anime_title: 'Example Anime', score: 9, anime_image_path: 'https://cdn.example/cover.jpg', anime_media_type_string: 'TV' }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.hostname === 'graphql.anilist.co') {
      assert.equal(init.method, 'POST');
      const body = JSON.parse(init.body);
      assert.deepEqual(body.variables.ids, [20]);
      return new Response(JSON.stringify({ data: { Page: { media: [{ idMal: 20, title: { english: 'Example Anime', romaji: 'Example Anime' } }] } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Unexpected upstream: ${url.href}`);
  };

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=JEKY06&status=completed&offset=0'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].node.id, 20);
  assert.equal(payload.data[0].list_status.status, 'completed');
  assert.equal(payload.data[0].list_status.score, 9);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/anilist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [20] }) }), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data.Page.media[0].idMal, 20);
} finally {
  globalThis.fetch = originalFetch;
}

console.log('Nimbus 51 smoke tests passed.');
