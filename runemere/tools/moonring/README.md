# Moonring, Drowned Bell isle and Inkhold: source scripts

Scripted Blender builds for three Runemere landmarks (plan §3.6/§4.6, §3.8/§4.8,
§3.9), the same pipeline as the Waystone Arch: a high-detail sculpt built in
Python, PBR materials from Poly Haven, baked down to a low web mesh.

| landmark | build script | web output | manifest |
|---|---|---|---|
| The Moonring (skills) | `moonring/moonring.py` | `models/moonring.glb` | `models/moonring.json` |
| Isle of the Drowned Bell | `drowned_bell_isle/isle.py` | `models/drowned_bell_isle.glb` | `models/drowned_bell_isle.json` (+ the registry name `bellisle.json`) |
| Inkhold Ruin (skyline) | `inkhold_ruin/inkhold.py`, `inkhold_ruin/card.py` | `models/inkhold_ruin.glb`, `models/inkhold_ruin_card.glb` | `models/inkhold_ruin.json` (+ `inkhold.json`) |

The isle and the ruin import the shared helpers from `moonring/common.py`.

## Files here

- `skills.json`: the nine stones (skill group, rune, carved word, size, angle).
  Same order and runes as `content.json` `skills.groups`.
- `runes.py` (python3 + Pillow): carving height maps and glow maps for the
  stones, the altar and the bell's rune band (`<name>_h.png`, `<name>_g.png`).
- `common.py`: weathering, carving, materials, lights, cameras (Blender).
- `moonring.py`: the ring, the altar, the knoll, grass and white flowers.
- `bake.py`: decimate to budget, smart UV, turn UV islands upright (world up
  = +v, the glyph shader follows UVs), bake normal / colour / emission / AO
  selected-to-active, split into nodes, export `.glb`. The build stores its
  bake spec in `scene['r4_bake']`.
- `render.py`: Cycles stills (`clay=1` for grey clay). `post.py`: a small bloom
  for the stills.
- `manifest.py`: writes the manifests (anchors from ray casts on the sculpt).
- `glyphview/`: a page that shows a `.glb` through the site's glyph pass, and
  `shot.js` to screenshot it with Playwright.

## Run

```sh
B=path/to/blender-python      # Blender 5.x as a Python module (bpy)
export R4_ASSETS=path/to/assets
python3 moonring/runes.py $R4_ASSETS/carve
nice -n 10 $B moonring/moonring.py work/moonring.blend final
nice -n 10 $B moonring/bake.py work/moonring.blend work/lo          # 2048 px; add 1024 to override
nice -n 10 $B moonring/render.py work/moonring.blend work/r 64 1600 900 0 cam_hero,cam_k6,cam_stone
nice -n 10 $B moonring/manifest.py moonring work/moonring.blend work/lo ../models
# same for drowned_bell_isle/isle.py (manifest kind 'isle') and inkhold_ruin/inkhold.py ('inkhold');
# then inkhold_ruin/card.py work/inkhold.blend work/lo for the impostor card
```

`draft` instead of `final` halves the voxel resolution (fast checks).

## Assets (`$R4_ASSETS`, not in the repo; all CC0 from Poly Haven)

`rock_face/`, `lichen_rock/`, `rocky_trail/`, `medieval_blocks_02/` (each
`Diffuse.jpg`, `Rough.jpg`, `nor_gl.jpg`), `night.hdr` (kloppenheim_02_puresky
2k), `dusk.hdr` (aarfontein dusk), `scans/*.glb` (grass_medium_01,
dandelion_01, fern_02, rock_moss_set_01/02: render dressing only, never baked),
and `carve/` from `runes.py`.

## Changing the skill stones

Edit `skills.json` (keep it in step with `content.json`), then run `runes.py`,
the build, the bake and `manifest.py` again. The carved words are decoration;
the Skills panel shows the real names either way.
