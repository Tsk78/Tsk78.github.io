# r6: story and interaction modules

The story layer of Runemere: content loading, panels and deep links, the
intro, guidance, the ending, easter eggs, keyboard control and accessibility,
plus the plain Codex page. Plan sections: §2, §6, §1.3 (type), §8.6, §8.7.

Everything is DOM over the canvas. With no 3D world at all the story still
works: every section opens from the nav strip, the map, number keys and hash
links, and `codex.html` needs no JavaScript.

```
runemere/
  content.json            portfolio content (§8.7); see "Content" below
  codex.html              generated plain portfolio (§6.6); no JS
  story-test.html         harness: stand-in three.js scene with boxes as landmarks
  css/story.css           panels, intro, guidance, chrome (all classes rm-*)
  css/codex.css           Codex page: dark and light, and the print CV
  js/story/index.js       entry: named exports + default init(RM) for r0's world
  js/story/story.js       createStory(): composes everything below
  js/story/rm.js          init(RM): maps r0's RM API onto the world adapter
  js/story/content.js     loadContent / normalizeContent / stripPlaceholders
  js/story/render.js      pure HTML renderers shared by panels and the Codex build
  js/story/panels.js      panels, bottom sheet, hash router
  js/story/intro.js       intro controller, shot list, DOM fallback
  js/story/guidance.js    screen projection, world prompts, hotspots, hints
  js/story/progress.js    visited / lit / eggs, saved in localStorage
  js/story/eggs.js        easter-egg detection
  js/story/controls.js    keyboard map, help card
  js/story/beacon-fx.js   the beacon's glyph flame (uses life's glyph sprites)
  js/story/offline.js     registers sw.js, tells it about unmute
  sw.js                   offline service worker
  tools/build-codex.mjs   writes codex.html from content.json
  tools/build-routes.mjs  writes about/, projects/<slug>/ ... route pages and sitemap.xml
```

Try it: `python3 -m http.server 8000` from the repo root, then
`/runemere/story-test.html`. Flags: `?fresh=1` (forget progress, full intro),
`?world=0` (no 3D), `?intro=dom` (DOM intro over the scene), `?reduced=1`,
`?placeholders=hide`, and any deep link such as `#/projects/telebot`.

## Wiring it to the world (r0)

r0's `js/main.js` imports `js/story/index.js` and calls its default export
with `RM` (README §3). `init(RM)` builds a world adapter from `RM` and returns
the hooks r0 expects:

| hook | does |
|---|---|
| `update(dt)` | moves world prompts and landmark hotspots (call every frame) |
| `onEnterLandmark(slot)` | the reader walked into A–F: announce, mark visited, open that stop's panel |
| `openContent(section, id)` | `about`, `projects` (+ slug), `chronicle`, `skills`, `contact`; returns true, so r0's built-in panel stays closed |
| `intro()` | resolves when the intro ends or is skipped |
| `dispose()` | releases the camera override |

`RM.story` is the full story API (below). All story events are re-emitted on
the RM bus as `story:<event>` (`story:open`, `story:egg`, `story:beacon`,
`story:stone`, `story:filterWorks`, `story:chronicle`, `story:idleNudge`,
`story:landmarkStates` ...), so r7's life modules can react without
importing anything.

Integrator notes:

- r0's own nav strip and panels (`js/ui.js`) should stay hidden when the
  story module loads; this module draws its own (nav, panels, hint line,
  toast, live region).
- Give the canvas `aria-hidden="true"` (the adapter does it).
- In `index.html`: link `css/story.css`, the three font families (see
  `story-test.html`), and `<link rel="alternate" type="text/html"
  href="codex.html" title="Plain text version">` (§6.6). The story adds the
  "Skip to plain portfolio" link itself as the first focusable element.
- The adapter's travel uses `RM.cameraRig.goToKey(Kn, { duration })` at
  14 m/s (capped 12 s) and then `RM.player.teleport` to the stop. Intro shots
  and the dawn crane use `RM.cameraRig.setOverride`. Tune in `rm.js`.
- Folio's position: the adapter reads `RM.guide.position` (or
  `RM.life.guide.position`) if r7 publishes one, else the reader's.

## The world adapter (any page)

