// Worker-side mesh, vegetation and map builders.
import { clamp, lerp, smooth, hash2 } from './util.js';
import { SIZE, HALF, CELL, N, climate } from './gen.js';
import { B } from './field.js';
import { inCity, GRID0, PITCH, BLOCK, STREET } from './city.js';

const lin = c => c.map(v => Math.pow(v / 255, 2.2));
const PAL = [
  lin([120, 116, 90]), lin([208, 188, 138]), lin([96, 122, 54]), lin([76, 88, 42]), lin([72, 86, 50]),
  lin([48, 92, 36]), lin([214, 164, 100]), lin([214, 224, 244]), lin([128, 120, 106]), lin([74, 80, 46]),
];
const ROCK = lin([122, 114, 104]), DROCK = lin([168, 104, 66]), ROAD = lin([142, 118, 88]), BED = lin([104, 96, 76]), DRY = lin([142, 134, 78]), LUSH = lin([74, 112, 46]), CANOPY = lin([40, 66, 30]), SNOWC = PAL[B.SNOW];
const mix = (o, c, t) => { o[0] += (c[0] - o[0]) * t; o[1] += (c[1] - o[1]) * t; o[2] += (c[2] - o[2]) * t; };

function surface(field, x, z, h, slope, s) {
  const n = field.noise, biome = field.biomeAt(x, z, h, slope);
  const col = PAL[biome].slice(), mat = [0, 0, 0, 0]; // rock, sand, snow, soil
  if (biome === B.MEADOW || biome === B.FOREST) { mix(col, DRY, smooth(0.0, 0.35, n.fbm(x / 140, z / 140, 3))); mix(col, LUSH, smooth(0.05, 0.3, n.fbm(x / 60 + 31, z / 60, 3))); }
  if (biome === B.BEACH || biome === B.DESERT) mat[1] = 1;
  if (biome === B.DESERT) { const band = Math.sin(h * 0.55 + n(x / 90, z / 90) * 2); if (slope > 0.5) mix(col, band > 0.2 ? lin([190, 120, 78]) : lin([140, 78, 56]), smooth(0.5, 0.9, slope)); }
  if (biome === B.SNOW) mat[2] = 1;
  if (biome === B.SWAMP || biome === B.JUNGLE) mat[3] = biome === B.SWAMP ? 1 : 0.4;
  const rock = Math.max(smooth(0.62, 1.05, slope + n(x / 17, z / 17) * 0.16), biome === B.ROCK ? 0.55 : 0);
  if (rock > 0) { const gully = n.ridged(x / 150, z / 150, 3); mix(col, lin([84, 80, 76]), rock * smooth(0.55, 0.2, gully) * 0.55); mix(col, biome === B.DESERT ? DROCK : ROCK, rock * (biome === B.DESERT ? 0.5 : 1)); mat[0] = rock; mat[1] *= 1 - rock; if (biome === B.SNOW) { const keep = 1 - smooth(0.8, 1.4, slope); mat[2] = keep; mix(col, SNOWC, keep * 0.9); } else mat[2] = 0; }
  if (biome !== B.SNOW && h > 235) { const cap = smooth(250, 300, h + n(x / 40, z / 40) * 35) * (1 - smooth(0.9, 1.35, slope)); if (cap > 0) { mix(col, SNOWC, cap); mat[2] = Math.max(mat[2], cap); mat[0] *= 1 - cap * 0.7; } }
  if (s.river > 0.7 || h < s.water - 0.15) { const t = clamp((s.water - h) * 0.6 + 0.3, 0, 1); mix(col, BED, t); mat[1] = Math.max(mat[1], 0.4); mat[2] = 0; }
  if (s.road > 0 && h > s.water) { mix(col, ROAD, s.road * 0.85); mat[3] = Math.max(mat[3], s.road * 0.8); mat[2] *= 1 - s.road * 0.6; }
  const v = 1 + n(x / 11, z / 11) * 0.1 + n(x / 37, z / 37) * 0.08;
  col[0] *= v; col[1] *= v; col[2] *= v;
  return { col, mat, biome };
}

