// Day/night cycle, weather and the sky dome.
import { Mesh, VertexData, Vector3 } from './bjs.js';
import * as S from './shaders.js';
import { clamp, lerp, smooth, rng } from './util.js';
import { climate } from './gen.js';

export const WEATHER = {
  clear:    { label: 'Clear',         cloud: 0.12, rain: 0,    fog: 0.00016, wind: 0.22, thunder: 0 },
  partly:   { label: 'Partly cloudy', cloud: 0.45, rain: 0,    fog: 0.0002,  wind: 0.34, thunder: 0 },
  overcast: { label: 'Overcast',      cloud: 0.86, rain: 0,    fog: 0.00042, wind: 0.4,  thunder: 0 },
  rain:     { label: 'Rain',          cloud: 0.9,  rain: 0.45, fog: 0.0009,  wind: 0.5,  thunder: 0 },
  heavy:    { label: 'Heavy rain',    cloud: 0.97, rain: 1,    fog: 0.0018,  wind: 0.7,  thunder: 0 },
  storm:    { label: 'Thunderstorm',  cloud: 1,    rain: 1,    fog: 0.002,   wind: 1.05, thunder: 1 },
  fog:      { label: 'Fog',           cloud: 0.6,  rain: 0,    fog: 0.0085,  wind: 0.08, thunder: 0 },
  snow:     { label: 'Snow',          cloud: 0.82, rain: 0.65, fog: 0.0011,  wind: 0.32, thunder: 0, snow: true },
  windy:    { label: 'Windstorm',     cloud: 0.5,  rain: 0,    fog: 0.0005,  wind: 1.3,  thunder: 0 },
};
// keyed by sun height: sun, zenith, horizon, sky ambient, ground ambient
const KEYS = [
  [-0.30, [0, 0, 0], [0.004, 0.008, 0.022], [0.012, 0.022, 0.048], [0.030, 0.048, 0.095], [0.014, 0.018, 0.03]],
  [-0.09, [0.05, 0.02, 0.03], [0.015, 0.025, 0.09], [0.13, 0.08, 0.16], [0.06, 0.07, 0.15], [0.03, 0.025, 0.04]],
  [0.02, [1.1, 0.38, 0.13], [0.07, 0.13, 0.34], [0.95, 0.38, 0.2], [0.18, 0.17, 0.27], [0.09, 0.06, 0.05]],
  [0.14, [2.5, 1.35, 0.55], [0.11, 0.25, 0.55], [0.92, 0.62, 0.40], [0.28, 0.32, 0.46], [0.15, 0.11, 0.075]],
  [0.36, [2.55, 2.12, 1.58], [0.09, 0.27, 0.68], [0.52, 0.69, 0.88], [0.36, 0.48, 0.70], [0.19, 0.16, 0.11]],
  [0.90, [2.7, 2.5, 2.2], [0.065, 0.23, 0.66], [0.45, 0.66, 0.92], [0.40, 0.54, 0.78], [0.22, 0.19, 0.14]],
];

