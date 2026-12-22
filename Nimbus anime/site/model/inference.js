// Browser/Node inference for nimbus-model.bin. No dependencies.
export function loadModel(buffer, config, mapping) {
  const t = {};
  for (const [name, m] of Object.entries(config.tensors))
    t[name] = new Float32Array(buffer, m.offset_bytes, m.shape.reduce((a, b) => a * b, 1));
  return { t, K: config.num_items, D: config.hidden, mapping };
}

// list: [{id: MAL anime id, rating: 1-10, or 0 = watched but unrated}]
export function predict(model, list) {
  const { t, K, D, mapping } = model;
  const seen = new Map();
  for (const { id, rating } of list) {
    const i = mapping.mal_id_to_index[id];
    if (i !== undefined) seen.set(i, rating);
  }
  let sum = 0, rated = 0;
  for (const [i, r] of seen) if (r > 0) { sum += r - t.mu[i]; rated++; }
  const offset = sum / (rated + 5);
  const nv = 1 / Math.sqrt(Math.max(seen.size, 1));
  const h = Float32Array.from(t.b);
  for (const [i, r] of seen) {
    const z = r > 0 ? ((r - t.mu[i] - offset) / 2) * nv : 0;
    for (let d = 0; d < D; d++) h[d] += t.Ew[i * D + d] * nv + t.Er[i * D + d] * z;
  }
  for (let d = 0; d < D; d++) h[d] = Math.tanh(h[d]);
  const out = [];
  for (let j = 0; j < K; j++) {
    if (mapping.index_to_mal_id[j] === null) continue; // slot without a MAL id
    let w = t.bw[j], s = t.br[j] + t.mu[j] + offset;
    for (let d = 0; d < D; d++) { w += t.Ww[j * D + d] * h[d]; s += t.Wr[j * D + d] * h[d]; }
    out.push({ id: mapping.index_to_mal_id[j], watched: 1 / (1 + Math.exp(-w)),
               rating: Math.min(10, Math.max(1, s)), seen: seen.has(j) });
  }
  return out;
}
