// Nimbus Anime 50 — full-stack Cloudflare Worker.
// Public MAL username import + AniList metadata + the browser-hosted Nimbus model.
const MAL_LIST_ORIGIN = 'https://myanimelist.net';
const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const NIMBUS_WORKER_MARKER = 'nimbus-anime-50';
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
        'User-Agent': 'Mozilla/5.0 (compatible; NimbusAnime/50.0; +https://myanimelist.net)'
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

async function handleAniListMetadata(request) {
  if (request.method !== 'POST') return json({ message: 'Method not allowed.' }, 405, { Allow: 'POST, OPTIONS' });
  let body;
  try { body = await request.json(); }
  catch { return json({ message: 'A valid JSON request body is required.' }, 400); }
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))] : [];
  if (!ids.length || ids.length > 50) return json({ message: 'Provide between 1 and 50 valid MAL anime IDs.' }, 400);

  const query = `query ($ids: [Int]) {
    Page(page: 1, perPage: 50) {
      media(type: ANIME, idMal_in: $ids) {
        id idMal title { english romaji native }
        coverImage { extraLarge large medium }
        description(asHtml: false) format startDate { year } seasonYear
        averageScore genres tags { name rank isMediaSpoiler }
        episodes isAdult trailer { id site thumbnail }
        studios(isMain: true) { nodes { name } }
        relations { edges { relationType node { idMal type title { english romaji } } } }
      }
    }
  }`;
  try {
    const upstream = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ query, variables: { ids } })
    });
    const raw = await upstream.text();
    let payload;
    try { payload = JSON.parse(raw); }
    catch { return json({ message: 'AniList returned an unreadable metadata response.' }, 502); }
    if (!upstream.ok) {
      const message = String(payload?.errors?.[0]?.message || payload?.message || `AniList returned HTTP ${upstream.status}.`);
      return json({ message, upstreamStatus: upstream.status }, upstream.status);
    }
    return json(payload, 200, { 'Cache-Control': 'no-store' });
  } catch {
    return json({ message: 'Could not connect to AniList for anime metadata.' }, 502);
  }
}

function applyCors(request, response) {
  const origin = request.headers.get('Origin');
  const headers = new Headers(response.headers);
  if (origin === ALLOWED_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Accept');
    headers.set('Access-Control-Expose-Headers', 'X-Nimbus-Worker, X-Nimbus-List-Status, Retry-After');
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
          Allow: 'GET, POST, OPTIONS',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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
        version: 50,
        recommendationProvider: 'Nimbus trained collaborative autoencoder',
        profileProvider: 'MyAnimeList public username list',
        metadataProvider: 'AniList GraphQL',
        modelAssets: '/model/'
      });
    } else if (url.pathname === '/api/mal-list' && request.method === 'GET') {
      response = await handleMalList(url);
    } else if (url.pathname === '/api/anilist' && request.method === 'POST') {
      response = await handleAniListMetadata(request);
    } else {
      response = json({ message: 'Nimbus API route not found.' }, 404);
    }
    return applyCors(request, response);
  }
};
