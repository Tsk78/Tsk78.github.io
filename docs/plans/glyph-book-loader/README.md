# Glyph book loader

The loading screen for both worlds (`/?loader=swarm`, `/runemere/`). A cloud
of glyphs gathers into a leather book with a rune-circle emblem. The book
stands, opens, and one place after another rises from its pages in glyphs.
Paper lanterns rise the whole time and their number follows the load. When
the world is ready the glyphs lift apart, and the loader fades over the
world while the camera glides in. The old loader is still at `?loader=v4`.

## Where things are

| file | what |
|---|---|
| `js/loader.js` | Bootstrap (about 9 KB). Builds the glyph atlas, starts `js/loader-book.js` in a Web Worker on an OffscreenCanvas, and passes on `__loadP`, `__loadMsg`, `.done` and a heartbeat. Falls back to drawing on the page. Chooses `?loader=v4` or `?loader=classic`. |
| `js/loader-book.js` | The renderer (41 KB, 14 KB gzipped). Raw WebGL1 point sprites; all motion is in the vertex shader. It keeps its own clock. |
| `js/reveal.js` | The world's ease-in: fades `#loader` and moves the camera, both stepped by the world's own frames. |
| `assets/loader/{runemere,valley}-{lo,hi}.bin` | Baked scene packs. 4000 points per place (lo) plus 5000 more (hi), 10-10-10 bit positions and one byte of class and brightness. |
| `tools/glyph-book/bake.mjs`, `bake.html` | `node tools/glyph-book/bake.mjs`: samples the real GLBs in headless Chromium and writes the packs. |
| `tools/glyph-book/preview.html` | Views a pack (`?w=runemere` or `?w=valley`). See `scene-packs-baked.jpg`. |

Test flags: `?loaderworker=0` (draw on the page), `?bookspeed=N`, `?bookscene=ID`.

## The places

Each visit draws the pool in a new order and avoids opening on last visit's
first place. Each place takes about 2.8 s to rise and holds about 5 s. It then
breaks into embers as the next one rises, with the page turning.

- Runemere: the Waystone, Hearthstead (its mill wheel turns), Beacon Keep, the Moonring, the Koi Bridge, the Chronicle Tower, a lantern boat, a blossom tree (its petals fall).
- Valley: the Waystone Arch, the sword in the stone, a wayside lantern, the Koi Bridge, a lantern boat, the knight (posed from its idle clip), a blossom tree.

Bell Isle and the fort were left out: the bell hangs under its island, and the fort reads as flat.

## Payload and point counts

| | desktop | phone |
|---|---|---|
| scene packs | Runemere 361 KB (lo + hi), valley 316 KB | Runemere 161 KB, valley 141 KB (lo only) |
| code | `loader.js` 9 KB plus `loader-book.js` 41 KB (14 KB gzipped) | same |
| book, mound, lanterns, dust | 26000 + 4500 + 18×120 + 2500 | 18000 (10000 on low-end) + 2000 + 10×70 + 900 |
| one place | 9000, drawn twice with jitter (once when frames run slow) | 4000, drawn once |
| point draws per frame, all passes | about 132k, about 123k when slow | about 47k |

Within 1 s the loader shows the glyph cloud. It needs only the atlas, which
is drawn on the page. The first place is needed about 6 s in, and the lo
pack loads well before that.

## Smoothness: before and after (SwiftShader, so relative only)

Headless Chromium with SwiftShader: the GPU is the CPU, and the page and the
loader share it. The absolute numbers are far worse than on any real device.
Only the change between the two runs means anything. Each config was run
once on the same machine, and runs vary a lot from one to the next (see below).
The raw numbers are in `measurements.jsonl`.

"Loader frames" are the frames the loading screen drew before `.done`. Before,
that was the page's own requestAnimationFrame. After, it is the worker's.

| run | longest loader gap, before → after | loader gaps > 400 ms | loader frames | `.done` at (s) |
|---|---|---|---|---|
| main desktop | 12.6 s → **0.32 s** | 9 → 0 | 171 → 643 | 49 → 45 |
| main phone | 8.5 s → **1.7 s** | 10 → 19 | 161 → 673 | 42 → 61 |
| Runemere desktop | 11.0 s → **3.3 s** | 12 → 38 | 122 → 278 | 52 → 58 |
| Runemere phone | 10.7 s → **3.1 s** | 11 → 35 | 124 → 231 | 47 → 53 |

