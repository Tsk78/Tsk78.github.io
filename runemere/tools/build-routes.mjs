#!/usr/bin/env node
// Prerenders one static page per panel (§2.7, §8.6) so every landmark has its
// own shareable address that also works for search engines and without
// JavaScript:
//
//   about/  projects/  projects/<slug>/  chronicle/  skills/  contact/
//
// Each page is index.html (the world) with its own <title>, description,
// canonical, Open Graph tags and JSON-LD, a <base href> back to the Runemere
// root (so the world's relative URLs keep working), and that section's words
// as plain HTML in <main id="codex">. With JavaScript the world boots and the
// story opens the matching panel from the path (js/story/panels.js parsePath).
//
// Also writes sitemap.xml and the route list in sw.js. Run after
// tools/build-page.mjs (it reads the head and codex blocks it writes):
//
//   node runemere/tools/build-page.mjs && node runemere/tools/build-routes.mjs
//
// Commit the generated pages.

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeContent } from '../js/story/content.js';
import * as R from '../js/story/render.js';
import { esc, hasValue } from '../js/story/util.js';

const here = dirname(fileURLToPath(import.meta.url));
const base = join(here, '..');
const raw = JSON.parse(readFileSync(join(base, 'content.json'), 'utf8'));
const warn = console.warn; console.warn = () => {};
const c = normalizeContent(raw, { placeholders: 'hide' });   // placeholders stay out of static pages
console.warn = warn;
const s = c.site;
const SITE = hasValue(s.url) ? s.url : 'https://tsk78.github.io/runemere/';
const abs = (p) => new URL(p, SITE).href;
const OG = abs('og.jpg');
const template = readFileSync(join(base, 'index.html'), 'utf8');

// ------------------------------------------------------------------ helpers
const clip = (t, n = 155) => {
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n - 1);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:·.\s-]+$/, '') + '…';
};
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const person = () => ({
  '@type': 'Person', name: s.name, alternateName: s.handle || undefined, jobTitle: s.role, url: SITE,
  address: hasValue(s.city) ? { '@type': 'PostalAddress', addressLocality: s.city } : undefined,
  sameAs: (s.socials || []).filter((x) => hasValue(x.url)).map((x) => x.url),
  email: hasValue(s.email) ? `mailto:${s.email}` : undefined,
});
const crumbs = (trail) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })),
});
const projectLd = (p, path) => ({
  '@context': 'https://schema.org', '@type': hasValue(p.links.source) ? 'SoftwareSourceCode' : 'CreativeWork',
  name: p.title, description: [p.pitch, ...p.description].filter(hasValue).join(' '), url: abs(path),
  dateCreated: hasValue(p.year) ? String(p.year) : undefined,
  author: { '@type': 'Person', name: s.name, url: SITE },
  codeRepository: hasValue(p.links.source) ? p.links.source : undefined,
  sameAs: hasValue(p.links.live) ? p.links.live : undefined,
  keywords: p.tools.filter(hasValue).join(', '),
});

