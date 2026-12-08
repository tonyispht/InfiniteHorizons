// Movement, collision, swimming and climbing. Position is at the feet.
import { clamp, lerp, smooth } from './util.js';
import { HALF } from './gen.js';
import { LEAF_STEP } from './terrain.js';
import { resolveBuildings, underRoof } from './bcollide.js';

export function createGround(field) {
  const cache = new Map();
  function corner(i, j) {
    const k = i * 8192 + j; let h = cache.get(k);
    if (h === undefined) { if (cache.size > 60000) cache.clear(); h = field.sample(i * LEAF_STEP - HALF, j * LEAF_STEP - HALF, 0).h; cache.set(k, h); }
    return h;
  }
  // matches the triangles of the finest terrain mesh exactly
  return function groundHeight(x, z) {
    const gx = (x + HALF) / LEAF_STEP, gz = (z + HALF) / LEAF_STEP, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    if (fx + fz <= 1) { const a = corner(i, j); return a + (corner(i + 1, j) - a) * fx + (corner(i, j + 1) - a) * fz; }
    const d = corner(i + 1, j + 1); return d + (corner(i, j + 1) - d) * (1 - fx) + (corner(i + 1, j) - d) * (1 - fz);
  };
}

export function createPlayer(field, groundHeight, structures, gatherColliders) {
  const p = {
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, facing: 0,
    grounded: true, swimming: false, climbing: false, crouching: false, sliding: false, inCave: false,
    flying: false, gliding: false, water: -1000, depth: 0, indoors: false, speed: 0, stepPhase: 0, airTime: 0,
  };
  const near = [], walls = [], hit = {};
  let events = [];

  function floorInfo(x, y, z) {
    const cave = structures.caveAt(x, z);
    const th = groundHeight(x, z);
    if (cave && cave.dist < cave.r - 0.1 && !cave.exit && y < cave.floor + 3.4 && y > cave.floor - 3) return { h: cave.seg < 0.7 && th > cave.floor && th < cave.floor + 0.8 ? th : cave.floor, cave: th > cave.floor + 2.2 ? cave : null, under: th > cave.floor + 2.5, tunnel: true };
    return { h: th, cave: null, under: false };
  }

  function resolve(nx, nz) {
    const R = 0.34, top = p.pos.y + (p.crouching ? 1.1 : 1.75);
    let floor = -1e9;
    for (const c of near) {
      if (c.y0 > top || c.y1 < p.pos.y - 0.05) continue;
      const step = c.y1 <= p.pos.y + (p.grounded ? 0.46 : 0.12);
      if (c.box) {
        const co = Math.cos(c.rot), si = Math.sin(c.rot), dx = nx - c.x, dz = nz - c.z;
        const lx = dx * co - dz * si, lz = dx * si + dz * co;
        const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz);
        let ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
        if (d >= R) continue;
        if (step) { if (d < 0.2) floor = Math.max(floor, c.y1); continue; }
        let ox, oz;
        if (d > 1e-5) { ox = qx + ex / d * R; oz = qz + ez / d * R; }
        else if (c.hx - Math.abs(lx) < c.hz - Math.abs(lz)) { ox = Math.sign(lx || 1) * (c.hx + R); oz = lz; }
        else { ox = lx; oz = Math.sign(lz || 1) * (c.hz + R); }
        nx = c.x + ox * co + oz * si; nz = c.z - ox * si + oz * co;
      } else {
        const dx = nx - c.x, dz = nz - c.z, d = Math.hypot(dx, dz), min = c.r + R;
        if (d >= min) continue;
        if (step) { if (d < c.r) floor = Math.max(floor, c.y1); continue; }
        nx = c.x + dx / (d || 1) * min; nz = c.z + dz / (d || 1) * min;
      }
    }
    let ceil = 1e9;
    if (walls.length) {
      resolveBuildings(walls, nx, nz, p.pos.y, p.crouching ? 1.1 : 1.75, p.grounded ? 0.46 : 0.12, hit);
      nx = hit.x; nz = hit.z; floor = Math.max(floor, hit.floor); ceil = hit.ceil;
    }
    return [nx, nz, floor, ceil];
  }

  p.teleport = (x, z, y) => { p.pos.x = x; p.pos.z = z; p.pos.y = y ?? Math.max(groundHeight(x, z), field.sample(x, z, 0).water - 1.35); p.vel.x = p.vel.y = p.vel.z = 0; p.flying = p.gliding = false; };

  // stopping in mid-air floats you down rather than dropping you
  const stopFlying = () => {
    p.flying = false; p.gliding = true;
    const s = Math.hypot(p.vel.x, p.vel.z); if (s > 12) { p.vel.x *= 12 / s; p.vel.z *= 12 / s; }
  };
  p.toggleFly = () => {
    if (p.flying) stopFlying();
    else if (p.inCave) return false;
    else { p.flying = true; p.gliding = p.grounded = p.swimming = p.climbing = p.crouching = false; p.vel.y = Math.max(p.vel.y, 8); }
    return true;
  };

  p.update = (dt, input, camYaw, camPitch = 0) => {
    events = [];
    const { pos, vel } = p;
    near.length = 0; gatherColliders(pos.x, pos.z, near);
    walls.length = 0; structures.buildingsNear?.(pos.x, pos.z, walls);
    p.indoors = walls.length > 0 && underRoof(walls, pos.x, pos.y + 1.2, pos.z);
    const info = field.sample(pos.x, pos.z, 0);
    const fl = floorInfo(pos.x, pos.y, pos.z);
    p.inCave = fl.under && pos.y < fl.h + 4;
    p.water = p.inCave ? -1000 : info.water;
    const ground = fl.h;
    p.depth = p.water - ground;
    const wasSwimming = p.swimming;
    if (p.flying && p.inCave) stopFlying();
    p.swimming = !p.flying && p.depth > 1.3 && pos.y < p.water - 1.05;

    // desired velocity
    let mx = input.moveX, mz = input.moveY;
    const mag = Math.min(1, Math.hypot(mx, mz));
    if (mag > 0) { const l = Math.hypot(mx, mz); mx /= l; mz /= l; }
    const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    const wx = sy * mz + cy * mx, wz = cy * mz - sy * mx;
    p.crouching = input.crouch && !p.swimming && !p.climbing && !p.flying;
    let top = p.crouching ? 1.5 : input.sprint && mz > 0.2 ? 8.2 : input.walk ? 2.0 : 4.4;
    if (p.swimming) top = input.sprint ? 3.6 : 2.2;
    else if (p.depth > 0.35 && pos.y < p.water) top *= lerp(1, 0.45, clamp((p.water - pos.y) / 1.1, 0, 1));
    const tx = wx * top * mag, tz = wz * top * mag;

    // slope under the feet
    const e = 0.5, gx = (groundHeight(pos.x + e, pos.z) - groundHeight(pos.x - e, pos.z)) / (2 * e), gz = (groundHeight(pos.x, pos.z + e) - groundHeight(pos.x, pos.z - e)) / (2 * e);
    const steep = fl.tunnel || p.inCave ? 0 : Math.hypot(gx, gz);
    const uphill = steep > 0.01 ? (wx * gx + wz * gz) / steep : 0;
    p.climbing = !p.flying && !p.swimming && steep > 1.0 && input.jumpHeld && mag > 0.2 && uphill > 0.25 && pos.y < ground + 0.8;

    const accel = p.flying ? 3.5 : p.grounded || p.swimming || p.climbing ? (mag > 0 ? 11 : 14) : 2.2;
    const k = 1 - Math.exp(-accel * dt);
    if (!p.flying) { vel.x += (tx - vel.x) * k; vel.z += (tz - vel.z) * k; }

    p.sliding = false;
    if (p.flying) {
      // forward follows where you look; Space and C change height directly
      const speed = input.sprint ? 110 : input.walk ? 10 : 32, fz = mz * mag, fx = mx * mag, level = Math.cos(camPitch);
      const lift = ((input.jumpHeld ? 1 : 0) - (input.crouch ? 1 : 0)) * (input.sprint ? 45 : 14);
      vel.x += ((sy * fz * level + cy * fx) * speed - vel.x) * k;
      vel.z += ((cy * fz * level - sy * fx) * speed - vel.z) * k;
      vel.y += (Math.sin(camPitch) * fz * speed + lift - vel.y) * k;
    } else if (p.climbing) {
      const hs = Math.hypot(vel.x, vel.z), cap = 1.7 / Math.max(1, steep);
      if (hs > cap) { vel.x *= cap / hs; vel.z *= cap / hs; }
      vel.y = 0;
    } else if (p.swimming) {
      const target = p.water - 1.38;
      let vy = clamp((target - pos.y) * 2.4, -1.4, 1.8);
      if (input.crouch) vy = -2; else if (input.jumpHeld) vy = pos.y < target ? 2.4 : vy;
      else if (pos.y < target - 1) vy = 0.5;
      vel.y += (vy - vel.y) * Math.min(1, dt * 5);
    } else {
      if (p.grounded && steep > 1.05) {
        const into = (vel.x * gx + vel.z * gz) / steep;
        if (into > 0) { vel.x -= gx / steep * into; vel.z -= gz / steep * into; }
        vel.x -= gx * 7 * dt; vel.z -= gz * 7 * dt; p.sliding = true;
      }
      if (input.jump && p.grounded && !p.sliding) { vel.y = p.depth > 0.5 ? 4.6 : 6.1; p.grounded = false; events.push('jump'); }
      vel.y -= 17 * dt;
      if (p.gliding) vel.y = Math.max(vel.y, -22);
    }

    // horizontal move with collision, in small steps so nothing is tunnelled through
    const airborne = p.flying || p.gliding;
    // when airborne, height is stepped finely too, so a fast descent cannot pass through a roof
    const dist = Math.hypot(vel.x, vel.z) * dt, steps = Math.max(1, Math.ceil(dist / 0.2), airborne ? Math.ceil(Math.abs(vel.y) * dt / 0.1) : 1);
    let boxFloor = -1e9, ceiling = 1e9;
    const ox0 = pos.x, oz0 = pos.z;
    for (let s = 0; s < steps; s++) {
      if (airborne) pos.y += vel.y * dt / steps;
      let [nx, nz, f, c] = resolve(pos.x + vel.x * dt / steps, pos.z + vel.z * dt / steps);
      const cave = structures.caveAt(nx, nz);
      if (cave && (p.inCave || fl.cave) && !cave.exit && pos.y < cave.floor + 3.2) {
        const lim = cave.r - 0.55;
        if (cave.dist > lim) { nx -= cave.nx * (cave.dist - lim); nz -= cave.nz * (cave.dist - lim); }
      }
      pos.x = clamp(nx, -HALF + 4, HALF - 4); pos.z = clamp(nz, -HALF + 4, HALF - 4); boxFloor = f; ceiling = c;
      if (airborne) {
        if (pos.y < f) { pos.y = f; vel.y = Math.max(vel.y, 0); }
        if (vel.y > 0 && pos.y + 1.75 > c) { pos.y = c - 1.75; vel.y = 0; }
      }
    }
    const moved = Math.hypot(pos.x - ox0, pos.z - oz0);
    p.speed = moved / dt;

    if (!airborne) pos.y += vel.y * dt;
    const after = floorInfo(pos.x, pos.y, pos.z);
    const g = Math.max(after.h, boxFloor);
    if (p.flying) {
      pos.y = Math.min(pos.y, 900);
      const wet = p.water > g, surface = wet ? p.water : g;
      p.grounded = false;
      if (input.crouch && pos.y <= surface + 0.06) { p.flying = false; if (!wet) { pos.y = g; p.grounded = true; events.push('land'); } vel.y = 0; }
      else if (!input.crouch && pos.y < surface + 0.4) { pos.y = surface + 0.4; vel.y = Math.max(vel.y, 0); }
      else pos.y = Math.max(pos.y, g);
    }
    else if (p.climbing) { pos.y = g; p.grounded = true; }
    else if (pos.y <= g + 0.001) {
      if (!p.grounded && vel.y < -4) events.push(vel.y < -9 && !p.gliding ? 'hardland' : 'land');
      pos.y = g; vel.y = 0; p.grounded = true;
    } else if (p.grounded && vel.y <= 0 && pos.y - g < 0.45 && !p.swimming) { pos.y = g; vel.y = 0; }
    else p.grounded = false;
    if (p.swimming) p.grounded = false;
    if (p.grounded || p.swimming) p.gliding = false;
    const head = p.crouching ? 1.1 : 1.75;
    if (vel.y > 0 && pos.y + head > ceiling) { pos.y = Math.max(g, ceiling - head); vel.y = 0; }
    if (after.under && pos.y > after.h + 2.2 && vel.y > 0) { pos.y = after.h + 2.2; vel.y = 0; }
    p.airTime = p.grounded || p.swimming || p.climbing || p.flying ? 0 : p.airTime + dt;
    if (p.swimming && !wasSwimming) events.push('enterwater');

    // turn the body toward travel
    if (mag > 0.1) {
      const want = Math.atan2(wx, wz), d = Math.atan2(Math.sin(want - p.facing), Math.cos(want - p.facing));
      p.facing += d * Math.min(1, dt * 10);
    }
    // footstep rhythm
    if ((p.grounded || p.swimming || p.climbing) && p.speed > 0.4) {
      const stride = p.swimming ? 1.5 : p.crouching ? 0.6 : p.speed > 6 ? 1.35 : p.speed > 3 ? 1.05 : 0.72;
      const before = p.stepPhase;
      p.stepPhase += moved / stride;
      if (Math.floor(p.stepPhase) !== Math.floor(before)) events.push('step');
    }
    return events;
  };
  return p;
}
