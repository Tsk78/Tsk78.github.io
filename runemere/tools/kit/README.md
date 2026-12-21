# Landmark kit

Shared scripts for the scripted Blender landmarks (`../hearthstead`, `../koi_bridge`).
Blender is used as a Python module (`bpy`, tested with 5.3) plus numpy.

| Script | What it does |
| --- | --- |
| `common.py` | Part kit. Each part is a closed low-poly mesh in its own frame with per-face UVs in metres, plus a high twin (voxel remesh, displaced by the Poly Haven height map through the same projection, then weathered with numpy noise). Also materials, atlas packing, scene helpers. |
| `bake.py` | Joins the highs, bakes normal, colour, emission and AO selected-to-active onto the joined lows, keeps one material per glyph group (all on the same maps), splits animated nodes (the mill wheel), exports the `.glb` and writes the landmark manifest `.json`. |
| `render.py` | Cycles renders of a built `.blend` (`clay` = 1 for clay). |
| `fetch.py` | Downloads Poly Haven CC0 texture sets (`Diffuse`, `nor_gl`, `Rough`, `Displacement`, ...). |
| `glyph_view.html`, `shot.js` | The baked `.glb` through the site's glyph shader (`surfaceGlyphs` in `/js/ascii.js`), and a headless screenshot of it. |
| `sheet.py` | Contact sheet of renders. |
| `compact_json.py` | Rewrites a manifest with short arrays on one line. |

UVs: low parts are projected per face in their own frame and packed without
rotation, so `v` runs along the grain of every beam, plank and curved rail, down
the slope on thatch, and upright on walls. The site's glyph shader follows UVs,
so its strokes follow the material. All lows share one texel density (the
shader measures metres per UV unit per mesh).

## Rebuild

```sh
python3 fetch.py assets thatch_roof_angled stacked_stone_wall worn_mossy_plasterwall \
  medieval_wood weathered_planks rough_wood rusty_metal_02 wood_peeling_paint_weathered
# plus assets/dusk.hdr (Poly Haven 'aarfontein_dusk', 2K) for the hero renders, and
# optionally assets/scans/*.glb ground cover (Poly Haven grass_medium_01, fern_02,
# nettle_plant, rock_moss_set_01, boulder_01, shrub_01/02/04, dandelion_01, wooden_barrels_01)
BPY=path/to/bpyenv/bin/python
$BPY ../hearthstead/hearthstead.py out/hs.blend final      # 'draft' = coarser voxels
$BPY bake.py out/hs.blend out/hs hearthstead 2048 32 2.5   # texsize, AO samples, AO distance
$BPY ../koi_bridge/koi_bridge.py out/kb.blend final
$BPY bake.py out/kb.blend out/kb koi_bridge 2048 32 1.5
$BPY render.py out/hs.blend out/renders 32 1280 720 0 cam_hero,cam_wheel,cam_door
```

`RUNEMERE_VOXMUL` scales every remesh voxel (final default 1.4; Hearthstead was
built at 1.6 to stay under ~3 GB). `BAKE_ONLY=color` re-bakes one pass and
reuses the others from `outdir`. `.blend` files, `assets/` and `out/` are not
committed.
