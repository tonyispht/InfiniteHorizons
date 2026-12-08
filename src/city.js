// The downtown: one per world. Everything is on an axis-aligned grid around the city's centre,
// shared by the terrain, the street shader, the street furniture and the buildings.
import { rng } from './util.js';

export const PITCH = 44, STREET = 12, BLOCK = 32, WALK = 3, BLOCKS = 5;
export const CITY_HALF = (BLOCKS * PITCH + STREET) / 2 + WALK;   // outer streets plus a rim pavement
export const GRID0 = -(BLOCKS * PITCH + STREET) / 2;             // west/south edge of the first street
export const blockStart = (i) => GRID0 + STREET + i * PITCH;
export const PARK = 2;                                           // the middle block is a park
// lamp posts, measured from a block's south-west corner (also used by the street shader)
export const LAMPS = [[0.7, 8], [0.7, 24], [31.3, 8], [31.3, 24], [8, 0.7], [24, 0.7], [8, 31.3], [24, 31.3]];

export const inCity = (city, x, z, pad = 0) => !!city && Math.abs(x - city.x) < CITY_HALF + pad && Math.abs(z - city.z) < CITY_HALF + pad;

/** 'park' for lawn, 'paved' for everything else inside the city */
export function surfaceKind(lx, lz) {
  const a = lx - blockStart(PARK), b = lz - blockStart(PARK);
  const lawn = a > WALK && a < BLOCK - WALK && b > WALK && b < BLOCK - WALK && Math.abs(a - BLOCK / 2) > 1.6 && Math.abs(b - BLOCK / 2) > 1.6 && Math.hypot(a - BLOCK / 2, b - BLOCK / 2) > 5.5;
  return lawn ? 'park' : 'paved';
}

const SHOPS = ['CAFE', 'MARKET', 'BOOKS', 'DINER', 'PHARMACY', 'BAKERY', 'RECORDS', 'FLOWERS', 'NOODLES', 'CINEMA', 'HOTEL', 'BANK', 'PIZZA', 'ARCADE'];
const LOOKS = [
  { wallTexture: 'concrete', wall: '#cfcac0', glass: '#7fb4d1', palette: 'concrete' },
  { wallTexture: 'brick', wall: '#9c5743', glass: '#9ab0b5', palette: 'foundry' },
  { wallTexture: 'plaster', wall: '#e6ddc8', glass: '#7fa6c2', palette: 'slate' },
  { wallTexture: 'panels', wall: '#8d9aa8', glass: '#52b8e6', palette: 'neon' },
  { wallTexture: 'brick', wall: '#c08a5c', glass: '#86a8c4', palette: 'suburb' },
  { wallTexture: 'concrete', wall: '#5f6873', glass: '#8fd0e8', palette: 'concrete' },
  { wallTexture: 'plaster', wall: '#b9c4b4', glass: '#7fa6c2', palette: 'slate' },
];

export function cityBuildings(city) {
  const r = rng((city.seed ^ 0xc17) | 0), out = [];
  const pick = (list) => list[(r() * list.length) | 0];
  const add = (lx, lz, face, w, d, floors, { sign, look = pick(LOOKS), setback = 0, columns = 'none', windows = {}, balconies = 0 } = {}) => {
    const turned = Math.abs(Math.sin(face)) > 0.5;   // w runs along the front
    out.push({
      x: city.x + lx, z: city.z + lz, lx, lz, face, rot: face, w: turned ? d : w, d: turned ? w : d, style: 'modern', city: true, seed: (r() * 1e9) | 0,
      config: {
        footprint: { shape: 'rect', width: w, depth: d },
        floors: { count: floors, height: 3.2, foundation: 0.2, setback, setbackStart: Math.max(2, Math.min(10, floors - 4)) },
        materials: { ...look },
        windows: { lighting: 'some', ...windows },
        doors: { style: pick(['glass', 'glass', 'double']), width: 1.8, height: 2.5, awning: pick(['flat', 'flat', 'striped']) },
        details: { sign: sign ? pick(['board', 'neon']) : 'none', signText: sign || '', columns, balconies, vents: 3 + ((r() * 4) | 0), antennas: floors > 8 ? 1 + ((r() * 2) | 0) : 0, railings: true, weathering: 0.04 + r() * 0.1 },
      },
    });
  };
  const GLASS = { width: 2.5, height: 2.3, sill: 0.35, spacing: 0.3 };
  const FACES = { n: 0, e: Math.PI / 2, s: Math.PI, w: -Math.PI / 2 };   // direction the front door looks
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    if (i === PARK && j === PARK) continue;
    const cx = blockStart(i) + BLOCK / 2, cz = blockStart(j) + BLOCK / 2;
    const outer = i === 0 || j === 0 || i === BLOCKS - 1 || j === BLOCKS - 1;
    if (outer) {
      // four small shops and apartments, each facing a street
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const side = r() < 0.5 ? (sx < 0 ? 'w' : 'e') : (sz < 0 ? 's' : 'n');
        add(cx + sx * 6.5, cz + sz * 6.5, FACES[side], 10.5, 10.5, 2 + ((r() * 3) | 0), { sign: r() < 0.6 ? pick(SHOPS) : null, balconies: r() < 0.35 ? 0.4 : 0 });
      }
    } else if (i !== PARK && j !== PARK) {
      add(cx, cz, FACES[j < PARK ? 's' : 'n'], 20, 20, 11 + ((r() * 7) | 0), { setback: r() < 0.5 ? 0.6 : 0, columns: 'front', windows: GLASS });
    } else {
      const alongX = j !== PARK;   // two slabs back to back
      for (const s of [-1, 1]) {
        const side = alongX ? (s < 0 ? 's' : 'n') : (s < 0 ? 'w' : 'e');
        add(cx + (alongX ? 0 : s * 6.8), cz + (alongX ? s * 6.8 : 0), FACES[side], 23, 10.5, 6 + ((r() * 4) | 0), { sign: pick(SHOPS), windows: r() < 0.5 ? GLASS : {} });
      }
    }
  }
  return out;
}
