// Content panels (§6.2): semantic HTML over the canvas. Right-hand panel on
// desktop, bottom sheet with three detents on phones. Hash deep links
// (#/projects/<slug>, #/about, ...) open panels; Back closes them.

import * as R from './render.js';
import { emitter, esc, clamp } from './util.js';

const KIND_STOP = { about: 'B', works: 'C', project: 'C', chronicle: 'D', skills: 'E', contact: 'F', unfinished: null };
const DETENTS = { peek: 0.22, half: 0.55, full: 0.92 };
const RAMP = ' .:-=+*#%8@';

// Routes (§2.7, §8.6). Every panel has a real path under the Runemere root
// (about/, projects/, projects/<slug>/, chronicle/, skills/, contact/), each
// with a prerendered page (tools/build-routes.mjs), so a copied address is a
// deep link that also works without JavaScript. The old hash routes
// (#/about, #/projects/<slug>) still open panels. The Drowned Bell panel is
// a secret and keeps its hash (#/unfinished): it has no page of its own.
export const ROOT = new URL('../../', import.meta.url);
const ROUTED = { about: 'about', works: 'projects', chronicle: 'chronicle', skills: 'skills', contact: 'contact' };

// path relative to the root ('' for the home page), or a hash for unrouted kinds
export function routeFor(kind, slug) {
  if (kind === 'project') return `projects/${slug}/`;
  if (ROUTED[kind]) return `${ROUTED[kind]}/`;
  return `#/${kind}`;
}
// absolute same-origin URL path for a route (what goes in the address bar)
export function routeUrl(kind, slug, search = '') {
  const r = routeFor(kind, slug);
  return r.startsWith('#') ? ROOT.pathname + search + r : ROOT.pathname + r + search;
}

function fromParts(a, b) {
  if ((a === 'projects' || a === 'works') && b) return { kind: 'project', slug: b };
  if (a === 'projects' || a === 'works') return { kind: 'works' };
  if (a in KIND_STOP) return { kind: a };
  return null;
}

// '#/about', '#/projects/telebot' (hash routes)
export function parseRoute(hash) {
  const m = /^#\/([\w-]+)(?:\/([\w-]+))?\/?$/.exec(hash || '');
  return m ? fromParts(m[1], m[2]) : null;
}

// a path under the root: '/runemere/about/', '/runemere/projects/telebot/'
export function parsePath(pathname, root = ROOT.pathname) {
  if (!pathname || !pathname.startsWith(root)) return null;
  const rest = pathname.slice(root.length).replace(/index\.html$/, '');
  const m = /^([\w-]+)(?:\/([\w-]+))?\/?$/.exec(rest);
  if (!m || m[1] === 'unfinished') return null;
  return fromParts(m[1], m[2]);
}

// any href or location: hash route first, then the path
export function parseHref(href, base = location.href) {
  if (!href) return null;
  if (href.startsWith('#')) return parseRoute(href);
  let u;
  try { u = new URL(href, base); } catch { return null; }
  if (u.origin !== ROOT.origin) return null;
  return parseRoute(u.hash) || (u.hash && !u.hash.startsWith('#/') ? null : parsePath(u.pathname));
}