// ------------------------------------------------------------------- routes
const o = (h = 1) => ({ mode: 'codex', h, idPrefix: 'cx', projectHref: (slug) => `projects/${slug}/` });
const pager = (p) => {
  const n = c.projects.length, prev = c.projects[(p.index - 1 + n) % n], next = c.projects[(p.index + 1) % n];
  return n > 1 ? `<nav class="rm-pager" aria-label="More projects"><a href="projects/${esc(prev.slug)}/" rel="prev"><span aria-hidden="true">‹</span> ${esc(prev.title)}</a> <span class="rm-count">${p.index + 1} / ${n}</span> <a href="projects/${esc(next.slug)}/" rel="next">${esc(next.title)} <span aria-hidden="true">›</span></a></nav>` : '';
};
const firstSentences = (list, n = 2) => (list || []).join(' ').split(/(?<=\.)\s+/).slice(0, n).join(' ');
const routes = [
  {
    path: 'about/', label: 'About', stop: 'Hearthstead',
    desc: clip(`About ${s.name}, ${s.role}. ${firstSentences(c.about.bio, 3)}`),
    body: () => R.renderAbout(c, o()),
    ld: (path) => [
      { '@context': 'https://schema.org', '@type': 'ProfilePage', url: abs(path), name: `About ${s.name}`, mainEntity: person() },
      crumbs([[s.name, './'], ['About', path]]),
    ],
  },
  {
    path: 'projects/', label: 'Works', stop: 'Guild Row',
    desc: clip(`Works by ${s.name}: ${c.projects.map((p) => p.title).join(', ')}. Each is a workshop on Guild Row in Runemere.`),
    body: () => `<p class="rm-kicker">Guild Row</p>
<h1 id="cx-works-title" class="rm-title">Works</h1>
<ol class="cx-works">${c.projects.map((p) => `<li><h2 class="cx-work-title"><a href="projects/${esc(p.slug)}/">${esc(p.title)}</a></h2>${hasValue(p.pitch) ? `<p>${esc(p.pitch)}</p>` : ''}${p.tools.length ? `<p class="rm-muted rm-small">${p.tools.map(esc).join(' · ')}</p>` : ''}</li>`).join('\n')}</ol>
${R.renderMore(c, { ...o(), h: 2, idPrefix: 'cx' })}`,
    ld: (path) => [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', url: abs(path), name: `Works by ${s.name}`,
        mainEntity: { '@type': 'ItemList', itemListElement: c.projects.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(`projects/${p.slug}/`), name: p.title })) } },
      crumbs([[s.name, './'], ['Works', path]]),
    ],
  },
  ...c.projects.map((p) => ({
    path: `projects/${p.slug}/`, label: p.title, stop: 'Guild Row', crumb: ['Works', 'projects/'], codex: `codex.html#project-${p.slug}`, ogType: 'article',
    desc: clip(`${p.title}: ${[p.pitch, ...p.description].filter(hasValue).join(' ')}`),
    // codex mode puts the project title one level under h; h 0 makes it the h1
    body: () => `<p class="rm-kicker">Guild Row</p>\n${R.renderProject(c, p, o(0))}\n${pager(p)}`,
    ld: (path) => [projectLd(p, path), crumbs([[s.name, './'], ['Works', 'projects/'], [p.title, path]])],
  })),
  {
    path: 'chronicle/', label: 'Chronicle', stop: 'Chronicle Tower',
    desc: clip(`${s.name}'s experience and education: ${[...c.chronicle.entries, ...c.chronicle.education].filter((e) => hasValue(e.org)).map((e) => `${e.role}, ${e.org}`).join('; ')}.`),
    body: () => R.renderChronicle(c, o()),
    ld: (path) => [
      { '@context': 'https://schema.org', '@type': 'ProfilePage', url: abs(path), name: `${s.name}: experience and education`, mainEntity: person() },
      crumbs([[s.name, './'], ['Chronicle', path]]),
    ],
  },
  {
    path: 'skills/', label: 'Skills', stop: 'The Moonring',
    desc: clip(`${s.name}'s skills, grouped not ranked: ${c.skills.groups.map((g) => `${g.name} (${g.items.map((i) => i.name).filter(hasValue).slice(0, 3).join(', ')})`).join(', ')}.`),
    body: () => R.renderSkills(c, o()),
    ld: (path) => [
      { '@context': 'https://schema.org', '@type': 'WebPage', url: abs(path), name: `Skills · ${s.name}`,
        about: { ...person(), knowsAbout: [...new Set(c.skills.groups.flatMap((g) => g.items.map((i) => i.name)))].filter(hasValue) } },
      crumbs([[s.name, './'], ['Skills', path]]),
    ],
  },
  {
    path: 'contact/', label: 'Contact', stop: 'Beacon Keep',
    desc: clip(`Contact ${s.name}${s.handle ? ` (${s.handle})` : ''}, ${s.role}: ${(s.socials || []).filter((x) => hasValue(x.url)).map((x) => x.label).join(', ')}${hasValue(s.city) ? `, based in ${s.city}` : ''}.`),
    body: () => R.renderContact(c, o()),
    ld: (path) => [
      { '@context': 'https://schema.org', '@type': 'ContactPage', url: abs(path), name: `Contact ${s.name}`, mainEntity: person() },
      crumbs([[s.name, './'], ['Contact', path]]),
    ],
  },
];

// -------------------------------------------------------------------- pages
const block = (html, name, body) => {
  const re = new RegExp(`(<!-- build:${name}[^>]*-->)[\\s\\S]*?(<!-- /build:${name} -->)`);
  if (!re.test(html)) throw new Error(`index.html: marker build:${name} missing (run tools/build-page.mjs first)`);
  return html.replace(re, (_, a, b) => `${a}${body}${b}`);
};
const navList = (current) => `<nav class="cx-routes" aria-label="Sections"><ul>
      <li><a href="./">The valley</a></li>${routes.filter((r) => !r.crumb).map((r) => `
      <li><a href="${r.path}"${r.path === current ? ' aria-current="page"' : ''}>${esc(r.label)}</a></li>`).join('')}
      <li><a href="codex.html">Everything on one page (Codex)</a></li>
    </ul></nav>`;

