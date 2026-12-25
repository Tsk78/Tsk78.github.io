# Runemere: a fuller landscape

The complaint: the valley comes out sparse and empty. At night you see the
hero, the glowing river, hillsides of the same dark ground under the same
dashes, grass only near the front, a black ridge, one far tower and the
stars. Nothing sits between the near and the far.

Why it happens:
- No trees, rocks or small structures anywhere. The only props are the
  landmarks.
- The grass is a tile that follows the reader and stops about 40 m out.
- The night fog is near black, so every hill fades to the same black.
- The sky meets the ridge with no change in value, so the ridge has no edge.

The fix: ten ideas from ten fields. Each one has its own module in
`runemere/js/scenery/` (the sky ideas edit `runemere/js/sky.js`). Turn them
all off with `?scenery=0`, or some with `?no=ranges,groves,stones,contours,lanterns,mist,tufts`.
Every prop is placed through `scenery/place.js`, which keeps paths (plus a
margin), water, landmark footprints and triggers, Guild Row's plots and the
sightlines in `geo.js` clear.

## The ten ideas

### 1. Chinese shan-shui painting: the three distances
- **Principle:** shan-shui builds depth from stacked mountain planes. Each
  plane further back is paler and simpler.
- **Change:** three far ranges ring the valley behind the fells, 640, 800
  and 960 m from the centre. The near range is darkest. The far one is
  close to the horizon sky. Each foot sinks into haze. A faint moonlit
  hairline runs along each crest, and a few dots on the near range read as
  far woods.
- **Cost:** one merged mesh of about 1,700 triangles and 1 draw call. It
  is left out of the mask pass, so the composite draws no outline strokes on
  it. It draws before the sky dome, which then skips those pixels by depth,
  so the fill cost is about even.
- **File:** `scenery/ranges.js`.

### 2. Landscape photography: aerial perspective
- **Principle:** air between you and a far hill lifts its value and cools
  its hue. That is how a photograph shows depth at dusk.
- **Change:** the night fog sat almost on black (`0x0a0b12`). It now sits
  one step up, toward the haze blue (`0x121620`, and similar at the other
  key times). Each ridge further off reads a little paler, so the hills
  separate instead of merging into one black.
- **Cost:** none. It is four colours in `sky.js`.

### 3. Ukiyo-e printmaking: bokashi
- **Principle:** woodblock printers wipe the block to grade a band of
  colour along the horizon. It gives the land a light edge to stand against.
- **Change:** the sky dome gets a soft lifted band just above the horizon.
  It is cool and a little brighter toward the moon, and warms toward the
  sun at dawn. Ridges, ranges and the keep now read as silhouettes.
- **Cost:** a few shader instructions in the sky dome. No draw calls.

### 4. Ecology: clumped distribution and the woodland edge
- **Principle:** real trees grow in groves, with clearings between them.
  Each grove thins at its edge into smaller saplings (the ecotone).
  Conifers hold dry high ground. Broadleaf trees take the low, wet ground.
- **Change:** about 1,700 trees on desktop and 650 on phones, in groves.
  Grove centres follow a slow noise field. The fells and steeper slopes
  carry more groves, and the valley floor keeps its meadows. Trees shrink
  toward each grove's edge. Broadleaf crowns grow by the water. Tall props
  stay off the sightlines.
- **Cost:** two InstancedMeshes (conifer and broadleaf) with the world's
  surface glyphs, so 4 draw calls. About 70k triangles on desktop. They
  receive shadows but cast none.
- **File:** `scenery/groves.js`.

### 5. Romantic landscape painting: repoussoir
- **Principle:** a dark shape near the edge of the frame, in the
  foreground, pushes the eye past it into the picture.
- **Change:** at each stop, one or two large, extra-dark trees stand ahead
  of the stand point and 8 to 16 m to the side. The landmark is seen past
  them. They are never on the line between the reader and the landmark.
- **Cost:** a dozen more instances in the groves meshes. No extra draws.
- **File:** `scenery/groves.js` (`framing`).

### 6. Japanese garden design: stones in odd-numbered groups
- **Principle:** stones are set in threes or fives. One main stone is
  followed by one at about 0.6 of its size and one at about 0.35, in an
  uneven triangle, sunk a third into the ground.
- **Change:** about 140 groups on desktop and 55 on phones, in meadows,
  on shoulders and densest at the shore. They give open ground a scale
  the eye can measure distance by.
- **Cost:** one InstancedMesh with stone glyphs: 2 draw calls.
- **File:** `scenery/stones.js`.

### 7. Cartography: contour lines
- **Principle:** a map shows landform with contours. Their spacing tells
  you the steepness. Every fifth line is an index line, drawn stronger.
- **Change:** the ground gets a faint contour every 4 m of height and an
  index line every 20 m. The lines only lift the light under the surface
  glyphs, so they show as threads of brighter glyphs that follow spurs and
  hollows. They fade out before they would crowd or alias.
- **Cost:** a few shader instructions on the ground. No draw calls.
- **File:** `scenery/ground.js`.

### 8. Stage lighting: practicals and pools of light
- **Principle:** a practical is a light source you can see in the shot.
  A pool of light on the floor tells the audience where to look and how
  big the space is. A line of them is the cinematographer's leading line.
