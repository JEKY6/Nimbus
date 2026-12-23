// Extends nimbus-model with titles it was never trained on, using content only.
// Usage: const ext = extendModel(model, bridge, newAnimeList); predict(ext, profile)  (predict is in inference.js)
export function loadBridge(buffer, cfg) {
  const t = {};
  for (const [n, m] of Object.entries(cfg.tensors)) t[n] = new Float32Array(buffer, m.offset_bytes, m.shape.reduce((a, b) => a * b, 1));
  const C = cfg.outputs, F = cfg.features, xmW = new Float32Array(C);
  for (let f = 0; f < F; f++) if (t.xm[f]) for (let c = 0; c < C; c++) xmW[c] += t.xm[f] * t.W[f * C + c];
  return { cfg, t, C, F, xmW, ti: new Map(cfg.vocab.tags.map((k, i) => [k, i])), si: new Map(cfg.vocab.studios.map((k, i) => [k, i])) };
}
const clip = (x, a, b) => Math.min(b, Math.max(a, x));
// Converts a Nimbus catalogue item (normalised MAL data) into the shape contentRow() expects.
export function fromNimbusAnime(m) {
  const names = (list) => (Array.isArray(list) ? list : []).map(x => String(x?.name ?? x).trim().toLowerCase()).filter(Boolean);
  const fmt = String(m?.format || '').toUpperCase();
  const type = fmt === 'TV_SHORT' ? 'TV' : ['TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'].includes(fmt) ? fmt : 'UNKNOWN';
  const score = Number(m?.averageScore) > 0 ? Number(m.averageScore) / 10 : null;
  return { mal_id: Number(m?.idMal), tags: [...new Set([...names(m?.genres), ...names(m?.tags)])], studios: names(m?.mal?.studios), type,
           episodes: Number(m?.mal?.numEpisodes) > 0 ? Number(m.mal.numEpisodes) : null, score };
}
// anime: {mal_id, tags:[], studios:[], type, episodes, score}
export function contentRow(b, a) {
  const V = b.cfg.vocab, nt = V.tags.length, ns = V.studios.length, nTy = V.types.length, idx = [], val = [];
  for (const x of a.tags || []) if (b.ti.has(x)) { idx.push(b.ti.get(x)); val.push(1); }
  for (const x of a.studios || []) if (b.si.has(x)) { idx.push(nt + b.si.get(x)); val.push(1); }
  let ty = V.types.indexOf(a.type); if (ty < 0) ty = V.types.indexOf('UNKNOWN');
  idx.push(nt + ns + ty); val.push(1);
  const o = nt + ns + nTy;
  if (a.score) { idx.push(o); val.push(clip((a.score - V.score_mean) / V.score_std, -3, 3)); } else { idx.push(o + 1); val.push(1); }
  if (a.episodes) { idx.push(o + 2); val.push(clip((Math.log1p(a.episodes) - V.ep_mean) / V.ep_std, -3, 3)); }
  const out = new Float32Array(b.C);
  for (let c = 0; c < b.C; c++) out[c] = b.t.ym[c] - b.xmW[c];
  for (let k = 0; k < idx.length; k++) { const base = idx[k] * b.C, v = val[k]; for (let c = 0; c < b.C; c++) out[c] += v * b.t.W[base + c]; }
  return out;
}
export function extendModel(model, bridge, list) {
  const D = model.D, map = model.mapping, fresh = [], seen = new Set();
  for (const a of list) if (map.mal_id_to_index[a.mal_id] === undefined && !seen.has(a.mal_id)) { seen.add(a.mal_id); fresh.push(a); }
  const n = fresh.length, K = model.K, t = model.t, e = {};
  const cat = (old, extra) => { const r = new Float32Array(old.length + extra.length); r.set(old); r.set(extra, old.length); return r; };
  const rows = fresh.map(a => contentRow(bridge, a));
  const part = (off, w) => { const r = new Float32Array(n * w); rows.forEach((x, i) => r.set(x.subarray(off, off + w), i * w)); return r; };
  e.Ew = cat(t.Ew, part(0, D)); e.Er = cat(t.Er, part(D, D)); e.Ww = cat(t.Ww, part(2 * D, D)); e.Wr = cat(t.Wr, part(3 * D, D));
  const bm = bridge.cfg.bias_mean ?? 0, bs = bridge.cfg.bias_scale ?? 1; // shrink predicted popularity toward the mean
  const bwNew = part(4 * D, 1); for (let i = 0; i < bwNew.length; i++) bwNew[i] = bm + bs * (bwNew[i] - bm);
  e.bw = cat(t.bw, bwNew); e.br = cat(t.br, part(4 * D + 1, 1)); e.mu = cat(t.mu, part(4 * D + 2, 1)); e.b = t.b;
  const index_to_mal_id = map.index_to_mal_id.concat(fresh.map(a => a.mal_id)), mal_id_to_index = Object.assign({}, map.mal_id_to_index);
  fresh.forEach((a, i) => { mal_id_to_index[a.mal_id] = K + i; });
  return { t: e, K: K + n, D, mapping: { index_to_mal_id, mal_id_to_index }, added: n };
}
// Chunked extension for Safari and other browsers that need the main thread to stay
// responsive while scoring a large catalogue. The synchronous export remains for
// offline tooling; the app uses this async variant.
export async function extendModelAsync(model, bridge, list, options = {}) {
  const D = model.D, map = model.mapping, K = model.K, t = model.t;
  const batchSize = Math.max(16, Math.min(256, Number(options.batchSize) || 96));
  const fresh = [], seen = new Set();
  for (const a of list) {
    const id = Number(a?.mal_id);
    if (Number.isSafeInteger(id) && id > 0 && map.mal_id_to_index[id] === undefined && !seen.has(id)) {
      seen.add(id); fresh.push(a);
    }
  }
  const n = fresh.length;
  if (!n) return { ...model, added: 0 };
  const ew = new Float32Array(n * D), er = new Float32Array(n * D);
  const ww = new Float32Array(n * D), wr = new Float32Array(n * D);
  const bwNew = new Float32Array(n), brNew = new Float32Array(n), muNew = new Float32Array(n);
  const bm = bridge.cfg.bias_mean ?? 0, bs = bridge.cfg.bias_scale ?? 1;
  for (let start = 0; start < n; start += batchSize) {
    const end = Math.min(n, start + batchSize);
    for (let i = start; i < end; i++) {
      const row = contentRow(bridge, fresh[i]);
      const offset = i * D;
      ew.set(row.subarray(0, D), offset);
      er.set(row.subarray(D, 2 * D), offset);
      ww.set(row.subarray(2 * D, 3 * D), offset);
      wr.set(row.subarray(3 * D, 4 * D), offset);
      bwNew[i] = bm + bs * (row[4 * D] - bm);
      brNew[i] = row[4 * D + 1];
      muNew[i] = row[4 * D + 2];
    }
    if (typeof options.onProgress === 'function') options.onProgress(end, n);
    // Let clicks, menu transitions, Safari restoration and paint run between chunks.
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  const cat = (old, extra) => { const out = new Float32Array(old.length + extra.length); out.set(old); out.set(extra, old.length); return out; };
  const index_to_mal_id = map.index_to_mal_id.concat(fresh.map(a => Number(a.mal_id)));
  const mal_id_to_index = Object.assign({}, map.mal_id_to_index);
  fresh.forEach((a, i) => { mal_id_to_index[Number(a.mal_id)] = K + i; });
  return {
    t: { Ew: cat(t.Ew, ew), Er: cat(t.Er, er), Ww: cat(t.Ww, ww), Wr: cat(t.Wr, wr),
      bw: cat(t.bw, bwNew), br: cat(t.br, brNew), mu: cat(t.mu, muNew), b: t.b },
    K: K + n, D, mapping: { index_to_mal_id, mal_id_to_index }, added: n
  };
}

