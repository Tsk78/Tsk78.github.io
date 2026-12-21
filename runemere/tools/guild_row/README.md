# Guild Row (stop C): tools

Builds the eight workshops of Guild Row (plan §3.3, §4.3, §7.2) in Blender, bakes them
into one shared atlas and writes `runemere/models/guild_row.glb` and `guild_row.json`.

## What ships

`guild_row.glb` (desktop, 2K atlas) and `guild_row.mobile.glb` (1K atlas), both described
by `guild_row.json`.

One glb for the whole row, not one per hall. Guild Row loads as one piece in zone Z1
(§8.5), and the halls are built from a shared kit: one shell, three upper-floor framing
patterns, four roof shapes in four roof materials, a door, lantern, seal and sign
bracket. Kit modules share UVs, so they are baked once into one atlas and the texture is
fetched once. Splitting into eight glbs would ship that atlas eight times.

```
guild_row                      crescent centre, plan (178, 230), z 5
  guild_P1 … guild_P8          hall group, already placed on its plot and turned to the street
    guild_P1_body              static hall: one mesh, one material (one draw call)
    guild_P1_sign              pivot on the sign's bar → guild_P1_sign_mesh
    guild_P1_<moving part>     press_platen, hammer, quill, globe, orrery, clock_hour,
                               clock_minute, loom_beater, loom_shuttle → <name>_mesh
    guild_P1_anchor_<name>     empties: interact, door, sign, seal, loop, lamp, camera, camera_target
  guild_street                 cobbled crescent ribbon (tiling 512 px cobbles)
  guild_bunting                pennant strings between neighbouring halls
```

`guild_row.json` lists each hall: plot, project id (from `js/projects.js`), workshop theme,
`origin` (plan metres) and `origin_three`, `yaw`, `footprint`, `colliders`, `anchors`,
`moving_parts`, `glyph` and `tris`. Hall-local values are glTF / three.js metres:
+x to the right as you face the shop, +y up, +z out of the shop front.

Runtime notes:
- Every hall uses material `guild_atlas`. Clone it per hall group, so each hall can light
  on its own: `emissiveIntensity` 0 is dark and 1 is lit (the door lantern, forge coals,
  gilt emblem and seal all live in the emissive map).
- The glb uses `KHR_mesh_quantization`, which three.js's GLTFLoader reads without a
  decoder. Every mesh sits on a leaf node, so the quantization transform never moves a
  pivot or an anchor.

## Projects and workshops

| Plot | Project | Workshop | Framing | Roof | Moving parts |
|---|---|---|---|---|---|
| P1 | Keyglance | Printer's: screw press, type case, drying sheets, hoist | close studding | front gable, slate | press_platen, sign |
| P2 | Wi-Fi fall detection | Smithy: pentice, forge with coals, anvil, side stack | St Andrew's crosses | side gable + dormer, clay | hammer, sign |
| P3 | Mandai WildDex | Cartographer's: green awning, map table, globe, map rolls | lozenge | half-hipped thatch | quill, globe, sign |
| P4 | TELEBOT | Clockmaker's: clock on a jettied gable, orrery, gears | close studding | steep gable, shingles | clock_hour, clock_minute, orrery, sign |
| P5 | MyLifeOS | Weaver's: red awning, floor loom, bolts of cloth | St Andrew's crosses | front gable, clay | loom_beater, loom_shuttle, sign |
| P6–P8 | To let | boarded shutters, barred door, painted TO LET board, blank sign | varied | varied | sign |

Sign emblems (`emblems.py`): a keycap, Wi-Fi arcs over a pulse, a paw print, a paper
plane and a rising sun with a tick.

## Run

```
BPY=/path/to/python-with-bpy GUILD_ASSETS=assets GUILD_TEX=tex GUILD_SCANS=scans \
  sh make.sh work final 2048 48
```

- `fetch.py <dir> <ids…>` downloads the Poly Haven (CC0) texture sets the build uses:
  `white_rough_plaster rough_wood brown_planks_05 roof_slates_02 clay_roof_tiles_02
  thatch_roof_angled roof_tiles_14 rustic_stone_wall cobblestone_floor_08 rusty_metal_02
  fabric_pattern_07`, plus `rocky_trail` for the render ground. Also put a dusk HDRI
  (Poly Haven `aarfontein_dusk`) at `$GUILD_ASSETS/dusk.hdr`.
- `GUILD_SCANS` is optional: a folder of Poly Haven model glbs (grass, fern, nettle,
  shrub, barrels, crate). They dress the renders only and never ship.
- `emblems.py <dir>` draws the painted artwork: sign emblems, the clock face, the map,
  printed pages, woven cloth, the TO LET board and the seal.
- `build.py out.blend [draft|final]` builds low and high copies of every part.
- `bake.py in.blend outdir [texsize] [ao_samples]` makes the atlas UVs and bakes
  normal, colour and emission at texsize and AO at half size. It saves `guild_baked.blend`.
- `export.py guild_baked.blend outdir` writes the per-hall nodes, the glb and the manifest.
- `render.py file.blend outdir samples W H clay cams` renders Cycles stills
  (`cam_hero`, `cam_wide`, `cam_row`, `cam_P1` … `cam_P8`).
- `make.sh` then quantizes the glb (`KHR_mesh_quantization`, normals 8-bit), writes a
  mobile copy with the atlas at 1024 (`guild_row.mobile.glb`), and `finish.py` copies
  both into `$MODELS` and records their sizes in `guild_row.json`.
- `glyph_view.html` shows the glb through the site's glyph shader (`js/ascii.js`). Serve
  it from a folder that also holds `js/` and `vendor/` from the site, and `model/` with
  the glb and json. Query options: `?cam=hero|wide|P1…P8`, `?raw`, `?lit=all|none`.
  `shot.js out.png "?cam=hero" 1280 720` screenshots it with headless Chromium
  (playwright; set `VIEW_URL` to the page), and `sheet.py` makes a labelled contact sheet.

Run Blender with `nice`. Selected-to-active bake time grows with the number of selected
source objects, so `bake.py` joins all the high copies into one object first.
