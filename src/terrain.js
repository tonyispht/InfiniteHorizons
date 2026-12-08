// Quadtree terrain streaming plus water (sea, lakes, river ribbons).
import { Mesh, VertexData, VertexBuffer, Vector3, Vector4 } from './bjs.js';
import * as S from './shaders.js';
import { SIZE, HALF } from './gen.js';

const MAX_LEVEL = 7, RES = 40;
export const LEAF_STEP = SIZE / (1 << MAX_LEVEL) / RES;

export function createTerrain(R, pool, world) {
  const { scene } = R;
  const mat = R.material('terrain', S.terrainVS, S.terrainFS, { attributes: ['position', 'normal', 'color', 'mat'], uniforms: ['uCave', 'uCaveBound', 'uCity'], samplers: ['uDetail'], cull: false });
  const depthMat = R.material('terrainDepth', S.terrainVS, S.depthFS, { attributes: ['position', 'normal', 'color', 'mat'], defines: ['DEPTH'], cull: false, depth: true });
  const water = R.material('water', S.waterVS, S.waterFS, { attributes: ['position', 'wd'], uniforms: ['uRipple'], samplers: ['uDetail'], blend: true, cull: false });
  mat.setArray4('uCave', new Array(32).fill(0)); mat.setVector4('uCaveBound', new Vector4(0, 0, 0, 0)); mat.setVector4('uCity', new Vector4(0, 0, 0, 0));

  function waterMesh(name, pos, wd, idx) {
    const m = new Mesh(name, scene);
    m.setVerticesData(VertexBuffer.PositionKind, pos); m.setVerticesData('wd', wd, false, 4); m.setIndices(idx);
    m.material = water; m.isPickable = false; m.alphaIndex = 1;
    return m;
  }

  const nodes = new Map();
  function node(level, ix, iz) {
    const key = level + ':' + ix + ':' + iz;
    let n = nodes.get(key);
    if (!n) { const size = SIZE / (1 << level); n = { key, level, ix, iz, size, x0: -HALF + ix * size, z0: -HALF + iz * size, mesh: null, water: null, loading: false, used: 0, shown: false }; nodes.set(key, n); }
    return n;
  }
  let frame = 0;
  function request(n, pri) {
    if (n.mesh || n.loading) return;
    n.loading = true;
    pool.run({ type: 'chunk', x0: n.x0, z0: n.z0, size: n.size, res: RES }, pri, () => frame - n.used > 90).then(r => {
      n.loading = false; if (!r) return;
      const m = new Mesh('t' + n.key, scene);
      m.setVerticesData(VertexBuffer.PositionKind, r.pos); m.setVerticesData(VertexBuffer.NormalKind, r.nor);
      m.setVerticesData(VertexBuffer.ColorKind, r.col, false, 4); m.setVerticesData('mat', r.mat, false, 4); m.setIndices(r.idx);
      m.material = mat; m.isPickable = false; m.freezeWorldMatrix(); m.setEnabled(false);
      n.mesh = m;
      if (n.level >= MAX_LEVEL - 2) R.addCaster(m, depthMat);
      if (r.wi.length) { n.water = waterMesh('w' + n.key, r.wp, r.wd, r.wi); n.water.freezeWorldMatrix(); n.water.setEnabled(false); }
    }).catch((err) => { n.loading = false; console.error('Terrain tile failed', err); });
  }
  function setShown(n, v) { if (n.shown === v || !n.mesh) return; n.shown = v; n.mesh.setEnabled(v); if (n.water) n.water.setEnabled(v); }

  const visible = new Set(), next = new Set();
  // request every level that is wanted at once; show the finest set that is complete
  function visit(n, cx, cz, show) {
    n.used = frame;
    const dx = Math.max(n.x0 - cx, 0, cx - n.x0 - n.size), dz = Math.max(n.z0 - cz, 0, cz - n.z0 - n.size), d = Math.hypot(dx, dz);
    if (n.level < MAX_LEVEL && d < n.size * R.q.split) {
      const kids = [0, 1, 2, 3].map(k => node(n.level + 1, n.ix * 2 + (k & 1), n.iz * 2 + (k >> 1)));
      let all = true;
      for (const k of kids) { k.used = frame; if (!k.mesh) { all = false; request(k, -3000 + n.level * 200 + Math.min(d * 0.1, 190)); } }
      for (const k of kids) visit(k, cx, cz, show && all);
      if (all) return;
    }
    if (!show) return;
    if (n.mesh) next.add(n); else request(n, -4000);
  }

  // river ribbons grouped into square regions
  const regions = new Map(), REGION = 768;
  for (const river of world.rivers) {
    for (let i = 0; i < river.length - 1; i++) {
      const key = Math.floor(river[i].x / REGION) + ':' + Math.floor(river[i].z / REGION);
      let g = regions.get(key); if (!g) regions.set(key, g = { cx: (Math.floor(river[i].x / REGION) + 0.5) * REGION, cz: (Math.floor(river[i].z / REGION) + 0.5) * REGION, segs: [], mesh: null });
      g.segs.push([river, i]);
    }
  }
  function buildRegion(g) {
    const pos = [], wd = [], idx = [];
    const dirAt = (r, i) => { const a = r[Math.max(i - 1, 0)], b = r[Math.min(i + 1, r.length - 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
    for (const [r, i] of g.segs) {
      const a = r[i], b = r[i + 1]; if (a.lake && b.lake) continue;
      const len = Math.hypot(b.x - a.x, b.z - a.z), drop = a.s - b.s, steps = Math.max(1, Math.ceil(len / 4));
      const da = dirAt(r, i), db = dirAt(r, i + 1), slope = drop / Math.max(len, 0.5), base = pos.length / 3;
      const foam = Math.min(1, Math.max(0, slope - 0.06) * 2.2), speed = 0.5 + Math.min(slope * 6, 3);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.s + (b.s - a.s) * t, w = a.w + (b.w - a.w) * t + 0.9;
        let dx = da[0] + (db[0] - da[0]) * t, dz = da[1] + (db[1] - da[1]) * t; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        for (let k = 0; k < 5; k++) {
          const o = (k / 4) * 2 - 1;
          pos.push(x - dz * o * w, y + 0.02, z + dx * o * w);
          wd.push((1 - o * o) * Math.min(w * 0.35, 2.8) + 0.12, dx * speed, dz * speed, foam);
        }
      }
      for (let s = 0; s < steps; s++) for (let k = 0; k < 4; k++) { const v = base + s * 5 + k; idx.push(v, v + 1, v + 5, v + 1, v + 6, v + 5); }
    }
    if (idx.length) { g.mesh = waterMesh('river', new Float32Array(pos), new Float32Array(wd), new Uint32Array(idx)); g.mesh.freezeWorldMatrix(); }
    else g.mesh = false;
  }

  // open sea beyond the world edge
  {
    const E = 16000, p = [], wd = [], idx = [];
    for (const [x0, z0, x1, z1] of [[-E, -E, E, -HALF], [-E, HALF, E, E], [-E, -HALF, -HALF, HALF], [HALF, -HALF, E, HALF]]) {
      const s = p.length / 3; p.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1); for (let k = 0; k < 4; k++) wd.push(40, 0, 0, 0); idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
    }
    waterMesh('ocean', new Float32Array(p), new Float32Array(wd), new Uint32Array(idx)).freezeWorldMatrix();
  }

  const ripples = new Float32Array(48); let rippleHead = 0;
  return {
    material: mat,
    addRipple(x, z, strength) { ripples.set([x, z, R.g.uTime, strength], rippleHead * 4); rippleHead = (rippleHead + 1) % 12; },
    update(x, z) {
      frame++;
      next.clear();
      visit(node(0, 0, 0), x, z, true);
      for (const n of visible) if (!next.has(n)) setShown(n, false);
      visible.clear();
      for (const n of next) { setShown(n, true); visible.add(n); }
      if (frame % 120 === 0) {
        for (const n of nodes.values()) if (n.level > 1 && !n.loading && frame - n.used > 600) { if (n.mesh) n.mesh.dispose(); if (n.water) n.water.dispose(); nodes.delete(n.key); }
      }
      let built = false;
      for (const g of regions.values()) {
        const d = Math.hypot(g.cx - x, g.cz - z);
        if (g.mesh === null && d < 2600 && !built) { buildRegion(g); built = true; }
        else if (g.mesh) { if (d > 3600) { g.mesh.dispose(); g.mesh = null; } }
      }
      water.setArray4('uRipple', Array.from(ripples));
    },
    // true once the ground right around the player is at full detail
    ready(x, z) { const n = nodes.get(MAX_LEVEL + ':' + Math.floor((x + HALF) / (SIZE / 128)) + ':' + Math.floor((z + HALF) / (SIZE / 128))); return !!(n && n.shown); },
    get count() { return visible.size; },
  };
}
