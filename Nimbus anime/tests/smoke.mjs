import worker from '../src/index.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const env = { ASSETS: { fetch: async () => new Response('asset') } };
let response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/health'), env);
assert.equal(response.status, 200);
let payload = await response.json();
assert.equal(payload.ok, true);
assert.equal(payload.version, 56);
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
const catalogModule = await import('../site/catalog-normalize.js');
const catalog = globalThis.NimbusCatalog;
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'frontend inline JavaScript exists');
new Function(script);
assert.doesNotMatch(html, /AniList|anilist|Sprout|sprout|MAL API Client ID|malClientId|malClientForm/i);
assert.match(html, /MyAnimeList username/i);
assert.match(html, /new-mal-catalogue/);
assert.match(html, /order_by:'score',sort:'desc',page:String\(page\)/, 'genre filters should shortlist MAL matches across the catalogue');
assert.doesNotMatch(html, /nimbusTrainedIds\.has\(Number\(detail\.idMal\)\)/, 'MAL filter matches must not discard titles already present in the trained model');
assert.match(html, /_serverMatchedCategories/, 'server-side filter matches must be retained for local filtering');

assert.match(html, /allowPreviouslyShownOnFilterRefresh=true/, 'changing filters should allow previously shown matching recommendations again');
assert.match(html, /filterCatalogKey=''; \/\/ A failed search must be retried/, 'failed filter searches must remain retryable');
assert.match(html, /const batchLimit=hasIncludedCategory\?1:8/, 'genre-filter results should hydrate and display progressively');
assert.match(html, /const pages=\[1,2,3,4,5\]/, 'genre-filter search should load enough matches to fill a batch');
assert.match(html, /\/anime\/\$\{encodeURIComponent\(id\)\}\/relations/, 'season filters should use MAL’s dedicated relations route');
assert.match(html, /Checking MAL details… \${stats.checked.toLocaleString\(\)} checked/, 'filtered candidate progress should be reported');

