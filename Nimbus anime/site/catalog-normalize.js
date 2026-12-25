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
    if (value === 'TV SPECIAL' || value === 'TV_SPECIAL') return 'SPECIAL';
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
        mediaType: normalizeMALFormat(node?.media_type || node?.mediaType || entry?.media_type || entry?.mediaType || ''),
        title: String(node?.title || entry?.title || entry?.name || ''),
        ...(Number.isFinite(Number(entry?.formatCheckedAt))&&Number(entry.formatCheckedAt)>0?{formatCheckedAt:Number(entry.formatCheckedAt)}:{})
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
      _malPageGenresFound: genres.found,
      _malPageThemesFound: themes.found,
      _malPageDemographicsFound: demographics.found,
      _malPageMetadataSchema: 2,
      // Theme filters (such as Isekai) are only conclusive when the Themes
      // section itself was parsed. Finding the Genres section alone is not enough.
      _malPageMetadataLoaded: genres.found && themes.found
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
    const votes = Number(data?.num_scoring_users ?? data?.numScoringUsers);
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
      ...(Array.isArray(data?.genres) && (isDetail || data?.genre_source === 'MyAnimeList API v2')
        ? { _officialMALCategories: malNames(data.genres) } : {}),
      tags: malNames(Array.isArray(data?.themes) && data.themes.length ? data.themes : data?.tags),
      demographics: malNames(data?.demographics),
      relations,
      trailer: malTrailer(data),
      _relationsLoaded: hasRelations,
      _detailsLoaded: Boolean(isDetail && Array.isArray(data?.genres)),
      _malPageMetadataLoaded: Boolean(data?._malPageMetadataLoaded),
      _malPageThemesFound: Boolean(data?._malPageThemesFound),
      _malPageMetadataSchema: Number(data?._malPageMetadataSchema) || 0,
      mal: {
        studios,
        numEpisodes: Number(data?.num_episodes ?? data?.episodes) || 0,
        numListUsers: Number(data?.num_list_users ?? data?.numListUsers) || 0,
        ...(Number.isSafeInteger(votes) && votes >= 0 ? { numScoringUsers: votes } : {}),
        popularity: Number(data?.popularity) || 0,
        nsfw: String(data?.rating || ''),
        mean: score,
        source: String(data?.source || ''),
        year,
        status
      }
    };
  }

  // A future sequel with an unannounced medium is a verified non-match for
  // 2+ TV Seasons. Recheck it periodically, as MAL may announce TV later.
  function isUnannouncedSequel(row, now = Date.now()) {
    return String(row?.relation || '').toLowerCase() === 'sequel'
      && normalizeMALFormat(row?.mediaType) === 'UNANNOUNCED'
      && Number(row?.formatCheckedAt) > now - 7 * 24 * 60 * 60 * 1000;
  }
  function relationFormatMatches(m) {
    const relations = [...(m?.relations || []), ...(m?._mainPrequelRelations || [])];
    const animeRelations = relations.filter(relation => String(relation?.type || 'anime').toLowerCase() === 'anime');
    const prequelRows = animeRelations.filter(relation => /prequel/i.test(String(relation?.relation || '')));
    const sequelRows = animeRelations.filter(relation => /sequel/i.test(String(relation?.relation || '')));
    const prequelIds = prequelRows.map(item => Number(item.malId)).filter(id => Number.isInteger(id) && id > 0);
    const sequelIds = sequelRows.map(item => Number(item.malId)).filter(id => Number.isInteger(id) && id > 0);
    const tvPrequelIds = prequelRows.filter(item => normalizeMALFormat(item?.mediaType) === 'TV')
      .map(item => Number(item.malId)).filter(id => Number.isInteger(id) && id > 0);
    const tvSequelIds = Array.isArray(m?._tvSequelIds)
      ? m._tvSequelIds.map(Number).filter(id => Number.isInteger(id) && id > 0)
      : sequelRows.filter(item => normalizeMALFormat(item?.mediaType) === 'TV')
        .map(item => Number(item.malId)).filter(id => Number.isInteger(id) && id > 0);
    const isKnownRelationFormat = item => ['TV','TV_SHORT','MOVIE','OVA','ONA','SPECIAL','MUSIC'].includes(normalizeMALFormat(item?.mediaType));
    const unknownTvPrequelTypeCount = prequelRows.filter(item => !isKnownRelationFormat(item)).length;
    const unknownTvSequelTypeCount = sequelRows.filter(item => !isKnownRelationFormat(item)&&!isUnannouncedSequel(item)).length;
    const isFullTvSeason = m?.format === 'TV';
    // 2+ Seasons represents only the first full TV season in a series. A later
    // season has a full-TV prequel and is therefore never a first-season result.
    // Unknown relation formats cannot safely prove that a title is the first season.
    const isFirstSeasonOfMultiSeasonSeries = isFullTvSeason
      && tvPrequelIds.length === 0
      && unknownTvPrequelTypeCount === 0
      && tvSequelIds.length > 0
      && unknownTvSequelTypeCount === 0;
    return { isFullTvSeason, prequelIds, sequelIds, tvPrequelIds, tvSequelIds, unknownTvPrequelTypeCount, unknownTvSequelTypeCount, hasMultiSeasonRelation: isFirstSeasonOfMultiSeasonSeries };
  }

  function formatMatchFlags(m, completedTvIds = []) {
    const { isFullTvSeason, tvPrequelIds, unknownTvPrequelTypeCount, hasMultiSeasonRelation } = relationFormatMatches(m);
    const completedTv = completedTvIds instanceof Set ? completedTvIds : new Set(completedTvIds || []);
    const hasCompletedTvPrequel = tvPrequelIds.length > 0 && unknownTvPrequelTypeCount === 0 && tvPrequelIds.every(id => completedTv.has(id));
    return {
      tv: ['TV', 'TV_SHORT'].includes(m?.format),
      movie: m?.format === 'MOVIE',
      ova: m?.format === 'OVA',
      ona: m?.format === 'ONA',
      special: m?.format === 'SPECIAL',
      music: m?.format === 'MUSIC',
      // A later season is eligible only when its full-TV prequel(s) are Completed.
      sequel: isFullTvSeason && hasCompletedTvPrequel,
      // This marks the first full TV season, not later seasons, movies or specials.
      multiseason: hasMultiSeasonRelation
    };
  }

  function isNewFranchiseEntry(id, franchise, watchedIds) {
    if (franchise?.complete !== true || !Array.isArray(franchise.ids) || !Array.isArray(franchise.relations)) return false;
    if (!franchise.ids.some(value => Number(value) === id) || franchise.ids.some(value => watchedIds.has(Number(value)))) return false;
    return !franchise.relations.some(edge => {
      const relation = String(edge.relation || '').trim().toLowerCase();
      return (Number(edge.from) === id && relation === 'prequel')
        || (Number(edge.to) === id && relation === 'sequel');
    });
  }

  function matchingFormatKeys(m, completedTvIds = []) {
    const flags = formatMatchFlags(m, completedTvIds);
    return Object.keys(flags).filter(key => flags[key]);
  }

  // Current MAL taxonomy names. The official v2 anime genres array contains
  // genres, explicit genres, themes and demographics under these same labels.
  const officialCategoryNames = new Set(["action", "adventure", "avant garde", "award winning", "boys love", "comedy", "drama", "fantasy", "girls love", "gourmet", "horror", "mystery", "romance", "sci-fi", "slice of life", "sports", "supernatural", "suspense", "ecchi", "erotica", "hentai", "adult cast", "anthropomorphic", "cgdct", "childcare", "combat sports", "crossdressing", "delinquents", "detective", "educational", "gag humor", "gore", "harem", "high stakes game", "historical", "idols (female)", "idols (male)", "isekai", "iyashikei", "love polygon", "love status quo", "magical sex shift", "mahou shoujo", "martial arts", "mecha", "medical", "military", "music", "mythology", "organized crime", "otaku culture", "parody", "performing arts", "pets", "psychological", "racing", "reincarnation", "reverse harem", "samurai", "school", "showbiz", "space", "strategy game", "super power", "survival", "team sports", "time travel", "urban fantasy", "vampire", "video game", "villainess", "visual arts", "workplace", "josei", "kids", "seinen", "shoujo", "shounen"]);
  function isOfficialCategory(category) {
    return (category?.values || []).some(value => officialCategoryNames.has(String(value).trim().toLowerCase()));
  }

  function matchesCategoryNames(names, category) {
    const available = new Set(malNames(names).map(name => name.toLowerCase()));
    return (category?.values || []).some(value => available.has(String(value).trim().toLowerCase()));
  }

  function categoryMatches(m, category, state = 'none') {
    // Official MAL data takes precedence for official categories. Community-only
    // categories (such as Band) use the catalogue's original exact tag values.
    if (isOfficialCategory(category) && Array.isArray(m?._officialMALCategories)) {
      return matchesCategoryNames(m._officialMALCategories, category);
    }
    if (!isOfficialCategory(category) && Array.isArray(m?._communityTags)) {
      return matchesCategoryNames(m._communityTags, category);
    }
    const key = category?.key;
    const matched = Array.isArray(m?._serverMatchedCategories) && m._serverMatchedCategories.includes(key);
    const excluded = Array.isArray(m?._serverExcludedCategories) && m._serverExcludedCategories.includes(key);
    const resolved = Array.isArray(m?._serverResolvedCategories) && m._serverResolvedCategories.includes(key);
    if (state === 'include' && matched) return true;
    if (state === 'exclude' && (matched || excluded)) return true;
    if (resolved) return false;
    const names = (category?.kind === 'tag'
      ? (m?._catalogueTagsUnverified || Array.isArray(m?._verifiedMALTags) ? (m?._verifiedMALTags || []) : [...(m?.tags || []), ...(m?.demographics || []), ...(m?.genres || [])])
      : (m?.genres || []))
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

  // These labels describe narrative traits already present in the catalogue.
  const narrativeGroups = {
    character: [
      ['female lead', 'female protagonist'],
      ['male lead', 'male protagonist'],
      ['nonhuman lead', 'non-human protagonist', 'non-human protagonists'],
      ['ensemble cast'], ['adult cast', 'primarily adult cast'],
      ['female cast', 'primarily female cast', 'predominantly female cast'],
      ['male cast', 'primarily male cast'], ['teen cast', 'primarily teen cast'],
      ['tsundere'], ['kuudere']
    ],
    plot: [
      ['time loop', 'time loops'], ['time travel'], ['time skip'],
      ['coming of age'], ['revenge'], ['reincarnation'], ['survival'],
      ['conspiracy'], ['detective', 'detective work'], ['politics', 'political intrigue'],
      ['training arc'], ['war'], ['tournament', 'tournaments'],
      ['magic'], ['family life'], ['friendship'], ['tragedy'],
      ['love triangle'], ['love polygon'], ['unrequited love'], ['swordplay'],
      ['ongoing story', 'plot continuity'], ['episodic']
    ],
    setting: [
      ['isekai'], ['alternate world', 'alternative world'],
      ['urban fantasy'], ['school life', 'school setting'],
      ['post-apocalyptic', 'post apocalypse'], ['virtual world', 'virtual reality'],
      ['space'], ['military'], ['workplace']
    ]
  };
  const narrativeByTag = new Map(
    Object.entries(narrativeGroups).flatMap(([kind, groups]) =>
      groups.flatMap(([label, ...aliases]) => [label, ...aliases].map(tag => [tag, { kind, label }]))
    )
  );
  function narrativeTag(tag) {
    return narrativeByTag.get(String(tag).trim().toLowerCase());
  }

  function communityReach(m, year = new Date().getFullYear()) {
    const members = Number(m?.mal?.numListUsers);
    const votes = Number(m?.mal?.numScoringUsers);
    const released = Number(m?.startDate?.year);
    const recent = released > 0 && released >= year - 1;
    const strength = (count, target) => Number.isSafeInteger(count) && count > 0
      ? Math.min(1, Math.log1p(count) / Math.log1p(target))
      : null;
    const audience = strength(members, recent ? 25000 : 100000);
    const ratings = strength(votes, recent ? 5000 : 25000);
    if (audience == null || ratings == null) return audience ?? ratings ?? .5;
    return .6 * audience + .4 * ratings;
  }

  function communityRating(m) {
    const prior = 7;
    const score = Number(m?.mal?.mean ?? Number(m?.averageScore) / 10);
    const votes = Number(m?.mal?.numScoringUsers);
    if (!(score >= 1 && score <= 10 && Number.isSafeInteger(votes) && votes > 0)) return prior;
    // Shrink uncertain averages toward a neutral score. List memberships are not votes.
    return prior + (score - prior) * (votes / (votes + 300));
  }

  // Keep the model/content shortlist first and carry catalogue ranking into the fallback.
  // Every item remains eligible for all active filters; this helper changes priority only.
  function buildRecommendationTiers(rankedItems, primaryLimit = 500) {
    const items = Array.isArray(rankedItems) ? rankedItems.filter(Boolean) : [];
    const limit = Math.max(1, Math.min(2000, Number(primaryLimit) || 500));
    const primary = items.slice(0, limit).map(item => ({ ...item, recommendationTier: 'ranked' }));
    const fallback = items.slice(limit).map(item => ({ ...item, recommendationTier: 'fallback' }));
    fallback.sort((a, b) => {
      const am = a?.m || {}, bm = b?.m || {};
      const scoreDiff = (b.catalogueScore ?? communityRating(bm)) - (a.catalogueScore ?? communityRating(am));
      if (scoreDiff) return scoreDiff;
      const usersDiff = Number(bm.mal?.numListUsers || 0) - Number(am.mal?.numListUsers || 0);
      if (usersDiff) return usersDiff;
      const ap = Number(am.mal?.popularity || 0), bp = Number(bm.mal?.popularity || 0);
      if (ap && bp && ap !== bp) return ap - bp;
      return Number(bm.startDate?.year || 0) - Number(am.startDate?.year || 0);
    });
    return [...primary, ...fallback];
  }

  function formatMatches(m, states, seenIds, completedIds, completedTvIds = completedIds) {
    const stateFor = key => {
      const state = states?.[key];
      if (state === 'include' || state === 'exclude' || state === 'none') return state;
      // Compatibility for callers still passing the legacy checkbox shape.
      if (typeof state === 'boolean') return state ? 'include' : 'exclude';
      return 'none';
    };
    const { unknownTvPrequelTypeCount } = relationFormatMatches(m);
    const flags = formatMatchFlags(m, completedTvIds);
    const mediaKeys = ['tv', 'movie', 'ova', 'ona', 'special', 'music'];
    const seasonKeys = ['sequel', 'multiseason'];
    const excluded = [...mediaKeys, ...seasonKeys].filter(key => stateFor(key) === 'exclude');
    const includedMedia = mediaKeys.filter(key => stateFor(key) === 'include');
    const includedSeasons = seasonKeys.filter(key => stateFor(key) === 'include');
    // Every green format and season condition must match (AND), just like Genres & Themes.
    // Since a title has exactly one media format, incompatible green formats intentionally
    // produce no matches until the user turns one of them grey or red.
    if (includedMedia.length && !includedMedia.every(key => flags[key])) return false;
    if (includedSeasons.length && !includedSeasons.every(key => flags[key])) return false;
    if (excluded.some(key => flags[key])) return false;

    // Preserve the sequencing safeguard when relation data is available:
    // a later season is only eligible after every prequel is Completed.
    const seen = seenIds instanceof Set ? seenIds : new Set(seenIds || []);
    const completed = completedIds instanceof Set ? completedIds : new Set(completedIds || []);
    if (['TV','TV_SHORT','ONA'].includes(m?.format)) {
      if (!m._relationsLoaded) return false;
      // Do not guess whether an unresolved MAL prequel is a full TV season.
      // This prevents a later season slipping through when relation type lookup failed.
      if (unknownTvPrequelTypeCount > 0) return false;
      const mainPrequelIds = [...(m.relations || []), ...(m._mainPrequelRelations || [])].filter(row =>
        String(row.type || 'anime').toLowerCase() === 'anime'
        && /^prequel$/i.test(row.relation)
        && ['TV','TV_SHORT','ONA'].includes(normalizeMALFormat(row.mediaType))
      ).map(row => Number(row.malId));
      if (mainPrequelIds.some(id => !seen.has(id) || !completed.has(id))) return false;
    }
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
    matchingFormatKeys,
    isNewFranchiseEntry,
    categoryMatches,
    isOfficialCategory,
    isUnannouncedSequel,
    matchesSelectedCategories,
    categoryTaxonomyOptions,
    narrativeTag,
    communityReach,
    communityRating,
    buildRecommendationTiers,
    formatMatches
  };
})(globalThis);
