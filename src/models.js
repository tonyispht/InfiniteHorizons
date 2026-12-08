// Procedural geometry and textures: every asset in the game is built here at load time.
import { Mesh, VertexData, VertexBuffer, RawTexture, Texture, Vector3 } from './bjs.js';
import { rng, makeNoise, clamp, lerp } from './util.js';

export class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  get count() { return this.p.length / 3; }
  vert(p, n, u, c) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.u.push(u[0], u[1]); this.c.push(c[0], c[1], c[2], c[3]); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // flat quad from 4 points
  face(pts, color, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const [a, b, , d] = pts, u = sub(b, a), v = sub(d, a), n = norm(cross(u, v)), s = this.count;
    for (let k = 0; k < 4; k++) this.vert(pts[k], n, uv[k], color);
    this.quad(s, s + 1, s + 2, s + 3);
  }
  tri(a, b, c, color) { const n = norm(cross(sub(b, a), sub(c, a))), s = this.count; for (const p of [a, b, c]) this.vert(p, n, [0, 0], color); this.i.push(s, s + 1, s + 2); }
  // tapered tube along points
  tube(pts, radii, sides, colorFn, uvRect = [0, 0, 1, 1], cap = false) {
    const start = this.count;
    let prevSide = null;
    for (let k = 0; k < pts.length; k++) {
      const dir = norm(sub(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]));
      let side = prevSide ? norm(sub(prevSide, mul(dir, dot(prevSide, dir)))) : norm(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      prevSide = side;
      const up = cross(dir, side);
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2, nr = add(mul(side, Math.cos(a)), mul(up, Math.sin(a)));
        this.vert(add(pts[k], mul(nr, radii[k])), nr, [lerp(uvRect[0], uvRect[2], s / sides), lerp(uvRect[1], uvRect[3], (k / (pts.length - 1)))], colorFn(k, pts[k]));
      }
    }
    const row = sides + 1;
    for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s < sides; s++) { const a = start + k * row + s; this.i.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); }
    if (cap) { const k = pts.length - 1, dir = norm(sub(pts[k], pts[k - 1])), c = this.count; this.vert(add(pts[k], mul(dir, radii[k] * 0.4)), dir, [uvRect[0], uvRect[1]], colorFn(k, pts[k])); for (let s = 0; s < sides; s++) this.i.push(start + k * row + s, start + k * row + s + 1, c); }
  }
  box(cx, cy, cz, sx, sy, sz, color, rotY = 0, tilt = 0) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, cr = Math.cos(rotY), sr = Math.sin(rotY), ct = Math.cos(tilt), st = Math.sin(tilt);
    const t = (x, y, z) => { const x1 = x * ct - y * st, y1 = x * st + y * ct; return [cx + x1 * cr + z * sr, cy + y1, cz - x1 * sr + z * cr]; };
    const P = [t(-hx, -hy, -hz), t(hx, -hy, -hz), t(hx, hy, -hz), t(-hx, hy, -hz), t(-hx, -hy, hz), t(hx, -hy, hz), t(hx, hy, hz), t(-hx, hy, hz)];
    for (const f of [[0, 3, 2, 1], [5, 6, 7, 4], [4, 7, 3, 0], [1, 2, 6, 5], [3, 7, 6, 2], [4, 0, 1, 5]]) this.face(f.map(k => P[k]), color);
  }
  // noisy rock blob
  rock(cx, cy, cz, rx, ry, rz, color, seed, detail = 2, rough = 0.38) {
    const noise = makeNoise(seed), rows = 4 + detail * 3, cols = 6 + detail * 4, s = this.count, pts = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const th = (j / rows) * Math.PI, ph = ((i % cols) / cols) * Math.PI * 2, d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      let r = 1 + noise(d[0] * 1.7 + d[1] * 1.3 + 5, d[2] * 1.7 - d[1]) * rough * 1.6 + noise(d[0] * 4.1 - d[1] * 3, d[2] * 4.1 + 9) * rough * 0.6;
      r = Math.round(r * 7) / 7 * 0.45 + r * 0.55;
      pts.push([cx + d[0] * rx * r, cy + d[1] * ry * r, cz + d[2] * rz * r]);
    }
    const row = cols + 1;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const k = j * row + i, a = pts[j * row + ((i + 1) % cols)], b = pts[j * row + ((i - 1 + cols) % cols)], c = pts[Math.min(j + 1, rows) * row + i], d = pts[Math.max(j - 1, 0) * row + i];
      let n = norm(cross(sub(a, b), sub(c, d)));
      const out = sub(pts[k], [cx, cy, cz]); if (j === 0 || j === rows) n = norm(out); else if (dot(n, out) < 0) n = mul(n, -1);
      const shade = 0.72 + 0.28 * clamp((pts[k][1] - cy) / ry + 0.6, 0, 1);
      this.vert(pts[k], n, [0, 0], [color[0] * shade, color[1] * shade, color[2] * shade, color[3]]);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = s + j * row + i; this.i.push(a, a + row, a + 1, a + 1, a + row, a + row + 1); }
  }
  mesh(name, scene) {
    const m = new Mesh(name, scene), vd = new VertexData();
    vd.positions = this.p; vd.normals = this.n; vd.uvs = this.u; vd.colors = this.c; vd.indices = this.i;
    vd.applyToMesh(m); m.useVertexColors = true; m.hasVertexAlpha = false; m.isPickable = false;
    return m;
  }
}
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Instanced mesh helper: two vec4 per instance
export function instanced(mesh, capacity) {
  const engine = mesh.getEngine(), a = new Float32Array(capacity * 4), b = new Float32Array(capacity * 4);
  const va = new VertexBuffer(engine, a, 'iPos', true, false, 4, true), vb = new VertexBuffer(engine, b, 'iRot', true, false, 4, true);
  mesh.setVerticesBuffer(va); mesh.setVerticesBuffer(vb);
  mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true; mesh.setEnabled(false);
  return { mesh, a, b, capacity, n: 0, begin() { this.n = 0; }, end() { if (this.n) { va.updateDirectly(a.subarray(0, this.n * 4), 0); vb.updateDirectly(b.subarray(0, this.n * 4), 0); mesh.forcedInstanceCount = this.n; } mesh.setEnabled(this.n > 0); } };
}