export function createPanels({ content, root = document.body, toast = () => {}, mobileQuery = '(max-width: 720px)', history: useHistory = true }) {
  const bus = emitter();
  const el = document.createElement('main');
  el.id = 'rm-main';
  el.className = 'rm-panel';
  el.hidden = true;
  el.setAttribute('aria-label', 'Content');
  el.innerHTML = `
<div class="rm-sheet-handle" role="toolbar" aria-label="Panel size">
  <button type="button" class="rm-handle" data-rm-handle aria-label="Resize panel"><span aria-hidden="true"></span></button>
</div>
<button type="button" class="rm-close" data-rm-close aria-label="Close panel"><span aria-hidden="true">×</span></button>
<div class="rm-panel-body" tabindex="-1"><article class="rm-article"></article></div>`;
  root.appendChild(el);
  const body = el.querySelector('.rm-panel-body');
  const article = el.querySelector('.rm-article');
  const mq = globalThis.matchMedia?.(mobileQuery);

  let current = null; // { kind, slug }
  let opener = null;
  let pushed = false;
  let detent = 'half';
  const homeTitle = content.site?.name ? `${content.site.name} · ${content.site.role} | Runemere portfolio` : document.title;
  // per-route <title>, matching the prerendered pages (tools/build-routes.mjs)
  function setTitle(kind, slug) {
    const name = content.site?.name || '';
    const label = !kind ? null : kind === 'project' ? content.project(slug)?.title
      : { about: 'About', works: 'Works', chronicle: 'Chronicle', skills: 'Skills', contact: 'Contact', unfinished: null }[kind];
    document.title = label ? `${name} · ${label} | Runemere portfolio` : homeTitle;
  }

  const isMobile = () => !!mq?.matches;
  function setDetent(d, px) {
    detent = d;
    el.dataset.detent = d;
    el.style.setProperty('--rm-sheet-h', px != null ? `${px}px` : `${DETENTS[d] * 100}dvh`);
    bus.emit('detent', { detent: d, fraction: px != null ? px / innerHeight : DETENTS[d] });
  }

  function html(kind, slug) {
    const o = { mode: 'panel', h: 2, idPrefix: 'rm' };
    switch (kind) {
      case 'about': return R.renderAbout(content, o);
      case 'works': return R.renderWorks(content, o);
      case 'project': { const p = content.project(slug); return p ? R.renderProject(content, p, o) : null; }
      case 'chronicle': return R.renderChronicle(content, o);
      case 'skills': return R.renderSkills(content, o);
      case 'contact': return R.renderContact(content, o);
      case 'unfinished': return R.renderUnfinished(content, o);
      default: return null;
    }
  }

  // Skill cords: on a wide panel a cord runs from each skill to every project
  // that used it. Drawing only: the list and its links are the content, and
  // hover, focus and the lit cord are all CSS (.rm-cords, story.css).
  const cords = new ResizeObserver(() => requestAnimationFrame(tieCords));
  function tieCords() {
    article.querySelectorAll('.rm-cords').forEach((s) => s.remove());
    if (isMobile()) return;
    for (const row of article.querySelectorAll('.rm-skill dl > div')) {
      const box = row.getBoundingClientRect(), from = row.querySelector('dt').getBoundingClientRect();
      const x0 = from.right - box.left + 10, y0 = from.top + from.height / 2 - box.top + 1;
      const paths = [...row.querySelectorAll('dd a')].map((a) => {
        const r = a.getBoundingClientRect(), x1 = r.left - box.left - 10, y1 = r.top + r.height / 2 - box.top + 1;
        const sag = Math.min(9, (x1 - x0) * 0.05), m = (x0 + x1) / 2;
        return `M${x0} ${y0}C${m} ${y0 + sag} ${m} ${y1 + sag} ${x1} ${y1}`;
      });
      if (!paths.length || from.right + 40 > row.querySelector('dd').getBoundingClientRect().left) continue;
      row.insertAdjacentHTML('beforeend', `<svg class="rm-cords" aria-hidden="true" focusable="false">${paths.map((d) => `<path d="${d}"/><path class="rm-cord-lit" pathLength="1" d="${d}"/>`).join('')}<circle cx="${x0}" cy="${y0}" r="2.5"/></svg>`);
    }
  }

  function open(kind, slug, { from = null, push = true, focus = true, source = 'ui' } = {}) {
    const markup = html(kind, slug);
    if (markup == null) return false;
    const wasOpen = !!current;
    const same = current && current.kind === kind && current.slug === slug;
    if (!wasOpen) opener = from || (document.activeElement !== document.body ? document.activeElement : null);
    current = { kind, slug: slug || null };
    if (!same) {
      article.innerHTML = markup;
      article.dataset.kind = kind;
      body.scrollTop = 0;
      cords.unobserve(article); if (kind === 'skills') cords.observe(article);
    }
    el.hidden = false;
    el.dataset.kind = kind;
    document.documentElement.classList.add('rm-panel-open');
    if (isMobile() && !wasOpen) setDetent('half');
    requestAnimationFrame(() => el.classList.add('rm-in'));

    if (useHistory) {
      const url = routeUrl(kind, slug, location.search);
      const now = location.pathname + location.search + (location.hash.startsWith('#/') ? location.hash : '');
      if (now !== url) {
        if (wasOpen || !push) history.replaceState({ rm: pushed }, '', url);
        else { history.pushState({ rm: true }, '', url); pushed = true; }
      }
      setTitle(kind, slug);
    }
    if (focus) (article.querySelector('.rm-title') || body).focus({ preventScroll: true });
    const detail = { kind, slug: slug || null, stop: KIND_STOP[kind], project: kind === 'project' ? content.project(slug) : null, source };
    bus.emit('open', detail);
    return true;
  }

  function close({ restoreFocus = true, fromHistory = false } = {}) {
    if (!current) return false;
    const was = current;
    current = null;
    el.classList.remove('rm-in');
    document.documentElement.classList.remove('rm-panel-open');
    const done = () => { if (!current) el.hidden = true; };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done(); else setTimeout(done, 260);
    if (useHistory && !fromHistory) {
      if (pushed && history.state?.rm) { pushed = false; history.back(); }
      else history.replaceState(null, '', ROOT.pathname + location.search);
    }
    if (useHistory) setTitle(null);
    pushed = fromHistory ? false : pushed;
    if (restoreFocus && opener && document.contains(opener) && !el.contains(opener)) opener.focus({ preventScroll: true });
    else if (el.contains(document.activeElement)) (document.getElementById('rm-nav') || document.body).focus?.({ preventScroll: true }); // never leave focus in a hidden panel
    opener = null;
    bus.emit('close', was);
    return true;
  }

  // Router: route links anywhere in the page (paths or old hashes) go through here.
  function navigate(href, opts = {}) {
    const r = parseHref(href);
    if (!r) return false;
    return open(r.kind, r.slug, opts);
  }
  function onPop() {
    const r = parseRoute(location.hash) || parsePath(location.pathname);
    if (r) open(r.kind, r.slug, { push: false, source: 'history' });
    else close({ fromHistory: true });
  }
  if (useHistory) addEventListener('popstate', onPop);

  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download') || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (!parseHref(a.getAttribute('href'), document.baseURI)) return;
    e.preventDefault();
    navigate(new URL(a.getAttribute('href'), document.baseURI).href, { from: el.contains(a) ? opener : a, source: 'link' });
  });

  // Panel-local interactions
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.matches('[data-rm-close]')) return close();
    if (t.matches('[data-rm-handle]')) {
      const order = ['peek', 'half', 'full'];
      return setDetent(order[(order.indexOf(detent) + 1) % order.length]);
    }
    if (t.matches('[data-rm-copy]')) {
      const ok = await copyText(t.dataset.rmCopy);
      toast(ok ? 'Copied the address.' : 'Could not copy. Select the address instead.');
      bus.emit('copy', { text: t.dataset.rmCopy, ok });
      return;
    }
    if (t.matches('[data-rm-beacon]')) return bus.emit('beacon', { mode: t.dataset.rmBeacon, button: t });
    if (t.matches('[data-rm-glyph]')) return toggleGlyph(t);
    if (t.matches('[data-rm-event]')) bus.emit(t.dataset.rmEvent, {});
  });

  // Skills: a group gaining focus or a click "touches" its stone
  el.addEventListener('focusin', (e) => stoneFrom(e.target));
  el.addEventListener('pointerdown', (e) => stoneFrom(e.target));
  let lastStone = -1;
  function stoneFrom(t) {
    const sec = t.closest?.('[data-rm-stone]');
    if (!sec) return;
    const index = +sec.dataset.rmStone;
    if (index === lastStone) return;
    lastStone = index;
    article.querySelectorAll('.rm-skill').forEach((s) => s.classList.toggle('rm-chosen', s === sec));
    const g = content.skills.groups[index];
    const projects = [...new Set(g.items.flatMap((i) => i.projects))];
    bus.emit('stone', { index, group: g, projects });
  }

  // Chronicle: scroll position drives the tower camera
  body.addEventListener('scroll', () => {
    if (current?.kind !== 'chronicle') return;
    const max = body.scrollHeight - body.clientHeight;
    const progress = max > 0 ? clamp(body.scrollTop / max, 0, 1) : 0;
    const entries = [...article.querySelectorAll('.rm-entry')];
    const top = body.getBoundingClientRect().top + body.clientHeight * 0.35;
    let index = 0;
    entries.forEach((en, i) => { if (en.getBoundingClientRect().top < top) index = i; });
    bus.emit('chronicleScroll', { progress, index, count: entries.length });
  }, { passive: true });

  // Bottom sheet drag (phones)
  const handle = el.querySelector('.rm-sheet-handle');
  let drag = null;
  handle.addEventListener('pointerdown', (e) => {
    if (!isMobile()) return;
    drag = { y: e.clientY, h: el.getBoundingClientRect().height, moved: false };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = drag.y - e.clientY;
    if (Math.abs(dy) > 6) drag.moved = true;
    if (drag.moved) { el.classList.add('rm-dragging'); setDetent(detent, clamp(drag.h + dy, 60, innerHeight * 0.95)); }
  });
  const endDrag = (e) => {
    if (!drag) return;
    el.classList.remove('rm-dragging');
    if (drag.moved) {
      const frac = el.getBoundingClientRect().height / innerHeight;
      if (frac < DETENTS.peek * 0.7) { drag = null; setDetent('half'); close(); return; }
      const best = Object.entries(DETENTS).sort((a, b) => Math.abs(a[1] - frac) - Math.abs(b[1] - frac))[0][0];
      setDetent(best);
      e.preventDefault();
      handle.addEventListener('click', (ev) => ev.stopPropagation(), { capture: true, once: true });
    }
    drag = null;
  };
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);
  handle.addEventListener('keydown', (e) => {
    const order = ['peek', 'half', 'full'];
    const i = order.indexOf(detent);
    if (e.key === 'ArrowUp') { setDetent(order[Math.min(2, i + 1)]); e.preventDefault(); }
    if (e.key === 'ArrowDown') { if (i === 0) close(); else setDetent(order[i - 1]); e.preventDefault(); }
  });
  setDetent('half');

  function toggleGlyph(btn) {
    const fig = btn.closest('.rm-media');
    const on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    fig.classList.toggle('rm-glyph-on', on);
    if (on && !fig.querySelector('pre')) {
      const img = fig.querySelector('img, video');
      const pre = document.createElement('pre');
      pre.className = 'rm-media-glyph';
      pre.setAttribute('aria-hidden', 'true');
      pre.textContent = toAscii(img, 72);
      fig.insertBefore(pre, btn);
    }
    bus.emit('glyph', { on });
  }

  // projects: keyboard ←/→ between neighbours (called by controls)
  function step(dir) {
    if (current?.kind !== 'project') return false;
    const n = content.projects.length;
    const p = content.project(current.slug);
    const next = content.projects[(p.index + dir + n) % n];
    return open('project', next.slug, { source: 'step' });
  }

  return {
    el, open, close, navigate, step, on: bus.on,
    get current() { return current ? { ...current } : null; },
    get isOpen() { return !!current; },
    // read the hash on boot; returns the route it opened, or null
    openFromLocation(opts = {}) {
      const r = parseRoute(location.hash) || parsePath(location.pathname);
      if (r && open(r.kind, r.slug, { push: false, source: 'deeplink', ...opts })) return r;
      return null;
    },
    setDetent,
    get detent() { return detent; },
    // width (px) the panel covers on the right, for the camera to reframe
    coverage() {
      if (!current) return { right: 0, bottom: 0 };
      const r = el.getBoundingClientRect();
      return isMobile() ? { right: 0, bottom: r.height } : { right: innerWidth - r.left, bottom: 0 };
    },
  };
}

export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* fall through */ }
  try {
    const ta = Object.assign(document.createElement('textarea'), { value: t });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

// Renders an image or video frame as text using the dressed-stone ramp.
export function toAscii(src, cols = 72) {
  try {
    const w = src.naturalWidth || src.videoWidth || 320;
    const h = src.naturalHeight || src.videoHeight || 180;
    const rows = Math.round((cols * h) / w / 2);
    const c = document.createElement('canvas');
    c.width = cols; c.height = rows;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, 0, 0, cols, rows);
    const d = g.getImageData(0, 0, cols, rows).data;
    let out = '';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        out += RAMP[Math.min(RAMP.length - 1, Math.floor(l * RAMP.length))];
      }
      out += '\n';
    }
    return out;
  } catch { return esc('[ glyph view unavailable ]'); }
}
