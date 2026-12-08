// Macro world generation (runs once, in a worker). Deterministic for a seed.
import { clamp, lerp, smooth, rng, makeNoise } from './util.js';

export const SIZE = 12288, CELL = 12, N = SIZE / CELL + 1, HALF = SIZE / 2, SEA = 0;

export function climate(noise, x, z, h) {
  const t = 0.56 - (z / SIZE) * 0.85 + noise.fbm(x / 1700 + 40, z / 1700, 3) * 0.28 - Math.max(0, h - 70) / 520;
  const m = 0.52 - (x / SIZE) * 0.55 + noise.fbm(x / 1300 - 70, z / 1300 + 12, 3) * 0.75;
  return [t, m];
}

function baseHeight(noise, x, z) {
  const wx = x + noise.fbm(x / 1500, z / 1500, 3) * 700, wz = z + noise.fbm(x / 1500 + 9, z / 1500 + 5, 3) * 700;
  const r = Math.hypot(wx, wz * 1.05) / HALF;
  const land = 1 - smooth(0.8, 1.04, r);
  let h = 24 + noise.fbm(wx / 900, wz / 900, 5) * 62 + noise.fbm(wx / 260, wz / 260, 3) * 11;
  // mountain ranges: a northern chain and a central spur
  const chain = Math.exp(-(((wz - 2300 - noise(wx / 2100, 3.1) * 900) / 1100) ** 2));
  const spur = Math.exp(-(((wx - 900 + noise(wz / 1600, 8.7) * 800) / 650) ** 2)) * smooth(-2200, 600, wz);
  const mm = clamp(Math.max(chain, spur * 0.8) + smooth(0.15, 0.55, noise.fbm(x / 2300 + 5, z / 2300 - 8, 3)) * 0.45, 0, 1);
  if (mm > 0.001) h += noise.ridged(wx / 820, wz / 820, 6) * 430 * Math.pow(mm, 1.5);
  // desert mesas and canyons (south-east)
  const [t, m] = climate(noise, x, z, h);
  const dry = smooth(0.55, 0.7, t) * (1 - smooth(0.28, 0.45, m));
  if (dry > 0.001) {
    let p = h + smooth(-0.05, 0.18, noise.fbm(wx / 520 + 3, wz / 520, 4)) * 70;
    const step = 18, f = p / step, fl = Math.floor(f);
    p = (fl + smooth(0.68, 0.95, f - fl)) * step;
    const cany = 1 - Math.abs(noise.fbm(wx / 750 - 13, wz / 750 + 21, 4) * 2.4);
    p -= smooth(0.8, 0.97, cany) * 48;
    h = lerp(h, Math.max(p, 4), dry);
  }
  // sea floor and offshore islands
  const floor = -38 + noise.fbm(x / 600, z / 600, 4) * 14;
  const isle = smooth(0.2, 0.46, noise.fbm(x / 520 + 77, z / 520 - 33, 4)) * smooth(0.86, 0.96, r) * (1 - smooth(1.06, 1.14, r));
  h = lerp(floor, h, land);
  if (isle > 0) h = Math.max(h, lerp(floor, 22 + noise.fbm(x / 170, z / 170, 4) * 30, isle));
  return h;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const k = this.k, v = this.v, out = v[0], key = k.pop(), val = v.pop(); const n = k.length; if (n) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = key; v[i] = val; } return out; }
  get length() { return this.k.length; }
}

