import tmdbMapping from './tmdb-mapping.json' with { type: 'json' };
import {handleListSync,NimbusListSyncStore} from './list-sync-store.js';
export {NimbusListSyncStore};
// Nimbus Anime 128 — Cloudflare Worker.
// Public MAL profile import + official MAL API v2 catalogue + trailer lookup (MAL first, Tenrai videos/full fallback).
const MAL_SITE_ORIGIN = 'https://myanimelist.net';
const MAL_API_ORIGIN = 'https://api.myanimelist.net/v2';
// MAL Client ID is a public application identifier (not a password). Keep the fallback
// in Worker code because Cloudflare dashboard secrets/variables can be reset by a build deploy.
const BUILT_IN_MAL_CLIENT_ID = '10c609b1753f0054bf6892bac79c864b';
const NIMBUS_WORKER_MARKER = 'nimbus-anime-128';
const TENRAI_API_ORIGIN = 'https://api.tenrai.org/v1';
const TRAILER_CACHE_TTL = 21600; // Video metadata is stable enough to cache for six hours.
const LIST_PAGE_SIZE = 300;
const MAL_LIST_USER_AGENT = 'Mozilla/5.0 (compatible; NimbusAnime/128.0; +https://myanimelist.net)';
const MAL_API_FIELDS = [
  'id','title','main_picture','alternative_titles','start_date','end_date','synopsis','mean',
  'rank','popularity','num_list_users','num_scoring_users','media_type','status','genres',
  'num_episodes','start_season','broadcast','source','average_episode_duration','rating','studios'
].join(',');
const MAL_DETAIL_FIELDS = `${MAL_API_FIELDS},related_anime,recommendations`;

