# Runemere

A portfolio written into a valley: a lake, a ring of landmarks, and a reader
walking between them, all drawn in glyphs. This folder is the new world. It
will replace the current site (`/index.html`, `/js`, `/css`) later; until
then it lives at `/runemere/` and shares only the vendored three.js and two
modules of the current site (`../js/ascii.js`, `../js/mist.js`).

The design plan is `portfolio-world-plan.md` (sections referenced as §n
below). No build step: plain ES modules, three r160 from `../vendor/three/`
through an importmap.

```
runemere/
  index.html        page, SEO / JSON-LD, the plain content (prerendered), importmap
  about/ projects/ chronicle/ skills/ contact/   one prerendered page per panel (tools/build-routes.mjs)
  sw.js             offline service worker (shell, content, models; audio only after unmute)
  content.json      all portfolio content (§8.7); the page and the world read it
  css/runemere.css
  js/main.js        boot, renderer and post chain, the loop, the RM hook API
  js/geo.js         the map as data: frame, lake, rivers, paths, hills, camera keys (§7)
  js/terrain.js     height field, ground mesh, water (mere, rivers, falls), collisions
  js/landmarks.js   the landmark registry (§7.2) and the model / manifest loader
  js/player.js      the walking reader (knight rig), click / tap / WASD
  js/camera.js      follow camera, camera keys K0-K7 (§7.6), the intro crane
  js/sky.js         time of day (§1.3): sky, moon, stars, lights, fog
  js/glyphs.js      Runemere's own glyph atlas (digits, runes, strokes) for raw shaders
  js/grass.js       instanced glyph grass that follows the camera
  js/ui.js          DOM panels, nav strip, hotspot labels
  js/story/         r6: story and interaction modules (optional, loaded if present)
  js/life/          r7: behaviour and magic modules (optional, loaded if present)
  models/<name>.glb + models/<name>.json   landmark models and their manifests
  tools/            offline scripts (heightmap preview, manifest check)
  docs/<tag>.md     notes from each session
```

Run it: `python3 -m http.server 8000` from the repo root, open
`http://localhost:8000/runemere/`.

Debug parameters: `?t=0..1` time of day, `?raw` plain render without glyphs,
`?story=0` / `?life=0` skip those modules, `?intro=0` skip the intro,
`?at=A..F` start at a stop, `?cam=K0..K7` hold a camera key, `?blockout=1`
ignore real models, `?grass=0`, `?hud=1` frame stats, `?at=koi` start on the Koi Bridge, `?cut=0` no draw-and-cut on arrival, `?keyhold=1` travel flights hold their camera key (no hand-over to the stop's shot), `?rim=0` no rim light on the hero, `?sw=0` remove the
offline service worker.

---

## 1. World frame (all sessions)

The plan's map is in metres with the origin at the south-west corner,
**x east, y north, z up** (world 480 x 360 m, §7.1). three.js is Y-up, so the
world uses:

| plan | three.js |
|---|---|
| x (east) | `X = x` |
| y (north) | `Z = -y` |
| z (elevation) | `Y = z` |

So north is **-Z**, and plan point (70, 60, 11) is `new Vector3(70, 11, -60)`.
`RM.coords.toWorld(x, y, z?)` and `RM.coords.toPlan(v)` convert; with `z`
left out, `toWorld` puts the point on the ground.

**Facing** in the registry is a plan compass angle: degrees counter-clockwise
from east (0 = east, 90 = north, 180 = west, 270 = south). It is the direction
the model's front (its local **+Z**) points to in the world. The yaw applied is
`facing + 90°` about +Y.

## 2. Landmark registry and model manifests (r1-r5)

`js/landmarks.js` holds one slot per row of the placement table (§7.2). Every
slot shows a grey blockout at its spot until `models/<model>.glb` **and**
`models/<model>.json` both exist; then the model replaces the blockout (the
blockout stays if the model fails to load). Slot ids and model names:

| slot | model name | plan centre (x, y) | ground z | facing | stop |
|---|---|---|---|---|---|
| A | `waystone` | (70, 60) | 11 | 230 (front to the arriving road, SW) | Arrival |
| B | `hearthstead` | (112, 182) | 4 | 300 (front to the path and the Mere) | About |
| C | `guildrow` | (178, 230) crescent centre | 5 | 270 (the crescent opens to the south) | Projects |
| pell | `pellyard` | (150, 228) | 5 | 0 | easter egg |
| koi | `koibridge` | (284, 260) | deck 4 | 242 (+Z downstream; span along local X) | hero view |
| D | `chronicle` | (330, 291) | 13 | 235 (front to K5) | Chronicle |
| E | `moonring` | (410, 232) | 22 | 290 (front to K6) | Skills |
| F | `beacon` | (428, 124) | 33 | 180 (west face to the Mere) | Contact |
| weir | `weirbridge` | (362, 104) | deck 1 | 328 (+Z downstream; span along local X) | return road |
| isle | `bellisle` | (250, 170) | 2 (islet top) | 0 | easter egg |
| jetty | `jetty` | (150, 176) | 1 | 0 (+Z points out over the water, east) | ferry |
| ink | `inkhold` | (205, 342) | 58 | 270 (faces the valley) | skyline only |

**Register your model** by adding its name to `models/index.json`
(`"models": ["waystone", "hearthstead"]`); the world only fetches listed
models, so unbuilt slots cause no 404s. Without an index it probes every slot.

The terrain, the Mere, the rivers and Silverstair Falls are not models: they
come from `js/geo.js` and `js/terrain.js`. Guild Row is one model for the
whole crescent; its origin is the crescent centre (178, 230), and the plot
centres P1-P8 are in `geo.js` (`PLOTS`) if you need them.

### Model conventions

- glTF 2.0 binary (`.glb`), metres, **Y up**, front along **+Z**.
- **Origin at the ground contact centre** of the footprint (or the slot point
  named above: the crescent centre for Guild Row, the deck centre for bridges
  at deck height 0). The registry puts the origin on `ground z` from the
  table (or on the terrain if the manifest says `"snap": "terrain"`).
- Materials: `MeshStandardMaterial` (glTF PBR). The world prints glyphs over
  every solid material with `surfaceGlyphs()` from `../js/ascii.js`; usable
  UVs make the glyphs follow the surface (stone courses, grain). Emissive
  parts glow and bloom. A material or mesh name starting with `glow` is left
  raw (no glyphs: lantern panes, flames).
- Budgets: see §4 of the plan for each landmark (most are 2k-11k triangles),
  and keep each `.glb` under about 3 MB (textures 1024 px or less, JPEG/WebP).

### Manifest `models/<name>.json`

Positions are in the model's own space (metres, Y up, before the registry's
placement). Everything except `file` is optional.

