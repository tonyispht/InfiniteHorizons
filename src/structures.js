// Landmarks and caves, built when the player gets close and released when far away.
import { Vector3, Vector4, Mesh, VertexData, RawTexture, Texture } from './bjs.js';
import * as S from './shaders.js';
import { Builder } from './models.js';
import { rng, clamp, lerp } from './util.js';
import { buildingsFor } from './settlement.js';
import { CITY_HALF, GRID0 } from './city.js';
import { buildStreets } from './citymesh.js';
import { TEXTURE_NAMES } from './buildtex.js';
import { texturePixels, TEXTURE_SIZE } from './buildgen/textures.js';

const lin = (r, g, b, a = 0) => [(r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2, a];
const WOOD = lin(132, 96, 62), OLDWOOD = lin(104, 90, 74), DARK = lin(62, 46, 34), STONE = lin(142, 136, 126), MOSS = lin(98, 110, 70), TILE = lin(150, 74, 52), RUST = lin(138, 76, 44), CANVAS = lin(196, 150, 86), RED = lin(176, 52, 42), SAND = lin(188, 122, 80), GLASS = lin(40, 52, 64), WINDOW = [1.0, 0.55, 0.18, 1], CRYSTAL = [0.18, 0.7, 1.0, 1], SHROOM = [0.25, 0.95, 0.55, 1], METAL = lin(60, 62, 66);

export const POI_NAMES = { village: 'Village', cave: 'Cave', lookout: 'Mountain Overlook', ruins: 'Ancient Ruins', cabin: 'Abandoned Cabin', camp: 'Remote Campsite', circle: 'Standing Stones', arch: 'Stone Arch', spires: 'Rock Spires', wreck: 'Shipwreck', lighthouse: 'Lighthouse', vehicle: 'Abandoned Truck', waterfall: 'Waterfall', lake: 'Hidden Lake', city: 'City' };
const WORDS_A = ['Alder', 'Amber', 'Ashen', 'Briar', 'Cinder', 'Copper', 'Elder', 'Fallow', 'Gull', 'Hollow', 'Juniper', 'Larch', 'Mist', 'Otter', 'Raven', 'Silver', 'Thorn', 'Willow'];
const WORDS_B = ['brook', 'cross', 'dale', 'fall', 'field', 'ford', 'gate', 'haven', 'mere', 'reach', 'rest', 'stead', 'watch', 'wick'];
export const poiName = (p) => { const R = rng((p.seed + Math.round(p.x * 7 + p.z * 13)) | 0); return `${WORDS_A[(R() * WORDS_A.length) | 0]}${WORDS_B[(R() * WORDS_B.length) | 0]} ${POI_NAMES[p.type]}`; };

export function createStructures(R, world, field, groundHeight, terrain, pool) {
  const { scene } = R;
  const attrs = ['position', 'normal', 'color'];
  const mat = R.material('prop', S.propVS, S.propFS, { attributes: attrs, samplers: ['uDetail'], cull: false });
  const depth = R.material('propDepth', S.propVS, S.depthFS, { attributes: attrs, defines: ['DEPTH'], cull: false, depth: true });

  // ---------- caves (layout is computed up front so collision always matches) ----------
  const caves = world.pois.filter(p => p.type === 'cave').map(p => {
    const rn = rng(p.seed), m = p.mouth;
    let dir = Math.atan2(m.dx, m.dz), x = m.x, z = m.z, floor = m.y - 0.15;
    const pts = [{ x, y: floor, z, r: 2.7 }];
    for (let k = 1; k < 8; k++) {
      const step = k >= 6 ? 9 : 6.5;
      x += Math.sin(dir) * step; z += Math.cos(dir) * step; dir += (rn() - 0.5) * (k < 2 ? 0.2 : 0.75);
      const cover = field.height(x, z) - (k >= 6 ? 13 : 6.5);
      floor = Math.max(1, floor - clamp(floor - cover, k === 1 ? 0.5 : 0.9, 3.2));
      pts.push({ x, y: floor, z, r: k >= 6 ? 7 : 2.6 + rn() * 0.5 });
    }
    return { poi: p, pts, cx: pts[3].x, cz: pts[3].z };
  });
  const caveOut = { cave: null, floor: 0, r: 0, dist: 0, nx: 0, nz: 0, exit: false, seg: 0 };
  function caveAt(x, z) {
    for (const c of caves) {
      if (Math.abs(x - c.cx) > 60 || Math.abs(z - c.cz) > 60) continue;
      let best = 1e9;
      for (let i = 0; i < 7; i++) {
        const a = c.pts[i], b = c.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, raw = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), t = clamp(raw, 0, 1);
        const px = a.x + dx * t, pz = a.z + dz * t, r = lerp(a.r, b.r, t), d = Math.hypot(x - px, z - pz);
        if (d - r < best) { best = d - r; caveOut.cave = c; caveOut.floor = lerp(a.y, b.y, t); caveOut.r = r; caveOut.dist = d; caveOut.nx = d ? (x - px) / d : 0; caveOut.nz = d ? (z - pz) / d : 0; caveOut.exit = i === 0 && raw < 0.05; caveOut.seg = i + t; }
      }
      if (best < 4) return caveOut;
    }
    return null;
  }
  function buildCave(c, B) {
    const rn = rng(c.poi.seed + 3), SIDES = 16, rings = [];
    for (let i = 0; i < 7; i++) for (let s = i === 0 ? 3 : 0; s < 6; s++) {
      const a = c.pts[i], b = c.pts[i + 1], t = s / 6;
      rings.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), r: lerp(a.r, b.r, t), dx: b.x - a.x, dz: b.z - a.z, s: i + t });
    }
    const last = c.pts[7], prev = c.pts[6];
    for (const [f, k] of [[0, 1], [0.35, 0.9], [0.62, 0.62], [0.74, 0.05]]) rings.push({ x: last.x + (last.x - prev.x) * f, y: last.y, z: last.z + (last.z - prev.z) * f, r: last.r * k, dx: last.x - prev.x, dz: last.z - prev.z, s: 7 + f });
    const start = B.count, grid = [];
    rings.forEach((g, j) => {
      const l = Math.hypot(g.dx, g.dz), sx = g.dz / l, sz = -g.dx / l, row = [];
      for (let s = 0; s <= SIDES; s++) {
        const a = (s % SIDES) / SIDES * Math.PI * 2, wob = 1 + field.noise(j * 0.9 + (s % SIDES) * 1.7, (s % SIDES) * 0.8 - j * 0.6) * 0.35;
        let h = Math.cos(a) * g.r * wob, v = g.r * 0.62 + Math.sin(a) * g.r * wob * 1.05;
        if (v < 0) { v = -0.04; h *= 1.05; }
        row.push([g.x + sx * h, g.y + v, g.z + sz * h]);
      }
      grid.push(row);
    });
    rings.forEach((g, j) => {
      for (let s = 0; s <= SIDES; s++) {
        const p = grid[j][s], n = [g.x - p[0], g.y + g.r * 0.62 - p[1], g.z - p[2]], l = Math.hypot(...n) || 1;
        const floorV = p[1] < g.y + 0.05, col = floorV ? lin(96, 82, 66) : lin(104, 96, 90);
        col[3] = g.s > 1.5 ? 0.5 : 0;
        B.vert(p, [n[0] / l, floorV ? 1 : n[1] / l, n[2] / l], [0, 0], col);
      }
    });
    const W = SIDES + 1;
    for (let j = 0; j < rings.length - 1; j++) for (let s = 0; s < SIDES; s++) { const a = start + j * W + s; B.i.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
    // mouth boulders
    const m = c.pts[0], n = c.pts[1], l = Math.hypot(n.x - m.x, n.z - m.z), fx = (n.x - m.x) / l, fz = (n.z - m.z) / l;
    for (let k = 0; k < 11; k++) {
      const a = (k / 10) * Math.PI, side = Math.cos(a) * 3.9, up = Math.sin(a) * 4.4, along = 4.2 + rn() * 0.9;
      const px = m.x + fx * along + fz * side, pz = m.z + fz * along - fx * side, py = lerp(m.y, n.y, along / l) + up - (up < 0.5 ? 0.3 : 0);
      B.rock(px, py, pz, 1.2 + rn() * 0.7, 1.0 + rn() * 0.6, 1.2 + rn() * 0.7, [STONE[0] * 0.55, STONE[1] * 0.55, STONE[2] * 0.56, STONE[3]], c.poi.seed + k, 1, 0.3);
    }
    // crystals, glowing fungi and stalagmites
    const lights = [];
    for (let k = 0; k < 34; k++) {
      const g = rings[Math.min(rings.length - 3, 12 + ((rn() * (rings.length - 13)) | 0))], l2 = Math.hypot(g.dx, g.dz), side = (rn() < 0.5 ? -1 : 1) * g.r * (0.62 + rn() * 0.28);
      const px = g.x + g.dz / l2 * side, pz = g.z - g.dx / l2 * side, kind = rn();
      if (kind < 0.3) for (let q = 0; q < 4; q++) { const h = 0.3 + rn() * 0.9, tx = (rn() - 0.5) * 0.5, tz = (rn() - 0.5) * 0.5; B.tube([[px + tx * 0.4, g.y, pz + tz * 0.4], [px + tx, g.y + h, pz + tz], [px + tx * 1.2, g.y + h * 1.25, pz + tz * 1.2]], [0.11, 0.09, 0.005], 5, () => CRYSTAL); }
      else if (kind < 0.55) for (let q = 0; q < 5; q++) { const ox = px + rn() - 0.5, oz = pz + rn() - 0.5, h = 0.12 + rn() * 0.2; B.tube([[ox, g.y, oz], [ox, g.y + h, oz]], [0.025, 0.02], 4, () => lin(180, 180, 160, 0.5)); B.tube([[ox, g.y + h, oz], [ox, g.y + h + 0.07, oz]], [0.1, 0.01], 6, () => SHROOM); }
      else B.tube([[px, g.y - 0.1, pz], [px, g.y + 0.4 + rn() * 1.3, pz]], [0.3 + rn() * 0.2, 0.03], 6, () => lin(112, 104, 96, 0.5));
    }
    for (const i of [3, 5]) lights.push({ x: c.pts[i].x, y: c.pts[i].y + 2, z: c.pts[i].z, r: 13, color: [0.25, 0.8, 1.1], always: true });
    lights.push({ x: c.pts[6].x + 2, y: c.pts[6].y + 3, z: c.pts[6].z, r: 20, color: [0.5, 1.2, 1.4], always: true });
    return lights;
  }

  // ---------- surface landmarks ----------
  function build(poi) {
    const B = new Builder(), rn = rng(poi.seed), ox = poi.x, oz = poi.z, oy = groundHeight(ox, oz);
    const cr = Math.cos(poi.rot), sr = Math.sin(poi.rot);
    const W = (x, z) => [ox + x * cr + z * sr, oz - x * sr + z * cr];
    const gy = (x, z) => { const [wx, wz] = W(x, z); return groundHeight(wx, wz) - oy; };
    const colliders = [], lights = [], fires = [], loose = [];
    const solid = (x, z, hx, hz, y0, y1, rot = 0) => { const [wx, wz] = W(x, z); colliders.push({ box: true, x: wx, z: wz, hx, hz, rot: poi.rot + rot, y0: oy + y0, y1: oy + y1 }); };
    const post = (x, z, r, y0, y1) => { const [wx, wz] = W(x, z); colliders.push({ x: wx, z: wz, r, y0: oy + y0, y1: oy + y1 }); };
    // box that is both drawn and solid
    const block = (x, y, z, sx, sy, sz, col, rot = 0) => { B.box(x, y, z, sx, sy, sz, col, rot); solid(x, z, sx / 2, sz / 2, y - sy / 2, y + sy / 2, rot); };
    const light = (x, y, z, r, color, always) => { const [wx, wz] = W(x, z); lights.push({ x: wx, y: oy + y, z: wz, r, color, always }); };
    const crate = (x, z, barrel) => { const [wx, wz] = W(x, z); loose.push({ x: wx, z: wz, barrel }); };

    function campfire(x, z) {
      const y = gy(x, z);
      for (let k = 0; k < 9; k++) { const a = k * 0.7; B.rock(x + Math.cos(a) * 0.65, y + 0.08, z + Math.sin(a) * 0.65, 0.2, 0.15, 0.2, STONE, k + 3, 0); }
      for (let k = 0; k < 4; k++) { const a = k * 1.57 + 0.4; B.tube([[x + Math.cos(a) * 0.5, y + 0.1, z + Math.sin(a) * 0.5], [x, y + 0.35, z]], [0.09, 0.07], 5, () => DARK); }
      const [wx, wz] = W(x, z); fires.push({ x: wx, y: oy + y + 0.25, z: wz });
      light(x, y + 1, z, 16, [2.4, 1.1, 0.35], true);
      post(x, z, 0.55, y - 1, y + 0.45);
    }
    const lamp = (x, z) => { const y = gy(x, z); B.tube([[x, y - 0.2, z], [x, y + 2.5, z]], [0.09, 0.07], 6, () => DARK); B.box(x, y + 2.68, z, 0.28, 0.34, 0.28, WINDOW); B.box(x, y + 2.92, z, 0.42, 0.1, 0.42, DARK); post(x, z, 0.12, y - 1, y + 3); light(x, y + 2.6, z, 13, [1.6, 0.95, 0.4], false); };
    const fence = (x0, z0, x1, z1) => { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.8)), a = Math.atan2(-(z1 - z0), x1 - x0); for (let k = 0; k <= n; k++) { const x = lerp(x0, x1, k / n), z = lerp(z0, z1, k / n), y = gy(x, z); B.box(x, y + 0.45, z, 0.14, 1.0, 0.14, OLDWOOD); if (k < n) { const x2 = lerp(x0, x1, (k + 0.5) / n), z2 = lerp(z0, z1, (k + 0.5) / n), y2 = gy(x2, z2); for (const h of [0.42, 0.74]) B.box(x2, y2 + h, z2, Math.hypot(x1 - x0, z1 - z0) / n, 0.09, 0.06, OLDWOOD, a); solid(x2, z2, Math.hypot(x1 - x0, z1 - z0) / n / 2, 0.08, y2 - 0.5, y2 + 0.9, a); } } };

    switch (poi.type) {
      case 'city': {
        // the city is dead level, so heights are measured straight from its ground
        buildStreets(B, poi.seed, { solid, post, light: (x, y, z, r, color) => light(x, y, z, r, color, false) });
        break;
      }
      case 'village': {
        const wy = gy(0, 0);
        for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.28; block(Math.cos(a) * 1.15, wy + 0.4, Math.sin(a) * 1.15, 0.55, 0.9, 0.3, STONE, -a + 1.57); }
        for (const s of [-1, 1]) B.box(s * 1.05, wy + 1.4, 0, 0.16, 2.2, 0.16, DARK);
        B.box(0, wy + 2.55, 0, 2.8, 0.14, 1.5, TILE);
        buildingsFor(poi).filter((b) => b.style !== 'fantasy').forEach((b, k) => {
          const a = b.face - Math.PI;
          if (k % 2 === 0) lamp(Math.sin(a + 0.4) * 10, Math.cos(a + 0.4) * 10);
          if (rn() < 0.6) { const x = b.lx * 0.55, z = b.lz * 0.55; crate(x + 2, z, rn() < 0.5); crate(x + 2.9, z + 0.4, rn() < 0.5); }
          if (k % 3 === 1) fence(Math.sin(a + 0.25) * 32, Math.cos(a + 0.25) * 32, Math.sin(a + 0.6) * 33, Math.cos(a + 0.6) * 33);
        });
        campfire(5, -6);
        break;
      }
      case 'cabin': {
        const y = gy(4.5, 0);
        for (let j = 0; j < 3; j++) for (let k = 0; k < 4 - j; k++) B.tube([[3.9, y + 0.18 + j * 0.3, -1 + k * 0.34 + j * 0.17], [5.1, y + 0.18 + j * 0.3, -1 + k * 0.34 + j * 0.17]], [0.17, 0.17], 7, () => WOOD, [0, 0, 1, 1], true);
        solid(4.5, -0.5, 0.65, 0.75, y - 0.2, y + 0.9);
        crate(4.6, 2.4, true); crate(-4.8, 1.5, false); fence(-7, -5, -7, 4); fence(-7, -5, 3, -6);
        break;
      }
      case 'camp': {
        campfire(0, 0);
        const y = gy(-3.2, 0), e = (x, h, z) => [x, y + h, z];
        B.face([e(-4.8, 0, -1.4), e(-4.8, 1.7, 0), e(-2.2, 1.7, 0), e(-2.2, 0, -1.4)], CANVAS);
        B.face([e(-2.2, 0, 1.4), e(-2.2, 1.7, 0), e(-4.8, 1.7, 0), e(-4.8, 0, 1.4)], CANVAS);
        B.tri(e(-4.8, 0, -1.4), e(-4.8, 0, 1.4), e(-4.8, 1.7, 0), lin(150, 112, 66));
        solid(-3.5, -1.0, 1.3, 0.35, y - 0.3, y + 1.2); solid(-3.5, 1.0, 1.3, 0.35, y - 0.3, y + 1.2);
        for (const [x, z, a] of [[2.1, 0, 1.57], [0, 2.1, 0]]) { const yy = gy(x, z); B.tube([[x - Math.cos(a) * 1.1, yy + 0.22, z + Math.sin(a) * 1.1], [x + Math.cos(a) * 1.1, yy + 0.22, z - Math.sin(a) * 1.1]], [0.23, 0.23], 8, () => OLDWOOD, [0, 0, 1, 1], true); solid(x, z, 1.1, 0.24, yy - 0.2, yy + 0.44, a); }
        crate(-1.5, -2.5, false);
        break;
      }
      case 'ruins': {
        const y = gy(0, 11);
        block(0, y + 0.2, 11, 3, 0.4, 2.4, STONE);
        B.rock(0, y + 1.2, 11, 0.35, 0.55, 0.35, [0.3, 0.9, 0.75, 1], 4, 1, 0.1); light(0, y + 1.6, 11, 12, [0.3, 1.1, 0.85], false);
        for (let k = 0; k < 14; k++) { const x = (rn() - 0.5) * 28, z = 9 + rn() * 8, s = 0.25 + rn() * 0.55; if (Math.abs(x) < 3) continue; B.rock(x, gy(x, z) + s * 0.4, z, s, s * 0.7, s, k % 3 ? STONE : MOSS, poi.seed + k, 1, 0.3); post(x, z, s * 0.8, gy(x, z) - 1, gy(x, z) + s); }
        break;
      }
      case 'circle': {
        for (let k = 0; k < 11; k++) { const a = (k / 11) * 6.28, x = Math.cos(a) * 9, z = Math.sin(a) * 9, y = gy(x, z), h = 2.2 + rn() * 1.8; B.rock(x, y + h * 0.42, z, 0.75, h * 0.6, 0.45, STONE, poi.seed + k, 2, 0.18); post(x, z, 0.65, y - 1, y + h); }
        const y = gy(0, 0); block(0, y + 0.35, 0, 2.6, 0.7, 1.5, MOSS);
        break;
      }
      case 'lighthouse': lamp(3.5, 8.5); break;
      case 'lookout': {
        const y = gy(3, 0);
        let h = y; for (let k = 0; k < 7; k++) { const s = 0.75 - k * 0.085; B.rock(3 + (rn() - 0.5) * 0.15, h + s * 0.35, (rn() - 0.5) * 0.15, s, s * 0.5, s, STONE, k + 9, 1); h += s * 0.62; }
        post(3, 0, 0.75, y - 1, h);
        const by = gy(-2, 1.5); block(-2, by + 0.45, 1.5, 2.2, 0.14, 0.6, WOOD); B.box(-2, by + 0.95, 1.2, 2.2, 0.5, 0.1, WOOD); for (const s of [-0.9, 0.9]) B.box(-2 + s, by + 0.2, 1.5, 0.14, 0.45, 0.5, DARK);
        const fy = gy(0, -3); B.tube([[0, fy, -3], [0, fy + 5, -3]], [0.09, 0.05], 6, () => OLDWOOD); B.face([[0, fy + 4.9, -3], [1.7, fy + 4.6, -3.1], [1.6, fy + 3.9, -3], [0, fy + 4.0, -3]], RED); post(0, -3, 0.15, fy - 1, fy + 5);
        break;
      }
      case 'arch': {
        const col = SAND, y = gy(0, 0), span = 8 + rn() * 4, rise = 9 + rn() * 5;
        for (let k = 0; k <= 18; k++) {
          const a = (k / 18) * Math.PI, x = Math.cos(a) * span, yy = Math.sin(a) * rise, g = Math.min(gy(x, 0), y);
          const s = 2.0 + Math.abs(Math.cos(a)) * 1.4;
          B.rock(x, g + yy - (yy < 1 ? 0.8 : 0), (rn() - 0.5), s, s * 0.9, s * 0.85, col, poi.seed + k, 2, 0.25);
          if (yy < 6) post(x, 0, s * 0.85, g + yy - 4, g + yy + s * 0.8);
        }
        break;
      }
      case 'spires': {
        for (let k = 0; k < 8; k++) {
          const x = (rn() - 0.5) * 30, z = (rn() - 0.5) * 30, H = 6 + rn() * 15; let y = gy(x, z) - 1, s = 1.6 + rn() * 1.6; const base = y;
          while (y < base + H) { B.rock(x + (rn() - 0.5) * 0.4, y + s * 0.55, z + (rn() - 0.5) * 0.4, s, s * 0.85, s, STONE, (rn() * 1e6) | 0, 2, 0.22); y += s * 1.05; s = Math.max(0.75, s * 0.88); }
          post(x, z, 2.1, base - 1, y);
        }
        break;
      }
      case 'wreck': {
        const y = gy(0, 0) - 0.4;
        B.box(0, y + 0.3, 0, 0.5, 0.5, 15, DARK, 0, 0.08);
        for (let k = -6; k <= 6; k++) {
          const w = 3.1 * Math.sqrt(Math.max(0.1, 1 - (k / 7) ** 2)), z = k * 1.15;
          for (const s of [-1, 1]) {
            if (rn() < 0.16) continue;
            B.tube([[s * 0.3, y + 0.35, z], [s * w * 0.85, y + 1.1, z], [s * w, y + 2.2 + rn(), z]], [0.17, 0.14, 0.09], 6, () => OLDWOOD);
            if (rn() < 0.55) B.box(s * w * 0.93, y + 1.3, z + 0.55, 0.16, 0.9 + rn() * 0.5, 1.15, WOOD, 0, -s * 0.35);
            solid(s * w * 0.9, z, 0.25, 0.55, y, y + 2);
          }
        }
        B.tube([[0, y + 0.3, 1], [1.8, y + 7, 1.6]], [0.3, 0.17], 8, () => DARK, [0, 0, 1, 1], true); post(0.3, 1.1, 0.4, y, y + 5);
        crate(4, 3, true); crate(4.6, -2, false); crate(-4.3, 5, true);
        break;
      }
      case 'vehicle': {
        const y = gy(0, 0), body = rn() < 0.5 ? RUST : lin(86, 110, 108);
        block(0, y + 0.78, -0.9, 1.9, 0.42, 2.7, body);
        for (const s of [-0.9, 0.9]) block(s, y + 1.2, -0.9, 0.1, 0.55, 2.7, body);
        B.box(0, y + 1.2, -2.2, 1.9, 0.55, 0.1, RUST);
        block(0, y + 1.2, 1.05, 1.9, 1.1, 1.3, body); B.box(0, y + 2.0, 0.95, 1.8, 0.55, 1.1, GLASS); B.box(0, y + 2.34, 0.95, 1.95, 0.16, 1.3, body);
        for (const x of [-0.9, 0.9]) for (const z of [0.44, 1.48]) B.box(x, y + 2.0, z, 0.09, 0.6, 0.09, body);
        block(0, y + 0.95, 2.2, 1.7, 0.7, 1.05, RUST); B.box(0, y + 0.92, 2.76, 1.2, 0.45, 0.08, METAL);
        for (const x of [-1.02, 1.02]) for (const z of [-1.7, 2.0]) { B.tube([[x - 0.16, y + 0.42, z], [x + 0.16, y + 0.42, z]], [0.47, 0.47], 14, () => lin(34, 32, 30), [0, 0, 1, 1], true); B.tube([[x - 0.18, y + 0.42, z], [x + 0.18, y + 0.42, z]], [0.19, 0.19], 10, () => RUST, [0, 0, 1, 1], true); }
        crate(2.4, -2.4, false);
        break;
      }
    }
    return { B, colliders, lights, fires, loose, origin: [ox, oy, oz], rot: poi.rot, world: false };
  }

  // ---------- buildings from the generator ----------
  const atlas = (() => {
    const N = TEXTURE_SIZE, data = new Uint8Array(N * N * 64).fill(255);
    TEXTURE_NAMES.forEach((name, k) => {
      const px = texturePixels(name), ox = (k % 4) * N, oy = ((k / 4) | 0) * N;
      for (let y = 0; y < N; y++) data.set(px.subarray(y * N * 4, (y + 1) * N * 4), ((oy + y) * N * 4 + ox) * 4);
    });
    const t = RawTexture.CreateRGBATexture(data, N * 4, N * 4, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.anisotropicFilteringLevel = 4;
    return t;
  })();
  const buildAttrs = ['position', 'normal', 'color', 'uv', 'uv2'];
  const buildMat = R.material('building', S.buildVS, S.buildFS, { attributes: buildAttrs, samplers: ['uTex'], cull: false });
  const paneMat = R.material('buildingGlass', S.buildVS, S.buildFS, { attributes: buildAttrs, samplers: ['uTex'], cull: false, blend: true });
  buildMat.setTexture('uTex', atlas); paneMat.setTexture('uTex', atlas);

  function meshOf(name, a, material, x, y, z, rot) {
    if (!a.i.length) return null;
    const m = new Mesh(name, scene), vd = new VertexData();
    vd.positions = a.p; vd.normals = a.n; vd.colors = a.c; vd.uvs = a.u; vd.uvs2 = a.u2; vd.indices = a.i;
    vd.applyToMesh(m);
    m.position.set(x, y, z); m.rotation.y = rot; m.computeWorldMatrix(true); m.freezeWorldMatrix();
    m.material = material; m.isPickable = false;
    return m;
  }

  function requestBuildings(data) {
    data.buildings = []; data.meshes = []; data.waiting = new Set();
    for (const spec of buildingsFor(data.poi)) {
      const cr = Math.cos(spec.rot), sr = Math.sin(spec.rot);
      let low = groundHeight(spec.x, spec.z);
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const lx = px * spec.w / 2, lz = pz * spec.d / 2;
        low = Math.min(low, groundHeight(spec.x + lx * cr + lz * sr, spec.z - lx * sr + lz * cr));
      }
      data.waiting.add(spec);
      // a whole downtown is only affordable with plain walls, except on the strongest settings
      const level = spec.city && R.q.grassR < 50 ? 'low' : R.q.buildingDetail || 'medium';
      const dist = spec.city ? Math.hypot(spec.x - at.x, spec.z - at.z) : data.dist;
      pool.run({ type: 'building', spec: { ...spec, level } }, -2500 + dist, () => data.dead).then((r) => {
        data.waiting.delete(spec);
        if (!r || data.dead) return;
        const y = low - 0.03;
        const body = meshOf('building', r.solid, buildMat, spec.x, y, spec.z, spec.rot), pane = meshOf('panes', r.glass, paneMat, spec.x, y, spec.z, spec.rot);
        if (body) { R.addCaster(body, depth); data.meshes.push(body); }
        if (pane) { pane.alphaIndex = 2; data.meshes.push(pane); }
        data.buildings.push({ x: spec.x, y, z: spec.z, cr, sr, top: r.height, radius: r.radius, solids: r.solids, doors: r.doors, stair: r.stair, floor: r.floor, spec });
        if (spec.lit) data.lights.push({ x: spec.x, y: y + r.floor + 2.4, z: spec.z, r: 11, color: [1.3, 0.75, 0.32], always: false });
        if (spec.beacon) data.lights.push({ x: spec.x, y: y + spec.beacon, z: spec.z, r: 90, color: [4, 3.2, 1.8], always: false });
      }).catch((e) => { data.waiting.delete(spec); console.error('Building failed: ' + e.message); });
    }
  }

  const live = new Map();
  const BUILDABLE = new Set(['village', 'cabin', 'camp', 'ruins', 'circle', 'lighthouse', 'lookout', 'arch', 'spires', 'wreck', 'vehicle', 'cave', 'city']);
  const list = world.pois.filter(p => BUILDABLE.has(p.type));
  function instantiate(poi) {
    let data;
    if (poi.type === 'cave') {
      const c = caves.find(c => c.poi === poi), B = new Builder();
      data = { B, colliders: [], lights: buildCave(c, B), fires: [], loose: [], origin: null };
    } else data = build(poi);
    const mesh = data.B.i.length ? data.B.mesh(poi.type, scene) : new Mesh(poi.type, scene);
    if (data.origin) { mesh.position.set(...data.origin); mesh.rotation.y = data.rot; }
    mesh.computeWorldMatrix(true); mesh.freezeWorldMatrix(); mesh.material = mat;
    if (poi.type !== 'cave' && mesh.getTotalVertices()) R.addCaster(mesh, depth);
    data.mesh = mesh; data.B = null; data.poi = poi;
    data.dist = Math.hypot(poi.x - at.x, poi.z - at.z);
    requestBuildings(data);
    // how far from its centre a site can matter to someone walking about
    data.reach = poi.type === 'city' ? CITY_HALF + 40 : 70;
    if (poi.type === 'city') data.meshes.push(cityGround(poi));
    return data;
  }

  // the city's ground sheet
  const cityMat = R.material('cityGround', S.cityVS, S.cityFS, { attributes: ['position'], uniforms: ['uGrid'], samplers: ['uDetail'], cull: false });
  function cityGround(poi) {
    const m = new Mesh('cityGround', scene), vd = new VertexData(), h = CITY_HALF, y = groundHeight(poi.x, poi.z);
    vd.positions = [poi.x - h, y, poi.z - h, poi.x + h, y, poi.z - h, poi.x + h, y, poi.z + h, poi.x - h, y, poi.z + h];
    vd.indices = [0, 1, 2, 0, 2, 3]; vd.applyToMesh(m);
    m.material = cityMat; m.isPickable = false; m.freezeWorldMatrix();
    cityMat.setVector4('uGrid', new Vector4(poi.x, poi.z, GRID0, h));
    terrain.material.setVector4('uCity', new Vector4(poi.x, poi.z, h - 0.05, 0));
    return m;
  }

  let currentCave = null;
  const at = { x: 0, z: 0 };
  return {
    material: mat, depthMaterial: depth, caves, caveAt,
    update(x, z, onSpawn, onRemove) {
      let built = false;
      at.x = x; at.z = z;
      for (const p of list) {
        const d = Math.hypot(p.x - x, p.z - z), has = live.get(p), range = p.type === 'city' ? 1900 : 800;   // a skyline shows from afar
        if (!has && d < range && !built) { const s = instantiate(p); live.set(p, s); onSpawn(s); built = true; }
        else if (has && d > range + 200) { if (p.type === 'city') terrain.material.setVector4('uCity', new Vector4(0, 0, 0, 0)); has.dead = true; has.mesh.dispose(); for (const m of has.meshes) m.dispose(); live.delete(p); onRemove(has); }
      }
      // tell the terrain shader where the nearest cave mouth is
      let best = null, bd = 160;
      for (const c of caves) { const d = Math.hypot(c.cx - x, c.cz - z); if (d < bd) { bd = d; best = c; } }
      if (best !== currentCave) {
        currentCave = best;
        if (best) {
          terrain.material.setArray4('uCave', best.pts.flatMap(p => [p.x, p.y + p.r * 0.62, p.z, p.r * 0.98]));
          terrain.material.setVector4('uCaveBound', new Vector4(best.cx, best.pts[3].y, best.cz, 55));
        } else terrain.material.setVector4('uCaveBound', new Vector4(0, 0, 0, 0));
      }
    },
    buildingsNear(x, z, out) {
      for (const s of live.values()) {
        if (Math.abs(s.poi.x - x) > s.reach || Math.abs(s.poi.z - z) > s.reach) continue;
        for (const b of s.buildings) if (Math.abs(b.x - x) < b.radius + 10 && Math.abs(b.z - z) < b.radius + 10) out.push(b);
      }
    },
    /** false while a nearby site is still being generated */
    settled(x, z) { for (const s of live.values()) for (const b of s.waiting) if (Math.hypot(b.x - x, b.z - z) < 70) return false; return true; },
    live,
    colliders(x, z, out) {
      for (const s of live.values()) {
        if (Math.abs(s.poi.x - x) > s.reach || Math.abs(s.poi.z - z) > s.reach) continue;
        for (const c of s.colliders) if (Math.abs(c.x - x) < 14 && Math.abs(c.z - z) < 14) out.push(c);
      }
    },
    lightsAndFires(lights, fires) { for (const s of live.values()) { lights.push(...s.lights); fires.push(...s.fires); } },
  };
}