assert.doesNotMatch(html, /params\.set\('start_date'/);
assert.match(html, /const types=\['genres','explicit_genres','themes','demographics'\]/);
const workerSource = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
assert.match(workerSource, /relations/);
assert.match(workerSource, /allowedCatalogPath/);
assert.deepEqual(catalog.malRelations({relations:[{relation:'Sequel',malId:333,type:'anime',title:'Next Season'}]}), [{relation:'Sequel',malId:333,type:'anime',title:'Next Season'}]);
assert.match(html, /Number\(payload\?\.version\) !== 56/);
assert.match(html, /catalog-normalize\.js/);
assert.match(html, /anime\._detailsLoaded=false; \/\/ Search results are summary-only/);
assert.match(html, /mal\?\.status \|\| ''/);
assert.match(readme, /MAL upcoming titles without a confirmed start date/i);
assert.match(html, /not yet aired\|upcoming/i);
assert.match(html, /rating:item.status==='dropped'\?1/);
assert.match(html, /current, upcoming and recently released MyAnimeList/i);
assert.match(html, /Nimbus 56 is not active yet/);

// jikan-edge returns camelCase detail objects and flat relation rows.
const fullDetail = catalog.normalizeMALAnime({
  malId: 111,
  title: 'Season Two',
  titleEnglish: 'Season Two',
  imageUrl: 'https://cdn.example/111.jpg',
  type: 'TV',
  score: 8.2,
  year: 2026,
  genres: [{ malId: 1, name: 'Action', url: 'https://myanimelist.net/anime/genre/1/Action' }],
  themes: [{ malId: 62, name: 'Isekai', url: 'https://myanimelist.net/anime/genre/62/Isekai' }],
  demographics: [{ malId: 27, name: 'Shounen', url: 'https://myanimelist.net/anime/genre/27/Shounen' }],
  studios: [{ malId: 1, name: 'Studio Example', url: 'https://myanimelist.net/anime/producer/1' }],
  relations: [{ relation: 'Prequel', malId: 100, type: 'anime', title: 'Season One' }]
}, { isDetail: true });
assert.equal(fullDetail._detailsLoaded, true);
assert.equal(fullDetail._relationsLoaded, true);
assert.deepEqual(fullDetail.genres, ['Action']);
assert.deepEqual(fullDetail.tags, ['Isekai']);
assert.equal(catalog.categoryMatches(fullDetail, { values: ['Isekai'] }), true);
assert.equal(catalog.matchesSelectedCategories(fullDetail, [{key:'isekai',values:['Isekai'],kind:'tag'}], {isekai:'include'}), true, 'Isekai include filter must match detail themes');
const serverMatched = { genres: [], tags: [], demographics: [], _serverMatchedCategories: ['isekai'] };
assert.equal(catalog.matchesSelectedCategories(serverMatched, [{key:'isekai',values:['Isekai'],kind:'tag'}], {isekai:'include'}), true, 'server-side MAL genre search should match trained-model results before detail hydration');
assert.equal(catalog.matchesSelectedCategories(serverMatched, [{key:'isekai',values:['Isekai'],kind:'tag'}], {isekai:'exclude'}), true, 'server-match shortcut must never trigger an exclude filter');
assert.deepEqual(catalog.categoryTaxonomyOptions({key:'isekai',values:['Isekai'],kind:'tag'}, [
  {malId:62,name:'Isekai',type:'themes'}, {malId:1,name:'Action',type:'genres'}
]), [{id:62,value:'Isekai',kind:'tag'}], 'Isekai taxonomy must resolve to the MAL theme id');
assert.deepEqual(fullDetail.relations, [{ relation: 'Prequel', malId: 100, type: 'anime', title: 'Season One' }]);
assert.equal(catalog.relationFormatMatches(fullDetail).hasMultiSeasonRelation, true);
assert.equal(catalog.formatMatches(fullDetail, { multiseason: true }, [], []), true);
const firstSeason = catalog.normalizeMALAnime({
  malId: 100, title: 'Season One', type: 'TV', genres: [], themes: [], demographics: [],
  relations: [{relation:'Sequel',malId:111,type:'anime',title:'Season Two'}]
}, {isDetail:true});
assert.equal(catalog.formatMatches(firstSeason, {multiseason:true}, [], []), true, '2+ Seasons filter must include the first season as well as the sequel');
assert.equal(catalog.formatMatches(fullDetail, {}, [], []), false);
assert.equal(catalog.formatMatches(fullDetail, {}, [100], [100]), true);

const summaryRow = catalog.normalizeMALAnime({
  malId: 222, title: 'New Anime', imageUrl: 'https://cdn.example/222.jpg', type: 'TV',
  synopsis: 'Summary only', score: 8, startDate: '2026-10-01'
});
assert.equal(summaryRow._detailsLoaded, false, 'search summaries must fetch full details before filtering');
assert.deepEqual(summaryRow.genres, []);
const incompleteDetail = catalog.normalizeMALAnime({ malId: 223, title: 'Incomplete Detail', type: 'TV', genres: [] }, { isDetail: true });
assert.equal(incompleteDetail._detailsLoaded, false, 'a detail without all taxonomy arrays must not be cached as complete');

const groupedRelations = catalog.malRelations({ relations: [{ relation: 'Prequel', entries: [{ malId: 100, type: 'anime', name: 'Season One' }] }] });
assert.equal(groupedRelations[0].malId, 100, 'legacy grouped Jikan relations remain supported');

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
      if (url.pathname === '/v1/anime/456/relations') {
        return new Response(JSON.stringify({ data: [{ relation: 'Sequel', malId: 457, type: 'anime', title: 'Season Two' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.pathname === '/v1/genres/anime') {
        const filter = url.searchParams.get('filter');
        assert.ok(['genres','explicit_genres','themes','demographics'].includes(filter));
        const row = filter === 'themes' ? { malId: 100, name: 'Isekai', type: 'themes', count: 1000 } : { malId: 200 + filter.length, name: filter, type: filter, count: 100 };
        return new Response(JSON.stringify({ data: [row] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      assert.equal(url.pathname, '/v1/anime');
      assert.ok(['airing', 'upcoming', 'complete'].includes(url.searchParams.get('status')));
      if (url.searchParams.get('status') === 'complete') assert.equal(url.searchParams.get('start_date'), '2024-01-01');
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

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime/456/relations'), env);
  assert.equal(response.status, 200, 'dedicated anime relations route should be proxied');
  payload = await response.json();
  assert.equal(payload.data[0].malId, 457);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime?status=airing&page=1'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].malId, 123);
  assert.equal(response.headers.get('X-Nimbus-Catalog-Source'), 'MyAnimeList public catalogue');
  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime?status=complete&start_date=2024-01-01&order_by=start_date&sort=desc&page=1'), env);
  assert.equal(response.status, 200, 'recent completed catalogue search must accept start_date');
  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/genres/anime?filter=themes'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].name, 'Isekai');
} finally { globalThis.fetch = originalFetch; }

console.log('Nimbus 56 smoke tests passed.');
