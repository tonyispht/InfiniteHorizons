// Where every building stands and what kind it is. Shared by the terrain (to keep grass out of
// the rooms) and by the structures (which ask the building generator for the actual models).
import { rng } from './util.js';
import { cityBuildings } from './city.js';

const pick = (r, list) => list[(r() * list.length) | 0];

const VILLAGES = [
  { style: 'medieval', sign: 'TAVERN', sizes: [7, 9], palettes: ['timber', 'terracotta'], extra: {} },
  { style: 'suburban', sign: 'STORE', sizes: [7, 9], palettes: ['suburb', 'slate', 'terracotta'], extra: {} },
  { style: 'western', sign: 'SALOON', sizes: [7, 9], palettes: ['frontier'], extra: {} },
];

/** @returns buildings of one point of interest, in world coordinates */
export function buildingsFor(poi) {
  if (poi.type === 'city') return cityBuildings(poi);
  const r = rng((poi.seed ^ 0x5eed) | 0);
  const cr = Math.cos(poi.rot), sr = Math.sin(poi.rot);
  const out = [];
  const add = (lx, lz, face, style, w, d, config = {}, extra = {}) => out.push({
    x: poi.x + lx * cr + lz * sr, z: poi.z - lx * sr + lz * cr, lx, lz, face, rot: poi.rot + face, w, d, style,
    seed: (r() * 1e9) | 0, config: { ...config, footprint: { shape: 'rect', width: w, depth: d, ...config.footprint } }, ...extra,
  });

  if (poi.type === 'village') {
    const theme = VILLAGES[Math.abs(poi.seed) % VILLAGES.length];
    const n = 6 + ((r() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28 + r() * 0.2, rad = 20 + r() * 7;
      const lShape = k === 2;
      const w = lShape ? 10 : theme.sizes[0] + r() * (theme.sizes[1] - theme.sizes[0]), d = lShape ? 10 : 6 + r() * 1.6;
      const old = r() < 0.12;
      add(Math.sin(a) * rad, Math.cos(a) * rad, a + Math.PI, theme.style, w, d, {
        footprint: lShape ? { shape: 'L' } : {},
        floors: { count: r() < 0.3 ? 1 : 2, height: 2.9, foundation: 0.45 },
        materials: { palette: pick(r, theme.palettes) },
        details: { sign: k === 0 ? 'hanging' : 'none', signText: theme.sign, damage: old ? 0.25 : 0, weathering: old ? 0.7 : 0.1 + r() * 0.2, chimneys: r() < 0.7 ? 1 : 0 },
        windows: { lighting: old ? 'dark' : 'some' },
      }, { lit: !old });
    }
    // some villages keep a watchtower
    if (Math.abs(poi.seed >> 3) % 2 === 0) {
      const a = r() * 6.28;
      add(Math.sin(a) * 38, Math.cos(a) * 38, a + Math.PI, 'fantasy', 7.5, 7.5, {
        footprint: { shape: 'round' }, floors: { count: 4, height: 3, foundation: 0.5, setback: 0 }, roof: { type: 'spire' },
      }, { lit: true });
    }
  } else if (poi.type === 'cabin') {
    add(0, 0, 0, 'medieval', 7, 6, {
      floors: { count: r() < 0.5 ? 1 : 2, height: 2.8, foundation: 0.4 },
      materials: { wallTexture: 'planks', roofTexture: 'shingles', palette: 'frontier' },
      windows: { lighting: 'dark' },
      details: { timber: false, sign: 'none', chimneys: 1, damage: 0.15 + r() * 0.15, weathering: 0.8 },
    });
  } else if (poi.type === 'lighthouse') {
    add(0, 0, 0, 'modern', 9, 9, {
      footprint: { shape: 'round' }, floors: { count: 5, height: 3, foundation: 0.5, setback: 0.2 },
      roof: { type: 'dome', parapet: 0.5 }, materials: { palette: 'terracotta', wall: '#e8e4da', roof: '#a8362c', wallTexture: 'plaster' },
      windows: { shape: 'round', width: 0.8, height: 0.8, sill: 1.1, spacing: 1.8, lighting: 'some' },
      doors: { style: 'arched', width: 1.4, height: 2.4, awning: 'none' },
      details: { balconies: 0, vents: 0, railings: true, weathering: 0.2 },
    }, { lit: true, beacon: 17 });
  } else if (poi.type === 'ruins') {
    add(0, -2, 0, 'ruins', 16, 14, { footprint: { shape: pick(r, ['courtyard', 'U']) }, details: { columns: 'front' } });
    add(r() < 0.5 ? -15 : 15, -8, 0, 'ruins', 7.5, 7.5, { footprint: { shape: 'round' }, floors: { count: 3 }, details: { damage: 0.45 } });
  }
  return out;
}
