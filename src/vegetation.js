// Streaming vegetation with three levels of detail, GPU grass and the trample map.
import { Mesh, VertexData, VertexBuffer, RawTexture, Texture, Vector3, Vector4 } from './bjs.js';
import * as S from './shaders.js';
import { Builder, instanced, makePlant, impostorAtlas } from './models.js';
import { V, VEG_CELL } from './mesher.js';
import { rng } from './util.js';
import { HALF } from './gen.js';

const STIFF = [0.8, 1.35, 0.55, 0.5, 1.5, 0.0, 0.5, 1.2, 1.0, 0, 0, 2.2];
const TREE_KINDS = [V.OAK, V.BIRCH, V.PINE, V.JUNGLE, V.PALM, V.CACTUS, V.DEAD];
const TRUNK_R = [0.45, 0.24, 0.34, 0.65, 0.3, 0.38, 0.3];

export function createVegetation(R, pool) {
  const { scene } = R;
  const attrs = ['position', 'normal', 'uv', 'color', 'iPos', 'iRot'];
  const vegMat = R.material('veg', S.vegVS, S.vegFS, { attributes: attrs, samplers: ['uAtlas'], cull: false });
  const vegDepth = R.material('vegDepth', S.vegVS, S.vegDepthFS, { attributes: attrs, samplers: ['uAtlas'], defines: ['DEPTH'], cull: false, depth: true });
  const rockMat = R.material('rockInst', S.propVS, S.propFS, { attributes: ['position', 'normal', 'color', 'iPos', 'iRot'], samplers: ['uDetail'], defines: ['INST'], cull: false });
  const rockDepth = R.material('rockDepth', S.propVS, S.depthFS, { attributes: ['position', 'normal', 'color', 'iPos', 'iRot'], defines: ['INST', 'DEPTH'], cull: false, depth: true });

  const full = {}, mid = {};
  const CAP_FULL = [420, 420, 420, 420, 260, 200, 200, 700, 1500, 900, 400, 900];
  const impModels = [];
  for (let k = 0; k < V.COUNT; k++) {
    if (k === V.ROCK || k === V.BOULDER) {
      const col = [0.19, 0.17, 0.15, 0];
      const hi = new Builder(); hi.rock(0, 0.55, 0, 1.0, 0.75, 0.9, col, 11 + k, k === V.BOULDER ? 3 : 1);
      const lo = new Builder(); lo.rock(0, 0.55, 0, 1.0, 0.75, 0.9, col, 11 + k, 0);
      full[k] = instanced(hi.mesh('rock' + k, scene), CAP_FULL[k]); mid[k] = instanced(lo.mesh('rockLo' + k, scene), 900);
      for (const set of [full[k], mid[k]]) set.mesh.material = rockMat;
      R.addCaster(full[k].mesh, rockDepth);
      continue;
    }
    const tree = k <= V.DEAD, hi = makePlant(k, 0, 1);
    full[k] = instanced(hi.mesh('veg' + k, scene), CAP_FULL[k]); full[k].mesh.material = vegMat;
    if (tree || k === V.BUSH) R.addCaster(full[k].mesh, vegDepth);
    if (tree) { mid[k] = instanced(makePlant(k, 1, 1).mesh('vegLo' + k, scene), 2600); mid[k].mesh.material = vegMat; impModels[k] = hi; }
  }
  impModels.push(new Builder());
  const imp = impostorAtlas(scene, impModels);
  const impMat = R.material('impostor', S.impostorVS, S.impostorFS, { attributes: ['position', 'uv', 'iPos', 'iRot'], samplers: ['uImp'], cull: false });
  impMat.setTexture('uImp', imp.tex);
  const quad = new Mesh('imp', scene); { const vd = new VertexData(); vd.positions = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]; vd.uvs = [0, 0, 1, 0, 1, 1, 0, 1]; vd.indices = [0, 1, 2, 0, 2, 3]; vd.applyToMesh(quad); }
  quad.material = impMat; quad.isPickable = false;
  const impSet = instanced(quad, 60000);

  // ---------- grass ----------
  const grassMat = R.material('grass', S.grassVS, S.grassFS, { attributes: ['position', 'uv', 'iPos'], uniforms: ['uRadius', 'uSpacing', 'uGroundInfo', 'uTrampleInfo'], samplers: ['uGround', 'uTrample'], cull: false });
  const GRES = 160, GSTEP = 1.0;
  const groundData = new Float32Array(GRES * GRES * 4);
  const groundTex = RawTexture.CreateRGBATexture(groundData, GRES, GRES, scene, false, false, Texture.NEAREST_SAMPLINGMODE, 1);
  groundTex.wrapU = groundTex.wrapV = Texture.CLAMP_ADDRESSMODE;
  grassMat.setTexture('uGround', groundTex);
  const TRES = 128, TSPAN = 32, trample = new Uint8Array(TRES * TRES * 4), trampleNext = new Uint8Array(TRES * TRES * 4);
  for (let i = 0; i < trample.length; i += 4) trample.set([128, 128, 0, 255], i);
  const trampleTex = RawTexture.CreateRGBATexture(trample, TRES, TRES, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  trampleTex.wrapU = trampleTex.wrapV = Texture.CLAMP_ADDRESSMODE;
  grassMat.setTexture('uTrample', trampleTex);
  let tx0 = -TSPAN / 2, tz0 = -TSPAN / 2, trampleClock = 0;

  let grass = null;
  function buildGrass() {
    if (grass) grass.dispose();
    const B = new Builder(), Rn = rng(5), pos = [], uv = [], idx = [];
    const BLADES = 8, SEG = 3;
    for (let b = 0; b < BLADES; b++) {
      const a = Rn() * 6.28, r = Math.sqrt(Rn()) * 0.36, ox = Math.cos(a) * r, oz = Math.sin(a) * r, face = Rn() * 3.14, fx = Math.cos(face), fz = Math.sin(face), hs = 0.65 + Rn() * 0.45, lean = (Rn() - 0.5) * 0.28, s = pos.length / 3;
      for (let k = 0; k <= SEG; k++) {
        const h = k / SEG, w = 0.027 * (1 - h * h * 0.92), l = lean * h * h;
        for (const side of [-1, 1]) { pos.push(ox + fx * w * side - fz * l, h * hs, oz + fz * w * side + fx * l); uv.push(h, b / BLADES); }
      }
      for (let k = 0; k < SEG; k++) { const v = s + k * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
    grass = new Mesh('grass', scene);
    const vd = new VertexData(); vd.positions = pos; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(grass);
    // the Grass setting thickens the field and, a little, pushes its edge out (70 m is as far as the ground map reaches)
    const amount = R.q.grassScale || 1, radius = Math.min(70, R.q.grassR * Math.max(1, amount) ** 0.15);
    const side = Math.round(Math.sqrt(R.q.grass * amount) * (radius / R.q.grassR)), spacing = (radius * 2) / side, data = new Float32Array(side * side * 4);
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) data.set([i, j, Rn(), Rn()], (j * side + i) * 4);
    grass.setVerticesBuffer(new VertexBuffer(R.engine, data, 'iPos', false, false, 4, true));
    grass.forcedInstanceCount = side * side; grass.alwaysSelectAsActiveMesh = true; grass.doNotSyncBoundingInfo = true;
    grass.material = grassMat; grass.isPickable = false;
    grassMat.setFloat('uRadius', radius); grassMat.setFloat('uSpacing', spacing);
  }
  buildGrass();

  let groundAt = null, groundBusy = false;
  function updateGround(x, z) {
    if (groundBusy || (groundAt && Math.hypot(x - groundAt.x, z - groundAt.z) < 10)) return;
    groundBusy = true;
    const x0 = Math.round(x - (GRES * GSTEP) / 2), z0 = Math.round(z - (GRES * GSTEP) / 2);
    pool.run({ type: 'ground', x0, z0, res: GRES, step: GSTEP }, -500).then(r => {
      groundBusy = false; if (!r) return;
      groundData.set(r.data); groundTex.update(groundData); groundAt = { x, z };
      grassMat.setVector4('uGroundInfo', new Vector4(r.x0, r.z0, 1 / (GRES * GSTEP), GRES));
    }).catch(() => { groundBusy = false; });
  }
  grassMat.setVector4('uGroundInfo', new Vector4(1e7, 1e7, 1, GRES));

  function updateTrample(dt, px, pz, stamps) {
    trampleClock += dt;
    if (trampleClock < 0.05) { for (const s of stamps) pending.push(s); return; }
    const cell = TSPAN / TRES;
    const nx0 = Math.round((px - TSPAN / 2) / cell) * cell, nz0 = Math.round((pz - TSPAN / 2) / cell) * cell;
    const sx = Math.round((nx0 - tx0) / cell), sz = Math.round((nz0 - tz0) / cell);
    const decay = Math.max(1, Math.round(trampleClock * 28)); // recovers over about nine seconds
    for (let j = 0; j < TRES; j++) for (let i = 0; i < TRES; i++) {
      const si = i + sx, sj = j + sz, o = (j * TRES + i) * 4;
      if (si >= 0 && sj >= 0 && si < TRES && sj < TRES) { const k = (sj * TRES + si) * 4; trampleNext[o] = trample[k]; trampleNext[o + 1] = trample[k + 1]; trampleNext[o + 2] = Math.max(0, trample[k + 2] - decay); }
      else { trampleNext[o] = 128; trampleNext[o + 1] = 128; trampleNext[o + 2] = 0; }
      trampleNext[o + 3] = 255;
    }
    trample.set(trampleNext); tx0 = nx0; tz0 = nz0;
    for (const s of stamps) pending.push(s);
    for (const [x, z, r, strength] of pending) {
      const ci = (x - tx0) / cell, cj = (z - tz0) / cell, cr = r / cell;
      for (let j = Math.max(0, Math.floor(cj - cr)); j <= Math.min(TRES - 1, Math.ceil(cj + cr)); j++) for (let i = Math.max(0, Math.floor(ci - cr)); i <= Math.min(TRES - 1, Math.ceil(ci + cr)); i++) {
        const dx = i - ci, dz = j - cj, d = Math.hypot(dx, dz); if (d > cr) continue;
        const o = (j * TRES + i) * 4, a = Math.min(255, strength * 255 * (1 - d / cr * 0.5));
        if (a > trample[o + 2]) { trample[o] = 128 + (dx / (d || 1)) * 120; trample[o + 1] = 128 + (dz / (d || 1)) * 120; trample[o + 2] = a; }
      }
    }
    pending.length = 0; trampleClock = 0;
    trampleTex.update(trample);
    grassMat.setVector3('uTrampleInfo', new Vector3(tx0, tz0, 1 / TSPAN));
  }
  const pending = [];

  // ---------- cells ----------
  const cells = new Map();
  let dirty = true, lastX = 1e9, lastZ = 1e9, lastYaw = 1e9, clock = 0, tick = 0;
  const key = (i, j) => (i + 512) * 1024 + (j + 512);
  function stream(x, z) {
    tick++;
    const far = R.q.far, r = Math.ceil(far / VEG_CELL), ci = Math.floor(x / VEG_CELL), cj = Math.floor(z / VEG_CELL);
    const want = [];
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      const d = Math.hypot((i + 0.5) * VEG_CELL - x, (j + 0.5) * VEG_CELL - z);
      if (d > far + 45 || Math.abs((i + 0.5) * VEG_CELL) > HALF || Math.abs((j + 0.5) * VEG_CELL) > HALF) continue;
      const k = key(i, j), c = cells.get(k), small = d < R.q.small + 60;
      if (c) c.used = tick;
      if (!c || (small && !c.small && !c.loading)) want.push([d, i, j, k, small]);
    }
    want.sort((a, b) => a[0] - b[0]);
    let inFlight = 0; for (const c of cells.values()) if (c.loading) inFlight++;
    for (const [d, i, j, k, small] of want) {
      if (inFlight >= 8) break; inFlight++;
      const c = cells.get(k) || { i, j, lists: null, small: false, loading: false, used: tick };
      c.loading = true; cells.set(k, c);
      pool.run({ type: 'veg', cx: i, cz: j, small }, d, () => tick - c.used > 30).then(res => {
        c.loading = false;
        if (!res) { if (!c.lists) cells.delete(k); return; }
        c.lists = res.lists; c.small = small; dirty = true;
      });
    }
    for (const [k, c] of cells) if (!c.loading && tick - c.used > 40) { cells.delete(k); dirty = true; }
  }

  function rebuild(cx, cz, fx, fz, cosHalf) {
    for (const k in full) full[k].begin();
    for (const k in mid) mid[k].begin();
    impSet.begin();
    const q = R.q, near2 = q.near ** 2, mid2 = q.mid ** 2, far2 = q.far ** 2, small2 = q.small ** 2;
    const ordered = [...cells.values()].filter(c => c.lists).map(c => [Math.hypot((c.i + 0.5) * VEG_CELL - cx, (c.j + 0.5) * VEG_CELL - cz), c]).sort((a, b) => a[0] - b[0]);
    for (const [cd, c] of ordered) {
      const ccx = (c.i + 0.5) * VEG_CELL - cx, ccz = (c.j + 0.5) * VEG_CELL - cz;
      const behind = cd > 110 && (ccx * fx + ccz * fz) / cd < cosHalf;
      if (behind) continue;
      for (let kind = 0; kind < V.COUNT; kind++) {
        const L = c.lists[kind];
        for (let o = 0; o < L.length; o += 6) {
          const x = L[o], z = L[o + 2], dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
          let set = null;
          if (kind <= V.DEAD) {
            if (d2 < near2) set = full[kind];
            else if (d2 < mid2) set = mid[kind];
            else if (d2 < far2 && impSet.n < impSet.capacity) {
              // thin the farthest trees so dense forest stays cheap
              if (d2 > far2 * 0.36 && (o / 6) % 2) continue;
              const inf = imp.info[kind], n = impSet.n++ * 4, s = L[o + 3], grow = d2 > far2 * 0.36 ? 1.3 : 1;
              impSet.a[n] = x; impSet.a[n + 1] = L[o + 1]; impSet.a[n + 2] = z; impSet.a[n + 3] = inf.h * s;
              impSet.b[n] = inf.w * s * grow; impSet.b[n + 1] = kind; impSet.b[n + 2] = L[o + 5]; impSet.b[n + 3] = 1;
              continue;
            }
          } else if (kind === V.BOULDER) set = d2 < near2 ? full[kind] : d2 < mid2 * 3 ? mid[kind] : null;
          else if (d2 < small2) set = kind === V.ROCK && d2 > near2 * 0.4 ? mid[kind] : full[kind];
          if (!set || set.n >= set.capacity) continue;
          if (d2 > 400 && (dx * fx + dz * fz) / Math.sqrt(d2) < cosHalf - 0.2 && d2 > 1600) continue;
          const n = set.n++ * 4, a = L[o + 4];
          set.a[n] = x; set.a[n + 1] = L[o + 1]; set.a[n + 2] = z; set.a[n + 3] = L[o + 3];
          set.b[n] = Math.sin(a); set.b[n + 1] = Math.cos(a); set.b[n + 2] = L[o + 5]; set.b[n + 3] = STIFF[kind];
        }
      }
    }
    for (const k in full) full[k].end();
    for (const k in mid) mid[k].end();
    impSet.end();
  }

  return {
    update(dt, player, camPos, yaw, fov, aspect, stamps) {
      clock += dt;
      stream(camPos.x, camPos.z);
      updateGround(camPos.x, camPos.z);
      updateTrample(dt, player.x, player.z, stamps);
      const turned = Math.abs(Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw)));
      if (clock > 0.12 && (dirty || turned > 0.22 || Math.hypot(camPos.x - lastX, camPos.z - lastZ) > 5)) {
        const half = Math.atan(Math.tan(fov / 2) * aspect) + 0.5;
        rebuild(camPos.x, camPos.z, Math.sin(yaw), Math.cos(yaw), Math.cos(Math.min(half, 3.1)));
        dirty = false; lastX = camPos.x; lastZ = camPos.z; lastYaw = yaw; clock = 0;
      }
    },
    // solid trunks and boulders near a point
    colliders(x, z, out) {
      const ci = Math.floor(x / VEG_CELL), cj = Math.floor(z / VEG_CELL);
      for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
        const c = cells.get(key(i, j)); if (!c || !c.lists) continue;
        for (const kind of [...TREE_KINDS, V.BOULDER, V.ROCK]) {
          const L = c.lists[kind];
          for (let o = 0; o < L.length; o += 6) {
            const dx = L[o] - x, dz = L[o + 2] - z; if (dx * dx + dz * dz > 100) continue;
            const s = L[o + 3];
            if (kind === V.ROCK) { if (s > 0.45) out.push({ x: L[o], z: L[o + 2], r: s * 0.8, y0: L[o + 1] - 1, y1: L[o + 1] + s * 1.15 }); }
            else if (kind === V.BOULDER) out.push({ x: L[o], z: L[o + 2], r: s * 0.92, y0: L[o + 1] - 2, y1: L[o + 1] + s * 1.2 });
            else out.push({ x: L[o], z: L[o + 2], r: TRUNK_R[kind] * s, y0: L[o + 1] - 1, y1: L[o + 1] + 7 * s, tree: kind });
          }
        }
      }
    },
    refresh() { dirty = true; },
    setGrass() { buildGrass(); },
    get grassClumps() { return grass.forcedInstanceCount; },
    setQuality() { buildGrass(); for (const c of cells.values()) c.used = tick; dirty = true; },
    get counts() { let n = 0; for (const k in full) n += full[k].n; for (const k in mid) n += mid[k].n; return n + impSet.n; },
  };
}