`createStory({ content, world, ... })` takes a plain object. Every member is
optional; the story calls only what is there. `story-test.html` has a full
example in 150 lines.

```js
import { createStory } from './js/story/index.js';
const story = await createStory({
  content: 'content.json',   // URL or an already-parsed object
  world,                     // adapter below; {} for DOM only
  codexHref: 'codex.html',
  placeholders: 'show',      // 'hide' drops "[EMAIL]"-style placeholders
  playIntro: true,
});
// in the render loop:
story.update(camera);
```

| member | called when | expected |
|---|---|---|
| `camera` (or `getCamera()`) | every `update` | a three.js camera |
| `canvas` | boot | gets `aria-hidden="true"` |
| `positionOf(stopId)` | every frame | `Vector3` above the landmark (hotspot buttons); without it hotspots stay hidden |
| `folioPosition()` | every frame | `Vector3` above the guide (the "follow ›" prompt) |
| `travelTo(stopId, { instant, reducedMotion, source, behindPanel })` | next / prev / jump / map / hotspot / panel | a Promise that resolves on arrival; `instant` = cut (reduced motion, deep links) |
| `stopTravel()` | Esc during travel | stop where you are |
| `introBeat(shot, info)` | each intro shot starts; once more with `info.skipped` | set up the shot; on skip, cut to the end state of shot 6 |
| `introFrame(shot, local, t)` | every intro frame | `local` 0–1 within the shot |
| `introDone(info)` | intro over | hand the camera back |
| `folioLine({ text, ms, at })` | shot 5 | optional: animate Folio speaking (the DOM shows the words) |
| `setPanelInset({ right, bottom })` | panel opens, resizes, closes | reframe so the landmark stays in the free part (e.g. `camera.setViewOffset`) |
| `light(stopId, { t })` | a stop is read (panel opened; F by the beacon) | ignite its ember |
| `timeOfDay(t)` | after `light` | t = lit / 5 (§1.3) |
| `landmarkStates({ A: 'here', B: 'next', C: 'lit', ... })` | any change | `next` pulses at 0.5 Hz (§2.4) |
| `nextStop(id)` | any change | the next unlit stop, for path glyphs |
| `focusLandmark(id)` | a hotspot gets keyboard focus | optional: turn toward it |
| `look(dx, dy)`, `zoom(dir)` | W A S D / arrows (no panel), + / − | nudge the look / FOV |
| `openProject(slug, project)` | a project panel opens | flip the sign, dolly to that shop |
| `filterWorks(slugs \| null)` | a skill group is touched / panel closes | dim shops not in the list |
| `stone(index, group)` | a skill group is touched | light that Moonring stone |
| `chronicle({ progress, index, count })` | Chronicle panel scrolls | camera height on the tower (§4.5) |
| `beacon({ mode, reducedMotion, restore, socials })` | the beacon is lit (buttons, auto, or restored on a return visit) | ignite: flame, ravens, dawn |
| `dawnCrane({ reducedMotion })` | after the buttons, or when Contact closes after an auto ignition | the dawn flight; resolve when it ends (hold the end pose). The end card shows 5 s later |
| `skipCrane()`, `releaseCamera()` | Skip / Esc during the crane; the end card closed | cut to the end pose; hand the camera back |
| `egg(info)` | an easter egg triggers | play the reward (§6.4) |
| `idleNudge(stopId)` | 18 s without input | Folio points its lantern at that stop |
| `sound(on)` | sound toggle / Shift+M | start or stop audio |
| `freeRoam(true)` | "Wander freely" | unlock free roam |
| `reducedMotion(on)` | the in-app toggle changes | |
| `reset()` | "Forget my progress" | embers back off |

## Story API (`createStory` result, also `RM.story`)

