# Knight model

`assets/knight/knight.glb` is a knight in weathered silver plate with a long pale horsehair mane. It is built by script in Blender around the CC0 rig in `assets/knight/body.glb` and uses the same skeleton, rest pose and clips. Every armour piece is generated from code, so the model can be regenerated and tweaked by editing numbers.

![hero](renders/hero_portrait.jpg)

The same build script makes two outputs:

- **Real-time** (`knight.glb`, for the site): low segment counts, the mane as hair ribbons, plain PBR materials.
- **Hero** (`KNIGHT_HERO=1`, for offline renders): three times the ring resolution with smooth Catmull-Rom profiles, plate thickness, a mane of about 5,000 rendered hair strands, and procedural worn-metal, mail, wool and leather shaders, lit by an overcast-sky HDRI in Cycles. `hero.py` renders `renders/hero_*.jpg`.

An earlier crowned, rune-lit black version is in git history (commit 44d2746).

## Rebuild

Needs Blender 4.0+ with numpy, plus Xvfb for the Eevee renders. On Ubuntu: `apt-get install blender python3-numpy xvfb libegl1`.

```sh
tools/knight/build.sh              # real-time model + Eevee previews
tools/knight/build.sh --no-render  # model only
node tools/knight/check/check.cjs  # headless three.js r160 check (Playwright + SwiftShader)

KNIGHT_HERO=1 blender -b -P tools/knight/build_knight.py    # dense hero scene
blender -b -P tools/knight/hero.py -- portrait full --samples 256
```

The hero render downloads the CC0 Poly Haven HDRI "Kloppenheim 06 (pure sky)" into `tools/knight/out/` on first run. Each shot takes about 10 minutes on 4 CPU cores. This Blender build has no denoiser, so noise is controlled with samples.

| Step | Script | Output |
| --- | --- | --- |
| Model | `build_knight.py` (Blender) | `out/knight_noanim.glb`, `out/knight.blend` |
| Clips | `attach_clips.py` (plain Python) | `assets/knight/knight.glb` |
| Rig check | `compare_rig.py` | rest pose and clip diff against body.glb |
| Renders | `render_previews.py` (Blender, Eevee) | `renders/*.jpg` |
| Web check | `check/check.cjs` | loads the GLB and the site with `?model=glb` |

Blender re-samples animation on export, which drifts fast clips by up to 16 degrees. So the build exports the mesh with no clips. `attach_clips.py` then copies the original samplers from body.glb byte for byte, remapped by bone name. `compare_rig.py` confirms the rest pose matches to 2e-7 m. The web check confirms that bone world positions match body.glb within 6e-7 m on every clip.

## What is in the file

| Node | Kind | Tris | Notes |
| --- | --- | --- | --- |
| `Body` | skinned | 778 | the rig's mesh as a dark undersuit, head removed (the helm replaces it) |
| `Armour` | skinned, 12 materials | 5,600 | plate, fluted helm, mane ribbons, mail coif, tabard, belts, scabbard, raised ornament |
| `Cape` | skinned | 330 | its own mesh. Top follows the chest, hem blends to hips and thighs |
| `Sword_Back` | child of bone `Peito` | 356 | hilt over the right shoulder |
| `Sword_Hand` | child of bone `Mao_D` | 372 | `extras.hidden = true`. Hide it on load |
| `Sword_Tip` | empty under `Sword_Hand` | | blade tip, for trails |

Real-time total: about **7.5k triangles, 0.8 MB**. Hero: about 23k triangles plus about 5,000 hair strands. Clips: parado, andar, correr, empurrar, torcer, comemorar, apontar, acenar, pular, sentar.

Plate is weighted rigidly, one bone per piece, as real plate moves. Pauldrons are split 65/35 between `Braco` and `Ombro` so they don't flip when the arm drops from the A-pose. The tabard and cape blend toward the thighs further down, so they follow the stride.

Materials in the GLB: `steel`, `edge` (trims), `engrave` (raised ornament), `chain` (mail coif), `hair`, `cloth`, `leather`, `brass`, `iron`, `blade`, `blood` (on the drawn sword only), `void` (visor slits). There are no textures. The site's ASCII pass reads value and silhouette, and the hero renders use procedural shaders that don't export.

## On the site

`index.html?model=glb` loads this model instead of the code-built armour. The default is unchanged. In that mode `js/knight.js`:

- uses `Sword_Back`, `Sword_Hand` and `Sword_Tip` for the existing draw and sheath logic,
- gives the plate a diffuse silver base with brighter trims, because the scene has no environment map and fully metallic surfaces render near black,
- skips the cloth-sim cape. The GLB cape is skinned, so it follows the body but doesn't blow in the wind.

## Licence

- Rig, body mesh and animation clips: "Scitizia: people" by kayquer, CC0 1.0 (see `assets/knight/LICENSE.txt`).
- The `ual_*` clips (sword cut, sword idle, walk, jog): Quaternius' "Universal Animation Library" (Standard), CC0 1.0, retargeted onto this rig by `retarget_ual.py` (plain Python with numpy, no Blender). Run it after `attach_clips.py` when rebuilding: `python3 tools/knight/retarget_ual.py <path to AnimationLibrary_Godot_Standard.gltf>`.
- Sky HDRI for hero renders (not committed): "Kloppenheim 06 (pure sky)", Poly Haven, CC0.
- Everything else (armour, helm, mane, cape, tabard, sword, materials and these scripts) was written for this repo and is original. It takes its mood from dark-fantasy key art but is not a copy of any existing game character.