export function buildChunk(field, { x0, z0, size, res }) {
  const step = size / res, lod = step > 14 ? 2 : step > 4 ? 1 : 0, W = res + 3;
  const hs = new Float32Array(W * W), water = new Float32Array(W * W), still = new Float32Array(W * W), river = new Float32Array(W * W), road = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const s = field.sample(x0 + (i - 1) * step, z0 + (j - 1) * step, lod), k = j * W + i;
    hs[k] = s.h; water[k] = s.water; still[k] = s.still; river[k] = s.river; road[k] = s.road;
  }
  const V = res + 1, count = V * V + V * 4;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 4), mat = new Float32Array(count * 4);
  let minY = 1e9, maxY = -1e9;
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const k = (j + 1) * W + i + 1, v = j * V + i, x = x0 + i * step, z = z0 + j * step, h = hs[k];
    const dx = (hs[k + 1] - hs[k - 1]) / (2 * step), dz = (hs[k + W] - hs[k - W]) / (2 * step), il = 1 / Math.hypot(dx, 1, dz);
    pos.set([x, h, z], v * 3); nor.set([-dx * il, il, -dz * il], v * 3);
    const sf = surface(field, x, z, h, Math.hypot(dx, dz), { water: water[k], river: river[k], road: road[k] });
    if (lod === 2 && (sf.biome === B.FOREST || sf.biome === B.TAIGA || sf.biome === B.JUNGLE)) mix(sf.col, CANOPY, smooth(-0.15, 0.2, field.noise.fbm(x / 80, z / 80, 3)) * 0.8 * (1 - sf.mat[0]));
    const curve = (hs[k + 1] + hs[k - 1] + hs[k + W] + hs[k - W]) * 0.25 - h;
    const ao = clamp(1 - curve / step * 0.9, 0.55, 1.1);
    col.set([sf.col[0], sf.col[1], sf.col[2], ao], v * 4); mat.set(sf.mat, v * 4);
    if (h < minY) minY = h; if (h > maxY) maxY = h;
  }
  const idx = [];
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) { const a = j * V + i, b = a + 1, c = a + V, d = c + 1; idx.push(a, b, c, b, d, c); }
  // skirts hide cracks between detail levels
  let n = V * V; const drop = step * 2.2 + 1.5;
  const edges = [i => i, i => (V - 1) * V + i, i => i * V, i => i * V + V - 1], flip = [false, true, true, false];
  edges.forEach((edge, e) => {
    const start = n;
    for (let i = 0; i < V; i++, n++) { const s = edge(i); pos.set([pos[s * 3], pos[s * 3 + 1] - drop, pos[s * 3 + 2]], n * 3); nor.set(nor.subarray(s * 3, s * 3 + 3), n * 3); col.set(col.subarray(s * 4, s * 4 + 4), n * 4); mat.set(mat.subarray(s * 4, s * 4 + 4), n * 4); }
    for (let i = 0; i < res; i++) { const a = edge(i), b = edge(i + 1), c = start + i, d = c + 1; if (flip[e]) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  });
  // still water (sea and lakes)
  const wp = [], wd = [], wi = [], map = new Map(), ws = Math.max(1, Math.floor(res / 20));
  for (let j = 0; j < res; j += ws) for (let i = 0; i < res; i += ws) {
    const corners = [[i, j], [i + ws, j], [i, j + ws], [i + ws, j + ws]];
    let level = -1e9;
    for (const [a, b] of corners) { const k = (b + 1) * W + a + 1; if (still[k] > hs[k] - 0.05) level = Math.max(level, still[k]); }
    if (level < -1e8) continue;
    const q = corners.map(([a, b]) => {
      const key = a + ',' + b + ',' + level.toFixed(1); let v = map.get(key);
      if (v === undefined) { v = wp.length / 3; const k = (b + 1) * W + a + 1; wp.push(x0 + a * step, level, z0 + b * step); wd.push(level - hs[k], 0, 0, 0); map.set(key, v); }
      return v;
    });
    wi.push(q[0], q[1], q[2], q[1], q[3], q[2]);
  }
  const r = { pos, nor, col, mat, idx: new Uint32Array(idx), minY, maxY, wp: new Float32Array(wp), wd: new Float32Array(wd), wi: new Uint32Array(wi) };
  r.transfer = [pos.buffer, nor.buffer, col.buffer, mat.buffer, r.idx.buffer, r.wp.buffer, r.wd.buffer, r.wi.buffer];
  return r;
}

// vegetation kinds
export const V = { OAK: 0, BIRCH: 1, PINE: 2, JUNGLE: 3, PALM: 4, CACTUS: 5, DEAD: 6, BUSH: 7, FERN: 8, ROCK: 9, BOULDER: 10, REED: 11, COUNT: 12 };
export const VEG_CELL = 64;