| member | |
|---|---|
| `update(camera?)` | per frame |
| `goTo(stopId, { source, open, instant })` | travel, then open the stop's panel |
| `next()`, `prev()` | tour order A → F |
| `onEnterLandmark(stopId)` | the world says the visitor arrived by itself |
| `openContent(kind, slug?)`, `closeContent()` | kinds: `about`, `works`, `project`, `chronicle`, `skills`, `contact`, `unfinished` |
| `lightBeacon(mode)` | `'mail'` or `'light'` |
| `say(text, ms)` | a speech tag over Folio, also announced |
| `announce(text)`, `toast(text)` | polite live region; visible status line |
| `on(event, fn)` | `ready`, `travel`, `enter`, `open`, `close`, `beacon`, `endcard`, `egg`, `idle`, `sound`, `freeRoam`, `glyph`, `analytics` (§8.6 event names), `announce`, `*` |
| `here`, `travelling` | current stop id; stop id in flight |
| `content` | normalised content (below) |
| `progress` | `isLit`, `lit()`, `timeOfDay()`, `eggs()`, `setting(name, value?)`, `reset()`, `on('lit' \| 'visit' \| 'egg')` |
| `panels` | `open`, `close`, `current`, `isOpen`, `coverage()`, `setDetent('peek' \| 'half' \| 'full')`, `on(...)` |
| `intro` | `shots`, `variant`, `skip()`, `seek(s)`, `on('beat' \| 'letter' \| 'line' \| 'prompt' \| 'skip' \| 'end' \| 'done')` |
| `introDone` | Promise |
| `eggs` | `touchStone(i, total)`, `touchKoi(id)`, `ringBell()`, `pell()`, `found(id)` |
| `hints` | `show(id, text, { ms, force })` (each id once per visitor), `poke()` |
| `hotspots`, `map`, `help`, `endCard` | the DOM pieces |

## Content (§8.7)

`runemere/content.json`, one file. `normalizeContent()` accepts this file's
shape **and r0's** (chronicle as a plain array, `bio` and `description` as
strings, `timezone`, `windowVignette`, top-level `cv` and `alt`, `portrait` as
a path), so whichever `content.json` survives the merge works. If r0's wins,
the story still runs: `stops` falls back to the built-in A–F list and
`unfinished` (the Drowned Bell panel) is empty.

```
site        name, handle, initials, role, oneLiner, city, timeZone, email, url, cv,
            availability, socials[{ id, label, handle, url }], heraldry{field, charge, border}
about       portrait{src, alt}, bio[], values[3], now, interests[]
projects[]  slug, order, title, pitch, description[], role, year, team, tools[],
            links{live, source, caseStudy}, liveLabel?, workshopTheme, emblem, media{poster, video, alt} | null
chronicle   entries[], education[]: { role, org, start, end, place, vignette, bullets[] }
skills      groups[]: { rune, name, items[{ name, years?, projects[] }] }
unfinished[] { title, note }
stops[]     { id A–F, key, name, section home|about|works|chronicle|skills|contact,
              label, map[x, y, z] (plan metres), camera Kn, announce ("{projects}" etc. filled in) }
```

Values written `[LIKE THIS]` are Appendix B placeholders. Panels show them as
a dotted mono token so they are easy to find (`placeholders: 'show'`); the
Codex build drops them and leaves the field out.

Real data: name, role, city, GitHub, LinkedIn, the bio line, and every project
from `js/projects.js` (descriptions are the site's own words, lightly split;
pitches are one-line summaries of them). Still placeholders: email, time
zone, CV, availability, other socials, portrait, values, now, most project
roles / years / team sizes, the experience entries, SUTD dates, two skill
groups.

## Routes and deep links (§2.7, §8.6)

Every panel has a real path under the Runemere root, so the address bar is a
shareable deep link:

| path | panel |
|---|---|
| `about/` | About |
| `projects/` | Works |
| `projects/<slug>/` | one project |
| `chronicle/`, `skills/`, `contact/` | those panels |
| `#/unfinished` | the Drowned Bell (a secret: hash only, no page) |

Opening a panel `pushState`s its path (moving between panels replaces it, so
Back closes the panel); closing returns to the root. Titles follow:
`<name> · <section or project> | Runemere portfolio`. Old hash links
(`#/about`, `#/projects/<slug>`) still open panels and are rewritten to the
path. Because the address changes without a load, the story adds
`<base href>` (the Runemere root) to the page, so relative URLs (content,
models, links) keep resolving; in-page `#id` links (skip links) are kept in
the document by a click handler. A page loaded on a route skips the intro,
opens the panel at once, and asks the world to cut there behind it.
`parsePath`, `parseRoute` (hash), `parseHref`, `routeFor` and `routeUrl` in
`panels.js` are the router.