- **Change:** small stone lanterns stand by every path, about one every
  32 m, on alternating sides. At night each one glows amber, blooms a
  little, and lays a soft pool on the ground. The roads read as lines of
  light leading to the stops. There are no real lights: the pools are baked
  into one small texture that the ground reads.
- **Cost:** one InstancedMesh (2 draw calls), one instanced glow draw, and
  one texture read per ground pixel.
- **File:** `scenery/lanterns.js`, `scenery/ground.js`.

### 9. Cinema: atmosphere in depth
- **Principle:** on set, haze veils each plane further back. Shan-shui
  painters leave the same thing as empty bands of mist between hills.
- **Change:** long, low banks of mist lie over the Mere, along the river
  valleys and in the hollows of the fells, with a broad belt across the
  feet of the far slopes. Each bank is a soft veil printed with drifting
  `~ - =` glyphs, faded where it meets the ground, and thin near the
  camera.
- **Cost:** one instanced draw in the glyph-effects layer. Desktop only,
  because wide transparent quads cost fill rate that phones need.
- **File:** `scenery/mist.js`.

### 10. Game environment art: detail hand-off between levels of detail
- **Principle:** when a detail layer ends at a set distance, a cheaper
  layer must take over just where it fades. Otherwise the ground goes
  bare in a ring.
- **Change:** a sparse layer of larger tufts (`v Y ^ !` glyphs) covers
  every meadow of the valley. It fades in exactly where the grass tile
  fades out, and thins with the fog. About 7 % are wildflowers, blossom
  pink by day.
- **Cost:** one instanced draw, 14k tufts on desktop and 4k on phones.
  Placement reads the grass's own density field.
- **File:** `scenery/tufts.js`.

## Rules kept

- **Phones:** fewer trees, stones and tufts, and no mist banks. No
  `backdrop-filter`.
- **Look:** palette colours from `js/palette.js` only. Solid props carry
  the same surface glyphs as the landmarks.
- **Geometry:** everything is instanced or merged.
- **Files left alone:** `camera.js`, `story/rm.js`, `landmarks.js`,
  `content.json`, and the terrain's height code.

## Results

### Cost

These numbers come from Playwright's headless Chromium on SwiftShader. That
is a software renderer, so frame times are much slower than any real GPU and
swing with machine load. The draw-call and triangle counts are exact. The
frame times are a rough guide only.

The cleanest comparison is the same build loaded with `?scenery=0` and then
with the scenery on, one page after another, with nothing else running.
View: `?cam=K1&t=0.4`. Draw calls are counted over the whole frame (every
pass), as the median of 12 frames.

| | draw calls | triangles | frame (SwiftShader) |
|---|---|---|---|
| Desktop 1280x720, off | 355-358 | 507k | 2,464-2,673 ms |
| Desktop 1280x720, on | 367 (+9 to +12) | 786k (+279k) | 2,971-3,079 ms (+11 to +24 %) |
| Phone 390x844, off | 198 | 253k | 585-664 ms |
| Phone 390x844, on | 209 (+11) | 361k (+108k) | 604-759 ms (+3 to +14 %, about +9 % on average) |

Notes on the table:
- The desktop +24 % was measured before the stones dropped to 20 faces. The
  +11 % run is the final build.
- Most of the added triangles are the trees and stones. They are drawn
  twice, once in the colour pass and once in the glyph mask pass.
- Before and after at the other spots (draw calls, final build):
  - Desktop: K4 169 to 182; K6 161 to 174; lakeshore 180 to 193.
  - Phone: K4 140 to 151; K6 138 to 149; lakeshore 159 to 171.

What the scenery puts in the valley:
- Desktop: 1,704 trees, 487 stones, 21 lanterns, 46 mist banks, 14,000 tufts.
- Phone: 662 trees, 191 stones, 21 lanterns, no mist, 4,000 tufts.
- Building it all at boot takes 100 to 350 ms in SwiftShader.

No page errors in any run.

### Screenshots

Every image is in `runemere-landscape/`, named `<device>-<view>-<before|after>.jpg`.

| view | what it shows |
|---|---|
| `k1-night`, `k1-day` | camera key K1: from the arch across the Mere |
| `k4-night`, `k4-day` | camera key K4: the Koi Bridge view of the falls cliff |
| `k6-night` | camera key K6: the Moonring knoll toward the keep |
| `shore-night`, `shore-day` | the reader on the lakeshore path at plan (190, 84), facing the keep |

Each view was taken at desktop 1280x720 and at phone 390x844. Night is
`t=0.4` and day is `t=1`.

What changed, view by view:
- **K1 by day:** the three far ranges stand behind the north fells, stepping
  paler with distance. Groves and stone groups sit on the meadow.
- **K1 at night:** the lantern pools and mist over the Mere show.
- **K4:** contour lines run across the falls cliff.
- **K6:** the knoll shows its contour rings and a lantern pool.
- **Lakeshore:** the path lanterns make a line of light toward the keep.

### Swaps and limits

- No idea was dropped or swapped.
- The mist banks are desktop only (idea 9). This is the phone rule, not a
  swap.
- The props read terrain heights through `terrain.heightPlan` when the page
  boots. Any height edits in `terrain.js` (such as landmark pads) are picked
  up on the next load.
- Props do not collide with the reader. The trees keep 3.5 m off paths and
  stay off sightlines, so the walk never meets them.
