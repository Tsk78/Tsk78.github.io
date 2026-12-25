// Content loader for runemere/content.json (schema: docs/r6-story.md).
// loadContent() fetches and normalises; normalizeContent() is pure and is
// also used by the Codex build script in Node.

const THEMES = ['printer', 'cartographer', 'clockmaker', 'glassblower', 'weaver', 'smithy', 'alchemist', 'luthier'];
const SECTIONS = ['home', 'about', 'works', 'chronicle', 'skills', 'contact'];

// opts.placeholders: 'show' (default; "[EMAIL]" renders as a marked token)
// or 'hide' (placeholders are removed, and empty fields are left out).
export async function loadContent(src = 'content.json', opts = {}) {
  if (src && typeof src === 'object') return normalizeContent(src, opts);
  const res = await fetch(src, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`content: ${src} returned ${res.status}`);
  return normalizeContent(await res.json(), opts);
}

// Deep copy with every "[PLACEHOLDER]" string removed: '' in objects,
// dropped from arrays; chronicle entries and skill groups whose name is a
// placeholder are dropped whole.
export function stripPlaceholders(raw) {
  const isPh = (v) => typeof v === 'string' && /^\[[^\]]*\]$/.test(v.trim());
  const walk = (v) => {
    if (Array.isArray(v)) return v.filter((x) => !isPh(x)).map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, isPh(x) ? '' : walk(x)]));
    return v;
  };
  const out = walk(raw);
  const keepEntry = (e) => !isPh(e.role) && !isPh(e.org);
  if (Array.isArray(raw.chronicle)) out.chronicle = raw.chronicle.filter(keepEntry).map(walk);
  else if (out.chronicle) out.chronicle.entries = (raw.chronicle.entries || []).filter(keepEntry).map(walk);
  if (out.skills) {
    out.skills.groups = (raw.skills?.groups || []).filter((g) => !isPh(g.name)).map(walk)
      .map((g) => ({ ...g, items: (g.items || []).filter((it) => it.name) })).filter((g) => g.items.length);
  }
  if (out.site?.socials) out.site.socials = out.site.socials.filter((x) => x.url);
  return out;
}

export function normalizeContent(raw, { placeholders = 'show' } = {}) {
  if (placeholders === 'hide') raw = stripPlaceholders(raw);
  const warnings = [];
  // Accepts both this module's shape and the world's (r0) content.json:
  // chronicle as an array, bio / description as strings, timezone, cv at the
  // top level, windowVignette, project-level alt, portrait as a path.
  const site = { socials: [], ...raw.site };
  if (site.timeZone == null && site.timezone != null) site.timeZone = site.timezone;
  if (site.oneLiner == null && site.positioning) site.oneLiner = site.positioning;
  if (site.cv == null && raw.cv != null) site.cv = raw.cv;
  const about = { bio: [], values: [], ...raw.about };
  if (typeof about.bio === 'string') about.bio = [about.bio];
  if (typeof about.portrait === 'string') about.portrait = { src: about.portrait, alt: `Portrait of ${site.name || ''}`.trim() };

  const projects = (raw.projects || [])
    .map((p, i) => ({
      order: i + 1, tools: [], links: {}, description: [], media: null, ...p,
      description: Array.isArray(p.description) ? p.description : [p.description].filter(Boolean),
      media: p.media && p.media.poster ? { alt: p.alt || '', ...p.media } : null,
      emblem: p.emblem && !/^\[.*\]$/.test(p.emblem) ? p.emblem : '',
    }))
    .sort((a, b) => a.order - b.order);
  const seen = new Set();
  projects.forEach((p, i) => {
    if (!p.slug) { p.slug = slugify(p.title || `project-${i + 1}`); warnings.push(`project ${i + 1} has no slug`); }
    if (seen.has(p.slug)) warnings.push(`duplicate project slug ${p.slug}`);
    seen.add(p.slug);
    if (p.workshopTheme && !THEMES.includes(p.workshopTheme)) warnings.push(`${p.slug}: unknown workshopTheme ${p.workshopTheme}`);
    p.index = i;
    p.plot = `P${i + 1}`; // Guild Row plot, by order
  });
  if (projects.length > 8) warnings.push('Guild Row has 8 plots; projects after the 8th have no workshop');

  const chronicle = Array.isArray(raw.chronicle)
    ? { entries: raw.chronicle, education: [] }
    : { entries: [], education: [], ...raw.chronicle };
  for (const e of [...chronicle.entries, ...chronicle.education]) if (e.vignette == null && e.windowVignette) e.vignette = e.windowVignette;
  const skills = { groups: [], ...raw.skills };
  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  // reverse index: project slug -> skill names (for "used in" links and Guild Row filtering)
  const skillsByProject = new Map();
  for (const g of skills.groups) {
    g.items = (g.items || []).map((it) => (typeof it === 'string' ? { name: it } : it));
    for (const it of g.items) {
      it.projects = (it.projects || []).filter((s) => {
        if (!bySlug.has(s)) { warnings.push(`skill ${it.name}: unknown project ${s}`); return false; }
        return true;
      });
      for (const s of it.projects) {
        if (!skillsByProject.has(s)) skillsByProject.set(s, []);
        skillsByProject.get(s).push(it.name);
      }
    }
  }

  const stops = (raw.stops || defaultStops()).map((s, i) => ({ key: String(i + 1), ...s, index: i }));
  for (const s of stops) if (!SECTIONS.includes(s.section)) warnings.push(`stop ${s.id}: unknown section ${s.section}`);
  const counts = { projects: projects.length, groups: skills.groups.length, entries: chronicle.entries.length };
  for (const s of stops) s.announce = (s.announce || `Arrived at ${s.name}.`).replace(/\{(\w+)\}/g, (_, k) => counts[k] ?? '');

  if (warnings.length && typeof console !== 'undefined') console.warn('[story] content warnings:\n  ' + warnings.join('\n  '));

  return {
    site, about, projects, chronicle, skills, stops,
    more: (raw.more || []).filter((m) => m && m.title),
    unfinished: raw.unfinished || [],
    warnings,
    project: (slug) => bySlug.get(slug) || null,
    stop: (id) => stops.find((s) => s.id === id || s.section === id || s.key === String(id)) || null,
    stopForSection: (section) => stops.find((s) => s.section === section) || null,
    skillsFor: (slug) => skillsByProject.get(slug) || [],
  };
}

export const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-');

function defaultStops() {
  return [
    { id: 'A', name: 'Waystone Arch', section: 'home', label: 'Home', map: [70, 60, 11] },
    { id: 'B', name: 'Hearthstead', section: 'about', label: 'About', map: [112, 182, 4] },
    { id: 'C', name: 'Guild Row', section: 'works', label: 'Works', map: [175, 262, 5] },
    { id: 'D', name: 'Chronicle Tower', section: 'chronicle', label: 'Chronicle', map: [330, 291, 13] },
    { id: 'E', name: 'The Moonring', section: 'skills', label: 'Skills', map: [410, 232, 22] },
    { id: 'F', name: 'Beacon Keep', section: 'contact', label: 'Contact', map: [428, 124, 33] },
  ];
}
