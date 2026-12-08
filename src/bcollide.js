// Walking against generated buildings. Each collision piece is a convex solid, so a vertical line
// through it is one height interval: low enough is a step or floor, high enough is a ceiling,
// anything else is a wall. Stairs and entry ramps fall out of the same rule.
const iv = { lo: 0, hi: 0 };

function vertical(s, x, z) {
  let lo = -1e9, hi = 1e9;
  const P = s.planes;
  for (let i = 0; i < P.length; i += 4) {
    const rest = P[i + 3] - P[i] * x - P[i + 2] * z, ny = P[i + 1];
    if (ny > 1e-4) hi = Math.min(hi, rest / ny);
    else if (ny < -1e-4) lo = Math.max(lo, rest / ny);
    else if (rest < -1e-3) return null;
  }
  if (lo > hi + 1e-3) return null;
  iv.lo = lo; iv.hi = hi; return iv;
}

const near = { x: 0, z: 0, d: 0, nx: 0, nz: 0 };
// closest point of the floor-plan hull; when inside, d is negative and (nx,nz) leads out
function closest(s, x, z) {
  const h = s.hull, n = h.length / 2;
  let inside = true, inD = -1e9, inx = 0, inz = 0, best = 1e9, bx = x, bz = z;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = h[i * 2], az = h[i * 2 + 1], ex = h[j * 2] - ax, ez = h[j * 2 + 1] - az, l = Math.hypot(ex, ez) || 1;
    const side = ((x - ax) * ez - (z - az) * ex) / l;   // positive = outside this edge
    if (side > 0) inside = false;
    if (side > inD) { inD = side; inx = ez / l; inz = -ex / l; }
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (l * l))), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; bx = px; bz = pz; }
  }
  if (inside) { near.x = x; near.z = z; near.d = inD; near.nx = inx; near.nz = inz; }
  else { near.x = bx; near.z = bz; near.d = best; near.nx = best ? (x - bx) / best : 0; near.nz = best ? (z - bz) / best : 0; }
  return near;
}

export const BODY = 0.27;

/** Pushes a body out of walls and reports the floor under it and the ceiling over it. */
export function resolveBuildings(list, x, z, feet, height, step, out) {
  out.x = x; out.z = z; out.floor = -1e9; out.ceil = 1e9;
  for (const b of list) {
    const dx = out.x - b.x, dz = out.z - b.z;
    if (Math.abs(dx) > b.radius + 1 || Math.abs(dz) > b.radius + 1 || feet > b.y + b.top + 1) continue;
    let lx = dx * b.cr - dz * b.sr, lz = dx * b.sr + dz * b.cr;
    const y = feet - b.y;
    let moved = false;
    for (const s of b.solids) {
      if (lx < s.x0 - BODY || lx > s.x1 + BODY || lz < s.z0 - BODY || lz > s.z1 + BODY || s.y0 > y + height + 0.5 || s.y1 < y - 0.6) continue;
      const c = closest(s, lx, lz);
      if (c.d >= BODY) continue;
      // sample just inside the outline so edge planes do not reject the point
      const inset = c.d > 0 ? 0.004 : 0;
      const v = vertical(s, c.x - c.nx * inset, c.z - c.nz * inset);
      if (!v) continue;
      if (v.hi <= y + step) { if (c.d < BODY * 0.6) out.floor = Math.max(out.floor, v.hi + b.y); continue; }
      if (v.lo >= y + height - 0.08) { if (c.d < BODY * 0.6) out.ceil = Math.min(out.ceil, v.lo + b.y); continue; }
      const push = BODY - c.d;
      lx += c.nx * push; lz += c.nz * push; moved = true;
    }
    if (moved) { out.x = b.x + lx * b.cr + lz * b.sr; out.z = b.z - lx * b.sr + lz * b.cr; }
  }
  return out;
}

/** Is the point within `pad` of the inside of any solid? Used by the third-person camera. */
export function insideSolid(list, x, y, z, pad = 0.15) {
  for (const b of list) {
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx) > b.radius + 1 || Math.abs(dz) > b.radius + 1) continue;
    const lx = dx * b.cr - dz * b.sr, lz = dx * b.sr + dz * b.cr, ly = y - b.y;
    for (const s of b.solids) {
      if (lx < s.x0 - pad || lx > s.x1 + pad || ly < s.y0 - pad || ly > s.y1 + pad || lz < s.z0 - pad || lz > s.z1 + pad) continue;
      const P = s.planes; let inside = true;
      for (let i = 0; i < P.length; i += 4) if (P[i] * lx + P[i + 1] * ly + P[i + 2] * lz - P[i + 3] > pad) { inside = false; break; }
      if (inside) return true;
    }
  }
  return false;
}

/** True when something solid is overhead, so rain and snow should not fall here. */
export function underRoof(list, x, y, z) {
  for (const b of list) {
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx) > b.radius || Math.abs(dz) > b.radius) continue;
    const lx = dx * b.cr - dz * b.sr, lz = dx * b.sr + dz * b.cr, ly = y - b.y;
    for (const s of b.solids) {
      if (lx < s.x0 || lx > s.x1 || lz < s.z0 || lz > s.z1 || s.y1 < ly + 0.3) continue;
      const v = vertical(s, lx, lz);
      if (v && v.lo > ly + 0.3) return true;
    }
  }
  return false;
}
