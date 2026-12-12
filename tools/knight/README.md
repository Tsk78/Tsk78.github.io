# Knight model

`assets/knight/knight.glb` is a crowned rune knight in blackened plate. It is built by script in Blender around the CC0 rig in `assets/knight/body.glb` and uses the same skeleton, rest pose and clips. Every armour piece is generated from code, so the model can be regenerated and tweaked by editing numbers.

![front](renders/front.jpg)

## Rebuild

Needs Blender 4.0+ with numpy, plus Xvfb for the Eevee renders. On Ubuntu: `apt-get install blender python3-numpy xvfb libegl1`.

```sh
tools/knight/build.sh              # model + renders
tools/knight/build.sh --no-render  # model only
node tools/knight/check/check.cjs  # headless three.js r160 check (Playwright + SwiftShader)
```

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
| `Armour` | skinned, 10 materials | 4,348 | plate, helm, crown, plume, scarf, tabard, belts, scabbard, veins |
| `Cape` | skinned | 330 | its own mesh. Top follows the chest, hem blends to hips and thighs |
| `Sword_Back` | child of bone `Peito` | 356 | hilt over the right shoulder |
| `Sword_Hand` | child of bone `Mao_D` | 356 | `extras.hidden = true`. Hide it on load |
| `Sword_Tip` | empty under `Sword_Hand` | | blade tip, for trails |

Total: **6,168 triangles, 683 KB**. Clips: parado, andar, correr, empurrar, torcer, comemorar, apontar, acenar, pular, sentar.

Plate is weighted rigidly, one bone per piece, as real plate moves. Pauldrons are split 65/35 between `Braco` and `Ombro` so they don't flip when the arm drops from the A-pose. The tabard and cape blend toward the thighs further down, so they follow the stride.

Materials: `glow_visor`, `glow_cyan`, `glow_blue` and `glow_violet` are emissive with `KHR_materials_emissive_strength` (4 to 6). The gold has a weak emissive too. Faces are flat shaded on purpose. The site's ASCII pass reads value and silhouette, not texture, so there are no textures at all.

## On the site

This model is the site's default knight (`index.html?model=code` shows the older code-built armour instead). With it, `js/knight.js`:

- uses `Sword_Back`, `Sword_Hand` and `Sword_Tip` for the existing draw and sheath logic,
- flags `glow_*` meshes `raw`, so the veins and visor keep their real colour through the ASCII pass,
- lifts `steel` and `edge` to slate with bright trims, because the scene has no environment map and pure black plate leaves no glyphs,
- skips the cloth-sim cape. The GLB cape is skinned, so it follows the body but doesn't blow in the wind.

## Licence

- Rig, body mesh and animation clips: "Scitizia: people" by kayquer, CC0 1.0 (see `assets/knight/LICENSE.txt`).
- Everything else (armour, helm, crown, plume, cape, tabard, sword, materials and these scripts) was written for this repo and is original. It is not a copy of any existing game character.