**Prerendered pages.** `node runemere/tools/build-routes.mjs` (after
`tools/build-page.mjs`) writes `<route>/index.html` for each path: the world
page with its own title, meta description (155 chars or fewer), canonical,
Open Graph / Twitter tags, `<base href="../">`, and JSON-LD:
`ProfilePage` + `Person` (about, chronicle), `CollectionPage` + `ItemList`
(works), `SoftwareSourceCode` or `CreativeWork` (each project),
`WebPage` with `knowsAbout` (skills), `ContactPage` (contact), and a
`BreadcrumbList` on every route. The section's words are plain HTML in
`<main id="codex">` (visible without JavaScript; placeholders left out),
with a breadcrumb and links to the other routes. It also writes
`sitemap.xml` and the route list in `sw.js`. Commit the output. A
`robots.txt` pointing at the sitemap belongs at the site root (not in this
folder).

The Codex uses plain anchors: `#about`, `#works`, `#project-<slug>`,
`#chronicle`, `#skills`, `#contact`. `P` in the world goes to the matching
one.

## Offline (§8.5)

`sw.js` (scope: this folder), registered by `js/story/offline.js` on the
world page. Install precaches the shell (index, Codex, content, styles,
model index, every route page). Pages, scripts, styles and JSON are network
first with the cache as fallback; models, images and fonts cache first.
Requests the page made before the worker took control are handed to it
(`warm`), so one full visit is enough. An unknown route offline falls back
to `index.html` (which opens the panel from the path), then the Codex.
Audio is never cached until the visitor unmutes (the page posts
`{ type: 'sound', on }`; the flag is kept in the `rm-meta` cache). Bump
`VERSION` in `sw.js` when the shell changes. `?sw=0` unregisters it.

## Intro (§2.2)

`SHOTS` in `intro.js` is the shot list as data, in plan coordinates
(`[x east, y north, z up]`): `camera.pos`, `to`, `look`, `lookTo`, `fov`,
`fovTo`, `fovPortrait`, `move`, plus `folio`, `line`, `prompt`, `letterMs`.

| variant | when | length |
|---|---|---|
| `full` | first visit | 16 s, shots 1–6 |
| `short` | `introSeen` in localStorage | 4 s, shots 2 and 4 |
| `reduced` | reduced motion (OS or in-app) | 1.5 s static title card |
| `none` | deep link | 0 |

Skip from frame 1: Esc, Enter, the `Skip ⟶` button (focusable at once,
visible from 0.3 s) or, in DOM mode, a tap anywhere. `Read plainly` links to
the Codex. The clock advances at most 0.25 s per frame, so a stall (shader
compile) slows the intro instead of skipping shots. The name and role appear
as the page `h1` from shot 3 (and at once on skip). `transliterate(el, text)`
is exported for a lintel that flips rune → Latin letter by letter; `intro.on('letter')`
gives the timing.

## Guidance and discoverability (§2.4, §6.3)

- `project(vec3, camera)` → `{ x, y, onScreen, behind }`.
- `createWorldPrompt({ text })` → `.attach(vec3 | () => vec3, camera).show()`,
  call `.update(camera)` per frame. Used for "follow › Hearthstead" over Folio.
- Hotspots: one real `<button>` per landmark, placed over its projected
  position each frame; tab order skip link → nav → hotspots → panel (§6.5).
  States `here`, `next` (pulses), `lit`, `ember`.
- Hints: a quiet one-line hint, each id shown once per visitor; an idle timer
  (18 s) nudges toward the next unlit stop. Off in settings.
- Progress (`runemere.progress.v1` in localStorage, every access in
  try/catch): visited, lit, projects opened, eggs, hints shown, intro seen,
  beacon lit, settings.

## Ending (§2.6) and skippers (§2.7)

The beacon ignites three ways: `Light the beacon` (copies the address, toast
"Copied, the ravens know the way", opens `mailto:`), `Just light it` (sends
nothing), or by itself 2 s after the Contact panel opens when B–E are all
read ("Every lantern is lit. The beacon answers."). Ignition is
`world.beacon()`: dawn (t = 1, held from then on), a 12 m column of rising
amber glyphs on the keep (`beacon-fx.js`, 160 glyphs desktop / 70 phone, a
1.6 s ramp with no flash), a rune burst and 24 ravens fanning out over the
Mere (life's `magic.ignite` and `ambient.birds.burst`, called through
`RM.life`; nothing changes in `js/life`).