- The multi-second freezes are gone. Before, the loader stopped for 8-13 s while the page compiled shaders and uploaded textures. Now the longest stop is 0.3-3.3 s. There are more short stops, because the worker keeps drawing, about 1 s at a time, while the page's warm-up holds the shared GPU. This is the part SwiftShader exaggerates: on a real GPU each of those steps takes milliseconds.
- When frames run slow, the loader steps down. It draws each place once instead of twice, then holds a steady 20 fps (30 on phones). It never jumps forward, because its clock moves at most 1/20 s per frame.
- Load time is mostly unchanged. On SwiftShader the worker competes for the same CPU, and the main desktop run varied from 45 s to 102 s across four runs. The phone runs and Runemere are 4-19 s slower here. A real GPU should not pay this.
- The page warm-up (`js/warmup.js`) now runs in 6 ms slices. After each texture, compile chunk and draw part, it waits for the GPU to drain (a fence), so it doesn't queue seconds of work in front of the loader.
- At the load cap, the main site no longer compiles the whole scene in one go after the reveal. It warms what is placed (paced, up to 20 s) before lifting the loader.

## The handoff

1. The page adds `.done` to `#loader`, as before. The worker's exit starts: the glyphs thin out and lift towards the viewer, and the sky dims a little. This exit runs on its own clock, which moves only while the page answers a 100 ms heartbeat. If the page stalls, the loader waits with it instead of finishing into an empty sky.
2. `reveal.start(#loader)` in `js/main.js` and `runemere/js/main.js` makes the world's frames drive the cross-fade. After 0.6 s, `#loader` fades over 1.6 s while the camera eases in from 2.4 units back and a little higher (cubic ease-out, 2.9 s). The HUD fades in after (`body.world-in` in the CSS). Each world frame moves this on by its own time, but never more than 0.2 s and never slower than half speed. Slow first frames stretch the fade instead of cutting it. `#loader` is removed when the fade ends, with a 20 s fallback.
3. Reduced motion: no camera move and no exit motion. The loader is a still frame that redraws only when progress changes, and it fades in 0.6 s.

`transition-runemere-phone.jpg` and `transition-runemere-desk.jpg` show the
cross-fade from the real load: the glyph book fades as the Waystone arch
comes in, closer each frame. On the main site under SwiftShader the world
draws one frame every 3-4 s at the start. The fade then has only one or two
frames, and the desktop run takes over a minute to draw its first frames
after `.done`. The same was true before this change (`removedAt` in
`measurements.jsonl`), and it comes from the world's own first-frame cost,
not the loader.

## Against the reference

The reference clip was used for technique and mood only. Its frames are not
in this repo, and its tower and braid are not reproduced: the places here are
the site's own models.

What matches: tiny glyph points with no meshes, gold on deep violet, a glyph
cloud that becomes a book with an emblem, the book opening, a scene rising
from the pages, warm lanterns rising, soft glow, a slow camera drift with
parallax, and a fade out. The reference has one scene; this has a chain of
seven or eight.

Gaps that remain:
- Density. The reference's tower is a solid wall of glyphs. Here a place is 9000 points (4000 on phones), so the larger ones (Hearthstead, the keep) read as speckled.
- Size. The reference's scene fills the frame. These sit on the open book at roughly half the frame height.
- Bloom. The glow is extra sprites drawn additively, not a blurred bloom pass, so the gold is less lush.
- The book's cover and page edges are thinner and less sculpted than the reference's.
- The main site's first world frames are slow on SwiftShader, so the cross-fade can't be shown there in these tests.

## Files here

- `stages-desktop-runemere.jpg`, `stages-phone-runemere.jpg`: cloud, shut book, opening, the first place, lanterns, the change between places, a later place, the exit.
- `scenes-runemere-desktop.jpg`, `scenes-valley-desktop.jpg`, `scenes-valley-phone.jpg`: each place in the pool as the loader shows it.
- `scene-packs-baked.jpg`: the baked packs, front and three-quarter views.
- `reduced-motion-runemere-desk.jpg`: the still frame for reduced motion.
- `transition-runemere-*.jpg`: the handoff into the world, from the real load.
- `measurements.jsonl`: the numbers in the table above.
