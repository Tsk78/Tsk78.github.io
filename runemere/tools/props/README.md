# Small props (plan 4.9)

The shared prop library for Runemere: lanterns, signs, fences, containers, a cart,
a well, field and yard props, standing stones, rocks, trees, bushes and reeds.
The output is in `runemere/models/props/`:

| File | What |
|---|---|
| `props_timber.glb` | wood, iron, cloth and paper props (lanterns, signs, fences, barrel, crates, cart, bench, well, hay, pell post, banner, bunting, boat) |
| `props_stone.glb` | standing stones, cairn, rune markers, flagstones, 6 rocks, fire pit |
| `props_foliage.glb` | gnarled, maple, pine and birch trees (each with a `_lod1`), 2 bushes, reeds, pampas, stump |
| `props.json` | one entry per prop, for scattering |

Each kit is **one material with one 1024² atlas** (colour, tangent normal,
emission, occlusion), so a whole kit draws with one material. Foliage uses
alpha test (0.5, double sided); its atlas has the painted leaf tiles in the top half.

## Using it

- Every prop is a named node at the origin (`entry.node`), with its mesh parts and
  anchors as children. Load the three kits once and clone or instance from them:
  `kits[entry.file].getObjectByName(entry.node).clone()`.
- Y up, metres. The origin is the base centre, or the hang point for props with
  `"hanging": true` (lanterns, bunting).
- `parts[]` lists the mesh nodes. Parts with `"pivot": true` are separate nodes
  placed at their pivot so they can move: `lantern_post.lamp` (swing),
  `sign_hanging.board` (swing), `banner_pole.cloth` (wind), `well.bucket` (lower it).
- `anchors[]` are empty nodes, also listed with their position in prop space:
  `light` (colour, intensity, range for a point light or a fake glow), `text`
  (blank board faces: centre, `normal`, `right` = reading direction, `width`,
  `height`), `hang`, `seat`, `joint` (fence chaining), `interact`, `target`,
  `load`, `top`, `end`, `fx`, `waterline`.
- `colliders[]`: `box` (`size`, `center`) or `cylinder` (`radius`, `height`,
  `center`), in prop space. Empty for walk-through props (foliage, flagstones, lanterns).
- `glyph` lists the plan's glyph materials on the prop. Each vertex also carries
  the class in a `_GLYPH` float attribute (ids in `props.json` `glyph_ids`:
  0 dressed stone, 1 rough rock, 2 timber, 3 thatch, 4 foliage, 5 bark, 6 grass,
  7 water, 8 metal, 9 cloth, 10 rune, 11 glow), so one kit material can still
  pick a ramp per surface.
- Emission (lantern paper and glass, rune strokes, embers) is in the atlas. Because
  a kit shares one material, light lanterns one at a time with a per-instance
  uniform or a cloned material; the plan's rule is dark until the landmark is read.
- `tris`, `bounds`, `footprint` (width, depth, radius), `scale` (suggested random
  range), `uses` and `notes` help the scatterer. `lod_of` marks the tree LOD1 nodes
  (35 % bark, half the leaf cards). LOD2 (impostor) is left to the engine.

## Rebuilding

Blender 5.x as a Python module (`bpy`), ImageMagick `montage`, Node with Playwright.

```sh
python3 fetch_assets.py assets                # Poly Haven CC0 sources (1k) + a dusk HDRI
export PROPS_ASSETS=$PWD/assets
python build_props.py -- work/props.blend final   # high scene: procedural models + scans
python bake_props.py -- work/props.blend ../../models/props 1024   # lows, atlases, glbs, props.json
python render_sheet.py -- ../../models/props sheets 24 360        # Cycles contact sheet
```

For the glyph-look sheet, serve `viewer/` with `js/` and `vendor/` linked to a
site checkout whose `js/ascii.js` exports `surfaceGlyphs`, and `props/` linked
to the models folder, then `node glyph_sheet.js sheets 8795`.

- `build_props.py`: every prop is a function. Procedural parts are modelled near
  their final tri count; scan parts are flagged `dec` (decimated to the prop's
  budget) or baked onto a clean shell (`proxy` low, `hionly` scan) when decimation
  would break them (barrel, bucket). Stones reuse the Waystone weathering.
- `bake_props.py`: one smart-UV pack per kit, then per part a selected-to-active
  bake from that prop's high parts (colour, normal with a bevel shader for soft
  arrises, emission, AO).

## Credits

Poly Haven (CC0): wine_barrel_01, wooden_crate_01, wooden_bucket_01,
wooden_lantern_01, rock_moss_set_01, rock_moss_set_02, stone_fire_pit; textures
weathered_planks, brown_planks_05, pine_bark, rusty_metal_02, thatch_roof_angled, rock_face, lichen_rock;
HDRI aarfontein_dusk (renders only). Everything else is procedural.