// Cache policy: refresh the recent-title feed before the browser monthly append-only sync.
const MAL_RECENT_CATALOG_TTL = 2332800;    // 27 days; the browser adds titles every 30 days
const MAL_API_TTL = 86400;                  // 1 day for changing feeds/search results
const MAL_TAXONOMY_TTL = 2592000;           // 30 days
const MAL_GENRE_PAGE_TTL = 2592000;         // 30 days
const MAL_ANIME_PAGE_TTL = 2592000;         // 30 days
const MAL_RELATIONS_TTL = 2592000;          // 30 days

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Nimbus-Worker': NIMBUS_WORKER_MARKER,
      ...extraHeaders
    }
  });
}
function safeUsername(value) {
  const username = String(value || '').trim();
  return /^[A-Za-z0-9_.-]{1,32}$/.test(username) ? username : null;
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function cleanHtmlText(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#0?39;/gi, "'")
    .replace(/&#x27;/gi, "'").replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ').trim();
}
function safeSlug(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}
function parseMALTaxonomyHtml(html) {
  const output = new Map();
  const re = /href\s*=\s*(["'])(?:https?:\/\/myanimelist\.net)?\/anime\/genre\/(\d+)\/([^"'?#]+)[^"']*\1[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = re.exec(String(html || '')))) {
    const id = Number(match[2]);
    const name = cleanHtmlText(match[4]).replace(/\s*\([\d,]+\)$/,'');
    if (!Number.isSafeInteger(id) || id <= 0 || !name || name.length > 80) continue;
    if (!output.has(id)) output.set(id, { id, malId: id, name, type: 'genres', slug: match[3] });
  }
  return [...output.values()];
}
function parseMALGenrePageHtml(html) {
  const output = new Map();
  const source = String(html || '');
  const re = /<a\b([^>]*href\s*=\s*(["'])(?:https?:\/\/myanimelist\.net)?\/anime\/(\d+)\/([^"'?#]*)[^"']*\2[^>]*)>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = re.exec(source))) {
    if (!/\bclass\s*=\s*(["'])[^"']*\blink-title\b[^"']*\1/i.test(match[1])) continue;
    const id = Number(match[3]);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const title = cleanHtmlText(match[5]);
    if (!title || title.length < 2 || title.length > 240) continue;
    const start = Math.max(0, match.index - 1800);
    const end = Math.min(source.length, re.lastIndex + 1800);
    const card = source.slice(start, end);
    const imageMatch = card.match(/(?:data-src|data-srcset|src)\s*=\s*(["'])(https?:\/\/[^"']+\.(?:jpg|jpeg|png|webp)(?:\?[^"']*)?)\1/i);
    const scoreMatch = card.match(/class\s*=\s*(["'][^"']*js-score[^"']*["'])[^>]*>\s*([0-9]+(?:\.[0-9]+)?)/i)
      || card.match(/class\s*=\s*(["'][^"']*score-label[^"']*["'])[^>]*>\s*([0-9]+(?:\.[0-9]+)?)/i);
    const score = scoreMatch ? Number(scoreMatch[2]) : 0;
    const existing = output.get(id) || { id, title, main_picture: { large: imageMatch?.[2] || '' }, mean: score, media_type: '' };
    if (!existing.title || existing.title.startsWith('Anime #')) existing.title = title;
    if (!existing.main_picture?.large && imageMatch?.[2]) existing.main_picture = { large: imageMatch[2] };
    if (!existing.mean && score > 0) existing.mean = score;
    output.set(id, existing);
  }
  return [...output.values()];
}
function hasMALGenreNextPage(html, genreId, currentPage) {
  const source = String(html || '');
  const anchorRe = /<a\b([^>]*)>/gi;
  let match;
  while ((match = anchorRe.exec(source))) {
    const attributes = match[1] || '';
    const hrefMatch = attributes.match(/href\s*=\s*([\"'])(.*?)\1/i);
    if (!hrefMatch) continue;
    try {
      const target = new URL(hrefMatch[2], `${MAL_SITE_ORIGIN}/anime/genre/${genreId}/`);
      if (target.origin !== MAL_SITE_ORIGIN || !target.pathname.startsWith(`/anime/genre/${genreId}/`)) continue;
      const targetPage = Number(target.searchParams.get('page')) || 1;
      if (targetPage > currentPage) return true;
    } catch {}
  }
  return false;
}
function getSeasonAt(date, delta = 0) {
  const month = date.getUTCMonth();
  const currentIndex = month < 3 ? 0 : month < 6 ? 1 : month < 9 ? 2 : 3;
  const names = ['winter', 'spring', 'summer', 'fall'];
  const absolute = date.getUTCFullYear() * 4 + currentIndex + delta;
  const year = Math.floor(absolute / 4);
  const index = ((absolute % 4) + 4) % 4;
  return { year, season: names[index] };
}
function startDateValue(node) {
  const raw = String(node?.start_date || '');
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return parsed;
  const year = Number(node?.start_season?.year);
  const season = String(node?.start_season?.season || '').toLowerCase();
  const month = ({ winter: 0, spring: 3, summer: 6, fall: 9 })[season];
  return Number.isInteger(year) && month !== undefined ? Date.UTC(year, month, 1) : 0;
}
async function maybeCached(cacheKey, ttl, fetcher) {
  let cache;
  try { cache = globalThis.caches?.default; } catch {}
  const key = new Request(`https://nimbus-cache.invalid/${encodeURIComponent(cacheKey)}`);
  if (cache) {
    try { const hit = await cache.match(key); if (hit) return hit; } catch {}
  }
  const response = await fetcher();
  if (cache && response.ok) {
    const cached = new Response(response.clone().body, {
      status: response.status,
      headers: { ...Object.fromEntries(response.headers), 'Cache-Control': `public, max-age=${ttl}` }
    });
    try { await cache.put(key, cached); } catch {}
  }
  return response;
}
const TVMAZE_BACKDROP = /^https:\/\/static\.tvmaze\.com\/uploads\/images\/[a-z_]+\/\d+\/\d+\.(?:jpg|jpeg|png|webp)$/;
const KITSU_BACKDROP = /^https:\/\/media\.kitsu\.app\/anime\/\d+\/cover_image\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp)$/;

async function requestArtworkJson(url, { signal, headers = { Accept: 'application/json' } }) {
  const response = await fetch(url, { headers, signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Artwork provider returned HTTP ${response.status}.`);
  return response.json();
}

async function tvmazeBackdrop(tvdbId) {
  const signal = AbortSignal.timeout(3500);
  const show = await requestArtworkJson(`https://api.tvmaze.com/lookup/shows?thetvdb=${tvdbId}`, { signal });
  if (!Number.isSafeInteger(show?.id) || show.externals?.thetvdb !== tvdbId) return null;

  const images = await requestArtworkJson(`https://api.tvmaze.com/shows/${show.id}/images`, { signal });
  if (!Array.isArray(images)) return null;
  const backgrounds = images
    .filter(image => image?.type === 'background')
    .map(image => image.resolutions?.original)
    .filter(image => image && image.width >= 640 && image.height > 0
      && image.width / image.height >= 1.4 && TVMAZE_BACKDROP.test(image.url));
  return backgrounds[0]?.url ?? null;
}

async function kitsuBackdrop(malId) {
  const url = new URL('https://kitsu.app/api/edge/mappings');
  url.search = new URLSearchParams({
    'filter[externalSite]': 'myanimelist/anime',
    'filter[externalId]': String(malId),
    'include': 'item',
    'fields[anime]': 'coverImage'
  });
  const result = await requestArtworkJson(url, {
    signal: AbortSignal.timeout(3500),
    headers: { Accept: 'application/vnd.api+json' }
  });
  if (!Array.isArray(result?.data) || !Array.isArray(result.included)) return null;
  const ids = new Set(result.data
    .filter(row => row?.attributes?.externalSite === 'myanimelist/anime'
      && row.attributes.externalId === String(malId) && row.relationships?.item?.data?.type === 'anime')
    .map(row => row.relationships.item.data.id));
  if (ids.size !== 1) return null;

  const cover = result.included.find(row => row?.type === 'anime' && ids.has(row.id))?.attributes?.coverImage;
  if (!cover) return null;
  for (const size of ['small', 'large', 'tiny']) {
    const dimensions = cover.meta?.dimensions?.[size];
    if (dimensions?.width >= 640 && dimensions.height > 0
      && dimensions.width / dimensions.height >= 1.4 && KITSU_BACKDROP.test(cover[size])) return cover[size];
  }
  return null;
}

async function tmdbBackdrop(target, token) {
  const result = await requestArtworkJson(`https://api.themoviedb.org/3/${target}/images`, {
    signal: AbortSignal.timeout(3500),
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
  });
  const usable = (Array.isArray(result?.backdrops) ? result.backdrops : [])
    .filter(image => image && /^\/[A-Za-z0-9]+\.(?:jpg|jpeg|png|webp)$/.test(image.file_path)
      && image.width >= 640 && image.height > 0 && image.width / image.height >= 1.4);
  // TMDB lists the highest-ranked artwork first. Prefer images without text.
  const backdrop = usable.find(image => image.iso_639_1 == null) || usable[0];
  return backdrop ? `https://image.tmdb.org/t/p/w780${backdrop.file_path}` : null;
}

async function handleFeaturedBackdrop(id, env) {
  const token = String(env?.TMDB_READ_ACCESS_TOKEN || '').trim();
  const target = tmdbMapping.titles[id];
  const tvdbId = tmdbMapping.tvdb[id];
  const hasTmdb = Boolean(token && target);
  return maybeCached(`featured-backdrop-v2-${id}-${hasTmdb}`, 3600, async () => {
    const providers = [];
    if (hasTmdb) providers.push(() => tmdbBackdrop(target, token));
    if (tvdbId) providers.push(() => tvmazeBackdrop(tvdbId));
    providers.push(() => kitsuBackdrop(id));

    let temporaryFailure = false;
    for (const findBackdrop of providers) {
      try {
        const backdropUrl = await findBackdrop();
        if (backdropUrl) return json({ backdropUrl }, 200, { 'Cache-Control': 'public, max-age=3600' });
      } catch {
        temporaryFailure = true;
      }
    }
    return temporaryFailure ? json({ backdropUrl: null }, 502)
      : json({ backdropUrl: null }, 200, { 'Cache-Control': 'public, max-age=3600' });
  });
}

async function handleMalList(url) {
  const username = safeUsername(url.searchParams.get('username'));
  const status = String(url.searchParams.get('status') || '').toLowerCase();
  const statusCode = status === 'watching' ? 1 : status === 'completed' ? 2 : status === 'dropped' ? 4 : 0;
  const offset = Number(url.searchParams.get('offset') || 0);
  if (!username) return json({ message: 'A valid public MyAnimeList username is required.' }, 400);
  if (!statusCode) return json({ message: 'Only watching, completed and dropped lists are supported.' }, 400);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 300000 || offset % LIST_PAGE_SIZE !== 0) {
    return json({ message: 'The list offset is invalid.' }, 400);
  }
  const upstreamUrl = new URL(`/animelist/${encodeURIComponent(username)}/load.json`, MAL_SITE_ORIGIN);
  upstreamUrl.searchParams.set('status', String(statusCode));
  upstreamUrl.searchParams.set('offset', String(offset));
  try {
    const upstream = await fetch(upstreamUrl, {
      headers: { Accept: 'application/json, text/plain, */*', 'User-Agent': MAL_LIST_USER_AGENT },
      cf: { cacheTtl: 120, cacheEverything: true }
    });
    if (!upstream.ok) {
      const detail = (await upstream.text()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
      return json({ message: `MyAnimeList public list returned HTTP ${upstream.status}${detail ? `: ${detail}` : '.'}`, upstreamStatus: upstream.status }, upstream.status);
    }
    let rows;
    try { rows = await upstream.json(); } catch { return json({ message: 'MyAnimeList did not return its public list as JSON.' }, 502); }
    if (!Array.isArray(rows)) return json({ message: 'MyAnimeList returned an unexpected public-list format.' }, 502);
    const data = rows.map(row => {
      const id = Number(row?.anime_id);
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      return {
        node: {
          id,
          title: String(row?.anime_title || `Anime #${id}`),
          main_picture: { large: String(row?.anime_image_path || '') },
          media_type: String(row?.anime_media_type_string || '').toLowerCase()
        },
        list_status: { status, score: Math.max(0, Math.min(10, Number(row?.score) || 0)) }
      };
    }).filter(Boolean);
    const next = rows.length >= LIST_PAGE_SIZE
      ? `${MAL_SITE_ORIGIN}/animelist/${encodeURIComponent(username)}/load.json?status=${statusCode}&offset=${offset + LIST_PAGE_SIZE}`
      : null;
    return json({ data, paging: { next }, source: 'MyAnimeList public list' }, 200, {
      'Cache-Control': 'public, max-age=60', 'X-Nimbus-List-Status': status
    });
  } catch {
    return json({ message: 'Could not connect to the MyAnimeList public list. It may be temporarily unavailable or private.' }, 502);
  }
}

async function malApiFetch(path, params, env, onAttempt = null, maxAttempts = 4) {
  const clientId = String(env?.MAL_CLIENT_ID || env?.MAL_API_CLIENT_ID || BUILT_IN_MAL_CLIENT_ID).trim();
  if (!clientId) {
    const error = new Error('The official MyAnimeList API is not configured. This build is missing its built-in MAL Client ID; deploy the complete Nimbus Worker source.');
    error.status = 503;
    throw error;
  }
  const target = new URL(`${MAL_API_ORIGIN}${path}`);
  for (const [key, value] of Object.entries(params || {})) if (value !== undefined && value !== null && value !== '') target.searchParams.set(key, String(value));
  const upstreamCacheTtl = /^\/anime\/\d+$/.test(path) ? MAL_ANIME_PAGE_TTL : MAL_API_TTL;
  let lastError;
  const requestAttempts = Math.max(1, Math.min(4, Number(maxAttempts) || 4));
  for (let attempt = 0; attempt < requestAttempts; attempt++) {
    let response;
    try {
      if (typeof onAttempt === 'function') await onAttempt();
      response = await fetch(target, {
        headers: { Accept: 'application/json', 'X-MAL-CLIENT-ID': clientId, 'User-Agent': 'NimbusAnime/128.0' },
        cf: { cacheTtl: upstreamCacheTtl, cacheEverything: true }
      });
    } catch (error) {
      lastError = new Error(`Could not connect to the official MyAnimeList API: ${error?.message || 'network error'}`);
      lastError.status = 502;
      if (attempt < requestAttempts - 1) { await delay(700 * (attempt + 1)); continue; }
      throw lastError;
    }
    if (response.ok) return response;
    const text = await response.text();
    let details = {};
    try { details = JSON.parse(text); } catch {}
    const message = String(details?.message || details?.error || text || `HTTP ${response.status}`).replace(/\s+/g, ' ').slice(0, 280);
    lastError = new Error(`Official MyAnimeList API returned HTTP ${response.status}: ${message}`);
    lastError.status = response.status;
    if (response.status === 429 && attempt < requestAttempts - 1) {
      const retryAfter = Number(response.headers.get('Retry-After'));
      await delay(Math.max(2000, Math.min(15000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 4000 * (attempt + 1))));
      continue;
    }
    if ([502, 503, 504].includes(response.status) && attempt < requestAttempts - 1) { await delay(1000 * (attempt + 1)); continue; }
    throw lastError;
  }
  throw lastError || new Error('Official MyAnimeList API request failed.');
}
async function malApiJson(path, params, env, onAttempt = null, maxAttempts = 4) {
  const response = await malApiFetch(path, params, env, onAttempt, maxAttempts);
  let payload;
  try { payload = await response.json(); } catch { const error = new Error('The official MyAnimeList API returned invalid JSON.'); error.status = 502; throw error; }
  return payload;
}
function isFinishedMALAnime(node) {
  return String(node?.status || '').trim().toLowerCase().replace(/_/g, ' ') === 'finished airing';
}
async function handleRecentCatalog(url, env, onApiAttempt = null) {
  const limit = Math.max(100, Math.min(10000, Number(url.searchParams.get('limit')) || 10000));
  const cacheKey = `recent-catalog-v5-expanded-finished-score6-${limit}`;
  return maybeCached(cacheKey, MAL_RECENT_CATALOG_TTL, async () => {
    const now = Date.now();
    // Scan 24 seasonal snapshots, then choose by actual release date. Only
    // Finished Airing titles with a score of 6.0+ are returned to Nimbus.
    const seasons = Array.from({ length: 24 }, (_, index) => getSeasonAt(new Date(), 1 - index));
    const jobs = seasons.map(season => ({
      path: `/anime/season/${season.year}/${season.season}`,
      params: { limit: 500, offset: 0, sort: 'anime_num_list_users', fields: MAL_API_FIELDS }
    }));
    const collected = new Map();
    const errors = [];
    let cursor = 0;
    async function worker() {
      while (cursor < jobs.length) {
        const index = cursor++;
        const job = jobs[index];
        try {
          const payload = await malApiJson(job.path, job.params, env, onApiAttempt);
          for (const row of Array.isArray(payload?.data) ? payload.data : []) {
            const node = row?.node || row;
            const id = Number(node?.id);
            if (Number.isSafeInteger(id) && id > 0) collected.set(id, node);
          }
        } catch (error) { errors.push(error); }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    const qualified = [...collected.values()].filter(node => {
      const mean = Number(node?.mean);
      const releasedAt = startDateValue(node);
      return Number.isFinite(mean) && mean >= 6 && isFinishedMALAnime(node) && releasedAt > 0 && releasedAt <= now;
    });
    qualified.sort((a, b) => {
      const dateDiff = startDateValue(b) - startDateValue(a);
      if (dateDiff) return dateDiff;
      return Number(b?.id || 0) - Number(a?.id || 0);
    });
    const rows = qualified.slice(0, limit);
    if (!rows.length) {
      const error = errors[0] || new Error('MyAnimeList returned no released anime rated 6.0 or higher.');
      const status = error.status || 502;
      return json({ message: error.message, source: 'official MyAnimeList API v2' }, status);
    }
    return json({
      data: rows,
      meta: {
        source: 'official MyAnimeList API v2',
        requested: limit,
        returned: rows.length,
        scanned: collected.size,
        qualified: qualified.length,
        minimumMean: 6,
        onlyReleased: true,
        onlyFinished: true,
        orderedBy: 'start_date_desc',
        seasonsScanned: seasons,
        failedRequests: errors.length,
        updatedAt: new Date().toISOString()
      }
    }, 200, { 'Cache-Control': `public, max-age=${MAL_RECENT_CATALOG_TTL}`, 'X-Nimbus-Catalog-Source': 'official MyAnimeList API v2' });
  });
}
async function handleMALTaxonomy() {
  return maybeCached('mal-taxonomy-v3', MAL_TAXONOMY_TTL, async () => {
    try {
      const upstream = await fetch(`${MAL_SITE_ORIGIN}/anime.php`, {
        headers: { Accept: 'text/html', 'User-Agent': MAL_LIST_USER_AGENT },
        cf: { cacheTtl: MAL_TAXONOMY_TTL, cacheEverything: true }
      });
      if (!upstream.ok) return json({ message: `MyAnimeList taxonomy page returned HTTP ${upstream.status}.` }, upstream.status);
      const html = await upstream.text();
      const data = parseMALTaxonomyHtml(html);
      if (!data.length) return json({ message: 'Could not read the genre and theme list from MyAnimeList.' }, 502);
      return json({ data, source: 'MyAnimeList website taxonomy' }, 200, { 'Cache-Control': `public, max-age=${MAL_TAXONOMY_TTL}` });
    } catch {
      return json({ message: 'Could not load the genre and theme list directly from MyAnimeList.' }, 502);
    }
  });
}
async function handleMALGenrePage(id, url) {
  const page = Math.max(1, Math.min(200, Number(url.searchParams.get('page')) || 1));
  const name = String(url.searchParams.get('name') || '').slice(0, 80);
  const slug = safeSlug(name) || 'Anime';
  return maybeCached(`mal-genre-page-v5-${id}-${page}`, MAL_GENRE_PAGE_TTL, async () => {
    try {
      const upstream = await fetch(`${MAL_SITE_ORIGIN}/anime/genre/${id}/${slug}?page=${page}`, {
        headers: { Accept: 'text/html', 'User-Agent': MAL_LIST_USER_AGENT },
        cf: { cacheTtl: MAL_GENRE_PAGE_TTL, cacheEverything: true }
      });
      if (!upstream.ok) return json({ message: `MyAnimeList genre page returned HTTP ${upstream.status}.` }, upstream.status);
      const html = await upstream.text();
      const data = parseMALGenrePageHtml(html);
      // A zero-row parse is not automatically an end-of-list: MAL can serve a
      // challenge/error shell after a layout change or rate limit. Require the
      // expected genre-page identity before the browser accepts an empty page.
      const genrePath = new RegExp(`/anime/genre/${id}/`, 'i');
      const hasMALTitle = /<title\b[^>]*>[\s\S]*?myanimelist/i.test(html);
      const pageValid = data.length > 0 || (hasMALTitle && genrePath.test(html));
      const hasNextPage = hasMALGenreNextPage(html, id, page);
      return json({ data, page, genreId: id, genreName: name, empty: data.length === 0, pageValid, hasNextPage, source: 'MyAnimeList genre page' }, 200, { 'Cache-Control': `public, max-age=${MAL_GENRE_PAGE_TTL}` });
    } catch {
      return json({ message: 'Could not load the selected genre directly from MyAnimeList.' }, 502);
    }
  });
}
async function handleMALAnimePage(id) {
  return maybeCached(`mal-anime-page-v2-${id}`, MAL_ANIME_PAGE_TTL, async () => {
    try {
      const upstream = await fetch(`${MAL_SITE_ORIGIN}/anime/${id}`, {
        headers: { Accept: 'text/html', 'User-Agent': MAL_LIST_USER_AGENT },
        cf: { cacheTtl: MAL_ANIME_PAGE_TTL, cacheEverything: true }
      });
      if (!upstream.ok) return json({ message: `MyAnimeList anime page returned HTTP ${upstream.status}.` }, upstream.status);
      const html = await upstream.text();
      return new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': `public, max-age=${MAL_ANIME_PAGE_TTL}`, 'X-Nimbus-Worker': NIMBUS_WORKER_MARKER }
      });
    } catch {
      return json({ message: 'Could not load the anime page directly from MyAnimeList.' }, 502);
    }
  });
}

function extractYouTubeId(value) {
  const raw = String(value || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;/gi, '&');
  const patterns = [
    /(?:youtube(?:-nocookie)?\.com\/(?:embed|shorts|live)\/)([A-Za-z0-9_-]{11})/i,
    /youtube\.com\/watch\?[^\s"'<>]*?\bv=([A-Za-z0-9_-]{11})/i,
    /youtu\.be\/([A-Za-z0-9_-]{11})/i
  ];
  for (const pattern of patterns) { const match = raw.match(pattern); if (match) return match[1]; }
  return /^[A-Za-z0-9_-]{11}$/.test(raw) ? raw : '';
}
function parseMALVideoPage(html) {
  const source = String(html || '')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/\\u003D/gi, '=')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/gi, '&');
  const found = new Map();
  const patterns = [
    /(?:youtube(?:-nocookie)?\.com\/(?:embed|shorts|live)\/)([A-Za-z0-9_-]{11})/gi,
    /youtube\.com\/watch\?[^\s"'<>]*?\bv=([A-Za-z0-9_-]{11})/gi,
    /youtu\.be\/([A-Za-z0-9_-]{11})/gi
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source)) !== null) {
      const videoId = match[1];
      if (found.has(videoId)) continue;
      const snippet = source.slice(Math.max(0, match.index - 1100), Math.min(source.length, match.index + 220));
      const titleMatch = snippet.match(/(?:data-title|aria-label|title)\s*=\s*(["'])([^"']{2,160})\1/i);
      let title = titleMatch?.[2] || `Trailer ${found.size + 1}`;
      title = cleanHtmlText(title).slice(0, 160) || `Trailer ${found.size + 1}`;
      found.set(videoId, {
        title,
        videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
        imageUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        embeddable: true,
        source: 'MyAnimeList'
      });
      if (found.size >= 8) return [...found.values()];
    }
  }
  return [...found.values()];
}
function normalizeTenraiPromo(entry, index) {
  const trailer = entry?.trailer || entry?.video || entry || {};
  const videoId = extractYouTubeId(trailer?.youtube_id || trailer?.youtubeId || trailer?.embed_url || trailer?.url);
  if (!videoId) return null;
  const image = trailer?.images || {};
  return {
    title: cleanHtmlText(trailer?.title || entry?.title || `Trailer ${index + 1}`).slice(0, 160),
    videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
    imageUrl: String(image?.maximum_image_url || image?.large_image_url || image?.medium_image_url || image?.image_url || image?.small_image_url || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`),
    embeddable: trailer?.embeddable !== false,
    source: 'Tenrai'
  };
}
async function fetchMALTrailerPromos(id) {
  const response = await fetch(`${MAL_SITE_ORIGIN}/anime/${id}/video`, {
    headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': MAL_LIST_USER_AGENT },
    signal: AbortSignal.timeout(8000),
    cf: { cacheTtl: TRAILER_CACHE_TTL, cacheEverything: true }
  });
  if (!response.ok) throw new Error(`MAL video page returned HTTP ${response.status}.`);
  return parseMALVideoPage(await response.text());
}
async function fetchTenraiTrailerPromos(id) {
  // Tenrai exposes both a video collection and a single main trailer on its full anime record.
  // Try the collection first, then the full record, because some entries only have trailer metadata there.
  const requestJson = async (path) => {
    const response = await fetch(`${TENRAI_API_ORIGIN}${path}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'NimbusAnime/128.0 (trailer lookup)' },
      signal: AbortSignal.timeout(8000),
      cf: { cacheTtl: TRAILER_CACHE_TTL, cacheEverything: true }
    });
    if (!response.ok) throw new Error(`Tenrai trailer endpoint returned HTTP ${response.status}.`);
    return response.json();
  };
  let videosError = '';
  try {
    const payload = await requestJson(`/anime/${id}/videos`);
    const data = payload?.data || payload;
    const rows = Array.isArray(data?.promo) ? data.promo : Array.isArray(data?.promos) ? data.promos : [];
    const promos = rows.map(normalizeTenraiPromo).filter(Boolean).slice(0, 8);
    if (promos.length) return promos;
  } catch (error) { videosError = error?.message || 'Tenrai video list failed.'; }

  try {
    const payload = await requestJson(`/anime/${id}/full`);
    const data = payload?.data || payload;
    const mainTrailer = normalizeTenraiPromo(data?.trailer, 0);
    if (mainTrailer) return [mainTrailer];
  } catch (error) {
    if (!videosError) videosError = error?.message || 'Tenrai full anime lookup failed.';
  }
  if (videosError) throw new Error(videosError);
  return [];
}
async function handleAnimeTrailers(id) {
  if (!Number.isSafeInteger(id) || id <= 0) return json({ message: 'A valid MAL anime ID is required.', promos: [] }, 400);
  return maybeCached(`anime-trailers-v1-${id}`, TRAILER_CACHE_TTL, async () => {
    let malError = '';
    try {
      const promos = await fetchMALTrailerPromos(id);
      if (promos.length) return json({ promos, source: 'MyAnimeList' }, 200, { 'Cache-Control': `public, max-age=${TRAILER_CACHE_TTL}` });
      malError = 'MyAnimeList did not list a YouTube trailer for this anime.';
    } catch (error) { malError = error?.message || 'MyAnimeList trailer lookup failed.'; }

    try {
      const promos = await fetchTenraiTrailerPromos(id);
      if (promos.length) return json({ promos, source: 'Tenrai fallback', fallback: true, malMessage: malError }, 200, { 'Cache-Control': `public, max-age=${TRAILER_CACHE_TTL}` });
      return json({ promos: [], source: 'none', message: 'No trailer was listed by MyAnimeList or its trailer fallback.', malMessage: malError }, 200, { 'Cache-Control': `public, max-age=${Math.min(TRAILER_CACHE_TTL, 3600)}` });
    } catch (error) {
      return json({ promos: [], source: 'none', message: 'Could not retrieve trailer information from MyAnimeList or the fallback provider.', malMessage: malError, fallbackMessage: error?.message || 'Trailer fallback unavailable.' }, 200, { 'Cache-Control': 'public, max-age=900' });
    }
  });
}
function allowedCatalogPath(path) {
  return path === '/recent' || path === '/taxonomy'
    || /^\/genre\/\d+$/.test(path)
    || /^\/anime\/\d+$/.test(path)
    || /^\/anime\/\d+\/relations$/.test(path)
    || /^\/anime\/\d+\/franchise$/.test(path)
    || /^\/anime\/ranking$/.test(path)
    || /^\/anime\/season\/\d{4}\/(?:winter|spring|summer|fall)$/.test(path);
}
async function handleMalCatalog(request, url, env) {
  if (request.method !== 'GET') return json({ message: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' });
  const path = url.pathname.replace(/^\/api\/mal-catalog/, '') || '/';
  if (!allowedCatalogPath(path)) return json({ message: 'This MyAnimeList catalogue route is not available.' }, 404);
  if (path === '/recent') return handleRecentCatalog(url, env);
  if (path === '/taxonomy') return handleMALTaxonomy();
  const genreMatch = path.match(/^\/genre\/(\d+)$/);
  if (genreMatch) return handleMALGenrePage(Number(genreMatch[1]), url);
  const relationMatch = path.match(/^\/anime\/(\d+)\/relations$/);
  try {
    if (relationMatch) {
      const id = Number(relationMatch[1]);
      const payload = await malApiJson(`/anime/${id}`, { fields: 'id,title,media_type,related_anime' }, env);
      if (!Array.isArray(payload?.related_anime)) return json({ message: 'MyAnimeList did not return anime relations.' }, 502);
      const relations = payload.related_anime.map(entry => ({
        relation: String(entry?.relation_type || entry?.relation || ''),
        malId: Number(entry?.node?.id || entry?.id),
        type: 'anime',
        mediaType: String(entry?.node?.media_type || entry?.node?.type || '').toUpperCase(),
        title: String(entry?.node?.title || entry?.title || '')
      })).filter(item => Number.isSafeInteger(item.malId) && item.malId > 0);
      return json({ relations, source: 'official MyAnimeList API v2' }, 200, { 'Cache-Control': `public, max-age=${MAL_RELATIONS_TTL}` });
    }
    const franchiseMatch = path.match(/^\/anime\/(\d+)\/franchise$/);
    if (franchiseMatch) {
      const rootId = Number(franchiseMatch[1]);
      const cacheKey = `mal-anime-franchise-v1-${rootId}`;
      const cacheRequest = new Request(`https://nimbus-cache.invalid/${encodeURIComponent(cacheKey)}`);
      let cache;
      try { cache = globalThis.caches?.default; } catch {}
      if (cache) {
        try {
          const cached = await cache.match(cacheRequest);
          if (cached) return cached;
        } catch {}
      }

      // Walk MAL's anime-to-anime relation graph. This catches multi-season series,
      // side stories, spin-offs and alternate versions even when their titles differ.
      const maxTitles = 60;
      const maxDepth = 5;
      const concurrency = 3;
      const visited = new Set([rootId]);
      const queue = [{ id: rootId, depth: 0 }];
      const titles = new Map();
      const relations = [];
      let rootTitle = `Anime #${rootId}`;
      let firstError = null;
      let truncated = false;

      while (queue.length) {
        const depth = queue[0].depth;
        const batch = [];
        while (queue.length && queue[0].depth === depth && batch.length < concurrency) batch.push(queue.shift());
        const fetched = await Promise.all(batch.map(async item => {
          try {
            const payload = await malApiJson(`/anime/${item.id}`, { fields: 'id,title,media_type,related_anime' }, env);
            return { ...item, payload };
          } catch (error) {
            return { ...item, error };
          }
        }));

        for (const result of fetched) {
          if (result.error) {
            firstError ||= result.error;
            continue;
          }
          const nodeTitle = String(result.payload?.title || '').trim();
          if (result.id === rootId && nodeTitle) rootTitle = nodeTitle;
          const rows = Array.isArray(result.payload?.related_anime) ? result.payload.related_anime : [];
          for (const entry of rows) {
            const node = entry?.node || entry;
            const relatedId = Number(node?.id || entry?.id);
            if (!Number.isSafeInteger(relatedId) || relatedId <= 0 || relatedId === result.id) continue;
            const title = String(node?.title || entry?.title || `Anime #${relatedId}`);
            const relation = String(entry?.relation_type || entry?.relation || 'related');
            if (relatedId !== rootId) titles.set(relatedId, title);
            relations.push({ from: result.id, to: relatedId, relation });
            if (!visited.has(relatedId)) {
              if (visited.size >= maxTitles || result.depth >= maxDepth) {
                truncated = true;
                continue;
              }
              visited.add(relatedId);
              queue.push({ id: relatedId, depth: result.depth + 1 });
            }
          }
        }
      }

      if (firstError || truncated) {
        return json({
          message: firstError?.message || 'The MyAnimeList relation graph exceeded Nimbus limits.',
          rootId, rootTitle, ids: [rootId, ...titles.keys()], count: visited.size,
          complete: false, truncated, source: 'official MyAnimeList API v2'
        }, 502);
      }
      const payload = {
        rootId, rootTitle,
        ids: [rootId, ...titles.keys()],
        titles: [...titles].map(([id, title]) => ({ id, title })),
        relations, count: visited.size, complete: true,
        source: 'official MyAnimeList API v2'
      };
      const response = json(payload, 200, { 'Cache-Control': `public, max-age=${MAL_RELATIONS_TTL}` });
      if (cache) {
        try { await cache.put(cacheRequest, response.clone()); } catch {}
      }
      return response;
    }
    const params = {};
    const allowedParams = new Set(['limit', 'offset', 'fields', 'sort', 'ranking_type', 'nsfw']);
    for (const [key, value] of url.searchParams.entries()) {
      if (!allowedParams.has(key)) return json({ message: `Unsupported official MAL API parameter: ${key}` }, 400);
      if (value.length > 500) return json({ message: 'A catalogue query parameter is too long.' }, 400);
      params[key] = value;
    }
    if (/^\/anime\/\d+$/.test(path) && !params.fields) params.fields = MAL_DETAIL_FIELDS;
    if (/^\/anime\/season\//.test(path) && !params.fields) params.fields = MAL_API_FIELDS;
    const routeCacheTtl = /^\/anime\/\d+$/.test(path) ? MAL_ANIME_PAGE_TTL : MAL_API_TTL;
    return maybeCached(`mal-api-v2-${path}-${new URLSearchParams(params).toString()}`, routeCacheTtl, async () => {
      try {
        const upstream = await malApiFetch(path, params, env);
        const body = await upstream.text();
        return new Response(body, {
          status: upstream.status,
          headers: {
            'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${routeCacheTtl}`,
            'X-Content-Type-Options': 'nosniff',
            'X-Nimbus-Worker': NIMBUS_WORKER_MARKER,
            'X-Nimbus-Catalog-Source': 'official MyAnimeList API v2'
          }
        });
      } catch (error) {
        return json({ message: error?.message || 'Official MyAnimeList API request failed.' }, error?.status || 502);
      }
    });
  } catch (error) {
    return json({ message: error?.message || 'Official MyAnimeList API request failed.' }, error?.status || 502);
  }
}

// Persistent server-side anime index. Each trained-model MAL ID is checked once,
// with durable per-ID status and bounded retries. Cron runs this independently of Safari.
const NIMBUS_CATALOG_OBJECT_NAME = 'global-anime-catalog';
const CATALOG_TARGETS_PER_TICK = 20;
const CATALOG_DETAIL_INTERVAL_MS = 1050;
const CATALOG_SEED_RETRY_MS = 5 * 60 * 1000;
const CATALOG_MONTHLY_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const CATALOG_MONTHLY_LIMIT = 10000;
const CATALOG_RECENT_VERSION = 'v5-expanded-10000';
const CATALOG_MAX_TARGET_ATTEMPTS = 3;

export class NimbusCatalogStore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.statusCache = null;
    this.statusCacheAt = 0;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS catalog_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS model_targets (mal_id INTEGER PRIMARY KEY)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS model_target_status (
      mal_id INTEGER PRIMARY KEY,
      state TEXT NOT NULL DEFAULT 'NEW',
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER NOT NULL DEFAULT 0,
      last_checked_at INTEGER,
      last_error TEXT,
      updated_at INTEGER NOT NULL DEFAULT 0
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS anime_catalog (
      mal_id INTEGER PRIMARY KEY,
      mean REAL NOT NULL,
      release_date TEXT,
      payload TEXT NOT NULL,
      added_at INTEGER NOT NULL
    )`);
    // Indexes keep status polling and incremental catalogue reads proportional to the
    // requested rows instead of scanning the full 6k+ row tables every minute.
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_model_status_state_due ON model_target_status(state, next_attempt_at, mal_id)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_model_status_state_updated ON model_target_status(state, updated_at DESC)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_anime_catalog_added_at ON anime_catalog(added_at, mal_id)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS idx_anime_catalog_release_date ON anime_catalog(release_date DESC, mal_id DESC)');
    // One-time cleanup: older builds could have stored currently-airing titles.
    if (this.getMeta('finishedOnlyVersion', '0') !== '1') {
      const rows = this.sql.exec('SELECT mal_id, payload FROM anime_catalog').toArray();
      let removed = 0;
      for (const row of rows) {
        let node = {};
        try { node = JSON.parse(row.payload); } catch {}
        if (!isFinishedMALAnime(node)) {
          this.sql.exec('DELETE FROM anime_catalog WHERE mal_id = ?', Number(row.mal_id));
          removed++;
        }
      }
      this.setMeta('finishedOnlyVersion', '1');
      if (removed) this.setMeta('finishedFilterAppliedAt', Date.now());
    }
    this.ensureCatalogStats();
  }

  getOperationalStats() {
    try {
      const value = JSON.parse(this.getMeta('operationalStats', '{}'));
      return {
        targetCount: Math.max(0, Number(value.targetCount) || 0),
        catalogCount: Math.max(0, Number(value.catalogCount) || 0),
        lastUpdatedAt: Math.max(0, Number(value.lastUpdatedAt) || 0),
        stateCounts: {
          NEW: Math.max(0, Number(value.stateCounts?.NEW) || 0),
          CHECKED: Math.max(0, Number(value.stateCounts?.CHECKED) || 0),
          SKIPPED: Math.max(0, Number(value.stateCounts?.SKIPPED) || 0),
          ERROR: Math.max(0, Number(value.stateCounts?.ERROR) || 0)
        },
        apiRequestCount: Math.max(0, Number(value.apiRequestCount) || 0),
        apiRequestCountBuild: Math.max(0, Number(value.apiRequestCountBuild) || 0),
        lastApiRequestAt: Math.max(0, Number(value.lastApiRequestAt) || 0),
        lastModelId: Math.max(0, Number(value.lastModelId) || 0),
        lastModelLookupAt: Math.max(0, Number(value.lastModelLookupAt) || 0)
      };
    } catch {
      return { targetCount:0, catalogCount:0, lastUpdatedAt:0, stateCounts:{NEW:0,CHECKED:0,SKIPPED:0,ERROR:0}, apiRequestCount:0, apiRequestCountBuild:0, lastApiRequestAt:0, lastModelId:0, lastModelLookupAt:0 };
    }
  }

  saveOperationalStats(stats) {
    this.setMeta('operationalStats', JSON.stringify(stats));
  }

  ensureCatalogStats() {
    const stats = this.getOperationalStats();
    if (this.getMeta('catalogStatsVersion', '0') === '2') return;
    const row = this.sql.exec('SELECT COUNT(*) AS count, COALESCE(MAX(added_at), 0) AS updated_at FROM anime_catalog').toArray()[0] || {};
    stats.catalogCount = Number(row.count) || 0;
    stats.lastUpdatedAt = Number(row.updated_at) || 0;
    stats.apiRequestCount = Number(this.getMeta('apiRequestCount', 0)) || stats.apiRequestCount;
    stats.apiRequestCountBuild = Number(this.getMeta('apiRequestCountBuild', 0)) || stats.apiRequestCountBuild;
    stats.lastApiRequestAt = Number(this.getMeta('lastApiRequestAt', 0)) || stats.lastApiRequestAt;
    this.saveOperationalStats(stats);
    this.setMeta('catalogStatsVersion', '2');
  }

  ensureTargetStats() {
    if (this.getMeta('targetStatsVersion', '0') === '2') return;
    const stateRows = this.sql.exec('SELECT state, COUNT(*) AS count FROM model_target_status GROUP BY state').toArray();
    const stats = this.getOperationalStats();
    stats.stateCounts = { NEW:0, CHECKED:0, SKIPPED:0, ERROR:0 };
    for (const row of stateRows) if (Object.hasOwn(stats.stateCounts, row.state)) stats.stateCounts[row.state] = Number(row.count) || 0;
    stats.targetCount = Number(this.sql.exec('SELECT COUNT(*) AS count FROM model_targets').toArray()[0]?.count) || 0;
    this.saveOperationalStats(stats);
    this.setMeta('targetStatsVersion', '2');
    this.setMeta('targetCount', stats.targetCount);
  }

  getMeta(key, fallback = '') {
    const row = this.sql.exec('SELECT value FROM catalog_meta WHERE key = ?', key).toArray()[0];
    return row ? row.value : fallback;
  }

  setMeta(key, value) {
    this.statusCache = null;
    this.statusCacheAt = 0;
    this.sql.exec(
      'INSERT INTO catalog_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key, String(value)
    );
  }

  recordApiAttempt(modelId = 0) {
    const stats = this.getOperationalStats();
    const now = Date.now();
    stats.apiRequestCount++;
    stats.apiRequestCountBuild++;
    stats.lastApiRequestAt = now;
    if (Number.isSafeInteger(Number(modelId)) && Number(modelId) > 0) {
      stats.lastModelId = Number(modelId);
      stats.lastModelLookupAt = now;
    }
    this.saveOperationalStats(stats);
  }

  readStatus(force = false) {
    const now = Date.now();
    if (!force && this.statusCache && now - this.statusCacheAt < 5000) return JSON.parse(JSON.stringify(this.statusCache));
    const stats = this.getOperationalStats();
    const counts = stats.stateCounts;
    const seedStatus = this.getMeta('seedStatus', 'queued');
    const uniqueIdsChecked = counts.CHECKED + counts.SKIPPED;
    const uniqueIdsProcessed = uniqueIdsChecked + counts.ERROR;
    const recentModelErrors = this.sql.exec("SELECT mal_id, attempts, last_error, updated_at FROM model_target_status WHERE state='ERROR' ORDER BY updated_at DESC LIMIT 5").toArray().map(item => ({ id:Number(item.mal_id), attempts:Number(item.attempts), message:String(item.last_error||''), updatedAt:Number(item.updated_at)||0 }));
    const recentModelRetries = this.sql.exec("SELECT mal_id, attempts, next_attempt_at, last_error, updated_at FROM model_target_status WHERE state='NEW' AND attempts>0 ORDER BY updated_at DESC LIMIT 5").toArray().map(item => ({ id:Number(item.mal_id), attempts:Number(item.attempts), nextAttemptAt:Number(item.next_attempt_at)||0, message:String(item.last_error||''), updatedAt:Number(item.updated_at)||0 }));
    const status = {
      ready: seedStatus === 'ready',
      catalogAvailable: stats.catalogCount > 0,
      seedStatus,
      seedOffset: uniqueIdsProcessed,
      seedScanned: uniqueIdsProcessed,
      targetCount: stats.targetCount || Number(this.getMeta('targetCount', 0)) || 0,
      catalogCount: stats.catalogCount,
      uniqueIdsChecked,
      uniqueIdsProcessed,
      uniqueIdsPending: counts.NEW,
      uniqueIdsSkipped: counts.SKIPPED,
      uniqueIdsErrored: counts.ERROR,
      uniqueIdsQualified: counts.CHECKED,
      apiRequestCount: stats.apiRequestCount,
      apiRequestCountBuild: stats.apiRequestCountBuild,
      lastApiRequestAt: stats.lastApiRequestAt,
      lastModelId: stats.lastModelId,
      lastModelLookupAt: stats.lastModelLookupAt,
      lastFailedModel: recentModelErrors[0] || null,
      recentModelErrors,
      recentModelRetries,
      lastUpdatedAt: Math.max(stats.lastUpdatedAt, Number(this.getMeta('finishedFilterAppliedAt', 0)) || 0),
      lastMonthlySyncAt: Number(this.getMeta('lastMonthlySyncAt', 0)) || 0,
      lastMonthlyAddedCount: Number(this.getMeta('lastMonthlyAddedCount', 0)) || 0,
      recentCatalogVersion: this.getMeta('recentCatalogVersion', 'legacy-5500'),
      lastError: this.getMeta('lastError', '') || null,
      retryAt: Number(this.getMeta('retryAt', 0)) || 0,
      minimumMean: 6,
      onlyFinished: true,
      monthlyLimit: CATALOG_MONTHLY_LIMIT,
      targetLookupBatchSize: CATALOG_TARGETS_PER_TICK,
      targetLookupIntervalMs: CATALOG_DETAIL_INTERVAL_MS,
      maxTargetAttempts: CATALOG_MAX_TARGET_ATTEMPTS,
      scanMethod: 'one MAL anime detail lookup per model ID',
      source: 'official MyAnimeList API v2',
      statusReadStrategy: 'incremental counters with five-second response cache; indexed recent-error lookup'
    };
    this.statusCache = status;
    this.statusCacheAt = Date.now();
    return JSON.parse(JSON.stringify(status));
  }

  async initializeTargets() {
    if (this.getMeta('targetsInitialized', '0') !== '1') {
      if (!this.env?.ASSETS?.fetch) throw new Error('Nimbus model mapping asset is unavailable to the background catalogue job.');
      const response = await this.env.ASSETS.fetch(new Request('https://nimbus-assets.local/model/anime-mapping.json'));
      if (!response.ok) throw new Error(`Nimbus model mapping returned HTTP ${response.status}.`);
      const mapping = await response.json();
      const ids = [...new Set((Array.isArray(mapping?.index_to_mal_id) ? mapping.index_to_mal_id : [])
        .map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
      if (!ids.length) throw new Error('Nimbus model mapping did not contain valid MAL anime IDs.');
      for (let start = 0; start < ids.length; start += 80) {
        const batch = ids.slice(start, start + 80);
        this.sql.exec(`INSERT OR IGNORE INTO model_targets (mal_id) VALUES ${batch.map(() => '(?)').join(',')}`, ...batch);
      }
      this.setMeta('targetsInitialized', '1');
    }

    if (this.getMeta('seedModeVersion', '0') === '2') {
      this.ensureTargetStats();
      return;
    }

    const now = Date.now();
    // Migrate old ranking-sweep builds. Any target already in the permanent catalogue
    // is known-good; every other mapping ID starts NEW and is queried directly once.
    this.sql.exec(`INSERT OR IGNORE INTO model_target_status
      (mal_id, state, attempts, next_attempt_at, last_checked_at, last_error, updated_at)
      SELECT t.mal_id, CASE WHEN c.mal_id IS NULL THEN 'NEW' ELSE 'CHECKED' END,
        0, 0, CASE WHEN c.mal_id IS NULL THEN NULL ELSE c.added_at END,
        NULL, ?
      FROM model_targets t LEFT JOIN anime_catalog c ON c.mal_id = t.mal_id`, now);
    this.sql.exec(`UPDATE model_target_status SET state='CHECKED', next_attempt_at=0,
      last_checked_at=COALESCE(last_checked_at, ?), last_error=NULL, updated_at=?
      WHERE state='NEW' AND mal_id IN (SELECT mal_id FROM anime_catalog)`, now, now);

    this.ensureTargetStats();
    const total = this.getOperationalStats().targetCount;
    this.setMeta('targetCount', total);
    if (this.getMeta('seedModeVersion', '0') !== '2') {
      this.setMeta('seedModeVersion', '2');
      this.setMeta('seedStatus', 'building');
      this.setMeta('seedOffset', '0');
      this.setMeta('seedScanned', '0');
      this.setMeta('seedStartedAt', now);
      this.setMeta('seedCompletedAt', '0');
      this.setMeta('apiRequestCountBuild', '0');
      this.setMeta('retryAt', '0');
      this.setMeta('lastError', '');
    }
  }

  addAnime(node, addedAt = Date.now(), updateStats = true) {
    const id = Number(node?.id);
    const mean = Number(node?.mean);
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(mean) || mean < 6 || !isFinishedMALAnime(node)) return false;
    const releaseDate = String(node?.start_date || '');
    const payload = JSON.stringify({ ...node, _catalogStartDate: releaseDate });
    this.sql.exec(
      'INSERT OR IGNORE INTO anime_catalog (mal_id, mean, release_date, payload, added_at) VALUES (?, ?, ?, ?, ?)',
      id, mean, releaseDate, payload, addedAt
    );
    const changed = Number(this.sql.exec('SELECT changes() AS changed').toArray()[0]?.changed) || 0;
    if (changed > 0) {
      if (updateStats) {
        const stats = this.getOperationalStats();
        stats.catalogCount++;
        stats.lastUpdatedAt = Math.max(stats.lastUpdatedAt, Number(addedAt) || Date.now());
        this.saveOperationalStats(stats);
      }
      return true;
    }
    return false;
  }

  setLastModelProgress(id) {
    const stats = this.getOperationalStats();
    stats.lastModelId = Number(id) || 0;
    this.saveOperationalStats(stats);
  }

  updateTarget(id, { state, attempts, nextAttemptAt = 0, lastCheckedAt = null, lastError = null, catalogAdded = false }, fromState = 'NEW', persistStats = true) {
    this.sql.exec(`UPDATE model_target_status SET state=?, attempts=?, next_attempt_at=?,
      last_checked_at=?, last_error=?, updated_at=? WHERE mal_id=?`,
      state, attempts, nextAttemptAt, lastCheckedAt, lastError, Date.now(), id);
    if (!persistStats) return;
    const stats = this.getOperationalStats();
    if (fromState !== state && Object.hasOwn(stats.stateCounts, fromState) && Object.hasOwn(stats.stateCounts, state)) {
      stats.stateCounts[fromState] = Math.max(0, stats.stateCounts[fromState] - 1);
      stats.stateCounts[state]++;
    }
    stats.lastModelId = Number(id) || 0;
    if (lastCheckedAt) stats.lastModelLookupAt = Number(lastCheckedAt) || Date.now();
    if (catalogAdded) { stats.catalogCount++; stats.lastUpdatedAt = Math.max(stats.lastUpdatedAt, Date.now()); }
    this.saveOperationalStats(stats);
  }

  finishTargetScan() {
    this.setMeta('seedCompletedAt', Date.now());
    this.setMeta('retryAt', 0);
    const latestError = this.sql.exec("SELECT last_error FROM model_target_status WHERE state='ERROR' ORDER BY updated_at DESC LIMIT 1").toArray()[0];
    this.setMeta('lastError', latestError?.last_error || '');
    if (this.getMeta('seedStatus') === 'rechecking_errors') {
      this.setMeta('seedStatus', 'ready');
    } else {
      this.setMeta('seedStatus', 'initial_recent');
    }
  }

  async seedStep() {
    await this.initializeTargets();
    const cooldown = Number(this.getMeta('retryAt', 0)) || 0;
    if (cooldown && Date.now() < cooldown) return this.readStatus(true);
    if (cooldown) this.setMeta('retryAt', 0);

    const now = Date.now();
    const dueRows = this.sql.exec(`SELECT mal_id, attempts FROM model_target_status
      WHERE state='NEW' AND next_attempt_at<=? ORDER BY next_attempt_at, mal_id LIMIT ?`, now, CATALOG_TARGETS_PER_TICK).toArray();

    if (!dueRows.length) {
      const pending = this.getOperationalStats().stateCounts.NEW;
      if (pending) {
        const next = Number(this.sql.exec("SELECT next_attempt_at AS next_at FROM model_target_status WHERE state='NEW' ORDER BY next_attempt_at ASC LIMIT 1").toArray()[0]?.next_at) || now + CATALOG_SEED_RETRY_MS;
        this.setMeta('retryAt', Math.max(now + 1000, next));
        return this.readStatus(true);
      }
      this.finishTargetScan();
      return this.readStatus(true);
    }

    if (this.getMeta('lastError', '')) this.setMeta('lastError', '');
    let apiAttempts = 0;
    let lastApiAt = 0;
    let lastApiModelId = 0;
    const stateDeltas = { NEW:0, CHECKED:0, SKIPPED:0, ERROR:0 };
    let catalogAdds = 0;
    const noteApiAttempt = id => { apiAttempts++; lastApiAt = Date.now(); lastApiModelId = Number(id) || lastApiModelId; };
    const noteState = state => { stateDeltas.NEW--; stateDeltas[state]++; };
    for (let index = 0; index < dueRows.length; index++) {
      const id = Number(dueRows[index].mal_id);
      const attempts = Number(dueRows[index].attempts) || 0;
      try {
        const payload = await malApiJson(`/anime/${id}`, { fields: MAL_API_FIELDS }, this.env, () => noteApiAttempt(id), 1);
        const node = payload?.node || payload;
        const returnedId = Number(node?.id);
        if (!Number.isSafeInteger(returnedId) || returnedId !== id) {
          const error = new Error(`MAL returned an invalid detail payload for model ID ${id}.`);
          error.status = 502;
          throw error;
        }
        const hasMean = node.mean !== null && node.mean !== undefined && String(node.mean).trim() !== '';
        const mean = hasMean ? Number(node.mean) : NaN;
        const finished = isFinishedMALAnime(node);
        const qualifies = Number.isFinite(mean) && mean >= 6 && finished;
        if (qualifies) {
          const catalogAdded = this.addAnime(node, Date.now(), false);
          this.updateTarget(id, { state: 'CHECKED', attempts: attempts + 1, lastCheckedAt: Date.now(), catalogAdded }, 'NEW', false);
          noteState('CHECKED');
          if (catalogAdded) catalogAdds++;
        } else {
          const reason = !Number.isFinite(mean) ? 'MAL score unavailable' : mean < 6 ? 'MAL score below 6.0' : 'Anime is not Finished Airing';
          this.updateTarget(id, { state: 'SKIPPED', attempts: attempts + 1, lastCheckedAt: Date.now(), lastError: reason }, 'NEW', false);
          noteState('SKIPPED');
        }
      } catch (error) {
        const status = Number(error?.status) || 0;
        // 403/429 generally apply to the API client or the whole service, not this ID.
        // Pause globally without consuming this title's three per-ID attempts.
        if (status === 401 || status === 403 || status === 429) {
          const cooldown = status === 429 ? 15 * 60 * 1000 : 30 * 60 * 1000;
          this.setMeta('lastError', error?.message || `MAL API throttled the catalogue scan (HTTP ${status}).`);
          this.setMeta('retryAt', Date.now() + cooldown);
          break;
        }
        if (status === 404) {
          this.updateTarget(id, { state: 'SKIPPED', attempts: attempts + 1, lastCheckedAt: Date.now(), lastError: 'MAL returned 404: title not found' }, 'NEW', false);
          noteState('SKIPPED');
        } else {
          const nextAttempts = attempts + 1;
          const terminal = nextAttempts >= CATALOG_MAX_TARGET_ATTEMPTS;
          const nextAttemptAt = terminal ? 0 : Date.now() + (nextAttempts === 1 ? 5 : 30) * 60 * 1000;
          this.updateTarget(id, {
            state: terminal ? 'ERROR' : 'NEW', attempts: nextAttempts,
            nextAttemptAt, lastCheckedAt: null,
            lastError: String(error?.message || 'MAL detail lookup failed').slice(0, 240)
          }, 'NEW', false);
          noteState(terminal ? 'ERROR' : 'NEW');
          this.setMeta('lastError', String(error?.message || 'MAL detail lookup failed').slice(0, 240));
        }
      }
      if (index + 1 < dueRows.length && Date.now() < (Number(this.getMeta('retryAt', 0)) || 0)) break;
      if (index + 1 < dueRows.length) await delay(CATALOG_DETAIL_INTERVAL_MS);
    }

    if (apiAttempts || catalogAdds || Object.values(stateDeltas).some(value => value !== 0)) {
      const stats = this.getOperationalStats();
      stats.apiRequestCount += apiAttempts;
      stats.apiRequestCountBuild += apiAttempts;
      if (apiAttempts) { stats.lastApiRequestAt = lastApiAt; stats.lastModelId = lastApiModelId; stats.lastModelLookupAt = lastApiAt; }
      for (const state of Object.keys(stateDeltas)) stats.stateCounts[state] = Math.max(0, stats.stateCounts[state] + stateDeltas[state]);
      if (catalogAdds) { stats.catalogCount += catalogAdds; stats.lastUpdatedAt = Math.max(stats.lastUpdatedAt, Date.now()); }
      this.saveOperationalStats(stats);
    }
    const pending = this.getOperationalStats().stateCounts.NEW;
    if (!pending && Date.now() >= (Number(this.getMeta('retryAt', 0)) || 0)) this.finishTargetScan();
    return this.readStatus(true);
  }

  async syncMonthlyAdditions() {
    const now = Date.now();
    const response = await handleRecentCatalog(
      new URL(`https://nimbus.internal/api/mal-catalog/recent?limit=${CATALOG_MONTHLY_LIMIT}`),
      this.env,
      () => this.recordApiAttempt()
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(payload?.data)) {
      throw new Error(payload?.message || `Monthly MAL catalogue sync failed (HTTP ${response.status}).`);
    }
    let added = 0;
    for (const node of payload.data) {
      if (Number(node?.mean) < 6 || !isFinishedMALAnime(node)) continue;
      const releasedAt = startDateValue(node);
      if (!releasedAt || releasedAt > now) continue;
      if (this.addAnime(node, now, false)) added++;
    }
    if (added) {
      const stats = this.getOperationalStats();
      stats.catalogCount += added;
      stats.lastUpdatedAt = Math.max(stats.lastUpdatedAt, now);
      this.saveOperationalStats(stats);
    }
    this.setMeta('lastMonthlySyncAt', now);
    this.setMeta('lastMonthlyAddedCount', added);
    this.setMeta('recentCatalogVersion', CATALOG_RECENT_VERSION);
    this.setMeta('lastError', '');
    this.setMeta('retryAt', 0);
    return this.readStatus(true);
  }

  async tick() {
    try {
      await this.initializeTargets();
      const seedStatus = this.getMeta('seedStatus', 'queued');
      const retryAt = Number(this.getMeta('retryAt', 0)) || 0;
      if (retryAt && Date.now() < retryAt) return this.readStatus(true);
    if (retryAt) this.setMeta('retryAt', 0);

      if (seedStatus === 'building' || seedStatus === 'rechecking_errors') return await this.seedStep();

      if (seedStatus === 'initial_recent') {
        try {
          await this.syncMonthlyAdditions();
          this.setMeta('seedStatus', 'ready');
          this.setMeta('catalogReady', '1');
          return this.readStatus(true);
        } catch (error) {
          this.setMeta('lastError', error?.message || 'Initial recent-title sync failed.');
          this.setMeta('retryAt', Date.now() + 6 * 60 * 60 * 1000);
          return this.readStatus(true);
        }
      }

      if (seedStatus === 'ready') {
        const lastMonthly = Number(this.getMeta('lastMonthlySyncAt', 0)) || 0;
        const recentVersion = this.getMeta('recentCatalogVersion', 'legacy-5500');
        if (recentVersion !== CATALOG_RECENT_VERSION || !lastMonthly || Date.now() - lastMonthly >= CATALOG_MONTHLY_REFRESH_MS) {
          try {
            await this.syncMonthlyAdditions();
            const stats = this.getOperationalStats();
            const errors = stats.stateCounts.ERROR;
            if (errors) {
              this.sql.exec(`UPDATE model_target_status SET state='NEW', attempts=0, next_attempt_at=0, last_checked_at=NULL, last_error=NULL, updated_at=? WHERE state='ERROR'`, Date.now());
              stats.stateCounts.NEW += errors;
              stats.stateCounts.ERROR = 0;
              this.saveOperationalStats(stats);
              this.setMeta('seedStatus', 'rechecking_errors');
              stats.apiRequestCountBuild = 0;
              this.saveOperationalStats(stats);
              this.setMeta('apiRequestCountBuild', '0');
            }
            return this.readStatus(true);
          } catch (error) {
            this.setMeta('lastError', error?.message || 'Monthly MAL catalogue sync failed.');
            this.setMeta('retryAt', Date.now() + 6 * 60 * 60 * 1000);
          }
        }
      }
      return this.readStatus(true);
    } catch (error) {
      this.setMeta('lastError', error?.message || 'Background catalogue job failed.');
      this.setMeta('retryAt', Date.now() + CATALOG_SEED_RETRY_MS);
      return this.readStatus(true);
    }
  }

  async fetch(request) {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/tick' && request.method === 'POST') return json(await this.tick());
      if (url.pathname === '/status' && request.method === 'GET') return json(this.readStatus(), 200, { 'Cache-Control': 'no-store' });
      if (url.pathname === '/catalog' && request.method === 'GET') {
        const status = this.readStatus();
        if (!status.catalogAvailable) return json({ ...status, data: [], ready: status.ready }, 202, { 'Cache-Control': 'no-store' });
        const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 500));
        const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
        const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
        const countRow = since
          ? this.sql.exec('SELECT COUNT(*) AS count FROM anime_catalog WHERE added_at > ?', since).toArray()[0]
          : { count: status.catalogCount };
        const query = since
          ? this.sql.exec('SELECT payload FROM anime_catalog WHERE added_at > ? ORDER BY added_at ASC, mal_id ASC LIMIT ? OFFSET ?', since, limit + 1, offset).toArray()
          : this.sql.exec('SELECT payload FROM anime_catalog ORDER BY release_date DESC, mal_id DESC LIMIT ? OFFSET ?', limit + 1, offset).toArray();
        const hasMore = query.length > limit;
        const rows = query.slice(0, limit).map(row => { try { return JSON.parse(row.payload); } catch { return null; } }).filter(Boolean);
        return json({
          ready: status.ready, catalogAvailable: true, data: rows, hasMore, nextOffset: hasMore ? offset + rows.length : null,
          meta: { ...status, filteredCount: Number(countRow?.count) || 0, minimumMean: 6 }
        }, 200, { 'Cache-Control': 'public, max-age=300' });
      }
      return json({ message: 'Unknown internal catalogue route.' }, 404);
    } catch (error) {
      const detail = String(error?.message || error || 'Unknown SQLite failure').replace(/\s+/g, ' ').slice(0, 500);
      console.error('NimbusCatalogStore SQLite operation failed:', error);
      return json({
        message: 'Nimbus catalogue SQLite operation failed.',
        code: 'NIMBUS_CATALOG_SQL_ERROR',
        errorName: String(error?.name || 'Error'),
        detail,
        durableObjectClass: 'NimbusCatalogStore'
      }, 500);
    }
  }
}

function applyCors(request, response) {
  const origin = request.headers.get('Origin');
  const ownOrigin = new URL(request.url).origin;
  const headers = new Headers(response.headers);
  if (origin === ownOrigin) {
    headers.set('Access-Control-Allow-Origin', ownOrigin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
    headers.set('Access-Control-Expose-Headers', 'X-Nimbus-Worker, X-Nimbus-List-Status, X-Nimbus-Catalog-Source, Retry-After');
    headers.set('Vary', 'Origin');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
const SVETSERIALOV_ORIGIN = 'https://svetserialov.to';

function svetserialovText(value) {
  return String(value || '').replace(/&amp;/gi, '&').replace(/&apos;|&#0?39;|&#x27;/gi, "'")
    .replace(/&quot;/gi, '"').trim();
}

function searchableSeriesTitle(value) {
  return svetserialovText(value).normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ').trim();
}

function svetserialovSearch(query) {
  const url = new URL('/', SVETSERIALOV_ORIGIN);
  url.searchParams.set('searchfor', query);
  return url;
}

function svetserialovBaseTitle(title) {
  return title.replace(/\s+(?:(?:season|series|part)\s+(?:\d+|[ivxlcdm]+)|\d+(?:st|nd|rd|th) season)(?:\s+part\s+\d+)?$/i, '').trim();
}

function svetserialovResults(html) {
  const results = [];
  for (const [, path, content] of html.matchAll(/<a\b[^>]*\bhref=["'](\/serial\/[a-z0-9-]+)\/?["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const labels = [...content.matchAll(/<span\b[^>]*class=["'][^"']*\bname-search\b[^"']*["'][^>]*>([^<]*)<\/span>/gi)]
      .map(([, name]) => svetserialovText(name)).filter(Boolean);
    const year = content.match(/<span\b[^>]*class=["'][^"']*\byear-search\b[^"']*["'][^>]*>\s*(\d{4})/i)?.[1];
    if (labels.length) results.push({ path, labels, year });
  }
  return results;
}

function svetserialovFallback(title, candidates) {
  const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
  const items = candidates.slice(0, 8).map(row =>
    `<li><a href="${new URL(row.path, SVETSERIALOV_ORIGIN).href}">${escape(row.labels[0])}${row.year ? ` (${row.year})` : ''}</a></li>`
  ).join('');
  const summary = items ? 'Vyber správny titul.' : 'Presnú zhodu sa nepodarilo nájsť.';
  return new Response(`<!doctype html><html lang="sk"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>SvetSerialov · Nimbus Anime</title>
    <style>body{color:#fff;background:#151816;font:16px/1.6 system-ui;margin:0}main{max-width:38rem;padding:2rem;margin:auto}a{color:#9fe0b0}li{margin-block:.5rem}</style>
    <main><h1>${escape(title)}</h1><p>${summary}</p>${items ? `<ul>${items}</ul>` : ''}
    <p><a href="https://svetserialov.to/serialy">Otvoriť katalóg SvetSerialov</a></p></main>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function redirectToSvetserialov(params) {
  const requestedTitle = String(params.get('title') || '').slice(0, 250).trim();
  const original = String(params.get('original') || '').slice(0, 250).trim();
  const titles = new Set([requestedTitle, original].map(searchableSeriesTitle).filter(Boolean));
  if (!titles.size) return Response.redirect(new URL('/serialy', SVETSERIALOV_ORIGIN), 302);

  const year = /^\d{4}$/.test(params.get('year') || '') ? params.get('year') : '';
  const baseTitles = new Set([...titles].map(svetserialovBaseTitle).filter(name => !titles.has(name) && name.length >= 2));
  const titlePrefix = searchableSeriesTitle(requestedTitle.match(/^[^:]+(?=:)/)?.[0]);
  const queries = [...new Set([titlePrefix, ...baseTitles, ...titles]
    .map(name => name.split(' ').slice(0, 3).join(' ')).filter(name => name.length >= 2))].slice(0, 4);
  const responses = await Promise.all(queries.map(async query => {
    try {
      const response = await fetch(svetserialovSearch(query), {
        headers: { Accept: 'text/html' },
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
        cf: { cacheEverything: true, cacheTtl: 86400 }
      });
      return response.ok ? svetserialovResults(await response.text()) : [];
    } catch {
      return [];
    }
  }));
  const candidates = [...new Map(responses.flat().map(row => [row.path, row])).values()];
  const named = (row, keys) => row.labels.some(name => keys.has(searchableSeriesTitle(name)));
  const exact = candidates.filter(row => (!year || !row.year || row.year === year) && named(row, titles));
  if (exact.length === 1) return Response.redirect(new URL(exact[0].path, SVETSERIALOV_ORIGIN), 302);

  const series = candidates.filter(row => (!year || !row.year || row.year <= year) && named(row, baseTitles));
  if (!exact.length && series.length === 1) return Response.redirect(new URL(series[0].path, SVETSERIALOV_ORIGIN), 302);

  return svetserialovFallback(requestedTitle || original, exact.length ? exact : series.length ? series : candidates);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json({ message: 'Origin not allowed.' }, 403);
    if (request.method === 'OPTIONS') {
      return applyCors(request, new Response(null, {
        status: 204,
        headers: {
          Allow: 'GET, OPTIONS',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
          'Access-Control-Max-Age': '86400',
          'Cache-Control': 'no-store'
        }
      }));
    }
    let response;
    if (url.pathname === '/api/svetserialov-link') {
      if (request.method !== 'GET') return applyCors(request, json({ message: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' }));
      response = await redirectToSvetserialov(url.searchParams);
    } else if (url.pathname.startsWith('/api/featured-backdrop/')) {
      const id = Number(url.pathname.match(/^\/api\/featured-backdrop\/([1-9]\d*)$/)?.[1]);
      response = request.method !== 'GET' ? json({ message: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' })
        : Number.isSafeInteger(id) ? await handleFeaturedBackdrop(id, env)
        : json({ message: 'Invalid anime ID.' }, 400);
    } else if (url.pathname === '/api/list-sync') {
      response = await handleListSync(request,env);
    } else if (url.pathname === '/api/catalog/status' || url.pathname === '/api/catalog') {
      if (request.method !== 'GET') return applyCors(request, json({ message: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' }));
      if (!env?.NIMBUS_CATALOG) response = json({ message: 'Nimbus cloud catalogue storage is not configured. Deploy the complete Nimbus 128 package.' }, 503);
      else {
        try {
          const stub = env.NIMBUS_CATALOG.get(env.NIMBUS_CATALOG.idFromName(NIMBUS_CATALOG_OBJECT_NAME));
          const internalPath = url.pathname.endsWith('/status') ? '/status' : `/catalog${url.search}`;
          response = await stub.fetch(`https://catalog.internal${internalPath}`, { method: 'GET' });
          if (!response.ok && response.status >= 500) {
            const upstream = await response.clone().json().catch(() => ({}));
            if (!upstream?.code) {
              const body = await response.clone().text().catch(() => '');
              console.error('Nimbus catalogue Durable Object returned a server error:', response.status, body.slice(0, 500));
              response = json({
                message: 'Nimbus cloud catalogue storage returned a server error.',
                code: 'NIMBUS_CATALOG_DO_HTTP_ERROR',
                upstreamStatus: response.status,
                upstreamMessage: String(body || 'The Durable Object returned an empty error response.').slice(0, 500),
                workerVersion: 128,
                durableObjectClass: 'NimbusCatalogStore'
              }, 503);
            }
          }
        } catch (error) {
          const detail = String(error?.message || error || 'Unknown Durable Object failure').replace(/\s+/g, ' ').slice(0, 500);
          console.error('Nimbus catalogue Durable Object request failed:', error);
          response = json({
            message: 'Nimbus cloud catalogue storage could not be opened.',
            code: 'NIMBUS_CATALOG_DO_EXCEPTION',
            errorName: String(error?.name || 'Error'),
            detail,
            workerVersion: 128,
            durableObjectClass: 'NimbusCatalogStore',
            binding: 'NIMBUS_CATALOG'
          }, 503);
        }
      }
    } else if (url.pathname === '/api/health' && request.method === 'GET') {
      response = json({
        ok: true,
        service: 'Nimbus Anime API',
        version: 128,
        recommendationProvider: 'Nimbus trained collaborative model + permanently stored local MAL catalogue',
        catalogueProvider: 'Cloudflare SQLite Durable Object with scheduled MAL sync',
        catalogueStoreConfigured: Boolean(env?.NIMBUS_CATALOG),
        listSyncConfigured: Boolean(env?.NIMBUS_LIST_SYNC),
        workerMarker: NIMBUS_WORKER_MARKER,
        catalogueMinimumMean: 6,
        profileProvider: 'MyAnimeList public username list',
        metadataProvider: 'Official MyAnimeList API v2 and MyAnimeList catalogue pages',
        malApiConfigured: Boolean(String(env?.MAL_CLIENT_ID || env?.MAL_API_CLIENT_ID || BUILT_IN_MAL_CLIENT_ID).trim()),
        tmdbBackdropConfigured: Boolean(String(env?.TMDB_READ_ACCESS_TOKEN || '').trim()),
        modelAssets: '/model/'
      });
    } else if (url.pathname === '/api/mal-list' && request.method === 'GET') {
      response = await handleMalList(url);
    } else if (url.pathname === '/api/mal-page' || url.pathname.startsWith('/api/mal-page/')) {
      const match = url.pathname.match(/^\/api\/mal-page\/(\d+)$/);
      response = match ? await handleMALAnimePage(Number(match[1])) : json({ message: 'Invalid anime ID.' }, 400);
    } else if (url.pathname.startsWith('/api/trailer/')) {
      const match = url.pathname.match(/^\/api\/trailer\/(\d+)$/);
      response = request.method !== 'GET' ? json({ message: 'Method not allowed.', promos: [] }, 405, { Allow: 'GET, OPTIONS' })
        : match ? await handleAnimeTrailers(Number(match[1])) : json({ message: 'Invalid anime ID.', promos: [] }, 400);
    } else if (url.pathname === '/api/mal-catalog' || url.pathname.startsWith('/api/mal-catalog/')) {
      response = await handleMalCatalog(request, url, env);
    } else {
      response = json({ message: 'Nimbus API route not found.' }, 404);
    }
    return applyCors(request, response);
  },
  async scheduled(controller, env, ctx) {
    if (!env?.NIMBUS_CATALOG) { console.error('Nimbus catalogue Durable Object binding is missing.'); return; }
    const stub = env.NIMBUS_CATALOG.get(env.NIMBUS_CATALOG.idFromName(NIMBUS_CATALOG_OBJECT_NAME));
    ctx.waitUntil(stub.fetch('https://catalog.internal/tick', { method: 'POST' }).then(async response => {
      if (!response.ok) console.error('Nimbus background catalogue tick failed:', response.status, await response.text());
    }).catch(error => console.error('Nimbus background catalogue tick failed:', error)));
  }
};
