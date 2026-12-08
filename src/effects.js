// Particles, footprints, loose objects, birds and precipitation.
import { Mesh, VertexData, VertexBuffer, Vector3 } from './bjs.js';
import * as S from './shaders.js';
import { Builder, instanced } from './models.js';
import { rng, hash2, clamp, lerp } from './util.js';

export function createEffects(R, groundHeight, structures, paved = () => false) {
  const { scene, g } = R, rn = rng(77);

  // ---------- particles and decals share one shader ----------
  const fxMat = R.material('fx', S.fxVS, S.fxFS, { attributes: ['position', 'color', 'uv'], blend: true, cull: false });
  function quadBatch(name, n, order) {
    const mesh = new Mesh(name, scene), pos = new Float32Array(n * 12), col = new Float32Array(n * 16), uv = new Float32Array(n * 8), idx = [];
    for (let i = 0; i < n; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    mesh.setVerticesData(VertexBuffer.PositionKind, pos, true); mesh.setVerticesData(VertexBuffer.ColorKind, col, true, 4); mesh.setVerticesData(VertexBuffer.UVKind, uv, true); mesh.setIndices(idx);
    mesh.material = fxMat; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true; mesh.alphaIndex = order;
    return { mesh, pos, col, uv, n, upload() { mesh.updateVerticesData(VertexBuffer.PositionKind, pos); mesh.updateVerticesData(VertexBuffer.ColorKind, col); mesh.updateVerticesData(VertexBuffer.UVKind, uv); } };
  }
  const MAXP = 900, batch = quadBatch('particles', MAXP, 3), parts = [];
  const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  // kind: 0 lit puff, 1 glow, 2 leaf
  function emit(p) { if (parts.length < MAXP) parts.push({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, grow: 0, kind: 0, age: 0, sway: 0, ...p }); }
  function updateParticles(dt, cam, camRight, camUp) {
    const { pos, col, uv } = batch;
    let w = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]; p.age += dt; if (p.age >= p.life) continue;
      parts[w] = p;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt;
      p.x += (p.vx + (p.sway ? Math.sin(p.age * 2 + i) * p.sway + g.uWind.x * g.uWind.z * p.sway * 3 : 0)) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + (p.sway ? Math.cos(p.age * 1.7 + i) * p.sway + g.uWind.y * g.uWind.z * p.sway * 3 : 0)) * dt;
      const t = p.age / p.life, s = p.size * (1 + p.grow * t), a = p.color[3] * Math.min(1, p.age * 8) * (1 - t * t);
      const spin = p.kind === 2 ? p.age * 3 + i : 0, cs = Math.cos(spin), sn = Math.sin(spin);
      for (let c = 0; c < 4; c++) {
        const [cx, cy] = CORNERS[c], x = cx * cs - cy * sn, y = cx * sn + cy * cs, o = w * 12 + c * 3;
        pos[o] = p.x + (camRight.x * x + camUp.x * y) * s; pos[o + 1] = p.y + (camRight.y * x + camUp.y * y) * s; pos[o + 2] = p.z + (camRight.z * x + camUp.z * y) * s;
        col.set([p.color[0], p.color[1], p.color[2], a], w * 16 + c * 4);
        uv[w * 8 + c * 2] = cx + p.kind * 4; uv[w * 8 + c * 2 + 1] = cy;
      }
      w++;
    }
    parts.length = w;
    pos.fill(0, w * 12);
    batch.upload();
  }

  // ---------- footprints ----------
  const MAXF = 90, prints = quadBatch('footprints', MAXF, 0), printAge = new Array(MAXF).fill(1e9);
  let printHead = 0, side = 1, printsDirty = false, printClock = 0;
  function footprint(x, z, yaw, color) {
    side = -side;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx, cx = x + rx * 0.13 * side, cz = z + rz * 0.13 * side, i = printHead;
    CORNERS.forEach(([a, b], c) => {
      const px = cx + rx * a * 0.1 + fx * b * 0.17, pz = cz + rz * a * 0.1 + fz * b * 0.17;
      prints.pos.set([px, groundHeight(px, pz) + 0.035, pz], i * 12 + c * 3);
      prints.col.set(color, i * 16 + c * 4); prints.uv.set([a, b], i * 8 + c * 2);
    });
    printAge[i] = 0; printHead = (i + 1) % MAXF; printsDirty = true;
  }
  function updatePrints(dt) {
    printClock += dt;
    if (printClock > 1 || printsDirty) {
      for (let i = 0; i < MAXF; i++) { printAge[i] += printClock; if (printAge[i] > 45) for (let c = 0; c < 4; c++) prints.col[i * 16 + c * 4 + 3] *= 0.9; }
      prints.upload(); printClock = 0; printsDirty = false;
    }
  }

  // ---------- precipitation ----------
  const precipMat = R.material('precip', S.precipVS, S.precipFS, { attributes: ['position', 'iPos'], uniforms: ['uSnowMode', 'uAmount'], blend: true, cull: false });
  const precip = new Mesh('precip', scene);
  { const vd = new VertexData(); vd.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]; vd.indices = [0, 1, 2, 0, 2, 3]; vd.applyToMesh(precip); }
  const MAXR = 8000, drops = new Float32Array(MAXR * 4); for (let i = 0; i < drops.length; i++) drops[i] = rn();
  precip.setVerticesBuffer(new VertexBuffer(R.engine, drops, 'iPos', false, false, 4, true));
  precip.material = precipMat; precip.alwaysSelectAsActiveMesh = true; precip.doNotSyncBoundingInfo = true; precip.alphaIndex = 5; precip.setEnabled(false);

  // ---------- loose pebbles, crates and barrels ----------
  const rockMat = R.material('pebble', S.propVS, S.propFS, { attributes: ['position', 'normal', 'color', 'iPos', 'iRot'], samplers: ['uDetail'], defines: ['INST'], cull: false });
  const pb = new Builder(); pb.rock(0, 0, 0, 1, 0.7, 0.85, [0.21, 0.19, 0.17, 0], 3, 0);
  const pebbles = instanced(pb.mesh('pebbles', scene), 700); pebbles.mesh.material = rockMat;
  const cells = new Map(); const CELL = 8;
  function pebbleCell(i, j) {
    const list = [];
    const n = paved((i + 0.5) * CELL, (j + 0.5) * CELL) ? 0 : (hash2(i, j, 5) * 7) | 0;
    for (let k = 0; k < n; k++) {
      const x = (i + hash2(i, j, 10 + k)) * CELL, z = (j + hash2(i, j, 30 + k)) * CELL, r = 0.06 + hash2(i, j, 50 + k) ** 2 * 0.13;
      list.push({ x, z, y: groundHeight(x, z) + r * 0.45, r, vx: 0, vy: 0, vz: 0, a: hash2(i, j, 70 + k) * 6.28, awake: false });
    }
    return list;
  }
  const crates = [];
  const crateGeo = (barrel) => { const B = new Builder(), wood = [0.2, 0.11, 0.05, 0], band = [0.06, 0.06, 0.065, 0]; if (barrel) { B.tube([[0, -0.45, 0], [0, -0.2, 0], [0, 0.2, 0], [0, 0.45, 0]], [0.28, 0.36, 0.36, 0.28], 12, () => wood, [0, 0, 1, 1], true); for (const y of [-0.28, 0.28]) B.tube([[0, y - 0.03, 0], [0, y + 0.03, 0]], [0.362, 0.362], 12, () => band); } else { B.box(0, 0, 0, 0.7, 0.7, 0.7, wood); for (const y of [-0.33, 0.33]) B.box(0, y, 0, 0.74, 0.09, 0.74, band); } return B; };
  function spawnLoose(s) {
    s.crates = s.loose.map(l => {
      const m = crateGeo(l.barrel).mesh('loose', scene); m.material = structures().material; R.addCaster(m, structures().depthMaterial);
      const c = { m, x: l.x, z: l.z, y: groundHeight(l.x, l.z) + (l.barrel ? 0.45 : 0.35), h: l.barrel ? 0.45 : 0.35, r: 0.42, vx: 0, vz: 0, vy: 0, roll: 0, tipped: false, barrel: l.barrel };
      m.position.set(c.x, c.y, c.z); crates.push(c); return c;
    });
  }
  function removeLoose(s) { for (const c of s.crates || []) { c.m.dispose(); crates.splice(crates.indexOf(c), 1); } }

  function kick(o, player, vel, mass) {
    const dx = o.x - player.x, dz = o.z - player.z, d = Math.hypot(dx, dz), reach = o.r + 0.36;
    if (d >= reach || Math.abs(o.y - player.y - 0.4) > 1.1) return false;
    const nx = dx / (d || 1), nz = dz / (d || 1), along = Math.max(0, vel.x * nx + vel.z * nz);
    o.x = player.x + nx * reach; o.z = player.z + nz * reach;
    o.vx = nx * (along * 1.35 + 0.4) / mass; o.vz = nz * (along * 1.35 + 0.4) / mass;
    return along;
  }
  function integrate(o, r, dt, bounce) {
    o.vy -= 14 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
    const gh = groundHeight(o.x, o.z) + r;
    if (o.y <= gh) {
      const sx = (groundHeight(o.x + 0.3, o.z) - groundHeight(o.x - 0.3, o.z)) / 0.6, sz = (groundHeight(o.x, o.z + 0.3) - groundHeight(o.x, o.z - 0.3)) / 0.6;
      o.y = gh; o.vy = o.vy < -1.5 ? -o.vy * bounce : 0;
      const fr = Math.exp(-3.2 * dt); o.vx = o.vx * fr - sx * 5 * dt; o.vz = o.vz * fr - sz * 5 * dt;
    }
  }
  function updateLoose(dt, player, vel, onKick) {
    const ci = Math.floor(player.x / CELL), cj = Math.floor(player.z / CELL);
    pebbles.begin();
    for (let j = cj - 5; j <= cj + 5; j++) for (let i = ci - 5; i <= ci + 5; i++) {
      const key = i + ':' + j; let list = cells.get(key);
      if (!list) cells.set(key, list = pebbleCell(i, j));
      for (const p of list) {
        const hit = kick(p, player, vel, 0.55 + p.r * 3);
        if (hit !== false && hit > 0.5) { p.vy = 0.8 + hit * 0.28; p.awake = true; onKick(p.r); } else if (hit !== false) p.awake = true;
        if (p.awake) { integrate(p, p.r * 0.45, dt, 0.35); p.a += Math.hypot(p.vx, p.vz) * dt * 5; if (Math.hypot(p.vx, p.vz) < 0.08 && Math.abs(p.vy) < 0.1) p.awake = false; }
        if (pebbles.n < pebbles.capacity) { const n = pebbles.n++ * 4; pebbles.a.set([p.x, p.y, p.z, p.r], n); pebbles.b.set([Math.sin(p.a), Math.cos(p.a), 0.3, 0], n); }
      }
    }
    pebbles.end();
    if (cells.size > 600) for (const key of cells.keys()) { const [i, j] = key.split(':').map(Number); if (Math.abs(i - ci) > 9 || Math.abs(j - cj) > 9) cells.delete(key); }
    for (const c of crates) {
      const hit = kick(c, player, vel, c.barrel ? 1.3 : 1.8);
      if (hit !== false && hit > 3) { c.vy = 1.4; onKick(0.3); if (c.barrel) c.tipped = true; }
      for (const o of crates) if (o !== c) { const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz); if (d < 0.72 && d > 0.001) { const push = (0.72 - d) / 2; o.x += dx / d * push; o.z += dz / d * push; c.x -= dx / d * push; c.z -= dz / d * push; o.vx += c.vx * 0.3; o.vz += c.vz * 0.3; } }
      const rest = c.tipped ? 0.34 : c.h;
      integrate(c, rest, dt, 0.2);
      const sp = Math.hypot(c.vx, c.vz);
      if (c.tipped) { if (sp > 0.05) c.yaw = Math.atan2(c.vx, c.vz); c.roll += sp * dt / 0.34; c.m.rotation.set(c.roll, c.yaw || 0, Math.PI / 2); c.m.rotation.set(0, c.yaw || 0, Math.PI / 2); c.m.rotation.x = c.roll; }
      else c.m.rotation.y += (c.vx - c.vz) * dt * 0.6;
      c.m.position.set(c.x, c.y, c.z);
    }
  }

  // ---------- birds ----------
  const birdB = [];
  const flock = new Mesh('birds', scene), BIRDS = 16;
  const birdPos = new Float32Array(BIRDS * 18), birdCol = new Float32Array(BIRDS * 24), birdUv = new Float32Array(BIRDS * 12);
  { const idx = []; for (let i = 0; i < BIRDS * 6; i++) idx.push(i); for (let i = 0; i < BIRDS * 6; i++) birdCol.set([0.02, 0.018, 0.016, 1], i * 4); flock.setVerticesData(VertexBuffer.PositionKind, birdPos, true); flock.setVerticesData(VertexBuffer.ColorKind, birdCol, false, 4); flock.setVerticesData(VertexBuffer.UVKind, birdUv, false); flock.setIndices(idx); }
  flock.material = fxMat; flock.alwaysSelectAsActiveMesh = true; flock.doNotSyncBoundingInfo = true;
  for (let i = 0; i < BIRDS; i++) birdB.push({ a: rn() * 6.28, r: 20 + rn() * 25, h: 28 + rn() * 14, off: rn() * 10, flockId: i % 3 });
  const centers = [0, 1, 2].map(i => ({ x: 0, y: 0, z: 0, set: false }));
  function updateBirds(t, player, visible) {
    flock.setEnabled(visible); if (!visible) return;
    centers.forEach((c, i) => { if (!c.set || Math.hypot(c.x - player.x, c.z - player.z) > 320) { c.x = player.x + (rn() - 0.5) * 300; c.z = player.z + (rn() - 0.5) * 300; c.y = Math.max(0, groundHeight(c.x, c.z)); c.set = true; } });
    birdB.forEach((b, i) => {
      const c = centers[b.flockId], a = b.a + t * (7 / b.r), x = c.x + Math.cos(a) * b.r, z = c.z + Math.sin(a) * b.r, y = c.y + b.h + Math.sin(t * 0.7 + b.off) * 3;
      const fx = -Math.sin(a), fz = Math.cos(a), rx = fz, rz = -fx, flap = Math.sin(t * 9 + b.off) * (Math.sin(t * 0.5 + b.off) > 0 ? 0.45 : 0.08);
      const nose = [x + fx * 0.3, y, z + fz * 0.3], tail = [x - fx * 0.22, y, z - fz * 0.22];
      const L = [x - rx * 0.8 - fx * 0.1, y + flap, z - rz * 0.8 - fz * 0.1], Rr = [x + rx * 0.8 - fx * 0.1, y + flap, z + rz * 0.8 - fz * 0.1];
      birdPos.set([...nose, ...L, ...tail, ...nose, ...tail, ...Rr], i * 18);
    });
    flock.updateVerticesData(VertexBuffer.PositionKind, birdPos);
  }

  // ---------- ambient emitters ----------
  let leafT = 0, flyT = 0, fireT = 0, mistT = 0;
  function ambient(dt, env) {
    const { player, biome, night, rain, falls, fires, wind } = env;
    leafT += dt * (biome === 3 || biome === 4 ? 3 + wind * 14 : biome === 5 ? 3 : wind > 0.9 ? 6 : 0);
    while (leafT > 1) {
      leafT--;
      const x = player.x + (rn() - 0.5) * 28, z = player.z + (rn() - 0.5) * 28;
      const col = biome === 5 ? [0.1, 0.22, 0.04, 1] : biome === 6 ? [0.45, 0.3, 0.14, 0.7] : rn() < 0.5 ? [0.45, 0.2, 0.02, 1] : [0.22, 0.24, 0.03, 1];
      if (biome === 4) col.splice(0, 3, 0.16, 0.1, 0.04);
      emit({ x, y: groundHeight(x, z) + 3 + rn() * 6, z, vy: -0.55 - rn() * 0.4, sway: 0.5, size: 0.055, color: col, life: 9, kind: 2 });
    }
    flyT += dt * (rain < 0.1 && (biome === 2 || biome === 3 || biome === 9 || biome === 5) ? (night > 0.6 ? 7 : night < 0.1 ? 0.5 : 0) : 0);
    while (flyT > 1) {
      flyT--;
      const x = player.x + (rn() - 0.5) * 26, z = player.z + (rn() - 0.5) * 26;
      if (night > 0.5) emit({ x, y: groundHeight(x, z) + 0.4 + rn() * 1.6, z, sway: 0.35, size: 0.028, color: [0.9, 1.3, 0.25, 1], life: 5, kind: 1 });
      else emit({ x, y: groundHeight(x, z) + 0.5 + rn(), z, vy: 0.05, sway: 0.9, size: 0.06, color: rn() < 0.5 ? [0.9, 0.5, 0.05, 1] : [0.7, 0.75, 0.9, 1], life: 9, kind: 2 });
    }
    fireT += dt;
    if (fireT > 0.045) {
      fireT = 0;
      for (const f of fires) {
        if (Math.hypot(f.x - player.x, f.z - player.z) > 120) continue;
        emit({ x: f.x + (rn() - 0.5) * 0.35, y: f.y, z: f.z + (rn() - 0.5) * 0.35, vy: 0.9 + rn() * 0.7, size: 0.16, grow: -0.7, color: [1.1, 0.32 + rn() * 0.25, 0.04, 0.85], life: 0.55 + rn() * 0.3, kind: 1 });
        if (rn() < 0.14) emit({ x: f.x, y: f.y + 1, z: f.z, vy: 0.9, sway: 0.2, size: 0.25, grow: 3, color: [0.25, 0.25, 0.26, 0.22], life: 4 });
        if (rn() < 0.08) emit({ x: f.x, y: f.y + 0.4, z: f.z, vy: 2.2, sway: 0.6, size: 0.016, color: [2, 0.8, 0.1, 1], life: 1.6, kind: 1 });
      }
    }
    mistT += dt;
    if (mistT > 0.08) {
      mistT = 0;
      for (const f of falls) emit({ x: f.x + (rn() - 0.5) * f.w * 1.6, y: f.bottom + rn() * 0.6, z: f.z + (rn() - 0.5) * f.w * 1.6, vy: 0.8 + rn() * 1.4, vx: (rn() - 0.5), vz: (rn() - 0.5), g: 0.5, size: 0.7, grow: 1.9, color: [0.8, 0.87, 0.94, 0.14], life: 2.4 });
    }
  }

  return {
    emit, footprint, spawnLoose, removeLoose,
    splash(x, y, z, power) { const n = Math.round(10 + power * 26); for (let i = 0; i < n; i++) { const a = rn() * 6.28, v = rn() * 1.8 * power + 0.3; emit({ x: x + Math.cos(a) * 0.25, y: y + 0.05, z: z + Math.sin(a) * 0.25, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 1 + rn() * 2.8 * power, g: 9, size: 0.035 + rn() * 0.045, color: [0.8, 0.88, 0.95, 0.75], life: 0.85 }); } },
    dust(x, y, z, color, amount) { for (let i = 0; i < amount; i++) emit({ x: x + (rn() - 0.5) * 0.4, y: y + 0.08, z: z + (rn() - 0.5) * 0.4, vx: (rn() - 0.5) * 0.8, vy: 0.25 + rn() * 0.5, vz: (rn() - 0.5) * 0.8, drag: 1.5, size: 0.12, grow: 3.5, color, life: 1.1 + rn() * 0.7 }); },
    update(dt, env, camera) {
      const m = camera.getWorldMatrix().m;
      const right = { x: m[0], y: m[1], z: m[2] }, up = { x: m[4], y: m[5], z: m[6] };
      ambient(dt, env);
      updateLoose(dt, env.player, env.velocity, env.onKick);
      updateBirds(g.uTime, env.player, env.night < 0.5 && env.rain < 0.3 && !env.inCave);
      updateParticles(dt, camera.position, right, up);
      updatePrints(dt);
      const amount = env.inCave || env.indoors ? 0 : Math.max(env.rain, env.snow);
      precip.setEnabled(amount > 0.03);
      if (amount > 0.03) { precip.forcedInstanceCount = Math.min(MAXR, R.q.precip); precipMat.setFloat('uSnowMode', env.snow > env.rain ? 1 : 0); precipMat.setFloat('uAmount', clamp(amount, 0, 1)); }
    },
  };
}
