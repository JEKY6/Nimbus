import worker from '../src/index.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const origin = 'https://jolly-cloud-642c.lalikjakub613.workers.dev';
const originalFetch = globalThis.fetch;
const upstreamCalls = [];

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  upstreamCalls.push({ url, init });
  if (url.startsWith('https://api.myanimelist.net/')) {
    return new Response(JSON.stringify({ data: [], paging: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  if (url === 'https://anime.ameo.dev/recommendation/recommendation') {
    return new Response(JSON.stringify({
      recommendations: [{ id: 123 }],
      animeData: { '123': { id: 123, title: 'Test anime', main_picture: { large: 'https://example.com/a.jpg' } } }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === 'https://myanimelist.net/anime/123/video') {
    return new Response('<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' }
    });
  }
  throw new Error(`Unexpected upstream URL: ${url}`);
};

try {
  const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.match(html, /nimbus-anime-48/);
  assert.match(html, /Number\(payload\?\.version\)!==48/);
  assert.match(html, /const NIMBUS_API_BASE = \"\"/);

  const env = {
    ASSETS: {
      async fetch(request) {
        return new Response('<!doctype html><title>Nimbus</title>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Test-Assets': 'ok' }
        });
      }
    }
  };

  const health = await worker.fetch(new Request(`${origin}/api/health`), env);
  const healthBody = await health.json();
  assert.equal(health.status, 200);
  assert.equal(healthBody.version, 48);
  assert.equal(healthBody.deploymentMode, 'github-full-stack-worker');

  const home = await worker.fetch(new Request(`${origin}/`), env);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Nimbus/);
  assert.equal(home.headers.get('X-Test-Assets'), 'ok');

  const sprout = await worker.fetch(new Request(`${origin}/api/sprout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': origin },
    body: JSON.stringify({
      profile: [{ id: 1, status: 'completed', score: 9 }, { id: 2, status: 'dropped', score: 0 }],
      excludedRankingAnimeIDs: []
    })
  }), env);
  const sproutBody = await sprout.json();
  assert.equal(sprout.status, 200);
  assert.equal(sproutBody.source, 'Sprout legacy TensorFlow.js');
  const sproutCall = upstreamCalls.find(call => call.url === 'https://anime.ameo.dev/recommendation/recommendation');
  assert.ok(sproutCall, 'Sprout upstream should be called');
  const sentProfile = JSON.parse(sproutCall.init.body).dataSource.profile;
  assert.equal(sentProfile.length, 2);
  assert.equal(sentProfile.find(item => item.animeID === 2).score, 1, 'Dropped should be converted to a low score');

  console.log('Nimbus Anime 48 smoke tests passed.');
} finally {
  globalThis.fetch = originalFetch;
}
