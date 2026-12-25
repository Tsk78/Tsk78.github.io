// Pure HTML-string renderers shared by the world's panels (panels.js) and
// the plain Codex page (tools/build-codex.mjs). No DOM, no globals.
//
// opts.mode: 'panel' | 'codex'
// opts.h:    base heading level for the section title (panel 2, codex 2)
// opts.projectHref(slug): link target for a project (panels: the route path,
//                         relative to the Runemere root, which is the page's <base>)

import { esc, isPlaceholder, hasValue, safeUrl, isExternal } from './util.js';

const NEW_TAB = '<span class="rm-vh"> (opens in new tab)</span>';

export function text(v) {
  if (isPlaceholder(v)) return `<span class="rm-ph" title="Placeholder: not filled in yet">${esc(v)}</span>`;
  return esc(v);
}

export function link(url, label, { cls = '', arrow = true } = {}) {
  const href = safeUrl(url);
  if (!href) return text(isPlaceholder(url) ? url : label);
  const ext = isExternal(href);
  return `<a${cls ? ` class="${cls}"` : ''} href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${esc(label)}${ext && arrow ? ' <span aria-hidden="true">↗</span>' + NEW_TAB : ''}</a>`;
}

const defaults = (o = {}) => ({ mode: 'panel', h: 2, idPrefix: 'rm', projectHref: (s) => `projects/${s}/`, ...o });
const H = (n, inner, attrs = '') => `<h${n}${attrs}>${inner}</h${n}>`;
const paras = (list) => (list || []).map((p) => `<p>${text(p)}</p>`).join('');

export function renderHero(c, o) {
  o = defaults(o);
  const s = c.site;
  return `<p class="rm-kicker">${esc(c.stops[0]?.name || 'Waystone Arch')}</p>
${H(o.h, esc(s.name), ` id="${o.idPrefix}-hero-title" class="rm-title" tabindex="-1"`)}
<p class="rm-role">${text(s.role)}${hasValue(s.city) ? ` · ${esc(s.city)}` : ''}</p>
${hasValue(s.oneLiner) ? `<p class="rm-pitch">${esc(s.oneLiner)}</p>` : ''}`;
}

export function renderAbout(c, o) {
  o = defaults(o);
  const a = c.about;
  const portrait = hasValue(a.portrait?.src)
    ? `<figure class="rm-portrait"><img src="${esc(safeUrl(a.portrait.src))}" alt="${esc(a.portrait.alt || '')}" loading="lazy" width="320" height="400"></figure>`
    : '';
  const values = (a.values || []).length
    ? `${H(o.h + 1, 'What I care about')}<ul class="rm-values">${a.values.map((v) => `<li>${text(v)}</li>`).join('')}</ul>` : '';
  const now = filled(a.now) ? `${H(o.h + 1, 'Now')}<p>${text(a.now)}</p>` : '';
  const shortcuts = o.mode === 'panel'
    ? `<p class="rm-actions">${cvLink(c, 'Download CV')} <a class="rm-btn" href="contact/">Say hello</a></p>`
    : '';
  return `<p class="rm-kicker">Hearthstead</p>
${H(o.h, 'About', ` id="${o.idPrefix}-about-title" class="rm-title" tabindex="-1"`)}
${travelPass(c)}${portrait}<div class="rm-prose">${paras(a.bio)}</div>${values}${now}${shortcuts}`;
}

// About as a wooden travel pass: who, where he studies, what he makes, where to
// find him. Words only: no level, class or score. History stays in the Tower.
function travelPass(c) {
  const p = c.about.pass, s = c.site;
  if (!p) return '';
  const find = (s.socials || []).filter((x) => hasValue(x.url)).map((x) => link(x.url, x.label)).join(' ');
  const rows = [['Studies', text(p.studies), p.studies], ['Makes', text(p.makes), p.makes],
    ['Carries', (p.carries || []).map(text).join(', '), (p.carries || []).join('')], ['Find', find, find]]
    .filter((r) => filled(r[2])).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  return `<div class="rm-pass"><p class="rm-pass-name">${esc(s.name)} <span>${esc(s.handle || '')}</span></p><dl>${rows}</dl></div>
`;
}

export function cvLink(c, label = 'Take the scroll (PDF)') {
  const cv = c.site.cv;
  if (!filled(cv)) return '';
  if (!hasValue(cv)) return `<span class="rm-btn rm-btn-ph" title="CV not uploaded yet">${esc(label)} ${text(cv || '[CV.pdf]')}</span>`;
  return `<a class="rm-btn" href="${esc(safeUrl(cv))}" download data-rm-event="cv">${esc(label)}</a>`;
}

const filled = (v) => v != null && v !== '';