export function generate(seed, progress = () => {}) {
  const noise = makeNoise(seed), R = rng(seed ^ 0x51f3);
  const H = new Float32Array(N * N), idx = (i, j) => j * N + i;
  const wxz = (i) => i * CELL - HALF;
  progress('Raising mountains', 0.05);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[idx(i, j)] = baseHeight(noise, wxz(i), wxz(j));

  // Priority-flood: fill depressions, record drainage direction
  progress('Filling lakes', 0.4);
  const filled = new Float32Array(N * N), down = new Int32Array(N * N).fill(-1), seen = new Uint8Array(N * N);
  const order = new Int32Array(N * N); let count = 0; const heap = new Heap();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = idx(i, j);
    if (i === 0 || j === 0 || i === N - 1 || j === N - 1 || H[c] < SEA - 2) { seen[c] = 1; filled[c] = H[c]; heap.push(H[c], c); }
  }
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  while (heap.length) {
    const c = heap.pop(); order[count++] = c;
    const ci = c % N, cj = (c / N) | 0;
    for (const [di, dj] of NB) {
      const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const n = idx(i, j); if (seen[n]) continue; seen[n] = 1; down[n] = c;
      filled[n] = Math.max(H[n], filled[c] + 0.04); heap.push(filled[n], n);
    }
  }
  progress('Carving rivers', 0.55);
  const flux = new Float32Array(N * N);
  for (let k = count - 1; k >= 0; k--) {
    const c = order[k]; const [t, m] = climate(noise, wxz(c % N), wxz((c / N) | 0), H[c]);
    flux[c] += clamp(m + 0.15, 0.08, 1.2) * (t > 0.6 && m < 0.35 ? 0.15 : 1);
    if (down[c] >= 0) flux[down[c]] += flux[c];
  }
  // lakes: connected depression cells of a worthwhile size and depth
  const lake = new Float32Array(N * N).fill(-1000), mark = new Uint8Array(N * N), lakes = [];
  for (let c = 0; c < N * N; c++) {
    if (mark[c] || filled[c] - H[c] < 0.9 || H[c] < SEA) continue;
    const comp = [c]; mark[c] = 1; let deep = 0;
    for (let q = 0; q < comp.length; q++) {
      const a = comp[q], ai = a % N, aj = (a / N) | 0; deep = Math.max(deep, filled[a] - H[a]);
      for (let d = 0; d < 4; d++) { const i = ai + NB[d][0], j = aj + NB[d][1]; if (i < 0 || j < 0 || i >= N || j >= N) continue; const n = idx(i, j); if (!mark[n] && filled[n] - H[n] >= 0.9 && H[n] >= SEA) { mark[n] = 1; comp.push(n); } }
    }
    if (comp.length < 14 || deep < 2.5) continue;
    const levels = comp.map(a => filled[a]).sort((a, b) => a - b), level = levels[(levels.length * 0.1) | 0] - 0.3;
    let sx = 0, sz = 0;
    for (const a of comp) { lake[a] = level; sx += wxz(a % N); sz += wxz((a / N) | 0); if (level - H[a] > 14) H[a] = level - 14; }
    lakes.push({ x: sx / comp.length, z: sz / comp.length, level, cells: comp.length, deepest: comp.reduce((b, a) => H[a] < H[b] ? a : b, comp[0]) });
  }
  // river polylines from drainage
  const THRESH = 260, isRiver = c => flux[c] > THRESH && H[c] > SEA - 1;
  const hasUp = new Uint8Array(N * N);
  for (let c = 0; c < N * N; c++) if (isRiver(c) && down[c] >= 0) hasUp[down[c]] = 1;
  const used = new Uint8Array(N * N), rivers = [], falls = [];
  const sources = []; for (let c = 0; c < N * N; c++) if (isRiver(c) && !hasUp[c]) sources.push(c);
  sources.sort((a, b) => H[b] - H[a]);
  for (const s of sources) {
    let c = s; const cells = [];
    while (c >= 0) { cells.push(c); if (used[c] || filled[c] < SEA - 0.5) break; used[c] = 1; c = down[c]; }
    if (cells.length < 5) continue;
    let pts = cells.map(a => ({ x: wxz(a % N), z: wxz((a / N) | 0), s: lake[a] > -999 ? lake[a] : Math.max(SEA, Math.min(filled[a], H[a]) - 1.1), w: clamp(2 + Math.sqrt(flux[a] - THRESH) * 0.11, 2.2, 15), lake: lake[a] > -999 }));
    for (let k = 1; k < pts.length; k++) pts[k].s = Math.min(pts[k].s, pts[k - 1].s);
    for (let it = 0; it < 3; it++) pts = pts.map((p, k) => k === 0 || k === pts.length - 1 ? p : { ...p, x: p.x * 0.5 + (pts[k - 1].x + pts[k + 1].x) * 0.25, z: p.z * 0.5 + (pts[k - 1].z + pts[k + 1].z) * 0.25 });
    // concentrate steep drops into waterfalls
    const out = [pts[0]];
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], drop = a.s - b.s;
      if (drop > 7 && !a.lake) {
        const at = f => ({ ...a, x: lerp(a.x, b.x, f), z: lerp(a.z, b.z, f), w: lerp(a.w, b.w, f) });
        out.push({ ...at(0.4), s: a.s - 0.15 }, { ...at(0.6), s: b.s + 0.1 });
        falls.push({ x: lerp(a.x, b.x, 0.62), z: lerp(a.z, b.z, 0.62), top: a.s, bottom: b.s, w: a.w, dx: b.x - a.x, dz: b.z - a.z });
      }
      out.push(b);
    }
    rivers.push(out);
  }

  // ---------- landmarks ----------
  progress('Placing landmarks', 0.7);
  const cellOf = (x, z) => idx(clamp(Math.round((x + HALF) / CELL), 1, N - 2), clamp(Math.round((z + HALF) / CELL), 1, N - 2));
  const slopeAt = c => Math.hypot(H[c + 1] - H[c - 1], H[c + N] - H[c - N]) / (2 * CELL);
  const nearWater = (c, r) => { const ci = c % N, cj = (c / N) | 0; for (let dj = -r; dj <= r; dj += 2) for (let di = -r; di <= r; di += 2) { const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue; const n = idx(i, j); if (flux[n] > THRESH || lake[n] > -999) return true; } return false; };
  const flat = (c, r, tol) => { const ci = c % N, cj = (c / N) | 0; for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const n = idx(ci + di, cj + dj); if (Math.abs(H[n] - H[c]) > tol || lake[n] > -999 || flux[n] > THRESH) return false; } return true; };
  const pois = [];
  const farFrom = (x, z, d, type) => pois.every(p => Math.hypot(p.x - x, p.z - z) > (p.type === type ? d : Math.min(d, 140)));
  function place(type, n, score, spacing, tries = 5000) {
    const cands = [];
    for (let t = 0; t < tries; t++) {
      const x = (R() - 0.5) * SIZE * 0.94, z = (R() - 0.5) * SIZE * 0.94, c = cellOf(x, z);
      const s = score(c, wxz(c % N), wxz((c / N) | 0)); if (s > 0) cands.push([s + R() * 0.3, c]);
    }
    cands.sort((a, b) => b[0] - a[0]);
    let k = 0;
    for (const [, c] of cands) { if (k >= n) break; const x = wxz(c % N), z = wxz((c / N) | 0); if (!farFrom(x, z, spacing, type)) continue; pois.push({ type, x, z, y: H[c], rot: R() * Math.PI * 2, seed: (R() * 1e9) | 0 }); k++; }
  }
  const cli = (c, x, z) => climate(noise, x, z, H[c]);
  place('village', 7, (c, x, z) => { const [t, m] = cli(c, x, z); return H[c] > 4 && H[c] < 90 && flat(c, 3, 5) && t > 0.3 && t < 0.7 && m > 0.25 ? 1 + (nearWater(c, 12) ? 1 : 0) : 0; }, 1500, 14000);
  place('cave', 12, (c) => H[c] > 18 && H[c] < 260 && slopeAt(c) > 0.3 && slopeAt(c) < 0.85 && !nearWater(c, 5) ? 1 : 0, 700);
  place('lookout', 14, (c) => { if (H[c] < 90 || slopeAt(c) > 0.35) return 0; const ci = c % N, cj = (c / N) | 0; let higher = 0; for (let a = 0; a < 8; a++) { const i = ci + Math.round(Math.cos(a * 0.785) * 12), j = cj + Math.round(Math.sin(a * 0.785) * 12); if (i > 0 && j > 0 && i < N && j < N && H[idx(i, j)] > H[c] - 8) higher++; } return higher > 2 ? 0 : H[c] / 200; }, 900, 20000);
  place('ruins', 12, (c) => H[c] > 30 && H[c] < 220 && flat(c, 2, 5) ? 0.5 + H[c] / 200 : 0, 750);
  place('cabin', 22, (c, x, z) => { const [, m] = cli(c, x, z); return H[c] > 5 && H[c] < 180 && m > 0.45 && flat(c, 1, 4) ? m + (nearWater(c, 9) ? 0.5 : 0) : 0; }, 420);
  place('camp', 20, (c) => H[c] > 3 && H[c] < 200 && flat(c, 1, 3) && nearWater(c, 6) ? 1 : 0, 420);
  place('circle', 7, (c) => H[c] > 12 && H[c] < 160 && flat(c, 2, 3) ? 1 : 0, 700);
  place('arch', 9, (c, x, z) => { const [t, m] = cli(c, x, z); return t > 0.58 && m < 0.35 && H[c] > 6 && flat(c, 2, 6) ? 1 : 0; }, 520);
  place('spires', 10, (c) => H[c] > 40 && slopeAt(c) < 0.45 ? 0.3 + R() : 0, 800);
  place('wreck', 5, (c) => H[c] > 0.3 && H[c] < 2.2 && slopeAt(c) < 0.15 ? 1 : 0, 1400, 30000);
  place('lighthouse', 3, (c) => H[c] > 3 && H[c] < 30 && Math.hypot(wxz(c % N), wxz((c / N) | 0)) > HALF * 0.7 ? 1 + H[c] / 30 : 0, 2600, 30000);

  // ---------- forgotten roads between villages (A* on coarse grid) ----------
  progress('Wearing in old roads', 0.85);
  const S = 4, M = ((N - 1) / S | 0) + 1, roads = [];
  const ch = (a) => H[idx((a % M) * S, ((a / M) | 0) * S)];
  const wet = (a) => { const c = idx((a % M) * S, ((a / M) | 0) * S); return lake[c] > -999 || H[c] < 1; };
  function astar(s, g) {
    const dist = new Float32Array(M * M).fill(Infinity), from = new Int32Array(M * M).fill(-1), q = new Heap();
    dist[s] = 0; q.push(0, s);
    let it = 0;
    while (q.length && it++ < 90000) {
      const a = q.pop(); if (a === g) { const path = []; for (let c = g; c >= 0; c = from[c]) path.push(c); return path.reverse(); }
      for (const [di, dj] of NB) {
        const i = a % M + di, j = ((a / M) | 0) + dj; if (i < 0 || j < 0 || i >= M || j >= M) continue;
        const b = j * M + i, run = Math.hypot(di, dj) * S * CELL, grade = Math.abs(ch(b) - ch(a)) / run;
        const d = dist[a] + run * (1 + grade * grade * 90 + (wet(b) ? 8 : 0));
        if (d < dist[b]) { dist[b] = d; from[b] = a; q.push(d + Math.hypot(i - g % M, j - ((g / M) | 0)) * S * CELL, b); }
      }
    }
    return null;
  }
  const vil = pois.filter(p => p.type === 'village');
  const coarse = p => Math.round((p.z + HALF) / (CELL * S)) * M + Math.round((p.x + HALF) / (CELL * S));
  const linked = vil.slice(0, 1), rest = vil.slice(1);
  while (rest.length) {
    let best = null; for (const a of linked) for (const b of rest) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (!best || d < best.d) best = { a, b, d }; }
    linked.push(best.b); rest.splice(rest.indexOf(best.b), 1);
    const path = astar(coarse(best.a), coarse(best.b)); if (!path) continue;
    let pts = path.map(a => ({ x: (a % M) * S * CELL - HALF, z: ((a / M) | 0) * S * CELL - HALF }));
    for (let it = 0; it < 2; it++) { const o = [pts[0]]; for (let k = 0; k < pts.length - 1; k++) { const p = pts[k], n = pts[k + 1]; o.push({ x: p.x * 0.75 + n.x * 0.25, z: p.z * 0.75 + n.z * 0.25 }, { x: p.x * 0.25 + n.x * 0.75, z: p.z * 0.25 + n.z * 0.75 }); } o.push(pts[pts.length - 1]); pts = o; }
    roads.push(pts);
  }
  // abandoned vehicles along roads
  for (let k = 0; k < 14 && roads.length; k++) {
    const r = roads[(R() * roads.length) | 0], i = 2 + ((R() * Math.max(1, r.length - 4)) | 0), a = r[i], b = r[Math.min(i + 1, r.length - 1)];
    const x = a.x + (R() - 0.5) * 9, z = a.z + (R() - 0.5) * 9, c = cellOf(x, z);
    if (H[c] > 2 && farFrom(x, z, 120)) pois.push({ type: 'vehicle', x, z, y: H[c], rot: Math.atan2(b.x - a.x, b.z - a.z) + (R() - 0.5) * 0.7, seed: (R() * 1e9) | 0 });
  }
  // named natural places
  for (const f of falls) if (f.top - f.bottom > 6 && farFrom(f.x, f.z, 260)) pois.push({ type: 'waterfall', x: f.x, z: f.z, y: f.bottom, rot: 0, seed: 1 });
  for (const l of lakes) if (l.cells > 25 && farFrom(l.x, l.z, 300)) pois.push({ type: 'lake', x: wxz(l.deepest % N), z: wxz((l.deepest / N) | 0), y: l.level, rot: 0, seed: 2, radius: Math.sqrt(l.cells / 3.14) * CELL });

  // ---------- spawn: a meadow by water with mountains to the north ----------
  let spawn = null, best = -1e9;
  for (let t = 0; t < 12000; t++) {
    const x = (R() - 0.5) * SIZE * 0.55, z = (R() - 0.65) * SIZE * 0.5, c = cellOf(x, z);
    if (H[c] < 5 || H[c] > 100 || !flat(c, 1, 3.5)) continue;
    const [tt, m] = climate(noise, x, z, H[c]); if (tt < 0.36 || tt > 0.66 || m < 0.32 || m > 0.68) continue;
    let view = 0; for (let d = 500; d <= 2600; d += 300) view = Math.max(view, (H[cellOf(x, z + d)] - H[c]) / Math.sqrt(d));
    const s = view + (nearWater(c, 10) ? 2.5 : 0) - Math.abs(m - 0.5) * 3;
    if (s > best) { best = s; spawn = { x, z, yaw: 0 }; }
  }
  spawn = spawn || { x: 0, z: 0, yaw: 0 };
  // ---------- the city: one per world, on the flattest dry ground that is clear of landmarks ----------
  // Placed last, with its own random stream, so nothing else in an existing seed moves.
  {
    const Rc = rng(seed ^ 0xc17c); let site = null, score = -1e9;
    for (const clear of [330, 230, 0]) {
      for (let t = 0; t < 9000; t++) {
        const x = (Rc() - 0.5) * SIZE * 0.8, z = (Rc() - 0.5) * SIZE * 0.8, c = cellOf(x, z), cx = wxz(c % N), cz = wxz((c / N) | 0);
        if (H[c] < 4 || H[c] > 120 || !pois.every(p => p.type === 'lake' || p.type === 'waterfall' ? Math.hypot(p.x - cx, p.z - cz) > 230 : Math.hypot(p.x - cx, p.z - cz) > clear)) continue;
        let lo = H[c], hi = H[c], bad = 0;
        for (let dj = -16; dj <= 16; dj += 2) for (let di = -16; di <= 16; di += 2) {
          const n = idx(clamp((c % N) + di, 0, N - 1), clamp(((c / N) | 0) + dj, 0, N - 1)), core = Math.abs(di) <= 12 && Math.abs(dj) <= 12;
          if (core) { lo = Math.min(lo, H[n]); hi = Math.max(hi, H[n]); }
          if (lake[n] > -999 || flux[n] > THRESH || H[n] < 1.5) bad += core ? 12 : 1;
        }
        const s = -(hi - lo) - bad * 3 - Math.abs(Math.hypot(cx - spawn.x, cz - spawn.z) - 800) / 90;
        if (s > score) { score = s; site = { x: cx, z: cz, y: H[c] }; }
      }
      if (site) break;
    }
    if (site) pois.push({ type: 'city', ...site, rot: 0, seed: (Rc() * 1e9) | 0 });
  }
  progress('Waking the world', 0.95);
  return { seed, H, lake, rivers, falls, roads, pois, spawn };
}
