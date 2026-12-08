// Keyboard, mouse, touch and gamepad, merged into one state object.
export function createInput(canvas, ui, handlers, settings) {
  const keys = new Set();
  const state = { moveX: 0, moveY: 0, sprint: false, walk: false, crouch: false, jump: false, jumpHeld: false, lookX: 0, lookY: 0, zoom: 0, active: false, touch: false, flying: false };
  const touch = { move: null, look: new Map(), mx: 0, my: 0, jump: false, sprint: false, crouch: false };
  let jumpQueued = false, drag = false, walkToggle = false, pinch = 0, padPrev = [];
  const off = [];
  const on = (t, e, f, o) => { t.addEventListener(e, f, o); off.push(() => t.removeEventListener(e, f, o)); };

  const showTouch = () => ui.touch.classList.add('active');
  // phones and tablets get the on-screen buttons before the first touch
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) { state.touch = true; showTouch(); }

  on(window, 'keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && state.active) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Escape' || e.code === 'KeyP') handlers.pause();
    if (e.code === 'KeyM') handlers.map();
    if (!state.active) return;
    if (e.code === 'Space') jumpQueued = true;
    if (e.code === 'KeyV') handlers.view();
    if (e.code === 'KeyF') handlers.fly();
    if (e.code === 'KeyH') handlers.hud();
    if (e.code === 'KeyX') walkToggle = !walkToggle;
    if (e.code === 'F3') { e.preventDefault(); handlers.perf(); }
  });
  on(window, 'keyup', (e) => keys.delete(e.code));
  on(window, 'blur', () => { keys.clear(); touch.move = null; touch.look.clear(); touch.mx = touch.my = 0; });

  let lockedBefore = false;
  on(document, 'pointerlockchange', () => { const locked = document.pointerLockElement === canvas; if (!locked && lockedBefore && state.active) handlers.pause(); lockedBefore = locked; });
  const lock = () => { try { const r = canvas.requestPointerLock && canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* drag-to-look still works */ } };
  on(canvas, 'mousedown', () => { if (!state.active || state.touch) return; drag = true; if (document.pointerLockElement !== canvas) lock(); });
  on(window, 'mouseup', () => { drag = false; });
  on(window, 'mousemove', (e) => {
    if (!state.active || state.touch) return;
    if (document.pointerLockElement === canvas || drag) { state.lookX += e.movementX * 0.0022 * settings.sensitivity; state.lookY += e.movementY * 0.0022 * settings.sensitivity * (settings.invertY ? -1 : 1); }
  });
  on(canvas, 'wheel', (e) => { e.preventDefault(); if (state.active) state.zoom += Math.sign(e.deltaY) * 0.5; }, { passive: false });
  on(canvas, 'contextmenu', (e) => e.preventDefault());

  const stick = ui.stick, knob = ui.knob;
  on(canvas, 'touchstart', (e) => {
    state.touch = true; showTouch();
    if (!state.active) return;
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.clientX < window.innerWidth * 0.42 && !touch.move) {
        touch.move = { id: t.identifier, x: t.clientX, y: t.clientY };
        stick.style.display = 'block'; stick.style.left = t.clientX + 'px'; stick.style.top = t.clientY + 'px'; knob.style.transform = 'translate(-50%,-50%)';
      } else touch.look.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
  }, { passive: false });
  on(canvas, 'touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (touch.move && t.identifier === touch.move.id) {
        let dx = t.clientX - touch.move.x, dy = t.clientY - touch.move.y; const d = Math.hypot(dx, dy), max = 56;
        if (d > max) { dx *= max / d; dy *= max / d; }
        touch.mx = dx / max; touch.my = -dy / max;
        knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      } else {
        const l = touch.look.get(t.identifier); if (!l) continue;
        if (touch.look.size === 1) { state.lookX += (t.clientX - l.x) * 0.0055 * settings.sensitivity; state.lookY += (t.clientY - l.y) * 0.0055 * settings.sensitivity * (settings.invertY ? -1 : 1); }
        l.x = t.clientX; l.y = t.clientY;
      }
    }
    if (touch.look.size === 2) { const [a, b] = [...touch.look.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) state.zoom += (pinch - d) * 0.015; pinch = d; }
  }, { passive: false });
  const end = (e) => { for (const t of e.changedTouches) { if (touch.move && t.identifier === touch.move.id) { touch.move = null; touch.mx = touch.my = 0; stick.style.display = 'none'; } touch.look.delete(t.identifier); } pinch = 0; };
  on(canvas, 'touchend', end); on(canvas, 'touchcancel', end);

  const hold = (el, down, up) => { on(el, 'pointerdown', (e) => { e.preventDefault(); state.touch = true; down(); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) on(el, ev, () => up && up()); };
  hold(ui.btnJump, () => { jumpQueued = true; touch.jump = true; }, () => (touch.jump = false));
  hold(ui.btnSprint, () => { touch.sprint = !touch.sprint; ui.btnSprint.classList.toggle('on', touch.sprint); });
  // walking: Crouch is a toggle. Flying: it is Down, and works only while held.
  const setCrouch = (v) => { touch.crouch = v; ui.btnCrouch.classList.toggle('on', v); };
  hold(ui.btnCrouch, () => setCrouch(state.flying || !touch.crouch), () => { if (state.flying) setCrouch(false); });
  hold(ui.btnFly, () => handlers.fly());
  hold(ui.btnView, () => handlers.view());
  hold(ui.btnPause, () => handlers.pause());

  return {
    state,
    setFlying(v) {
      if (v === state.flying) return;
      state.flying = v; setCrouch(false);
      ui.btnJump.textContent = v ? 'Up' : 'Jump'; ui.btnCrouch.textContent = v ? 'Down' : 'Crouch';
      ui.btnFly.classList.toggle('on', v);
    },
    lock: () => { if (!state.touch) lock(); },
    unlock: () => { lockedBefore = false; try { document.exitPointerLock && document.exitPointerLock(); } catch (e) { /* not locked */ } },
    poll(dt) {
      const k = (c) => keys.has(c);
      let x = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
      let y = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
      let sprint = k('ShiftLeft') || k('ShiftRight'), crouch = k('KeyC') || k('ControlLeft'), jumpHeld = k('Space'), analogWalk = false;
      if (touch.mx || touch.my) { x = touch.mx; y = touch.my; analogWalk = Math.hypot(x, y) < 0.6; const l = Math.hypot(x, y); if (!analogWalk && l) { x /= l; y /= l; } }
      sprint = sprint || touch.sprint; crouch = crouch || touch.crouch; jumpHeld = jumpHeld || touch.jump;
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = [...pads].find(Boolean);
      if (pad) {
        const dz = (v) => Math.abs(v) < 0.14 ? 0 : v;
        const ax = dz(pad.axes[0] || 0), ay = dz(pad.axes[1] || 0), lx = dz(pad.axes[2] || 0), ly = dz(pad.axes[3] || 0);
        if (ax || ay) { x = ax; y = -ay; analogWalk = Math.hypot(x, y) < 0.6; }
        state.lookX += lx * 2.6 * dt * settings.sensitivity; state.lookY += ly * 1.9 * dt * settings.sensitivity * (settings.invertY ? -1 : 1);
        const b = pad.buttons.map((q) => q.pressed), edge = (i) => b[i] && !padPrev[i];
        if (edge(0)) jumpQueued = true; if (edge(2)) handlers.fly(); if (edge(3)) handlers.view(); if (edge(9)) handlers.pause(); if (edge(8)) handlers.map();
        jumpHeld = jumpHeld || b[0]; crouch = crouch || b[1]; sprint = sprint || b[10] || b[7];
        if (b[12]) state.zoom -= dt * 4; if (b[13]) state.zoom += dt * 4;
        padPrev = b;
      }
      state.moveX = x; state.moveY = y; state.sprint = sprint; state.crouch = crouch; state.jumpHeld = jumpHeld;
      state.walk = walkToggle || analogWalk; state.jump = jumpQueued; jumpQueued = false;
      if (!state.active) { state.moveX = state.moveY = 0; state.jump = false; state.lookX = state.lookY = state.zoom = 0; }
      return state;
    },
    dispose() { for (const f of off) f(); },
  };
}
