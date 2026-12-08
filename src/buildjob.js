// Runs the building generator and turns its three.js output into plain arrays for the game.
// X is mirrored on the way out: the generator is right-handed (three.js), the game is left-handed.
import { generateBuilding, defaultConfig, applyStyle, applyPalette, sanitizeConfig } from './buildgen/index.js';
import { TEXTURE_NAMES } from './buildtex.js';

export function makeConfig(spec) {
  let c = applyStyle(defaultConfig(), spec.style);
  const o = spec.config;
  if (o.materials?.palette) c = applyPalette(c, o.materials.palette);
  for (const group of Object.keys(o)) c[group] = { ...c[group], ...o[group], ...(group === 'materials' ? { palette: o.materials.palette || c.materials.palette } : {}) };
  c.seed = spec.seed;
  c.interior = { mode: 'floors' };
  c.complexity = { level: spec.level || 'medium', budget: 0 };
  return sanitizeConfig(c);
}

const KIND = { glassLit: 1, glow: 2, interior: 3, floor: 3, glass: 4 };

function arrays() { return { p: [], n: [], c: [], u: [], u2: [], i: [] }; }
const typed = (a) => ({ p: new Float32Array(a.p), n: new Float32Array(a.n), c: new Float32Array(a.c), u: new Float32Array(a.u), u2: new Float32Array(a.u2), i: new Uint32Array(a.i) });

// convex solid -> outward planes, floor-plan hull and height range
function solidOf(geo, kind) {
  const p = geo.attributes.position.array, ix = geo.index.array, pts = [];
  for (let i = 0; i < p.length; i += 3) pts.push([-p[i], p[i + 1], p[i + 2]]);
  const mid = [0, 1, 2].map((k) => pts.reduce((s, q) => s + q[k], 0) / pts.length);
  const planes = [], seen = new Set();
  for (let t = 0; t < ix.length; t += 3) {
    const a = pts[ix[t]], b = pts[ix[t + 1]], c = pts[ix[t + 2]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-7) continue;
    n = n.map((x) => x / l);
    let d = n[0] * a[0] + n[1] * a[1] + n[2] * a[2];
    if (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] > d) { n = n.map((x) => -x); d = -d; }
    const key = [...n, d].map((x) => Math.round(x * 500)).join();
    if (!seen.has(key)) { seen.add(key); planes.push(n[0], n[1], n[2], d); }
  }
  // 2D convex hull of the floor plan, counter-clockwise
  const flat = pts.map((q) => [q[0], q[2]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; };
  const hull = [...half(flat), ...half([...flat].reverse())];
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), zs = pts.map((q) => q[2]);
  return { kind, planes, hull: hull.flat(), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), z0: Math.min(...zs), z1: Math.max(...zs) };
}

export function buildJob(spec) {
  const b = generateBuilding(makeConfig(spec));
  const solid = arrays(), glass = arrays();
  let radius = 0, height = 0;
  for (const mesh of b.group.children) {
    const g = mesh.geometry, m = mesh.material, slot = m.name;
    const out = slot === 'glass' || slot === 'glassLit' ? glass : solid;
    const kind = KIND[slot] || 0, cell = m.map ? TEXTURE_NAMES.indexOf(m.map.name) : -1;
    const tint = slot === 'glow' || slot === 'glassLit' ? m.emissive : m.color;
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, col = g.attributes.color;
    const base = out.p.length / 3;
    for (let i = 0; i < pos.count; i++) {
      const x = -pos.getX(i), y = pos.getY(i), z = pos.getZ(i), s = col ? col.getX(i) : 1;
      out.p.push(x, y, z); out.n.push(-nor.getX(i), nor.getY(i), nor.getZ(i));
      out.c.push(tint.r * s, tint.g * s, tint.b * s, 1);
      out.u.push(uv.getX(i), uv.getY(i)); out.u2.push(cell < 0 ? TEXTURE_NAMES.length : cell, kind);
      radius = Math.max(radius, Math.hypot(x, z)); height = Math.max(height, y);
    }
    for (const i of g.index.array) out.i.push(base + i);
  }
  const solids = b.collision().children.map((piece) => { const s = solidOf(piece.geometry, piece.userData.kind); piece.geometry.dispose(); return s; });

  // where the doors and stairs are (used for travel targets and for testing)
  const plan = b.plan;
  const doors = plan.doors.map(({ wall, door, level }) => {
    const u = (door.u0 + door.u1) / 2;
    return { x: -(wall.a[0] + wall.dir[0] * u), y: level.y, z: wall.a[1] + wall.dir[1] * u, nx: -wall.n[0], nz: wall.n[1] };
  });
  let stair = null;
  if (plan.stair) {
    const { at, run, width: W, length: L } = plan.stair, fw = 0.95;
    const P = (u, v, y) => { const [x, z] = at(u, v); return [-x, y, z]; };
    stair = plan.levels.slice(0, -1).map((lv, i) => {
      const y = lv.y, H = plan.levels[i + 1].y - lv.y;
      return [P(fw / 2, -0.6, y), P(fw / 2, 0.1, y), P(fw / 2, run + (L - run) / 2, y + H / 2), P(W - fw / 2, run + (L - run) / 2, y + H / 2), P(W - fw / 2, 0.1, y + H), P(W - fw / 2, -0.6, y + H)];
    });
  }
  const result = { solid: typed(solid), glass: typed(glass), solids, radius, height, floor: plan.ground.y, doors, stair, damaged: Boolean(plan.damage), warnings: b.warnings };
  b.dispose();
  return result;
}

export const transferables = (r) => [r.solid, r.glass].flatMap((a) => Object.values(a).map((t) => t.buffer));
