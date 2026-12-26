import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import worker, { NimbusCatalogStore, NimbusListSyncStore } from '../src/index.js';
import '../site/profile-sync.js';
import { DatabaseSync } from 'node:sqlite';

const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
assert.match(html, /const OLDEST_ANIME_YEAR = 2000;/);
assert.match(html, /const MAX_RELEASE_YEAR = 2026;/);
assert.match(html, /id="releaseYear"[^>]*min="2000"[^>]*max="2026"[^>]*value="2000"/);
assert.match(html, /Math\.min\(MAX_RELEASE_YEAR, saved\)/, 'saved release-year settings are clamped to the catalogue range');
assert.match(html, /Number\(value\) <= MAX_RELEASE_YEAR/, 'settings backups accept the newest year');
assert.match(html, /id="minimumScore"[^>]*min="6"[^>]*max="10"[^>]*step="0.1"/);
assert.match(html, /left: calc\(var\(--score-floor\) - var\(--range-thumb-size\) \/ 2\)/, 'the inactive portion is outside the actual slider');
const catalogSource = await readFile(new URL('../site/catalog-normalize.js', import.meta.url), 'utf8');
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
const workerSource = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const wranglerConfig = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'frontend inline JavaScript exists');
new Function(script);

assert.match(html, /function activeTagFilterCategories\(\)/, 'active page-backed theme filters are tracked as one set');
assert.match(html, /function currentCategoryFilterKey\(\)[\s\S]*?activeTagFilterCategories\(\)/, 'the shared category index key covers included and excluded page-backed filters');
assert.match(html, /const active=activeTagFilterCategories\(\)/, 'MAL membership indexing resolves included and excluded theme filters in one reusable index');
assert.match(html, /return active\.every\(category=>resolved\.has\(category\.key\)\)/, 'a candidate is ready only after the shared index resolves every active theme filter');
assert.match(html, /recommendationTier==='fallback'/, 'fallback recommendations remain available after the primary shortlist');
assert.doesNotMatch(html, /#grid\.is-refreshing\{[^}]*pointer-events:none/, 'refreshing the results grid does not disable card buttons');
assert.match(html, /pill\.title=categoryTooltip\(genre\);pill\.dataset\.tooltip=pill\.title/, 'genre and theme chips have explanatory hover text');
assert.match(html, /yearPill\.dataset\.tooltip=yearPill\.title;yearPill\.tabIndex=0/, 'release-year card pill has a keyboard-accessible tooltip');
assert.match(html, /pill\.dataset\.tooltip=pill\.title;pill\.tabIndex=0/, 'genre and format card pills expose hover/focus tooltips');
assert.match(html, /diagnosticTimeout\(readNimbusCacheDiagnostics\(\),6000,'IndexedDB diagnostics'\)/, 'diagnostic collection has bounded IndexedDB waits');

assert.match(html, /if\(document\.hidden\)return;[\s\S]*?candidateWarmupRetryTimer=setTimeout\(/, 'metadata warm-up does not spin retries while Safari has suspended a background tab');
const warmupFunction = html.slice(html.indexOf('async function warmRecommendationMetadata('), html.indexOf('async function load(user', html.indexOf('async function warmRecommendationMetadata(')));
assert.doesNotMatch(warmupFunction, /candidateWarmupAttemptsById=new Map\(\)/, 'retry attempts remain persistent when moving to a retry subset');
assert.match(html, /const retryAt=Math\.min\(\.\.\.retryable\.map\(item=>Math\.max\(Date\.now\(\)\+1000,Number\(item\?\._warmupRetryAt\)\|\|Date\.now\(\)\+60000\)\)\)/, 'metadata retries wait until the earliest due candidate instead of spinning or silently dropping retries');
assert.match(html, /\.finally\(\(\)=>\{if\(timer\)clearTimeout\(timer\);\}\)/, 'diagnostic timeout timers are cleared when requests settle');

assert.match(html, /makeImmediateDiagnosticSnapshot/, 'diagnostics display a copyable local snapshot before remote checks finish');
assert.match(html, /The previous recommendation run was interrupted\. Press Refresh Anime to start it again\./, 'stalled recommendations require an explicit user refresh');
assert.doesNotMatch(html, /setTimeout\(\(\)=>\{if\(!document\.hidden&&!nimbusRunInProgress\)run\(true\);\},120\)/, 'stalled recovery never automatically reruns recommendations');
assert.doesNotMatch(html, /window\.__nimbusRun\(true\)/, 'resume and BFCache handlers never auto-run recommendations');
assert.match(html, /load\(\$\('#user'\)\.value\.trim\(\),isRefresh,runToken\)/, 'run generation tokens prevent old requests from overwriting a resumed page');
assert.match(html, /Cloud catalogue: not checked yet/, 'diagnostic panel always shows a cloud status placeholder');
assert.match(html, /border-top:\s*8px solid #4a5770/, 'release-year callout is a filled marker connected to the range thumb');
assert.doesNotMatch(html, /background:linear-gradient\(to right,var\(--hot\) 0%,var\(--blue\) var\(--year-progress\)/, 'release-year range track has no unexpected gradient');
assert.match(html, /id="drawerTooltip"[^>]*role="tooltip"/);
assert.match(html, /label:'2\+ Seasons',description:'Shows season 1 of a series with a confirmed second TV season/);
assert.match(html, /actions.append\(svetLink,malLink,detailBtn,watchBtn,dismissBtn\)/);
assert.match(html, /class="drawer-section-title"><span[^>]*>Filters<\/span>/, 'Filters heading uses the same section-title style as Plan to Watch');

// Browser and release configuration.
assert.match(html, /requestNimbusCatalog/);
assert.match(html, /NIMBUS_CATALOG_QUOTA_COOLDOWN_KEY/);
assert.match(html, /nimbusNextUtcQuotaReset/);
assert.match(html, /isNimbusDoFreeTierRowLimit/);
assert.match(html, /Cloudflare's daily Durable Object row quota was reached/);
assert.match(html, /recommendationStarted:false/, 'recommendation progress state is tracked across idle gaps');
assert.match(html, /Recommendations ready/, 'the home progress area stays visible and reports a ready state after completion');
assert.match(html, /matching anime ready to explore/, 'completed state reports its result count');
assert.match(html, /margin-bottom:\s*13px/, 'the progress heading has additional spacing above the track');
assert.match(html, /if\(key==='search'\|\|key==='fill'\)this\.recommendationStarted=true/, 'the progress area becomes persistent on the first recommendation task');
assert.match(html, /let batchFillCursor = 0;/, 'candidate fill uses a persistent single-pass cursor');
assert.match(html, /if\(stats.checked===1\|\|stats.checked%48===0\|\|performance\.now\(\)-lastProgressAt>=220\)\{[\s\S]*?await yieldToBrowser\(\);/, 'candidate fill yields to Safari even when no candidates pass the filters');
assert.match(html, /await yieldToBrowser\(\)/, 'recommendation scans give Safari time to process UI interactions');
assert.match(html, /resultsById = new Map\(\)/, 'card rendering uses an ID index instead of rebuilding a full candidate map repeatedly');
assert.doesNotMatch(html, /results\.find\(candidate=>/, 'candidate fill no longer repeatedly scans the entire pool from index zero');

assert.match(html, /if\(!isEligibleCatalogAnime\(m\)\|\|!matchesSelectedCategories\(m\)\|\|!formatMatches\(m\)\|\|!releaseYearMatches\(m\)\|\|!minimumScoreMatches\(m\)\)/, 'all visible recommendations must pass eligibility and every active filter');
assert.match(html, /MAL_PERMANENT_CATALOG_REFRESH_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
assert.match(html, /loadRecentMALCatalog\(\)\.then/);
assert.match(html, /currentBatchIds\.length<visibleRecommendationLimit/);
assert.match(html, /persistentCatalog/);
assert.match(html, /tx\.oncomplete=\(\)=>resolve\(true\)/);
assert.match(html, /requestPersistentStorageOnInteraction/);
assert.match(html, /clearLegacyShownHistory\(user = currentUser\(\)\)/, 'legacy shown-title suppression is removed from user storage');
assert.doesNotMatch(html, /loadShownRecommendations\(|saveShownRecommendations\(|alreadyShown\.has/, 'previously shown titles no longer block refresh results');
assert.match(html, /function hasCoreCandidateMetadata\(item\)/, 'core candidate filtering is based on the saved MAL catalogue');
assert.match(html, /async function ensureCandidateThemes\(item,\{allowRemote=!cacheOnlyFilterRefresh\}=\{\}\)/, 'only theme filters fetch optional page metadata');
assert.match(html, /function restore.*pageshow|window\.addEventListener\('pageshow'/, 'Safari page restoration has an explicit recovery path');
assert.match(html, /warmRecommendationMetadata/);
assert.match(html, /hydrateCandidateDetailsFromCache/);
assert.match(html, /persistentCatalogSnapshot/, 'the permanent catalogue is memoized in memory between refreshes');
assert.match(html, /MAL_MEMORY_CACHE_LIMITS = \{ malAnimeDetails: 350, malCatalog: 800 \}/, 'large detail and relation objects have bounded in-memory LRU caches while IndexedDB stays persistent');
assert.match(html, /malCacheReadPromises/, 'concurrent requests for the same cached MAL record are coalesced');
assert.match(html, /metadata-batch-error/, 'metadata batch errors release their loading flags and remain retryable');
assert.match(html, /Main thread busy for/, 'supported browsers report long main-thread tasks in diagnostics');
assert.match(html, /requestAnimationFrame\(\(\)=>setTimeout\(/, 'candidate scanning yields for an actual paint opportunity when visible');

assert.doesNotMatch(html, /objectStore\('malAnimeDetails'\)\.getAll\(\)/, 'refresh never deserializes the entire heavy MAL detail store');
assert.match(html, /store\.get\(key\)/, 'detail hydration uses bounded ID-keyed IndexedDB reads');
assert.match(html, /items\.slice\(0,RECOMMENDATION_METADATA_WARMUP_BATCH\)/, 'only a small candidate window is hydrated from detail cache');
assert.match(html, /function queueFilterRefresh\(\)/, 'rapid filter taps are debounced into one recommendation refill');
assert.match(html, /existingById=new Map\(\[\.\.\.grid\.querySelectorAll\(/, 'card rendering reuses existing keyed DOM nodes');
assert.match(html, /grid\.insertBefore\(node,current\)/, 'card reconciliation only moves nodes when the desired order changes');
assert.match(html, /\$\('#grid'\)\.classList\.add\('is-refreshing'\)/, 'refresh keeps the previous recommendations visible while recalculating');
assert.match(html, /recoverStalledNimbusRun/, 'Safari restoration detects and recovers a stale in-flight run');
assert.match(html, /stats\.checked%48===0/, 'candidate scan throttles progress writes while still yielding to the browser');
assert.match(workerSource, /origin !== url\.origin/, 'Worker accepts its own active workers.dev origin rather than a stale hard-coded hostname');

assert.match(html, /cacheOnlyFilterRefresh=true/);
assert.match(html, /async function ensureCandidateRelations\(item,\{allowRemote=false\}=\{\}\)/);
assert.match(html, /const key=`\$\{id\}:\$\{allowRemote\?'remote':'cache'\}`/, 'local theme-cache checks cannot swallow remote theme fetches');
assert.match(html, /const key=`\$\{id\}:\$\{remoteAllowed\?'remote':'cache'\}`/, 'local relation-cache checks cannot swallow remote relation fetches');
assert.match(html, /function hasUnresolvedSeasonRelationTypes\(item\)/, 'season warm-up waits until related title types are known');
assert.match(html, /if\(!remoteAllowed&&item\._relationsCacheChecked\)return false/, 'a missing relation cache entry is not queried on every filter scan');
assert.match(html, /item\._themeCacheCheckedForKey===cacheCheckedKey/, 'a missing theme cache entry is not queried on every filter scan');
assert.match(html, /if\(!needsCandidateRelations\(item\)\)return true/, 'both season filters resolve unknown MAL relation media types');
assert.match(html, /ensureCandidateRelations\(item,\{allowRemote:true\}\)/, 'relation metadata is warmed in the background');
assert.match(html, /if\(currentBatchIds.length<visibleRecommendationLimit&&candidateWarmupCursor<candidateWarmupItems.length\)/, 'metadata warm-up expands in bounded slices until 50 matches are found');
assert.match(html, /syncBatchPendingCounters\(batchFillStats\);\s*batchFillRequested=true;\s*if\(!batchFillPromise\)void scheduleVisibleBatchFill\(\);/, 'each completed metadata slice triggers another recommendation pass even on the first load');
assert.match(html, /if\(stats.checked===1\|\|stats.checked%48===0\|\|performance\.now\(\)-lastProgressAt>=220\)\{[\s\S]*?await yieldToBrowser\(\);/, 'candidate scan yields to the browser even when there are no matches');
assert.match(html, /if\(batchFillRequested&&currentBatchIds.length<visibleRecommendationLimit&&!document.hidden\)/, 'a refill requested while the previous fill is cleaning up is not lost');
assert.match(html, /extendModelAsync\|\|modelBundle\.algo\.extendModel/, 'the bridge model is extended in chunks to keep Safari responsive');
assert.match(html, /const attemptLimit=Math.min\(candidateWarmupTarget,candidateWarmupItems.length\)/, 'each bounded metadata slice respects its target');
assert.doesNotMatch(html, /Math\.min\(600,Number\(target\)\|\|120\)/, 'metadata hydration can extend past the old 600-candidate ceiling');
assert.match(html, /item\._noMetadata=false;\s*item\._metadataRetryAt=0;\s*return true;/, 'successful cached metadata clears stale transient failure flags');
assert.match(html, /stats\.metadataMissing=pending\.length;[\s\S]*?stats\.relationMetadataMissing=pending\.filter\(entry=>entry\.reason==='relations'\)\.length;/, 'missing MAL metadata and relation data remain pending rather than being counted as definite filter rejections');
assert.match(html, /batchFillStats=stats;\s*syncBatchPendingCounters\(stats\);\s*reportScan\(\);/, 'diagnostics receive live candidate counters while fill is running');
assert.match(html, /if\(!hasRequiredCandidateMetadata\(item\)\)\{/);
assert.match(html, /const needsRelations=needsCandidateRelations\(item\)/);
assert.match(html, /_malPageMetadataRetryAt:transient\?Date\.now\(\)\+30000:Math\.max\(Date\.now\(\)\+10\*60\*1000,pageScrapePausedUntil\)/, 'transient hidden-tab timeouts retry quickly; persistent MAL errors retry after a ten-minute cooldown');
assert.match(html, /const pagePaused=Boolean\(includeThemes&&Date\.now\(\)<=pageScrapePausedUntil&&\(!tagAttempted\|\|retryTagMetadata\)\)/, 'global MAL page pause must not trigger repeated requests');
const loadFunction = html.match(/async function load\(user,isRefresh=false(?:,runToken=nimbusRunGeneration)?\)\{([\s\S]*?)\n\}\n\nfunction matchesSelectedCategories/)?.[1] || '';
assert.ok(loadFunction.includes("fetchMALUserStatus(username,'watching')"), 'Watching list must be loaded separately');
assert.match(loadFunction, /sources=\[\.\.\.sourceMap\.values\(\)\]/, 'only Completed and Dropped train the model');
assert.match(loadFunction, /seen=new Set\(\[\.\.\.sources\.map\(item=>item\.id\),\.\.\.watchingRows\.map\(item=>item\.id\)\]\)/, 'Watching titles are excluded from recommendations');
assert.ok(loadFunction.indexOf('await scheduleVisibleBatchFill(isRefresh)') >= 0, 'initial recommendation fill completes with the active filters');
assert.doesNotMatch(loadFunction, /warmRecommendationMetadata\(results,results\.length\)/, 'initial load does not hydrate the entire catalogue');
assert.match(html, /mal-relations:/);
assert.match(html, /if\(hasRequiredCandidateMetadata\(item\)\)\{\s*item\._noMetadata=false;\s*item\._metadataRetryAt=0;\s*return true;/, 'complete candidate metadata clears stale transient errors');
assert.match(html, /function candidateFilterReadiness\(item\)\{[\s\S]*?if\(needsRelations&&\(!item\?\.m\?\._relationsLoaded\|\|hasUnresolvedSeasonRelationTypes\(item\)\)\)return 'relations';/, 'warm-up marks a title ready only when the active relation metadata is loaded');
assert.match(html, /batchFillRequested=true;/, 'each metadata slice triggers another recommendation fill pass');
assert.match(html, /if\(cacheOnlyFilterRefresh&&!allowRemote\)/, 'initial warm-up can fetch missing core details even when the visible fill is cache-only');
assert.match(html, /cacheOnlyFilterRefresh=true;[\s\S]*?warmRecommendationMetadata\(results,[\s\S]*?await scheduleVisibleBatchFill\(isRefresh\)/, 'optional metadata warming starts before initial filter matching so results appear without toggling filters');
assert.doesNotMatch(html.match(/function hasRequiredCandidateMetadata\(item\)\{([\s\S]*?)\n\}/)?.[1]||'', /_malPageMetadataAttempted\|\|m\._malPageMetadataUnavailable/, 'failed or attempted MAL theme pages must remain unknown, not become negative filter matches');
assert.match(html, /Number\(cached\?\._malPageMetadataSchema\|\|0\)<2&&!hasVerifiedThemes/, 'legacy theme cache entries are rechecked when needed');
assert.match(html, /MyAnimeList theme metadata is incomplete\. Nimbus cannot conclude that there are no matches yet/, 'the UI explains that unavailable theme metadata is not a genuine zero-result search');
assert.doesNotMatch(html, /slice\(0,300\)/, 'all locally stored catalogue titles remain available to filters');
assert.match(html, /Core MAL details are stored independently from optional Themes\/Demographics/i);
assert.match(html, /parseMALPageMetadata/);
assert.match(html, /new-mal-catalogue/);
assert.match(html, /PRIMARY_RECOMMENDATION_POOL_LIMIT=500/, 'top 500 existing model/content-ranked candidates remain the primary recommendation shortlist');
assert.match(html, /buildRecommendationTiers\(fullRankedPool,PRIMARY_RECOMMENDATION_POOL_LIMIT\)/, 'the complete remaining catalogue is appended as a filter fallback');
assert.match(html, /fallbackChecked/);
assert.match(html, /fallbackMatched/);
const localFilterFn = html.match(/async function loadFilterMatchedMALCandidates\(\)\{([\s\S]*?)\n\}/)?.[1] || '';
assert.match(localFilterFn, /loadMALGenreMembership/);
assert.match(html, /genre-membership-v6:/, 'old positive-only membership indexes are discarded so negative filter states are resolved too');
assert.match(html, /cached\?\.version===6/, 'only rebuilt v6 indexes can satisfy active positive and negative theme filters');
assert.match(html, /MAX_CATEGORY_PAGES=200/, 'the cached category index covers the full 10k catalogue target and stops at a hard cap');
assert.doesNotMatch(html, /if\(rows\.length<45\)/, 'short non-empty MAL pages must not terminate category pagination');
assert.match(html, /if\(rows\.length===0\|\|payload\?\.hasNextPage===false\)\{complete=true/, 'a verified terminal MAL category page can complete a membership index');
assert.match(html, /payload\?\.pageValid!==true\|\|payload\?\.hasNextPage===true/, 'an empty parse is not accepted unless the Worker confirms a real terminal MAL genre page');
assert.match(workerSource, /pageValid = data\.length > 0 \\|\| \(hasMALTitle && genrePath\.test\(html\)\)/, 'the Worker distinguishes a genuine empty genre page from an unrecognised response');
assert.match(workerSource, /Math\.min\(200, Number\(url\.searchParams\.get\('page'\)\) \|\| 1\)/, 'the Worker page limit matches the frontend category index limit');
// The Worker must preserve page numbers above the old page-20 clamp.
{
  {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://svetserialov.to');
    const query = url.searchParams.get('searchfor');
    if (query === 'jujutsu kaisen') return new Response(`<a href="/serial/jujutsu-kaisen-22">
      <span class="name-search nunito">Jujutsu Kaisen</span><span class="year-search">2020 - </span></a>`);
    if (query !== 'sousou no frieren') return new Response('');
    return new Response(`<a href="/serial/sousou-no-frieren-2023">
      <span class="name-search nunito">Frieren: Beyond Journey&#39;s End</span>
      <span class="name-search altname nunito">Sousou no Frieren</span>
      <span class="year-search">2023 - </span></a>`);
  };
  try {
    const lookup = (title, original, year) => worker.fetch(new Request(
      'https://nimbus.example/api/svetserialov-link?' + new URLSearchParams({ title, original, year })
    ), {});
    const found = await lookup("Frieren: Beyond Journey's End", 'Sousou no Frieren', '2023');
    assert.equal(found.status, 302);
    assert.equal(found.headers.get('Location'), 'https://svetserialov.to/serial/sousou-no-frieren-2023');
    const wrongYear = await lookup("Frieren: Beyond Journey's End", 'Sousou no Frieren', '2026');
    assert.equal(wrongYear.status, 200);
    assert.match(await wrongYear.text(), /Vyber správny titul/);
    const sequel = await lookup('Jujutsu Kaisen Season 2', 'Jujutsu Kaisen 2nd Season', '2023');
    assert.equal(sequel.headers.get('Location'), 'https://svetserialov.to/serial/jujutsu-kaisen-22');
    const unmatched = await lookup('Unknown series', '', '2026');
    assert.equal(unmatched.status, 200);
    assert.match(await unmatched.text(), /Presnú zhodu sa nepodarilo nájsť/);
  } finally { globalThis.fetch = savedFetch; }
}
const originalFetch = globalThis.fetch;
  let requestedGenrePage = null;
  globalThis.fetch = async (input) => {
    const upstreamUrl = new URL(input);
    requestedGenrePage = Number(upstreamUrl.searchParams.get('page'));
    return new Response('<a class="link-title" href="/anime/12345/example-title">Example title</a>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  };
  try {
    const response = await worker.fetch(new Request('https://nimbus.workers.dev/api/mal-catalog/genre/23?name=Isekai&page=21'), {});
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.page, 21);
    assert.equal(requestedGenrePage, 21, 'MAL genre page 21 must not be clamped back to page 20');

    globalThis.fetch = async () => new Response(
      '<html><head><title>Anime Genre - MyAnimeList.net</title><link rel="canonical" href="https://myanimelist.net/anime/genre/23/Action" /></head><body>No anime entries</body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html' } }
    );
    const emptyValidResponse = await worker.fetch(new Request('https://nimbus.workers.dev/api/mal-catalog/genre/23?name=Action&page=99'), {});
    const emptyValidPayload = await emptyValidResponse.json();
    assert.equal(emptyValidPayload.data.length, 0);
    assert.equal(emptyValidPayload.pageValid, true, 'a real empty MAL genre page is an explicit end-of-list signal');
    assert.equal(emptyValidPayload.hasNextPage, false, 'a real terminal genre page has no later page link');

    globalThis.fetch = async () => new Response(
      '<html><head><title>Anime Genre - MyAnimeList.net</title><link rel="canonical" href="https://myanimelist.net/anime/genre/23/Action" /></head><body><a href="?page=101">Next</a></body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html' } }
    );
    const nextPageResponse = await worker.fetch(new Request('https://nimbus.workers.dev/api/mal-catalog/genre/23?name=Action&page=100'), {});
    const nextPagePayload = await nextPageResponse.json();
    assert.equal(nextPagePayload.pageValid, true);
    assert.equal(nextPagePayload.hasNextPage, true, 'an empty parse with a later page link must not be treated as the end of the category');

    globalThis.fetch = async () => new Response(
      '<html><head><title>Access Denied</title></head><body>Request blocked</body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html' } }
    );
    const invalidResponse = await worker.fetch(new Request('https://nimbus.workers.dev/api/mal-catalog/genre/23?name=Action&page=100'), {});
    const invalidPayload = await invalidResponse.json();
    assert.equal(invalidPayload.data.length, 0);
    assert.equal(invalidPayload.pageValid, false, 'a challenge or unrecognised page must not be cached as a completed category index');
  } finally { globalThis.fetch = originalFetch; }
}
assert.match(html, /if\(page===MAX_CATEGORY_PAGES\)\{[\s\S]*?capped=true/, 'the category index has an explicit terminal cap and cannot loop forever');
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
assert.match(workerSource, /mean >= 6 && isFinishedMALAnime\(node\) && releasedAt > 0 && releasedAt <= now/);
assert.match(workerSource, /const CATALOG_MONTHLY_LIMIT = 10000/);
assert.match(workerSource, /CATALOG_RECENT_VERSION = 'v5-expanded-10000'/);
assert.match(workerSource, /recentVersion !== CATALOG_RECENT_VERSION/, 'v82 forces one expanded catalogue sync after upgrading');
assert.match(workerSource, /Math.min\(10000, Number\(url.searchParams.get\('limit'\)\) \|\| 10000\)/, 'the recent feed can return up to 10,000 titles');
assert.match(workerSource, /finishedOnlyVersion/);
assert.match(workerSource, /MAL_ANIME_PAGE_TTL = 2592000/);
assert.match(workerSource, /function parseMALVideoPage/);
assert.match(workerSource, /TENRAI_API_ORIGIN = 'https:\/\/api\.tenrai\.org\/v1'/);
assert.match(workerSource, /async function handleAnimeTrailers/);
assert.match(workerSource, /requestJson\(\`\/anime\/\$\{id\}\/full\`\)/, 'Tenrai full-record trailer fallback is tried when video collection is empty or fails');
assert.equal(wranglerConfig.name, 'nimbus', 'match the Cloudflare Workers Builds target name and workers.dev hostname');
assert.equal(wranglerConfig.durable_objects.bindings[0].name, 'NIMBUS_CATALOG', 'keep the production catalogue binding');
assert.equal(wranglerConfig.durable_objects.bindings[0].class_name, 'NimbusCatalogStore', 'keep the existing SQLite Durable Object class');
assert.deepEqual(wranglerConfig.migrations[0].new_sqlite_classes, ['NimbusCatalogStore'], 'do not change the existing Durable Object migration');
assert.equal(wranglerConfig.vars, undefined, 'the built-in public Client ID fallback must not require dashboard vars');
assert.match(workerSource, /BUILT_IN_MAL_CLIENT_ID = '10c609b1753f0054bf6892bac79c864b'/, 'the public MAL Client ID is embedded in the Worker source');
assert.match(workerSource, /export class NimbusCatalogStore/);
assert.match(workerSource, /malApiJson\(`\/anime\/\$\{id\}`/);
assert.match(workerSource, /CREATE TABLE IF NOT EXISTS model_target_status/);
assert.match(workerSource, /CATALOG_MAX_TARGET_ATTEMPTS = 3/);
assert.match(workerSource, /CATALOG_DETAIL_INTERVAL_MS = 1050/);
assert.match(workerSource, /malApiJson\(`\/anime\/\$\{id\}`, \{ fields: MAL_API_FIELDS \}, this\.env, \(\) => noteApiAttempt\(id\), 1\)/, 'each per-ID logical attempt performs exactly one network fetch before its bounded retry is considered');
assert.match(workerSource, /apiRequestCountBuild/);
assert.match(workerSource, /mean < 6/);
assert.match(workerSource, /async scheduled\(controller, env, ctx\)/);
assert.deepEqual(wranglerConfig.triggers.crons, []);
assert.equal(wranglerConfig.durable_objects.bindings[0].class_name, 'NimbusCatalogStore');
assert.equal(wranglerConfig.migrations[0].new_sqlite_classes[0], 'NimbusCatalogStore');
assert.match(workerSource, /franchiseMatch = path\.match/, 'Worker exposes complete MAL franchise relation graphs');
assert.match(html, /async function fetchMALAnimeFranchise/, 'the browser loads and caches franchise graph data');
assert.match(html, /const parents=completedAnimeRows\.filter\(row=>row\.mediaType==='TV'/, "sequel discovery starts only from the user Completed full TV seasons");
assert.match(html, /if\(formatStates\.sequel==='include'&&batchFillCursor===0\)\{\s*await discoverCompletedSequelCandidates\(\)/, 'the sequel filter has a model-independent direct MAL discovery path');
assert.match(html, /detail\?\.format!=='TV'\|\|!isEligibleCatalogAnime\(detail\)/, 'direct sequel discovery includes only eligible full TV seasons');

assert.match(html, /familyIds/, 'hidden preferences store related franchise IDs');
// Hamburger diagnostics are a copyable plain-text report with real local/cloud/model data.
for (const id of ['diagnosticsPanel','refreshDiagnostics','copyDiagnostics','diagReport','diagTasks','diagFoot']) assert.match(html,new RegExp(`id=\"${id}\"`),`diagnostics panel is missing ${id}`);
assert.match(html, /async function readNimbusCacheDiagnostics\(\)/, 'cache counts are read from IndexedDB');
assert.match(html, /tx\.objectStore\(name\)\.count\(\)/, 'local diagnostic counts are actual object-store counts');
assert.match(html, /NIMBUS ANIME — DIAGNOSTIC REPORT/, 'diagnostic report includes a clear copyable report header');
assert.match(html, /async function copyNimbusDiagnostics\(\)/, 'diagnostic report can be copied');
assert.match(html, /Cloud catalogue storage binding/, 'report checks whether the Cloudflare catalogue binding exists');
assert.match(html, /processStateForCloud/, 'report labels cloud catalogue process as queued, running, finished or retry/error');
assert.match(html, /Content bridge error/, 'report distinguishes optional neural content bridge failures');
assert.match(html, /NP.fail\('model'/, 'failed model loads are marked as failed processes');
assert.match(workerSource, /catalogueStoreConfigured: Boolean\(env\?\.NIMBUS_CATALOG\)/, 'Worker health exposes catalogue storage binding status');
assert.match(html, /window\.addEventListener\('unhandledrejection'/, 'unhandled promise rejections are captured for diagnostics');
assert.match(html, /filter\(\(\[key\]\)=>key==='search'\|\|key==='fill'\)/, 'home progress only renders recommendation work');
assert.doesNotMatch(html, /Nimbus is preparing its anime database automatically/, 'catalogue build progress is not shown on the home page');
assert.match(html, /requestNimbusCatalog\('\/status'/, 'Cloudflare catalogue status is read from the Worker');
assert.match(workerSource, /NIMBUS_CATALOG_DO_EXCEPTION/, 'Durable Object initialization errors are returned as structured diagnostics');
assert.match(workerSource, /NIMBUS_CATALOG_SQL_ERROR/, 'SQLite runtime errors are returned as structured diagnostics');
assert.match(html, /nimbusModelDiagnostics=\{state:'ready',itemCount:Number\(config\?\.num_items\)/, 'neural model coverage comes from the model config');
assert.match(html, /navigator\.storage\?\.estimate/, 'browser storage usage is reported when supported');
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
  num_list_users: 45678,
  num_scoring_users: 32456,
  popularity: 123,
  status: 'finished_airing'
});
assert.equal(official.idMal, 777);
assert.equal(official.title.english, 'English Title');
assert.equal(official.coverImage.large, 'https://cdn.example/777.jpg');
assert.equal(official.format, 'TV');
assert.equal(official.averageScore, 83);
assert.equal(official.mal.numListUsers, 45678);
assert.equal(official.mal.numScoringUsers, 32456);
const highButSparse = { averageScore: 92, mal: { numScoringUsers: 5 } };
const wellEstablished = { averageScore: 81, mal: { numScoringUsers: 1500 } };
assert.ok(catalog.communityRating(wellEstablished) > catalog.communityRating(highButSparse));
assert.equal(catalog.communityRating({ averageScore: 92, mal: { numListUsers: 4000 } }), 7);
assert.equal(catalog.communityRating({ averageScore: 92, mal: { numScoringUsers: 0 } }), 7);
assert.deepEqual(catalog.narrativeTag('Female Protagonist'), {kind:'character',label:'female lead'});
assert.deepEqual(catalog.narrativeTag('Time Loops'), {kind:'plot',label:'time loop'});
assert.equal(catalog.narrativeTag('Japanese Production'), undefined);
assert.equal(catalog.communityReach({}), .5);
const reachInput = {startDate:{year:2026},mal:{numListUsers:10000,numScoringUsers:1200}};
assert.ok(catalog.communityReach(reachInput,2026) > catalog.communityReach(reachInput,2030));
assert.ok(catalog.communityReach(reachInput,2026) > catalog.communityReach({mal:{numListUsers:200}},2026));
assert.equal(catalog.communityRating({ averageScore: 0, mal: { numScoringUsers: 500 } }), 7);
assert.ok(catalog.communityRating({ averageScore: 60, mal: { numScoringUsers: 300 } }) < 7);

{
  const ranking = html.slice(html.indexOf('let nimbusCatalogById='), html.indexOf('// Core catalogue fields already live'));
  const sandbox = vm.createContext({ window: { NimbusCatalog: catalog }, malNames: catalog.malNames });
  const { buildTasteVector, scoreNewMALAnime, blendPrediction } = vm.runInContext(
    ranking + '\n' +
    'nimbusCatalogById.set(1, { tags: ["Time Loops"] }); nimbusCatalogById.set(2, { tags: ["Revenge"] });' +
    '({ buildTasteVector, scoreNewMALAnime, blendPrediction })', sandbox
  );
  const taste = await buildTasteVector([{ id: 1, status: 'completed', score: 9 }, { id: 2, status: 'completed', score: 4 }]);
  assert.ok(scoreNewMALAnime({ ...wellEstablished, tags: ['Time Loop'] }, taste)
    > scoreNewMALAnime({ ...wellEstablished, tags: ['Revenge'] }, taste));
  assert.ok(scoreNewMALAnime(wellEstablished, taste) > scoreNewMALAnime(highButSparse, taste));
  assert.ok(blendPrediction(.4, 9, .35) > blendPrediction(.4, 6, .35));
}
assert.equal(official.mal.popularity, 123);
assert.deepEqual(official.genres, ['Action', 'Fantasy']);
assert.equal(official.startDate.year, 2026);
assert.equal(official.mal.status, 'Finished Airing');
const noEnglishTitle = catalog.normalizeMALAnime({ id: 7788, title: 'Jujutsu Kaisen', alternative_titles: { ja: '呪術廻戦' }, media_type: 'tv', status: 'finished_airing', mean: 8.5 });
assert.equal(noEnglishTitle.title.english, 'Jujutsu Kaisen', 'MAL main title is used when no English title exists');

const pageMetadata = catalog.parseMALPageMetadata(`
  <div class="spaceit_pad"><span class="dark_text">Genres:</span> <a>Action</a><a>Fantasy</a></div>
  <div class="spaceit_pad"><span class="dark_text">Themes:</span> <a>Isekai</a><a>Reincarnation</a></div>
  <div class="spaceit_pad"><span class="dark_text">Demographics:</span> <a>Shounen</a></div>
`);
assert.equal(pageMetadata._malPageMetadataLoaded, true);
assert.deepEqual(pageMetadata.genres, ['Action', 'Fantasy']);
assert.deepEqual(pageMetadata.themes, ['Isekai', 'Reincarnation']);
assert.deepEqual(pageMetadata.demographics, ['Shounen']);
const missingThemesMetadata = catalog.parseMALPageMetadata('<div><span class="dark_text">Genres:</span> <a>Fantasy</a></div>');
assert.equal(missingThemesMetadata._malPageMetadataLoaded, false, 'Genres alone must not make theme metadata complete');
assert.equal(missingThemesMetadata._malPageThemesFound, false, 'missing Themes section is explicitly recorded');
const officialDetail = catalog.normalizeMALAnime({
  id: 778, title: 'Detail', media_type: 'tv', mean: 8,
  ...pageMetadata, genres: [{ id: 1, name: 'Action' }, { id: 62, name: 'Isekai' }],
  _malPageMetadataLoaded: true
}, { isDetail: true });
assert.equal(officialDetail._detailsLoaded, true);
const apiOnlyDetail = catalog.normalizeMALAnime({ id: 7799, title: 'API-only detail', media_type: 'tv', genres: [{ id: 1, name: 'Action' }] }, { isDetail: true });
assert.equal(apiOnlyDetail._detailsLoaded, true, 'official API genres are sufficient for a usable card when the optional MAL page is unavailable');
const fantasyIsekaiDetail = catalog.normalizeMALAnime({
  id: 7781, title: 'Fantasy Isekai Test', media_type: 'tv', mean: 8.2,
  ...pageMetadata, genres: [{ id: 10, name: 'Fantasy' }, { id: 62, name: 'Isekai' }]
}, { isDetail: true });
assert.equal(catalog.matchesSelectedCategories(fantasyIsekaiDetail, [
  { key: 'fantasy', values: ['Fantasy'] },
  { key: 'isekai', values: ['Isekai'], kind: 'tag' }
], { fantasy: 'include', isekai: 'include' }), true, 'Fantasy + Isekai include filters require and accept both categories');
assert.equal(catalog.matchesSelectedCategories({ ...fantasyIsekaiDetail, _officialMALCategories: ['Fantasy'], tags: ['Isekai'] }, [
  { key: 'fantasy', values: ['Fantasy'] },
  { key: 'isekai', values: ['Isekai'], kind: 'tag' }
], { fantasy: 'include', isekai: 'include' }), false, 'both included categories must be present');
assert.equal(catalog.matchesSelectedCategories(officialDetail, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'include' }), true);
assert.equal(catalog.matchesSelectedCategories(officialDetail, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), false);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, _serverExcludedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), false);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, _officialMALCategories:undefined, genres: ['Action'], tags: [], _serverResolvedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'include' }), false);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, _officialMALCategories:undefined, genres: ['Action'], tags: [], _serverResolvedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), true);
assert.equal(catalog.matchesSelectedCategories({ ...officialDetail, _officialMALCategories:undefined, genres: ['Action'], tags: [], _serverExcludedCategories: ['isekai'] }, [{ key: 'isekai', values: ['Isekai'], kind: 'tag' }], { isekai: 'exclude' }), false);

const strictCategories = [
  { key: 'fantasy', values: ['Fantasy'] },
  { key: 'isekai', values: ['Isekai'], kind: 'tag' }
];
const strictStates = { fantasy: 'include', isekai: 'include' };
const officialLocal = catalog.normalizeMALAnime({id:9000,genre_source:'MyAnimeList API v2',genres:['Fantasy','Isekai'],themes:['community tag']});
assert.equal(catalog.matchesSelectedCategories(officialLocal,strictCategories,strictStates),true,'bundled official MAL categories resolve both selected filters without a network index');
assert.equal(catalog.matchesSelectedCategories({...officialLocal,_officialMALCategories:['Fantasy'],tags:['Isekai']},strictCategories,strictStates),false,'community tags cannot override official MAL categories');
assert.equal(catalog.categoryMatches({...officialLocal,_communityTags:['Band']},{key:'band',values:['Band','Bands'],kind:'tag'},'exclude'),true,'community-only exclusions use exact catalogue tags');
assert.equal(catalog.matchesSelectedCategories({genres:['Fantasy'], tags:['Isekai'], _catalogueTagsUnverified:true}, strictCategories, strictStates), false);
assert.equal(catalog.matchesSelectedCategories({genres:['Action'], tags:['Fantasy'], _serverMatchedCategories:['isekai']}, strictCategories, strictStates), false);
assert.equal(catalog.matchesSelectedCategories({genres:['Fantasy'], _serverMatchedCategories:['isekai']}, strictCategories, strictStates), true);
assert.equal(catalog.matchesSelectedCategories({genres:['Fantasy'], _catalogueTagsUnverified:true, _verifiedMALTags:['Isekai']}, strictCategories, strictStates), true);
assert.doesNotMatch(warmupFunction, /batchFillPendingIds\.delete\(id\)/, 'warm-up leaves ready candidates pending for evaluation by the fill loop');
{
  const fillCode=html.slice(html.indexOf('function needsCandidateRelations('), html.indexOf('function scheduleVisibleBatchFill('));
  const warmupCode=warmupFunction;
  const runDeferredFill=new Function('catalog', `return (async()=>{
    const window={NimbusCatalog:catalog}, document={hidden:false}, NP={update(){},render(){}};
    const allCategories=[{key:'fantasy',values:['Fantasy']},{key:'isekai',values:['Isekai'],kind:'tag'}];
    const categoryStates={fantasy:'include',isekai:'include'}, formatStates={tv:'include'};
    const seen=new Set(), completedTv=new Set(), completed=new Set();
    const results=Array.from({length:80},(_,i)=>({m:{idMal:i+1,format:'TV',genres:i<70?['Fantasy']:['Action'],_serverMatchedCategories:['isekai'],_serverResolvedCategories:['isekai'],_relationsLoaded:i<20,relations:[]},recommendationTier:i<10?'ranked':'fallback'}));
    const resultsOrderById=new Map(results.map((item,i)=>[item.m.idMal,i]));
    let currentBatchIds=[],batchFillCursor=0,batchFillGeneration=1,batchFillPendingIds=new Map(),batchFillScannedIds=new Set(),batchFillStats={checked:0,filtered:0,dismissed:0,primaryChecked:0,fallbackChecked:0,fallbackMatched:0};
    let candidateWarmupItems=[],candidateWarmupTarget=0,candidateWarmupCursor=0,candidateWarmupGeneration=1,candidateWarmupPromise=null,candidateWarmupRestartRequested=false,candidateWarmupRetryTimer=0,candidateWarmupNextRetryAt=0,candidateWarmupAttemptedIds=new Set(),candidateWarmupAttemptsById=new Map(),warmedRecommendationIds=new Set();
    let batchFillRequested=false,batchFillPromise=true,cacheOnlyFilterRefresh=true;
    const RECOMMENDATION_METADATA_WARMUP_BATCH=120;
    let visibleRecommendationLimit=50;
    const $=()=>({}),render=()=>{},dismissed=()=>new Set(),yieldToBrowser=async()=>{},recordNimbusDiagnostic=()=>{};
    const isFilterActive=state=>state==='include'||state==='exclude';
    const hasCoreCandidateMetadata=()=>true,hasRequiredCandidateMetadata=()=>true,isEligibleCatalogAnime=()=>true,releaseYearMatches=()=>true,minimumScoreMatches=()=>true;
    const isPageBackedTagCategory=category=>category.kind==='tag',activeTagFilterCategories=()=>[allCategories[1]],loadFilterMatchedMALCandidates=async()=>true;
    const hasUnresolvedSeasonRelationTypes=()=>false,hasUnverifiedPrequelBridges=()=>false;
    const matchesSelectedCategories=m=>catalog.matchesSelectedCategories(m,allCategories,categoryStates);
    const formatMatches=m=>catalog.formatMatches(m,formatStates,seen,completed,completedTv);
    const ensureCandidateDetails=async()=>true;
    const ensureCandidateRelations=async(item,{allowRemote})=>{
      if(allowRemote){item.m._relationsLoaded=true;if(item.m.idMal>20&&item.m.idMal<=35)item.m.relations=[{relation:'prequel',malId:1000,mediaType:'TV'}];}
      return item.m._relationsLoaded;
    };
    const setTimeout=()=>1,scheduleVisibleBatchFill=()=>{};
    ${fillCode}
    ${warmupCode}
    await fillVisibleBatchInner();
    const first=currentBatchIds.length;
    await warmRecommendationMetadata(results,results.length);
    await fillVisibleBatchInner();
    const firstPage=currentBatchIds.slice();
    visibleRecommendationLimit+=50;
    await fillVisibleBatchInner();
    return {first,firstPage,ids:currentBatchIds};
  })()`);
  const result=await runDeferredFill(catalog);
  assert.equal(result.first,20);
  assert.equal(result.firstPage.length,50,'the actual refill loops reach 50 when metadata becomes available');
  assert.ok(result.ids.length>50,'the next request reaches beyond the first batch');
  assert.deepEqual(result.ids.slice(0,50),result.firstPage,'loading more preserves existing cards');
  assert.equal(new Set(result.ids).size,result.ids.length,'loading more skips duplicate IDs');
  const mergeCode=html.slice(html.indexOf('function mergeCandidateMetadata('),html.indexOf('function hasCoreCandidateMetadata('));
  const merge=new Function('nimbusCatalogById',mergeCode+';return mergeCandidateMetadata');
  const current={idMal:777,format:'TV',startDate:{year:2026},averageScore:81,genres:['Fantasy','Isekai'],mal:{mean:8.1,status:'Finished Airing'},_officialMALCategories:['Fantasy','Isekai'],_communityTags:['Isekai'],_relationsLoaded:true,relations:[]};
  const cached={idMal:777,format:'UNKNOWN',averageScore:0,genres:['Fantasy'],mal:{mean:0,status:'Currently Airing'},_relationsLoaded:false,relations:[]};
  const restored=merge(new Map([[777,current]]))({m:current},cached);
  assert.equal(restored.mal.status,'Finished Airing','stale browser details cannot undo a catalogue-confirmed finished title');
  assert.equal(restored.averageScore,81);
  assert.equal(restored.format,'TV');
  assert.deepEqual(restored._officialMALCategories,['Fantasy','Isekai']);
  assert.equal(restored._relationsLoaded,true);
  assert.match(html,/const working=count<visibleRecommendationLimit&&\(candidateWarmupPromise\|\|batchFillPromise\)/,'a scheduled retry does not pretend network work is ongoing');
  assert.match(html,/retry scheduled at/,'retry cooldown is explicitly shown');
  assert.match(html,/Unverified MAL #/,'diagnostics show the IDs and errors for unresolved candidates');
  const resumeCode=html.slice(html.indexOf('function resumeCandidateVerification('),html.indexOf('async function warmRecommendationMetadata('));
  const resume=new Function(`return ()=>{
    const visibleRecommendationLimit=50;
    const document={hidden:false}, currentBatchIds=Array(40).fill(1), results=Array(13132).fill({m:{idMal:1}});
    const dog={m:{idMal:16385}}, batchFillPendingIds=new Map([[16385,{item:dog,reason:'relations'}]]);
    const candidateWarmupAttemptsById=new Map(), candidateWarmupItems=results, candidateWarmupCursor=0, candidateWarmupTarget=120, candidateWarmupPromise=null,candidateWarmupRetryTimer=0,batchFillCursor=results.length,batchFillPromise=null;
    const candidateFilterReadiness=()=> 'relations',candidateDefinitelyRejected=()=>false,NP={render(){}};
    const started=[];
    const warmRecommendationMetadata=(items,target)=>started.push({ids:items.map(item=>item.m.idMal),target});
    const scheduleVisibleBatchFill=()=>{throw Error('must not rescan catalogue');};
    ${resumeCode}
    if(!resumeCandidateVerification())throw Error('pending title did not resume');
    candidateWarmupAttemptsById.set(16385,3);
    if(resumeCandidateVerification())throw Error('exhausted title was retried');
    return started;
  }`)();
  assert.deepEqual(resume(),[{ids:[16385],target:1}],'after a hidden-tab pause with zero attempts, resume only the outstanding verification');
  assert.ok(result.ids.every(id=>id<=70&&(id<=20||id>35)),'refills exclude wrong genres and unwatched sequels');
}


assert.equal(catalog.normalizeMALFormat('tv_special'),'SPECIAL','official MAL TV-special format is recognized');
const futureSequel={format:'TV',_relationsLoaded:true,relations:[{relation:'sequel',malId:63120,mediaType:'UNANNOUNCED',formatCheckedAt:Date.now()}]};
assert.equal(catalog.formatMatches(futureSequel,{tv:'include',multiseason:'include'},[],[]),false,'a verified unannounced sequel does not prove a second full TV season');
assert.equal(catalog.isUnannouncedSequel(futureSequel.relations[0]),true);
assert.equal(catalog.isUnannouncedSequel(futureSequel.relations[0],Date.now()+8*86400000),false,'unknown sequel format is periodically rechecked');
assert.equal(catalog.malRelations({relations:futureSequel.relations})[0].formatCheckedAt,futureSequel.relations[0].formatCheckedAt);

const recapBridge={format:'TV',_relationsLoaded:true,relations:[{relation:'prequel',malId:29413,mediaType:'SPECIAL'}],_prequelBridgesLoaded:true,_mainPrequelRelations:[{relation:'prequel',malId:10155,mediaType:'TV'},{relation:'prequel',malId:11783,mediaType:'TV'}]};
assert.equal(catalog.formatMatches(recapBridge,{tv:'include'},[],[]),false,'a recap connecting to unfinished seasons cannot unlock a later TV season');
assert.equal(catalog.formatMatches(recapBridge,{tv:'include'},[10155,11783],[10155,11783]),true,'the later TV season unlocks once both seasons in the recap are completed');
{
  const bridgeCode=html.slice(html.indexOf('const knownRelationFormats='),html.indexOf('async function resolveSeasonRelationTypes('));
  const resolve=new Function('catalog', `return (async()=>{
    const window={NimbusCatalog:catalog};
    const nimbusCatalogById=new Map([[10155,{format:'TV'}],[11783,{format:'TV'}]]);
    const malCacheGet=async()=>undefined;
    const loadMALRelationRows=async id=>id===29413?[
      {relation:'full_story',malId:10155,mediaType:'UNKNOWN',type:'anime'},
      {relation:'full_story',malId:11783,mediaType:'UNKNOWN',type:'anime'},
      {relation:'sequel',malId:16385,mediaType:'TV',type:'anime'}
    ]:null;
    ${bridgeCode}
    const item={m:{idMal:16385,format:'TV',_relationsLoaded:true,relations:[{relation:'prequel',malId:29413,mediaType:'TV_SPECIAL'}]}};
    if(!await resolvePrequelBridges(item,{allowRemote:false}))throw Error('recap verification failed');
    return item.m;
  })()`);
  const resolved=await resolve(catalog);
  assert.deepEqual(resolved._mainPrequelRelations.map(row=>row.malId),[10155,11783]);
  assert.equal(catalog.formatMatches(resolved,{tv:'include'},[],[]),false);
}

const relations = catalog.malRelations({ related_anime: [
  { relation_type: 'prequel', node: { id: 700, title: 'First Season', media_type: 'tv' } },
  { relation_type: 'sequel', node: { id: 779, title: 'Second Season', media_type: 'tv' } }
] });
assert.deepEqual(relations, [
  { relation: 'prequel', malId: 700, type: 'anime', mediaType: 'TV', title: 'First Season' },
  { relation: 'sequel', malId: 779, type: 'anime', mediaType: 'TV', title: 'Second Season' }
]);
assert.equal(catalog.relationFormatMatches({ format: 'TV', relations }).hasMultiSeasonRelation, false,
  'a later season with a full-TV prequel is not treated as the first-season preview');
const firstSeason = { format: 'TV', relations: [
  { relation: 'sequel', malId: 779, type: 'anime', mediaType: 'TV' }
], _relationsLoaded: true };
const laterSeason = { format: 'TV', relations: [
  { relation: 'prequel', malId: 700, type: 'anime', mediaType: 'TV' },
  { relation: 'sequel', malId: 800, type: 'anime', mediaType: 'TV' }
], _relationsLoaded: true };
const tvSequel = { format: 'TV', relations: [
  { relation: 'prequel', malId: 700, type: 'anime', mediaType: 'TV' }
], _relationsLoaded: true };
const movieSequelFirstSeason = { format: 'TV', relations: [
  { relation: 'sequel', malId: 779, type: 'anime', mediaType: 'MOVIE' }
], _relationsLoaded: true };
const specialPrequelFirstSeason = { format: 'TV', relations: [
  { relation: 'prequel', malId: 650, type: 'anime', mediaType: 'OVA' },
  { relation: 'sequel', malId: 779, type: 'anime', mediaType: 'TV' }
], _relationsLoaded: true };
assert.equal(catalog.formatMatches({format:'TV'}, {tv:'include'}, [], []), false, 'unknown season relations are never recommended');
assert.equal(catalog.formatMatches(laterSeason, {tv:'include'}, [], []), false, 'unwatched prequel blocks a later season even with default filters');
assert.equal(catalog.formatMatches(laterSeason, {tv:'include'}, [700], [700]), true, 'completed prequel unlocks the following season');
assert.equal(catalog.formatMatches(firstSeason, { multiseason: 'include' }, [], []), true,
  '2+ Seasons includes the first full TV season when it has a TV sequel');
assert.equal(catalog.formatMatches(laterSeason, { multiseason: 'include' }, [700], [700]), false,
  '2+ Seasons never shows a later season as the series preview');
assert.equal(catalog.formatMatches(movieSequelFirstSeason, { multiseason: 'include' }, [], []), false,
  'Movies do not count as another season');
assert.equal(catalog.formatMatches(specialPrequelFirstSeason, { multiseason: 'include' }, [], []), true,
  'OVA prequels do not count as full TV seasons');
const unknownPrequelSeason = { format: 'TV', relations: [
  { relation: 'prequel', malId: 649, type: 'anime', mediaType: 'UNKNOWN' },
  { relation: 'sequel', malId: 780, type: 'anime', mediaType: 'TV' }
], _relationsLoaded: true };
assert.equal(catalog.formatMatches(unknownPrequelSeason, { multiseason: 'include' }, [], []), false,
  '2+ Seasons does not assume an unresolved prequel is a special or ignore it');
assert.equal(catalog.formatMatches(unknownPrequelSeason, { sequel: 'include' }, [649], [649], [649]), false,
  'Sequels & Later Seasons requires all TV prequel types to be resolved');
assert.equal(catalog.formatMatches(tvSequel, { sequel: 'include' }, [700], [700], [700]), true,
  'Sequels & Later Seasons includes a TV sequel when its previous TV season is Completed');
assert.equal(catalog.formatMatches(tvSequel, { sequel: 'include' }, [700], [700], []), false,
  'a completed movie or non-TV title is not enough to unlock a TV sequel');
assert.equal(catalog.formatMatches(tvSequel, { sequel: 'include' }, [700], [], []), false,
  'a sequel is not shown when the previous season is not Completed');
assert.equal(catalog.formatMatches(laterSeason, { tv: 'include', multiseason: 'include' }, [700], [700], [700]), false,
  'a later season must not be used as the 2+ Seasons first-season preview');
assert.equal(catalog.formatMatches({ format: 'TV', _relationsLoaded: true, relations: [] }, { tv: 'include' }, [], []), true, 'green TV Series requires a TV title');
assert.equal(catalog.formatMatches({ format: 'TV', _relationsLoaded: true, relations: [] }, { tv: 'exclude' }, [], []), false, 'red TV Series rejects TV titles');
assert.equal(catalog.formatMatches({ format: 'TV', _relationsLoaded: true, relations: [] }, { tv: 'none' }, [], []), true, 'grey TV Series applies no filter');
assert.deepEqual(catalog.matchingFormatKeys({ format: 'TV', _relationsLoaded: true, relations: [] }, []), ['tv'], 'card metadata exposes the matching TV Series format');
const tierInput = [
  {m:{idMal:1,averageScore:70,mal:{numListUsers:100,popularity:100},startDate:{year:2020}}},
  {m:{idMal:2,averageScore:80,mal:{numListUsers:80,popularity:90},startDate:{year:2021}}},
  {m:{idMal:3,averageScore:95,mal:{numListUsers:500,popularity:10},startDate:{year:2019}}},
  {m:{idMal:4,averageScore:85,mal:{numListUsers:400,popularity:20},startDate:{year:2022}}}
];
const tiered = catalog.buildRecommendationTiers(tierInput, 2);
assert.deepEqual(tiered.slice(0,2).map(item=>item.m.idMal), [1,2], 'the primary model/content shortlist keeps its existing ranking order');
assert.deepEqual(tiered.slice(2).map(item=>item.m.idMal), [3,4], 'fallback candidates are sorted by MAL quality and popularity');
const personalFallback = catalog.buildRecommendationTiers([
  tierInput[0], { ...tierInput[2], catalogueScore: .33 }, { ...tierInput[3], catalogueScore: .51 }
], 1);
assert.deepEqual(personalFallback.map(item => item.m.idMal), [1, 4, 3]);
assert.ok(tiered.slice(0,2).every(item=>item.recommendationTier==='ranked'));
assert.ok(tiered.slice(2).every(item=>item.recommendationTier==='fallback'));
assert.equal(catalog.formatMatches({ format: 'OVA' }, { tv: 'include', ova: 'include' }, [], []), false, 'green media formats use AND, so one title cannot be both TV and OVA');
assert.equal(catalog.formatMatches({ format: 'TV', _relationsLoaded: true, relations: [] }, { tv: 'include', ova: 'include' }, [], []), false, 'incompatible green media formats reject TV titles too');
assert.equal(catalog.formatMatches(laterSeason, { sequel: 'include', multiseason: 'include' }, [700], [700], [700]), false, 'a later season cannot satisfy the first-season 2+ Seasons filter');
assert.equal(catalog.formatMatches({ format: 'MOVIE' }, { tv: 'include' }, [], []), false, 'green TV Series rejects movies');
assert.equal(catalog.formatMatches({ format: 'MOVIE' }, { movie: 'exclude' }, [], []), false, 'red Movies rejects movies');
assert.equal(catalog.formatMatches({ format: 'OVA' }, { ova: 'include' }, [], []), true, 'green OVA requires an OVA');
assert.equal(catalog.formatMatches({ format: 'ONA', _relationsLoaded: true, relations: [] }, { ova: 'include' }, [], []), false, 'OVA and ONA filters are independent');
assert.equal(catalog.formatMatches({ format: 'ONA', _relationsLoaded: true, relations: [] }, { ona: 'exclude' }, [], []), false, 'red ONA rejects only ONA titles');
assert.equal(catalog.formatMatches({ format: 'ONA', _relationsLoaded: true, relations: [] }, { ona: 'none' }, [], []), true, 'grey ONA applies no filter');
assert.equal(catalog.formatMatches({ format: 'SPECIAL' }, { special: 'include' }, [], []), true, 'green Specials requires a Special');
assert.equal(catalog.formatMatches({ format: 'OVA' }, { special: 'exclude' }, [], []), true, 'red Specials does not reject OVA titles');
assert.equal(catalog.formatMatches({ format: 'MUSIC' }, { music: 'include' }, [], []), true, 'green Music Videos requires music format');
assert.equal(catalog.formatMatches(firstSeason, { multiseason: 'exclude' }, [], []), false, 'red 2+ Seasons excludes the first-season preview');
assert.equal(catalog.formatMatches(laterSeason, { multiseason: 'include' }, [700], []), false, 'sequels are rejected unless their TV prequels are Completed');
assert.deepEqual(catalog.matchingFormatKeys(tvSequel, [700]), ['tv','sequel'], 'card metadata exposes only the qualifying next-season facet');
assert.deepEqual(catalog.matchingFormatKeys(firstSeason, []), ['tv','multiseason'], 'card metadata exposes the first-season multi-season facet');
assert.ok(html.includes('const makeDefaultCategoryStates = () => ({});'), 'genre and theme filters start neutral');
assert.match(html, /\{key:'tv',label:'TV Series',description:/, 'TV Series is the first format filter and has a tooltip');
assert.match(html, /\{key:'ova',label:'OVAs',description:/, 'OVA has its own format filter and tooltip');
assert.match(html, /\{key:'ona',label:'ONAs',description:/, 'ONA has its own format filter and tooltip');
assert.match(html, /\{key:'special',label:'Specials',description:/, 'Specials has its own format filter and tooltip');
assert.match(html, /year-pill/, 'release year uses its own pill before genres');
const cardPillRender = html.match(/const genres=document\.createElement\('div'\);genres\.className='genres';([\s\S]*?)const actions=document\.createElement\('div'\)/)?.[1] || '';
assert.ok(cardPillRender.indexOf('format-match-pill') >= 0 && cardPillRender.indexOf('format-match-pill') < cardPillRender.indexOf('yearPill'), 'matching format/season pills are appended before release year');
assert.ok(cardPillRender.indexOf('yearPill') >= 0 && cardPillRender.indexOf('yearPill') < cardPillRender.indexOf('allPills'), 'release year is appended before genre and theme pills');
assert.match(html, /\.genre-pill\.format-match-pill\s*\{ background:#334e65/);
assert.match(html, /\.genre-pill\.year-pill\s*\{ background:#69483c/);
assert.match(html, /\.rating\s*\{[^}]*background: #e8ba70/);
assert.doesNotMatch(html, /recommendation-source-pill|sourcePill/);
assert.match(html, /id="nimbus-monogram"/);
assert.match(html, /fillTopPickSynopsis\(m,synopsis\)/);
assert.match(html, /genres.append\(rating\);[\s\S]*?format-match-pill/);
assert.match(html, /className='genre-pill episode-pill'/);
assert.match(html, /const displayed=number.toFixed\(1\)/);
assert.doesNotMatch(html, /rating-outof|palette-preview/);
assert.match(html, /\.is-top-pick \.actions\s*\{[^}]*align-self: flex-end/);
assert.doesNotMatch(html, /\.np\.is-complete #npLabel::before/);
assert.doesNotMatch(html, /rating-stars|star-clip/);
const premiereFranchise = {complete:true,ids:[11,12],relations:[{from:11,to:12,relation:'sequel'}]};
assert.equal(catalog.isNewFranchiseEntry(11,premiereFranchise,new Set()),true);
assert.equal(catalog.isNewFranchiseEntry(12,premiereFranchise,new Set()),false);
assert.equal(catalog.isNewFranchiseEntry(11,premiereFranchise,new Set([12])),false);
assert.equal(catalog.isNewFranchiseEntry(11,{...premiereFranchise,complete:false},new Set()),false);
assert.equal(catalog.isNewFranchiseEntry(11,{...premiereFranchise,relations:[{from:11,to:12,relation:'prequel'}]},new Set()),false);
assert.match(html, /function categoryTooltip\(label\)/, 'category and theme cards have concise hover descriptions');
assert.match(html, /positionRangeMarker\(\$\('#yearRangeWrap'\),current/);
assert.match(html, /positionRangeMarker\(\$\('#scoreRangeWrap'\),score/);
assert.match(html, /id="minimumScoreValue" class="range-marker"/);
assert.doesNotMatch(html, /\.genre-pill\s*\{[^}]*background:\s*linear-gradient/s, 'genre and theme chips do not use gradients');
assert.match(html, /#grid\s*\{[^}]*align-items:\s*stretch/, 'desktop grid rows stretch siblings to equal height');
assert.doesNotMatch(html, /\.card\{[^}]*min-height:/, 'cards do not have a preset minimum height');
assert.ok(html.includes("const makeDefaultFormatStates = () => Object.fromEntries(FORMATS.map(({key})=>[key,'none']));"), 'format and season filters start neutral');
assert.match(html, /delete states\.unwatchedsequel/, 'the old duplicate Unwatched Sequels setting is migrated away');
assert.match(html, /const legacyExtra = states\.extra/, 'old combined OVA / ONA / Specials preferences are migrated');
{
  const eligibilitySource=html.slice(html.indexOf('function isEligibleCatalogAnime('),html.indexOf('function animeDisplayTitle('));
  const eligible=new Function('OLDEST_ANIME_YEAR','MAX_RELEASE_YEAR',eligibilitySource+';return isEligibleCatalogAnime')(2000,2026);
  const title=(year,mean,status='Currently Airing')=>({startDate:{year},mal:{mean,status}});
  assert.equal(eligible(title(2000,6.01)),true);
  assert.equal(eligible(title(2026,6.01)),true);
  assert.equal(eligible(title(2026,6)),false);
  assert.equal(eligible(title(1999,9)),false);
  assert.equal(eligible(title(2027,9)),false);
  assert.equal(eligible(title(null,9)),false);
}
{
  const matchSource=html.slice(html.indexOf('function minimumScoreMatches('),html.indexOf('function planEntries('));
  const matches=new Function('minMalScore',matchSource+';return minimumScoreMatches')(8.5);
  assert.equal(matches({mal:{mean:8.5}}),true);
  assert.equal(matches({mal:{mean:8.49},averageScore:85}),false);
  assert.equal(matches({averageScore:90}),true);
  assert.equal(matches({}),false);
}
assert.match(html, /function isEligibleCatalogAnime\(anime\)/, 'the local persistent index enforces the year range and score above 6.0');
assert.match(html, /items = \(items \|\| \[\]\)\.filter\(isEligibleCatalogAnime\)/, 'invalid old local cache entries are not used in recommendations');
assert.match(html, /@media\(max-width:520px\)\s*\{[\s\S]*?\.recommendation-wrap\s*>\s*\.card\s*\{\s*flex:\s*0 0 auto/, 'mobile card heights remain content-sized');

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
    if (url.hostname === 'api.tvmaze.com') {
      if (url.pathname === '/lookup/shows') {
        return url.searchParams.get('thetvdb') === '434312'
          ? Response.json({ id: 71395, externals: { thetvdb: 434312 } })
          : new Response(null, { status: 404 });
      }
      assert.equal(url.pathname, '/shows/71395/images');
      return Response.json([
        { type: 'poster', resolutions: { original: { url: 'https://static.tvmaze.com/uploads/images/original_untouched/477/1194501.jpg', width: 680, height: 1000 } } },
        { type: 'background', resolutions: { original: { url: 'https://static.tvmaze.com/uploads/images/original_untouched/477/1194502.jpg', width: 1920, height: 1080 } } }
      ]);
    }
    if (url.hostname === 'kitsu.app') {
      assert.equal(url.pathname, '/api/edge/mappings');
      assert.equal(url.searchParams.get('filter[externalSite]'), 'myanimelist/anime');
      if (url.searchParams.get('filter[externalId]') !== '49894') return Response.json({ data: [] });
      return Response.json({
        data: [{ attributes: { externalSite: 'myanimelist/anime', externalId: '49894' }, relationships: { item: { data: { type: 'anime', id: '1' } } } }],
        included: [{ id: '1', type: 'anime', attributes: { coverImage: {
          small: 'https://media.kitsu.app/anime/1/cover_image/small-example.jpeg',
          meta: { dimensions: { small: { width: 1680, height: 400 } } }
        } } }]
      });
    }
    if (url.hostname === 'api.themoviedb.org') {
      assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer mock-tmdb-token');
      if (url.pathname === '/3/tv/30991/images') return Response.json({ backdrops: [
        { file_path: '/portrait.jpg', width: 800, height: 1200, iso_639_1: null },
        { file_path: '/withText.jpg', width: 1280, height: 720, iso_639_1: 'en' },
        { file_path: '/clean.jpg', width: 1280, height: 720, iso_639_1: null }
      ] });
      if (url.pathname === '/3/movie/129/images') return Response.json({ backdrops: [] });
      if (url.pathname === '/3/movie/128/images') return new Response(null, { status: 429 });
      throw new Error(`Unexpected TMDB request: ${url.href}`);
    }
    if (url.hostname === 'myanimelist.net') {
      if (url.pathname === '/animelist/JEKY06/load.json') {
        return new Response(JSON.stringify([{ anime_id: 20, anime_title: 'Profile Anime', score: 9, anime_image_path: 'https://cdn.example/20.jpg', anime_media_type_string: 'TV' }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.pathname === '/anime.php') {
        return new Response('<a href="/anime/genre/1/Action">Action</a><a href="/anime/genre/62/Isekai">Isekai (530)</a>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname === '/anime/genre/62/Isekai') {
        return new Response('<a href="/anime/1234/Recent_Isekai"><img data-src="https://cdn.example/1234.jpg" /></a><a class="link-title" href="/anime/1234/Recent_Isekai">Recent Isekai</a><a href="/anime/4567/Sidebar">Unrelated sidebar title</a>', { status: 200, headers: { 'Content-Type': 'text/html' } });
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
          { node: { id: 555, title: 'Recent MAL Anime', media_type: 'tv', status: 'finished_airing', start_date: '2026-10-01', mean: 7.4, main_picture: { large: 'https://cdn.example/555.jpg' }, genres: [{ id: 1, name: 'Action' }] } },
          { node: { id: 556, title: 'Below MAL Score', media_type: 'tv', status: 'finished_airing', start_date: '2026-10-02', mean: 5.9 } },
          { node: { id: 557, title: 'Future Release', media_type: 'tv', status: 'not_yet_aired', start_date: '2027-01-02', mean: 8.5 } },
          { node: { id: 558, title: 'Still Airing', media_type: 'tv', status: 'currently_airing', start_date: '2026-10-02', mean: 8.9 } },
          { node: { id: 554, title: 'Older Qualified Anime', media_type: 'tv', status: 'finished_airing', start_date: '2026-09-01', mean: 8.4 } }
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
  assert.equal(payload.malApiConfigured, true);
  assert.equal(payload.tmdbBackdropConfigured, false);

  const backdropRequest = id => new Request(`https://nimbus.lalikjakub613.workers.dev/api/featured-backdrop/${id}`);
  const backdropEnv = { ...env, TMDB_READ_ACCESS_TOKEN: 'mock-tmdb-token' };
  const withoutToken = await worker.fetch(backdropRequest(1), env);
  assert.deepEqual(await withoutToken.json(), { backdropUrl: null });
  const tvmaze = await worker.fetch(backdropRequest(55153), env);
  assert.deepEqual(await tvmaze.json(), { backdropUrl: 'https://static.tvmaze.com/uploads/images/original_untouched/477/1194502.jpg' });
  const kitsu = await worker.fetch(backdropRequest(49894), env);
  assert.deepEqual(await kitsu.json(), { backdropUrl: 'https://media.kitsu.app/anime/1/cover_image/small-example.jpeg' });
  const featured = await worker.fetch(backdropRequest(1), backdropEnv);
  assert.equal(featured.status, 200);
  assert.deepEqual(await featured.json(), { backdropUrl: 'https://image.tmdb.org/t/p/w780/clean.jpg' });
  assert.deepEqual(await (await worker.fetch(backdropRequest(199), backdropEnv)).json(), { backdropUrl: null });
  assert.deepEqual(await (await worker.fetch(backdropRequest(999999), backdropEnv)).json(), { backdropUrl: null });
  assert.equal((await worker.fetch(backdropRequest(164), backdropEnv)).status, 502);
  assert.equal((await worker.fetch(backdropRequest('bad-id'), backdropEnv)).status, 400);
  const backdropHealth = await (await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/health'), backdropEnv)).json();
  assert.equal(backdropHealth.tmdbBackdropConfigured, true);
  assert.equal(JSON.stringify(backdropHealth).includes('mock-tmdb-token'), false);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=JEKY06&status=completed&offset=0'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].node.id, 20);
  assert.equal(payload.data[0].list_status.status, 'completed');

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-list?username=JEKY06&status=watching&offset=0'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].list_status.status, 'watching', 'Watching can be loaded for exclusion without training the profile');

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/taxonomy'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.ok(payload.data.some(item => item.id === 62 && item.name === 'Isekai'));

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/genre/62?name=Isekai&page=1'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.data[0].id, 1234);
  assert.equal(payload.data[0].title, 'Recent Isekai');
  assert.deepEqual(payload.data.map(item => item.id), [1234]);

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
  assert.deepEqual(payload.relations, [{ relation: 'prequel', malId: 998, type: 'anime', mediaType: 'TV', title: 'Earlier Season' }]);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/anime/9900/franchise'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.equal(payload.complete, true, 'the franchise walker must report a complete graph');
  assert.deepEqual(payload.ids, [9900, 9899, 9901, 9902, 9903], 'all linked seasons, side stories, alternate versions and spin-offs are included recursively');
  assert.equal(payload.count, 5);

  response = await worker.fetch(new Request('https://nimbus.lalikjakub613.workers.dev/api/mal-catalog/recent?limit=15000'), env);
  assert.equal(response.status, 200);
  payload = await response.json();
  assert.deepEqual(payload.data.map(item => item.id), [555, 554], 'the catalogue is sorted by actual release date, newest first');
  assert.equal(payload.data.length, 2, 'only released anime with MAL mean >= 6 are returned');
  assert.equal(payload.meta.requested, 10000, 'the expanded recent feed is capped at 10,000 titles');
  assert.equal(payload.meta.minimumMean, 6);
  assert.equal(payload.meta.onlyReleased, true);
  assert.equal(payload.meta.onlyFinished, true);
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

// Durable Object catalogue bootstrap: each model ID is checked once and its state is durable.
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
        return new Response(JSON.stringify({ index_to_mal_id: [101, 102, 103, 107, 103, null] }), { status: 200 });
      }
    }
  };
  const savedFetch = globalThis.fetch;
  const detailRows = {
    101: { id:101, title:'Qualified Anime', mean:8.2, media_type:'tv', status:'finished_airing', start_date:'2020-01-01', genres:[{id:1,name:'Action'}] },
    102: { id:102, title:'Still Airing', mean:8.1, media_type:'tv', status:'currently_airing', start_date:'2020-01-01', genres:[] },
    103: { id:103, title:'Below Minimum', mean:5.99, media_type:'tv', status:'finished_airing', start_date:'2020-01-01', genres:[] },
    107: { id:107, title:'Unscored', mean:null, media_type:'tv', status:'finished_airing', genres:[] }
  };
  try {
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(input);
      assert.equal(url.hostname, 'api.myanimelist.net');
      assert.equal(new Headers(init.headers).get('X-MAL-CLIENT-ID'), '10c609b1753f0054bf6892bac79c864b');
      const detailMatch = url.pathname.match(/^\/v2\/anime\/(\d+)$/);
      if (detailMatch) {
        const id = Number(detailMatch[1]);
        assert.ok(url.searchParams.get('fields').includes('genres'));
        return new Response(JSON.stringify(detailRows[id] || {}), { status: 200, headers: { 'Content-Type':'application/json' } });
      }
      if (/^\/v2\/anime\/season\//.test(url.pathname)) {
        return new Response(JSON.stringify({ data: [
          { node: { id: 101, title: 'Changed Existing Score', mean: 9.9, media_type: 'tv', status: 'finished_airing', start_date: '2020-01-01', genres: [] } },
          { node: { id: 104, title: 'New Monthly Anime', mean: 7.3, media_type: 'tv', status: 'finished_airing', start_date: '2026-11-01', genres: [{ id: 1, name: 'Action' }] } },
          { node: { id: 105, title: 'New Low Score', mean: 5.8, media_type: 'tv', status: 'finished_airing', start_date: '2026-11-02', genres: [] } },
          { node: { id: 106, title: 'Future Anime', mean: 8.0, media_type: 'tv', status: 'not_yet_aired', start_date: '2027-01-01', genres: [] } },
          { node: { id: 108, title: 'Still Airing Monthly', mean: 7.0, media_type: 'tv', status: 'currently_airing', start_date: '2026-11-03', genres: [] } }
        ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error(`Unexpected catalogue API request: ${url.href}`);
    };
    const store = new NimbusCatalogStore(ctx, env);
    let response = await store.fetch(new Request('https://catalog.internal/tick', { method:'POST' }));
    let status = await response.json();
    assert.equal(status.seedStatus, 'initial_recent');
    assert.equal(status.targetCount, 4);
    assert.equal(status.catalogCount, 1, 'only a model-mapped, Finished Airing record with MAL mean >= 6 is inserted');
    assert.equal(status.uniqueIdsChecked, 4, 'each unique model ID receives a real MAL detail response');
    assert.equal(status.uniqueIdsProcessed, 4);
    assert.equal(status.uniqueIdsQualified, 1);
    assert.equal(status.uniqueIdsSkipped, 3);
    assert.equal(status.uniqueIdsPending, 0);
    assert.equal(status.apiRequestCountBuild, 4, 'the request counter counts actual fetch attempts, not ranking rows');
    assert.equal(status.ready, false, 'the complete model scan is not finished until the initial recent-title pass completes');
    assert.equal(status.catalogAvailable, true, 'a usable partial catalogue is available as soon as the first qualified title is saved');

    const stateRows = sql.exec('SELECT mal_id,state,attempts FROM model_target_status ORDER BY mal_id').toArray();
    assert.deepEqual(stateRows.map(row => [Number(row.mal_id), row.state, Number(row.attempts)]), [
      [101, 'CHECKED', 1], [102, 'SKIPPED', 1], [103, 'SKIPPED', 1], [107, 'SKIPPED', 1]
    ]);
    response = await store.fetch(new Request('https://catalog.internal/catalog'));
    assert.equal(response.status, 200, 'a partial catalogue can be used while the remaining model IDs continue scanning in the background');
    const partialSnapshot = await response.json();
    assert.equal(partialSnapshot.data.length, 1);
    assert.equal(partialSnapshot.meta.ready, false, 'catalogue availability is distinct from full model-scan completion');
    response = await store.fetch(new Request('https://catalog.internal/tick', { method:'POST' }));
    status = await response.json();
    assert.equal(status.seedStatus, 'ready', 'the initial recent-title pass completes before the catalogue is published');
    assert.equal(status.ready, true);
    assert.equal(status.catalogAvailable, true);
    assert.equal(status.catalogCount, 2, 'monthly import adds only one new, finished, score-qualified title');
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

// Per-ID errors have a bounded retry budget; 404 is a definitive skip and 500 retries three times.
{
  const database = new DatabaseSync(':memory:');
  const sql = {
    exec(query, ...bindings) {
      const statement = database.prepare(query);
      if (/^\s*SELECT\b/i.test(query)) return { toArray: () => statement.all(...bindings) };
      return statement.run(...bindings);
    }
  };
  const store = new NimbusCatalogStore({ storage: { sql } }, {
    ASSETS: { async fetch() { return new Response(JSON.stringify({ index_to_mal_id:[201,202] })); } }
  });
  const savedFetch = globalThis.fetch;
  let badIdRequests = 0;
  try {
    globalThis.fetch = async input => {
      const url = new URL(input);
      const id = Number(url.pathname.split('/').pop());
      if (id === 201) return new Response('not found', { status:404 });
      if (id === 202) { badIdRequests++; return new Response('temporary upstream failure', { status:500 }); }
      throw new Error('Unexpected MAL ID');
    };
    let status = await (await store.fetch(new Request('https://catalog.internal/tick',{method:'POST'}))).json();
    let states = sql.exec('SELECT mal_id,state,attempts FROM model_target_status ORDER BY mal_id').toArray();
    assert.equal(states[0].state,'SKIPPED','404 is permanently skipped, not retried');
    assert.equal(Number(states[0].attempts),1);
    assert.equal(states[1].state,'NEW','transient error remains retryable');
    assert.equal(Number(states[1].attempts),1);
    assert.equal(status.uniqueIdsSkipped,1);
    assert.equal(status.uniqueIdsPending,1);

    for (let attempt=2; attempt<=3; attempt++) {
      sql.exec("UPDATE model_target_status SET next_attempt_at=0 WHERE mal_id=202");
      sql.exec("UPDATE catalog_meta SET value='0' WHERE key='retryAt'");
      status = await (await store.fetch(new Request('https://catalog.internal/tick',{method:'POST'}))).json();
    }
    states = sql.exec('SELECT mal_id,state,attempts FROM model_target_status ORDER BY mal_id').toArray();
    assert.equal(states[1].state,'ERROR','third failed logical lookup becomes terminal ERROR');
    assert.equal(Number(states[1].attempts),3);
    assert.equal(status.uniqueIdsErrored,1);
    assert.equal(status.uniqueIdsProcessed,2);
    assert.equal(badIdRequests,3,'each of the three per-ID attempts performs one MAL fetch, not four hidden retries');
  } finally {
    globalThis.fetch = savedFetch;
    database.close();
  }
}

// Migration from the earlier ranking-sweep schema preserves already-saved catalog titles
// and makes the old catalogue available while missing model IDs are checked in the background.
{
  const database = new DatabaseSync(':memory:');
  const sql = {
    exec(query, ...bindings) {
      const statement = database.prepare(query);
      if (/^\s*SELECT\b/i.test(query)) return { toArray: () => statement.all(...bindings) };
      return statement.run(...bindings);
    }
  };
  sql.exec('CREATE TABLE catalog_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  sql.exec('CREATE TABLE model_targets (mal_id INTEGER PRIMARY KEY)');
  sql.exec(`CREATE TABLE anime_catalog (mal_id INTEGER PRIMARY KEY, mean REAL NOT NULL, release_date TEXT, payload TEXT NOT NULL, added_at INTEGER NOT NULL)`);
  sql.exec("INSERT INTO catalog_meta(key,value) VALUES ('targetsInitialized','1'),('seedModeVersion','0'),('seedStatus','ready')");
  sql.exec('INSERT INTO model_targets(mal_id) VALUES (301),(302)');
  sql.exec('INSERT INTO anime_catalog VALUES (301,8.5,\'2015-01-01\',?,123)', JSON.stringify({id:301,title:'Existing Saved Title',mean:8.5,status:'finished_airing'}));
  const store = new NimbusCatalogStore({ storage: { sql } }, {});
  await store.initializeTargets();
  const rows = sql.exec('SELECT mal_id,state FROM model_target_status ORDER BY mal_id').toArray();
  assert.deepEqual(rows.map(row=>[Number(row.mal_id),row.state]), [[301,'CHECKED'],[302,'NEW']]);
  const status = store.readStatus();
  assert.equal(status.catalogAvailable,true,'pre-existing cloud data stays available during migration');
  assert.equal(status.ready,false,'new model-ID verification continues independently of catalogue availability');
  database.close();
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

// A Durable Object initialization/fetch exception is surfaced as a structured catalogue error, not opaque HTTP 500.
{
  const failingNamespace = {
    idFromName() { return 'global'; },
    get() { return { async fetch() { throw new Error('test sqlite class migration failure'); } }; }
  };
  const originalError = console.error;
  try {
    console.error = () => {};
    const response = await worker.fetch(new Request('https://nimbus.workers.dev/api/catalog/status'), { NIMBUS_CATALOG: failingNamespace });
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.equal(payload.code, 'NIMBUS_CATALOG_DO_EXCEPTION');
    assert.match(payload.detail, /test sqlite class migration failure/);
  } finally { console.error = originalError; }
}

// SQLite exceptions thrown inside the Durable Object return a structured error body.
{
  const database = new DatabaseSync(':memory:');
  let failStatusRead = false;
  const sql = {
    exec(query, ...bindings) {
      if (failStatusRead && /FROM model_target_status WHERE state='ERROR'/i.test(query)) throw new Error('test sqlite read failure');
      const statement = database.prepare(query);
      if (/^\s*SELECT\b/i.test(query)) return { toArray: () => statement.all(...bindings) };
      return statement.run(...bindings);
    }
  };
  const store = new NimbusCatalogStore({ storage: { sql } }, {});
  failStatusRead = true;
  const originalError = console.error;
  try {
    console.error = () => {};
    const response = await store.fetch(new Request('https://catalog.internal/status'));
    assert.equal(response.status, 500);
    const payload = await response.json();
    assert.equal(payload.code, 'NIMBUS_CATALOG_SQL_ERROR');
    assert.match(payload.detail, /test sqlite read failure/);
  } finally {
    console.error = originalError;
    database.close();
  }
}


// Hybrid scorer: trained model + content bridge for titles outside the 6,000-title catalogue.
{
  const html = fs.readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  for (const needle of ['npDetail', 'pageScrapePausedUntil', 'scanTotal', 'backgroundSafeWait', 'nimbus-background-work', 'nimbusProgress', 'readWithProgress', "NP.update('fill'", "NP.update('catalog'", '/model/bridge.bin', 'extendModel', 'extendModelAsync', 'hybridNew', 'new-mal-hybrid', 'fromNimbusAnime']) assert.ok(html.includes(needle), `index.html is missing ${needle}`);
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
  let extensionYielded = false;
  const extended = await algo.extendModelAsync(model, bridge, [...fresh, { idMal: 20, format: 'TV', genres: [] }].map(algo.fromNimbusAnime), { batchSize: 16, onProgress: () => { extensionYielded = true; } });
  assert.equal(extensionYielded, true, 'large model extension yields progress so Safari can keep the UI responsive');
  assert.equal(extended.added, 3, 'only titles outside the trained catalogue may be added');
  assert.equal(extended.K, model.K + 3);
  const profile = [{ id: 20, rating: 9 }, { id: 1735, rating: 8 }];
  const out = inf.predict(extended, profile);
  const syncExtended = algo.extendModel(model, bridge, [...fresh, { idMal: 20, format: 'TV', genres: [] }].map(algo.fromNimbusAnime));
  const syncOut = inf.predict(syncExtended, profile);
  const added = out.filter((o) => o.id >= 900001);
  assert.equal(added.length, 3);
  for (const o of added) {
    assert.ok(Number.isFinite(o.watched) && o.watched > 0 && o.watched < 1 && o.rating >= 1 && o.rating <= 10);
    const reference = syncOut.find(row => row.id === o.id);
    assert.ok(reference && Math.abs(reference.watched-o.watched)<1e-6 && Math.abs(reference.rating-o.rating)<1e-6,
      'chunked model extension must preserve the original recommendation scores');
  }
  assert.ok(!out.some((o) => o.id === null), 'null mapping slots must not be returned');
}


assert.match(html, /const indexReady=await loadFilterMatchedMALCandidates\(\)/, 'candidate filling awaits shared theme index');
assert.match(html, /await themeIndexTask/, 'initial load awaits shared theme index');
assert.match(html, /drawer-backdrop\s*\{[^}]*pointer-events:\s*none/, 'closed backdrop cannot block click targets');
assert.match(html, /Immediate diagnostic snapshot failed:/, 'diagnostics render fallback content on errors');

const htmlSource = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
assert.match(htmlSource, /CATEGORY_DESCRIPTIONS =/);
assert.match(htmlSource, /year-range-wrap/);

assert.match(html, /\.np\.is-complete \.np-fill\s*\{\s*width:100%;\s*background: var\(--success\)/, 'completed state displays a full green progress bar');
assert.match(html, /classList\.toggle\('is-complete',complete\)/, 'only a finished recommendation process enters the completed state');
{
  const progressCode=html.slice(html.indexOf('const NP='),html.indexOf('// A Worker timer avoids',html.indexOf('const NP=')));
  const testProgress=new Function(`
    const window={},nodes=new Map();
    const make=()=>{const classes=new Set(),attributes=new Map();return {style:{},textContent:'',hidden:false,classes,attributes,classList:{toggle:(key,flag)=>flag?classes.add(key):classes.delete(key),remove:key=>classes.delete(key)},setAttribute:(key,value)=>attributes.set(key,value),removeAttribute:key=>attributes.delete(key)};};
    const document={getElementById(id){if(!nodes.has(id))nodes.set(id,make());return nodes.get(id);}};
    const visibleRecommendationLimit=50;
    const currentBatchIds=Array(40).fill(1),batchFillPendingIds=new Map(),candidateWarmupAttemptsById=new Map();
    let candidateWarmupPromise=null,batchFillPromise=null,candidateWarmupRetryTimer=0,candidateWarmupNextRetryAt=Date.now()+1000;
    ${progressCode}
    const snapshot=()=>({done:document.getElementById('nimbusProgress').classes.has('is-complete'),label:document.getElementById('npPct').textContent,role:document.getElementById('nimbusProgress').attributes.get('role')});
    NP.update('fill','Finding recommendations',1);
    const active=snapshot();
    batchFillPendingIds.set(123,{item:{m:{idMal:123}}});
    candidateWarmupRetryTimer=1;
    NP.finish('fill');
    const retry=snapshot();
    candidateWarmupRetryTimer=0;candidateWarmupAttemptsById.set(123,3);
    NP.render();
    return {active,retry,done:snapshot()};
  `);
  assert.deepEqual(testProgress(),{
    active:{done:false,label:'99 %',role:'progressbar'},
    retry:{done:false,label:'Paused',role:'progressbar'},
    done:{done:true,label:'Done',role:'status'}
  },'100% is reserved for an actually completed search, with a clear confirmation presentation');
}

assert.match(html, /existingById=new Map\(\[\.\.\.grid\.querySelectorAll\(/, 'render reuses keyed recommendation card nodes');
assert.match(html, /grid\.insertBefore\(node,current\)/, 'card reconciliation preserves existing DOM nodes rather than replacing the entire grid');
assert.doesNotMatch(html, /grid\.replaceChildren\(fragment\)/, 'render does not wholesale replace cards and reset hover state');
assert.match(html, /if\(dismissed\(\)\.has\(id\)\)\{stats\.dismissed\+\+;return false;\}/, 'a title hidden during async hydration cannot occupy a recommendation slot');
assert.match(html, /await refreshCurrentBatchForFilters\(\);\s*renderDrawer\(\);/, 'hiding a title/franchise refills the visible recommendation batch');
assert.match(html, /function recoverStalledNimbusRun[\s\S]*?Press Refresh Anime to start it again[\s\S]*?return true;/, 'stalled recovery leaves refresh under explicit user control');

assert.equal(wranglerConfig.durable_objects.bindings[1].name,'NIMBUS_LIST_SYNC');
assert.deepEqual(wranglerConfig.migrations[1].new_sqlite_classes,['NimbusListSyncStore']);
assert.match(html,/watchBtn.innerHTML='<svg class="action-icon"/, 'bookmark uses the common stroke and saved fill styling');
assert.match(html,/requestMALCatalog\(\`\/anime\/\$\{id\}\?fields=id,synopsis\`/, 'descriptions load on demand using official MAL synopsis');
{
  const stores=new Map();
  const ns={idFromName:name=>name,get(name){
    if(!stores.has(name)){
      const memory=new Map();
      const storage={transaction:async fn=>fn({get:async key=>structuredClone(memory.get(key)),put:async(key,value)=>memory.set(key,structuredClone(value))})};
      stores.set(name,new NimbusListSyncStore({storage}));
    }
    return {fetch:(url,init)=>stores.get(name).fetch(new Request(url,init))};
  }};
  const env={NIMBUS_LIST_SYNC:ns};
  const fetchWorker=(path,init)=>worker.fetch(new Request('https://nimbus.workers.dev'+path,init),env);
  const localStorage=()=>{const map=new Map();return {getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)};};
  function browser(lists){
    const state={lists:structuredClone(lists),drop:false};
    state.client=new globalThis.NimbusProfileListSync({
      storage:localStorage(),readLists:()=>state.lists,writeLists:(_user,next)=>{state.lists=next;},
      onUpdate(){},onStatus(){},
      fetcher:async(path,init)=>{const result=await fetchWorker(path,init);if(state.drop){state.drop=false;throw Error('Connection interrupted after save');}return result;}
    });
    return state;
  }
  const pc=browser({plan:[{id:101,title:'Saved on PC'}],hidden:[{id:202,familyIds:[202,203]}]});
  const mobile=browser({plan:[{id:303,title:'Saved on mobile'}],hidden:[]});
  assert.equal(await pc.client.setup('jeky06','',true),true);
  const pairing=pc.client.pairingCode('jeky06');
  assert.match(pairing,/^NIMBUS-/);
  assert.equal(await mobile.client.setup('jeky06',pairing,false),true);
  assert.equal(await pc.client.sync('jeky06'),true);
  assert.deepEqual(new Set(pc.lists.plan.map(x=>x.id)),new Set([101,303]));
  assert.deepEqual(mobile.lists.hidden[0].familyIds,[202,203]);
  // Restore/removal and offline edits from separate devices merge without erasing each other's additions.
  pc.lists.plan=pc.lists.plan.filter(x=>x.id!==101);
  mobile.lists.plan.push({id:404,title:'Mobile addition'});
  assert.equal(await pc.client.sync('jeky06'),true);
  assert.equal(await mobile.client.sync('jeky06'),true);
  await pc.client.sync('jeky06');
  assert.deepEqual(new Set(pc.lists.plan.map(x=>x.id)),new Set([303,404]));
  mobile.lists.hidden=[];await mobile.client.sync('jeky06');await pc.client.sync('jeky06');
  assert.equal(pc.lists.hidden.length,0);
  // A replay after a lost response must not resurrect a title the other device removed.
  pc.lists.plan.push({id:505,title:'Retry me'});pc.drop=true;
  assert.equal(await pc.client.sync('jeky06'),false);
  await mobile.client.sync('jeky06');mobile.lists.plan=mobile.lists.plan.filter(x=>x.id!==505);
  await mobile.client.sync('jeky06');await pc.client.sync('jeky06');
  assert.ok(!pc.lists.plan.some(x=>x.id===505));
  const other=browser({plan:[],hidden:[]});
  assert.equal(await other.client.setup('otheruser',pairing,false),false,'pairing code is scoped to the MAL username');
  assert.equal(other.client.get('otheruser'),null);
  const unauthenticated=await fetchWorker('/api/list-sync?username=jeky06',{method:'POST',body:'{}'});
  assert.equal(unauthenticated.status,401);
  assert.equal((await fetchWorker('/api/list-sync?username=jeky06',{method:'POST',headers:{Authorization:'Bearer '+('1'.repeat(32))},body:JSON.stringify({device:'2'.repeat(32),sequence:0,changes:[],create:false})})).status,404);
}
console.log('Nimbus 128 smoke tests passed.');

{ // Built-in catalogue integrity
  const { gunzipSync } = await import('node:zlib');
  const c = JSON.parse(gunzipSync(fs.readFileSync(new URL('../site/catalog/catalog.json.gz', import.meta.url))));
  assert.equal(c.anime.length, c.count); assert.equal(new Set(c.anime.map(a => a.id)).size, c.count);
  assert.ok(c.count > 31000);
  assert.ok(c.anime.filter(a => a.mean > 0 && a.num_scoring_users > 0).length > 15000);
  assert.ok(c.anime.some(a => a.start_season?.year === 2026 && a.num_scoring_users >= 300));
  console.log('Catalogue OK:', c.count);
}
