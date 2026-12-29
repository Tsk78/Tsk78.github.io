# Glyph book loader

The loading screen for both worlds (`/?loader=swarm`, `/runemere/`). A cloud
of glyphs gathers into a leather book with a rune-circle emblem. The book
stands, opens, and one place after another rises from its pages in glyphs,
each filling most of the frame. Paper lanterns rise the whole time, a few of
them close to the eye, and their number follows the load. When the world is
ready, it draws its first frames under the loader. Then the glyphs lift apart
and the loader fades over the world while the camera glides in. The old
loader is still at `?loader=v4`.

## Where things are

| file | what |
|---|---|
| `js/loader.js` | Bootstrap (about 10 KB). Builds the glyph atlas (sorted from sparse to dense glyphs), starts `js/loader-book.js` in a Web Worker on an OffscreenCanvas, and passes on `__loadP`, `__loadMsg`, `.done` and a heartbeat. Sets `window.__loaderFrame` on every frame the worker draws. Falls back to drawing on the page. Chooses `?loader=v4` or `?loader=classic`. |
| `js/loader-book.js` | The renderer (about 60 KB, 20 KB gzipped). Raw WebGL1 point sprites; all motion and lighting is in the vertex shader. A bloom pass. It keeps its own clock. |
| `js/reveal.js` | The world's ease-in: `arm()` waits for the world's first frames under the loader, then adds `.done`, fades `#loader` and moves the camera, all stepped by the world's own frames. |
| `js/warmup.js` | The page's warm-up behind the loader (see "Pauses"). |
| `assets/loader/{runemere,valley}-{lo,hi}.bin` | Baked scene packs, format `GBK2`: 5000 points per place (lo) plus 8500 more (hi). Each point is 6 bytes: 10-10-10 bit position, a two-sided bit, a crease bit, an octahedral normal byte, and a byte of class and albedo. |
| `tools/glyph-book/bake.mjs`, `bake.html` | `node tools/glyph-book/bake.mjs [world]` with the site on :8769 (or `PORT=N`): samples the real GLBs in headless Chromium and writes the packs. |
| `tools/glyph-book/preview.html` | Views a pack (`?w=runemere` or `?w=valley`), shaded by its normals. See `scene-packs-baked.jpg`. |
| `tools/glyph-book/stills.html` | The loader alone, with no world loading behind it, for stills and contact sheets (`?w=runemere&bookscene=bellisle&bookhold=1`; every `?book...` flag works). |

Test flags: `?loaderworker=0` (draw on the page), `?bookspeed=N`,
`?bookscene=ID`, `?bookat=S` (start S seconds in), `?bookhold=1` (stay on
the first place), `?booktier=N` (pin the quality tier), `?bookbloom=0`.

## The places

Each visit draws the pool in a new order and avoids opening on last visit's
first place. Each place takes about 3 s to rise and holds about 5.4 s. Then it
breaks into embers as the next one rises and a page turns. The camera glides
from place to place on springs. Where it stands is fitted, every frame, to a
sample of 320 of the place's own points as the camera sees them at that
moment (its yaw drifts slowly), so nothing is cropped: about three quarters
of the frame's height on a wide screen; on a phone about 83% of the frame's
width (or 60% of its height for a tall place). On a phone a wide, low place
(Hearthstead, the Moonring, the fire pit) is also seen from higher up, so it
fills more of the frame's height.

