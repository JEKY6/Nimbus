import { readFile, writeFile } from 'node:fs/promises';

const revision = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(revision || '')) {
  throw new Error('Provide a Fribb/anime-lists commit SHA and optionally a local copy of anime-list-mini.json.');
}

const upstream = `https://raw.githubusercontent.com/Fribb/anime-lists/${revision}/anime-list-mini.json`;
const rows = process.argv[3]
  ? JSON.parse(await readFile(process.argv[3], 'utf8'))
  : await fetch(upstream).then(response => {
    if (!response.ok) throw new Error(`Mapping download failed: HTTP ${response.status}`);
    return response.json();
  });

const candidates = new Map();
for (const row of rows) {
  if (!Number.isSafeInteger(row.mal_id) || row.mal_id <= 0) continue;
  const ids = row.themoviedb_id;
  if (!ids) continue;

  // TMDB offers show-level backdrops. Use them only for the first season.
  const movieIds = Array.isArray(ids.movie) ? ids.movie : [ids.movie];
  const tv = (row.type === 'TV' || row.type === 'ONA') && row.season?.tmdb === 1;
  const movie = row.type === 'MOVIE' && movieIds.length === 1;
  if (!tv && !movie) continue;
  const tmdbId = tv ? ids.tv : movieIds[0];
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) continue;

  const target = `${tv ? 'tv' : 'movie'}/${tmdbId}`;
  if (!candidates.has(row.mal_id)) candidates.set(row.mal_id, new Set());
  candidates.get(row.mal_id).add(target);
}

const titles = Object.fromEntries([...candidates]
  .filter(([, targets]) => targets.size === 1)
  .sort(([a], [b]) => a - b)
  .map(([malId, targets]) => [malId, [...targets][0]]));

if (!Object.keys(titles).length) throw new Error('The input has no usable mappings.');
const output = [
  '{',
  `  "source": ${JSON.stringify(upstream)},`,
  '  "license": "https://opendatacommons.org/licenses/odbl/1-0/",',
  '  "titles": {',
  Object.entries(titles).map(([id, target]) => `    "${id}": "${target}"`).join(',\n'),
  '  }',
  '}',
  ''
].join('\n');
await writeFile(new URL('../src/tmdb-mapping.json', import.meta.url), output);
console.log(`Mapped ${Object.keys(titles).length} MAL titles.`);
