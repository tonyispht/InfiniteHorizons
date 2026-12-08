import { clamp, lerp } from './util.js';
import { insideSolid } from './bcollide.js';

export function createCameraRig(R, groundHeight, structures, gather) {
  const cam = R.camera;
  const rig = { yaw: 0, pitch: -0.06, third: false, distance: 4.5, current: 4.5, eye: 1.68, bobT: 0, bobAmt: 0, land: 0 };
  const near = [], walls = [];
  function blocked(x, y, z) {
    const cave = structures.caveAt(x, z);
    if (cave && y < cave.floor + cave.r * 1.5 && y > cave.floor - 1 && cave.dist < cave.r - 0.35) return y < cave.floor + 0.25;
    if (y < groundHeight(x, z) + 0.28) return true;
    if (insideSolid(walls, x, y, z)) return true;
    for (const c of near) {
      if (y < c.y0 || y > c.y1) continue;
      if (c.box) { const co = Math.cos(c.rot), si = Math.sin(c.rot), dx = x - c.x, dz = z - c.z; if (Math.abs(dx * co - dz * si) < c.hx + 0.2 && Math.abs(dx * si + dz * co) < c.hz + 0.2) return true; }
      else if (Math.hypot(x - c.x, z - c.z) < c.r + 0.2) return true;
    }
    return false;
  }
  rig.update = (dt, p, settings) => {
    rig.eye = lerp(rig.eye, p.swimming ? 1.62 : p.crouching ? 1.1 : 1.68, 1 - Math.exp(-dt * 10));
    rig.land *= Math.exp(-dt * 7);
    const moving = p.grounded && p.speed > 0.5;
    rig.bobAmt = lerp(rig.bobAmt, moving && settings.bob ? clamp(p.speed / 8, 0.25, 1) : 0, 1 - Math.exp(-dt * 8));
    rig.bobT = p.stepPhase * Math.PI;
    const fx = Math.sin(rig.yaw) * Math.cos(rig.pitch), fy = Math.sin(rig.pitch), fz = Math.cos(rig.yaw) * Math.cos(rig.pitch);
    const rx = Math.cos(rig.yaw), rz = -Math.sin(rig.yaw);
    let roll = 0;
    if (!rig.third) {
      const bobY = Math.abs(Math.sin(rig.bobT)) * 0.075 * rig.bobAmt, bobX = Math.cos(rig.bobT) * 0.035 * rig.bobAmt;
      roll = Math.cos(rig.bobT) * 0.004 * rig.bobAmt;
      let y = p.pos.y + rig.eye + bobY - rig.land;
      if (p.swimming && p.pos.y > p.water - 1.7) y = Math.max(y, p.water + 0.22) + Math.sin(R.g.uTime * 1.7) * 0.04;
      cam.position.set(p.pos.x + rx * bobX, y, p.pos.z + rz * bobX);
    } else {
      near.length = 0; gather(p.pos.x, p.pos.z, near);
      walls.length = 0; structures.buildingsNear?.(p.pos.x, p.pos.z, walls);
      const px = p.pos.x, py = p.pos.y + Math.min(rig.eye, 1.55), pz = p.pos.z, side = 0.35;
      let best = rig.distance;
      for (let d = 0.3; d <= rig.distance; d += 0.25) {
        if (blocked(px - fx * d + rx * side, py - fy * d + 0.1, pz - fz * d + rz * side)) { best = Math.max(0.5, d - 0.35); break; }
      }
      rig.current = lerp(rig.current, best, 1 - Math.exp(-dt * (best < rig.current ? 18 : 3.5)));
      const d = rig.current;
      let y = py - fy * d + 0.1;
      if (p.water > -999 && p.pos.y < p.water && y < p.water + 0.3 && p.pos.y > p.water - 1.7) y = p.water + 0.3;
      cam.position.set(px - fx * d + rx * side, y, pz - fz * d + rz * side);
    }
    cam.rotation.set(-rig.pitch, rig.yaw, roll);
    const fov = (settings.fov * Math.PI) / 180 + (p.speed > 6.5 ? 0.08 : 0);
    // keep the horizontal view usable on tall phone screens
    const aspect = R.engine.getRenderWidth() / R.engine.getRenderHeight();
    const want = aspect < 1 ? Math.min(1.75, 2 * Math.atan(Math.tan(fov / 2) / Math.sqrt(aspect))) : fov;
    cam.fov = lerp(cam.fov, want, 1 - Math.exp(-dt * 5));
  };
  rig.look = (dx, dy) => { rig.yaw = (rig.yaw + dx) % (Math.PI * 2); rig.pitch = clamp(rig.pitch - dy, -1.45, 1.4); };
  return rig;
}