Then `world.dawnCrane()`: 3.5 s rising beside the keep with the flame and
the dawn sun behind it, 8.5 s climbing to z ~95 and turning west over the
Mere, where lit landmarks glow and skipped ones stay embers. The crane is
frame-driven (capped at 30 s of wall time on slow machines) and holds its
end pose until travel or free roam. The chrome fades, a `Skip ⟶` button
takes focus (Esc works too), and the end card follows 5 s after the crane:
thanks, name, email (when written), GitHub and LinkedIn, `Wander freely`,
`Read plainly`, and a close button. After an auto ignition the crane waits
until the Contact panel is closed, so it never pulls the page away mid-read.

Reduced motion (OS or the in-app setting): the flame stands still at a fifth
of the glyphs, no ravens or burst, the crane is a cut under a 0.9 s ink wash,
the end card shows at once; travel cuts get the same wash, and time of day
crossfades in 1 s (§5.4). Return visitors see the lanterns they lit, and a
beacon lit before is lit again at dawn (no ravens, no crane).

Skippers: first focusable is "Skip to plain portfolio" (Codex), then "Skip to
sections"; the nav strip is always there (collapsed to `☰ Codex` on phones);
`P` opens the Codex at the matching section; the CV link is in About, Chronicle
and Contact.

## Controls (§6.1) and accessibility (§6.5)

| key | action |
|---|---|
| → / Space / N | next stop (Space and Enter keep their native meaning on buttons, links and in panels) |
| ← / B | previous stop |
| ← / → in a project panel | previous / next workshop |
| 1–6 | jump to A–F |
| W A S D, ↑ ↓ | look (no panel open) |
| + / − | zoom |
| Esc | skip intro, close panel (focus returns to what opened it), stop travel |
| M | map (dialog with real links) |
| P | Codex |
| Shift+M | sound |
| ? | keys card with settings: reduce motion, hints, forget progress |

Panels are `<main>` with an `<article>`; opening moves focus to the `h2`.
Phones get a bottom sheet with detents at 22 / 55 / 92 % (drag the handle,
tap it to cycle, or ↑ / ↓ on it; dragging below peek closes). One polite live
region announces arrivals ("Arrived at Guild Row, the workshops. 8
projects."). The glyph view of project media is a `<button aria-pressed>`;
true colour is the default. Focus ring: 2 px `rune-gold`, 2 px offset.
Reduced motion: cuts instead of flights, no pulses, title-card intro.

## Easter eggs (§6.4)

Detection only; the world plays the reward on `world.egg(info)` / `story:egg`.

| id | trigger | info |
|---|---|---|
| `pell` | type `Q W E E Shift+R` (strike-through combo strip shows), or `eggs.pell()` from the pell post | |
| `knight` | Konami code | |
| `read` | type `read` | `ms: 5000` |
| `bell` | `eggs.ringBell()` | opens the Unfinished Works panel |
| `moonring` | all stones touched: `eggs.touchStone(i, total)` (the Skills panel calls it as groups get focus) | |
| `koi` | `eggs.touchKoi(id)` seven different ids | `travelTo: 'F'` (the story flies there) |
| `source` | the ASCII map comment in the HTML and a console greeting | |

## Codex (§6.6)

`node runemere/tools/build-codex.mjs` writes `codex.html` from
`content.json` with the same renderers as the panels. About 20 KB plus 7 KB
CSS, no JavaScript, dark and light themes, prints as a two-page CV.
JSON-LD `ProfilePage` + `Person` and one `SoftwareSourceCode` /
`CreativeWork` per project. `--show-placeholders` keeps the `[…]` tokens.
Re-run after editing content.

## Not done / for the integrator

- Fonts load from Google Fonts; §1.3 wants self-hosted subset WOFF2s.
- Sound is a toggle and an event only; r7 or r0 plays the audio.
- The low-tier / no-WebGL2 / Save-Data redirect to the Codex: `codexReason()`
  is exported (returns `'save-data'`, `'no-webgl2'` or null); the world page
  decides whether to redirect or offer "Try the world anyway".