export function buildVeg(field, world, { cx, cz, small }) {
  const lists = Array.from({ length: V.COUNT }, () => []), seed = world.seed;
  const x0 = cx * VEG_CELL, z0 = cz * VEG_CELL, n = field.noise;
  function scatter(spacing, salt, fn) {
    const cnt = Math.floor(VEG_CELL / spacing), sp = VEG_CELL / cnt;
    for (let j = 0; j < cnt; j++) for (let i = 0; i < cnt; i++) {
      const gx = cx * cnt + i, gz = cz * cnt + j;
      const x = x0 + (i + hash2(gx, gz, seed + salt)) * sp, z = z0 + (j + hash2(gx, gz, seed + salt + 1)) * sp;
      if (Math.abs(x) > HALF - 20 || Math.abs(z) > HALF - 20) continue;
      fn(x, z, hash2(gx, gz, seed + salt + 2), hash2(gx, gz, seed + salt + 3), hash2(gx, gz, seed + salt + 4));
    }
  }
  const add = (kind, x, y, z, s, a, t) => lists[kind].push(x, y, z, s, a * 6.2832, t);
  const info = (x, z) => {
    const s = field.sample(x, z, 0), h = s.h, water = s.water, road = s.road, clear = s.clear;
    const slope = field.slopeOf(x, z, h, 1.5);
    return { h, water, road, clear, slope, biome: field.biomeAt(x, z, h, slope) };
  };
  // trees
  scatter(5.3, 100, (x, z, r, a, t) => {
    const clump = n.fbm(x / 75, z / 75, 3);
    if (r > 0.9) return;
    const s = info(x, z);
    if (s.h < s.water + 0.35 || s.road > 0.05 || s.clear > 0.05 || s.slope > 0.8) return;
    const sc = 0.72 + t * 0.62, put = k => add(k, x, s.h - 0.15, z, sc, a, t);
    switch (s.biome) {
      case B.FOREST: if (r < clamp(0.46 + clump * 1.5, 0.04, 0.82)) put(n(x / 190, z / 190) > 0.18 ? V.BIRCH : t > 0.88 ? V.PINE : V.OAK); break;
      case B.MEADOW: if (r < 0.006 + smooth(0.22, 0.42, clump) * 0.35) put(t > 0.6 ? V.BIRCH : V.OAK); break;
      case B.TAIGA: if (r < clamp(0.5 + clump * 1.4, 0.05, 0.85)) put(V.PINE); break;
      case B.JUNGLE: if (r < 0.85) put(t < 0.22 ? V.PALM : t > 0.82 ? V.OAK : V.JUNGLE); break;
      case B.SNOW: if (s.h < 290 && r < smooth(0.0, 0.3, clump) * 0.4) put(V.PINE); break;
      case B.ROCK: if (r < 0.035) put(t > 0.75 ? V.DEAD : V.PINE); break;
      case B.DESERT: if (r < 0.014) put(t > 0.85 ? V.DEAD : V.CACTUS); break;
      case B.SWAMP: if (r < 0.16) put(t > 0.55 ? V.DEAD : V.OAK); break;
      case B.BEACH: if (r < 0.05 && s.h > 1.1 && climate(n, x, z, s.h)[0] > 0.54) put(V.PALM); break;
    }
  });
  // boulders
  scatter(16, 300, (x, z, r, a, t) => {
    if (r > 0.3) return; const s = info(x, z);
    if (s.road > 0 || s.clear > 0 || s.biome === B.OCEAN) return;
    const p = s.biome === B.ROCK ? 0.3 : s.biome === B.DESERT ? 0.1 : s.slope > 0.5 ? 0.2 : 0.04;
    if (r < p) add(V.BOULDER, x, s.h - 0.4, z, 0.6 + t * t * 2.6, a, s.biome === B.DESERT ? 1 : s.biome === B.SNOW ? 2 : t * 0.5);
  });
  if (small) {
    scatter(3.2, 500, (x, z, r, a, t) => {
      if (r > 0.42) return; const s = info(x, z);
      if (s.road > 0.05 || s.clear > 0.1) return;
      const sc = 0.6 + t * 0.8;
      if (s.h < s.water + 0.05) { if (s.water - s.h < 0.7 && s.h > 0.4 && r < 0.16) add(V.REED, x, s.h, z, sc, a, t); return; }
      if (s.slope > 0.9) return;
      const b = s.biome;
      if ((b === B.FOREST || b === B.JUNGLE || b === B.TAIGA) && r < (b === B.JUNGLE ? 0.34 : 0.14)) add(V.FERN, x, s.h - 0.05, z, sc * (b === B.JUNGLE ? 1.4 : 1), a, t);
      else if ((b === B.FOREST || b === B.MEADOW || b === B.JUNGLE || b === B.SWAMP) && r > 0.34 && r < 0.375) add(V.BUSH, x, s.h - 0.1, z, sc, a, t);
      else if (b === B.DESERT && r < 0.012) add(V.BUSH, x, s.h - 0.15, z, sc * 0.7, a, 1.5);
      else if (r > 0.38 && r < 0.405) add(V.ROCK, x, s.h - 0.08, z, 0.25 + t * 0.7, a, b === B.DESERT ? 1 : b === B.SNOW ? 2 : t * 0.5);
      else if (b === B.SWAMP && r < 0.2) add(V.REED, x, s.h, z, sc, a, t);
    });
  }
  const out = lists.map(l => new Float32Array(l));
  return { lists: out, transfer: out.map(a => a.buffer) };
}

