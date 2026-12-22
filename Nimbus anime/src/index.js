// Nimbus Anime 56 — full-stack Cloudflare Worker.
// Public MAL username import + cached public MAL catalogue + browser-side hybrid recommender.
const MAL_LIST_ORIGIN = 'https://myanimelist.net';
const MAL_CATALOG_ORIGIN = 'https://jikan.lucashdo.com/v1';
const NIMBUS_WORKER_MARKER = 'nimbus-anime-56';
const ALLOWED_ORIGIN = 'https://nimbus.lalikjakub613.workers.dev';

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

async function handleMalList(url) {
  const username = safeUsername(url.searchParams.get('username'));
  const status = String(url.searchParams.get('status') || '').toLowerCase();
  const statusCode = status === 'completed' ? 2 : status === 'dropped' ? 4 : 0;
  const offset = Number(url.searchParams.get('offset') || 0);
  if (!username) return json({ message: 'A valid public MyAnimeList username is required.' }, 400);
  if (!statusCode) return json({ message: 'Only completed and dropped lists are supported.' }, 400);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 300000 || offset % 300 !== 0) {
    return json({ message: 'The list offset is invalid.' }, 400);
  }
  const upstreamUrl = new URL(`/animelist/${encodeURIComponent(username)}/load.json`, MAL_LIST_ORIGIN);
  upstreamUrl.searchParams.set('status', String(statusCode));
  upstreamUrl.searchParams.set('offset', String(offset));
  try {
    const upstream = await fetch(upstreamUrl, {
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (compatible; NimbusAnime/56.0; +https://myanimelist.net)'
      },
      cf: { cacheTtl: 120, cacheEverything: true }
    });
    if (!upstream.ok) {
      const detail = (await upstream.text()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
      return json({ message: `MyAnimeList public list returned HTTP ${upstream.status}${detail ? `: ${detail}` : '.'}`, upstreamStatus: upstream.status }, upstream.status);
    }
    let rows;
    try { rows = await upstream.json(); }
    catch { return json({ message: 'MyAnimeList did not return its public list as JSON.' }, 502); }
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
        list_status: {
          status,
          score: Math.max(0, Math.min(10, Number(row?.score) || 0))
        }
      };
    }).filter(Boolean);
    const next = rows.length >= 300
      ? `${MAL_LIST_ORIGIN}/animelist/${encodeURIComponent(username)}/load.json?status=${statusCode}&offset=${offset + 300}`
      : null;
    return json({ data, paging: { next }, source: 'MyAnimeList public list' }, 200, {
      'Cache-Control': 'public, max-age=60',
      'X-Nimbus-List-Status': status
    });
  } catch {
    return json({ message: 'Could not connect to the MyAnimeList public list. It may be temporarily unavailable or private.' }, 502);
  }
}

function allowedCatalogPath(pathname) {
  return /^\/anime(?:\/\d+(?:\/relations)?)?$/.test(pathname) || /^\/seasons\/(?:now|upcoming|\d{4}-(?:winter|spring|summer|fall))$/.test(pathname) || pathname === '/genres/anime';
}
async function handleMalCatalog(request, url) {
  if (request.method !== 'GET') return json({ message: 'Method not allowed.' }, 405, { Allow: 'GET, OPTIONS' });
  const path = url.pathname.replace(/^\/api\/mal-catalog/, '') || '/';
  if (!allowedCatalogPath(path)) return json({ message: 'This MyAnimeList catalogue route is not available.' }, 404);
  const target = new URL(`${MAL_CATALOG_ORIGIN}${path}`);
  const allowedParams = new Set(['q', 'page', 'status', 'type', 'rating', 'score', 'genres', 'order_by', 'sort', 'filter', 'start_date', 'end_date']);
  for (const [key, value] of url.searchParams.entries()) {
    if (!allowedParams.has(key)) return json({ message: `Unsupported catalogue parameter: ${key}` }, 400);
    if (value.length > 100) return json({ message: 'A catalogue query parameter is too long.' }, 400);
    target.searchParams.set(key, value);
  }
  try {
    const upstream = await fetch(target, {
      headers: { Accept: 'application/json', 'User-Agent': 'NimbusAnime/56.0 (+https://nimbus.lalikjakub613.workers.dev)' },
      cf: { cacheTtl: 21600, cacheEverything: true }
    });
    const body = await upstream.text();
    const contentType = upstream.headers.get('Content-Type') || 'application/json; charset=utf-8';
    return new Response(body, {
      status: upstream.status,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': upstream.ok ? 'public, max-age=21600' : 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Nimbus-Worker': NIMBUS_WORKER_MARKER,
        'X-Nimbus-Catalog-Source': 'MyAnimeList public catalogue'
      }
    });
  } catch {
    return json({ message: 'Could not reach the public MyAnimeList catalogue.' }, 502);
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
    if (url.pathname === '/api/health' && request.method === 'GET') {
      response = json({
        ok: true,
        service: 'Nimbus Anime API',
        version: 56,
        recommendationProvider: 'Nimbus trained collaborative model + content-based recent catalogue',
        profileProvider: 'MyAnimeList public username list',
        metadataProvider: 'MyAnimeList public catalogue mirror',
        modelAssets: '/model/'
      });
    } else if (url.pathname === '/api/mal-list' && request.method === 'GET') {
      response = await handleMalList(url);
    } else if (url.pathname === '/api/mal-catalog' || url.pathname.startsWith('/api/mal-catalog/')) {
      response = await handleMalCatalog(request, url);
    } else {
      response = json({ message: 'Nimbus API route not found.' }, 404);
    }
    return applyCors(request, response);
  }
};