export function createSky(R, noise, seed) {
  const { g, scene } = R, rn = rng(seed + 41);
  const dome = new Mesh('sky', scene);
  { // inward-facing sphere
    const pos = [], idx = [], rows = 16, cols = 32;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const th = (j / rows) * Math.PI, ph = (i / cols) * Math.PI * 2; pos.push(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i; idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1); }
    const vd = new VertexData(); vd.positions = pos; vd.indices = idx; vd.applyToMesh(dome);
  }
  const mat = R.material('sky', S.skyVS, S.skyFS, { attributes: ['position'], uniforms: ['uMoonDir'], defines: ['CLOUD_OCT ' + R.q.cloudOct], cull: false });
  dome.material = mat; dome.alwaysSelectAsActiveMesh = true; dome.doNotSyncBoundingInfo = true;

  const state = { time: 9.2, weather: 'partly', auto: true, dayMinutes: 24, cur: { ...WEATHER.partly }, wet: 0, snowCover: 0, rainNow: 0, snowNow: 0, flash: 0, nextChange: 180, sunHeight: 0.5 };
  const sunDir = new Vector3(), lightDir = new Vector3();
  let windAngle = 0.6, boltTimer = 6, flashT = 9, thunderQueue = [];

  function pickWeather(temp, moist) {
    const dry = temp > 0.57 && moist < 0.36, cold = temp < 0.24;
    const table = dry ? { clear: 5, partly: 3, windy: 2, overcast: 0.5 } : cold ? { clear: 2, partly: 2, overcast: 2, snow: 4, windy: 1, fog: 1 } : { clear: 4, partly: 4, overcast: 2, rain: 1.8, heavy: 0.7, storm: 0.6, fog: 0.8, windy: 0.7 };
    let total = 0; for (const k in table) total += table[k];
    let r = rn() * total; for (const k in table) { r -= table[k]; if (r <= 0) return k; }
    return 'clear';
  }

  return {
    state, lightDir,
    set(weather) { if (weather === 'auto') { state.auto = true; state.nextChange = 4; } else { state.auto = false; state.weather = weather; } },
    snap() { Object.assign(state.cur, { snow: false }, WEATHER[state.weather]); const w = WEATHER[state.weather]; state.wet = w.snow ? 0 : w.rain; },
    update(dt, pos, onThunder) {
      const [temp, moist] = climate(noise, pos.x, pos.z, pos.y);
      state.time = (state.time + (dt * 24) / (state.dayMinutes * 60)) % 24;
      if (state.auto) { state.nextChange -= dt; if (state.nextChange <= 0) { state.weather = pickWeather(temp, moist); state.nextChange = 110 + rn() * 190; } }
      const target = WEATHER[state.weather], k = 1 - Math.exp(-dt / (state.auto ? 16 : 3.5)), c = state.cur;
      for (const key of ['cloud', 'rain', 'fog', 'wind', 'thunder']) c[key] += (target[key] - c[key]) * k;
      const snowing = !!target.snow || temp < 0.2;
      state.snowNow += ((snowing ? c.rain : 0) - state.snowNow) * Math.min(1, dt);
      state.rainNow += ((snowing ? 0 : c.rain) - state.rainNow) * Math.min(1, dt);
      state.wet = clamp(state.wet + (state.rainNow > 0.05 ? state.rainNow * dt / 18 : -dt / 90), 0, 1);
      state.snowCover = clamp(state.snowCover + (state.snowNow > 0.05 ? state.snowNow * dt / 40 : -dt / (temp > 0.4 ? 35 : 140)), 0, 1);

      // lightning
      boltTimer -= dt;
      if (c.thunder > 0.5 && boltTimer <= 0) { boltTimer = 4 + rn() * 12; flashT = 0; thunderQueue.push({ t: 0.4 + rn() * 3.5, power: 0.5 + rn() * 0.5 }); }
      flashT += dt;
      state.flash = flashT < 0.55 ? Math.max(0, Math.sin(flashT * 38)) * (1 - flashT / 0.55) * 1.6 : 0;
      for (const t of thunderQueue) { t.t -= dt; if (t.t <= 0) onThunder(t.power); }
      thunderQueue = thunderQueue.filter(t => t.t > 0);

      // sun and moon
      const a = ((state.time - 6) / 24) * Math.PI * 2;
      sunDir.set(Math.cos(a), Math.sin(a) * 0.86, -Math.sin(a) * 0.44 - 0.12).normalize();
      const h = sunDir.y; state.sunHeight = h;
      let i = 0; while (i < KEYS.length - 2 && h > KEYS[i + 1][0]) i++;
      const A = KEYS[i], B = KEYS[i + 1], t = clamp((h - A[0]) / (B[0] - A[0]), 0, 1);
      const col = n => [lerp(A[n][0], B[n][0], t), lerp(A[n][1], B[n][1], t), lerp(A[n][2], B[n][2], t)];
      let sun = col(1), zen = col(2), hor = col(3), amb = col(4), gnd = col(5);
      const night = 1 - smooth(-0.16, 0.03, h);
      const useMoon = h < -0.045;
      g.uMoonDir.set(-sunDir.x, Math.max(0.35, -sunDir.y), -sunDir.z * 0.6 + 0.3).normalize();
      if (useMoon) { const m = smooth(-0.045, -0.14, h); sun = [0.13 * m, 0.19 * m, 0.34 * m]; lightDir.copyFrom(g.uMoonDir); }
      else { const f = smooth(-0.045, 0.01, h); sun = sun.map(v => v * f); lightDir.copyFrom(sunDir); if (lightDir.y < 0.06) { lightDir.y = 0.06; lightDir.normalize(); } }
      // weather greys the sky and mutes the sun
      const grey = smooth(0.4, 1, c.cloud), storm = smooth(0.3, 1, c.rain) * 0.45 + c.thunder * 0.25;
      const mute = col3 => { const l = col3[0] * 0.3 + col3[1] * 0.5 + col3[2] * 0.2; return col3.map((v, n) => lerp(v, l * [0.95, 1, 1.08][n], grey * 0.85) * (1 - storm * 0.55)); };
      zen = mute(zen.map((v, n) => lerp(v, hor[n] * 0.75, grey * 0.7))); hor = mute(hor);
      amb = mute(amb).map(v => v * (1 + grey * 0.12)); gnd = mute(gnd);
      sun = sun.map(v => v * (1 - grey * 0.86));
      if (temp > 0.57 && moist < 0.36 && c.wind > 0.8) { hor = [hor[0] * 1.25, hor[1] * 0.92, hor[2] * 0.6]; zen = [zen[0] * 1.3, zen[1], zen[2] * 0.75]; }
      g.uSunDir.copyFrom(lightDir);
      g.uSunColor.set(...sun); g.uSkyZenith.set(...zen); g.uSkyHorizon.set(...hor); g.uAmbSky.set(...amb); g.uAmbGround.set(...gnd);
      const mist = (1 - smooth(0.02, 0.28, h)) * smooth(-0.1, 0.02, h) * (1 - c.cloud) * (state.time < 12 ? 0.00022 : 0.00004);
      const sand = temp > 0.57 && moist < 0.36 ? Math.max(0, c.wind - 0.8) * 0.006 : 0;
      g.uFog = c.fog + mist + sand;
      g.uCloud = c.cloud; g.uWet = state.wet; g.uSnow = state.snowCover; g.uFlash = state.flash; g.uNight = night;
      windAngle += (noise(g.uTime * 0.01, 7.7) * 0.25) * dt;
      g.uWind.set(Math.cos(windAngle), Math.sin(windAngle), c.wind, 0);
      state.temp = temp; state.moist = moist;
      return state;
    },
  };
}