// Height/grass-density texture around the player.
export function buildGround(field, world, { x0, z0, res, step }) {
  const data = new Float32Array(res * res * 4), n = field.noise, hs = new Float32Array((res + 2) * (res + 2)), extra = [];
  const W = res + 2;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const s = field.sample(x0 + (i - 1) * step, z0 + (j - 1) * step, 0), k = j * W + i;
    hs[k] = s.h; extra[k] = [s.water, s.road, s.hole ? 5 : s.clear];
  }
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const k = (j + 1) * W + i + 1, x = x0 + i * step, z = z0 + j * step, h = hs[k], [water, road, clear] = extra[k];
    const slope = Math.hypot(hs[k + 1] - hs[k - 1], hs[k + W] - hs[k - W]) / (2 * step);
    const b = field.biomeAt(x, z, h, slope);
    let dens = 0, dry = 0, flower = 0;
    if (b === B.MEADOW) { dens = 1; dry = smooth(0.0, 0.35, n.fbm(x / 140, z / 140, 3)); flower = smooth(0.1, 0.32, n.fbm(x / 33 + 9, z / 33, 3)); }
    else if (b === B.FOREST) { dens = 0.5; dry = 0.1; flower = smooth(0.25, 0.4, n.fbm(x / 20, z / 20, 3)) * 0.4; }
    else if (b === B.JUNGLE) { dens = 0.8; flower = 0.05; }
    else if (b === B.SWAMP) { dens = 0.6; dry = 0.35; }
    else if (b === B.TAIGA) { dens = 0.4; dry = 0.35; }
    else if (b === B.ROCK) { dens = 0.14; dry = 0.7; }
    else if (b === B.DESERT) { dens = n(x / 14, z / 14) > 0.28 ? 0.18 : 0; dry = 1; }
    else if (b === B.BEACH) { dens = h > 1.6 && n(x / 18, z / 18) > 0.2 ? 0.3 : 0; dry = 0.8; }
    dens *= clamp(1 - road * 1.4, 0, 1) * (clear > 1 ? 0 : 1 - clear * 0.75) * (1 - smooth(0.6, 0.95, slope)) * (h > water + 0.08 ? 1 : 0) * clamp(0.82 + n.fbm(x / 26, z / 26, 3) * 1.1, 0.25, 1.15);
    data.set([h, dens, dry, flower], (j * res + i) * 4);
  }
  return { data, x0, z0 };
}

export function buildMap(field, world, size) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * SIZE - HALF, z = HALF - (j / (size - 1)) * SIZE;
    const s = field.sample(x, z, 1), h = s.h, e = SIZE / size;
    const hx = field.baseAt(x - e, z + e), slope = Math.abs(h - field.baseAt(x + e, z)) / e;
    const b = field.biomeAt(x, z, h, slope);
    let c = PAL[b].map(v => Math.pow(v, 1 / 2.2) * 255);
    if (h < s.water || s.river > 0.6) c = h < -10 ? [30, 66, 98] : [54, 110, 142];
    else { const shade = clamp(1 + (h - hx) / e * 0.45, 0.65, 1.35); c = c.map(v => v * shade); if (s.road > 0.2) c = [150, 124, 92]; }
    if (inCity(field.city, x, z)) {
      const q = (v) => ((((v - GRID0 - STREET) % PITCH) + PITCH) % PITCH) < BLOCK;
      c = q(x - field.city.x) && q(z - field.city.z) ? [168, 170, 178] : [74, 76, 84];
    }
    data.set([c[0], c[1], c[2], 255], (j * size + i) * 4);
  }
  return { data, size };
}
