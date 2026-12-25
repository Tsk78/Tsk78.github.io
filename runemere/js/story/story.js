// Story shell (createStory): composes content, panels, intro, guidance, ending, eggs and
// controls, and talks to a 3D world through one optional adapter object.
// Everything works with no world at all (world = {}): the DOM is the page.
//
//   const story = await createStory({ content: 'content.json', world });
//   // per frame: story.update();
//   // when the player reaches a landmark on its own: story.onEnterLandmark('C');
//
// See docs/r6-story.md for the world adapter contract.

import { loadContent } from './content.js';
import { createProgress } from './progress.js';
import { createPanels } from './panels.js';
import { createIntro, pickVariant, SHOTS } from './intro.js';
import { createWorldPrompt, createHotspots, createHints, labelRules } from './guidance.js';
import { createEggs, EGGS } from './eggs.js';
import { createControls, createHelp } from './controls.js';
import { emitter, esc, hasValue, prefersReducedMotion, sleep } from './util.js';
import { copyText, routeFor, ROOT } from './panels.js';

const SECTION_KIND = { home: null, about: 'about', works: 'works', chronicle: 'chronicle', skills: 'skills', contact: 'contact' };

export { loadContent, SHOTS };

export async function createStory({
  content: src = 'content.json',
  world = {},
  root = document.body,
  codexHref = 'codex.html',
  introMode = world.introBeat || world.introFrame ? 'scene' : 'dom',
  playIntro = true,
  idleMs = 18000,
  endCardDelayMs = 5000,
  placeholders = 'show',
} = {}) {
  const content = await loadContent(src, { placeholders });
  const { site, stops } = content;
  const bus = emitter();
  const progress = createProgress();
  const W = (name, ...args) => { try { return world[name]?.(...args); } catch (err) { console.error(`[story] world.${name}`, err); } };
  const camera = () => world.camera || W('getCamera');
  const reduced = () => progress.setting('reducedMotion') ?? prefersReducedMotion();

  document.documentElement.classList.add('rm-story');
  if (world.canvas) world.canvas.setAttribute('aria-hidden', 'true');
  // Route paths (about/, projects/<slug>/) change the address without a page
  // load, so relative URLs (content, models, links) need a fixed base: the
  // Runemere root. The prerendered route pages carry the same <base>.
  if (!document.querySelector('base[href]')) {
    const b = Object.assign(document.createElement('base'), { href: ROOT.href });
    document.head.prepend(b);
  }
  // With a <base>, "#id" would resolve to the root page; keep in-page anchors
  // (skip links) in this document.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || a.getAttribute('href').startsWith('#/') || a.getAttribute('href') === '#') return;
    const el = document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)));
    if (!el) return;
    e.preventDefault();
    if (!el.hasAttribute('tabindex') && !el.matches('a, button, input, select, textarea')) el.setAttribute('tabindex', '-1');
    el.scrollIntoView?.({ block: 'start' });
    el.focus({ preventScroll: true });
  });

  // ---- chrome, in tab order -------------------------------------------------
  const chrome = document.createElement('div');
  chrome.className = 'rm-chrome';
  chrome.innerHTML = `
<nav class="rm-skiplinks" aria-label="Skip links"><a class="rm-skiplink" href="${esc(codexHref)}">Skip to plain portfolio</a>
<a class="rm-skiplink" href="#rm-nav">Skip to sections</a></nav>
<header class="rm-hero" hidden>
  <h1 class="rm-hero-name">${esc(site.name)}</h1>
  <p class="rm-hero-role">${esc(site.role)}${hasValue(site.city) ? ` · ${esc(site.city)}` : ''}</p>
</header>
<nav class="rm-nav" id="rm-nav" aria-label="Sections" tabindex="-1">
  <button type="button" class="rm-nav-toggle" aria-expanded="false" aria-controls="rm-nav-list"><span aria-hidden="true">☰</span> Codex</button>
  <ul id="rm-nav-list">
    ${stops.filter((s) => SECTION_KIND[s.section]).map((s) => `<li><a href="${esc(routeFor(SECTION_KIND[s.section]))}" data-stop="${esc(s.id)}">${esc(s.label)}</a></li>`).join('')}
    <li><a href="${esc(codexHref)}" data-rm-codex>Codex <span class="rm-small">(plain)</span></a></li>
    <li class="rm-nav-tools">
      <button type="button" data-rm-map aria-haspopup="dialog" aria-label="Map (M)"><span aria-hidden="true">✦</span> Map</button>
      <button type="button" data-rm-help aria-haspopup="dialog" aria-label="Keys and settings (?)">?</button>
      <button type="button" data-rm-sound aria-pressed="false" aria-label="Sound"><span aria-hidden="true">♪</span></button>
    </li>
  </ul>
</nav>`;
  root.prepend(chrome); // skip links first in tab order
  const $ = (s) => chrome.querySelector(s);
  const hero = $('.rm-hero');
  const nav = $('.rm-nav');

  const hotspots = createHotspots({
    stops, root,
    positionOf: (id) => W('positionOf', id),
    onActivate: (id) => goTo(id, { source: 'hotspot' }),
    onFocus: (id) => W('focusLandmark', id),
  });
  if (!world.positionOf) hotspots.setVisible(false);

  const live = Object.assign(document.createElement('p'), { className: 'rm-vh rm-live' });
  live.setAttribute('aria-live', 'polite');
  const toastEl = Object.assign(document.createElement('p'), { className: 'rm-toast' });
  toastEl.setAttribute('role', 'status');
  root.append(live, toastEl);
  let toastTimer = 0;
  const announce = (t) => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30); bus.emit('announce', t); };
  const toast = (t, ms = 3200) => { toastEl.textContent = t; toastEl.classList.add('rm-in'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('rm-in'), ms); };

  const panels = createPanels({ content, root, toast });

  const travelBtns = document.createElement('div');
  travelBtns.className = 'rm-travel';
  travelBtns.innerHTML = `<button type="button" data-rm-prev aria-label="Previous stop"><span aria-hidden="true">‹</span></button>
<button type="button" data-rm-next aria-label="Next stop"><span aria-hidden="true">›</span></button>`;
  root.appendChild(travelBtns);

  const folioPrompt = createWorldPrompt({ root, className: 'rm-prompt-folio' });
  // what no label may cover: him, the name, the controls. The fixed boxes are
  // read again when they change size or every half second, not every frame.
  const fixed = { list: [], t: 0 };
  let heroFrame = 0, heroBoxes = [];
  labelRules.avoid = () => {
    const now = performance.now();
    if (now - fixed.t > 500) {
      fixed.t = now;
      fixed.list = ['.rm-nav', '.rm-hero', '.rm-travel', '.rm-hint.rm-in', '.rm-sound-offer', '.rm-toast.rm-in'].map((q) => root.querySelector(q)?.getBoundingClientRect())
        .filter((b) => b && b.width).map((b) => ({ x0: b.left, y0: b.top, x1: b.right, y1: b.bottom }));
    }
    if (now - heroFrame > 8) { heroFrame = now; const h = W('heroBox'); heroBoxes = h ? [h] : []; }
    return heroBoxes.concat(fixed.list);
  };
  const followed = new Set();   // "follow › X" is said once per stop, then the pixie and the ring carry it
  let followT = 0;
  const hints = createHints({ root, progress, idleMs, onIdle: idleNudge });
  const eggs = createEggs({ progress, root, site });
  const help = createHelp({ root });
  addSettings(help.el);
  const map = createMap();
  const endCard = createEndCard();
  const sound = createSoundOffer();

  // ---- tour state ----------------------------------------------------------
  let here = null;       // current stop id
  let travelling = null; // stop id in flight
  let introRunning = false;

  function updateStates() {
    const next = progress.nextUnlit(stops);
    for (const s of stops) {
      hotspots.setState(s.id, s.id === here ? 'here' : progress.isLit(s.id) ? 'lit' : next?.id === s.id ? 'next' : 'ember');
      nav.querySelector(`a[data-stop="${s.id}"]`)?.toggleAttribute('data-lit', progress.isLit(s.id));
    }
    const i = stops.findIndex((s) => s.id === here);
    const nextStop = stops[i + 1], prevStop = stops[i - 1];
    travelBtns.querySelector('[data-rm-next]').setAttribute('aria-label', nextStop ? `Next stop: ${nextStop.name}` : 'Next stop');
    travelBtns.querySelector('[data-rm-next]').disabled = !nextStop;
    travelBtns.querySelector('[data-rm-prev]').setAttribute('aria-label', prevStop ? `Previous stop: ${prevStop.name}` : 'Previous stop');
    travelBtns.querySelector('[data-rm-prev]').disabled = !prevStop;
    W('landmarkStates', Object.fromEntries(stops.map((s) => [s.id, hotspots.button(s.id)?.dataset.state])));
    W('nextStop', next?.id || null);
  }

  async function goTo(id, { source = 'ui', open = true, instant } = {}) {
    const stop = content.stop(id);
    if (!stop) return false;
    if (stop.id === here && !travelling) { arrive(stop.id, { open, source }); return true; }
    travelling = stop.id;
    folioPrompt.hide();
    bus.emit('travel', { from: here, to: stop.id, source });
    const inst = instant ?? reduced();
    if (world.travelTo) {
      const go = () => W('travelTo', stop.id, { instant: inst, reducedMotion: reduced(), source });
      if (inst && reduced() && source !== 'deeplink') await wash(go); else await go();
    } else if (!inst) await sleep(0);
    if (travelling !== stop.id) return false; // superseded
    travelling = null;
    arrive(stop.id, { open, source });
    return true;
  }

  // The world calls this (via onEnterLandmark) when the visitor reaches a
  // stop by itself, e.g. in free roam. Opens the stop's panel.
  function arrive(id, { open = true, source = 'world' } = {}) {
    const stop = content.stop(id);
    if (!stop) return;
    here = stop.id;
    progress.visit(stop.id);
    announce(stop.announce);
    bus.emit('enter', { stop, source });
    const kind = SECTION_KIND[stop.section];
    if (open && kind && panels.current?.kind !== kind && !(kind === 'works' && panels.current?.kind === 'project')) {
      panels.open(kind, null, { source: 'arrive', push: true });
    }
    if (!kind) { hero.hidden = false; showFolioPrompt(); }
    updateStates();
    hints.poke();
  }

  function step(dir) {
    if (travelling) return true;
    const i = Math.max(0, stops.findIndex((s) => s.id === here));
    const target = stops[i + dir];
    if (!target) { if (dir > 0) hints.show(null, 'This is the last stop. Wander freely, or read plainly with P.', { force: true }); return true; }
    goTo(target.id, { source: 'key' });
    return true;
  }

  function showFolioPrompt() {
    if (panels.isOpen) return;
    const next = stops[stops.findIndex((s) => s.id === here) + 1];
    if (!next || followed.has(next.id)) return;
    followT = 0; folioPrompt.next = next.id;
    folioPrompt.attach(() => W('folioPosition') || W('positionOf', here), camera());
    folioPrompt.show(`follow › ${next.name}`);
  }

  function idleNudge() {
    if (panels.isOpen || introRunning) return;
    const next = progress.nextUnlit(stops) || stops[stops.findIndex((s) => s.id === here) + 1];
    if (!next) return;
    W('idleNudge', next.id);
    bus.emit('idle', { next: next.id });
    hints.show(`idle-${next.id}`, `Folio points toward ${next.name}. ${globalThis.matchMedia?.('(pointer: coarse)').matches ? 'Tap ›' : 'Press →'} to follow.`);
  }

  // ---- panels ↔ world -------------------------------------------------------
  panels.on('open', (d) => {
    nav.querySelectorAll('a[data-stop]').forEach((a) => a.toggleAttribute('aria-current', a.dataset.stop === d.stop));
    if (travelling && d.stop && d.stop !== travelling) travelling = null; // a panel elsewhere supersedes the flight
    if (d.stop && d.stop !== here && d.stop !== travelling) {
      here = d.stop; // the panel is already open; travel catches up behind it
      progress.visit(d.stop);
      W('travelTo', d.stop, { instant: reduced() || d.source === 'deeplink', reducedMotion: reduced(), source: 'panel', behindPanel: true });
    }
    if (d.stop && d.stop !== 'F' && progress.light(d.stop)) { W('light', d.stop, { t: progress.timeOfDay() }); W('timeOfDay', progress.timeOfDay()); }
    // the works list says which ones have been read, as the main site's stamp book does
    const lede = d.kind === 'works' && root.querySelector('.rm-article .rm-lede');
    if (lede) lede.textContent = `${content.projects.filter((p) => progress.hasOpened(p.slug)).length} of ${content.projects.length} read. Pick a workshop to open it.`;
    if (d.kind === 'works') for (const a of root.querySelectorAll('.rm-works a[data-rm-project]')) {
      if (!progress.hasOpened(a.dataset.rmProject) || a.querySelector('.rm-works-read')) continue;
      a.dataset.read = ''; a.append(Object.assign(document.createElement('span'), { className: 'rm-works-read', textContent: 'read' }));
    }
    if (d.kind === 'project') { progress.openedProject(d.slug); W('openProject', d.slug, d.project); }
    if (d.kind === 'contact' && !ignitedHere && ['B', 'C', 'D', 'E'].every((id) => progress.isLit(id))) {
      setTimeout(() => { if (panels.current?.kind === 'contact' && !ignitedHere) lightBeacon('auto'); }, reduced() ? 600 : 2200);
    }
    folioPrompt.hide();
    hero.hidden = false;
    W('setPanelInset', panels.coverage());
    updateStates();
    bus.emit('open', d);
  });
  panels.on('close', (d) => {
    nav.querySelectorAll('a[aria-current]').forEach((a) => a.removeAttribute('aria-current'));
    W('setPanelInset', { right: 0, bottom: 0 });
    W('filterWorks', null);
    if (endingPending && d.kind === 'contact') { runEnding(); bus.emit('close', d); return; }
    showFolioPrompt();
    hints.poke();
    bus.emit('close', d);
  });
  panels.on('detent', () => W('setPanelInset', panels.coverage()));
  panels.on('stone', (d) => {
    W('stone', d.index, d.group);
    W('filterWorks', d.projects);
    eggs.touchStone(d.index, content.skills.groups.length);
  });
  panels.on('chronicleScroll', (d) => W('chronicle', d));
  panels.on('glyph', (d) => bus.emit('glyph', d));
  panels.on('cv', () => bus.emit('analytics', 'cv_downloaded'));
  panels.on('beacon', (d) => lightBeacon(d.mode));

  // ---- ending (§2.6) -------------------------------------------------------
  // The beacon ignites three ways: "Light the beacon" (copies the address and
  // opens the mail app), "Just light it" (sends nothing), or by itself when the
  // visitor reaches the keep having read every other stop ('auto'). Ignition is
  // the flame, the ravens and dawn; the dawn crane and the end card follow the
  // buttons at once, and follow 'auto' when the Contact panel is closed, so it
  // never pulls the page away mid-read. Esc or "Skip" cuts the crane short.
  let ignitedHere = false;   // the flame was lit during this page view
  let ending = null;         // Promise while the crane / end card sequence runs
  let endingPending = false; // auto-lit: run the crane when Contact closes
  let skipEnding = null;
  const endSkip = createEndingSkip();

  function igniteBeacon(mode) {
    const first = !progress.beaconLit;
    progress.setBeaconLit();
    progress.light('F');
    W('light', 'F', { t: 1 });
    W('timeOfDay', 1);
    if (!ignitedHere) {
      ignitedHere = true;
      W('beacon', { mode, reducedMotion: reduced(), first, socials: (site.socials || []).filter((x) => hasValue(x.url)).length });
      bus.emit('beacon', { mode, first });
      bus.emit('analytics', 'beacon_lit');
    }
    updateStates();
  }

  async function lightBeacon(mode = 'mail') {
    if (mode === 'mail' && hasValue(site.email)) {
      const ok = await copyText(site.email);
      toast(ok ? 'Copied, the ravens know the way.' : 'The ravens know the way.');
      location.href = `mailto:${site.email}`;
    } else if (mode === 'mail') {
      toast('The email address is not written yet. The beacon is lit anyway.');
    } else if (mode === 'light') {
      toast('The beacon is lit. Nothing was sent.');
    } else if (mode === 'auto') {
      toast('Every lantern is lit. The beacon answers.', 4200);
    }
    igniteBeacon(mode);
    announce(mode === 'auto'
      ? 'Every stop is read, and the beacon on the keep lights itself. Dawn comes up over the vale. Close the panel to watch.'
      : 'The beacon is lit. Ravens fly out over the Mere and dawn comes up over the vale.');
    if (mode === 'auto') { endingPending = true; return null; }
    return runEnding();
  }

  // ink-wash crossfade (§6.5): reduced-motion camera moves are cuts under it
  async function wash(fn) {
    const el = document.createElement('div');
    el.className = 'rm-wash';
    el.setAttribute('aria-hidden', 'true');
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('rm-in'));
    await sleep(450);
    try { await fn(); } finally {
      el.classList.remove('rm-in');
      setTimeout(() => el.remove(), 500);
    }
  }

  function runEnding() {
    if (ending) return ending;
    endingPending = false;
    ending = (async () => {
      const skipped = new Promise((r) => { skipEnding = r; });
      panels.close({ restoreFocus: false });
      folioPrompt.hide();
      document.documentElement.classList.add('rm-ending');
      endSkip.show();
      const crane = () => (world.dawnCrane ? W('dawnCrane', { reducedMotion: reduced() }) : sleep(reduced() ? 300 : 1200));
      if (reduced()) await wash(crane);
      else await Promise.race([crane(), skipped]);
      const wasSkipped = await Promise.race([skipped.then(() => true), sleep(0).then(() => false)]);
      if (!wasSkipped && !reduced()) await Promise.race([sleep(endCardDelayMs), skipped]);
      endSkip.hide();
      document.documentElement.classList.remove('rm-ending');
      skipEnding = null;
      endCard.show();
    })().finally(() => { ending = null; });
    return ending;
  }
  function skipTheEnding() {
    if (!skipEnding) return false;
    W('skipCrane');
    skipEnding();
    return true;
  }

  function createEndingSkip() {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rm-ending-skip';
    b.hidden = true;
    b.innerHTML = 'Skip <span aria-hidden="true">⟶</span>';
    b.setAttribute('aria-label', 'Skip the dawn flight');
    b.addEventListener('click', () => skipTheEnding());
    root.appendChild(b);
    return {
      show() { b.hidden = false; b.focus({ preventScroll: true }); },
      hide() { const had = document.activeElement === b; b.hidden = true; if (had) document.body.focus?.(); },
    };
  }

  function createEndCard() {
    const el = document.createElement('section');
    el.className = 'rm-endcard';
    el.hidden = true;
    el.setAttribute('aria-labelledby', 'rm-end-title');
    const socials = (site.socials || []).filter((s) => hasValue(s.url)).slice(0, 3);
    el.innerHTML = `<h2 id="rm-end-title" class="rm-title" tabindex="-1">Thank you for reading the vale.</h2>
<p class="rm-end-line">${esc(site.name)}${hasValue(site.email) ? ` · <a href="mailto:${esc(site.email)}">${esc(site.email)}</a>` : ''}${socials.map((s) => ` · <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}<span class="rm-vh"> (opens in new tab)</span></a>`).join('')}</p>
<p class="rm-actions"><button type="button" class="rm-btn" data-rm-wander>Wander freely</button> <a class="rm-btn" href="${esc(codexHref)}">Read plainly</a></p>
<button type="button" class="rm-close rm-end-close" data-rm-end-close aria-label="Close"><span aria-hidden="true">×</span></button>`;
    root.appendChild(el);
    el.querySelector('[data-rm-end-close]').addEventListener('click', () => { api.hide(); W('releaseCamera'); });
    el.querySelector('[data-rm-wander]').addEventListener('click', () => {
      api.hide(); progress.setFreeRoam(true); panels.close({ restoreFocus: false });
      W('freeRoam', true); bus.emit('freeRoam');
      toast('Free roam: W A S D to walk, Shift to run, drag to look.');
    });
    const api = {
      show() { panels.close({ restoreFocus: false }); el.hidden = false; requestAnimationFrame(() => el.classList.add('rm-in')); el.querySelector('h2').focus(); bus.emit('endcard'); },
      hide() { el.classList.remove('rm-in'); el.hidden = true; },
      get open() { return !el.hidden; },
    };
    return api;
  }

  // under the map: the same facts the townsfolk give, in plain words
  function note(el) {
    const want = stops.filter((s) => 'BCDEF'.includes(s.id)), next = want.find((s) => !progress.isLit(s.id));
    el.textContent = `${want.length - want.filter((s) => !progress.isLit(s.id)).length} of ${want.length} landmarks lit.${next ? ` Next: ${next.name}.` : progress.beaconLit ? '' : ' The beacon waits.'}`;
    // small finds, once found; nothing says how many there are
    const found = progress.eggs().map((id) => EGGS[id]?.name).filter(Boolean);
    if (found.length) el.append(document.createElement('br'), `In the margin: ${found.join(', ')}.`);
  }

  // ---- map (M) --------------------------------------------------------------
  function createMap() {
    const d = document.createElement('dialog');
    d.className = 'rm-map';
    d.setAttribute('aria-labelledby', 'rm-map-title');
    const X = (x) => (x / 480) * 100, Y = (y) => 100 - (y / 360) * 100;
    d.innerHTML = `<h2 id="rm-map-title" class="rm-title">Map of Runemere</h2>
<div class="rm-map-art">
<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
  <ellipse cx="${X(250)}" cy="${Y(170)}" rx="${(95 / 480) * 100}" ry="${(60 / 360) * 100}" class="rm-map-mere"/>
  <polyline class="rm-map-path" points="${stops.map((s) => `${X(s.map[0])},${Y(s.map[1])}`).join(' ')}"/>
</svg>
<ol class="rm-map-stops">${stops.map((s) => `<li style="left:${X(s.map[0]).toFixed(1)}%;top:${Y(s.map[1]).toFixed(1)}%">
<a href="${SECTION_KIND[s.section] ? esc(routeFor(SECTION_KIND[s.section])) : './'}" data-stop="${esc(s.id)}"><span class="rm-map-dot" aria-hidden="true"></span><span class="rm-map-name">${esc(s.name)}</span> <span class="rm-map-sec">${esc(s.label)}</span></a></li>`).join('')}</ol>
</div>
<p class="rm-map-note"></p>
<form method="dialog"><button class="rm-btn">Close map</button></form>`;
    root.appendChild(d);
    let back = null;
    d.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-stop]');
      if (!a) { if (e.target === d) d.close(); return; }
      e.preventDefault();
      back = null;
      d.close();
      goTo(a.dataset.stop, { source: 'map' });
    });
    d.addEventListener('close', () => { back?.focus?.(); back = null; });
    return {
      el: d,
      show() { back = document.activeElement; bus.emit('map'); note(d.querySelector('.rm-map-note')); d.showModal(); stops.forEach((s) => d.querySelector(`a[data-stop="${s.id}"]`).dataset.state = hotspots.button(s.id)?.dataset.state || ''); },
      toggle() { d.open ? d.close() : this.show(); },
    };
  }

  // ---- sound offer: "♪ Hear the vale?" for 6 s, then the corner icon -------
  function createSoundOffer() {
    const btn = $('[data-rm-sound]');
    const offer = document.createElement('button');
    offer.type = 'button';
    offer.className = 'rm-sound-offer';
    offer.innerHTML = '<span aria-hidden="true">♪</span> Hear the vale?';
    offer.hidden = true;
    root.appendChild(offer);
    const set = (on) => {
      progress.setting('sound', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
      offer.hidden = true;
      W('sound', on); bus.emit('sound', on);
    };
    btn.addEventListener('click', () => set(!progress.setting('sound')));
    offer.addEventListener('click', () => set(true));
    btn.setAttribute('aria-label', progress.setting('sound') ? 'Sound on' : 'Sound off');
    return {
      offer() { if (progress.setting('sound')) return; offer.hidden = false; setTimeout(() => { offer.hidden = true; }, 6000); },
      toggle: () => set(!progress.setting('sound')),
    };
  }

  function addSettings(dialog) {
    const f = document.createElement('fieldset');
    f.className = 'rm-settings';
    f.innerHTML = `<legend>Settings</legend>
<label><input type="checkbox" data-set="reducedMotion"> Reduce motion</label>
<label><input type="checkbox" data-set="hints"> Show hints</label>
<button type="button" class="rm-link-btn" data-reset>Forget my progress</button>`;
    dialog.insertBefore(f, dialog.querySelector('form'));
    const rm = f.querySelector('[data-set="reducedMotion"]');
    const hi = f.querySelector('[data-set="hints"]');
    dialog.addEventListener('toggle', () => { rm.checked = reduced(); hi.checked = progress.setting('hints') !== false; });
    rm.addEventListener('change', () => { progress.setting('reducedMotion', rm.checked); document.documentElement.classList.toggle('rm-reduced', rm.checked); W('reducedMotion', rm.checked); });
    hi.addEventListener('change', () => { progress.setting('hints', hi.checked); hints.setEnabled(hi.checked); });
    f.querySelector('[data-reset]').addEventListener('click', () => { progress.reset(); ignitedHere = false; endingPending = false; updateStates(); toast('Progress forgotten. The lanterns are embers again.'); W('reset'); });
  }

  // ---- input ----------------------------------------------------------------
  chrome.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.matches('.rm-nav-toggle')) {
      const open = t.getAttribute('aria-expanded') !== 'true';
      t.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('rm-nav-open', open);
    } else if (t.matches('[data-rm-map]')) map.show();
    else if (t.matches('[data-rm-help]')) help.show();
    else if (t.matches('[data-rm-codex]')) { e.preventDefault(); toCodex(); }
    else if (t.matches('a[data-stop]')) {
      // nav strip: open now (content first), travel behind the panel
      nav.classList.remove('rm-nav-open');
      $('.rm-nav-toggle').setAttribute('aria-expanded', 'false');
    }
  });
  travelBtns.addEventListener('click', (e) => {
    if (e.target.closest('[data-rm-next]')) step(1);
    if (e.target.closest('[data-rm-prev]')) step(-1);
  });

  function toCodex() {
    const c = panels.current;
    const frag = c?.kind === 'project' ? `#project-${c.slug}` : c ? `#${c.kind === 'works' ? 'works' : c.kind}` : '';
    bus.emit('analytics', 'codex_opened');
    location.href = codexHref + frag;
  }

  const anyDialogOpen = () => !!document.querySelector('dialog[open]');
  createControls({
    enabled: () => !introRunning && !anyDialogOpen(),
    dispatch(action, a) {
      hints.poke();
      switch (action) {
        case 'next':
          if (endCard.open || ending) return false;
          return step(1);
        case 'prev': return step(-1);
        case 'jump': if (stops[a.index]) goTo(stops[a.index].id, { source: 'key' }); return true;
        case 'escape':
          if (skipTheEnding()) return true;
          if (endCard.open) { endCard.hide(); W('releaseCamera'); return true; }
          if (panels.isOpen) return panels.close();
          if (travelling) { W('stopTravel'); travelling = null; return true; }
          return false;
        case 'map': map.toggle(); return true;
        case 'codex': toCodex(); return true;
        case 'mute': sound.toggle(); return true;
        case 'help': help.toggle(); return true;
        case 'zoom': W('zoom', a.dir); return !!world.zoom;
        case 'look': if (panels.isOpen) return false; W('look', a.dir[0], a.dir[1]); return !!world.look;
        default: return false;
      }
    },
  });
  // ←/→ inside an open project panel move between workshops
  addEventListener('keydown', (e) => {
    if (introRunning || anyDialogOpen() || e.defaultPrevented) return;
    if (panels.current?.kind === 'project' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest?.('input, textarea')) {
      panels.step(e.key === 'ArrowRight' ? 1 : -1);
      e.preventDefault();
    }
  }, true);
  for (const ev of ['pointerdown', 'wheel', 'keydown']) addEventListener(ev, () => hints.poke(), { passive: true });
  progress.on('egg', (id) => bus.emit('analytics', `egg_found:${id}`));
  eggs.on('egg', (info) => {
    W('egg', info);
    bus.emit('egg', info);
    toast(info.isNew ? `A hand-bell rings: ${info.name}.` : info.name);
    if (info.open) panels.open(info.open, null, { source: 'egg' });
    if (info.travelTo) goTo(info.travelTo, { source: 'egg' });
  });
  if (reduced()) document.documentElement.classList.add('rm-reduced');
  hints.setEnabled(progress.setting('hints') !== false);

  // ---- boot: deep link, or intro --------------------------------------------
  const deep = panels.openFromLocation({ focus: true });
  const variant = playIntro ? pickVariant({ reducedMotion: reduced(), returning: progress.isReturning(), deepLink: !!deep }) : 'none';
  const intro = createIntro({
    content, root, mode: introMode, variant, codexHref,
    onBeat: (shot, info) => { W('introBeat', shot, info); if (shot.name === 'crane' || shot.name === 'title-card' || info.skipped) hero.hidden = false; },
    onFrame: (shot, local, t) => W('introFrame', shot, local, t),
  });
  intro.on('line', (d) => { announce(`Folio: ${d.text}`); W('folioLine', d); });
  intro.on('skip', () => bus.emit('analytics', 'intro_skipped'));
  introRunning = variant !== 'none';
  document.documentElement.classList.toggle('rm-during-intro', introRunning);
  const introDone = intro.play().then((info) => {
    introRunning = false;
    document.documentElement.classList.remove('rm-during-intro');
    progress.markIntroSeen();
    hero.hidden = false;
    if (!deep) {
      here = 'A';
      progress.visit('A');
      W('introDone', info);
      updateStates();
      showFolioPrompt();
      const touch = globalThis.matchMedia?.('(pointer: coarse)').matches;
      hints.show('first-follow', touch ? 'Tap › or Folio to follow. ☰ opens the sections and the plain Codex.' : 'Press → or Space to follow Folio. M for the map, P to read plainly, ? for keys.', { ms: 7000 });
      announce(`${site.name}, ${site.role}. Arrived at the Waystone Arch. Press the right arrow to follow Folio to the next stop, or use the sections menu.`);
    } else {
      W('introDone', info);
    }
    setTimeout(() => sound.offer(), deep ? 0 : 7500);   // (after the first hint: one line at a time)
    hints.poke();
    bus.emit('ready', { deepLink: deep, intro: info });
    return info;
  });
  // return visitors: the lanterns they lit last time glow again (§2.2), and a
  // beacon lit before stays lit at dawn (no ravens, no crane)
  for (const id of progress.lit()) if (id !== 'F' || !progress.beaconLit) W('light', id, { t: progress.timeOfDay() });
  if (progress.beaconLit) { ignitedHere = true; W('light', 'F', { t: 1 }); W('beacon', { mode: 'restore', restore: true, reducedMotion: reduced() }); }
  if (deep) { here = { about: 'B', works: 'C', project: 'C', chronicle: 'D', skills: 'E', contact: 'F' }[deep.kind] || null; W('travelTo', here, { instant: true, source: 'deeplink' }); }
  updateStates();

  // ---- public API -----------------------------------------------------------
  return {
    content, progress, panels, intro, introDone, hints, eggs, hotspots, help, map, endCard,
    skipEnding: skipTheEnding, get ending() { return !!ending; },
    on: bus.on,
    get here() { return here; },
    get travelling() { return travelling; },
    update(cam = camera()) {
      if (!cam) return;
      folioPrompt.update(cam);
      const said = folioPrompt.shown;
      if (said) { followT ||= performance.now(); if (performance.now() - followT > 3000) followed.add(folioPrompt.next); }
      if (world.positionOf) hotspots.update(cam, said || labelRules.speaking.size > 0);
    },
    goTo, next: () => step(1), prev: () => step(-1),
    onEnterLandmark: (id) => arrive(id, { source: 'world' }),
    openContent: (kind, slug) => panels.open(kind, slug, { source: 'api' }),
    closeContent: () => panels.close(),
    lightBeacon,
    announce, toast,
    say(text, ms = 1800) { const p = createWorldPrompt({ root, className: 'rm-prompt-say', text }); p.attach(() => W('folioPosition'), camera()).show(); const iv = setInterval(() => p.update(camera()), 16); setTimeout(() => { clearInterval(iv); p.remove(); }, ms); announce(text); },
    reducedMotion: reduced,
  };
}

export function codexReason() {
  try {
    if (navigator.connection?.saveData) return 'save-data';
    const c = document.createElement('canvas');
    if (!c.getContext('webgl2')) return 'no-webgl2';
  } catch { return 'error'; }
  return null;
}
