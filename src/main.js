// Game session: wires the systems together and owns the single update loop.
import { Vector3, Matrix } from './bjs.js';
import { createRenderer, QUALITY } from './render.js';
import { createPool } from './workers.js';
import { createField, B, BIOME_NAMES } from './field.js';
import { createTerrain } from './terrain.js';
import { createVegetation } from './vegetation.js';
import { createStructures, poiName } from './structures.js';
import { inCity, GRID0, PITCH, STREET } from './city.js';
import { createSky } from './sky.js';
import { createEffects } from './effects.js';
import { createGround, createPlayer } from './player.js';
import { createCharacter } from './character.js';
import { createCameraRig } from './cameraRig.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createUI, DEFAULTS } from './ui.js';
import { hashString, clamp } from './util.js';
import { HALF } from './gen.js';

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
};
const settings = { ...DEFAULTS, ...(store.get('ih-settings') || {}) };
const audio = createAudio();
let session = null, ui = null, starting = false;
const ORDER = ['low', 'medium', 'high', 'ultra'];

function detectQuality() {
  const nav = navigator, mem = nav.deviceMemory || 8, cores = nav.hardwareConcurrency || 4;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent) || (nav.maxTouchPoints > 1 && /Macintosh/.test(nav.userAgent));
  let gpu = '';
  try { const gl = document.createElement('canvas').getContext('webgl2'); const ext = gl && gl.getExtension('WEBGL_debug_renderer_info'); gpu = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : ''; gl && gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch (e) { /* keep defaults */ }
  if (/SwiftShader|llvmpipe|Software/i.test(gpu) || mem <= 2) return 'low';
  if (mobile) return mem >= 8 && cores >= 8 ? 'high' : mem >= 4 ? 'medium' : 'low';
  if (/RTX\s?(30[6-9]|40[6-9]|50[6-9])|RX\s?(6[7-9]|7[7-9]|9)\d\d|M[2-5] (Max|Ultra)/i.test(gpu)) return 'ultra';
  if (/Intel(?!.*Arc)|UHD|Iris|Vega|Mali|Adreno/i.test(gpu) || cores <= 4) return 'medium';
  return 'high';
}
const detected = detectQuality();
const tierName = () => settings.quality === 'auto' ? detected : settings.quality;