// ---------- textures ----------
export function detailTexture(scene, size = 256) {
  const noise = makeNoise(99), data = new Uint8Array(size * size * 4);
  const tile = (x, y, f) => { // periodic fbm
    let s = 0, a = 0.5;
    for (let o = 0; o < 4; o++) {
      const u = (x / size) * f, v = (y / size) * f, wu = x / size, wv = y / size;
      s += a * (noise(u, v) * (1 - wu) * (1 - wv) + noise(u - f, v) * wu * (1 - wv) + noise(u, v - f) * (1 - wu) * wv + noise(u - f, v - f) * wu * wv);
      f *= 2; a *= 0.55;
    }
    return s;
  };
  const A = new Float32Array(size * size), Bc = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { A[y * size + x] = tile(x, y, 8); Bc[y * size + x] = tile(x, y, 5); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = y * size + x, dx = A[y * size + (x + 1) % size] - A[y * size + (x + size - 1) % size], dy = A[((y + 1) % size) * size + x] - A[((y + size - 1) % size) * size + x];
    data[k * 4] = clamp(128 - dx * 520, 0, 255); data[k * 4 + 1] = clamp(128 - dy * 520, 0, 255);
    data[k * 4 + 2] = clamp(128 + A[k] * 240, 0, 255); data[k * 4 + 3] = clamp(128 + Bc[k] * 260, 0, 255);
  }
  const t = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel = 4;
  return t;
}

