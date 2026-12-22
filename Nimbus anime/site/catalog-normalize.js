/* Nimbus Anime catalog normalization.
 * Supports the documented camelCase jikan-edge schema and legacy Jikan-shaped
 * relation groups. Kept separate so the metadata/filter contract can be tested.
 */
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
    const value = data?.aired?.from || data?.airedFrom || data?.startDate?.from || data?.startDate || '';
    const year = Number(data?.year) || Number(String(value || '').slice(0, 4));
    return Number.isInteger(year) && year > 1900 ? year : null;
  }

  function malRelations(data) {
    const input = Array.isArray(data?.relations) ? data.relations : [];
    const output = [];
    const add = (relation, entry) => {
      const id = Number(entry?.malId ?? entry?.mal_id ?? entry?.idMal ?? entry?.id);
      if (!Number.isSafeInteger(id) || id <= 0) return;
      output.push({
        relation: String(relation || ''),
        malId: id,
        type: String(entry?.type || 'anime').toLowerCase(),
        title: String(entry?.title || entry?.name || '')
      });
    };

    for (const relation of input) {
      // jikan-edge returns relations as a flat array: {relation, malId, type, title}.
      if (relation && (relation.malId != null || relation.mal_id != null || relation.idMal != null)) {
        add(relation.relation || relation.relationType, relation);
        continue;
      }
      // Retain compatibility with the older grouped Jikan v4 shape.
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

  function normalizeMALAnime(data, { isDetail = false } = {}) {
    const id = Number(data?.malId ?? data?.mal_id ?? data?.idMal ?? data?.anime_id);
    if (!Number.isSafeInteger(id) || id <= 0) return null;

    const titles = Array.isArray(data?.titles) ? data.titles : [];
    const english = String(data?.titleEnglish || data?.title_english || titles.find(item => /english/i.test(item?.type || ''))?.title || '').trim();
    const mainTitle = String(data?.title || data?.titleJapanese || data?.title_japanese || '').trim();
    const japanese = String(data?.titleJapanese || data?.title_japanese || titles.find(item => /japanese/i.test(item?.type || ''))?.title || mainTitle).trim();
    const image = String(
      data?.imageUrl || data?.image_url || data?.images?.large || data?.images?.webp?.large_image_url ||
      data?.images?.webp?.image_url || data?.images?.jpg?.large_image_url || data?.images?.jpg?.image_url ||
      data?.main_picture?.large || data?.images?.medium || ''
    );
    const score = Number(data?.score) || 0;
    const relations = malRelations(data);
    const hasRelations = isDetail && Array.isArray(data?.relations);
    const hasFullTaxonomy = ['genres', 'themes', 'demographics'].every(key => Array.isArray(data?.[key]));
    const title = english || mainTitle || japanese || `Anime #${id}`;
    const studios = malNames(data?.studios);
    const year = malDateYear(data);

    return {
      idMal: id,
      title: { english: title, romaji: mainTitle || japanese || title },
      coverImage: { large: image },
      description: String(data?.synopsis || data?.description || ''),
      format: normalizeMALFormat(data?.type || data?.format),
      startDate: { year },
      averageScore: score > 0 ? Math.round(score * 10) : 0,
      genres: malNames(data?.genres),
      tags: malNames(Array.isArray(data?.themes) && data.themes.length ? data.themes : data?.tags),
      demographics: malNames(data?.demographics),
      relations,
      trailer: malTrailer(data),
      _relationsLoaded: hasRelations,
      // Search/list responses are deliberately marked partial. They do not
      // include genres/themes/demographics in jikan-edge's documented schema.
      _detailsLoaded: Boolean(hasFullTaxonomy),
      mal: {
        studios,
        numEpisodes: Number(data?.episodes) || 0,
        nsfw: String(data?.rating || ''),
        mean: score,
        source: String(data?.source || ''),
        year,
        status: String(data?.status || '')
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
    // A server-side MAL genre search is authoritative for include filters. This
    // lets Nimbus shortlist trained-model titles before their individual detail
    // pages have been fetched. Never use this shortcut for exclude filters.
    if (state === 'include' && Array.isArray(m?._serverMatchedCategories) && m._serverMatchedCategories.includes(category?.key)) return true;
    const names = [
      ...(m?.genres || []), ...(m?.tags || []), ...(m?.demographics || [])
    ].map(item => String(typeof item === 'string' ? item : item?.name || item?.title || '').trim().toLowerCase()).filter(Boolean);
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
    const hasMovie = Boolean(states?.movie);
    const hasExtra = Boolean(states?.extra);
    const hasMusic = Boolean(states?.music);
    const hasSequel = Boolean(states?.sequel);
    const hasMultiSeason = Boolean(states?.multiseason);
    const hasUnwatchedSequels = Boolean(states?.unwatchedsequel);
    if (m?.format === 'MOVIE' && !hasMovie) return false;
    if (['OVA', 'ONA', 'SPECIAL'].includes(m?.format) && !hasExtra) return false;
    if (m?.format === 'MUSIC' && !hasMusic) return false;

    const { isTvSeason, prequelIds, hasMultiSeasonRelation } = relationFormatMatches(m);
    if (hasMultiSeason && !(isTvSeason && hasMultiSeasonRelation)) return false;

    const seen = seenIds instanceof Set ? seenIds : new Set(seenIds || []);
    const completed = completedIds instanceof Set ? completedIds : new Set(completedIds || []);
    if (hasUnwatchedSequels && !(isTvSeason && prequelIds.some(id => completed.has(id)))) return false;

    // When the user explicitly asks for a multi-season franchise, include its
    // linked seasons together; do not hide season 2 just because season 1 is
    // not in the user's list. Outside this filter the normal spoiler guard stays.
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
    relationFormatMatches,
    categoryMatches,
    matchesSelectedCategories,
    categoryTaxonomyOptions,
    formatMatches
  };
})(globalThis);
