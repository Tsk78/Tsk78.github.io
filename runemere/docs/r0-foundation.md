# r0 foundation: notes

What the world foundation does, and the choices behind it. The contracts
for the other sessions are in `../README.md`.

## Terrain
- One height function (`js/terrain.js`, data in `js/geo.js`), ported from the
  plan's `tools/make_map.py`: base 5 m, the north ridge with the falls notch,
  gaussian hills (fells, the Waystone rise, the Moonring knoll, the Beacon
  headland, the tower shelf, the plunge-pool bowl), river troughs plus a narrow
  channel for each river's water, the Mere's basin (rings to -9 m), the isle.
- Paths are cut in by pulling the ground across each path toward its
  centre-line height; they never dip below 0.6 m. The ground mesh is a
  rectilinear grid: 2 m (3 m on phones) over the valley, 12 m in the skirt,
  where the land climbs into fells so no edge shows.
- A 1 m height field backs every query (height, path, water, normals), and a
  2 m half-float texture (height, grass density) feeds the grass shader.
- Tune it: edit `js/geo.js` and open `tools/heightmap.html` for a top-down
  preview with contours, water and paths (it can download a heightmap PNG).
- The Waystone rise is 6.5 m (plan: 6) so the crest hides the Mere from the
  approach; the lake shows once the reader is through the arch.

## Look
- Solid surfaces, the ground included, print glyphs with `surfaceGlyphs()`
  from `../js/ascii.js`; the ground has no UVs on purpose, so glyphs pick
  the plane each face points along (upright on cliffs).
- Water, grass and the sky draw their own glyphs from Runemere's atlas
  (`js/glyphs.js`: digits, Elder Futhark runes drawn as strokes, stroke and
  mark glyphs) and tell the composite to leave them as they are.
  - the Mere: black with sparse teal digits, brighter in the shallows and on
    the moon's road, the odd rune at the glow peaks;
  - rivers: dense teal digits flowing downstream and counting up;
  - the falls: white-blue digits racing down;
  - cells double in size with distance (geometric mean of the two screen
    directions, so grazing angles don't smear).
- Grass is drawn after the composite (no outline strokes from blades),
  depth-tested by hand against the scene.
- Post: the AsciiPass composite, `MistPass` (low, from the lake level),
  bloom (threshold 1.0: only emitters), vignette 0.35 and grain 0.04.
- Time of day keys (sky, fog, ambient, moon / sun) are in `js/sky.js`.
  Default t = 0 (blue hour); each landmark read moves t by 0.2.

## Reader and camera
- The reader is the current site's knight rig (`../assets/knight/knight.glb`)
  with its own idle / walk / run clips, a light-weight controller here (not
  `js/knight.js`, which is tied to the old world's map).
- Click or tap the ground to walk; click near a landmark to walk to it;
  WASD / arrows walk relative to the camera, Shift runs; drag or Q / E turn
  the camera, the wheel zooms; 1-6 travel to the stops; N / B next and
  previous stop; Enter reads the landmark you stand at; Esc closes; P plain.
- Camera keys K0-K7 from the plan: heights are metres above the ground
  there, look-at heights absolute. `C` cycles them (debug).

## Loading
- First frame needs no downloads (terrain, water and sky are generated);
  the knight and the Waystone (zone 0) are preloaded in the head, other
  models load on idle from `models/index.json`.
- The intro is the loader: the K0 crane runs while zone 0 arrives.

## Known gaps
- No navmesh: click-to-move walks straight and stops at obstacles.
- The two optional modules (`js/story/index.js`, `js/life/index.js`) show a
  404 in the console until r6 / r7 land.
- Far impostor mountain rings (plan §7.1) are not built; the skirt's fells
  stand in for them.
