# tsk78.github.io

A 3D ASCII world of my projects. A knight pulls a sword from a stone, raises it,
spins and sheathes it on his back; then you click anywhere to walk him around a
night valley with a castle, roads, a river and cherry trees whose petals drift
downstream. Each building is a project: walk up to it to open its card.

## How it looks the way it does
- **Glyphs on black.** Every frame is rendered twice: once lit normally, once
  as a mask with depth. Shadows fall to black, lit areas get sparse glyphs and
  depth edges are drawn as `| / \ _ -` strokes, so the world reads as line art
  (`js/ascii.js`). The knight and the landmark buildings print their own
  glyphs over their shaded surface, following the mesh UVs (or the plane each
  face points along), so the characters stick to the armour and stone as they
  move and the carving still shows through; light picks the glyph, from
  `. : -` in shadow to `+ = /` and `| X #` in the light. A rim light keeps the
  knight's outline at night. The palette is bone white on
  ink and indigo with a few accents: teal water, vermilion cords and cape,
  amber lanterns, gold sparks and fireflies. One palette (`js/palette.js`,
  mirrored as CSS custom properties) feeds the world, the effects and the UI;
  `docs/colour.md` sets out the roles, the proportions and how the time of day
  shifts them. Rain, petals and fireflies are glyphs too, drawn over the frame;
  a low mist (`js/mist.js`) lets distant shapes sink into the dark.
- **Grass** is ~120k instanced blades swaying in the wind and parting around
  the knight; **petals** fall from the blossoms, land on the river and float
  with the current (`js/world.js`).
- **Click to move**: short hops go straight; longer trips follow the road graph
  and cross the river only by the bridge (`js/main.js`, `js/world.js`).

## Controls
- Click / tap the ground to walk; click a building to go to it
- `WASD` or arrow keys walk (camera-relative), hold `Shift` to run; stop next to a
  building to open its card
- Drag, or `Q` / `E`, turns the camera; `V` swaps the
  low chase camera for the high map view
- Near a building with its card closed, a floating "Read" prompt appears over
  the knight: click or tap it, or press `Enter`, to open the card
- `Book` (the stamp book) or keys `1`–`6` take the lantern road straight to a
  project, `Esc` closes its card. Read cards are stamped (`tsk78-visited`)
- Each card has an address (`/#/keyglance`, see `slug` in `js/projects.js` and
  `js/route.js`); Back closes it, and without WebGL it opens the plain list there
- `Satchel` holds About and the settings: view, time of day (auto is a full day
  every 5 minutes), sound, ink colour, motion, letter keys, and forgetting the stamps
  and the margin notes (`tsk78-finds`, four small finds)
- Any click or key skips the intro

## Editing
| What | Where |
| --- | --- |
| Project text and links | `js/projects.js` |
| Cell size, quality, camera, glow | `js/config.js` |
| Colours (world, glyphs, effects; CSS mirrors them) | `js/palette.js`, plan in `docs/colour.md` |
| Map layout, river, roads, buildings, trees | `js/world.js` |
| Knight loading, animation, movement | `js/knight.js` |
| Ronin dress over the knight: straw hat, katana, lacquer, red lacing, sash | `js/ronin.js` |
| Pixie guide (leads the intro, then flies to the next unseen project) | `js/pixie.js`, guide section of `js/main.js` |
| Glowing glyph effects: digit confetti and sparks, lantern halos, the pass that draws glyph particles before the bloom | `js/sparks.js` |
| Loading screen (one of six glyph scenes picked at random per visit, pixie follows the cursor) and its gate pass, which lists the real load steps | `js/loader.js` |
| Intro timeline, input, HUD | `js/main.js` |
| Day/night cycle: sun, moon, sky, fog, lamps | `js/daynight.js` |
| Real textures, HDR sky light, terrain splat, colour grade | `js/premium.js` |
| Scanned models: loading, instancing, fort walls | `js/props.js` |
| Modelled buildings: church, market hall, towers, watermill | `js/buildings.js` |
| Procedural trees (pines, broadleaf, cherry) | `js/trees.js` |
| Waystone arch by the first road (placement, collider, rune glow) | `js/waystone.js`; model pipeline in `tools/waystone/` |

