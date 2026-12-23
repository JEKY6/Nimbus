import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import worker, { NimbusCatalogStore } from '../src/index.js';
import { DatabaseSync } from 'node:sqlite';

const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
const catalogSource = await readFile(new URL('../site/catalog-normalize.js', import.meta.url), 'utf8');
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
const workerSource = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const wranglerConfig = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'frontend inline JavaScript exists');
new Function(script);

// Browser and release configuration.
assert.match(html, /Number\(payload\?\.version\) !== 73/);
assert.match(html, /requestNimbusCatalog/);
assert.match(html, /Building Nimbus database on Cloudflare/);
assert.match(html, /MAL_RECENT_MIN_SCORE=60/);
assert.match(html, /MAL_RECENT_MIN_SCORE=60/);
assert.match(html, /if\(Number\(m\.averageScore\|\|0\)<MAL_RECENT_MIN_SCORE\)/);
assert.match(html, /MAL_PERMANENT_CATALOG_REFRESH_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
assert.match(html, /loadRecentMALCatalog\(\)\.then/);
assert.match(html, /currentBatchIds\.length<50/);
assert.match(html, /persistentCatalog/);
assert.match(html, /tx\.oncomplete=\(\)=>resolve\(true\)/);
assert.match(html, /requestPersistentStorageOnInteraction/);
assert.match(html, /warmRecommendationMetadata/);
assert.match(html, /hydrateCandidateDetailsFromCache/);
assert.match(html, /cacheOnlyFilterRefresh=true/);
assert.match(html, /async function ensureCandidateRelations\(item,\{allowRemote=false\}=\{\}\)/);
assert.match(html, /ensureCandidateRelations\(item,\{allowRemote:true\}\)/, 'relation metadata is warmed in the background');
assert.match(html, /void warmRecommendationMetadata\(results,600\)/, 'filter warm-up can expand far enough to find 50 matches');
assert.match(html, /const needThemes=activeTagFilterCategories\(\)\.length>0/);
assert.match(html, /const needRelations=Boolean\(formatStates\.sequel\|\|formatStates\.multiseason\|\|formatStates\.unwatchedsequel\)/);
assert.match(html, /_malPageMetadataRetryAt:transient\?Date\.now\(\)\+30000:Math\.max\(Date\.now\(\)\+24\*60\*60\*1000,pageScrapePausedUntil\)/, 'transient hidden-tab timeouts retry quickly; persistent MAL errors retain a longer cooldown');
assert.match(html, /const pagePaused=Boolean\(includeThemes&&Date\.now\(\)<=pageScrapePausedUntil&&\(!tagAttempted\|\|retryTagMetadata\)\)/, 'global MAL page pause must not trigger repeated requests');
const loadFunction = html.match(/async function load\(user,isRefresh=false\)\{([\s\S]*?)\n\}\n\nfunction matchesSelectedCategories/)?.[1] || '';
assert.ok(loadFunction.indexOf('void warmRecommendationMetadata(results,120)') >= 0, 'candidate warm-up starts as soon as recommendations are ranked');
assert.ok(loadFunction.indexOf('void warmRecommendationMetadata(results,120)') < loadFunction.indexOf('await scheduleVisibleBatchFill(isRefresh)'), 'warm-up starts concurrently with the first 50-result fill');
assert.match(html, /mal-relations:/);
assert.match(html, /hasRequiredCandidateMetadata\(item\)&&!item\?\._noMetadata/);
assert.doesNotMatch(html, /slice\(0,300\)/, 'all up-to-1500 recent titles must remain available to filters');
assert.match(html, /Core MAL details are stored independently from optional Themes\/Demographics/i);
assert.match(html, /parseMALPageMetadata/);
assert.match(html, /new-mal-catalogue/);
const localFilterFn = html.match(/async function loadFilterMatchedMALCandidates\(\)\{([\s\S]*?)\n\}/)?.[1] || '';
assert.match(localFilterFn, /Remote taxonomy scans are deliberately disabled/);
assert.doesNotMatch(localFilterFn, /requestMALCatalog|fetch\(/, 'filter refresh must not make MAL network requests');
assert.match(html, /\/api\/mal-page\//);
assert.doesNotMatch(html, /jikan\.lucashdo|Jikan Edge|AniList|Sprout/i);
assert.match(html, /fetch\(`\/api\/trailer\//, 'the player loads trailers through the dedicated Worker route');
assert.match(html, /showTrailerSearchFallback/, 'a YouTube search fallback remains available when no embeddable trailer exists');
assert.doesNotMatch(html, /MAL API Client ID|malClientId|malClientForm/i);
assert.match(readme, /official MyAnimeList API v2/i);
assert.match(readme, /MAL_CLIENT_ID/);
assert.match(readme, /Cloudflare Cron/i);
assert.match(readme, /MAL mean \*\*6\.0 or higher\*\*/i);
assert.match(readme, /only unseen anime rated 6\.0 or higher/i);
assert.match(readme, /Trailer lookup first checks MyAnimeList and uses Tenrai only as a trailer fallback/i);
assert.match(readme, /Tenrai is not used for catalogue, profile, filtering or recommendation data/i);
assert.match(html, /const MAL_CACHE_TTL_MS = Number.MAX_SAFE_INTEGER/);
assert.match(html, /const MAL_CATALOG_TTL_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
assert.match(workerSource, /MAL_RECENT_CATALOG_TTL = 2332800/);
assert.match(workerSource, /mean >= 6 && releasedAt > 0 && releasedAt <= now/);
assert.match(workerSource, /MAL_ANIME_PAGE_TTL = 2592000/);
assert.match(workerSource, /function parseMALVideoPage/);
assert.match(workerSource, /TENRAI_API_ORIGIN = 'https:\/\/api\.tenrai\.org\/v1'/);
assert.match(workerSource, /async function handleAnimeTrailers/);
assert.match(workerSource, /requestJson\(\`\/anime\/\$\{id\}\/full\`\)/, 'Tenrai full-record trailer fallback is tried when video collection is empty or fails');
assert.equal(packageJson.version, '73.0.0');
assert.equal(wranglerConfig.name, 'jolly-cloud-642c', 'deploy to the existing workers.dev hostname');
assert.equal(wranglerConfig.vars, undefined, 'the built-in public Client ID fallback must not require dashboard vars');
assert.match(workerSource, /BUILT_IN_MAL_CLIENT_ID = '10c609b1753f0054bf6892bac79c864b'/, 'the public MAL Client ID is embedded in the Worker source');
assert.match(workerSource, /export class NimbusCatalogStore/);
assert.match(workerSource, /ranking_type: 'favorite'/);
assert.match(workerSource, /mean < 6/);
assert.match(workerSource, /async scheduled\(controller, env, ctx\)/);
assert.deepEqual(wranglerConfig.triggers.crons, ['* * * * *']);
assert.equal(wranglerConfig.durable_objects.bindings[0].class_name, 'NimbusCatalogStore');
assert.equal(wranglerConfig.migrations[0].new_sqlite_classes[0], 'NimbusCatalogStore');
assert.match(workerSource, /franchiseMatch = path\.match/, 'Worker exposes complete MAL franchise relation graphs');
assert.match(html, /async function fetchMALAnimeFranchise/, 'the browser loads and caches franchise graph data');
assert.match(html, /familyIds/, 'hidden preferences store related franchise IDs');
// Hamburger diagnostics must display actual data from IndexedDB, Cloudflare and the trained model.
for (const id of ['diagnosticsPanel','refreshDiagnostics','diagLocalCatalog','diagCloudCatalog','diagMalDetails','diagMalRelations','diagModelState','diagModelPicks','diagLastSync','diagStorage','diagTasks','diagFoot']) assert.match(html,new RegExp(`id=\"${id}\"`),`diagnostics panel is missing ${id}`);
assert.match(html, /async function readNimbusCacheDiagnostics\(\)/, 'cache counts are read from IndexedDB');
assert.match(html, /tx\.objectStore\(name\)\.count\(\)/, 'local diagnostic counts are actual object-store counts');
assert.match(html, /requestNimbusCatalog\('\/status'/, 'Cloudflare catalogue status is read from the Worker');
assert.match(html, /nimbusModelDiagnostics=\{state:'ready',itemCount:Number\(config\?\.num_items\)/, 'neural model coverage comes from the model config');
assert.match(html, /navigator\.storage\.estimate/, 'browser storage usage is reported when supported');
assert.match(html, /void refreshNimbusDiagnostics\(\)/, 'diagnostics refresh automatically when the hamburger menu opens');

// Normalizer exports and official MAL API v2 object shapes.
await import('../site/catalog-normalize.js');
const catalog = globalThis.NimbusCatalog;
assert.equal(catalog.malDateYear({ start_date: '2026-10-04' }), 2026);
const official = catalog.normalizeMALAnime({
  id: 777,
  title: 'Official MAL Title',
  alternative_titles: { en: 'English Title', ja: 'Japanese Title' },
  main_picture: { large: 'https://cdn.example/777.jpg' },
  media_type: 'tv',
  start_date: '2026-10-01',
  mean: 8.25,
  genres: [{ id: 1, name: 'Action' }, { id: 10, name: 'Fantasy' }],
  studios: [{ id: 1, name: 'Studio Example' }],
  num_episodes: 12,
  status: 'finished_airing'
});
assert.equal(official.idMal, 777);
assert.equal(official.title.english, 'English Title');
assert.equal(official.coverImage.large, 'https://cdn.example/777.jpg');
assert.equal(official.format, 'TV');
assert.equal(official.averageScore, 83);
assert.deepEqual(official.genres, ['Action', 'Fantasy']);
assert.equal(official.startDate.year, 2026);
assert.equal(official.mal.status, 'Finished Airing');

const pageMetadata = catalog.parseMALPageMetadata(`
  <div class="spaceit_pad"><span class="dark_text">Genres:</span> <a>Action</a><a>Fantasy</a></div>
  <div class="spaceit_pad"><span class="dark_text">Themes:</span> <a>Isekai</a><a>Reincarnation</a></div>
  <div class="spaceit_pad"><span class="dark_text">Demographics:</span> <a>Shounen</a></div>
`);
assert.equal(pageMetadata._malPageMetadataLoaded, true);
assert.deepEqual(pageMetadata.genres, ['Action', 'Fantasy']);
assert.deepEqual(pageMetadata.themes, ['Isekai', 'Reincarnation']);
assert.deepEqual(pageMetadata.demographics, ['Shounen']);
const officialDetail = catalog.normalizeMALAnime({
  id: 778, title: 'Detail', media_type: 'tv', mean: 8,
  genres: [{ id: 1, name: 'Action' }], ...pageMetadata,
  _malPageMetadataLoaded: true
}, { isDetail: true });
assert.equal(officialDetail._detailsLoaded, true);
const apiOnlyDetail = catalog.normalizeMALAnime({ id: 7799, title: 'API-only detail', media_type: 'tv', genres: [{ id: 1, name: 'Action' }] }, { isDetail: true });
assert.equal(apiOnlyDetail._detailsLoaded, true, 'official API genres are sufficient for a usable card when the optional MAL page is unavailable');
assert.equal(catalog.matchesSelectedCategories(officialDetail, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'include' }), true);
assert.equal(catalog.matchesSelectedCategories(officialDetail, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), false);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, _serverExcludedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), false);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, tags: [], _serverResolvedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'include' }), false);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, tags: [], _serverResolvedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), true);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, tags: [], _serverExcludedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), false);