- Runemere (8): the Waystone, Hearthstead (its mill wheel turns), Beacon Keep, the Moonring, the Chronicle Tower, Bell Isle (its belfry and the rocks round it, above the water line, the bell lit and raised to hang over the broken walls), the Tinker (in his top hat, posed from the townsfolk's idle clip) and the ronin (the hero as both worlds dress him: kasa, armour, katana).
- Valley (8): the Waystone Arch, the sword in the stone, a wayside lantern, the ronin, the horse, the castle door, a lantern boat and the fire pit.

Bell Isle used to be the whole islet with its underwater rock, which read as a
hull in a still frame; it is now baked with `cutY`, `clip`, `move`, `glowMesh`
and `boost` (see `tools/glyph-book/bake.mjs`). Dropped since the first pass: the Koi Bridge and the blossom tree (both read
as smudges in a still frame) and the knight (the valley's hero is dressed as
the ronin). The lantern boat moved to the valley pool.

## How a place is drawn

- **Baked points.** Points sit on the models' surfaces only. They are spread evenly by area (blue noise: candidates thrown at random, each kept only if no kept point is near), plus 10-16% along creases and open edges, so silhouettes, corners, window frames and roof lines read. Each point keeps its normal and its albedo, the texture colour with no light. Where a model has an emissive map, only the parts that glow on the map count as lit. A double-sided material on a closed mesh still counts as a solid; only meshes with many open edges (sheets) are drawn from both sides.
- **Density.** Each baked point is drawn three times on a desktop and four times on a phone, nudged across its own surface. A place is about 40,000 glyphs on a desktop and 20,000 on a phone. Glyphs facing away are dropped. Glyphs are about 5-6 px.
- **Light.** Per glyph in the vertex shader: a warm key light from the upper left, a violet fill from the right, a gold rim at the silhouette, a little occlusion at the foot, and crease glyphs a touch brighter. Each material class has a dark and a bright colour; the light picks between them.
- **Glyphs.** The atlas is sorted by how much ink each glyph has. A lit glyph is picked by its brightness, sparse in shadow and dense in light, as in hand-made ASCII shading.
- **Bloom.** The frame is drawn into a texture over black. Its bright parts are blurred at a quarter size (across, then down) and again at an eighth, and added back over the backdrop. Gold edges, lit windows and lanterns glow. Older phones skip it.
- **Lanterns.** Each is a ribbed paper drum of soft dots, with dark rims, a white-gold flame of glyphs low inside and a soft halo. Five (three on phones) drift up between the eye and the place, off to the sides, for depth.
- **The book.** Gilt double frames, corner pieces and a rune circle with sixteen runes and an eight-point star on the cover; board edges and a rim; a page block of stacked leaves; a rounded spine with five raised bands; pages of text. The text is set in character cells: one glyph per cell along ruled lines 0.095 apart, in words, paragraphs of six lines with an indented first line and a short last one, inside the margins, in glyphs of middling ink so a line looks even. The lines are wide apart because under a place the camera looks low across the pages, where closer lines run together into a speckled floor. The paper is fainter, smaller glyphs between the lines. Under a place, the text dims by a third and its glyphs shrink by a third (so the lines stay apart), the paper and the grass almost all go, and so does the spine. Reduced motion draws the same dimmed page (it used to stay bright: the still frame was drawn before the dimming had eased in).

## Payload and point counts

| | desktop | phone |
|---|---|---|
| scene packs | Runemere 650 KB (lo 241 + hi 409), valley 650 KB | 241 KB (lo only) |
| code | `loader.js` 10 KB plus `loader-book.js` about 60 KB (20 KB gzipped) | same |
| one place, baked | 13,500 points | 5,000 points |
| one place, drawn | 13,500 × 3 copies, plus 13,500 depth splats | 5,000 × 4, plus 5,000 splats |
| book, grass, lanterns, dust | 30,000 + 3,500 + 20 × 170 + 2,200 | 20,000 (12,000 on older phones) + 1,500 + 12 × 110 + 900 |
| points per frame, all passes | about 95,000 (130,000 while two places cross) | about 50,000 |

The first place is needed about 6 s in. The lo pack (241 KB) is fetched
first and is ready well before that; the desktop's hi pack follows.

## Frame rate

The loader keeps its own clock. A late frame moves it on by at most 1/15 s, so
motion slows through a hitch instead of jumping. The camera follows its marks
on critically damped springs, so it never jumps or stops dead either. When
frames run slow, it steps down: tier 1 holds a steady 20 fps (phones run at 30
from the start), tier 2 also draws each place with one copy fewer at 80% of the
resolution, and tier 3 at 62%. The page scales the canvas up, so the picture
only gets a little softer. Bloom stays on in every tier, so the look doesn't
change when it steps down. In SwiftShader, at the keep, tier 0 draws 11 fps,
tier 2 17 fps and tier 3 18-19 fps.

On its own in SwiftShader (no page loading), the desktop loader draws 11-13
fps at 1280x720; the previous version drew about 15. That is software
rendering on the CPU. A real GPU draws these point counts many times faster.

## Pauses

The loader draws in a worker, but the GPU is shared, so the page's own GPU
work can still hold its frames back.

What changed on the page:
- **Draws.** The warm-up draws the scene in about 40 parts (it was 20). After each part it waits for the GPU to drain and then until the loader has drawn a frame (`loaderTurn`, up to 150 ms), so the loader never waits behind two parts in a row. Each part is drawn with every pass clipped to 2 × 2 px (`tiny`): the programs, the driver's first-draw compiles and the texture binds happen, the pixel fill almost doesn't.
- **Compiles.** A chunk of the scene that brings no new program no longer waits for a GPU drain and a frame. On the main site that took the compile step from about 25 s to 10 s in SwiftShader, so the warm-up now finishes there instead of being cut off at the load cap.
- **Deadline.** Both worlds give the warm-up up to 60 s once everything is in (it was the 45 s load cap from the page's start). A slow device loads for longer, but the world's first frames don't compile everything at once.
- **Order.** At the load cap, the main site's leftover files now stream in after the cross-fade, not during it.

### Before and after (SwiftShader, so relative only)

Headless Chromium with SwiftShader: the GPU is the CPU, and the page and the
loader share it. The absolute numbers are far worse than on any real device,
and runs vary a lot. The raw numbers are in `measurements.jsonl`. "Before" is
the commit before this pass (`597d7cf`), measured on the same machine in the
same session. Two runs each.

"Load" is from the first loader frame until the world is ready; "ready to
.done" is the world's first frames under the loader; "after .done" runs until
`#loader` is removed. Each cell is the longest gap between two loader frames,
then the number of gaps over 400 ms. The old loader logged only gaps over 400
ms, so its count of gaps over 100 ms is not known; this pass's counts over 100
ms were 65-74 (main, desktop), 96-101 (Runemere, desktop), 86-107 (main,
phone) and 106-118 (Runemere, phone).

| run | before: load | before: ready to .done | before: after .done | after: load | after: ready to .done | after: after .done |
|---|---|---|---|---|---|---|
| main, desktop, 1 | 4750 ms / 30 (no ready seen) | | | 8533 ms / 36 | 34499 ms / 1 | 17749 ms / 1 |
| main, desktop, 2 | 0 / 0 (warm-up cut off) | 0 | 6250 ms / 30 | 3000 ms / 32 | 18066 ms / 5 | 18583 ms / 2 |
| Runemere, desktop, 1 | 3300 ms / 48 | | 2366 ms / 1 | 2933 ms / 50 | 5366 ms / 1 | 3183 ms / 3 |
| Runemere, desktop, 2 | 3867 ms / 32 | 1117 ms / 18 | 2617 ms / 2 | 2900 ms / 47 | 8300 ms / 1 | 3817 ms / 4 |
| main, phone, 1 | 1883 ms / 19 (no ready seen) | | | 3817 ms / 31 | 6850 ms / 1 | 3533 ms / 3 |
| main, phone, 2 | 933 ms / 8 | 0 | 1867 ms / 11 | 3750 ms / 31 | 2750 ms / 1 | 3333 ms / 4 |
| Runemere, phone, 1 | 3317 ms / 35 | 833 ms / 4 | 800 ms / 7 | 2700 ms / 43 | 1383 ms / 2 | 933 ms / 9 |
| Runemere, phone, 2 | 3333 ms / 24 | 1450 ms / 13 | 733 ms / 8 | 2567 ms / 46 | 1000 ms / 1 | 1083 ms / 9 |

Done (cross-fade start) came at 45-70 s before and 61-91 s after: the load is
slower, as allowed. No page errors in any run, and `#loader` was removed in
every run.

What this says, plainly:
- Runemere: the longest pause during the load went from 3.3-3.9 s to 2.6-2.9 s, but there are about as many pauses over 400 ms (the worker draws 3-4 fps while the page works, before and after). The run of 13-18 pauses between ready and the fade is down to one or two.
- The main site, desktop: worse in this test. Before, its warm-up was cut off at the load cap before it drew anything, so the load had few pauses and the cost landed after the fade had begun. Now the warm-up runs to the end, which adds pauses to the load, and the world's first full frames still take 18-34 s each in SwiftShader, under the loader. That one frame is the worst pause in the whole test.
- Phones: similar shape, with shorter pauses.
- None of this reaches "no pause" in SwiftShader. Every number here is a CPU drawing both the page and the loader. On a real GPU the same steps are 10-100 times faster, but this pass could not measure one.

## The handoff

1. The world is ready. `reveal.arm(#loader)` (`js/main.js`, `runemere/js/main.js`) starts the world's frame loop under the still-opaque loader, with the camera already at its starting mark (2.4 units back and a little higher). The loader keeps telling its story.
2. Once the world has drawn four frames, the last two quick (under 120 ms), or two frames after 1.5 s on a slow device, `arm` adds `.done`. The worker's exit starts: the glyphs thin out and lift towards the viewer, and the sky dims a little. This exit runs on its own clock, which moves only while the page answers a 100 ms heartbeat.
3. After 0.5 s, `#loader` fades over 2 s while the camera glides into its own shot over 4.1 s. The glide starts softly and settles slowly (smoothstep of time to the power 0.75). Each world frame moves this on by its own time, but never more than 0.1 s and never slower than half speed. The HUD fades in after (`body.world-in`). `#loader` is removed when the fade ends, with a 30 s fallback.
4. Reduced motion: no camera move and no exit motion. The loader is a still frame that redraws only when progress changes, and it fades in 0.6 s.

On a real device step 2 takes a few tens of milliseconds. In SwiftShader the
world's frames take seconds each, so the glyphs' exit barely moves, and the
fade (stepped at half speed or better) runs over 10 s on Runemere and 48 s on
the main site's desktop; see the transition sheets. It is a cross-fade with the
camera moving in every case, never a cut.

## Against the reference

The reference clip was used for technique and mood only. Its frames are not
in this repo, and its tower and braid are not reproduced: the places here are
the site's own models.

What now matches: places that fill the frame as solid, lit walls of small
glyphs, with readable silhouettes and form; glyphs chosen by brightness; gold
and lanterns that bloom; lanterns in the foreground; a sculpted book with
text on its pages; a chain of eight places instead of one.

Gaps that remain:
- The reference's tower is denser still and has richer colour (green ivy, purple roof, a gold braid). Ours are mostly gold, with blue for the Tinker's coat and the ronin's armour.
- Wide places (Hearthstead, the Moonring, the fire pit, the boat) still fill a phone's width, not its height: a portrait frame can only show them as a band across the middle without cropping them. They now fill about 80% of the width, seen from a little higher.
- The page text is ordered lines now, but under a place it is dim and small by design, so on a phone it reads as faint rows rather than text.
- In SwiftShader the loader still pauses for about 0.5-1 s at a time while the page warms the world up, and for several seconds while the world draws its first full frames. On a real GPU each of those steps takes milliseconds, but this could not be measured here.

## Files here

- `stages-desktop-runemere.jpg`, `stages-phone-runemere.jpg`: cloud, gathering, shut book, opening, a place rising, the place, the next place.
- `scenes-runemere-desktop.jpg`, `scenes-runemere-phone.jpg`, `scenes-valley-desktop.jpg`, `scenes-valley-phone.jpg`: each place in the pool as the loader shows it.
- `scene-packs-baked.jpg`: the baked packs, front and three-quarter views.
- `reduced-motion-runemere-desk.jpg`: the still frame for reduced motion.
- `fix1-wide-places-phone.jpg`, `fix2-bell-isle.jpg`, `fix3-reduced-motion.jpg`, `fix4-pages-desktop.jpg`: before and after for the second pass (wide places on a phone, Bell Isle, the page under a place in reduced motion, the page text on a desktop). "Before" is `18e547f`.
- `transition-runemere-desk.jpg`, `transition-runemere-phone.jpg`, `transition-main-desk.jpg`, `transition-main-phone.jpg`: the handoff into the world, from a real load in SwiftShader (frames evenly spaced from `.done` to removal).
- `measurements.jsonl`: the numbers above, appended after the first pass's.