async function createSession(seedText) {
  const old = document.getElementById('view'), canvas = old.cloneNode(false);
  old.replaceWith(canvas);
  const q = { ...QUALITY[tierName()], grassScale: settings.grass / 100 };
  let tier = tierName();
  const R = createRenderer(canvas, q);
  const { engine, scene, camera, g } = R;
  const cores = navigator.hardwareConcurrency || 4;
  const pool = createPool(__WORKER_SOURCE__, clamp(cores - 2, 1, 3));
  const seed = hashString(seedText);
  ui.loading('Shaping the land', 0.02);
  const world = await pool.generate(seed, (t, p) => ui.loading(t, p * 0.7));
  pool.share(world);
  const field = createField(world);
  ui.loading('Planting forests', 0.74);
  await new Promise(r => setTimeout(r, 30));
  const groundHeight = createGround(field);
  const terrain = createTerrain(R, pool, world);
  const veg = createVegetation(R, pool);
  const structures = createStructures(R, world, field, groundHeight, terrain, pool);
  const sky = createSky(R, field.noise, seed);
  const effects = createEffects(R, groundHeight, () => structures, (x, z) => inCity(field.city, x, z, 6));
  const gather = (x, z, out) => { veg.colliders(x, z, out); structures.colliders(x, z, out); };
  const player = createPlayer(field, groundHeight, structures, gather);
  const character = createCharacter(R, structures.material, structures.depthMaterial);
  const rig = createCameraRig(R, groundHeight, structures, gather);
  R.makeShadow(q.shadow);
  R.makePost();
  pool.run({ type: 'map', size: 640 }, 5000).then(r => r && ui.setMapImage(r));

  const riverBins = new Map();
  for (const r of world.rivers) for (const p of r) { const k = Math.floor(p.x / 64) + ':' + Math.floor(p.z / 64); let a = riverBins.get(k); if (!a) riverBins.set(k, a = []); a.push(p); }

  let mode = 'menu', discovered = new Set(), saveClock = 0, slowClock = 1, discoverClock = 0, ready = false, readyClock = 0, rippleClock = 0, rustle = 0;
  let env = { river: null, falls: null, sea: null, coast: false, biome: 2, fire: null, nearFalls: [] };
  const lights = [], fires = [];
  const spawnState = () => { player.teleport(world.spawn.x, world.spawn.z); rig.yaw = world.spawn.yaw; rig.pitch = -0.02; rig.third = false; player.facing = rig.yaw; discovered = new Set(); sky.state.time = 8.6; sky.state.weather = 'partly'; sky.state.auto = true; sky.state.nextChange = 220; sky.state.snowCover = 0; sky.snap(); };

  function load(s) {
    player.teleport(s.x, s.z, s.y); player.flying = !!s.flying; rig.yaw = s.yaw; rig.pitch = s.pitch; rig.third = !!s.third; player.facing = s.yaw;
    sky.state.time = s.time; sky.state.weather = s.weather || 'partly'; sky.state.auto = s.auto !== false; sky.snap();
    discovered = new Set(s.discovered || []);
  }
  function save() {
    const p = player.pos;
    return store.set('ih-save', { v: 1, seedText, x: p.x, y: p.y, z: p.z, yaw: rig.yaw, pitch: rig.pitch, third: rig.third, flying: player.flying, time: sky.state.time, weather: sky.state.weather, auto: sky.state.auto, discovered: [...discovered] });
  }
  const saved = store.get('ih-save');
  if (saved && saved.seedText === seedText) load(saved); else spawnState();

  function surfaceUnder() {
    const p = player.pos, s = field.sample(p.x, p.z, 0), road = s.road, water = s.water, h = s.h;
    if (player.inCave) return 'stone';
    if (p.y > h + 0.25) return 'wood';
    if (inCity(field.city, p.x, p.z)) return 'stone';
    if (water - p.y > 0.04) return 'water';
    const b = env.biome;
    if (g.uSnow > 0.35 || b === B.SNOW) return 'snow';
    if (road > 0.4) return g.uWet > 0.4 ? 'mud' : 'dirt';
    if (b === B.SWAMP || ((b === B.JUNGLE || b === B.FOREST) && g.uWet > 0.6)) return 'mud';
    if (b === B.DESERT || b === B.BEACH) return 'sand';
    if (b === B.ROCK) return 'stone';
    return 'grass';
  }

  function footfall(power) {
    const p = player.pos, surf = surfaceUnder();
    audio.footstep(surf, power);
    if (surf === 'water') { effects.splash(p.x, player.water, p.z, 0.15 + Math.min(player.speed / 14, 0.5)); terrain.addRipple(p.x, p.z, 0.9); return; }
    const wet = g.uWet > 0.25;
    if (surf === 'snow') { effects.footprint(p.x, p.z, player.facing, [0.22, 0.28, 0.42, 0.55]); effects.dust(p.x, p.y, p.z, [0.85, 0.9, 1, 0.35], 3); }
    else if (surf === 'sand') { effects.footprint(p.x, p.z, player.facing, [0.2, 0.12, 0.06, 0.4]); if (!wet) effects.dust(p.x, p.y, p.z, [0.7, 0.52, 0.3, 0.3], Math.ceil(player.speed / 2.2)); }
    else if (surf === 'mud') { effects.footprint(p.x, p.z, player.facing, [0.025, 0.016, 0.008, 0.75]); effects.dust(p.x, p.y, p.z, [0.09, 0.06, 0.03, 0.8], 2); }
    else if (surf === 'dirt' && !wet) effects.dust(p.x, p.y, p.z, [0.42, 0.31, 0.19, 0.26], Math.ceil(player.speed / 2.5));
    else if (surf === 'grass' && wet) effects.splash(p.x, p.y, p.z, 0.04);
  }

  function updateEnvironment() {
    const p = player.pos, s = field.sample(p.x, p.z, 0);
    env.biome = field.biomeAt(p.x, p.z, s.h, field.slopeOf(p.x, p.z, s.h));
    env.nearWater = s.water > s.h - 1.5 || s.river > 0.1;
    let best = 80, river = null;
    const ci = Math.floor(p.x / 64), cj = Math.floor(p.z / 64);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of riverBins.get((ci + i) + ':' + (cj + j)) || []) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < best && !q.lake) { best = d; river = { x: q.x, y: q.s, z: q.z, gain: clamp(q.w / 8, 0.35, 1) }; } }
    env.river = river;
    env.nearFalls = world.falls.map(f => [Math.hypot(f.x - p.x, f.z - p.z), f]).filter(a => a[0] < 220).sort((a, b) => a[0] - b[0]).slice(0, 3).map(a => a[1]);
    env.falls = env.nearFalls[0] ? { x: env.nearFalls[0].x, y: env.nearFalls[0].bottom, z: env.nearFalls[0].z, gain: clamp((env.nearFalls[0].top - env.nearFalls[0].bottom) / 14, 0.4, 1) } : null;
    let sea = null;
    for (const r of [8, 25, 55, 100]) { for (let a = 0; a < 8 && !sea; a++) { const x = p.x + Math.cos(a * 0.785) * r, z = p.z + Math.sin(a * 0.785) * r; if (field.baseAt(x, z) < -0.8) sea = { x, y: 0, z }; } if (sea) break; }
    env.sea = sea; env.coast = !!sea;
    lights.length = 0; fires.length = 0; structures.lightsAndFires(lights, fires);
    let bf = 40; env.fire = null;
    for (const f of fires) { const d = Math.hypot(f.x - p.x, f.z - p.z); if (d < bf) { bf = d; env.fire = f; } }
  }

  function discover() {
    const p = player.pos;
    for (let i = 0; i < world.pois.length; i++) {
      const poi = world.pois[i]; if (discovered.has(i)) continue;
      const r = poi.type === 'city' ? 150 : poi.type === 'village' ? 48 : poi.type === 'lake' ? clamp(poi.radius || 0, 30, 60) : poi.type === 'cave' ? 14 : poi.type === 'waterfall' ? 40 : 24;
      if (Math.abs(poi.x - p.x) < r && Math.abs(poi.z - p.z) < r && Math.hypot(poi.x - p.x, poi.z - p.z) < r) { discovered.add(i); ui.toast(poiName(poi)); audio.chime(); break; }
    }
  }

  function updateLights() {
    const cam = camera.position, night = g.uNight, list = [];
    for (const l of lights) {
      const k = l.always ? 1 : night; if (k < 0.05) continue;
      list.push([Math.hypot(l.x - cam.x, l.y - cam.y, l.z - cam.z) - l.r, l, k]);
    }
    if (mode === 'play' && (player.inCave || night > 0.75)) list.push([-1e9, { x: player.pos.x + Math.sin(rig.yaw) * 0.8, y: player.pos.y + 1.5, z: player.pos.z + Math.cos(rig.yaw) * 0.8, r: player.inCave ? 17 : 11, color: player.inCave ? [1.1, 0.8, 0.5] : [0.35, 0.27, 0.18] }, 1]);
    list.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < 4; i++) {
      const e = list[i];
      if (!e) { g.lightPos[i].set(0, 0, 0, 0); continue; }
      const [, l, k] = e, flick = l.r === 16 ? 0.85 + 0.15 * Math.sin(g.uTime * 11 + i) * Math.sin(g.uTime * 7.3) : 1;
      g.lightPos[i].set(l.x, l.y, l.z, l.r); g.lightCol[i].set(l.color[0] * k * flick, l.color[1] * k * flick, l.color[2] * k * flick);
    }
  }

  // ---------- adaptive quality ----------
  let dyn = 1, frames = 0, elapsed = 0, slow = 0, fps = 60;
  function applyScale() {
    const dpr = window.devicePixelRatio || 1;
    const cap = { low: 1, medium: 1.25, high: 1.5, ultra: 2 }[tier], maxPixels = { low: 0.9e6, medium: 1.6e6, high: 2.7e6, ultra: 5e6 }[tier];
    let eff = Math.min(dpr, cap) * q.scale;
    eff = Math.min(eff, Math.sqrt(maxPixels / Math.max(1, window.innerWidth * window.innerHeight)));
    eff *= (settings.renderScale / 100) * (settings.dynamic ? dyn : 1);
    engine.setHardwareScalingLevel(1 / clamp(eff, 0.3, 2));
  }
  function setTier(t) {
    tier = t; const cloudOct = q.cloudOct;
    Object.assign(q, QUALITY[t]); q.cloudOct = cloudOct;
    R.makeShadow(q.shadow); R.makePost(); veg.setQuality(); dyn = 1; applyScale();
  }
  function adapt(dt) {
    frames++; elapsed += dt;
    if (elapsed < 1.5) return;
    fps = frames / elapsed; frames = 0; elapsed = 0;
    if (!settings.dynamic || mode !== 'play' || !ready || document.hidden) return;
    const before = dyn;
    if (fps < 42) dyn = Math.max(0.6, dyn - 0.1); else if (fps > 56) dyn = Math.min(1, dyn + 0.05);
    if (dyn !== before) applyScale();
    slow = fps < 28 && dyn <= 0.61 ? slow + 1 : 0;
    if (slow >= 5 && settings.quality === 'auto' && tier !== 'low') { setTier(ORDER[ORDER.indexOf(tier) - 1]); slow = 0; ui.hint('Graphics lowered to ' + QUALITY[tier].label + ' to keep things smooth'); }
  }
  applyScale();
  const onResize = () => { engine.resize(); applyScale(); };
  window.addEventListener('resize', onResize);

  // ---------- input ----------
  const input = createInput(canvas, ui.el, {
    pause: () => { if (mode === 'play') api.pause(); else if (mode === 'paused' && (ui.screen === 'pause' || ui.screen === 'mapScreen')) api.resume(); else if (mode === 'paused') ui.show('pause'); },
    map: () => { if (mode === 'play') api.map(); else if (ui.screen === 'mapScreen') api.resume(); },
    view: () => api.view(), hud: () => api.hud(), fly: () => api.fly(),
    perf: () => { settings.perf = !settings.perf; ui.refreshSettings(); api.settingChanged('perf'); },
  }, settings);

  const api = {
    seedText,
    get hasSave() { const s = store.get('ih-save'); return !!s; },
    setMode(m) {
      mode = m; input.state.active = m === 'play';
      if (m === 'play') input.lock(); else input.unlock();
      ui.setHud(m === 'play');
    },
    play() { ui.show(null); api.setMode('play'); audio.init(); audio.resume(); },
    pause() { api.setMode('paused'); save(); ui.el.time.value = sky.state.time; ui.el.timeLabel.textContent = ui.fmtTime(sky.state.time); ui.el.weather.value = sky.state.auto ? 'auto' : sky.state.weather; ui.show('pause'); },
    resume() { api.play(); },
    map() { api.setMode('paused'); ui.show('mapScreen'); ui.drawMap(player.pos, rig.yaw, mapPlaces(), travel); },
    newGame() { spawnState(); veg.refresh(); ready = false; readyClock = 0; api.play(); save(); ui.hint(input.state.touch ? 'Left thumb moves. Drag the right side to look around.' : 'WASD to move · Shift sprint · Space jump · C crouch · V third person · F fly · M map (travel to the city) · H hide interface'); },
    view() { rig.third = !rig.third; rig.current = 1; },
    hud() { ui.toggleHud(); ui.setHud(mode === 'play'); },
    fly() {
      if (mode !== 'play') return;
      if (!player.toggleFly()) { ui.hint('There is no room to fly in here'); return; }
      if (player.flying) ui.hint(input.state.touch ? 'Flying. Left thumb moves, Up and Down change height, Sprint boosts.' : 'Flying · look to steer · Space up · C down · Shift boost · F to stop');
    },
    save,
    quit() { save(); api.setMode('menu'); ui.el.btnContinue.hidden = false; ui.show('menu'); },
    setTime(t) { sky.state.time = t; },
    setWeather(w) { sky.set(w); },
    settingChanged(key) {
      if (key === 'quality') { setTier(tierName()); }
      if (key === 'renderScale' || key === 'dynamic') { dyn = 1; applyScale(); }
      if (key === 'grass') { q.grassScale = settings.grass / 100; veg.setGrass(); }
      if (key === 'camDist') rig.distance = settings.camDist;
      if (key === 'dayMinutes') sky.state.dayMinutes = settings.dayMinutes;
      ui.setHud(mode === 'play');
    },
    debug: { player, rig, sky, world, field, structures, R, groundHeight, get fps() { return fps; }, get ready() { return ready; }, warp() { ready = false; readyClock = 0; }, terrain, veg, engine, get mode() { return mode; }, discovered: () => discovered },
    dispose() { engine.stopRenderLoop(); window.removeEventListener('resize', onResize); input.dispose(); pool.dispose(); scene.dispose(); engine.dispose(); },
  };
  // the city is always on the map, so it can be found in any world
  function mapPlaces() {
    const list = [...discovered].map(i => world.pois[i]).filter(Boolean);
    if (field.city && !list.includes(field.city)) list.push(field.city);
    return list;
  }
  function travel(poi) {
    if (poi.type === 'city') {   // arrive on a main street, looking up it into downtown
      player.teleport(poi.x + GRID0 + 2 * PITCH + STREET / 2 + 2.6, poi.z + GRID0 + 8);
      rig.yaw = 0; player.facing = 0; rig.pitch = 0.12; ready = false; readyClock = 0; veg.refresh(); api.play(); return;
    }
    const local = { village: [0, 12], cabin: [3, 11], ruins: [4, 21], lighthouse: [0, 15] }[poi.type];
    let x = poi.x + 7, z = poi.z - 9;
    if (poi.type === 'cave') { const c = structures.caves.find(c => c.poi === poi), a = c.pts[0], b = c.pts[1], l = Math.hypot(b.x - a.x, b.z - a.z); x = a.x - (b.x - a.x) / l * 7; z = a.z - (b.z - a.z) / l * 7; }
    if (local) { const c = Math.cos(poi.rot), s = Math.sin(poi.rot); x = poi.x + local[0] * c + local[1] * s; z = poi.z - local[0] * s + local[1] * c; }
    player.teleport(x, z); rig.yaw = Math.atan2(poi.x - x, poi.z - z); player.facing = rig.yaw; rig.pitch = 0.02; ready = false; readyClock = 0; veg.refresh(); api.play();
  }
  rig.distance = rig.current = settings.camDist;
  sky.state.dayMinutes = settings.dayMinutes;

  // ---------- the loop ----------
  const forward = new Vector3(), proj = new Vector3();
  let orbit = 0, last = performance.now();
  function frame() {
    const now = performance.now(), raw = (now - last) / 1000; last = now;
    const dt = clamp(raw, 0.001, 0.05), paused = mode === 'paused', wdt = paused ? 0 : dt;
    g.uTime = (g.uTime + wdt) % 3600;
    const inp = input.poll(dt);
    let events = [];
    if (mode === 'play') {
      rig.look(inp.lookX, inp.lookY);
      if (inp.zoom) { if (!rig.third && inp.zoom > 0) { rig.third = true; rig.distance = 2.2; } rig.distance = clamp(rig.distance + inp.zoom, 1.4, 11); if (rig.third && rig.distance <= 1.4 && inp.zoom < 0) rig.third = false; }
    }
    inp.lookX = inp.lookY = inp.zoom = 0;
    const p = player.pos;
    if (mode === 'play' && ready) {
      events = player.update(dt, inp, rig.yaw, rig.pitch);
      input.setFlying(player.flying);
    }
    const state = sky.update(wdt, p, (power) => audio.thunder(power));
    if (mode === 'menu') {
      orbit += dt;
      const a = rig.yaw + Math.sin(orbit * 0.05) * 0.55, y = Math.max(groundHeight(p.x, p.z), 0) + 3.4;
      camera.position.set(p.x - Math.sin(a) * 3, y, p.z - Math.cos(a) * 3); camera.rotation.set(0.03, a, 0); camera.fov = 1.1;
    } else rig.update(wdt || 0.0001, player, settings);
    g.uPlayer.set(p.x, mode === 'menu' ? -1000 : p.y, p.z);
    character.setVisible(mode !== 'menu' && rig.third);
    character.update(wdt, player);

    terrain.update(camera.position.x, camera.position.z);
    structures.update(camera.position.x, camera.position.z, (s) => { effects.spawnLoose(s); slowClock = 1; }, (s) => effects.removeLoose(s));

    slowClock += dt; if (slowClock > 0.5) { slowClock = 0; updateEnvironment(); }
    discoverClock += dt; if (discoverClock > 0.7 && mode === 'play') { discoverClock = 0; discover(); }

    const stamps = [];
    if (mode !== 'menu' && player.grounded) stamps.push([p.x, p.z, player.speed > 0.4 ? 0.65 : 0.45, player.speed > 0.4 ? 0.95 : 0.55]);
    const moveYaw = camera.rotation.y;
    veg.update(wdt, p, camera.position, moveYaw, camera.fov, engine.getAspectRatio(camera), stamps);

    // events from movement
    for (const e of events) {
      if (e === 'step') footfall(player.crouching ? 0.35 : clamp(player.speed / 5, 0.5, 1.5));
      else if (e === 'jump') audio.footstep(surfaceUnder(), 0.8);
      else if (e === 'land' || e === 'hardland') { footfall(2); footfall(1.4); rig.land = e === 'hardland' ? 0.35 : 0.14; effects.dust(p.x, p.y, p.z, [0.4, 0.33, 0.22, g.uWet > 0.3 ? 0 : 0.25], 8); }
      else if (e === 'enterwater') { effects.splash(p.x, player.water, p.z, 1.1); audio.splash(1); for (let i = 0; i < 3; i++) terrain.addRipple(p.x + i * 0.2, p.z, 1.4 - i * 0.3); }
    }
    const inWater = mode === 'play' && player.water - p.y > 0.15;
    rippleClock -= wdt;
    if (inWater && rippleClock <= 0) { rippleClock = player.speed > 0.5 ? 0.22 : 0.9; terrain.addRipple(p.x, p.z, player.speed > 0.5 ? 0.8 : 0.35); if (player.swimming && player.speed > 1.8) effects.splash(p.x, player.water, p.z, 0.12); }

    updateLights();
    if (!paused) effects.update(dt, {
      player: p, velocity: mode === 'play' ? player.vel : { x: 0, z: 0 }, onKick: (r) => audio.kick(r), biome: env.biome, night: g.uNight, rain: state.rainNow, snow: state.snowNow,
      falls: env.nearFalls, fires, wind: state.cur.wind, inCave: player.inCave, indoors: player.indoors,
    }, camera);

    camera.getDirectionToRef(Vector3.Forward(), forward);
    rustle = mode === 'play' && player.grounded && !inCity(field.city, p.x, p.z) && env.biome !== B.DESERT && env.biome !== B.SNOW && !player.inCave ? clamp(player.speed / 8, 0, 1) : 0;
    const underwater = camera.position.y < field.sample(camera.position.x, camera.position.z, 0).water && !player.inCave;
    if (!paused) audio.update(dt, {
      camera: camera.position, forward, wind: state.cur.wind + (player.flying ? clamp(player.speed / 60, 0, 1.2) : 0), rain: state.rainNow, night: g.uNight, biome: env.biome, altitude: camera.position.y,
      forest: env.biome === B.FOREST || env.biome === B.TAIGA || env.biome === B.JUNGLE ? 1 : 0.15, rustle, river: env.river, falls: env.falls, sea: env.sea, coast: env.coast, fire: env.fire,
      inCave: player.inCave, underwater, nearWater: env.nearWater, dawn: state.time > 5 && state.time < 8,
    });

    // shadows and light shafts
    const focus = new Vector3(p.x + Math.sin(moveYaw) * 18, player.flying || player.gliding ? Math.min(p.y, groundHeight(p.x, p.z) + 6) : p.y, p.z + Math.cos(moveYaw) * 18);
    R.updateShadow(focus, sky.lightDir, player.inCave ? 0 : g.uSunColor.r + g.uSunColor.g);
    R.post.underwater = underwater ? 1 : 0;
    ui.underwater(underwater && !q.post);
    if (q.post) {
      proj.copyFrom(g.uSunDir).scaleInPlace(1000).addInPlace(camera.position);
      const front = Vector3.Dot(forward, g.uSunDir);
      const sc = Vector3.Project(proj, Matrix.IdentityReadOnly, scene.getTransformMatrix(), camera.viewport.toGlobal(1, 1));
      R.post.sun.x = sc.x; R.post.sun.y = 1 - sc.y;
      R.post.sun.k = front > 0 && !player.inCave ? clamp(front - 0.3, 0, 0.7) * (1 - g.uCloud) * (1 - g.uNight) * (1.3 - clamp(sky.state.sunHeight, 0, 1)) : 0;
    }
    R.apply();
    scene.render();

    // HUD
    ui.tick(dt);
    if (mode === 'play') {
      if (settings.compass) ui.drawCompass(rig.yaw);
      if (settings.minimap && (frames & 3) === 0) ui.drawMinimap(p, rig.yaw);
      if (settings.coords) ui.el.coords.textContent = `${inCity(field.city, p.x, p.z) ? 'City' : BIOME_NAMES[env.biome]}${player.inCave ? ' · underground' : ''}\nX ${Math.round(p.x)}  Z ${Math.round(p.z)}  ·  ${Math.round(p.y)} m\n${ui.fmtTime(sky.state.time)}`;
      if (settings.perf && (frames & 15) === 0) ui.el.perf.textContent = `${Math.round(fps)} fps · ${engine.getRenderWidth()}×${engine.getRenderHeight()} · ${QUALITY[tier].label}\n${scene.getActiveMeshes().length} meshes · ${terrain.count} terrain tiles · ${veg.counts} plants · ${pool.backlog} jobs`;
      saveClock += dt; if (saveClock > 12) { saveClock = 0; save(); }
    }
    if (!ready) {
      readyClock += raw;
      ui.loading('Growing the world around you', 0.78 + Math.min(0.2, readyClock / 30));
      if ((terrain.ready(p.x, p.z) && readyClock > 0.8 && pool.backlog < 30 && structures.settled(p.x, p.z)) || readyClock > 90) { ready = true; ui.loaded(); }
    }
    adapt(raw);
  }
  engine.runRenderLoop(() => { try { frame(); } catch (err) { console.error(err); engine.stopRenderLoop(); ui.error('The game hit an error and stopped: ' + err.message); } });
  engine.onContextLostObservable.add(() => ui.hint('Graphics context lost, restoring…'));
  return api;
}