function page(r) {
  const depth = r.path.split('/').filter(Boolean).length;
  const title = `${s.name} · ${r.label} | Runemere portfolio`;
  const url = abs(r.path);
  const head = `
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(r.desc)}">
  <link rel="canonical" href="${esc(url)}">
  <meta name="author" content="${esc(s.name)}">
  <meta property="og:type" content="${r.ogType || 'profile'}">
  <meta property="og:site_name" content="${esc(s.name)} · Runemere">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:title" content="${esc(`${s.name} · ${r.label}`)}">
  <meta property="og:description" content="${esc(r.desc)}">
  <meta property="og:image" content="${esc(OG)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="A valley drawn in glyphs at night: teal digit water, a stone arch and a lake under a moon made of letters.">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(`${s.name} · ${r.label}`)}">
  <meta name="twitter:description" content="${esc(r.desc)}">
  <meta name="twitter:image" content="${esc(OG)}">
  <script type="application/ld+json">${ldJson(r.ld(r.path))}</script>
  `;
  const trail = [[s.name, './'], ...(r.crumb ? [r.crumb] : []), [r.label, null]];
  const codex = `
  <header class="cx-head">
    <p class="cx-kicker">Runemere &middot; ${esc(r.stop)}</p>
    <p class="cx-role"><a href="./">${esc(s.name)}</a> &middot; ${esc(s.role)}${hasValue(s.city) ? ` &middot; ${esc(s.city)}` : ''}</p>
    <nav class="cx-crumbs" aria-label="Breadcrumb"><ol>${trail.map(([n, p]) => (p ? `<li><a href="${p}">${esc(n)}</a></li>` : `<li aria-current="page">${esc(n)}</li>`)).join('')}</ol></nav>
  </header>
  <article class="cx-route" aria-labelledby="${esc(firstId(r))}">
  ${r.body()}
  </article>
  ${navList(r.path)}
  `;
  let html = template;
  html = block(html, 'head', head);
  html = block(html, 'codex', codex);
  // the world's relative URLs (styles, scripts, content, models) resolve from the root
  html = html.replace(/<meta charset="utf-8">/, `<meta charset="utf-8">\n  <base href="${'../'.repeat(depth)}">`);
  // in-page anchors: relative to <base> they would leave this page
  html = html.replace(/href="#codex"/g, `href="${r.path}#codex"`);
  html = html.replace(/(<link rel="alternate" type="text\/html" href=")codex\.html(")/, `$1${r.codex || 'codex.html'}$2`);
  return html;
}
function firstId(r) {
  const m = /<h1[^>]*id="([^"]+)"/.exec(r.body());
  return m ? m[1] : 'cx-route';
}

// clear old project pages (a slug may have been renamed), then write
const projDir = join(base, 'projects');
if (existsSync(projDir)) rmSync(projDir, { recursive: true });
for (const r of routes) {
  const body = r.body();
  if (!/<h1[\s>]/.test(body)) throw new Error(`${r.path}: no h1`);
  const dir = join(base, r.path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), page(r));
}

// sitemap.xml (the Runemere root, the routes and the Codex)
const today = new Date().toISOString().slice(0, 10);
const urls = ['', ...routes.map((r) => r.path), 'codex.html'];
writeFileSync(join(base, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((p) => `  <url><loc>${esc(abs(p))}</loc><lastmod>${today}</lastmod></url>`).join('\n')}
</urlset>
`);

// the service worker precaches every route page
const swPath = join(base, 'sw.js');
let sw = readFileSync(swPath, 'utf8');
sw = sw.replace(/(\/\/ build:routes[^\n]*\n)[\s\S]*?(\/\/ \/build:routes)/, `$1const ROUTES = ${JSON.stringify(routes.map((r) => r.path)).replace(/","/g, "', '").replace(/^\["/, "['").replace(/"\]$/, "']")};\n$2`);
writeFileSync(swPath, sw);

console.log(`${routes.length} route pages, sitemap.xml (${urls.length} urls), sw.js route list`);
for (const r of routes) console.log(`  ${r.path.padEnd(34)} ${String(r.desc.length).padStart(3)} chars  ${r.label}`);
