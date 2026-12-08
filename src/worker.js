import { clamp, lerp, smooth, hash2 } from './util.js';
import { generate, SIZE, HALF, CELL, N, climate } from './gen.js';
import { createField, B } from './field.js';
import { buildJob, transferables } from './buildjob.js';
import { buildChunk, buildVeg, buildGround, buildMap } from './mesher.js';
let field = null, world = null;
onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'generate') {
      world = generate(m.seed, (text, p) => postMessage({ type: 'progress', text, p }));
      field = createField(world);
      postMessage({ type: 'world', world });
    } else if (m.type === 'init') { world = m.world; field = createField(world); }
    else if (m.type === 'building') { const r = buildJob(m.spec); postMessage({ type: 'done', id: m.id, r }, transferables(r)); }
    else if (m.type === 'chunk') { const r = buildChunk(field, m); postMessage({ type: 'done', id: m.id, r }, r.transfer); }
    else if (m.type === 'veg') { const r = buildVeg(field, world, m); postMessage({ type: 'done', id: m.id, r }, r.transfer); }
    else if (m.type === 'ground') { const r = buildGround(field, world, m); postMessage({ type: 'done', id: m.id, r }, [r.data.buffer]); }
    else if (m.type === 'map') { const r = buildMap(field, world, m.size); postMessage({ type: 'done', id: m.id, r }, [r.data.buffer]); }
  } catch (err) { postMessage({ type: 'error', id: m.id, message: String(err && err.stack || err) }); }
};
