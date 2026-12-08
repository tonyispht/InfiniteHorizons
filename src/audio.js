// All sound is synthesised with Web Audio: beds, positional sources and one-shots.
import { clamp, rng } from './util.js';

export function createAudio() {
  let ctx = null, master, ambBus, fxBus, noiseBuf, beds = null, timers = { bird: 2, cricket: 0.5, owl: 8, frog: 3, drip: 2, gull: 5, crackle: 0.1, rustle: 0 };
  const rn = rng(1234), volumes = { master: 0.8, ambience: 0.8, effects: 0.8 };

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { ctx = new AC(); } catch (e) { return; }
    master = ctx.createGain(); const comp = ctx.createDynamicsCompressor(); master.connect(comp); comp.connect(ctx.destination);
    ambBus = ctx.createGain(); fxBus = ctx.createGain(); ambBus.connect(master); fxBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); let brown = 0;
    for (let i = 0; i < d.length; i++) { const w = rn() * 2 - 1; brown = (brown + 0.02 * w) / 1.02; d[i] = w * 0.5 + brown * 2.2; }
    setVolumes(volumes);
    beds = {
      wind: bed('bandpass', 380, 0.5, ambBus), howl: bed('bandpass', 750, 6, ambBus), leaves: bed('highpass', 3200, 0.4, ambBus),
      rain: bed('highpass', 900, 0.3, ambBus), rainLow: bed('lowpass', 600, 0.4, ambBus), under: bed('lowpass', 260, 1, ambBus),
      river: bed('bandpass', 900, 0.45, panner(ambBus, 6)), falls: bed('lowpass', 1500, 0.3, panner(ambBus, 12)), sea: bed('lowpass', 700, 0.3, panner(ambBus, 14)),
    };
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
  function panner(out, ref) {
    const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.3; p.maxDistance = 400; p.connect(out); return p;
  }
  function place(p, x, y, z) { if (p.positionX) { const t = ctx.currentTime; p.positionX.setTargetAtTime(x, t, 0.08); p.positionY.setTargetAtTime(y, t, 0.08); p.positionZ.setTargetAtTime(-z, t, 0.08); } else p.setPosition(x, y, -z); }
  function bed(type, freq, q, out) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true; src.playbackRate.value = 0.8 + rn() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(out); src.start(0, rn() * 3);
    return { f, g, out, set(v, fr) { const t = ctx.currentTime; g.gain.setTargetAtTime(v, t, 0.25); if (fr) f.frequency.setTargetAtTime(fr, t, 0.25); } };
  }
  function setVolumes(v) { Object.assign(volumes, v); if (!ctx) return; master.gain.value = volumes.master; ambBus.gain.value = volumes.ambience; fxBus.gain.value = volumes.effects; }

  function burst({ type = 'bandpass', freq = 1000, q = 1, dur = 0.12, gain = 0.3, attack = 0.005, out = fxBus, to = 0, delay = 0, rate = 1 }) {
    const t = ctx.currentTime + delay, src = ctx.createBufferSource(); src.buffer = noiseBuf; src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q; if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(out); src.start(t, rn() * 2.5); src.stop(t + dur + 0.05);
  }
  function tone({ freq, to, dur, gain, delay = 0, out = ambBus, type = 'sine', attack = 0.012 }) {
    const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  // a one-shot positional emitter somewhere around the listener
  function around(L, min, max, up, ref = 7) { const a = rn() * 6.28, d = min + rn() * (max - min), p = panner(ambBus, ref); place(p, L.x + Math.cos(a) * d, L.y + up, L.z + Math.sin(a) * d); if (p.positionX) { p.positionX.value = L.x + Math.cos(a) * d; p.positionY.value = L.y + up; p.positionZ.value = -(L.z + Math.sin(a) * d); } setTimeout(() => p.disconnect(), 6000); return p; }

  function footstep(surface, power) {
    if (!ctx) return;
    const v = 0.14 * power, j = 0.85 + rn() * 0.3;
    if (surface === 'grass') { burst({ type: 'highpass', freq: 2200 * j, dur: 0.17, gain: v * 0.55, attack: 0.03 }); burst({ type: 'lowpass', freq: 240, dur: 0.09, gain: v * 1.1 }); }
    else if (surface === 'snow') { for (let i = 0; i < 4; i++) burst({ freq: 1500 * j + i * 260, q: 2.5, dur: 0.05, gain: v * 0.8, delay: i * 0.028 }); }
    else if (surface === 'sand') burst({ type: 'bandpass', freq: 900 * j, q: 0.6, dur: 0.18, gain: v * 0.8, attack: 0.04 });
    else if (surface === 'stone') { burst({ freq: 1700 * j, q: 3, dur: 0.055, gain: v * 1.2 }); burst({ type: 'lowpass', freq: 400, dur: 0.07, gain: v }); }
    else if (surface === 'wood') { tone({ freq: 150 * j, to: 90, dur: 0.12, gain: v * 1.3, out: fxBus }); burst({ freq: 800, q: 2, dur: 0.05, gain: v * 0.6 }); }
    else if (surface === 'mud') burst({ type: 'lowpass', freq: 900 * j, to: 180, dur: 0.2, gain: v * 1.5, attack: 0.025 });
    else if (surface === 'water') { burst({ freq: 1100 * j, q: 0.7, dur: 0.28, gain: v * 1.4, attack: 0.02, to: 2600 }); tone({ freq: 380 * j, to: 900, dur: 0.08, gain: v * 0.25, out: fxBus }); }
    else burst({ type: 'lowpass', freq: 700 * j, dur: 0.11, gain: v * 1.2 });
  }

  return {
    init, setVolumes, footstep,
    get ready() { return !!ctx; },
    splash(power) { if (!ctx) return; burst({ type: 'lowpass', freq: 2600, to: 400, dur: 0.7, gain: 0.35 * power }); burst({ type: 'highpass', freq: 3000, dur: 0.45, gain: 0.12 * power, delay: 0.05 }); },
    kick(size) { if (!ctx) return; burst({ freq: 2400 - size * 4000, q: 5, dur: 0.06, gain: 0.1 + size * 0.3 }); burst({ freq: 1800, q: 4, dur: 0.04, gain: 0.07, delay: 0.09 }); },
    thunder(power) { if (!ctx) return; burst({ type: 'lowpass', freq: 600, to: 70, dur: 3.8, gain: 0.9 * power, attack: 0.04, out: ambBus, rate: 0.5 }); burst({ type: 'bandpass', freq: 900, q: 0.4, dur: 0.5, gain: 0.35 * power, out: ambBus }); burst({ type: 'lowpass', freq: 200, dur: 2.5, gain: 0.6 * power, delay: 0.7, out: ambBus, rate: 0.4 }); },
    chime() { if (!ctx) return; [523, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 1.8, gain: 0.05, delay: i * 0.14, out: fxBus })); },
    suspend() { if (ctx) ctx.suspend().catch(() => {}); },
    resume() { if (ctx) ctx.resume().catch(() => {}); },
    update(dt, e) {
      if (!ctx || ctx.state !== 'running') return;
      const L = ctx.listener, pos = e.camera, f = e.forward, t = ctx.currentTime;
      if (L.positionX) { for (const [p, v] of [[L.positionX, pos.x], [L.positionY, pos.y], [L.positionZ, -pos.z]]) p.setTargetAtTime(v, t, 0.03); L.forwardX.setTargetAtTime(f.x, t, 0.03); L.forwardY.setTargetAtTime(f.y, t, 0.03); L.forwardZ.setTargetAtTime(-f.z, t, 0.03); L.upY.value = 1; }
      else { L.setPosition(pos.x, pos.y, -pos.z); L.setOrientation(f.x, f.y, -f.z, 0, 1, 0); }
      const indoor = e.inCave ? 0.15 : e.indoors ? 0.45 : 1, gust = 0.75 + 0.25 * Math.sin(t * 0.43) * Math.sin(t * 0.17);
      beds.wind.set((0.025 + e.wind * 0.17 + clamp(e.altitude / 900, 0, 0.12)) * gust * indoor, 260 + e.wind * 380);
      beds.howl.set(Math.max(0, e.wind - 0.7) * 0.07 * gust * indoor, 560 + Math.sin(t * 0.8) * 190);
      beds.leaves.set(e.forest * (0.006 + e.wind * 0.05) * gust * indoor + e.rustle * 0.07);
      beds.rain.set(e.rain * 0.17 * indoor); beds.rainLow.set(e.rain * 0.12 * indoor);
      beds.under.set(e.underwater ? 0.5 : e.inCave ? 0.05 : 0);
      for (const [name, src, vol] of [['river', e.river, 0.3], ['falls', e.falls, 0.9], ['sea', e.sea, 0.5]]) {
        const b = beds[name];
        if (src) { place(b.out, src.x, src.y, src.z); b.set(vol * (name === 'sea' ? 0.55 + 0.45 * Math.sin(t * 0.55) ** 2 : src.gain ?? 1) * indoor); } else b.set(0);
      }
      const day = e.night < 0.3, calm = e.rain < 0.15 && e.wind < 0.95 && !e.inCave && !e.underwater;
      for (const k in timers) timers[k] -= dt;
      const green = e.biome === 2 || e.biome === 3 || e.biome === 4 || e.biome === 5 || e.biome === 9;
      if (timers.bird <= 0) {
        timers.bird = (e.dawn ? 0.5 : 1.6) + rn() * (e.dawn ? 1.4 : 5);
        if (day && calm && green) {
          const out = around(pos, 8, 45, 4 + rn() * 8), species = (rn() * 4) | 0, base = [2600, 3600, 1900, 4300][species] * (0.9 + rn() * 0.2), n = [3, 6, 2, 9][species];
          for (let i = 0; i < n; i++) tone({ freq: base * (species === 2 ? (i ? 0.8 : 1) : 1 + rn() * 0.15), to: base * (species === 1 ? 0.7 : species === 3 ? 1.05 : 1.3), dur: species === 2 ? 0.32 : 0.09, gain: 0.07, delay: i * (species === 2 ? 0.38 : species === 3 ? 0.065 : 0.14), out });
          if (e.biome === 5 && rn() < 0.4) { const o = around(pos, 25, 60, 8); for (let i = 0; i < 4; i++) tone({ freq: 700 + i * 90, to: 1300, dur: 0.22, gain: 0.08, delay: i * 0.26, out: o, type: 'triangle' }); }
        }
      }
      if (timers.cricket <= 0) {
        timers.cricket = 0.18 + rn() * 0.5;
        const heat = e.night > 0.5 ? 1 : e.biome === 2 || e.biome === 6 ? 0.25 : 0;
        if (calm && rn() < heat && e.biome !== 7 && e.biome !== 0) { const out = around(pos, 4, 18, 0, 4), fr = 4200 + rn() * 900; for (let i = 0; i < 4; i++) tone({ freq: fr, dur: 0.028, gain: 0.025, delay: i * 0.045, out, attack: 0.004 }); }
      }
      if (timers.owl <= 0) {
        timers.owl = 9 + rn() * 20;
        if (e.night > 0.7 && calm && green) { const out = around(pos, 25, 70, 7, 14); [[390, 0], [360, 0.55], [360, 0.8]].forEach(([fr, d]) => tone({ freq: fr, to: fr * 0.92, dur: 0.38, gain: 0.12, delay: d, out, attack: 0.07 })); }
        else if (e.night > 0.7 && calm && rn() < 0.5) { const out = around(pos, 80, 160, 0, 30); tone({ freq: 380, to: 620, dur: 0.9, gain: 0.14, out, attack: 0.2 }); tone({ freq: 620, to: 330, dur: 1.4, gain: 0.12, delay: 0.85, out, attack: 0.1 }); }
      }
      if (timers.frog <= 0) { timers.frog = 0.5 + rn() * 2; if ((e.biome === 9 || (e.nearWater && e.night > 0.5)) && !e.inCave && e.rain < 0.6) { const out = around(pos, 5, 25, 0, 5); for (let i = 0; i < 3; i++) tone({ freq: 190 + rn() * 90, to: 140, dur: 0.09, gain: 0.07, delay: i * 0.1, out, type: 'square' }); } }
      if (timers.gull <= 0) { timers.gull = 4 + rn() * 9; if (day && e.coast && e.rain < 0.4) { const out = around(pos, 15, 50, 14, 14); for (let i = 0; i < 3; i++) tone({ freq: 1400, to: 900, dur: 0.28, gain: 0.05, delay: i * 0.36, out, type: 'triangle' }); } }
      if (timers.drip <= 0) { timers.drip = 0.4 + rn() * 1.8; if (e.inCave) { const out = around(pos, 3, 12, 2, 4), fr = 900 + rn() * 900; for (let i = 0; i < 3; i++) tone({ freq: fr, to: fr * 1.7, dur: 0.07, gain: 0.09 / (i + 1) ** 2, delay: i * 0.21, out, attack: 0.002 }); } }
      if (timers.crackle <= 0) {
        timers.crackle = 0.04 + rn() * 0.2;
        if (e.fire && Math.hypot(e.fire.x - pos.x, e.fire.z - pos.z) < 35) { const p = panner(ambBus, 3); if (p.positionX) { p.positionX.value = e.fire.x; p.positionY.value = e.fire.y; p.positionZ.value = -e.fire.z; } else p.setPosition(e.fire.x, e.fire.y, -e.fire.z); burst({ freq: 1000 + rn() * 3000, q: 3, dur: 0.02 + rn() * 0.04, gain: 0.12 + rn() * 0.2, out: p }); burst({ type: 'lowpass', freq: 300, dur: 0.3, gain: 0.12, attack: 0.1, out: p }); setTimeout(() => p.disconnect(), 700); }
      }
    },
  };
}
