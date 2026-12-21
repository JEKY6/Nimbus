// Nimbus Anime 48 — full-stack Cloudflare Worker.
// Serves the Nimbus frontend from the ASSETS binding and handles MAL/Sprout API routes.
const MAL_API_ORIGIN = 'https://api.myanimelist.net';
const SPROUT_RECOMMENDATION_URL = 'https://anime.ameo.dev/recommendation/recommendation';
const NIMBUS_WORKER_MARKER = 'nimbus-anime-48';
const ALLOWED_ORIGIN = 'https://jolly-cloud-642c.lalikjakub613.workers.dev';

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

function workerHeaders(extra = {}) {
  return { 'X-Nimbus-Worker': NIMBUS_WORKER_MARKER, ...extra };
}

async function handleMalApi(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'Allow': 'POST, OPTIONS', 'Cache-Control': 'no-store' } });
  }
  if (request.method !== 'POST') return json({ message: 'Method not allowed.' }, 405, { 'Allow': 'POST, OPTIONS' });

  let body;
  try { body = await request.json(); }
  catch { return json({ message: 'A valid JSON request body is required.' }, 400); }

  const clientId = String(body?.clientId || '').trim();
  const apiPath = String(body?.path || '').trim();
  if (clientId.length < 8 || clientId.length > 128) return json({ message: 'The MAL Client ID is missing or invalid.' }, 400);
  if (apiPath.length > 2048 || !apiPath.startsWith('/') || apiPath.startsWith('//') || apiPath.includes('..')) {
    return json({ message: 'Invalid MAL API path.' }, 400);
  }

  const pathOnly = apiPath.split('?')[0];
  const matchAllowed =
    /^\/users\/[A-Za-z0-9._-]{1,64}\/animelist$/.test(pathOnly) ||
    /^\/anime\/ranking$/.test(pathOnly) ||
    /^\/anime\/\d+$/.test(pathOnly);
  if (!matchAllowed) return json({ message: 'This MAL API route is not enabled in Nimbus.' }, 403);

  let upstreamUrl;
  try { upstreamUrl = new URL(`/v2${apiPath}`, MAL_API_ORIGIN); }
  catch { return json({ message: 'Invalid MAL API URL.' }, 400); }
  if (upstreamUrl.origin !== MAL_API_ORIGIN || !upstreamUrl.pathname.startsWith('/v2/')) {
    return json({ message: 'The MAL API destination is not allowed.' }, 400);
  }

  try {
    const upstream = await fetch(upstreamUrl.toString(), {
      method: 'GET',
      headers: { 'X-MAL-CLIENT-ID': clientId, 'Accept': 'application/json' }
    });
    const headers = workerHeaders({
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Nimbus-Upstream-Status': String(upstream.status),
      'X-Nimbus-Upstream-Path': upstreamUrl.pathname
    });
    const retryAfter = upstream.headers.get('Retry-After');
    if (retryAfter) headers['Retry-After'] = retryAfter;
    if (!upstream.ok) {
      const rawBody = await upstream.text();
      let upstreamMessage = '';
      try {
        const parsed = JSON.parse(rawBody);
        upstreamMessage = String(parsed?.message || parsed?.error || parsed?.error_description || '');
      } catch {
        upstreamMessage = rawBody.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 360);
      }
      return json({
        message: `MyAnimeList returned HTTP ${upstream.status}.`,
        endpoint: upstreamUrl.pathname,
        upstreamMessage: upstreamMessage || 'MAL did not provide an explanatory error message.'
      }, upstream.status, headers);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return json({ message: 'Could not connect to the official MyAnimeList API.' }, 502);
  }
}

