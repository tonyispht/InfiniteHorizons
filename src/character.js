// The third-person hiker: a jointed figure animated procedurally.
import { TransformNode } from './bjs.js';
import { Builder } from './models.js';
import { lerp, clamp } from './util.js';

const c = (r, g, b) => [(r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2, 0];
const SKIN = c(204, 150, 114), COAT = c(166, 74, 48), COAT2 = c(128, 54, 38), PANTS = c(70, 78, 66), BOOT = c(78, 54, 36), PACK = c(84, 100, 70), ROLL = c(196, 164, 104), HAIR = c(66, 42, 28), HAT = c(126, 104, 70), BELT = c(50, 36, 26), SCARF = c(52, 100, 108);

export function createCharacter(R, material, depthMaterial) {
  const { scene } = R, meshes = [];
  const root = new TransformNode('hiker', scene);
  const node = (name, parent, x, y, z) => { const n = new TransformNode(name, scene); n.parent = parent; n.position.set(x, y, z); return n; };
  function part(parent, build) { const B = new Builder(); build(B); const m = B.mesh('part', scene); m.parent = parent; m.material = material; m.alwaysSelectAsActiveMesh = true; R.addCaster(m, depthMaterial); meshes.push(m); return m; }
  const limb = (B, pts, radii, col) => B.tube(pts, radii, 12, () => col, [0, 0, 1, 1], true);
  const ball = (B, x, y, z, rx, ry, rz, col) => B.rock(x, y, z, rx, ry, rz, col, 1, 2, 0);

  const hips = node('hips', root, 0, 0.94, 0);
  part(hips, B => { limb(B, [[0, -0.09, 0], [0, 0.02, 0], [0, 0.1, 0]], [0.13, 0.165, 0.15], PANTS); limb(B, [[0, 0.07, 0], [0, 0.12, 0]], [0.165, 0.163], BELT); });
  const spine = node('spine', hips, 0, 0.08, 0);
  part(spine, B => {
    limb(B, [[0, 0, 0], [0, 0.18, 0.005], [0, 0.36, 0.01], [0, 0.47, 0]], [0.155, 0.175, 0.205, 0.11], COAT);
    limb(B, [[0, 0.46, 0], [0, 0.53, 0.01]], [0.11, 0.09], SCARF);
    B.box(0, 0.22, 0.17, 0.035, 0.42, 0.03, COAT2);
    B.rock(0, 0.25, -0.24, 0.19, 0.25, 0.13, PACK, 5, 2, 0.04);
    B.box(0, 0.17, -0.37, 0.24, 0.17, 0.07, PACK);
    B.tube([[-0.23, 0.53, -0.21], [0.23, 0.53, -0.21]], [0.085, 0.085], 12, () => ROLL, [0, 0, 1, 1], true);
    for (const s of [-1, 1]) B.tube([[s * 0.11, 0.1, -0.16], [s * 0.13, 0.43, -0.11], [s * 0.13, 0.47, 0.06], [s * 0.1, 0.24, 0.175]], [0.022, 0.022, 0.022, 0.022], 6, () => BELT);
  });
  const neck = node('neck', spine, 0, 0.5, 0);
  part(neck, B => {
    limb(B, [[0, 0, 0], [0, 0.09, 0]], [0.062, 0.058], SKIN);
    ball(B, 0, 0.185, 0.005, 0.11, 0.128, 0.115, SKIN);
    ball(B, 0, 0.215, -0.025, 0.122, 0.118, 0.12, HAIR);
    for (const s of [-1, 1]) B.box(s * 0.042, 0.195, 0.112, 0.022, 0.016, 0.012, BELT);
    ball(B, 0, 0.165, 0.115, 0.018, 0.03, 0.022, SKIN);
    limb(B, [[0, 0.255, 0], [0, 0.27, 0]], [0.215, 0.2], HAT);
    limb(B, [[0, 0.265, 0], [0, 0.34, -0.005], [0, 0.37, -0.008]], [0.125, 0.105, 0.06], HAT);
    limb(B, [[0, 0.268, 0], [0, 0.3, 0]], [0.128, 0.126], BELT);
  });
  const arms = [-1, 1].map(s => {
    const shoulder = node('sh' + s, spine, s * 0.235, 0.39, 0);
    part(shoulder, B => { ball(B, 0, -0.01, 0, 0.08, 0.08, 0.08, COAT); limb(B, [[0, 0, 0], [s * 0.01, -0.27, 0]], [0.075, 0.058], COAT); });
    const elbow = node('el' + s, shoulder, s * 0.01, -0.27, 0);
    part(elbow, B => { limb(B, [[0, 0.01, 0], [0, -0.21, 0]], [0.06, 0.045], COAT); limb(B, [[0, -0.19, 0], [0, -0.23, 0]], [0.05, 0.05], COAT2); ball(B, 0, -0.285, 0.005, 0.043, 0.062, 0.05, SKIN); });
    return { shoulder, elbow, s };
  });
  const legs = [-1, 1].map(s => {
    const hip = node('hp' + s, hips, s * 0.095, -0.05, 0);
    part(hip, B => limb(B, [[0, 0.02, 0], [0, -0.2, 0.004], [0, -0.42, 0]], [0.1, 0.082, 0.065], PANTS));
    const knee = node('kn' + s, hip, 0, -0.42, 0);
    part(knee, B => { limb(B, [[0, 0.01, 0], [0, -0.26, -0.004]], [0.067, 0.056], PANTS); limb(B, [[0, -0.23, 0], [0, -0.4, 0]], [0.072, 0.068], BOOT); B.rock(0, -0.42, 0.045, 0.07, 0.052, 0.14, BOOT, 2, 2, 0); });
    return { hip, knee, s };
  });

  const pose = {}; // smoothed joint angles
  const set = (key, v, k) => (pose[key] = pose[key] === undefined ? v : lerp(pose[key], v, k));
  let idle = 0, swimT = 0, visible = true;
  return {
    root,
    setVisible(v) { if (v !== visible) { visible = v; for (const m of meshes) m.isVisible = v; } },
    update(dt, p) {
      idle += dt;
      const k = 1 - Math.exp(-dt * 14);
      const sp = p.speed, run = clamp((sp - 2) / 5, 0, 1), moving = clamp(sp / 1.5, 0, 1);
      const ph = p.stepPhase * Math.PI;
      let hipY = 0.94, lean = 0, tilt = 0;
      const A = [], L = [];
      if (p.flying) {
        const fast = clamp((sp - 3) / 25, 0, 1);
        tilt = fast * 1.3; hipY = 0.94 + fast * 0.15 + Math.sin(idle * 2) * 0.03;
        for (const s of [-1, 1]) { A.push([lerp(-0.1, s > 0 ? -2.9 : 0.25, fast), s * lerp(0.4, 0.14, fast), -0.2]); L.push([s * 0.08 + 0.05, lerp(0.35, 0.1, fast)]); }
      } else if (p.swimming) {
        swimT += dt * (1.6 + sp * 1.4);
        const stroke = clamp(sp / 1.5, 0, 1);
        tilt = lerp(0.15, 1.35, stroke); hipY = lerp(0.82, 1.1, stroke);
        for (const s of [-1, 1]) {
          const w = swimT * 2 + (s > 0 ? Math.PI : 0);
          A.push([lerp(-0.5 + Math.sin(swimT * 2) * 0.3, -1.6 - Math.cos(w) * 1.5, stroke), s * lerp(0.9, 0.25, stroke), -0.4]);
          L.push([Math.sin(w * 1.6) * lerp(0.4, 0.45, stroke), 0.35 + Math.sin(w * 1.6 + 1) * 0.25]);
        }
      } else if (p.climbing) {
        lean = 0.3; hipY = 0.86;
        for (const s of [-1, 1]) { const w = ph + (s > 0 ? Math.PI : 0); A.push([-2.3 + Math.sin(w) * 0.55, s * 0.25, -0.7 - Math.cos(w) * 0.4]); L.push([-0.7 - Math.sin(w + Math.PI) * 0.55, 1.1 + Math.cos(w) * 0.4]); }
      } else if (!p.grounded && p.airTime > 0.12) {
        const up = clamp(p.vel.y / 6, -1, 1);
        lean = 0.1;
        for (const s of [-1, 1]) { A.push([-0.5 - up * 0.6, s * (0.55 - up * 0.2), -0.5]); L.push([s < 0 ? -0.65 - up * 0.2 : 0.1, s < 0 ? 1.0 : 0.45]); }
      } else {
        const crouch = p.crouching ? 1 : 0;
        lean = lerp(0.03, 0.34, run) * moving + crouch * 0.55;
        hipY = 0.94 - crouch * 0.34 + Math.abs(Math.cos(ph)) * lerp(0.035, 0.085, run) * moving - lerp(0.015, 0.04, run) * moving;
        const stride = lerp(0.48, 0.95, run) * moving;
        for (const s of [-1, 1]) {
          const w = ph + (s > 0 ? Math.PI : 0), swing = Math.sin(w);
          L.push([-swing * stride - crouch * 0.95, Math.max(0, Math.cos(w)) * lerp(0.75, 1.7, run) * moving + crouch * 1.65 + 0.04]);
          A.push([swing * stride * 0.85 * (1 - crouch * 0.4) + Math.sin(idle * 1.4) * 0.02 * (1 - moving), s * 0.1, -0.14 - run * 1.15 - Math.max(0, -swing) * 0.3 * moving - crouch * 0.4]);
        }
      }
      hips.position.y = set('hy', hipY, k);
      hips.rotation.x = set('tilt', tilt, k);
      spine.rotation.x = set('lean', lean + Math.sin(idle * 1.7) * 0.012, k);
      spine.rotation.y = set('twist', p.swimming ? 0 : Math.sin(ph) * 0.13 * moving, k);
      neck.rotation.x = set('neck', -lean * 0.7 - tilt * 0.75, k);
      neck.rotation.y = set('look', moving < 0.1 ? Math.sin(idle * 0.37) * Math.sin(idle * 0.13) * 0.6 : 0, k * 0.3);
      arms.forEach((a, i) => { a.shoulder.rotation.x = set('ax' + i, A[i][0], k); a.shoulder.rotation.z = set('az' + i, A[i][1], k); a.elbow.rotation.x = set('ae' + i, A[i][2], k); });
      legs.forEach((l, i) => { l.hip.rotation.x = set('lx' + i, L[i][0], k); l.knee.rotation.x = set('lk' + i, L[i][1], k); });
      root.position.set(p.pos.x, p.pos.y, p.pos.z);
      root.rotation.y = p.facing;
    },
  };
}