// Leaf/bark atlas: 4x4 cells painted on a canvas
export const CELLS = { OAK: 0, BIRCH: 1, PINE: 2, PALM: 3, JUNGLE: 4, FERN: 5, BUSH: 6, REED: 7, BARK: 8, BIRCHBARK: 9, PALMBARK: 10, CACTUS: 11, DRY: 12 };
export function uvRect(cell, pad = 0.004) { const x = (cell % 4) / 4, y = Math.floor(cell / 4) / 4; return [x + pad, y + pad, x + 0.25 - pad, y + 0.25 - pad]; }
let atlasCanvas = null;
export function atlasTexture(scene, size = 1024) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d', { willReadFrequently: true });
  const C = size / 4, R = rng(7), avg = [];
  const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
  function cell(i, color, draw) { avg[i] = color; g.save(); g.translate((i % 4) * C, Math.floor(i / 4) * C); g.beginPath(); g.rect(0, 0, C, C); g.clip(); draw(); g.restore(); }
  function leaf(x, y, len, wid, ang, fill) { g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = fill; g.beginPath(); g.moveTo(-len / 2, 0); g.quadraticCurveTo(0, -wid, len / 2, 0); g.quadraticCurveTo(0, wid, -len / 2, 0); g.fill(); g.strokeStyle = 'rgba(30,50,10,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-len / 2, 0); g.lineTo(len / 2, 0); g.stroke(); g.restore(); }
  function cluster(n, len, wid, hue, sat, l0, lr) {
    for (let k = 0; k < n; k++) {
      const a = R() * 6.28, r = Math.sqrt(R()) * C * 0.4, x = C / 2 + Math.cos(a) * r, y = C / 2 + Math.sin(a) * r * 0.9;
      leaf(x, y, len * (0.7 + R() * 0.6), wid * (0.8 + R() * 0.5), a + (R() - 0.5) * 1.6, hsl(hue + R() * 22 - 11, sat, l0 + (k / n) * lr + R() * 7));
    }
  }
  cell(0, [74, 108, 40], () => cluster(170, C * 0.15, C * 0.055, 88, 46, 19, 17));
  cell(1, [128, 156, 54], () => cluster(150, C * 0.11, C * 0.05, 72, 52, 28, 22));
  cell(2, [40, 74, 46], () => { // conifer bough
    for (let k = 0; k < 520; k++) { const t = R(), x = C * 0.04 + t * C * 0.92, half = C * 0.4 * (1 - t * 0.82), y = C / 2 + (R() - 0.5) * half * 0.5; g.strokeStyle = hsl(128 + R() * 30, 34, 15 + R() * 20); g.lineWidth = 2.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + C * 0.07, y + (R() - 0.5) * half * 2); g.stroke(); }
    g.strokeStyle = '#3b2c1c'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, C / 2); g.lineTo(C * 0.9, C / 2); g.stroke();
  });
  const frond = (hue, sat, l, n, spread) => { for (let k = 0; k < n; k++) { const t = k / n, x = t * C * 0.94 + C * 0.03, len = C * spread * Math.sin(Math.PI * (t * 0.85 + 0.1)); for (const s of [-1, 1]) leaf(x + len * 0.28, C / 2 + s * len * 0.42, len, C * 0.028, s * 1.05, hsl(hue + R() * 14, sat, l + R() * 10)); } g.strokeStyle = hsl(hue - 20, 40, 26); g.lineWidth = 4; g.beginPath(); g.moveTo(0, C / 2); g.lineTo(C, C / 2); g.stroke(); };
  cell(3, [84, 128, 44], () => frond(86, 50, 26, 30, 0.5));
  cell(4, [48, 104, 40], () => cluster(70, C * 0.27, C * 0.1, 112, 48, 16, 20));
  cell(5, [70, 122, 40], () => frond(98, 50, 24, 20, 0.42));
  cell(6, [86, 112, 46], () => { cluster(190, C * 0.09, C * 0.04, 84, 40, 22, 18); for (let k = 0; k < 14; k++) { g.fillStyle = hsl(340 + R() * 30, 55, 55); g.beginPath(); g.arc(C * 0.2 + R() * C * 0.6, C * 0.2 + R() * C * 0.6, 3, 0, 7); g.fill(); } });
  cell(7, [130, 134, 66], () => { for (let k = 0; k < 26; k++) { const x = C * 0.12 + R() * C * 0.76; g.strokeStyle = hsl(60 + R() * 30, 36, 28 + R() * 18); g.lineWidth = 4; g.beginPath(); g.moveTo(x, C); const tx = x + (R() - 0.5) * C * 0.3, ty = R() * C * 0.4; g.quadraticCurveTo(x, C * 0.55, tx, ty); g.stroke(); if (R() < 0.3) { g.fillStyle = '#5a3a22'; g.fillRect(tx - 4, ty, 8, 26); } } });
  const bark = (base, line, n, horiz) => { g.fillStyle = base; g.fillRect(0, 0, C, C); for (let k = 0; k < n; k++) { g.strokeStyle = line[(R() * line.length) | 0]; g.lineWidth = 1 + R() * 4; const x = R() * C, y = R() * C; g.beginPath(); g.moveTo(x, y); if (horiz) g.lineTo(x + 10 + R() * 40, y + R() * 4 - 2); else g.lineTo(x + R() * 8 - 4, y + 14 + R() * 60); g.stroke(); } };
  cell(8, [92, 70, 50], () => bark('#59452f', ['#35281a', '#6e5840', '#463522', '#7a674c'], 520, false));
  cell(9, [206, 204, 194], () => bark('#cfccc0', ['#e8e6dc', '#33302b', '#b5b2a6', '#dedbd0'], 190, true));
  cell(10, [130, 104, 70], () => bark('#85694a', ['#5d4830', '#a48660', '#6d5438'], 260, true));
  cell(11, [76, 118, 62], () => { g.fillStyle = '#4c763e'; g.fillRect(0, 0, C, C); for (let x = 8; x < C; x += C / 10) { g.fillStyle = '#35592c'; g.fillRect(x, 0, 6, C); for (let y = 4; y < C; y += 17) { g.fillStyle = '#e8dfae'; g.fillRect(x + 12, y, 2, 4); } } });
  cell(12, [150, 124, 78], () => { for (let k = 0; k < 120; k++) { g.strokeStyle = hsl(34 + R() * 20, 34, 28 + R() * 24); g.lineWidth = 2; const a = R() * 6.28; g.beginPath(); g.moveTo(C / 2, C * 0.7); g.quadraticCurveTo(C / 2 + Math.cos(a) * C * 0.2, C / 2, C / 2 + Math.cos(a) * C * 0.45 * R(), C / 2 + Math.sin(a) * C * 0.45); g.stroke(); } });
  atlasCanvas = cv;
  // give transparent texels the cell colour so mipmaps do not darken edges
  const img = g.getImageData(0, 0, size, size), d = img.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4;
    if (d[k + 3] < 90) { const c = avg[Math.floor(y / C) * 4 + Math.floor(x / C)]; if (c) { d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; } }
  }
  const t = RawTexture.CreateRGBATexture(new Uint8Array(d.buffer), size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.anisotropicFilteringLevel = 4;
  return t;
}