async function handleSproutRecommendations(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'Allow': 'POST, OPTIONS', 'Cache-Control': 'no-store' } });
  }
  if (request.method !== 'POST') return json({ message: 'Method not allowed.' }, 405, { 'Allow': 'POST, OPTIONS' });

  let body;
  try { body = await request.json(); }
  catch { return json({ message: 'A valid JSON request body is required.' }, 400); }

  if (!Array.isArray(body?.profile) || body.profile.length === 0) {
    return json({ message: 'The MAL profile is empty or invalid.' }, 400);
  }
  if (body.profile.length > 5000) {
    return json({ message: 'Sprout accepts at most 5,000 profile entries. Nimbus received more than that.' }, 413);
  }
  if (body.excludedRankingAnimeIDs != null && (!Array.isArray(body.excludedRankingAnimeIDs) || body.excludedRankingAnimeIDs.length > 2000)) {
    return json({ message: 'The excluded recommendation list is invalid or too large.' }, 400);
  }

  const profileById = new Map();
  for (const entry of body.profile) {
    const animeID = Number(entry?.id);
    const status = String(entry?.status || '').toLowerCase();
    const rawScore = Number(entry?.score);
    if (!Number.isSafeInteger(animeID) || animeID <= 0 || !['completed', 'dropped'].includes(status)) continue;
    const score = status === 'dropped'
      ? 1
      : (Number.isFinite(rawScore) ? Math.max(0, Math.min(10, rawScore)) : 0);
    // The public rawProfile schema accepts only animeID + score, not a MAL list status.
    // Treat Dropped as a low rating so the legacy model receives a negative signal.
    profileById.set(animeID, { animeID, score });
  }
  const profile = [...profileById.values()];
  if (!profile.length) return json({ message: 'No valid Completed or Dropped MAL entries were supplied.' }, 400);

  const excluded = [...new Set((body.excludedRankingAnimeIDs || [])
    .map(Number).filter(id => Number.isSafeInteger(id) && id > 0))].slice(0, 2000);

  // modelName=legacy is a public selector in Sprout's current server. It proxies to the
  // still-running pre-2026 application that serves the original TensorFlow.js model.
  const sproutPayload = {
    availableAnimeMetadataIDs: [],
    dataSource: { type: 'rawProfile', profile },
    excludedRankingAnimeIDs: excluded,
    excludedGenreIDs: [],
    modelName: 'legacy',
    includeContributors: false,
    includeExtraSeasons: true,
    includeONAsOVAsSpecials: true,
    includeMovies: true,
    includeMusic: true,
    profileSource: 'mal',
    filterPlanToWatch: false,
    logitWeight: 0.6,
    nicheBoostFactor: 0,
    popularityAttenuationFactor: 0.0008
  };

  try {
    const upstream = await fetch(SPROUT_RECOMMENDATION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(sproutPayload)
    });
    const raw = await upstream.text();
    if (!upstream.ok) {
      let detail = '';
      try {
        const parsed = JSON.parse(raw);
        detail = String(parsed?.message || parsed?.body || parsed?.detail || parsed?.error || '');
      } catch {
        detail = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      }
      return json({
        message: `Sprout returned HTTP ${upstream.status}${detail ? `: ${detail}` : '.'}`,
        upstreamStatus: upstream.status
      }, 502, workerHeaders({ 'X-Nimbus-Sprout-Status': String(upstream.status) }));
    }

    let result;
    try { result = JSON.parse(raw); }
    catch { return json({ message: 'Sprout returned an unreadable response instead of JSON.' }, 502); }
    if (!result || !Array.isArray(result.recommendations) || !result.animeData || typeof result.animeData !== 'object') {
      return json({ message: 'Sprout returned an unexpected response. The recommendation or anime metadata data is missing.' }, 502);
    }
    return json({
      recommendations: result.recommendations,
      animeData: result.animeData,
      source: 'Sprout legacy TensorFlow.js',
      profileEntries: profile.length
    }, 200, workerHeaders({ 'X-Nimbus-Sprout-Status': '200' }));
  } catch {
    return json({ message: 'Could not connect to Sprout. Its recommendation service may be temporarily unavailable.' }, 502);
  }
}

function videoJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'X-Nimbus-Worker': NIMBUS_WORKER_MARKER }
  });
}

async function handleMalVideos(request) {
  if (request.method !== 'GET') return videoJson({ message: 'Method not allowed.', promos: [] }, 405);
  const requestUrl = new URL(request.url);
  const id = Number(requestUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return videoJson({ message: 'A valid MAL anime ID is required.' , promos: [] }, 400);

  try {
    const response = await fetch(`https://myanimelist.net/anime/${id}/video`, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml',
        'User-Agent': 'Mozilla/5.0 (compatible; NimbusAnime/1.0; +https://myanimelist.net)'
      }
    });
    if (!response.ok) return videoJson({ message: `MAL video page returned HTTP ${response.status}.`, promos: [] }, response.status);
    let html = await response.text();
    html = html.replace(/\\u002F/g, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&');
    const found = new Map();
    const patterns = [
      /(?:youtube-nocookie\.com|youtube\.com)\/embed\/([A-Za-z0-9_-]{11})/gi,
      /youtube\.com\/watch\?[^\"'\s<>]*?v=([A-Za-z0-9_-]{11})/gi,
      /youtu\.be\/([A-Za-z0-9_-]{11})/gi
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(html)) !== null) {
        const videoId = match[1];
        if (found.has(videoId)) continue;
        const snippet = html.slice(Math.max(0, match.index - 900), Math.min(html.length, match.index + 160));
        const titleMatch = snippet.match(/(?:title|data-title|aria-label)=[\"']([^\"']{2,120})[\"']/i);
        const title = titleMatch ? titleMatch[1].replace(/<[^>]*>/g, '').trim() : `Trailer ${found.size + 1}`;
        found.set(videoId, {
          title: title || `Trailer ${found.size + 1}`,
          videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
          imageUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
        });
      }
    }
    return videoJson({ promos: [...found.values()] });
  } catch {
    return videoJson({ message: 'Could not retrieve trailer information from MyAnimeList.', promos: [] }, 502);
  }
}


function applyCors(request, response) {
  const origin = request.headers.get('Origin');
  const headers = new Headers(response.headers);
  if (origin === ALLOWED_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Accept');
    headers.set('Access-Control-Expose-Headers', 'X-Nimbus-Worker, X-Nimbus-Upstream-Status, X-Nimbus-Upstream-Path, X-Nimbus-Sprout-Status, Retry-After');
    headers.set('Vary', 'Origin');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Serve all non-API requests from the static site bundled with this Worker.
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const origin = request.headers.get('Origin');
    if (origin && origin !== ALLOWED_ORIGIN) {
      return json({ message: 'Origin not allowed.' }, 403);
    }
    if (request.method === 'OPTIONS') {
      return applyCors(request, new Response(null, {
        status: 204,
        headers: {
          'Allow': 'GET, POST, OPTIONS',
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
        version: 48,
        recommendationProvider: 'Sprout legacy TensorFlow.js',
        deploymentMode: 'github-full-stack-worker'
      }, 200, workerHeaders());
    } else if (url.pathname === '/api/mal') {
      response = await handleMalApi(request);
    } else if (url.pathname === '/api/mal-videos') {
      response = await handleMalVideos(request);
    } else if (url.pathname === '/api/sprout') {
      response = await handleSproutRecommendations(request);
    } else {
      response = json({ message: 'Nimbus API route not found.' }, 404);
    }
    return applyCors(request, response);
  }
};
