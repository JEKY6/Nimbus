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

const tmdbCandidates = new Map();
const tvdbCandidates = new Map();
function addCandidate(candidates, malId, target) {
  if (!candidates.has(malId)) candidates.set(malId, new Set());
  candidates.get(malId).add(target);
}
for (const row of rows) {
  if (!Number.isSafeInteger(row.mal_id) || row.mal_id <= 0) continue;
  const isSeries = row.type === 'TV' || row.type === 'ONA';
  // Show-level artwork is only used for an explicitly matched first season.
  if (isSeries && row.season?.tvdb === 1 && Number.isSafeInteger(row.tvdb_id) && row.tvdb_id > 0) {
    addCandidate(tvdbCandidates, row.mal_id, row.tvdb_id);
  }

  const ids = row.themoviedb_id;
  if (!ids) continue;
  const movieIds = Array.isArray(ids.movie) ? ids.movie : [ids.movie];
  const tv = isSeries && row.season?.tmdb === 1;
  const movie = row.type === 'MOVIE' && movieIds.length === 1;
  if (!tv && !movie) continue;
  const tmdbId = tv ? ids.tv : movieIds[0];
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) continue;

  addCandidate(tmdbCandidates, row.mal_id, `${tv ? 'tv' : 'movie'}/${tmdbId}`);
}

function unambiguousTitles(candidates) {
  return Object.fromEntries([...candidates]
    .filter(([, targets]) => targets.size === 1)
    .map(([malId, targets]) => [malId, [...targets][0]]));
}
const titles = unambiguousTitles(tmdbCandidates);
const tvdb = unambiguousTitles(tvdbCandidates);

if (!Object.keys(titles).length) throw new Error('The input has no usable mappings.');
const output = [
  '{',
  `  "source": ${JSON.stringify(upstream)},`,
  '  "license": "https://opendatacommons.org/licenses/odbl/1-0/",',
  '  "titles": {',
  Object.entries(titles).map(([id, target]) => `    "${id}": "${target}"`).join(',\n'),
  '  },',
  '  "tvdb": {',
  Object.entries(tvdb).map(([id, target]) => `    "${id}": ${target}`).join(',\n'),
  '  }',
  '}',
  ''
].join('\n');
await writeFile(new URL('../src/tmdb-mapping.json', import.meta.url), output);
console.log(`Mapped ${Object.keys(titles).length} MAL titles to TMDB and ${Object.keys(tvdb).length} to TVDB.`);