function meta(p) {
  const team = isPlaceholder(p.team) || !filled(p.team) ? text(p.team) : `${esc(p.team)} ${p.team === '1' ? 'person' : 'people'}`;
  const rows = [['Kind', text(p.kind), p.kind], ['State', text(p.state), p.state], ['Role', text(p.role), p.role], ['Year', text(p.year), p.year], ['Team', team, p.team]]
    .filter((r) => filled(r[2])).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`);
  return rows.length ? `<dl class="rm-meta">${rows.join('')}</dl>` : '';
}

function media(p, o) {
  const m = p.media;
  if (!m || !hasValue(m.poster)) return '';
  const src = esc(safeUrl(m.poster));
  const video = hasValue(m.video)
    ? `<video class="rm-media-true" src="${esc(safeUrl(m.video))}" poster="${src}" muted loop playsinline autoplay aria-label="${esc(m.alt || '')}"></video>`
    : `<img class="rm-media-true" src="${src}" alt="${esc(m.alt || '')}" loading="lazy">`;
  const toggle = o.mode === 'panel'
    ? `<button type="button" class="rm-glyph-toggle" aria-pressed="false" data-rm-glyph>Glyph view</button>` : '';
  return `<figure class="rm-media" data-poster="${src}">${video}${toggle}</figure>`;
}

function projectLinks(p) {
  const L = p.links || {};
  const out = [];
  if (hasValue(L.live)) out.push(link(L.live, p.liveLabel || 'Visit', { cls: 'rm-btn' }));
  if (hasValue(L.source)) out.push(link(L.source, 'Source', { cls: 'rm-btn' }));
  if (hasValue(L.caseStudy)) out.push(link(L.caseStudy, 'Case study', { cls: 'rm-btn' }));
  return out.length ? `<p class="rm-actions">${out.join(' ')}</p>` : '';
}

export function renderProject(c, p, o) {
  o = defaults(o);
  const n = c.projects.length;
  const prev = c.projects[(p.index - 1 + n) % n];
  const next = c.projects[(p.index + 1) % n];
  const tools = (p.tools || []).length
    ? `<ul class="rm-chips" aria-label="Tools">${p.tools.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  const footer = o.mode === 'panel' && n > 1
    ? `<nav class="rm-pager" aria-label="More projects">
<a href="${o.projectHref(prev.slug)}" data-rm-dir="-1" rel="prev"><span aria-hidden="true">‹</span> ${esc(prev.title)}</a>
<span class="rm-count">${p.index + 1} / ${n}</span>
<a href="${o.projectHref(next.slug)}" data-rm-dir="1" rel="next">${esc(next.title)} <span aria-hidden="true">›</span></a>
</nav>` : '';
  const id = `${o.idPrefix}-project-${esc(p.slug)}`;
  const kicker = o.mode === 'panel'
    ? `Guild Row · ${esc(p.workshopTheme ? cap(p.workshopTheme) + "'s" : 'Workshop')}`
    : '';
  return `${kicker ? `<p class="rm-kicker">${kicker}</p>` : ''}
${H(o.mode === 'panel' ? o.h : o.h + 1, esc(p.title), ` id="${id}-title" class="rm-title" tabindex="-1"`)}
${filled(p.pitch) ? `<p class="rm-pitch">${text(p.pitch)}</p>` : ''}
${media(p, o)}${meta(p)}
<div class="rm-prose">${paras(p.description)}</div>
${tools}${projectLinks(p)}${footer}`;
}

export function renderWorks(c, o) {
  o = defaults(o);
  return `<p class="rm-kicker">Guild Row</p>
${H(o.h, 'Works', ` id="${o.idPrefix}-works-title" class="rm-title" tabindex="-1"`)}
<p class="rm-lede">${c.projects.length} workshops, one per project. Pick one to read it.</p>
<ol class="rm-works">${c.projects.map((p) => `<li><a href="${o.projectHref(p.slug)}" data-rm-project="${esc(p.slug)}">
<span class="rm-emblem" aria-hidden="true">${esc(p.emblem || '◆')}</span>
<span class="rm-works-title">${esc(p.title)}</span>
<span class="rm-works-pitch">${text(p.pitch)}</span>
<span class="rm-works-tools">${esc((p.tools || []).join(' · '))}</span></a></li>`).join('')}</ol>
${renderMore(c, { ...o, h: o.h + 1 })}`;
}

// smaller and older work: a line each, linked out (no workshop of its own)
export function renderMore(c, o) {
  o = defaults(o);
  if (!(c.more || []).length) return '';
  return `${H(o.h, 'More work', ` id="${o.idPrefix}-more-title"`)}
<ul class="rm-more">${c.more.map((m) => `<li>${link(m.href, m.title)} <span class="rm-more-note">${text(m.note)}</span></li>`).join('')}</ul>
<p class="rm-more-note">Everything else is at ${link('https://github.com/Tsk78', 'github.com/Tsk78')}.</p>`;
}

function entry(e, o) {
  const dates = [e.start, e.end].filter((x) => x != null && x !== '').map(text).join(' – ');
  return `<li class="rm-entry" data-vignette="${esc(e.vignette || '')}">
${H(o.h + 2, `${text(e.role)} <span class="rm-at">· ${text(e.org)}</span>`)}
${dates || filled(e.place) ? `<p class="rm-when">${[dates, filled(e.place) ? text(e.place) : ''].filter(Boolean).join(' · ')}</p>` : ''}
${(e.bullets || []).length ? `<ul>${e.bullets.map((b) => `<li>${text(b)}</li>`).join('')}</ul>` : ''}</li>`;
}

export function renderChronicle(c, o) {
  o = defaults(o);
  const ch = c.chronicle;
  return `<p class="rm-kicker">Chronicle Tower</p>
${H(o.h, 'Chronicle', ` id="${o.idPrefix}-chronicle-title" class="rm-title" tabindex="-1"`)}
${ch.entries.length ? `${H(o.h + 1, 'Experience')}<ol class="rm-entries">${ch.entries.map((e) => entry(e, o)).join('')}</ol>` : ''}
${ch.education.length ? `${H(o.h + 1, 'Education')}<ol class="rm-entries">${ch.education.map((e) => entry(e, o)).join('')}</ol>` : ''}
${cvLink(c) ? `<p class="rm-actions">${cvLink(c)}</p>` : ''}`;
}

export function renderSkills(c, o) {
  o = defaults(o);
  const groups = c.skills.groups.map((g, gi) => `<section class="rm-skill" data-rm-stone="${gi}" aria-labelledby="${o.idPrefix}-sk-${gi}">
${H(o.h + 1, `<span class="rm-rune" aria-hidden="true">${esc(g.rune || '')}</span> ${text(g.name)}`, ` id="${o.idPrefix}-sk-${gi}"`)}
${g.items.length ? `<dl>${g.items.map((it) => `<div><dt>${text(it.name)}${it.years ? ` <span class="rm-years">${esc(it.years)} y</span>` : ''}</dt>${
    it.projects.length ? `<dd>${it.projects.map((s) => `<a href="${o.projectHref(s)}" data-rm-project="${esc(s)}">${esc(c.project(s)?.title || s)}</a>`).join('<span class="rm-comma">, </span>')}</dd>` : ''}</div>`).join('')}</dl>` : '<p class="rm-muted">Not written yet.</p>'}
</section>`).join('');
  return `<p class="rm-kicker">The Moonring</p>
${H(o.h, 'Skills', ` id="${o.idPrefix}-skills-title" class="rm-title" tabindex="-1"`)}
<p class="rm-lede">Grouped, not ranked.${o.mode === 'panel' ? ' Each one is tied to the work that used it.' : ''}</p>
<div class="rm-skills">${groups}</div>`;
}

export function renderContact(c, o) {
  o = defaults(o);
  const s = c.site;
  const row = (k, v) => (v ? `<li><span class="rm-dt">${k}</span> <span>${v}</span></li>` : '');
  const email = !filled(s.email) ? '' : hasValue(s.email)
    ? `<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>${o.mode === 'panel' ? ` <button type="button" class="rm-link-btn" data-rm-copy="${esc(s.email)}">Copy</button>` : ''}`
    : text(s.email);
  const socials = (s.socials || []).filter((x) => filled(x.url))
    .map((x) => row(esc(x.label), hasValue(x.url) ? link(x.url, x.handle || x.url) : text(x.url))).join('');
  const actions = o.mode === 'panel'
    ? `<div class="rm-beacon-actions">
<button type="button" class="rm-btn rm-btn-rune" data-rm-beacon="mail"><span class="rm-rune" aria-hidden="true">ᛒ</span> Light the beacon</button>
<button type="button" class="rm-link-btn" data-rm-beacon="light">Just light it</button>
<p class="rm-muted rm-small">Lighting the beacon opens your email app${hasValue(s.email) ? ' and copies the address' : ''}. “Just light it” sends nothing.</p>
</div>` : '';
  return `<p class="rm-kicker">Beacon Keep</p>
${H(o.h, 'Contact', ` id="${o.idPrefix}-contact-title" class="rm-title" tabindex="-1"`)}
${actions}
<ul class="rm-contact">
${row('Email', email)}
${socials}
${row('Availability', filled(s.availability) ? text(s.availability) : '')}
${row('Based in', [s.city, s.timeZone].filter(filled).map(text).join(' · '))}
${row('CV', cvLink(c, 'Download CV'))}
</ul>`;
}

export function renderUnfinished(c, o) {
  o = defaults(o);
  return `<p class="rm-kicker">Isle of the Drowned Bell</p>
${H(o.h, 'Unfinished works', ` id="${o.idPrefix}-unfinished-title" class="rm-title" tabindex="-1"`)}
<ul class="rm-entries">${(c.unfinished || []).map((u) => `<li>${H(o.h + 1, esc(u.title))}<p>${text(u.note)}</p></li>`).join('')}</ul>`;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