async function boot(seedText, thenPlay) {
  if (starting) return; starting = true;
  try {
    if (session) { session.dispose(); session = null; }
    ui.show(null);
    session = await createSession(seedText);
    window.__game = session;
    if (thenPlay) session.newGame(); else { session.setMode('menu'); ui.show('menu'); }
  } catch (err) { console.error(err); ui.loaded(); ui.error(err.message || String(err)); }
  starting = false;
}

function main() {
  ui = createUI(settings, {
    screen: () => {},
    sound: () => audio.init(),
    continueGame: () => {
      const s = store.get('ih-save');
      if (s && session && s.seedText !== session.seedText) boot(s.seedText, false).then(() => session && session.play());
      else session && session.play();
    },
    newGame: (seed) => { if (!session) return; if (seed === session.seedText) session.newGame(); else { try { localStorage.removeItem('ih-save'); } catch (e) { /* storage unavailable */ } boot(seed, true); } },
    resume: () => session && session.resume(),
    map: () => session && session.map(),
    view: () => session && session.view(),
    fly: () => session && session.fly(),
    hud: () => session && session.hud(),
    quit: () => session && session.quit(),
    setTime: (t) => session && session.setTime(t),
    setWeather: (w) => session && session.setWeather(w),
    fullscreen: () => { try { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen()).catch(() => ui.hint('Fullscreen is not available here')); } catch (e) { ui.hint('Fullscreen is not available here'); } },
    settingChanged: (key) => { store.set('ih-settings', settings); audio.setVolumes({ master: settings.master / 100, ambience: settings.ambience / 100, effects: settings.effects / 100 }); session && session.settingChanged(key); },
  });
  audio.setVolumes({ master: settings.master / 100, ambience: settings.ambience / 100, effects: settings.effects / 100 });
  const save = store.get('ih-save');
  ui.el.btnContinue.hidden = !save;
  ui.el.seed.value = save ? save.seedText : 'horizons';
  const persist = () => { if (session && session.debug.mode === 'play') session.save(); };
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { persist(); audio.suspend(); } else audio.resume(); });
  boot(save ? save.seedText : 'horizons', false);
}
main();
