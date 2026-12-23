/* Nimbus Anime catalogue normalization for official MAL API v2 and MAL pages. */
(function (root) {
  'use strict';

  function malNames(items) {
    if (!Array.isArray(items)) return [];
    return [...new Set(items.map(item => String(
      typeof item === 'string' ? item : item?.name || item?.title || ''
    ).trim()).filter(Boolean))];
  }

  function normalizeMALFormat(type) {
    const value = String(type || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (value === 'TV SHORT') return 'TV_SHORT';
    if (value === 'TV SPECIAL') return 'SPECIAL';
    if (value === 'TV') return 'TV';
    if (value === 'MOVIE') return 'MOVIE';
    if (value === 'OVA') return 'OVA';
    if (value === 'ONA') return 'ONA';
    if (value === 'SPECIAL') return 'SPECIAL';
    if (value === 'MUSIC' || value === 'CM' || value === 'PV') return 'MUSIC';
    return value.replace(/ /g, '_') || 'UNKNOWN';
  }

  function malDateYear(data) {
    const value = data?.start_date || data?.aired?.from || data?.airedFrom || data?.startDate?.from || data?.startDate || '';
    const year = Number(data?.start_season?.year || data?.startSeason?.year) || Number(data?.year) || Number(String(value || '').slice(0, 4));
    return Number.isInteger(year) && year > 1900 ? year : null;
  }

  function malRelations(data) {
    const input = Array.isArray(data?.related_anime) ? data.related_anime : Array.isArray(data?.relations) ? data.relations : [];
    const output = [];
    const add = (relation, entry) => {
      const node = entry?.node || entry;
      const id = Number(node?.id ?? entry?.malId ?? entry?.mal_id ?? entry?.idMal ?? entry?.id);
      if (!Number.isSafeInteger(id) || id <= 0) return;
      output.push({
        relation: String(relation || entry?.relation || entry?.relationType || ''),
        malId: id,
        type: String(entry?.type || 'anime').toLowerCase(),
        title: String(node?.title || entry?.title || entry?.name || '')
      });
    };
    for (const relation of input) {
      if (relation?.node || relation?.relation_type) {
        add(relation.relation_type || relation.relation || relation.relationType, relation);
        continue;
      }
      if (relation && (relation.malId != null || relation.mal_id != null || relation.idMal != null || relation.id != null)) {
        add(relation.relation || relation.relationType, relation);
        continue;
      }
      const entries = relation?.entries || relation?.entry || relation?.anime || [];
      const list = Array.isArray(entries) ? entries : [entries];
      for (const entry of list) add(relation?.relation || relation?.relationType, entry);
    }
    const unique = new Map();
    for (const item of output) unique.set(`${item.relation}|${item.type}|${item.malId}`, item);
    return [...unique.values()];
  }

  function malTrailer(data) {
    const trailer = data?.trailer || {};
    let id = String(trailer?.youtubeId || trailer?.youtube_id || trailer?.id || '');
    if (!id && trailer?.url) {
      try { id = new URL(trailer.url).searchParams.get('v') || ''; } catch {}
    }
    if (!id) return null;
    return {
      id,
      site: 'YOUTUBE',
      thumbnail: String(trailer?.images?.maximum_image_url || trailer?.images?.large_image_url || trailer?.thumbnail || '')
    };
  }

  function decodeHtml(value) {
    return String(value || '').replace(/<[^>]*>/g, ' ')
      .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#0?39;/gi, "'")
      .replace(/&#x27;/gi, "'").replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/\s+/g, ' ').trim();
  }

  function parseMALPageMetadata(html) {
    const source = String(html || '');
    const extract = label => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`<span[^>]*class=["'][^"']*dark_text[^"']*["'][^>]*>\\s*${escaped}:?\\s*<\\/span>([\\s\\S]*?)(?=<span[^>]*class=["'][^"']*dark_text|<\\/div>)`, 'i');
      const match = source.match(re);
      if (!match) return { found: false, values: [] };
      const values = [...match[1].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)]
        .map(item => decodeHtml(item[1])).filter(Boolean);
      return { found: true, values: [...new Set(values)] };
    };
    const genres = extract('Genres');
    const themes = extract('Themes');
    const demographics = extract('Demographics');
    return {
      genres: genres.values,
      themes: themes.values,
      demographics: demographics.values,
      _malPageMetadataLoaded: genres.found
    };
  }

  function normalizeMALAnime(input, { isDetail = false } = {}) {
    const data = input?.node || input;
    const id = Number(data?.id ?? data?.malId ?? data?.mal_id ?? data?.idMal ?? data?.anime_id);
    if (!Number.isSafeInteger(id) || id <= 0) return null;

    const alternatives = data?.alternative_titles || {};
    const titles = Array.isArray(data?.titles) ? data.titles : [];
    const english = String(data?.titleEnglish || data?.title_english || alternatives?.en || titles.find(item => /english/i.test(item?.type || ''))?.title || '').trim();
    const mainTitle = String(data?.title || data?.titleJapanese || data?.title_japanese || '').trim();
    const japanese = String(data?.titleJapanese || data?.title_japanese || alternatives?.ja || titles.find(item => /japanese/i.test(item?.type || ''))?.title || mainTitle).trim();
    const image = String(
      data?.main_picture?.large || data?.main_picture?.medium || data?.imageUrl || data?.image_url || data?.images?.large || data?.images?.webp?.large_image_url ||
      data?.images?.webp?.image_url || data?.images?.jpg?.large_image_url || data?.images?.jpg?.image_url || data?.images?.medium || ''
    );
    const score = Number(data?.mean ?? data?.score) || 0;
    const relations = malRelations(data);
    const hasRelations = isDetail && (Array.isArray(data?.related_anime) || Array.isArray(data?.relations));
    const title = english || mainTitle || japanese || `Anime #${id}`;
    const studios = malNames(data?.studios);
    const year = malDateYear(data);
    const statusRaw = String(data?.status || '');
    const status = ({currently_airing:'Currently Airing',finished_airing:'Finished Airing',not_yet_aired:'Not yet aired'})[statusRaw] || statusRaw;

    return {
      idMal: id,
      title: { english: title, romaji: mainTitle || japanese || title },
      coverImage: { large: image },
      description: String(data?.synopsis || data?.description || ''),
      format: normalizeMALFormat(data?.media_type || data?.type || data?.format),
      startDate: { year },
      averageScore: score > 0 ? Math.round(score * 10) : 0,
      genres: malNames(data?.genres),
      tags: malNames(Array.isArray(data?.themes) && data.themes.length ? data.themes : data?.tags),
      demographics: malNames(data?.demographics),
      relations,
      trailer: malTrailer(data),
      _relationsLoaded: hasRelations,
      _detailsLoaded: Boolean(isDetail && Array.isArray(data?.genres)),
      _malPageMetadataLoaded: Boolean(data?._malPageMetadataLoaded),
      mal: {
        studios,
        numEpisodes: Number(data?.num_episodes ?? data?.episodes) || 0,
        nsfw: String(data?.rating || ''),
        mean: score,
        source: String(data?.source || ''),
        year,
        status
      }
    };
  }

  function relationFormatMatches(m) {
    const relations = Array.isArray(m?.relations) ? m.relations : [];
    const animeRelations = relations.filter(relation => String(relation?.type || 'anime').toLowerCase() === 'anime');
    const prequels = animeRelations.filter(relation => /prequel/i.test(String(relation?.relation || '')));
    const sequels = animeRelations.filter(relation => /sequel/i.test(String(relation?.relation || '')));
    const isTvSeason = new Set(['TV', 'TV_SHORT']).has(m?.format);
    const prequelIds = prequels.map(item => Number(item.malId)).filter(id => Number.isInteger(id) && id > 0);
    const sequelIds = sequels.map(item => Number(item.malId)).filter(id => Number.isInteger(id) && id > 0);
    return { isTvSeason, prequelIds, sequelIds, hasMultiSeasonRelation: prequelIds.length > 0 || sequelIds.length > 0 };
  }

  function categoryMatches(m, category, state = 'none') {
    const key = category?.key;
    const matched = Array.isArray(m?._serverMatchedCategories) && m._serverMatchedCategories.includes(key);
    const excluded = Array.isArray(m?._serverExcludedCategories) && m._serverExcludedCategories.includes(key);
    const resolved = Array.isArray(m?._serverResolvedCategories) && m._serverResolvedCategories.includes(key);
    if (state === 'include' && matched) return true;
    if (state === 'exclude' && excluded) return true;
    if (resolved) return false;
    const names = [ ...(m?.genres || []), ...(m?.tags || []), ...(m?.demographics || []) ]
      .map(item => String(typeof item === 'string' ? item : item?.name || item?.title || '').trim().toLowerCase()).filter(Boolean);
    const available = new Set(names);
    return (category?.values || []).some(value => available.has(String(value).trim().toLowerCase()));
  }

  function matchesSelectedCategories(m, categories, states) {
    const active = (categories || []).map(category => ({ category, state: states?.[category.key] || 'none' })).filter(item => item.state !== 'none');
    const included = active.filter(item => item.state === 'include');
    const excluded = active.filter(item => item.state === 'exclude');
    if (included.length && !included.every(item => categoryMatches(m, item.category, 'include'))) return false;
    if (excluded.some(item => categoryMatches(m, item.category, 'exclude'))) return false;
    return true;
  }

  function categoryTaxonomyOptions(category, taxonomy) {
    const preferred = category?.kind === 'tag'
      ? ['themes', 'demographics', 'explicit_genres', 'genres']
      : ['genres', 'explicit_genres'];
    const values = (category?.values || []).map(value => String(value).trim().toLowerCase());
    const matches = [];
    for (const value of values) {
      const found = (taxonomy || []).filter(item => String(item?.name || '').trim().toLowerCase() === value);
      found.sort((a, b) => {
        const ai = preferred.indexOf(String(a?.type || ''));
        const bi = preferred.indexOf(String(b?.type || ''));
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
      });
      const entry = found[0];
      const id = Number(entry?.malId ?? entry?.mal_id ?? entry?.id);
      if (Number.isSafeInteger(id) && id > 0 && !matches.some(item => item.id === id)) {
        matches.push({ id, value: String(entry.name), kind: category?.kind === 'tag' ? 'tag' : 'genre' });
      }
    }
    return matches;
  }

  function formatMatches(m, states, seenIds, completedIds) {
    const hasTv = Boolean(states?.tv);
    const hasMovie = Boolean(states?.movie);
    const hasExtra = Boolean(states?.extra);
    const hasMusic = Boolean(states?.music);
    const hasSequel = Boolean(states?.sequel);
    const hasMultiSeason = Boolean(states?.multiseason);
    const hasUnwatchedSequels = Boolean(states?.unwatchedsequel);
    if (['TV', 'TV_SHORT'].includes(m?.format) && !hasTv) return false;
    if (m?.format === 'MOVIE' && !hasMovie) return false;
    if (['OVA', 'ONA', 'SPECIAL'].includes(m?.format) && !hasExtra) return false;
    if (m?.format === 'MUSIC' && !hasMusic) return false;
    const { isTvSeason, prequelIds, hasMultiSeasonRelation } = relationFormatMatches(m);
    if (hasMultiSeason && !(isTvSeason && hasMultiSeasonRelation)) return false;
    const seen = seenIds instanceof Set ? seenIds : new Set(seenIds || []);
    const completed = completedIds instanceof Set ? completedIds : new Set(completedIds || []);
    if (hasUnwatchedSequels && !(isTvSeason && prequelIds.some(id => completed.has(id)))) return false;
    if (!hasMultiSeason && prequelIds.some(id => seen.has(id) && !completed.has(id))) return false;
    if (!hasSequel && !hasMultiSeason && prequelIds.some(id => !seen.has(id))) return false;
    return true;
  }

  root.NimbusCatalog = {
    malNames,
    normalizeMALFormat,
    malDateYear,
    malRelations,
    normalizeMALAnime,
    parseMALPageMetadata,
    relationFormatMatches,
    categoryMatches,
    matchesSelectedCategories,
    categoryTaxonomyOptions,
    formatMatches
  };
})(globalThis);
