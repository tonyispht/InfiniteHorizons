// Street furniture: lamps, traffic lights, parked cars, trees, benches and the fountain.
import { rng } from './util.js';
import { BLOCKS, BLOCK, PARK, WALK, LAMPS, blockStart } from './city.js';

const lin = (r, g, b, a = 0) => [(r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2, a];
const POLE = lin(48, 52, 58), LAMP = [1.0, 0.82, 0.5, 1], RED = [1.3, 0.05, 0.03, 1], GREEN = [0.05, 1.1, 0.35, 1], AMBER = lin(150, 105, 30), TYRE = lin(26, 26, 28), WINDOW = lin(52, 70, 88), HEAD = lin(235, 232, 205), TAIL = lin(150, 28, 24);
const PAINT = [lin(176, 36, 32), lin(36, 82, 160), lin(228, 228, 224), lin(40, 42, 46), lin(150, 156, 164), lin(222, 170, 30), lin(40, 120, 90)];
const WOOD = lin(132, 92, 56), BARK = lin(92, 68, 48), LEAF = [lin(70, 122, 46), lin(96, 140, 50), lin(52, 102, 52)], STONE = lin(170, 166, 156), WATER = lin(70, 150, 190), HYDRANT = lin(190, 44, 30), BIN = lin(46, 82, 62), SHELTER = lin(70, 80, 92);

/** Adds everything to `B` in coordinates relative to the city centre at ground level. */
export function buildStreets(B, seed, { solid, post, light }) {
  const r = rng((seed ^ 0x57e3) | 0);
  const box = (x, y, z, sx, sy, sz, col, block = false) => { B.box(x, y, z, sx, sy, sz, col); if (block) solid(x, z, sx / 2, sz / 2, y - sy / 2, y + sy / 2); };

  // dx, dz point from the post out over the road
  function lamp(x, z, dx, dz) {
    B.tube([[x, -0.1, z], [x, 5.4, z]], [0.11, 0.08], 7, () => POLE);
    B.tube([[x, 5.4, z], [x + dx * 0.5, 5.75, z + dz * 0.5], [x + dx * 1.3, 5.7, z + dz * 1.3]], [0.07, 0.055, 0.05], 6, () => POLE);
    box(x + dx * 1.45, 5.66, z + dz * 1.45, 0.5, 0.14, 0.5, POLE);
    box(x + dx * 1.45, 5.55, z + dz * 1.45, 0.38, 0.09, 0.38, LAMP);
    box(x, 0.2, z, 0.34, 0.4, 0.34, POLE);
    post(x, z, 0.16, -1, 5.6);
    light(x + dx * 1.45, 5.0, z + dz * 1.45, 13, [0.9, 0.68, 0.36]);
  }

  function trafficLight(x, z, dx, dz, go) {
    B.tube([[x, -0.1, z], [x, 4.4, z]], [0.1, 0.08], 7, () => POLE);
    B.tube([[x, 4.35, z], [x + dx * 2.6, 4.45, z + dz * 2.6]], [0.065, 0.055], 6, () => POLE);
    const hx = x + dx * 2.6, hz = z + dz * 2.6;
    box(hx, 4.0, hz, 0.34, 0.92, 0.34, POLE);
    for (const [k, col] of [[0, go ? lin(70, 20, 16) : RED], [1, AMBER], [2, go ? GREEN : lin(16, 60, 34)]]) box(hx, 4.28 - k * 0.28, hz, dz ? 0.18 : 0.38, 0.18, dz ? 0.38 : 0.18, col);
    post(x, z, 0.14, -1, 4.5);
  }

  // along = true when the car's length runs along z
  function car(x, z, along) {
    const paint = PAINT[(r() * PAINT.length) | 0], van = r() < 0.18, dir = r() < 0.5 ? 1 : -1;
    const P = (u, y, v, su, sy, sv, col) => box(x + (along ? u : v), y, z + (along ? v : u), along ? su : sv, sy, along ? sv : su, col);
    P(0, 0.62, 0, 1.8, 0.55, 4.1, paint);
    if (van) { P(0, 1.35, -dir * 0.35, 1.76, 0.95, 3.0, paint); P(0, 1.42, dir * 1.17, 1.66, 0.55, 0.08, WINDOW); }
    else {
      P(0, 1.13, -dir * 0.3, 1.6, 0.46, 1.95, WINDOW);
      P(0, 1.41, -dir * 0.3, 1.66, 0.12, 1.75, paint);
      for (const u of [-0.8, 0.8]) P(u, 1.13, -dir * 0.3, 0.08, 0.46, 0.14, paint);
    }
    for (const u of [-0.62, 0.62]) { P(u, 0.72, dir * 2.06, 0.34, 0.14, 0.04, HEAD); P(u, 0.72, -dir * 2.06, 0.34, 0.14, 0.04, TAIL); }
    for (const u of [-0.86, 0.86]) for (const v of [-1.32, 1.32]) {
      const w = (uu) => along ? [x + uu, 0.36, z + v] : [x + v, 0.36, z + uu];
      B.tube([w(u - 0.14), w(u + 0.14)], [0.36, 0.36], 10, () => TYRE, [0, 0, 1, 1], true);
      B.tube([w(u - 0.16), w(u + 0.16)], [0.17, 0.17], 8, () => PAINT[4], [0, 0, 1, 1], true);
    }
    solid(x, z, along ? 0.92 : 2.08, along ? 2.08 : 0.92, -0.2, van ? 1.85 : 1.48);
  }

  function tree(x, z, s = 1) {
    box(x, 0.04, z, 1.3, 0.08, 1.3, lin(78, 60, 44));
    B.tube([[x, -0.1, z], [x, 2.6 * s, z]], [0.17 * s, 0.1 * s], 7, () => BARK);
    const leaf = LEAF[(r() * LEAF.length) | 0];
    B.rock(x, 3.5 * s, z, 1.45 * s, 1.25 * s, 1.45 * s, leaf, (r() * 1e6) | 0, 2, 0.22);
    B.rock(x + 0.3, 4.4 * s, z - 0.2, 0.9 * s, 0.8 * s, 0.9 * s, leaf, (r() * 1e6) | 0, 1, 0.25);
    post(x, z, 0.22 * s, -1, 3 * s);
  }

  const bench = (x, z, along) => { const sx = along ? 0.55 : 1.9, sz = along ? 1.9 : 0.55; box(x, 0.48, z, sx, 0.1, sz, WOOD); box(x - (along ? 0.28 : 0), 0.86, z - (along ? 0 : 0.28), along ? 0.08 : 1.9, 0.4, along ? 1.9 : 0.08, WOOD); for (const k of [-0.75, 0.75]) box(x + (along ? 0 : k), 0.22, z + (along ? k : 0), along ? 0.5 : 0.1, 0.44, along ? 0.1 : 0.5, POLE); solid(x, z, sx / 2, sz / 2, -0.2, 0.55); };
  const bin = (x, z) => { B.tube([[x, 0, z], [x, 0.95, z]], [0.28, 0.32], 9, () => BIN, [0, 0, 1, 1], true); post(x, z, 0.3, -1, 0.98); };
  const hydrant = (x, z) => { B.tube([[x, 0, z], [x, 0.58, z], [x, 0.72, z]], [0.17, 0.15, 0.03], 8, () => HYDRANT, [0, 0, 1, 1], true); box(x, 0.4, z, 0.46, 0.14, 0.14, HYDRANT); post(x, z, 0.24, -1, 0.75); };
  function shelter(x, z, along, out) {
    const P = (u, y, v, su, sy, sv, col, block) => box(x + (along ? u * out : v), y, z + (along ? v : u * out), along ? su : sv, sy, along ? sv : su, col, block);
    for (const v of [-1.7, 1.7]) P(-0.5, 1.2, v, 0.1, 2.4, 0.1, SHELTER);
    P(-0.55, 1.35, 0, 0.06, 1.6, 3.3, WINDOW, true);
    P(0, 2.45, 0, 1.4, 0.1, 3.7, SHELTER);
    P(-0.3, 0.5, 0, 0.42, 0.08, 2.6, WOOD);
  }

  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const x0 = blockStart(i), z0 = blockStart(j);
    for (const [a, b] of LAMPS) lamp(x0 + a, z0 + b, a < 1 ? -1 : a > BLOCK - 1 ? 1 : 0, b < 1 ? -1 : b > BLOCK - 1 ? 1 : 0);
    // signals at two opposite corners
    trafficLight(x0 + 0.5, z0 + 0.5, -1, 0, (i + j) % 2 === 0);
    trafficLight(x0 + BLOCK - 0.5, z0 + BLOCK - 0.5, 1, 0, (i + j) % 2 === 1);
    // the four pavements: parked cars in the kerb lane, and bits and pieces on the paving
    for (const [along, edge, out] of [[true, 0, -1], [true, BLOCK, 1], [false, 0, -1], [false, BLOCK, 1]]) {
      const at = (t, off) => along ? [x0 + edge + out * off, z0 + t] : [x0 + t, z0 + edge + out * off];
      for (const t of [8, 13, 19, 24]) if (r() < 0.3) car(...at(t, 1.2), along);
      if (r() < 0.6) tree(...at(16, -1.1), 0.85 + r() * 0.3);
      if (r() < 0.4) bench(...at(12, -2.2), along);
      if (r() < 0.45) bin(...at(20.5, -1));
      if (r() < 0.2) hydrant(...at(4.5, -0.8));
      if (r() < 0.08) shelter(...at(27, -1.3), along, out);
    }
  }

  // the park: fountain, paths, trees and benches
  const cx = blockStart(PARK) + BLOCK / 2, cz = blockStart(PARK) + BLOCK / 2;
  for (let k = 0; k < 20; k++) { const a = (k / 20) * 6.2832; B.box(cx + Math.cos(a) * 3.6, 0.3, cz + Math.sin(a) * 3.6, 1.18, 0.6, 0.5, STONE, -a + 1.5708); solid(cx + Math.cos(a) * 3.6, cz + Math.sin(a) * 3.6, 0.58, 0.25, -0.2, 0.6, -a + 1.5708); }
  box(cx, 0.2, cz, 6.4, 0.08, 6.4, WATER);
  B.tube([[cx, 0, cz], [cx, 1.5, cz]], [0.55, 0.3], 12, () => STONE, [0, 0, 1, 1], true);
  B.tube([[cx, 1.5, cz], [cx, 1.75, cz]], [0.3, 1.25], 14, () => STONE, [0, 0, 1, 1], true);
  B.tube([[cx, 1.75, cz], [cx, 2.9, cz]], [0.16, 0.03], 8, () => [0.55, 0.85, 1.0, 0.95]);
  post(cx, cz, 0.7, -1, 1.8);
  light(cx, 2.4, cz, 14, [0.5, 1.0, 1.5]);
  const reach = BLOCK / 2 - WALK - 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    tree(cx + sx * reach, cz + sz * reach, 1.25);
    tree(cx + sx * reach * 0.45, cz + sz * (reach - 0.5), 1);
    tree(cx + sx * (reach - 0.5), cz + sz * reach * 0.45, 0.9);
  }
  for (const s of [-1, 1]) { bench(cx + s * 2.3, cz + 8, true); bench(cx + 8, cz + s * 2.3, false); }
}