// ---------- plants ----------
// color attribute: r = wind flex, g = flutter, b = ambient occlusion, a = 1 for foliage
function foliageCard(B, c, right, up, rect, flex, flutter, ao, canopy) {
  const s = B.count, pts = [sub(sub(c, right), up), sub(add(c, right), up), add(add(c, right), up), add(sub(c, right), up)];
  const uv = [[rect[0], rect[3]], [rect[2], rect[3]], [rect[2], rect[1]], [rect[0], rect[1]]];
  for (let k = 0; k < 4; k++) {
    const nrm = norm(add(mul(norm(sub(pts[k], canopy)), 1), [0, 0.55, 0]));
    B.vert(pts[k], nrm, uv[k], [flex, flutter * (k >= 2 ? 1 : 0.5), ao, 1]);
  }
  B.quad(s, s + 1, s + 2, s + 3);
}
const trunkColor = (h) => (k, p) => [clamp(p[1] / h, 0, 1), 0, 0.55 + 0.45 * clamp(p[1] / h, 0, 1), 0];

export function makePlant(kind, lod, seed = 1) {
  const R = rng(seed * 977 + kind), B = new Builder(), low = lod > 0;
  const randDir = () => { const a = R() * 6.28, y = R() * 2 - 1, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  function canopyBlob(center, rx, ry, count, size, rect, H) {
    for (let k = 0; k < count; k++) {
      const d = randDir(), r = 0.45 + R() * 0.6, c = [center[0] + d[0] * rx * r, center[1] + d[1] * ry * r, center[2] + d[2] * rx * r];
      const nrm = norm(add(randDir(), mul(d, 0.8))), right = norm(cross(nrm, [0, 1, 0.01])), up = cross(right, nrm), s = size * (0.75 + R() * 0.5);
      foliageCard(B, c, mul(right, s), mul(up, s), rect, clamp(c[1] / H, 0, 1), 0.8, clamp(0.55 + d[1] * 0.3 + r * 0.2, 0.35, 1), center);
    }
  }
  const trunk = (pts, radii, rect, H) => B.tube(pts, radii, low ? 4 : 8, trunkColor(H), rect);
  if (kind === 0 || kind === 1) { // oak, birch
    const birch = kind === 1, H = birch ? 9.5 : 8.5, rect = uvRect(birch ? CELLS.BIRCHBARK : CELLS.BARK), leaves = uvRect(birch ? CELLS.BIRCH : CELLS.OAK);
    const bend = [(R() - 0.5) * 0.7, 0, (R() - 0.5) * 0.7];
    const T = [[0, 0, 0], [bend[0] * 0.2, H * 0.28, bend[2] * 0.2], [bend[0] * 0.6, H * 0.55, bend[2] * 0.6], [bend[0], H * 0.84, bend[2]]];
    trunk(T, birch ? [0.2, 0.16, 0.11, 0.04] : [0.44, 0.3, 0.2, 0.07], rect, H);
    if (!low) for (let k = 0; k < 5; k++) { const a = R() * 6.28, y = 0.05 + R() * 0.25; B.tube([[0, 0.55, 0], [Math.cos(a) * (0.55 + y), -0.12, Math.sin(a) * (0.55 + y)]], [birch ? 0.08 : 0.17, 0.03], 4, trunkColor(H), rect); }
    const blobs = birch ? 6 : 7;
    for (let k = 0; k < blobs; k++) {
      const a = (k / blobs) * 6.28 + R(), spread = (birch ? 1.2 : 2.4) * (0.5 + R() * 0.6), y = H * (birch ? 0.55 + 0.45 * (k / blobs) : 0.62 + R() * 0.3);
      const c = k === blobs - 1 ? [bend[0], H * 0.98, bend[2]] : [Math.cos(a) * spread + bend[0] * 0.5, y, Math.sin(a) * spread + bend[2] * 0.5];
      if (!low) trunk([[bend[0] * 0.5, y - H * 0.24, bend[2] * 0.5], [c[0] * 0.55, y - H * 0.08, c[2] * 0.55], c], [birch ? 0.07 : 0.14, 0.07, 0.025], rect, H);
      canopyBlob(c, birch ? 1.15 : 1.75, birch ? 1.1 : 1.35, low ? 6 : 24, (low ? 1.4 : 0.72) * (birch ? 0.8 : 1), leaves, H);
    }
  } else if (kind === 2) { // pine
    const H = 12, rect = uvRect(CELLS.BARK), bough = uvRect(CELLS.PINE);
    trunk([[0, 0, 0], [0, H * 0.5, 0], [0, H * 0.97, 0]], [0.3, 0.17, 0.02], rect, H);
    const tiers = low ? 6 : 13;
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers, y = H * (0.18 + 0.78 * f), len = 3.1 * (1 - f) + 0.55, n = low ? 4 : 7;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 6.28 + t * 2.4 + R() * 0.3, dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
        const droop = -0.32 - R() * 0.2, along = norm([dir[0], droop, dir[2]]), c = [dir[0] * len * 0.5, y + droop * len * 0.5 + R() * 0.25, dir[2] * len * 0.5];
        foliageCard(B, c, mul(along, len * 0.55), mul(norm(add(side, [0, (R() - 0.5) * 0.7, 0])), len * (low ? 0.48 : 0.34)), bough, clamp(y / H, 0, 1), 0.35, 0.5 + f * 0.45, [0, y - 1.5, 0]);
      }
    }
    foliageCard(B, [0, H * 0.97, 0], [0.4, 0, 0], [0, 0.8, 0], uvRect(CELLS.OAK), 1, 0.3, 1, [0, H - 2, 0]);
  } else if (kind === 3) { // jungle giant
    const H = 15, rect = uvRect(CELLS.BARK), leaves = uvRect(CELLS.JUNGLE);
    trunk([[0, 0, 0], [0.1, H * 0.35, 0.05], [-0.1, H * 0.7, 0], [0, H * 0.86, 0]], [0.55, 0.3, 0.22, 0.1], rect, H);
    for (let k = 0; k < (low ? 3 : 6); k++) { const a = k * 1.05 + R(); B.tube([[0, 2.4, 0], [Math.cos(a) * 1.3, -0.2, Math.sin(a) * 1.3]], [0.2, 0.05], 3, trunkColor(H), rect); }
    for (let k = 0; k < 6; k++) { const a = k * 1.05 + R(), s = k === 5 ? 0 : 2.4 + R() * 1.6, c = [Math.cos(a) * s, H * (0.84 + R() * 0.14), Math.sin(a) * s]; if (!low) trunk([[0, H * 0.7, 0], c], [0.16, 0.04], rect, H); canopyBlob(c, 2.4, 1.0, low ? 6 : 17, low ? 1.9 : 1.15, leaves, H); }
    if (!low) for (let k = 0; k < 5; k++) { const y = 3 + R() * 6, a = R() * 6.28; canopyBlob([Math.cos(a) * 0.5, y, Math.sin(a) * 0.5], 0.5, 0.9, 4, 0.55, leaves, H); }
  } else if (kind === 4) { // palm
    const H = 8.5, rect = uvRect(CELLS.PALMBARK), leaf = uvRect(CELLS.PALM), lean = 1.4 + R();
    const T = []; for (let k = 0; k <= 5; k++) { const f = k / 5; T.push([lean * f * f, H * f, 0]); }
    trunk(T, [0.3, 0.23, 0.2, 0.18, 0.17, 0.15], rect, H);
    const top = T[5];
    for (let k = 0; k < (low ? 7 : 12); k++) {
      const a = k * 2.399, dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]], up0 = 0.9 - (k % 4) * 0.35, segs = low ? 2 : 4, L = 4.2;
      let prev = top;
      for (let s = 0; s < segs; s++) {
        const f = (s + 1) / segs, p = [top[0] + dir[0] * L * f, top[1] + L * (up0 * f - 0.9 * f * f), top[2] + dir[2] * L * f];
        const w = 0.85, u0 = lerp(leaf[0], leaf[2], s / segs), u1 = lerp(leaf[0], leaf[2], f), st = B.count;
        const nrm = norm(add(cross(sub(p, prev), side), [0, 0.4, 0])), n2 = nrm[1] < 0 ? mul(nrm, -1) : nrm;
        const col = fl => [1, fl, 0.85, 1];
        B.vert(sub(prev, mul(side, w)), n2, [u0, leaf[1]], col(f - 1 / segs)); B.vert(add(prev, mul(side, w)), n2, [u0, leaf[3]], col(f - 1 / segs));
        B.vert(add(p, mul(side, w)), n2, [u1, leaf[3]], col(f)); B.vert(sub(p, mul(side, w)), n2, [u1, leaf[1]], col(f));
        B.quad(st, st + 1, st + 2, st + 3); prev = p;
      }
    }
  } else if (kind === 5) { // cactus
    const rect = uvRect(CELLS.CACTUS), col = () => [0, 0, 0.85, 0], sides = low ? 6 : 10;
    B.tube([[0, 0, 0], [0, 1.5, 0], [0, 3.4, 0], [0, 4.1, 0]], [0.3, 0.34, 0.3, 0.2], sides, col, rect, true);
    for (const [s, y, h] of [[1, 1.6, 1.4], [-1, 2.2, 1.1]]) B.tube([[0, y, 0], [s * 0.6, y + 0.05, 0], [s * 0.85, y + 0.4, 0], [s * 0.86, y + h, 0]], [0.18, 0.2, 0.2, 0.15], sides, col, rect, true);
  } else if (kind === 6) { // dead tree
    const H = 6.5, rect = uvRect(CELLS.BARK), col = (k, p) => [p[1] / H * 0.5, 0, 0.9, 0];
    B.tube([[0, 0, 0], [0.15, H * 0.4, 0], [-0.1, H * 0.75, 0.1], [0.1, H, 0]], [0.3, 0.2, 0.12, 0.02], low ? 4 : 7, col, rect);
    for (let k = 0; k < (low ? 4 : 9); k++) { const a = R() * 6.28, y = H * (0.35 + R() * 0.55), L = 0.8 + R() * 1.6; B.tube([[0, y, 0], [Math.cos(a) * L * 0.6, y + L * 0.3, Math.sin(a) * L * 0.6], [Math.cos(a) * L, y + L * 0.75, Math.sin(a) * L]], [0.09, 0.05, 0.012], 4, col, rect); }
  } else if (kind === 7) { // bush
    canopyBlob([0, 0.55, 0], 0.8, 0.5, low ? 8 : 30, 0.42, uvRect(CELLS.BUSH), 2.5);
  } else if (kind === 8) { // fern
    const rect = uvRect(CELLS.FERN);
    for (let k = 0; k < 8; k++) {
      const a = k * 0.785 + R() * 0.4, dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2] * 0.28, 0, dir[0] * 0.28], L = 0.8 + R() * 0.5;
      let prev = [0, 0.05, 0];
      for (let s = 0; s < 3; s++) {
        const f = (s + 1) / 3, p = [dir[0] * L * f, 0.05 + L * (1.25 * f - 0.95 * f * f), dir[2] * L * f], st = B.count, u0 = lerp(rect[0], rect[2], s / 3), u1 = lerp(rect[0], rect[2], f);
        const col = fl => [0.1, fl * 0.7, 0.55 + fl * 0.45, 1];
        B.vert(sub(prev, side), [0, 1, 0], [u0, rect[1]], col(s / 3)); B.vert(add(prev, side), [0, 1, 0], [u0, rect[3]], col(s / 3));
        B.vert(add(p, side), [dir[0] * 0.4, 0.9, dir[2] * 0.4], [u1, rect[3]], col(f)); B.vert(sub(p, side), [dir[0] * 0.4, 0.9, dir[2] * 0.4], [u1, rect[1]], col(f));
        B.quad(st, st + 1, st + 2, st + 3); prev = p;
      }
    }
  } else if (kind === 11) { // reeds
    const rect = uvRect(CELLS.REED);
    for (let k = 0; k < 3; k++) { const a = k * 1.047, right = [Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55], s = B.count; const pts = [mul(right, -1), right, add(right, [0, 1.5, 0]), add(mul(right, -1), [0, 1.5, 0])], uv = [[rect[0], rect[3]], [rect[2], rect[3]], [rect[2], rect[1]], [rect[0], rect[1]]]; for (let i = 0; i < 4; i++) B.vert(pts[i], [0, 1, 0], uv[i], [i > 1 ? 0.55 : 0, i > 1 ? 0.5 : 0, i > 1 ? 1 : 0.5, 1]); B.quad(s, s + 1, s + 2, s + 3); }
  }
  return B;
}