```json
{
  "id": "waystone",
  "name": "Waystone Arch",
  "file": "waystone.glb",
  "version": 1,
  "scale": 1,
  "yaw": 0,
  "offset": [0, 0, 0],
  "snap": "table",
  "footprint": { "w": 8.2, "d": 2.2 },
  "colliders": [
    { "type": "box", "center": [-3.2, 4.6, 0], "size": [1.6, 9.2, 1.4] },
    { "type": "box", "center": [3.2, 4.6, 0], "size": [1.6, 9.2, 1.4] }
  ],
  "walk": [
    { "type": "box", "center": [0, 0, 0], "size": [10, 0.4, 2.4] }
  ],
  "anchors": {
    "interact": [ { "id": "lintel", "pos": [0, 1, 3], "radius": 6, "label": "Waystone Arch" } ],
    "light":    [ { "id": "lantern", "pos": [-2.6, 2.86, 1.54], "color": "#ff9a3c", "range": 18, "intensity": 6, "role": "ember" } ],
    "camera":   [ { "id": "hero", "pos": [-6.2, 1.35, 14.5], "target": [0.2, 4.6, 0], "fov": 37 } ],
    "guide":    [ { "id": "plinth", "pos": [0.9, 0.4, 1.2] } ]
  },
  "glyph": { "cell": 0.03, "density": 0.7, "emissive": 3, "raw": ["glow_lantern"], "skip": false },
  "tris": 1760
}
```

