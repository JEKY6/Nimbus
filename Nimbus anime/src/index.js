// Nimbus Anime 73 — Cloudflare Worker.
// Public MAL profile import + official MAL API v2 catalogue + trailer lookup (MAL first, Tenrai videos/full fallback).
const MAL_SITE_ORIGIN = 'https://myanimelist.net';
const MAL_API_ORIGIN = 'https://api.myanimelist.net/v2';
// MAL Client ID is a public application identifier (not a password). Keep the fallback
// in Worker code because Cloudflare dashboard secrets/variables can be reset by a build deploy.
const BUILT_IN_MAL_CLIENT_ID = '10c609b1753f0054bf6892bac79c864b';
const NIMBUS_WORKER_MARKER = 'nimbus-anime-73';
const TENRAI_API_ORIGIN = 'https://api.tenrai.org/v1';
const TRAILER_CACHE_TTL = 21600; // Video metadata is stable enough to cache for six hours.
const ALLOWED_ORIGIN = 'https://jolly-cloud-642c.lalikjakub613.workers.dev';
const LIST_PAGE_SIZE = 300;
const MAL_LIST_USER_AGENT = 'Mozilla/5.0 (compatible; NimbusAnime/73.0; +https://myanimelist.net)';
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
    const name = cleanHtmlText(match[4]);
    if (!Number.isSafeInteger(id) || id <= 0 || !name || name.length > 80) continue;
    if (!output.has(id)) output.set(id, { id, malId: id, name, type: 'genres', slug: match[3] });
  }
  return [...output.values()];
}
function parseMALGenrePageHtml(html) {
  const output = new Map();
  const source = String(html || '');
  const re = /<a\b[^>]*href\s*=\s*(["'])(?:https?:\/\/myanimelist\.net)?\/anime\/(\d+)\/([^"'?#]*)[^"']*\1[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = re.exec(source))) {
    const id = Number(match[2]);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const title = cleanHtmlText(match[4]);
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
async function handleMalList(url) {
  const username = safeUsername(url.searchParams.get('username'));
  const status = String(url.searchParams.get('status') || '').toLowerCase();
  const statusCode = status === 'completed' ? 2 : status === 'dropped' ? 4 : 0;
  const offset = Number(url.searchParams.get('offset') || 0);
  if (!username) return json({ message: 'A valid public MyAnimeList username is required.' }, 400);
  if (!statusCode) return json({ message: 'Only completed and dropped lists are supported.' }, 400);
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

async function malApiFetch(path, params, env) {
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
  for (let attempt = 0; attempt < 4; attempt++) {
    let response;
    try {
      response = await fetch(target, {
        headers: { Accept: 'application/json', 'X-MAL-CLIENT-ID': clientId, 'User-Agent': 'NimbusAnime/73.0' },
        cf: { cacheTtl: upstreamCacheTtl, cacheEverything: true }
      });
    } catch (error) {
      lastError = new Error(`Could not connect to the official MyAnimeList API: ${error?.message || 'network error'}`);
      lastError.status = 502;
      if (attempt < 3) { await delay(700 * (attempt + 1)); continue; }
      throw lastError;
    }
    if (response.ok) return response;
    const text = await response.text();
    let details = {};
    try { details = JSON.parse(text); } catch {}
    const message = String(details?.message || details?.error || text || `HTTP ${response.status}`).replace(/\s+/g, ' ').slice(0, 280);
    lastError = new Error(`Official MyAnimeList API returned HTTP ${response.status}: ${message}`);
    lastError.status = response.status;
    if (response.status === 429 && attempt < 3) {
      const retryAfter = Number(response.headers.get('Retry-After'));
      await delay(Math.max(2000, Math.min(15000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 4000 * (attempt + 1))));
      continue;
    }
    if ([502, 503, 504].includes(response.status) && attempt < 3) { await delay(1000 * (attempt + 1)); continue; }
    throw lastError;
  }
  throw lastError || new Error('Official MyAnimeList API request failed.');
}
async function malApiJson(path, params, env) {
  const response = await malApiFetch(path, params, env);
  let payload;
  try { payload = await response.json(); } catch { const error = new Error('The official MyAnimeList API returned invalid JSON.'); error.status = 502; throw error; }
  return payload;
}
async function handleRecentCatalog(url, env) {
  const limit = Math.max(100, Math.min(1500, Number(url.searchParams.get('limit')) || 1500));
  const cacheKey = `recent-catalog-v3-released-score6-${limit}`;
  return maybeCached(cacheKey, MAL_RECENT_CATALOG_TTL, async () => {
    const now = Date.now();
    // Scan 24 seasonal snapshots plus live MAL rankings, then choose by actual
    // release date. Upcoming-only entries and unscored/low-score titles are removed
    // here, before the browser receives the catalogue.
    const seasons = Array.from({ length: 24 }, (_, index) => getSeasonAt(new Date(), 1 - index));
    const jobs = [
      ...seasons.map(season => ({
        path: `/anime/season/${season.year}/${season.season}`,
        params: { limit: 500, offset: 0, sort: 'anime_num_list_users', fields: MAL_API_FIELDS }
      })),
      { path: '/anime/ranking', params: { ranking_type: 'upcoming', limit: 500, offset: 0, fields: MAL_API_FIELDS } },
      { path: '/anime/ranking', params: { ranking_type: 'airing', limit: 500, offset: 0, fields: MAL_API_FIELDS } }
    ];
    const collected = new Map();
    const errors = [];
    let cursor = 0;
    async function worker() {
      while (cursor < jobs.length) {
        const index = cursor++;
        const job = jobs[index];
        try {
          const payload = await malApiJson(job.path, job.params, env);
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
      return Number.isFinite(mean) && mean >= 6 && releasedAt > 0 && releasedAt <= now;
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
        orderedBy: 'start_date_desc',
        seasonsScanned: seasons,
        failedRequests: errors.length,
        updatedAt: new Date().toISOString()
      }
    }, 200, { 'Cache-Control': `public, max-age=${MAL_RECENT_CATALOG_TTL}`, 'X-Nimbus-Catalog-Source': 'official MyAnimeList API v2' });
  });
}
async function handleMALTaxonomy() {
  return maybeCached('mal-taxonomy-v2', MAL_TAXONOMY_TTL, async () => {
    try {
      const upstream = await fetch(`${MAL_SITE_ORIGIN}/anime.php?cat=genre`, {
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
  const page = Math.max(1, Math.min(20, Number(url.searchParams.get('page')) || 1));
  const name = String(url.searchParams.get('name') || '').slice(0, 80);
  const slug = safeSlug(name) || 'Anime';
  return maybeCached(`mal-genre-page-v2-${id}-${page}`, MAL_GENRE_PAGE_TTL, async () => {
    try {
      const upstream = await fetch(`${MAL_SITE_ORIGIN}/anime/genre/${id}/${slug}?page=${page}`, {
        headers: { Accept: 'text/html', 'User-Agent': MAL_LIST_USER_AGENT },
        cf: { cacheTtl: MAL_GENRE_PAGE_TTL, cacheEverything: true }
      });
      if (!upstream.ok) return json({ message: `MyAnimeList genre page returned HTTP ${upstream.status}.` }, upstream.status);
      const html = await upstream.text();
      const data = parseMALGenrePageHtml(html);
      if (!data.length) return json({ message: 'MyAnimeList did not return any anime on this genre page.' }, 502);
      return json({ data, page, genreId: id, genreName: name, source: 'MyAnimeList genre page' }, 200, { 'Cache-Control': `public, max-age=${MAL_GENRE_PAGE_TTL}` });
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
      headers: { Accept: 'application/json', 'User-Agent': 'NimbusAnime/73.0 (trailer lookup)' },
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
      const relations = (Array.isArray(payload?.related_anime) ? payload.related_anime : []).map(entry => ({
        relation: String(entry?.relation_type || entry?.relation || ''),
        malId: Number(entry?.node?.id || entry?.id),
        type: 'anime',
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

// Persistent server-side anime index. A SQLite Durable Object survives browser closures,
// builds the model candidate catalogue in small Cron batches, and serves local snapshots.
const NIMBUS_CATALOG_OBJECT_NAME = 'global-anime-catalog';
const CATALOG_SEED_PAGE_SIZE = 500;
const CATALOG_SEED_PAGES_PER_TICK = 4;
const CATALOG_SEED_RETRY_MS = 5 * 60 * 1000;
const CATALOG_MONTHLY_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const CATALOG_MONTHLY_LIMIT = 1500;

function parseNextOffset(payload, currentOffset, pageSize) {
  const next = payload?.paging?.next;
  if (next) {
    try {
      const offset = Number(new URL(next, MAL_API_ORIGIN).searchParams.get('offset'));
      if (Number.isSafeInteger(offset) && offset > currentOffset) return offset;
    } catch {}
  }
  return Array.isArray(payload?.data) && payload.data.length >= pageSize ? currentOffset + pageSize : null;
}

export class NimbusCatalogStore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS catalog_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS model_targets (mal_id INTEGER PRIMARY KEY)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS anime_catalog (
      mal_id INTEGER PRIMARY KEY,
      mean REAL NOT NULL,
      release_date TEXT,
      payload TEXT NOT NULL,
      added_at INTEGER NOT NULL
    )`);
  }

  getMeta(key, fallback = '') {
    const row = this.sql.exec('SELECT value FROM catalog_meta WHERE key = ?', key).toArray()[0];
    return row ? row.value : fallback;
  }

  setMeta(key, value) {
    this.sql.exec(
      'INSERT INTO catalog_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key, String(value)
    );
  }

  readStatus() {
    const row = this.sql.exec('SELECT COUNT(*) AS count, COALESCE(MAX(added_at), 0) AS updated_at FROM anime_catalog').toArray()[0] || {};
    const seedStatus = this.getMeta('seedStatus', 'queued');
    return {
      ready: seedStatus === 'ready',
      seedStatus,
      seedOffset: Number(this.getMeta('seedOffset', 0)) || 0,
      seedScanned: Number(this.getMeta('seedScanned', 0)) || 0,
      targetCount: Number(this.getMeta('targetCount', 0)) || 0,
      catalogCount: Number(row.count) || 0,
      lastUpdatedAt: Number(row.updated_at) || 0,
      lastMonthlySyncAt: Number(this.getMeta('lastMonthlySyncAt', 0)) || 0,
      lastError: this.getMeta('lastError', '') || null,
      retryAt: Number(this.getMeta('retryAt', 0)) || 0,
      minimumMean: 6,
      source: 'official MyAnimeList API v2'
    };
  }

  async initializeTargets() {
    if (this.getMeta('targetsInitialized', '0') === '1') return;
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
    this.setMeta('seedStatus', 'building');
    this.setMeta('seedOffset', '0');
    this.setMeta('seedScanned', '0');
    this.setMeta('targetCount', ids.length);
    this.setMeta('seedStartedAt', Date.now());
  }

  addAnime(node, addedAt = Date.now()) {
    const id = Number(node?.id);
    const mean = Number(node?.mean);
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(mean) || mean < 6) return false;
    const releaseDate = String(node?.start_date || '');
    const payload = JSON.stringify({ ...node, _catalogStartDate: releaseDate });
    this.sql.exec(
      'INSERT OR IGNORE INTO anime_catalog (mal_id, mean, release_date, payload, added_at) VALUES (?, ?, ?, ?, ?)',
      id, mean, releaseDate, payload, addedAt
    );
    const changed = this.sql.exec('SELECT changes() AS changed').toArray()[0];
    return Number(changed?.changed) > 0;
  }

  async seedStep() {
    await this.initializeTargets();
    const retryAt = Number(this.getMeta('retryAt', 0)) || 0;
    if (Date.now() < retryAt) return this.readStatus();
    const targetRows = this.sql.exec('SELECT mal_id FROM model_targets').toArray();
    const targets = new Set(targetRows.map(row => Number(row.mal_id)));
    let offset = Number(this.getMeta('seedOffset', 0)) || 0;
    let scanned = Number(this.getMeta('seedScanned', 0)) || 0;
    for (let page = 0; page < CATALOG_SEED_PAGES_PER_TICK; page++) {
      let payload;
      try {
        payload = await malApiJson('/anime/ranking', {
          ranking_type: 'favorite', limit: CATALOG_SEED_PAGE_SIZE, offset, fields: MAL_API_FIELDS
        }, this.env);
      } catch (error) {
        this.setMeta('lastError', error?.message || 'MAL ranking request failed.');
        this.setMeta('retryAt', Date.now() + CATALOG_SEED_RETRY_MS);
        return this.readStatus();
      }
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      const now = Date.now();
      for (const row of rows) {
        const node = row?.node || row;
        if (targets.has(Number(node?.id))) this.addAnime(node, now);
      }
      scanned += rows.length;
      const next = parseNextOffset(payload, offset, CATALOG_SEED_PAGE_SIZE);
      if (next === null || rows.length === 0) {
        this.setMeta('seedScanned', scanned);
        this.setMeta('seedStatus', 'initial_recent');
        this.setMeta('seedCompletedAt', now);
        this.setMeta('lastMonthlySyncAt', 0);
        this.setMeta('lastError', '');
        this.setMeta('retryAt', 0);
        return this.readStatus();
      }
      offset = next;
      this.setMeta('seedOffset', offset);
      this.setMeta('seedScanned', scanned);
      // Respect MAL API throttling while keeping each Cron invocation short.
      if (page + 1 < CATALOG_SEED_PAGES_PER_TICK) await delay(1000);
    }
    this.setMeta('lastError', '');
    this.setMeta('retryAt', 0);
    return this.readStatus();
  }

  async syncMonthlyAdditions() {
    const now = Date.now();
    const response = await handleRecentCatalog(
      new URL(`https://nimbus.internal/api/mal-catalog/recent?limit=${CATALOG_MONTHLY_LIMIT}`),
      this.env
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(payload?.data)) {
      throw new Error(payload?.message || `Monthly MAL catalogue sync failed (HTTP ${response.status}).`);
    }
    let added = 0;
    for (const node of payload.data) {
      if (Number(node?.mean) < 6) continue;
      const releasedAt = startDateValue(node);
      if (!releasedAt || releasedAt > now) continue;
      if (this.addAnime(node, now)) added++;
    }
    this.setMeta('lastMonthlySyncAt', now);
    this.setMeta('lastMonthlyAddedCount', added);
    this.setMeta('lastError', '');
    this.setMeta('retryAt', 0);
    return this.readStatus();
  }

  async tick() {
    try {
      const seedStatus = this.getMeta('seedStatus', 'queued');
      const retryAt = Number(this.getMeta('retryAt', 0)) || 0;
      if (Date.now() < retryAt) return this.readStatus();
      if (seedStatus === 'initial_recent') {
        try {
          await this.syncMonthlyAdditions();
          this.setMeta('seedStatus', 'ready');
          return this.readStatus();
        } catch (error) {
          this.setMeta('lastError', error?.message || 'Initial recent-title sync failed.');
          this.setMeta('retryAt', Date.now() + 6 * 60 * 60 * 1000);
          return this.readStatus();
        }
      }
      if (seedStatus !== 'ready') return await this.seedStep();
      const lastMonthly = Number(this.getMeta('lastMonthlySyncAt', 0)) || 0;
      if (!lastMonthly || Date.now() - lastMonthly >= CATALOG_MONTHLY_REFRESH_MS) {
        try { return await this.syncMonthlyAdditions(); }
        catch (error) {
          this.setMeta('lastError', error?.message || 'Monthly MAL catalogue sync failed.');
          this.setMeta('retryAt', Date.now() + 6 * 60 * 60 * 1000);
        }
      }
      return this.readStatus();
    } catch (error) {
      this.setMeta('lastError', error?.message || 'Background catalogue job failed.');
      this.setMeta('retryAt', Date.now() + CATALOG_SEED_RETRY_MS);
      return this.readStatus();
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/tick' && request.method === 'POST') return json(await this.tick());
    if (url.pathname === '/status' && request.method === 'GET') return json(this.readStatus(), 200, { 'Cache-Control': 'no-store' });
    if (url.pathname === '/catalog' && request.method === 'GET') {
      const status = this.readStatus();
      if (!status.ready) return json({ ...status, data: [], ready: false }, 202, { 'Cache-Control': 'no-store' });
      const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 500));
      const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const countRow = since
        ? this.sql.exec('SELECT COUNT(*) AS count FROM anime_catalog WHERE added_at > ?', since).toArray()[0]
        : this.sql.exec('SELECT COUNT(*) AS count FROM anime_catalog').toArray()[0];
      const query = since
        ? this.sql.exec('SELECT payload FROM anime_catalog WHERE added_at > ? ORDER BY added_at ASC, mal_id ASC LIMIT ? OFFSET ?', since, limit + 1, offset).toArray()
        : this.sql.exec('SELECT payload FROM anime_catalog ORDER BY release_date DESC, mal_id DESC LIMIT ? OFFSET ?', limit + 1, offset).toArray();
      const hasMore = query.length > limit;
      const rows = query.slice(0, limit).map(row => { try { return JSON.parse(row.payload); } catch { return null; } }).filter(Boolean);
      return json({
        ready: true, data: rows, hasMore, nextOffset: hasMore ? offset + rows.length : null,
        meta: { ...status, filteredCount: Number(countRow?.count) || 0, minimumMean: 6 }
      }, 200, { 'Cache-Control': 'public, max-age=300' });
    }
    return json({ message: 'Unknown internal catalogue route.' }, 404);
  }
}

function applyCors(request, response) {
  const origin = request.headers.get('Origin');
  const headers = new Headers(response.headers);
  if (origin === ALLOWED_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Accept');
    headers.set('Access-Control-Expose-Headers', 'X-Nimbus-Worker, X-Nimbus-List-Status, X-Nimbus-Catalog-Source, Retry-After');
    headers.set('Vary', 'Origin');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin');
    if (origin && origin !== ALLOWED_ORIGIN) return json({ message: 'Origin not allowed.' }, 403);
    if (request.method === 'OPTIONS') {
      return applyCors(request, new Response(null, {
        status: 204,
        headers: {
          Allow: 'GET, OPTIONS',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Accept',
          'Access-Control-Max-Age': '86400',
          'Cache-Control': 'no-store'
        }
      }));
    }
    let response;
    if (url.pathname === '/api/catalog/status' || url.pathname === '/api/catalog') {
      if (request.method !== 'GET') return applyCors(request, json({ message: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' }));
      if (!env?.NIMBUS_CATALOG) response = json({ message: 'Nimbus cloud catalogue storage is not configured. Deploy the complete Nimbus 73 package.' }, 503);
      else {
        const stub = env.NIMBUS_CATALOG.get(env.NIMBUS_CATALOG.idFromName(NIMBUS_CATALOG_OBJECT_NAME));
        const internalPath = url.pathname.endsWith('/status') ? '/status' : `/catalog${url.search}`;
        response = await stub.fetch(`https://catalog.internal${internalPath}`, { method: 'GET' });
      }
    } else if (url.pathname === '/api/health' && request.method === 'GET') {
      response = json({
        ok: true,
        service: 'Nimbus Anime API',
        version: 73,
        recommendationProvider: 'Nimbus trained collaborative model + permanently stored local MAL catalogue',
        catalogueProvider: 'Cloudflare SQLite Durable Object with scheduled MAL sync',
        catalogueMinimumMean: 6,
        profileProvider: 'MyAnimeList public username list',
        metadataProvider: 'Official MyAnimeList API v2 and MyAnimeList catalogue pages',
        malApiConfigured: Boolean(String(env?.MAL_CLIENT_ID || env?.MAL_API_CLIENT_ID || BUILT_IN_MAL_CLIENT_ID).trim()),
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
