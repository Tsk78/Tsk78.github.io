// Prerender runemere/index.html from runemere/content.json: the <head> meta
// (title, description, canonical, Open Graph, JSON-LD) and the plain "codex"
// version of the whole portfolio. Run after editing content.json:
//   node runemere/tools/build-page.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const C = JSON.parse(readFileSync(join(root, 'content.json'), 'utf8'));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ph = (s) => /^\[.*\]$/.test(String(s || '').trim());     // a placeholder from the plan's Appendix B
const S = C.site;
const projects = [...C.projects].sort((a, b) => a.order - b.order);

const title = `${S.name} · ${S.role} | Runemere portfolio`;
let desc = `${S.name} (${S.handle}), ${S.role}. Works: ${projects.slice(0, 4).map((p) => p.title).join(', ')}, in a walkable valley drawn in glyphs.`;
while (desc.length > 155) desc = desc.replace(/, [^,]+(, in a walkable)/, '$1');
const url = S.url;
const og = new URL('og.jpg', url).href;

const ld = [
  {
    '@context': 'https://schema.org', '@type': 'ProfilePage', url,
    mainEntity: {
      '@type': 'Person', name: S.name, alternateName: S.handle, jobTitle: S.role, url,
      address: { '@type': 'PostalAddress', addressLocality: S.city },
      affiliation: { '@type': 'CollegeOrUniversity', name: 'Singapore University of Technology and Design' },
      sameAs: S.socials.map((s) => s.url),
      knowsAbout: C.skills.groups.flatMap((g) => g.items.map((i) => i.name)).filter((n) => !ph(n)),
    },
  },
  {
    '@context': 'https://schema.org', '@type': 'ItemList', name: 'Projects',
    itemListElement: projects.map((p, i) => ({
      '@type': 'ListItem', position: i + 1,
      item: {
        '@type': p.links.source ? 'SoftwareSourceCode' : 'CreativeWork', name: p.title, description: p.description,
        author: { '@type': 'Person', name: S.name }, keywords: p.tools.join(', '),
        ...(p.links.source ? { codeRepository: p.links.source } : {}), ...(p.links.live ? { url: p.links.live } : {}),
        ...(ph(p.year) ? {} : { dateCreated: p.year }),
      },
    })),
  },
];

const head = `
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${esc(url)}">
  <meta name="author" content="${esc(S.name)}">
  <meta property="og:type" content="profile">
  <meta property="og:site_name" content="${esc(S.name)} · Runemere">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:title" content="${esc(S.name)} · ${esc(S.role)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:image" content="${esc(og)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="A valley drawn in glyphs at night: teal digit water, a stone arch and a lake under a moon made of letters.">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(S.name)} · ${esc(S.role)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="${esc(og)}">
  <script type="application/ld+json">${JSON.stringify(ld)}</script>
  `;

const link = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label)} <span aria-hidden="true">↗</span><span class="vh"> (opens in a new tab)</span></a>`;
const linkLabels = { live: 'Visit', source: 'Source', caseStudy: 'Case study' };
const field = (label, v) => (ph(v) || v === undefined || v === '' ? '' : `<span><b>${label}</b> ${esc(v)}</span>`);

const codex = `
  <header class="cx-head">
    <p class="cx-kicker">Runemere &middot; the plain version</p>
    <h1>${esc(S.name)}</h1>
    <p class="cx-role">${esc(S.role)} &middot; ${esc(S.city)}</p>
    <p class="cx-pos">${esc(S.positioning)}</p>
    <button type="button" class="cx-back" id="codex-back" hidden>Back to the valley</button>
  </header>
  <section id="about" aria-labelledby="h-about" data-section="about">
    <h2 id="h-about">About</h2>
    <p>${esc(C.about.bio)}</p>
  </section>
  <section id="projects" aria-labelledby="h-projects" data-section="projects">
    <h2 id="h-projects">Works</h2>
    ${projects.map((p) => `
    <article id="project-${esc(p.slug)}" class="cx-project" data-slug="${esc(p.slug)}">
      <h3>${esc(p.title)}</h3>
      <p class="cx-pitch">${esc(p.pitch)}</p>
      <p class="cx-meta">${[field('Role', p.role), field('Year', p.year), field('Team', p.team)].filter(Boolean).join(' &middot; ')}</p>
      <p>${esc(p.description)}</p>
      <ul class="cx-tools" aria-label="Tools">${p.tools.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <p class="cx-links">${Object.entries(p.links).filter(([, v]) => v && !ph(v)).map(([k, v]) => link(v, linkLabels[k] || k)).join(' &middot; ')}</p>
    </article>`).join('')}
  </section>
  <section id="chronicle" aria-labelledby="h-chronicle" data-section="chronicle">
    <h2 id="h-chronicle">Chronicle</h2>
    <ol class="cx-chron">${C.chronicle.filter((e) => !ph(e.org)).map((e) => `
      <li><h3>${esc(e.role)}</h3><p class="cx-meta">${esc(e.org)} &middot; ${ph(e.start) ? '' : esc(e.start) + '&ndash;'}${esc(e.end)} &middot; ${esc(e.place)}</p>${e.bullets.filter((b) => !ph(b)).length ? `<ul>${e.bullets.filter((b) => !ph(b)).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}</li>`).join('')}
    </ol>
  </section>
  <section id="skills" aria-labelledby="h-skills" data-section="skills">
    <h2 id="h-skills">Skills</h2>
    <dl class="cx-skills">${C.skills.groups.map((g) => { const items = g.items.filter((i) => !ph(i.name)); return items.length ? `
      <div><dt><span class="rune" aria-hidden="true">${esc(g.rune)}</span> ${esc(g.name)}</dt><dd>${items.map((i) => esc(i.name)).join(', ')}</dd></div>` : ''; }).join('')}
    </dl>
  </section>
  <section id="contact" aria-labelledby="h-contact" data-section="contact">
    <h2 id="h-contact">Contact</h2>
    <ul class="cx-contact">
      ${ph(S.email) ? '' : `<li><a href="mailto:${esc(S.email)}">${esc(S.email)}</a></li>`}
      ${S.socials.map((s) => `<li>${link(s.url, s.label)}</li>`).join('\n      ')}
      <li>${esc(S.city)} &middot; ${esc(S.timezone)}</li>
    </ul>
  </section>
  `;

let html = readFileSync(join(root, 'index.html'), 'utf8');
const put = (name, body) => {
  const re = new RegExp(`(<!-- build:${name}[^>]*-->)[\\s\\S]*?(<!-- /build:${name} -->)`);
  if (!re.test(html)) throw new Error('marker missing: ' + name);
  html = html.replace(re, `$1${body}$2`);
};
put('head', head); put('codex', codex);
writeFileSync(join(root, 'index.html'), html);
console.log('index.html: head and codex rebuilt from content.json');