| field | meaning |
|---|---|
| `scale`, `yaw` (degrees), `offset` | applied on top of the registry's placement; use them instead of moving the slot |
| `snap` | `"table"` (default: origin at the table's ground z) or `"terrain"` (origin on the terrain under it) |
| `footprint` | width (local X) and depth (local Z) in metres; keeps grass and paths off it |
| `colliders` | solid boxes (`center`, `size`, optional `yaw` in degrees) the reader cannot walk into |
| `walk` | boxes whose **top** is walkable (bridge decks, stairs, jetties); the reader stands on them |
| `anchors.interact` | where the reader triggers the landmark (`radius` in metres); the first one is the slot's main trigger, otherwise the slot centre with a default radius is used |
| `anchors.light` | `role: "ember"` is the landmark's own warm light (§1.3: off as an ember until the landmark is read, then lit); other roles are always on |
| `anchors.camera` | framed views of the landmark (used for jumps to the stop) |
| `anchors.guide` | spots where a guide character can stand or sit |
| `glyph.cell` | glyph width on the surface in metres (default 0.035; the waystone uses 0.03) |
| `glyph.density` | share of cells that carry a glyph, 0-1 (default 0.7) |
| `glyph.emissive` | multiplier on the materials' `emissiveIntensity` (default 1) |
| `glyph.raw` | material or mesh names left without glyphs (in addition to names starting with `glow`) |
| `glyph.skip` | `true` to render the model with no surface glyphs at all |

Check a manifest with `node runemere/tools/check-manifest.mjs runemere/models/<name>.json`.

## 3. The hook API for story (r6) and life (r7) modules

`js/main.js` builds one object, `RM`, exports it and also sets
`window.Runemere = RM`. After the world is up it imports
`./story/index.js` and then `./life/index.js` if they exist (a missing file
is fine; an error is logged and the world keeps running). Each must default
export an `init` function:

```js
// runemere/js/story/index.js  (or life/index.js)
export default async function init(RM) {
  // build things, subscribe to events ...
  return {
    update(dt, RM) {},              // every frame, dt in seconds (capped at 0.1)
    onEnterLandmark(slot, RM) {},   // the reader walked into a slot's trigger radius
    onLeaveLandmark(slot, RM) {},
    openContent(section, id, RM) {},// return true if you showed it; otherwise the built-in panel opens
    intro: async (RM) => {},        // replaces the built-in intro; resolve when the reader may move
    dispose() {},
  };
}
```

Story should own the intro, the guide, speech and panels; life should own
creatures, particles and reactive magic. Both may use everything below.

### `RM` reference

| member | what it is |
|---|---|
| `RM.THREE` | the three module (same instance as the world's) |
| `RM.scene`, `RM.camera`, `RM.renderer` | the scene, the active perspective camera, the WebGL renderer |
| `RM.fxScene` | a scene drawn **after** the glyph composite, over the frame (glyph particles, sparks); depth-test by hand against `RM.glyph.sceneDepth` if needed |
| `RM.params` | `URLSearchParams` of the page; `RM.mobile`, `RM.reducedMotion` booleans |
| `RM.coords.toWorld(x, y, z?)` | plan metres to a `Vector3` (z left out: on the ground) |
| `RM.coords.toPlan(v)` | `Vector3` to `{ x, y, z }` in plan metres |
| `RM.coords.facingToYaw(deg)` | registry facing to a three.js yaw (radians) |
| `RM.terrain.heightAt(X, Z)` | ground height at a world point (three.js X and Z) |
| `RM.terrain.walkHeightAt(X, Z)` | where feet stand: ground, bridge decks, model `walk` boxes |
| `RM.terrain.waterAt(X, Z)` | water surface height there, or `null` on dry land |
| `RM.terrain.normalAt(X, Z)` | ground normal (`Vector3`) |
| `RM.terrain.canStand(X, Z)` | false in deep water, on cliffs, inside colliders, off the map |
| `RM.terrain.raycast(ndcX, ndcY)` | the ground point under a screen position (`Vector3`) or `null` |
| `RM.terrain.ground`, `RM.terrain.water` | the ground mesh, and a group of the water meshes |
| `RM.geo` | the map data (`js/geo.js`): `LAKE`, `RIVERS`, `PATHS`, `PLOTS`, `CAM_KEYS`, `STOPS` ... |
| `RM.player.object` | the reader's `Group` (its `position` is the feet) |
| `RM.player.position` | live `Vector3` of the feet; `RM.player.yaw`, `RM.player.speed` (m/s) |
| `RM.player.moveTo(X, Z)` | walk there (stops at obstacles); `RM.player.stop()` |
| `RM.player.teleport(X, Z, yaw?)` | place at once |
| `RM.player.locked` | set true to freeze input (cutscenes); the reader idles |
| `RM.player.setVisible(bool)` | hide the rig (e.g. a story that replaces it with a wisp) |
| `RM.time.t` | time of day 0-1 (0 blue hour at arrival, 0.2-0.6 night, 0.8 moonset, 1 dawn; §1.3) |
| `RM.time.set(t, seconds = 6)` | ease to a time; `RM.time.night` (1 = full night, for fireflies, stars); `RM.time.moonDir`, `RM.time.sunDir` (`Vector3`) |
| `RM.landmarks.list` | the slots (see below); `RM.landmarks.get(id)` by slot id or model name |
| `RM.landmarks.light(id)` | mark a landmark read: its ember ignites; time of day follows `litCount / 5` |
| `RM.landmarks.litCount` | how many of A-F are lit |
| `RM.content` | the parsed `content.json` |
| `RM.openContent(section, id?)` | show content: `section` is `about`, `projects`, `chronicle`, `skills`, `contact` or `arrival`; `id` a project slug |
| `RM.closeContent()` | close it |
| `RM.cameraRig.goToKey(key, { duration })` | fly to a camera key `K0`-`K7` and hold it; `RM.cameraRig.release()` returns to the follow camera |
| `RM.cameraRig.setOverride(fn)` | `fn(dt, camera)` runs every frame; return true to own the camera that frame (`null` removes it) |
| `RM.cameraRig.mode` | `'follow'`, `'key'`, `'intro'` or `'override'` |
| `RM.intro.running`, `RM.intro.skip()` | the intro state |
| `RM.addUpdate(fn)` | `fn(dt, RM)` every frame; returns a function that removes it |
| `RM.on(event, fn)`, `RM.off(event, fn)`, `RM.emit(event, data)` | the event bus |
| `RM.glyph.surfaceGlyphs(material, cell, density, mesh)` | print glyphs on a solid material (from `../js/ascii.js`) |
| `RM.glyph.atlas`, `RM.glyph.index(ch)` | Runemere's glyph atlas texture (digits, runes, strokes, marks) and a character's cell index |
| `RM.glyph.rawMaterial(opts)` | a `ShaderMaterial` set up for the glyph pipeline (see below) |
| `RM.glyph.sceneDepth` | uniform holding the mask pass's depth texture (for hand depth tests in `fxScene`) |
| `RM.ui` | `{ toast(text), speak(text, ms) }` small DOM helpers (`aria-live` region) |

A **slot** is `{ id, model, name, section, stop, plan: {x, y, z}, position: Vector3, yaw, radius, group, manifest, anchors: { interact: [], light: [], camera: [], guide: [] }, lit, real }`. Anchor positions are in world space (`Vector3`, plus the manifest's other fields). `group` is the slot's root object: add things to it to keep them with the landmark. `real` is true once the model replaced the blockout.

### Events

| event | data |
|---|---|
| `ready` | `RM` (the world is up, before story and life load) |
| `modulesReady` | `RM` (story and life have initialised) |
| `frame` | `dt` |
| `enterLandmark` / `leaveLandmark` | slot |
| `landmarkLit` | slot |
| `modelLoaded` | slot (a real model replaced the blockout) |
| `openContent` / `closeContent` | `{ section, id }` |
| `introStart` / `introEnd` | - |
| `timeChange` | `{ t }` (when a new target is set) |
| `click` | `{ point, ndc, event }` before the reader is sent to a ground point; set `data.handled = true` to stop the walk |

### Drawing in the glyph look

The frame is drawn twice (`../js/ascii.js`): a colour pass, then a mask pass
that tells the composite how to draw each pixel. Choose one of these for new
objects:

1. **Solid things** (`MeshStandardMaterial`): call
   `RM.glyph.surfaceGlyphs(mat, cell, density, mesh)` or set
   `mesh.userData.glyph = { cell, density }` before adding to the scene (the
   world applies it once). Glyphs then sit on the surface.
2. **Things that draw their own glyphs** (water, grass, particles, runes):
   use `RM.glyph.rawMaterial({ vertexShader, fragmentShader, uniforms, ... })`
   and set `mesh.userData.raw = true`. In the fragment shader, start with
   `if (uMask > 0.5) { gl_FragColor = vec4(vec3(0.2), 1.0); return; }` so the
   composite shows your colours as they are. `RM.glyph.rawMaterial` adds
   `uMask`, `uTime`, `uNight`, `tGlyph` / `uGlyphN` (the atlas) and
   `glyph(float index, vec2 cellUv)` to your shader.
3. **Overlays** drawn after the composite (sparks, motes over the frame): add
   them to `RM.fxScene`.

Anything else is drawn by the composite's screen-space glyph grid (the ground
does this).

### Content model (`content.json`, §8.7)

```
site      name, role, city, initials, email, socials[{label, url}], availability, timezone, heraldry
about     bio, portrait, values[], now
projects  [{ slug, order, title, pitch, role, year, team, tools[], links{live, source, caseStudy},
             workshopTheme, emblem, media{poster, video}, alt, description }]
chronicle [{ role, org, start, end, place, windowVignette, bullets[] }]
skills    { groups: [{ rune, name, items: [{ name, years?, projects?[] }] }] }
cv        path or placeholder
```

Values in square brackets (`[EMAIL]`) are placeholders the plan's Appendix B
lists as unknown; everything else is real.
