// Fine-grained world sampling, shared by the main thread (collision) and workers (meshing).
import { buildingsFor } from './settlement.js';
import { inCity, surfaceKind, CITY_HALF } from './city.js';
import { clamp, lerp, smooth, hash2, makeNoise } from './util.js';
import { SIZE, CELL, N, HALF, SEA, climate } from './gen.js';

export const B = { OCEAN: 0, BEACH: 1, MEADOW: 2, FOREST: 3, TAIGA: 4, JUNGLE: 5, DESERT: 6, SNOW: 7, ROCK: 8, SWAMP: 9 };
export const BIOME_NAMES = ['Ocean', 'Coast', 'Meadows', 'Forest', 'Pine Forest', 'Jungle', 'Desert', 'Snowfields', 'Highlands', 'Marsh'];

export function createField(world) {
  const noise = makeNoise(world.seed), { H, lake } = world, BIN = 32;
  const binKey = (i, j) => i * 4096 + j;
  function bin(map, seg, pad) {
    const x0 = Math.floor((Math.min(seg.ax, seg.bx) - pad) / BIN), x1 = Math.floor((Math.max(seg.ax, seg.bx) + pad) / BIN);
    const z0 = Math.floor((Math.min(seg.az, seg.bz) - pad) / BIN), z1 = Math.floor((Math.max(seg.az, seg.bz) + pad) / BIN);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = binKey(i, j); let a = map.get(k); if (!a) map.set(k, a = []); a.push(seg); }
  }
  const riverBins = new Map(), roadBins = new Map(), flatBins = new Map();
  for (const r of world.rivers) for (let i = 0; i < r.length - 1; i++) { const a = r[i], b = r[i + 1]; bin(riverBins, { ax: a.x, az: a.z, bx: b.x, bz: b.z, as: a.s, bs: b.s, aw: a.w, bw: b.w }, a.w * 3.2 + 6); }
  for (const r of world.roads) for (let i = 0; i < r.length - 1; i++) bin(roadBins, { ax: r[i].x, az: r[i].z, bx: r[i + 1].x, bz: r[i + 1].z }, 8);
  const FLAT = { village: 52, cabin: 12, camp: 9, ruins: 18, circle: 15, lighthouse: 10, lookout: 8, vehicle: 4 };
  function baseAt(x, z) {
    const fx = clamp((x + HALF) / CELL, 1, N - 2.001), fz = clamp((z + HALF) / CELL, 1, N - 2.001);
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
    const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    const row = r => { const o = r * N + i; return cr(H[o - 1], H[o], H[o + 1], H[o + 2], tx); };
    return cr(row(j - 1), row(j), row(j + 1), row(j + 2), tz);
  }
  for (const p of world.pois) { const r = FLAT[p.type]; if (r) { p.y = baseAt(p.x, p.z); bin(flatBins, { ax: p.x, az: p.z, bx: p.x, bz: p.z, r, y: p.y }, r * 1.9); } }
  const city = world.pois.find(p => p.type === 'city') || null;
  if (city) { city.y = baseAt(city.x, city.z); bin(flatBins, { ax: city.x, az: city.z, bx: city.x, bz: city.z, r: CITY_HALF * 1.45, y: city.y, smoothTop: true }, CITY_HALF * 1.45 * 1.9); }
  const roomBins = new Map();
  for (const p of world.pois) for (const b of buildingsFor(p)) bin(roomBins, { ax: b.x, az: b.z, bx: b.x, bz: b.z, c: Math.cos(b.rot), s: Math.sin(b.rot), hx: b.w / 2 + 0.3, hz: b.d / 2 + 0.3 }, Math.hypot(b.w, b.d) / 2 + 1);
  for (const p of world.pois) if (p.type === 'arch' || p.type === 'spires' || p.type === 'wreck') bin(flatBins, { ax: p.x, az: p.z, bx: p.x, bz: p.z, r: 11, y: 0, clearOnly: true }, 22);
  // caves get a level approach and a rocky hump so there is a real face to walk into
  const caveBins = new Map();
  for (const p of world.pois) if (p.type === 'cave') {
    let gx = baseAt(p.x + 8, p.z) - baseAt(p.x - 8, p.z), gz = baseAt(p.x, p.z + 8) - baseAt(p.x, p.z - 8);
    const l = Math.hypot(gx, gz) || 1; gx /= l; gz /= l;
    const mx = p.x - gx * 3, mz = p.z - gz * 3;
    p.mouth = { x: mx, z: mz, dx: gx, dz: gz, y: baseAt(mx, mz) };
    bin(caveBins, { ax: p.x, az: p.z, bx: p.x, bz: p.z, m: p.mouth }, 42);
  }
  function lakeAt(x, z) {
    const fx = clamp((x + HALF) / CELL, 0, N - 1.001), fz = clamp((z + HALF) / CELL, 0, N - 1.001), i = fx | 0, j = fz | 0;
    return Math.max(lake[j * N + i], lake[j * N + i + 1], lake[(j + 1) * N + i], lake[(j + 1) * N + i + 1]);
  }
  const segDist = (s, x, z) => { const dx = s.bx - s.ax, dz = s.bz - s.az, l = dx * dx + dz * dz; const t = l ? clamp(((x - s.ax) * dx + (z - s.az) * dz) / l, 0, 1) : 0; return [Math.hypot(x - s.ax - dx * t, z - s.az - dz * t), t]; };

  const out = { h: 0, water: -1000, river: 0, road: 0, clear: 0, still: 0, hole: false };
  // lod: 0 full detail, 1+ skips fine noise
  function sample(x, z, lod = 0) {
    let h = baseAt(x, z);
    const rocky = smooth(90, 260, h);
    if (lod < 2) h += noise.fbm(x / 47, z / 47, 3) * lerp(2.4, 11, rocky) + (rocky > 0 ? (noise.ridged(x / 31, z / 31, 3) - 0.5) * 7 * rocky : 0);
    if (lod < 1) h += noise(x / 7.3, z / 7.3) * 0.22 + noise(x / 2.9, z / 2.9) * 0.07;
    let water = SEA, river = 0, road = 0, clear = 0, hole = false;
    const key = binKey(Math.floor(x / BIN), Math.floor(z / BIN));
    const fl = flatBins.get(key);
    if (fl) for (const s of fl) { const d = Math.hypot(x - s.ax, z - s.az); if (d < s.r * 1.9) { const k = s.clearOnly ? 0 : 1 - smooth(s.r, s.r * 1.9, d); h = lerp(h, s.clearOnly ? h : s.y + (lod < 1 && !s.smoothTop ? noise(x / 9, z / 9) * 0.12 : 0), k); clear = Math.max(clear, 1 - smooth(s.r * 0.9, s.r * 1.3, d)); } }
    const rm = roomBins.get(key);
    if (rm) for (const q of rm) { const dx = x - q.ax, dz = z - q.az; if (Math.abs(dx * q.c - dz * q.s) < q.hx && Math.abs(dx * q.s + dz * q.c) < q.hz) hole = true; }
    const cv = caveBins.get(key);
    if (cv) for (const { m } of cv) {
      const rx = x - m.x, rz = z - m.z, along = rx * m.dx + rz * m.dz, side = Math.abs(rx * m.dz - rz * m.dx);
      if (along < -14 || along > 34 || side > 16) continue;
      const apron = (1 - smooth(3.5, 5, along)) * smooth(-14, -7, along) * (1 - smooth(3.5, 8, side));
      h = lerp(h, m.y, apron);
      const hump = smooth(3.8, 6.2, along) * (1 - smooth(18, 34, along)) * (1 - smooth(5, 15, side));
      if (hump > 0) h = Math.max(h, lerp(h, m.y + 7.5 + (along - 6) * 0.2 + noise(x / 4, z / 4) * 1.1, hump));
      if (side < 4.2 && along > -1 && along < 12) hole = true;
      clear = Math.max(clear, (1 - smooth(9, 14, side)) * smooth(-12, -8, along) * (1 - smooth(10, 16, along)));
    }
    const lk = lakeAt(x, z); if (lk > -999 && h < lk + 0.6) water = Math.max(water, lk);
    const still = water;
    const rd = roadBins.get(key);
    if (rd) { let m = 99; for (const s of rd) m = Math.min(m, segDist(s, x, z)[0]); road = 1 - smooth(1.6, 3.4, m + noise(x / 5, z / 5) * 0.8); }
    const rv = riverBins.get(key);
    if (rv) {
      let best = 1e9, surf = 0, w = 0;
      for (const s of rv) { const [d, t] = segDist(s, x, z), ww = lerp(s.aw, s.bw, t); if (d - ww < best) { best = d - ww; surf = lerp(s.as, s.bs, t); w = ww; } }
      if (best < w * 2.2 + 5) {
        if (best <= 0) { const c = clamp(-best / w, 0, 1); h = Math.min(h, surf - 0.25 - c * clamp(w * 0.24, 0.5, 2.6)); water = Math.max(water, surf); river = 1; }
        else {
          const t = smooth(0, w * 2.2 + 5, best);
          h = lerp(Math.max(surf + 0.12, Math.min(h, surf + best * 0.35)), h, t);
          if (best < 1.2) water = Math.max(water, surf);
          river = 1 - t;
        }
      }
    }
    if (inCity(city, x, z, 1)) {
      h = city.y; water = SEA; river = 0; road = 0;
      const lawn = surfaceKind(x - city.x, z - city.z) === 'park';
      hole = !lawn; clear = lawn ? 0.06 : 1;
    }
    out.h = h; out.water = water; out.river = river; out.road = road; out.clear = clear; out.still = still; out.hole = hole;
    return out;
  }
  const height = (x, z, lod) => sample(x, z, lod).h;

  function biomeAt(x, z, h, slope) {
    const [t0, m] = climate(noise, x, z, h);
    const dith = noise(x / 23, z / 23) * 0.035; const t = t0 + dith;
    const desert = t > 0.57 && m + dith < 0.36;
    if (h < -0.8) return B.OCEAN;
    if (t < 0.17 || h > 285 + noise(x / 90, z / 90) * 30) return B.SNOW;
    if (h < 2.4 + noise(x / 31, z / 31) * 1.2) return m > 0.75 && t > 0.4 ? B.SWAMP : B.BEACH;
    if (desert) return B.DESERT;
    if (slope > 0.95 || h > 235) return B.ROCK;
    if (t > 0.6 && m > 0.55) return B.JUNGLE;
    if (m > 0.78 && h < 22) return B.SWAMP;
    if (t < 0.37) return m > 0.34 ? B.TAIGA : B.ROCK;
    if (m + noise.fbm(x / 210, z / 210, 3) * 0.55 > 0.57) return B.FOREST;
    return B.MEADOW;
  }
  function slopeOf(x, z, h, e = 2) { return Math.hypot(height(x + e, z, 1) - height(x - e, z, 1), height(x, z + e, 1) - height(x, z - e, 1)) / (2 * e); }
  return { noise, city, sample, height, biomeAt, slopeOf, baseAt, lakeAt };
}
