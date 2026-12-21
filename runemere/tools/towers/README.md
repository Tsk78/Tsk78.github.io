# Tall landmarks: Chronicle Tower and Beacon Keep

Source scripts for `models/chronicle_tower.glb` (stop D, plan 3.5 / 4.5) and
`models/beacon_keep.glb` (stop F, plan 3.7 / 4.7), and their manifests.
They follow the Waystone Arch pipeline: a scripted high-detail model, baked onto
a clean low-poly game mesh.

Needs Blender 5.x as a Python module (`bpy`), Pillow and numpy.

```sh
python3 fetch_assets.py                       # CC0 textures, HDRI, ground cover; OFL font; runs gen_tex.py
BPY=/path/to/python-with-bpy sh pipeline.sh tower final 2048 32   # build, bake, shrink, manifest -> out/
BPY=... R3_VOX=1.35 sh pipeline.sh keep final 2048 32             # (coarser HIGH: the final keep needs ~3 GB otherwise)
cp out/chronicle_tower.glb out/chronicle_tower.json out/beacon_keep.glb out/beacon_keep.json ../../models/
$BPY render.py work/tower_final.blend renders 32 1080 1350 0 cam_hero   # Cycles (last 0 -> 1 for clay)
```

`draft` instead of `final` builds with coarser voxels in a fraction of the time.
Cameras: tower `cam_hero cam_side cam_gallery cam_far`, keep `cam_hero cam_east
cam_beacon cam_far`. Downloads go to `assets/` (or `R3_ASSETS`); work files,
logs and outputs stay in ignored folders here.

Glyph check: `web/index.html` renders a glb through the site's glyph pipeline.
Link `web/js` to a folder holding the site's `ascii.js` and `mist.js`,
`web/vendor` to the site's `vendor/`, `web/models` to `out/`, serve `web/` and
open `index.html?m=chronicle_tower` (or `beacon_keep`; `&raw` for plain PBR,
`&cam=close|far`, `&unlit`). `shot.js out.png "?m=..." W H` screenshots it.

## How the models are made

- `lib.py`: every piece is generated twice from the same function: a clean
  low-poly piece (collection `LOW`) and a dense source (`HIGH`) that is voxel
  remeshed, given world-scale texture UVs by an analytic projection
  (cylindrical for the round tower and turret, conical for the roof, per-face
  box for walls, along the grain for timber), displaced by its texture's height
  map plus weathering noise, and shaded with Poly Haven PBR materials (with rain
  streaks, cavity grime, moss near the ground and broad colour patches).
- `build_tower.py`, `build_keep.py`: the architecture, a hero environment
  (terrain, Poly Haven ground cover, dusk HDRI, warm lights in the windows) and
  cameras. Both are authored in plan orientation (+X east, +Y north in
  Blender; glTF +X east, -Z north), origin at the centre of the base on the ground.
- `bake.py`: joins `LOW` into one mesh, drops faces nobody can see (ray test),
  unwraps with smart project and turns every island so world up runs up the UV
  v axis (the site's glyph shader follows UVs), packs without rotation, then bakes
  normal, colour (2K) and AO (1K) selected-to-active from all of `HIGH` joined
  into one object (one BVH; baking a hundred separate pieces is a hundred times
  slower). Exports the body plus every `NODES` object as its own glTF node.
- `NODES` are the parts the world animates or lights: the lancet panes
  `window_0..7` (0 = oldest entry, lowest; 7 = newest, top), `gallery_lamp`,
  `quill` (faintly rune-gold emissive: it writes by itself); `beacon_coals`, `beacon_flame`, `banner_S`, `banner_K`,
  `keep_window_*`, `rookery_window`. See each manifest's `nodes`.
- `gen_tex.py`: the heraldry (heraldic-red field, blackletter initial in bone,
  rune-gold border; S and K), leaded amber glass and a flame card.
- `manifest.py`: the landmark manifest (interim format from the shared brief):
  positions in the glb's own space (glTF Y up, metres), colliders as AABBs,
  light anchors `[x, y, z, colour, relative intensity]` with `lightNames`, and
  extra anchors (windows, gallery, quill, beacon, banners, raven perches, stair).
- `shot.js` + `web/index.html`: the glb through the site's glyph pipeline
  (look v2, surface glyphs v3) at night, lit from the manifest's light anchors.

## Licences

Textures, HDRI and ground cover: Poly Haven, CC0. Font: UnifrakturMaguntia, SIL
OFL 1.1 (used only to draw the banner texture).
