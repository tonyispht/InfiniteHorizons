// DOM interface: menus, settings, HUD, compass, minimap and world map.
import { WEATHER } from './sky.js';
import { SIZE, HALF } from './gen.js';
import { POI_NAMES, poiName } from './structures.js';

export const DEFAULTS = { quality: 'auto', renderScale: 100, dynamic: true, grass: 100, fov: 70, bob: true, sensitivity: 1, invertY: false, camDist: 4.5, master: 80, ambience: 80, effects: 80, compass: true, minimap: true, coords: true, perf: false, dayMinutes: 24 };

const $ = (id) => document.getElementById(id);

export function createUI(settings, actions) {
  const el = {};
  for (const id of ['loading', 'loadText', 'loadBar', 'menu', 'pause', 'settings', 'newgame', 'mapScreen', 'hud', 'compass', 'minimap', 'coords', 'perf', 'toast', 'hint', 'touch', 'stick', 'knob', 'btnJump', 'btnSprint', 'btnCrouch', 'btnView', 'btnFly', 'btnPause', 'btnContinue', 'seed', 'time', 'timeLabel', 'weather', 'error', 'errorText', 'mapCanvas', 'places', 'btnShowUI', 'underwater']) el[id] = $(id);

  const SCREENS = ['menu', 'pause', 'settings', 'newgame', 'mapScreen'];
  let current = null, back = 'menu';
  function show(name) { current = name; for (const s of SCREENS) el[s].hidden = s !== name; actions.screen(name); }

  el.weather.innerHTML = '<option value="auto">Automatic (changes by itself)</option>' + Object.entries(WEATHER).map(([k, w]) => `<option value="${k}">${w.label}</option>`).join('');

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    actions.sound();
    const act = b.dataset.act;
    if (act === 'continue') actions.continueGame();
    else if (act === 'new') { show('newgame'); }
    else if (act === 'begin') actions.newGame(el.seed.value.trim() || 'horizons');
    else if (act === 'random') el.seed.value = ['amber', 'north', 'cedar', 'wild', 'quiet', 'far'][(Math.random() * 6) | 0] + '-' + ((Math.random() * 9000 + 1000) | 0);
    else if (act === 'settings') { back = current; show('settings'); }
    else if (act === 'back') show(back);
    else if (act === 'menuBack') show('menu');
    else if (act === 'resume') actions.resume();
    else if (act === 'map') actions.map();
    else if (act === 'view') { actions.view(); actions.resume(); }
    else if (act === 'fly') { actions.resume(); actions.fly(); }
    else if (act === 'quit') actions.quit();
    else if (act === 'hideui') { actions.hud(); actions.resume(); }
    else if (act === 'fullscreen') actions.fullscreen();
    else if (act === 'reload') location.reload();
    else if (act === 'tab') { for (const t of document.querySelectorAll('[data-pane]')) t.hidden = t.dataset.pane !== b.dataset.tab; for (const t of document.querySelectorAll('[data-act=tab]')) t.classList.toggle('on', t === b); }
  });

  // settings controls are bound by data-set
  for (const input of document.querySelectorAll('[data-set]')) {
    const key = input.dataset.set;
    const out = document.querySelector(`[data-out="${key}"]`);
    const refresh = () => { if (input.type === 'checkbox') input.checked = !!settings[key]; else input.value = settings[key]; if (out) out.textContent = settings[key] + (out.dataset.unit || ''); };
    input.refresh = refresh; refresh();
    input.addEventListener('input', () => {
      settings[key] = input.type === 'checkbox' ? input.checked : input.type === 'range' ? Number(input.value) : input.value;
      refresh(); actions.settingChanged(key);
    });
  }
  const fmtTime = (t) => `${String(Math.floor(t)).padStart(2, '0')}:${String(Math.floor((t % 1) * 60)).padStart(2, '0')}`;
  el.time.addEventListener('input', () => { el.timeLabel.textContent = fmtTime(Number(el.time.value)); actions.setTime(Number(el.time.value)); });
  el.weather.addEventListener('change', () => actions.setWeather(el.weather.value));
  el.btnShowUI.addEventListener('click', () => actions.hud());

  let toastTimer = 0, hudHidden = false, mapImage = null;
  const cctx = el.compass.getContext('2d'), mctx = el.minimap.getContext('2d'), big = el.mapCanvas.getContext('2d');

  return {
    el, show, fmtTime,
    get screen() { return current; },
    refreshSettings() { for (const i of document.querySelectorAll('[data-set]')) i.refresh(); },
    loading(text, p) { el.loading.hidden = false; el.loadText.textContent = text; el.loadBar.style.width = Math.round(p * 100) + '%'; },
    loaded() { el.loading.hidden = true; },
    error(message) { el.error.hidden = false; el.errorText.textContent = message; },
    showTouch() { el.touch.classList.add('active'); },
    setHud(playing) {
      el.hud.hidden = !playing || hudHidden;
      el.touch.hidden = !playing || hudHidden;
      el.btnShowUI.hidden = !(playing && hudHidden);
      el.compass.hidden = !settings.compass; el.minimap.hidden = !settings.minimap; el.coords.hidden = !settings.coords; el.perf.hidden = !settings.perf;
    },
    toggleHud() { hudHidden = !hudHidden; return hudHidden; },
    toast(title, sub = 'Discovered') { el.toast.innerHTML = '<small></small><b></b>'; el.toast.firstChild.textContent = sub; el.toast.lastChild.textContent = title; el.toast.classList.add('show'); toastTimer = 4.5; },
    hint(text) { el.hint.textContent = text; el.hint.classList.add('show'); clearTimeout(el.hint.t); el.hint.t = setTimeout(() => el.hint.classList.remove('show'), 9000); },
    underwater(v) { el.underwater.hidden = !v; },
    tick(dt) { if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) el.toast.classList.remove('show'); } },
    setMapImage(r) { const c = document.createElement('canvas'); c.width = c.height = r.size; c.getContext('2d').putImageData(new ImageData(r.data, r.size, r.size), 0, 0); mapImage = c; },
    drawCompass(yaw) {
      const w = el.compass.width, h = el.compass.height; cctx.clearRect(0, 0, w, h);
      const deg = ((yaw * 180) / Math.PI + 360) % 360;
      cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
      for (let a = 0; a < 360; a += 15) {
        let d = ((a - deg + 540) % 360) - 180; if (Math.abs(d) > 80) continue;
        const x = w / 2 + d * (w / 160), fade = 1 - Math.abs(d) / 85;
        cctx.fillStyle = `rgba(255,248,232,${fade})`;
        const label = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[a];
        if (label) { cctx.font = `${label.length === 1 ? 600 : 400} ${label.length === 1 ? 26 : 19}px system-ui`; cctx.shadowColor = '#0008'; cctx.shadowBlur = 6; cctx.fillText(label, x, h / 2); }
        else cctx.fillRect(x - 1, h / 2 - 6, 2, 12);
      }
      cctx.fillStyle = '#e9b86a'; cctx.fillRect(w / 2 - 1.5, 0, 3, 9);
    },
    drawMinimap(pos, yaw) {
      const s = el.minimap.width; mctx.clearRect(0, 0, s, s);
      if (!mapImage) return;
      const scale = mapImage.width / SIZE, span = 700 * scale;
      mctx.save(); mctx.beginPath(); mctx.arc(s / 2, s / 2, s / 2 - 2, 0, 7); mctx.clip();
      mctx.translate(s / 2, s / 2); mctx.rotate(-yaw);
      mctx.drawImage(mapImage, -(pos.x + HALF) * scale * (s / span), -(HALF - pos.z) * scale * (s / span), mapImage.width * (s / span), mapImage.height * (s / span));
      mctx.restore();
      mctx.fillStyle = '#fff'; mctx.strokeStyle = '#0009'; mctx.lineWidth = 2;
      mctx.beginPath(); mctx.moveTo(s / 2, s / 2 - 9); mctx.lineTo(s / 2 + 6, s / 2 + 7); mctx.lineTo(s / 2, s / 2 + 3); mctx.lineTo(s / 2 - 6, s / 2 + 7); mctx.closePath(); mctx.stroke(); mctx.fill();
      mctx.strokeStyle = '#fff6'; mctx.beginPath(); mctx.arc(s / 2, s / 2, s / 2 - 2, 0, 7); mctx.stroke();
    },
    drawMap(pos, yaw, discovered, travel) {
      const s = el.mapCanvas.width; big.clearRect(0, 0, s, s);
      if (mapImage) big.drawImage(mapImage, 0, 0, s, s);
      const to = (x, z) => [((x + HALF) / SIZE) * s, ((HALF - z) / SIZE) * s];
      for (const p of discovered) { const [x, y] = to(p.x, p.z); big.fillStyle = '#f4c571'; big.strokeStyle = '#2a1c0c'; big.lineWidth = 2; big.beginPath(); big.arc(x, y, 5, 0, 7); big.fill(); big.stroke(); }
      const [px, py] = to(pos.x, pos.z);
      big.save(); big.translate(px, py); big.rotate(yaw); big.fillStyle = '#fff'; big.strokeStyle = '#000'; big.beginPath(); big.moveTo(0, -11); big.lineTo(7, 8); big.lineTo(0, 4); big.lineTo(-7, 8); big.closePath(); big.stroke(); big.fill(); big.restore();
      el.places.innerHTML = '';
      if (!discovered.length) { const d = document.createElement('p'); d.textContent = 'Places you find appear here. Pick one to travel back to it.'; el.places.appendChild(d); }
      for (const p of [...discovered].reverse()) { const b = document.createElement('button'); b.className = 'place'; b.textContent = `${poiName(p)}  ·  ${Math.round(Math.hypot(p.x - pos.x, p.z - pos.z))} m`; b.onclick = () => travel(p); el.places.appendChild(b); }
    },
  };
}
