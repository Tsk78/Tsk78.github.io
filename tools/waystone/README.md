# Waystone Arch

`assets/waystone/waystone.glb` is the rune-carved stone arch east of the first
stretch of road (placed by `js/waystone.js`). It is sculpted by script in
Blender at about 1.8 million triangles, then baked down to one ~1.8k-triangle
mesh with one material (2K colour, normal, emission and AO maps).

The lintel reads, in Elder Futhark:

| Line | Text | Runes |
| --- | --- | --- |
| top, 0.5 m letters | SURAJ KUMAR | s u r a j : k u m a r |
| bottom, 0.25 m | CS & DESIGN · SUTD | k s : a n d : d e s i g n ⁘ s u t d |

Elder Futhark has no C, so C is written k, and `&` is spelled out. Only the
letters glow (`runes_glow.png`); the border band is carved but unlit.

## Rebuild

Needs Blender's Python module (`bpy`, tested with 5.3) in a venv and Pillow
for `runes.py`; the final build wants a few GB of RAM. Run from this folder.

```sh
python3 -m venv bpyenv && bpyenv/bin/pip install bpy pillow
python3 fetch_assets.py                         # ~46 MB of CC0 sources into ./assets
bpyenv/bin/python runes.py assets/runes.png assets/runes_glow.png
bpyenv/bin/python build.py out/arch_final.blend final        # ~5 min on 4 cores; 'draft' is faster
bpyenv/bin/python render.py out/arch_final.blend out/renders 64 1200 675 0 cam_hero,cam_inscription,cam_runes,cam_back
bpyenv/bin/python bake.py out/arch_final.blend out/bake 2048  # ~8 min, most of it AO
cp out/bake/waystone.glb ../../assets/waystone/waystone.glb
```

`render.py`'s sixth argument `1` renders clay instead of materials. Cameras in
the scene: `cam_hero`, `cam_front`, `cam_inscription`, `cam_runes`, `cam_back`.

Paths can be overridden with `WAYSTONE_ASSETS` (sources) and `WAYSTONE_SCANS`
(ground-cover models; the scatter is skipped if they are missing). `assets/`,
`out/` and `.blend` files are not committed.

| Script | What it does |
| --- | --- |
| `fetch_assets.py` | Downloads the sources from `api.polyhaven.com/files/<id>` / `dl.polyhaven.org` |
| `runes.py` | Draws the inscription as a carving height map (letters + border) and a glow mask (letters only), 512 px/m |
| `build.py` | Piers, lintel, plinths, weathering, carved runes, broken corner, flagstone road, ground cover, lantern, materials, lights, cameras |
| `render.py` | Cycles stills from the built scene |
| `bake.py` | Decimates the arch to ~1.8k triangles, unwraps, bakes normal / colour / emission / AO and exports `waystone.glb` |
| `siteshot.js` | Playwright screenshot of the real site (`node siteshot.js out.png "?cam=..." 1280 720`, serve the repo on port 8777 first) |

Only the piers, lintel and plinths go into the web mesh; the road, fallen
stones, lantern and grass exist only in the offline renders.

## Sources (all CC0, Poly Haven)

- Textures: `rock_face` (stone), `lichen_rock` (lichen pattern; recoloured grey-green in the material), `rocky_trail` (ground)
- HDRI: `aarfontein_dusk`
- Model: `Lantern_01`
- Ground cover: `grass_medium_01`, `fern_02`, `nettle_plant`, `rock_moss_set_01`