const relations = catalog.malRelations({ related_anime: [
  { relation_type: 'prequel', node: { id: 700, title: 'First Season', media_type: 'tv' } },
  { relation_type: 'sequel', node: { id: 779, title: 'Second Season', media_type: 'tv' } }
] });
assert.deepEqual(relations, [
  { relation: 'prequel', malId: 700, type: 'anime', title: 'First Season' },
  { relation: 'sequel', malId: 779, type: 'anime', title: 'Second Season' }
]);
assert.equal(catalog.relationFormatMatches({ format: 'TV', relations }).hasMultiSeasonRelation, true);
const multiSeason = catalog.normalizeMALAnime({ id: 779, title: 'Second', media_type: 'tv', related_anime: [
  { relation_type: 'prequel', node: { id: 700, title: 'First', media_type: 'tv' } }
] }, { isDetail: true });
assert.equal(catalog.formatMatches({ ...multiSeason, relations }, { tv: true, multiseason: true }, [], []), true);
assert.equal(catalog.formatMatches({ format: 'TV' }, { tv: true }, [], []), true, 'TV Series is enabled when its filter is checked');
assert.equal(catalog.formatMatches({ format: 'TV' }, { tv: false }, [], []), false, 'TV Series is excluded when its filter is unchecked');
assert.equal(catalog.formatMatches({ format: 'MOVIE' }, { tv: true }, [], []), false, 'Movies are excluded by default');
assert.equal(catalog.formatMatches({ format: 'OVA' }, { tv: true }, [], []), false, 'OVA/ONA/Specials are excluded by default');
assert.equal(catalog.formatMatches({ format: 'MUSIC' }, { tv: true }, [], []), false, 'Music videos are excluded by default');
assert.ok(html.includes("const DEFAULT_EXCLUDED_CATEGORY_KEYS = ['horror','romance','scifi','sports','mecha','music','bl','gore','idol','band','mechtheme','gag','childcare'];"), 'all requested genres and themes plus existing exclusions are excluded by default');
assert.match(html, /\{key:'tv',label:'TV Series'\}/, 'TV Series is the first format filter');
assert.match(html, /year-pill/, 'release year uses its own pill before genres');
const cardPillRender = html.match(/const genres=document\.createElement\('div'\);genres\.className='genres';([\s\S]*?)const actions=document\.createElement\('div'\)/)?.[1] || '';
assert.ok(cardPillRender.indexOf('yearPill') >= 0 && cardPillRender.indexOf('yearPill') < cardPillRender.indexOf('allPills'), 'release year is appended before genre and theme pills');
assert.match(html, /#grid\{align-items:stretch\}/, 'desktop grid rows stretch siblings to equal height');
assert.doesNotMatch(html, /\.card\{[^}]*min-height:/, 'cards do not have a preset minimum height');
assert.match(html, /makeDefaultFormatStates = \(\) => \(\{tv:true,movie:false,extra:false,music:false\}\)/, 'TV Series is enabled and movie/extra/music formats are disabled by default');
assert.match(html, /@media\(max-width:520px\)\{#grid\{align-items:stretch\}\.recommendation-wrap>\.card\{flex:0 0 auto\}\}/, 'mobile card heights remain content-sized');

const taxonomy = catalog.categoryTaxonomyOptions({ key: 'isekai', values: ['Isekai'], kind: 'tag' }, [
  { id: 62, malId: 62, name: 'Isekai', type: 'genres' }
]);
assert.deepEqual(taxonomy, [{ id: 62, value: 'Isekai', kind: 'tag' }]);

// Mock upstream requests so the Worker tests do not depend on network availability.
const originalFetch = globalThis.fetch;
const apiCalls = [];
const upstreamCacheTTLs = [];
try {
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (init.cf?.cacheTtl) upstreamCacheTTLs.push(init.cf.cacheTtl);
    if (url.hostname === 'myanimelist.net') {
      if (url.pathname === '/animelist/JEKY06/load.json') {
        return new Response(JSON.stringify([{ anime_id: 20, anime_title: 'Profile Anime', score: 9, anime_image_path: 'https://cdn.example/20.jpg', anime_media_type_string: 'TV' }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.pathname === '/anime.php') {
        return new Response('<a href="/anime/genre/1/Action">Action</a><a href="/anime/genre/62/Isekai">Isekai</a>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname === '/anime/genre/62/Isekai') {
        return new Response('<a href="/anime/1234/Recent_Isekai"><img data-src="https://cdn.example/1234.jpg" /></a><a href="/anime/1234/Recent_Isekai">Recent Isekai</a>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname === '/anime/999') {
        return new Response('<div><span class="dark_text">Genres:</span> <a>Action</a></div><div><span class="dark_text">Themes:</span> <a>Isekai</a></div><div><span class="dark_text">Demographics:</span> <a>Shounen</a></div>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname === '/anime/9901/video') {
        return new Response('<iframe title="Official Trailer" src="https://www.youtube.com/embed/abcdefghijk"></iframe>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname === '/anime/9902/video') {
        return new Response('<html><body>No video listed</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      throw new Error(`Unexpected MAL website request: ${url.href}`);
    }
    if (url.hostname === 'api.tenrai.org') {
      assert.equal(url.pathname, '/v1/anime/9902/videos');
      return new Response(JSON.stringify({ data: { promo: [{ title: 'Tenrai official promo', trailer: { youtube_id: 'zyxwvutsrqp', url: 'https://www.youtube.com/watch?v=zyxwvutsrqp', embeddable: false, images: { maximum_image_url: 'https://img.example/trailer.jpg' } } }] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.hostname === 'api.myanimelist.net') {
      apiCalls.push({ url, headers: new Headers(init.headers || {}) });
      if (url.pathname === '/v2/anime/999') {
        return new Response(JSON.stringify({ id: 999, title: 'Test API Anime', media_type: 'tv', mean: 8.1,
          genres: [{ id: 1, name: 'Action' }], related_anime: [
            { relation_type: 'prequel', node: { id: 998, title: 'Earlier Season', media_type: 'tv' } }
          ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      const franchiseGraph = {
        9900: { id: 9900, title: 'Franchise Root', related_anime: [
          { relation_type: 'prequel', node: { id: 9899, title: 'Prequel' } },
          { relation_type: 'side story', node: { id: 9901, title: 'Side Story' } }
        ] },
        9899: { id: 9899, title: 'Prequel', related_anime: [
          { relation_type: 'sequel', node: { id: 9900, title: 'Franchise Root' } },
          { relation_type: 'alternative version', node: { id: 9902, title: 'Alternative Version' } }
        ] },
        9901: { id: 9901, title: 'Side Story', related_anime: [] },
        9902: { id: 9902, title: 'Alternative Version', related_anime: [
          { relation_type: 'spin-off', node: { id: 9903, title: 'Spin-off' } }
        ] },
        9903: { id: 9903, title: 'Spin-off', related_anime: [] }
      };
      if (franchiseGraph[Number(url.pathname.split('/').at(-1))] && /^\/v2\/anime\/(?:9899|990[0-3])$/.test(url.pathname)) {
        const id = Number(url.pathname.split('/').at(-1));
        return new Response(JSON.stringify(franchiseGraph[id]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (/^\/v2\/anime\/season\//.test(url.pathname)) {
        const isCurrent = url.pathname.endsWith('/fall') && url.pathname.includes('2026');
        const data = isCurrent ? [
          { node: { id: 555, title: 'Recent MAL Anime', media_type: 'tv', start_date: '2026-10-01', mean: 7.4, main_picture: { large: 'https://cdn.example/555.jpg' }, genres: [{ id: 1, name: 'Action' }] } },
          { node: { id: 556, title: 'Below MAL Score', media_type: 'tv', start_date: '2026-10-02', mean: 5.9 } },
          { node: { id: 557, title: 'Future Release', media_type: 'tv', start_date: '2027-01-02', mean: 8.5 } },
          { node: { id: 554, title: 'Older Qualified Anime', media_type: 'tv', start_date: '2026-09-01', mean: 8.4 } }
        ] : [];
        return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.pathname === '/v2/anime/ranking') {
        return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error(`Unexpected official MAL API request: ${url.href}`);
    }
    throw new Error(`Unexpected upstream: ${url.href}`);
  };

  const env = { MAL_CLIENT_ID: 'test-client-id', ASSETS: { fetch: async () => new Response('asset') } };
  let response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/health'), env);
  assert.equal(response.status, 200);
  let payload = await response.json();
  assert.equal(payload.version, 73);
  assert.equal(payload.malApiConfigured, true);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=JEKY06&status=completed&offset=0'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].node.id, 20);
  assert.equal(payload.data[0].list_status.status, 'completed');

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/taxonomy'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.ok(payload.data.some(item => item.id === 62 && item.name === 'Isekai'));

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/genre/62?name=Isekai&page=1'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].id, 1234);
  assert.equal(payload.data[0].title, 'Recent Isekai');

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-page/999'), env);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Themes:/);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/trailer/9901'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.source, 'MyAnimeList');
  assert.equal(payload.promos[0].videoUrl, 'https://www.youtube.com/watch?v=abcdefghijk');

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/trailer/9902'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.source, 'Tenrai fallback');
  assert.equal(payload.promos[0].embeddable, false);
  assert.equal(payload.promos[0].videoUrl, 'https://www.youtube.com/watch?v=zyxwvutsrqp');

  // The Tenrai main trailer is also supported as a fallback if /videos has no promo rows.
  assert.match(workerSource, /\/anime\/\$\{id\}\/full/);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime/999/relations'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.deepEqual(payload.relations, [{ relation: 'prequel', malId: 998, type: 'anime', title: 'Earlier Season' }]);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime/9900/franchise'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.complete, true, 'the franchise walker must report a complete graph');
  assert.deepEqual(payload.ids, [9900, 9899, 9901, 9902, 9903], 'all linked seasons, side stories, alternate versions and spin-offs are included recursively');
  assert.equal(payload.count, 5);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/recent?limit=1500'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.deepEqual(payload.data.map(item => item.id), [555, 554], 'the catalogue is sorted by actual release date, newest first');
  assert.equal(payload.data.length, 2, 'only released anime with MAL mean >= 6 are returned');
  assert.equal(payload.meta.requested, 1500);
  assert.equal(payload.meta.minimumMean, 6);
  assert.equal(payload.meta.onlyReleased, true);
  assert.equal(payload.meta.orderedBy, 'start_date_desc');
  assert.ok(payload.data.every(item => Number(item.mean) >= 6), 'the Worker removes anime below 6 before the browser receives the catalogue');
  assert.ok(payload.meta.seasonsScanned.length >= 24);
  assert.ok(apiCalls.length >= 20, 'recent catalogue uses MAL seasonal/ranking endpoints');
  assert.ok(apiCalls.filter(call => /^\/v2\/anime\/season\//.test(call.url.pathname)).every(call => call.url.searchParams.get('limit') === '500'), 'season scans request MAL max-page slices');
  assert.ok(apiCalls.every(call => call.headers.get('X-MAL-CLIENT-ID') === 'test-client-id'), 'API client ID is only attached server-side');
  assert.ok(upstreamCacheTTLs.includes(86400), 'MAL season/ranking feed requests cache for 24 hours');
  assert.match(response.headers.get('Cache-Control') || '', /max-age=2332800/);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime/999'), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control') || '', /max-age=2592000/);
  assert.ok(upstreamCacheTTLs.includes(2592000), 'stable MAL anime detail records cache for 30 days');

  // A fresh Cloudflare deployment may have no dashboard secret. The built-in fallback must still work.
  const noSecret = {};
  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime/999'), noSecret);
  assert.equal(response.status, 200);
  assert.equal(apiCalls.at(-1).headers.get('X-MAL-CLIENT-ID'), '10c609b1753f0054bf6892bac79c864b');
  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/health'), noSecret);
  payload = await response.json();
  assert.equal(payload.malApiConfigured, true, 'health must recognize the built-in fallback without a dashboard secret');
} finally {
  globalThis.fetch = originalFetch;
}

// Durable Object catalogue bootstrap: only mapped MAL IDs with mean >= 6 are persisted.
{
  const database = new DatabaseSync(':memory:');
  const sql = {
    exec(query, ...bindings) {
      const statement = database.prepare(query);
      if (/^\s*SELECT\b/i.test(query)) return { toArray: () => statement.all(...bindings) };
      return statement.run(...bindings);
    }
  };
  const ctx = { storage: { sql } };
  const env = {
    ASSETS: {
      async fetch() {
        return new Response(JSON.stringify({ index_to_mal_id: [101, 102, 103, 103, null] }), { status: 200 });
      }
    }
  };
  const savedFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(input);
      assert.equal(url.hostname, 'api.myanimelist.net');
      assert.equal(new Headers(init.headers).get('X-MAL-CLIENT-ID'), '10c609b1753f0054bf6892bac79c864b');
      if (url.pathname === '/v2/anime/ranking' && url.searchParams.get('ranking_type') === 'favorite') {
        assert.equal(url.searchParams.get('limit'), '500');
        return new Response(JSON.stringify({ data: [
          { node: { id: 101, title: 'Qualified Anime', mean: 8.2, media_type: 'tv', start_date: '2020-01-01', genres: [{ id: 1, name: 'Action' }] } },
          { node: { id: 102, title: 'Below Minimum', mean: 5.99, media_type: 'tv', start_date: '2020-01-01', genres: [] } },
          { node: { id: 103, title: 'Unscored', mean: null, media_type: 'tv', genres: [] } },
          { node: { id: 999, title: 'Not In Nimbus Mapping', mean: 9.1, media_type: 'tv', genres: [] } }
        ], paging: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (/^\/v2\/anime\/season\//.test(url.pathname) || (url.pathname === '/v2/anime/ranking' && ['upcoming', 'airing'].includes(url.searchParams.get('ranking_type')))) {
        return new Response(JSON.stringify({ data: [
          { node: { id: 101, title: 'Changed Existing Score', mean: 9.9, media_type: 'tv', start_date: '2020-01-01', genres: [] } },
          { node: { id: 104, title: 'New Monthly Anime', mean: 7.3, media_type: 'tv', start_date: '2026-11-01', genres: [{ id: 1, name: 'Action' }] } },
          { node: { id: 105, title: 'New Low Score', mean: 5.8, media_type: 'tv', start_date: '2026-11-02', genres: [] } },
          { node: { id: 106, title: 'Future Anime', mean: 8.0, media_type: 'tv', start_date: '2027-01-01', genres: [] } }
        ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error(`Unexpected catalogue API request: ${url.href}`);
    };
    const store = new NimbusCatalogStore(ctx, env);
    let response = await store.fetch(new Request('https://catalog.internal/tick', { method: 'POST' }));
    let status = await response.json();
    assert.equal(status.seedStatus, 'initial_recent');
    assert.equal(status.targetCount, 3);
    assert.equal(status.catalogCount, 1, 'only a model-mapped record with MAL mean >= 6 is inserted');
    assert.equal(status.ready, false, 'the database is not marked ready until the initial recent-release pass completes');
    response = await store.fetch(new Request('https://catalog.internal/catalog'));
    assert.equal(response.status, 202, 'a partial catalogue is never presented as complete');
    response = await store.fetch(new Request('https://catalog.internal/tick', { method: 'POST' }));
    status = await response.json();
    assert.equal(status.seedStatus, 'ready', 'the initial recent-title pass completes before the catalogue is published');
    assert.equal(status.catalogCount, 2, 'monthly import adds only one new score-qualified title');
    response = await store.fetch(new Request('https://catalog.internal/catalog?limit=10'));
    assert.equal(response.status, 200);
    const snapshot = await response.json();
    assert.equal(snapshot.data.length, 2);
    assert.deepEqual(snapshot.data.map(item => item.id).sort((a,b)=>a-b), [101,104]);
    assert.equal(snapshot.data.find(item => item.id === 101).title, 'Qualified Anime', 'existing anime are never replaced when their score changes');
    assert.equal(snapshot.data.find(item => item.id === 104).title, 'New Monthly Anime');
    assert.equal(snapshot.meta.minimumMean, 6);
  } finally {
    globalThis.fetch = savedFetch;
    database.close();
  }
}

// Public catalogue status is served from the durable store; Cron invokes the same global instance.
{
  let tickCalled = false;
  const fakeNamespace = {
    idFromName(name) { assert.equal(name, 'global-anime-catalog'); return 'global'; },
    get(id) {
      assert.equal(id, 'global');
      return { async fetch(input) {
        const url = new URL(input);
        if (url.pathname === '/status') return new Response(JSON.stringify({ ready: true, catalogCount: 123, minimumMean: 6 }));
        if (url.pathname === '/tick') { tickCalled = true; return new Response('ok'); }
        return new Response('not found', { status: 404 });
      } };
    }
  };
  const env = { NIMBUS_CATALOG: fakeNamespace };
  const response = await worker.fetch(new Request('https://nimbus.workers.dev/api/catalog/status'), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).catalogCount, 123);
  let pending;
  await worker.scheduled({}, env, { waitUntil(promise) { pending = promise; } });
  await pending;
  assert.equal(tickCalled, true);
}


// Hybrid scorer: trained model + content bridge for titles outside the 6,000-title catalogue.
{
  const html = fs.readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  for (const needle of ['npDetail', 'pageScrapePausedUntil', 'scanTotal', 'backgroundSafeWait', 'nimbus-background-work', 'nimbusProgress', 'readWithProgress', "NP.update('fill'", "NP.update('catalog'", '/model/bridge.bin', 'extendModel', 'hybridNew', 'new-mal-hybrid', 'fromNimbusAnime']) assert.ok(html.includes(needle), `index.html is missing ${needle}`);
  assert.match(html, /function settleBackgroundWait/,'a main-thread fallback must settle waits if Safari suspends the timer Worker');
  assert.match(html, /timerWorker\.onerror=\(\)=>\{timerWorker=null;settleAllBackgroundWaits\(\);\}/,'timer Worker failures must not leave work promises pending');
  assert.match(html, /requestNimbusResume\('visibilitychange'\)/,'background tasks must resume when the Safari tab becomes visible');
  assert.match(html, /window\.addEventListener\('pageshow'/,'back-forward-cache restores must wake pending work');
  assert.match(html, /window\.addEventListener\('online'/,'a restored network connection must restart interrupted work');
  assert.match(html, /_malPageMetadataTransient:transient/,'background-tab timeouts must remain retryable rather than being cached as missing for a day');
  assert.match(html, /candidateWarmupRestartRequested=true/,'a paused warm-up must restart after returning to the page');
  assert.match(html, /warmedRecommendationIds\.add\(id\)/,'only successfully prepared candidates should count as warmed');
  const timerRegion = html.match(/let timerWorker=null,timerSeq=0;const timerWaiters=new Map\(\);[\s\S]*?(?=\n\/\/ Web Locks)/)?.[0];
  assert.ok(timerRegion,'the background timer fallback block exists');
  const makeWait = new Function('Worker','URL','Blob','setTimeout','clearTimeout', `${timerRegion}; return backgroundSafeWait;`);
  class SuspendedWorker { postMessage() {} }
  const fallbackWait = makeWait(SuspendedWorker, { createObjectURL: () => 'blob:test' }, Blob, setTimeout, clearTimeout);
  const fallbackResult = await Promise.race([fallbackWait(0).then(() => 'settled'), new Promise(resolve => setTimeout(() => resolve('stuck'), 1000))]);
  assert.equal(fallbackResult,'settled','the main-thread fallback must resolve a wait even when the Worker never responds');

  const dir = new URL('../site/model/', import.meta.url);
  const J = (f) => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
  const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const inf = await import(new URL('inference.js', dir));
  const algo = await import(new URL('nimbus-algo.js', dir));
  const model = inf.loadModel(ab(fs.readFileSync(new URL('nimbus-model.bin', dir))), J('model-config.json'), J('anime-mapping.json'));
  const bridge = algo.loadBridge(ab(fs.readFileSync(new URL('bridge.bin', dir))), J('bridge-config.json'));
  const fresh = [900001, 900002, 900003].map((id, i) => ({ idMal: id, format: ['TV', 'MOVIE', 'ONA'][i], averageScore: 70 + i, genres: [{ name: 'Action' }, { name: 'Comedy' }], mal: { studios: [{ name: 'Madhouse' }], numEpisodes: 12 } }));
  const extended = algo.extendModel(model, bridge, [...fresh, { idMal: 20, format: 'TV', genres: [] }].map(algo.fromNimbusAnime));
  assert.equal(extended.added, 3, 'only titles outside the trained catalogue may be added');
  assert.equal(extended.K, model.K + 3);
  const out = inf.predict(extended, [{ id: 20, rating: 9 }, { id: 1735, rating: 8 }]);
  const added = out.filter((o) => o.id >= 900001);
  assert.equal(added.length, 3);
  for (const o of added) assert.ok(Number.isFinite(o.watched) && o.watched > 0 && o.watched < 1 && o.rating >= 1 && o.rating <= 10);
  assert.ok(!out.some((o) => o.id === null), 'null mapping slots must not be returned');
}

console.log('Nimbus 73 smoke tests passed.');