// Distant trees: paint each model's own geometry into a billboard cell
export function impostorAtlas(scene, models) {
  const W = 128, H = 256, cv = document.createElement('canvas'); cv.width = W * 8; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true });
  const info = [];
  models.forEach((B, kind) => {
    let maxY = 1, maxR = 0.5;
    for (let i = 0; i < B.p.length; i += 3) { maxY = Math.max(maxY, B.p[i + 1]); maxR = Math.max(maxR, Math.abs(B.p[i]), Math.abs(B.p[i + 2])); }
    info[kind] = { h: maxY, w: maxR * 2 };
    g.save(); g.translate(kind * W, 0); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    const sx = x => W / 2 + (x / maxR) * W * 0.49, sy = y => H - (y / maxY) * H * 0.98;
    const tris = [];
    for (let t = 0; t < B.i.length; t += 3) { const a = B.i[t], b = B.i[t + 1], c = B.i[t + 2]; tris.push([a, b, c, B.p[a * 3 + 2] + B.p[b * 3 + 2] + B.p[c * 3 + 2]]); }
    tris.sort((a, b) => a[3] - b[3]);
    const AS = atlasCanvas.width;
    for (const [a, b, c] of tris) {
      const P = [a, b, c].map(k => [sx(B.p[k * 3]), sy(B.p[k * 3 + 1])]), U = [a, b, c].map(k => [B.u[k * 2] * AS, B.u[k * 2 + 1] * AS]);
      const det = (U[1][0] - U[0][0]) * (U[2][1] - U[0][1]) - (U[2][0] - U[0][0]) * (U[1][1] - U[0][1]);
      if (Math.abs(det) < 1e-4) continue;
      const m11 = ((P[1][0] - P[0][0]) * (U[2][1] - U[0][1]) - (P[2][0] - P[0][0]) * (U[1][1] - U[0][1])) / det, m12 = ((P[1][1] - P[0][1]) * (U[2][1] - U[0][1]) - (P[2][1] - P[0][1]) * (U[1][1] - U[0][1])) / det;
      const m21 = ((P[2][0] - P[0][0]) * (U[1][0] - U[0][0]) - (P[1][0] - P[0][0]) * (U[2][0] - U[0][0])) / det, m22 = ((P[2][1] - P[0][1]) * (U[1][0] - U[0][0]) - (P[1][1] - P[0][1]) * (U[2][0] - U[0][0])) / det;
      g.save(); g.beginPath(); g.moveTo(P[0][0], P[0][1]); g.lineTo(P[1][0], P[1][1]); g.lineTo(P[2][0], P[2][1]); g.closePath(); g.clip();
      g.setTransform(m11, m12, m21, m22, kind * W + P[0][0] - m11 * U[0][0] - m21 * U[0][1], P[0][1] - m12 * U[0][0] - m22 * U[0][1]);
      g.drawImage(atlasCanvas, 0, 0); g.restore();
    }
    g.restore();
  });
  const img = g.getImageData(0, 0, W * 8, H), d = img.data;
  for (let cellX = 0; cellX < 8; cellX++) {
    let r = 0, gg = 0, b = 0, n = 0;
    for (let y = 0; y < H; y++) for (let x = cellX * W; x < (cellX + 1) * W; x++) { const k = (y * W * 8 + x) * 4; if (d[k + 3] > 200) { r += d[k]; gg += d[k + 1]; b += d[k + 2]; n++; } }
    if (!n) continue;
    for (let y = 0; y < H; y++) for (let x = cellX * W; x < (cellX + 1) * W; x++) { const k = (y * W * 8 + x) * 4; if (d[k + 3] < 90) { d[k] = r / n; d[k + 1] = gg / n; d[k + 2] = b / n; } }
  }
  // flip so v=1 is the tree top
  const flipped = new Uint8Array(d.length), row = W * 8 * 4;
  for (let y = 0; y < H; y++) flipped.set(d.subarray(y * row, (y + 1) * row), (H - 1 - y) * row);
  const tex = RawTexture.CreateRGBATexture(flipped, W * 8, H, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return { tex, info };
}
export { norm, cross, sub, add, mul };