Debug URL flags: `?skip` (skip intro), `?raw` (no ASCII), `?at=5` (start at a
stop), `?view=map` / `?view=wide` (map camera, wide is higher), `?time=day|dusk|night|dawn` (hold a time; the default is to open at dusk, twilight just after sunset, `?time=local` follows the visitor's clock), `?weather=clear|drizzle|rain|storm` (hold the weather), `?flat` (the old flat-colour look, no textures), `?cam=x,y,z,lookX,lookY,lookZ` (pin the camera, for screenshots), `?dither=0..1` (strength of the glyph/dither look on everything outside the ASCII surfaces; 0 = plain pixels), `?dcell=k` (its glyph size relative to the ASCII grid), `?look=v1` (the earlier dithered colour look), `?look=v2dbg` (shows the edge mask); tune the look with `?black=`, `?edget=`, `?sky=`, `?gain=`, glyph size with `?cell=` and `?kcell=` (CSS px, knight separately), rim light on the knight with `?rim=` (0 = off), glyphs drawn on the knight and landmarks themselves with `?sg=0` (off), `?sgk=`, `?sgl=` (cell in metres), `?sgd=` (landmark density), `?sgpx=` (glyph size on screen), `?sgv=2` (the earlier surface glyphs: on black, bold, flat-projected), and the newer ones with `?sgbase=` (how bright the shaded surface under the glyphs is; default 0.07), `?sglift=` (pushes glyphs into brighter tiers), `?sgfill=` (share of cells that carry a glyph), `?sginkBr=` (glyph brightness), `?sgink=` (how much of the surface colour the glyphs take); `?fg=0` turns off the glyphs printed on the ground, grass blades, leaves and bark (back to the screen-grid foliage look), tuned with `?fgbase=` (brightness of the shaded ground under its glyphs; default 0.06), `?fgink=` (glyph brightness on ground, leaves and bark), `?fggain=` (how fast glyphs brighten with light) and `?fgcell=` (ground glyph size in metres; default 0.1), `?fgleaf=` and `?fgbark=` (brightness of the shaded leaves and bark under their glyphs; defaults 0.18 and 0.13), `?fggrass=` (brightness of the grass blades; default 0.55, 1.25 was the earlier look); these bases rise by day so daylight stays readable; `?mist=0` turns the haze off, `?veil=` sets how much the distance haze lifts the far dark (0 = only the low mist; default 0.45) and `?haze=r,g,b` its colour (linear); `?base=` sets how bright the shaded base under unclassified things is (0 = black negative space; default 0.05), `?amb=` scales the extra night and dusk ambient (0 = the old levels; default 0.15), `?expo=` scales the exposure (look v2: 1.0 at dusk and night, 1.35 by day), and `?edgemem=0` draws outline strokes per frame without the steadying edge pass; `?hero=knight` brings back the knight (silver plate, mane, cape, greatsword) in place of the ronin; `?mirror=0` turns off the pond's reflection (it renders the scene a second time while the camera is near the pond; phones have it off unless `?mirror=1`); `?bloomt=` sets the bloom threshold (look v2; default 1.1, so lanterns, sparks, glints and fireflies glow and the bone-white glyphs stay crisp); look v4 (glyphs as the material): `?sgv=3` brings back the v3 surface glyphs, `?sgwk=` scales world glyph size (default 0.75 on desktop, 6 px), `?sgstrk=0|0.5|1` structure strokes from the normal maps (1: two samples per cell, desktop default; 0.5: one, phone default), `?sgdbg=1|2|3` shows the light, the normal-map slope or both as colour bands, `?fglat=1` brings back the old hashed ground pattern, `?rimkey=0` puts the dusk and night key back where the sky has the moon (instead of a cool rim from behind the scene), `?adapt=0` turns off the exposure adaptation (desktop) and `?mistnear=` sets where the haze starts (metres; default 12). `?rimaz=` and `?rimel=` set that rim's angle off the camera's heading and its height (degrees; 55 desktop or 75 phone, and 30). `?sgfloor=`, `?sgshade=` and `?sgcool=` set how bright surface glyphs stay in the dark, how many cells keep one there, and how far they lean to moon blue (defaults 0.28, 0.3, 0.5; phones 0.36 and 0.45). `?nohorse` leaves out the grazing horse (`js/life.js`). `?loader=0..5` forces a loading-screen scene (0 falls, 1 bridge, 2 gate, 3 market, 4 pond, 5 stone; otherwise one is picked at random, never last visit's). `?perf` waits for the GPU after every frame so `window.__perf()` reports real frame times (draw calls, triangles and programs per frame are always there; measuring only).

## Credits
- Knight: rig and animations from "Scitizia: people" by kayquer, CC0
  (`assets/knight/LICENSE.txt`); the weathered silver armour, horsehair mane, cape and sword were
  built for this site in Blender by script (`tools/knight/`). `?model=code`
  shows the older code-built armour instead. The default hero, a ronin, is
  that knight re-dressed in code (`js/ronin.js`): a conical straw hat with
  radial UVs, lacquered armour, red cord lacing, a katana and sash tails.
- Sword cut and jog clips: "Universal Animation Library" by Quaternius, CC0 (retargeted, `tools/knight/retarget_ual.py`)
- The Tinker (Runemere's gentleman in the top hat, `runemere/models/life/tinker.glb`): made from [MakeHuman](http://www.makehumancommunity.org)'s base mesh, targets, suit, shoes and skin texture, CC0; re-posed onto the knight's rig, cut into a tailcoat, hatted and painted by script (`tools/npc/tinker/`, sources in `runemere/models/life/CREDITS.txt`)
- Medieval buildings: [KayKit](https://kaylousberg.com) by Kay Lousberg, CC0
  (`assets/medieval/LICENSE.txt`).
- Ground, stone, roof and wood textures (`assets/tex/`): [Poly Haven](https://polyhaven.com), CC0; resized to at most 1k and stored as WebP (`tools/compress/textures.mjs`).
- HDR skies (`assets/hdri/`): Poly Haven, CC0, via pmndrs/assets; stored as PNG.
- Scanned models (`assets/real/`): Poly Haven, CC0: modular fort kit, large castle door, mossy rock sets, boulder, fern, nettle, shrub, dandelion, barrels, wine barrel, crates, bucket, wicker basket, apples, onions, sweet potatoes, wooden lantern, stone fire pit and tree stump; recompressed with gltf-transform (Meshopt geometry: `tools/compress/models.sh`).
- Building materials (`assets/tex/hq/`, colour/normal/AO-roughness, from the 2k sets, stored at 1k as WebP): Poly Haven, CC0: rustic_stone_wall_02, castle_wall_slates, old_stone_wall, medieval_wood, white_plaster_rough_01, roof_slates_02, clay_roof_tiles_02, cobblestone_floor_08, weathered_planks, thatch_roof_angled, wooden_gate.
- Waystone arch (`assets/waystone/waystone.glb`): sculpted and baked for this site in Blender by script (`tools/waystone/`), with Poly Haven CC0 textures (rock_face, lichen_rock).
- Spider lilies (`assets/real/spider_lily.glb`): modelled for this site in Blender by script (`tools/spider_lily.py`).
- Trees: [ez-tree](https://github.com/dgreenheck/ez-tree) by Daniel Greenheck, MIT
  (`vendor/ez-tree/LICENSE`), with its bark and leaf textures.
- Horse (`assets/life/horse.glb`): "Horse_White" from Ultimate Animated Animals by [Quaternius](https://quaternius.com), CC0, trimmed by `tools/life/horse.mjs` (`assets/life/CREDITS.txt`).
- Footsteps, katana, drips and cloth (`assets/audio/`): [Kenney](https://kenney.nl) Impact Sounds, RPG Audio and Foley Sounds, CC0, packed by `tools/audio/sprite.py` (`assets/audio/CREDITS.txt`). The music and the rest of the ambience are synthesised in `js/audio.js`.
- [three.js](https://threejs.org) r160, MIT (`vendor/three/LICENSE`).

No build step. Serve the folder (e.g. `python3 -m http.server`) and open it;
GitHub Pages serves it as-is.

## License
Code and original models: MIT, see [`LICENSE`](LICENSE). Third-party assets and libraries keep the licences listed under Credits above.
