#!/usr/bin/env node
// Builds runemere/codex.html (§6.6) from runemere/content.json with the same
// renderers the world's panels use. No JavaScript in the output.
//
//   node runemere/tools/build-codex.mjs            # placeholders hidden
//   node runemere/tools/build-codex.mjs --show-placeholders
//
// Re-run after editing content.json.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeContent } from '../js/story/content.js';
import * as R from '../js/story/render.js';
import { esc, hasValue } from '../js/story/util.js';

const here = dirname(fileURLToPath(import.meta.url));
const base = join(here, '..');
const raw = JSON.parse(readFileSync(join(base, 'content.json'), 'utf8'));
const show = process.argv.includes('--show-placeholders');
const origWarn = console.warn; console.warn = () => {};
const c = normalizeContent(raw, { placeholders: show ? 'show' : 'hide' });
console.warn = origWarn;
const s = c.site;
const o = { mode: 'codex', h: 2, idPrefix: 'cx', projectHref: (slug) => `#project-${slug}` };
const url = hasValue(s.url) ? s.url : '';
const codexUrl = url ? new URL('codex.html', url).href : '';
const desc = `${s.name}, ${s.role}. ${c.projects.slice(0, 4).map((p) => p.title).join(', ')} and more, as a plain page.`.slice(0, 155);

const sameAs = (s.socials || []).filter((x) => hasValue(x.url)).map((x) => x.url);
const knowsAbout = [...new Set(c.skills.groups.flatMap((g) => g.items.map((i) => i.name)))].filter(hasValue);
const ld = [
  { '@context': 'https://schema.org', '@type': 'ProfilePage', url: codexUrl || undefined,
    mainEntity: { '@type': 'Person', name: s.name, alternateName: s.handle, jobTitle: s.role, url: url || undefined, sameAs,
      address: hasValue(s.city) ? { '@type': 'PostalAddress', addressLocality: s.city } : undefined,
      affiliation: { '@type': 'CollegeOrUniversity', name: 'Singapore University of Technology and Design' }, knowsAbout } },
  ...c.projects.map((p) => ({
    '@context': 'https://schema.org', '@type': hasValue(p.links.source) ? 'SoftwareSourceCode' : 'CreativeWork',
    name: p.title, description: [p.pitch, ...p.description].filter(hasValue).join(' '),
    dateCreated: hasValue(p.year) ? p.year : undefined, author: { '@type': 'Person', name: s.name },
    url: hasValue(p.links.live) ? p.links.live : undefined,
    codeRepository: hasValue(p.links.source) ? p.links.source : undefined, keywords: p.tools.join(', '),
  })),
];

const asciiMap = `
      RUNEMERE · the lake that was written                 N
                                                           ^
                 ~ Inkhold ~        ‖ Silverstair
          C Guild Row  .  .  .  .  ‖ .  D Chronicle Tower
        .                    Koi Bridge       .
     B Hearthstead     0 1 2 3 4 5 6 7 8 9        E Moonring
        .            9  the  Mere   (bell)  0         .
         .            8 7 6 5 4 3 2 1 0 9          F Beacon Keep
          .                                     .
           A Waystone Arch  . . . . . . . . . Weir Bridge
`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(s.name)} · ${esc(s.role)} | Portfolio (plain)</title>
<meta name="description" content="${esc(desc)}">
${codexUrl ? `<link rel="canonical" href="${esc(codexUrl)}">` : ''}
<meta name="theme-color" content="#04040a" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#f4efe4" media="(prefers-color-scheme: light)">
<meta name="color-scheme" content="dark light">
<meta property="og:type" content="profile">
<meta property="og:title" content="${esc(s.name)} · ${esc(s.role)}">
<meta property="og:description" content="${esc(desc)}">
${codexUrl ? `<meta property="og:url" content="${esc(codexUrl)}">` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+SC:wght@500;600&family=EB+Garamond:ital@0;1&family=JetBrains+Mono&display=swap">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%2304040a'/%3E%3Cpath d='M9 27V9M23 27V9M7 9h18' stroke='%23e9e3d6' stroke-width='2.4'/%3E%3Ccircle cx='11.5' cy='17' r='2' fill='%23ff9a3c'/%3E%3C/svg%3E">
<link rel="stylesheet" href="css/codex.css">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
</head>
<!--${asciiMap}
  You read the source, so you are a Reader too.
-->
<body>
<a class="cx-skip" href="#main">Skip to content</a>
<header class="cx-head">
  <p class="cx-mark" aria-hidden="true">✠ Runemere · the Codex ✠</p>
  <h1>${esc(s.name)}</h1>
  <p class="cx-role">${esc(s.role)}${hasValue(s.city) ? ` · ${esc(s.city)}` : ''}</p>
  ${hasValue(s.oneLiner) ? `<p class="cx-oneliner">${esc(s.oneLiner)}</p>` : ''}
  <nav aria-label="Sections"><ul>
    <li><a href="#about">About</a></li><li><a href="#works">Works</a></li><li><a href="#chronicle">Chronicle</a></li><li><a href="#skills">Skills</a></li><li><a href="#contact">Contact</a></li>
    <li class="cx-world"><a href="index.html">Walk the valley instead <span aria-hidden="true">→</span></a></li>
  </ul></nav>
</header>
<main id="main" tabindex="-1">
<section id="about" aria-labelledby="cx-about-title">${R.renderAbout(c, o)}</section>
<section id="works" aria-labelledby="cx-works-title">
<p class="rm-kicker">Guild Row</p>
<h2 id="cx-works-title" class="rm-title">Works</h2>
${c.projects.map((p) => `<article id="project-${esc(p.slug)}" class="cx-project" aria-labelledby="cx-project-${esc(p.slug)}-title">${R.renderProject(c, p, o)}</article>`).join('\n')}
${R.renderMore(c, { ...o, h: 3, idPrefix: 'cx' })}
</section>
${c.chronicle.entries.length || c.chronicle.education.length ? `<section id="chronicle" aria-labelledby="cx-chronicle-title">${R.renderChronicle(c, o)}</section>` : ''}
<section id="skills" aria-labelledby="cx-skills-title">${R.renderSkills(c, o)}</section>
<section id="contact" aria-labelledby="cx-contact-title">${R.renderContact(c, o)}</section>
</main>
<footer class="cx-foot">
  <p>Written by hand in the vale of Runemere. This is the plain version: the same words as the 3D world, in one page that prints as a CV.</p>
  <p><a href="index.html">Walk the valley</a> · <a href="#main">Back to top</a></p>
</footer>
</body>
</html>
`;

writeFileSync(join(base, 'codex.html'), html.replace(/\n{3,}/g, '\n\n'));
console.log(`codex.html written (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB, placeholders ${show ? 'shown' : 'hidden'})`);
