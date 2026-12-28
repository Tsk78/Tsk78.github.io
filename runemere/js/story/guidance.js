// Guidance (§2.4) and discoverability (§6.3):
//  - project(): world point -> screen point for any three.js camera
//  - createWorldPrompt(): a label that floats near a world position
//  - createHotspots(): DOM buttons over each landmark (keyboard / SR access, §6.5)
//  - createHints(): a quiet, once-only hint line with an idle nudge
// No three.js import: positions are anything with .clone().project(camera)
// (a THREE.Vector3), or a function returning one.

import { emitter, esc, clamp } from './util.js';

export function project(pos, camera, w = innerWidth, h = innerHeight) {
  const p = (typeof pos === 'function' ? pos() : pos);
  if (!p || !camera) return null;
  const v = p.clone().project(camera);
  const behind = v.z > 1 || v.z < -1;
  return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, behind, ndc: v,
    onScreen: !behind && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1 };
}

// The label rules: one floating label at a time (someone speaking outranks
// "follow ›"), and never over the hero, the name or the controls. story.js sets
// avoid() to those boxes on screen ({ x0, y0, x1, y1 }, CSS px).
export const labelRules = { avoid: () => [], speaking: new Set() };

// The first of the spots [centre x, bottom y] where a w x h label touches
// none of the boxes and stays on screen; null if there is none.
export function clearSpot(spots, w, h, boxes, { W = innerWidth, H = innerHeight, pad = 6, edge = 4 } = {}) {
  return spots.find(([x, y]) => {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h, y1 = y;
    if (x0 < edge || y0 < edge || x1 > W - edge || y1 > H - edge) return false;
    return boxes.every((b) => { const q = b.pad ?? pad; return x1 < b.x0 - q || x0 > b.x1 + q || y1 < b.y0 - q || y0 > b.y1 + q; });
  }) || null;
}

export function createWorldPrompt({ root = document.body, text = '', className = '', offset = [0, -24], clampToEdge = false } = {}) {
  const el = document.createElement('div');
  el.className = `rm-prompt ${className}`;
  el.setAttribute('aria-hidden', 'true'); // the live region carries the words
  el.hidden = true;
  el.innerHTML = `<span class="rm-prompt-text">${esc(text)}</span>`;
  root.appendChild(el);
  let pos = null, camera = null, visible = false, w = 0, h = 0;   // (w, h: measured when the words change, not every frame)
  const speech = className.includes('rm-prompt-say');
  const api = {
    el,
    get shown() { return visible && !el.classList.contains('rm-off'); },
    set(t) { const s = el.querySelector('.rm-prompt-text'); if (s.textContent !== t) { s.textContent = t; w = 0; } return api; },
    attach(p, cam) { pos = p; camera = cam || camera; return api; },
    show(t) { if (t != null) api.set(t); visible = true; if (speech) labelRules.speaking.add(api); el.hidden = false; requestAnimationFrame(() => el.classList.add('rm-in')); return api; },
    hide() { visible = false; labelRules.speaking.delete(api); el.classList.remove('rm-in'); setTimeout(() => { if (!visible) el.hidden = true; }, 250); return api; },
    update(cam = camera) {
      if (!visible || !pos) return;
      const s = project(pos, cam);
      if (!s) return;
      let { x, y } = s;
      let off = s.behind || !s.onScreen;
      if (clampToEdge && off) {
        x = clamp(s.behind ? innerWidth - x : x, 40, innerWidth - 40);
        y = clamp(s.behind ? innerHeight - 40 : y, 40, innerHeight - 40);
        off = false;
      }
      if (!speech && labelRules.speaking.size) off = true;
      if (!off) {
        if (!w) { w = el.offsetWidth; h = el.offsetHeight; }
        const boxes = labelRules.avoid(), hero = boxes.find((b) => b.hero);
        x += offset[0]; y += offset[1];
        const spots = [[x, y], [x, y - offset[1] * 2 + h]];
        if (hero) { const mid = (hero.y0 + hero.y1) / 2, q = (hero.pad ?? 6) + 8; spots.push([(hero.x0 + hero.x1) / 2, hero.y0 - q], [hero.x1 + q + w / 2, mid], [hero.x0 - q - w / 2, mid]); }
        const at = clearSpot(spots, w, h, boxes);
        if (at) [x, y] = at; else off = true;   // no clear place: better unsaid than on his hat
      }
      el.classList.toggle('rm-off', off);
      if (!off) el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    },
    remove() { labelRules.speaking.delete(api); el.remove(); },
  };
  return api;
}

