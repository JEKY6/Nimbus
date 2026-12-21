import worker from '../src/index.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const env = { ASSETS: { fetch: async () => new Response('asset') } };
let response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/health'), env);
assert.equal(response.status, 200);
let payload = await response.json();
assert.equal(payload.ok, true);
assert.equal(payload.version, 53);
assert.match(payload.recommendationProvider, /content-based recent catalogue/i);
assert.match(payload.metadataProvider, /MyAnimeList/i);

response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=bad%20name&status=completed&offset=0'), env);
assert.equal(response.status, 400);
payload = await response.json();
assert.match(payload.message, /username/i);
response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=JEKY06&status=watching&offset=0'), env);
assert.equal(response.status, 400);
response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/anilist', { method: 'POST' }), env);
assert.equal(response.status, 404);
response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/sprout', { method: 'POST' }), env);
assert.equal(response.status, 404);
response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/users/JEKY06'), env);
assert.equal(response.status, 404);
response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/'), env);
assert.equal(await response.text(), 'asset');

const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'frontend inline JavaScript exists');
new Function(script);
assert.doesNotMatch(html, /AniList|anilist|Sprout|sprout|MAL API Client ID|malClientId|malClientForm/i);
assert.match(html, /MyAnimeList username/i);
assert.match(html, /new-mal-catalogue/);
assert.doesNotMatch(html, /params\.set\('start_date'/);
assert.match(html, /const types=\['genres','explicit_genres','themes','demographics'\]/);
assert.match(html, /Number\(payload\?\.version\) !== 53/);
assert.match(html, /mal\?\.status \|\| ''/);
assert.match(readme, /MAL upcoming titles without a confirmed start date/i);
assert.match(html, /not yet aired\|upcoming/i);
assert.match(html, /rating:item.status==='dropped'\?1/);
assert.match(html, /current, upcoming and recently released MyAnimeList/i);
assert.match(html, /Nimbus 53 is not active yet/);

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
    if (url.hostname === 'jikan.lucashdo.com') {
      if (url.pathname === '/v1/genres/anime') {
        const filter = url.searchParams.get('filter');
        assert.ok(['genres','explicit_genres','themes','demographics'].includes(filter));
        const row = filter === 'themes' ? { malId: 100, name: 'Isekai', type: 'themes', count: 1000 } : { malId: 200 + filter.length, name: filter, type: filter, count: 100 };
        return new Response(JSON.stringify({ data: [row] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      assert.equal(url.pathname, '/v1/anime');
      assert.equal(url.searchParams.get('status'), 'airing');
      return new Response(JSON.stringify({ data: [{ malId: 123, title: 'Recent Example', titleEnglish: 'Recent Example', imageUrl: 'https://cdn.example/recent.jpg', type: 'TV', status:'Not yet aired', score: 8.1, genres: [{malId:1,name:'Action'}], themes: [{malId:100,name:'Isekai'}], aired: {from:null} }], meta: {cached:true} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Unexpected upstream: ${url.href}`);
  };
  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=JEKY06&status=completed&offset=0'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].node.id, 20);
  assert.equal(payload.data[0].list_status.status, 'completed');
  assert.equal(payload.data[0].list_status.score, 9);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime?status=airing&page=1'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].malId, 123);
  assert.equal(response.headers.get('X-Nimbus-Catalog-Source'), 'MyAnimeList public catalogue');
  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/genres/anime?filter=themes'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].name, 'Isekai');
} finally { globalThis.fetch = originalFetch; }

console.log('Nimbus 53 smoke tests passed.');