// One DOM button per stop, positioned over the landmark each frame. Hidden
// from view when off-screen but kept in the tab order (focusing an off-screen
// one asks the world to look/travel there).
export function createHotspots({ stops, root = document.body, positionOf, onActivate, onFocus }) {
  const bus = emitter();
  const wrap = document.createElement('div');
  wrap.className = 'rm-hotspots';
  wrap.setAttribute('role', 'region');   // a landmark, so the buttons are reachable by region too
  wrap.setAttribute('aria-label', 'Landmarks in view');
  wrap.innerHTML = stops.map((s) => `<button type="button" class="rm-hotspot" data-stop="${esc(s.id)}" aria-label="${esc(s.name)}" aria-describedby="rm-hs-${esc(s.id)}-d">
<span class="rm-hotspot-ring" aria-hidden="true"></span><span class="rm-hotspot-label">${esc(s.name)}</span>
<span class="rm-vh" id="rm-hs-${esc(s.id)}-d">${esc(s.label)}, key ${esc(s.key)}</span></button>`).join('');
  root.appendChild(wrap);
  const buttons = new Map([...wrap.querySelectorAll('button')].map((b) => [b.dataset.stop, b]));
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    onActivate?.(b.dataset.stop, b); bus.emit('activate', b.dataset.stop);
  });
  wrap.addEventListener('focusin', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    onFocus?.(b.dataset.stop, b); bus.emit('focus', b.dataset.stop);
  });
  return {
    el: wrap, on: bus.on, button: (id) => buttons.get(id),
    // quiet: another label is up, so the next stop's name waits (its ring stays)
    update(camera, quiet = false) {
      const boxes = quiet ? null : labelRules.avoid();
      for (const s of stops) {
        const b = buttons.get(s.id);
        const p = project(() => positionOf(s.id), camera);
        const show = p && p.onScreen;
        b.classList.toggle('rm-off', !show);
        if (show) b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
        if (b.dataset.state === 'next') {
          const l = b.lastElementChild.previousElementSibling, w = (s.w ||= l.offsetWidth), h = 13;
          b.classList.toggle('rm-mute', !show || quiet || !clearSpot([[p.x, p.y + 22 + h / 2]], w, h, boxes));
        }
      }
    },
    setState(id, state) { const b = buttons.get(id); if (b) b.dataset.state = state; }, // 'next' | 'lit' | 'ember' | 'here'
    setVisible(v) { wrap.hidden = !v; },
  };
}

// Quiet hints: one line, bottom-left, never repeated (ids are remembered).
export function createHints({ root = document.body, progress, idleMs = 18000, onIdle } = {}) {
  const el = document.createElement('p');
  el.className = 'rm-hint';
  el.setAttribute('aria-hidden', 'true');
  root.appendChild(el);
  let timer = 0, idleTimer = 0, enabled = true;
  const api = {
    el,
    show(id, text, { ms = 6000, force = false } = {}) {
      if (!enabled && !force) return false;
      if (id && progress?.hintShown(id) && !force) return false;
      if (id) progress?.markHint(id);
      el.textContent = text;
      el.classList.add('rm-in');
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove('rm-in'), ms);
      return true;
    },
    clear() { el.classList.remove('rm-in'); },
    // call on any user input; after idleMs of nothing, onIdle fires once per arm
    poke() {
      clearTimeout(idleTimer);
      if (!enabled) return;
      idleTimer = setTimeout(() => onIdle?.(), idleMs);
    },
    setEnabled(v) { enabled = v; if (!v) { api.clear(); clearTimeout(idleTimer); } },
    stop() { clearTimeout(idleTimer); clearTimeout(timer); },
  };
  return api;
}
