#!/bin/bash
# Shrinks the site's .glb models in place (fast-loading, idea 1).
#   - geometry and animation: Meshopt (EXT_meshopt_compression); the decoder
#     is vendor/three/addons/libs/meshopt_decoder.module.js, set on every
#     GLTFLoader that reads these files (js/gltf.js)
#   - textures: at most 1024 px, WebP (EXT_texture_webp, read by GLTFLoader
#     with no decoder)
# Run from the repo root:  bash tools/compress/models.sh [files...]
# Stand-ins (idea 2, js/lite.js):  bash tools/compress/models.sh --lite
#   writes <name>.lite.glb next to each big model: the same file with its
#   textures cut to 256 px
# Needs node; @gltf-transform/cli comes from npm through npx (nothing is
# installed into the repo). Not for the models Runemere's life files load
# with their own GLTFLoader (assets/knight/body.glb, assets/life/horse.glb,
# runemere/models/life/boat.glb): those loaders have no Meshopt decoder.
set -euo pipefail
GT="npx --yes @gltf-transform/cli@4.5.1"
TEXTURED=(runemere/models/beacon_keep.glb runemere/models/chronicle_tower.glb runemere/models/drowned_bell_isle.glb
  runemere/models/guild_row.glb runemere/models/hearthstead.glb runemere/models/inkhold_ruin.glb runemere/models/inkhold_ruin_card.glb
  runemere/models/koi_bridge.glb runemere/models/moonring.glb runemere/models/waystone.glb assets/waystone/waystone.glb
  runemere/models/props/props_stone.glb runemere/models/props/props_timber.glb runemere/models/props/props_foliage.glb)
GEOMETRY=(assets/knight/knight.glb assets/real/*.glb)
LITE=(assets/real/modular_fort_01.glb assets/real/large_castle_door.glb assets/waystone/waystone.glb
  runemere/models/beacon_keep.glb runemere/models/chronicle_tower.glb runemere/models/drowned_bell_isle.glb
  runemere/models/hearthstead.glb runemere/models/inkhold_ruin.glb runemere/models/koi_bridge.glb runemere/models/moonring.glb)
if [ "${1:-}" = "--lite" ]; then
  for f in "${LITE[@]}"; do
    out="${f%.glb}.lite.glb"
    $GT resize "$f" "$out" --width 256 --height 256 >/dev/null
    $GT webp "$out" "$out" --quality 80 >/dev/null
    echo "$(( $(stat -c %s "$f") / 1024 )) KB -> $(( $(stat -c %s "$out") / 1024 )) KB  $out"
  done
  exit 0
fi
FILES=("$@"); [ ${#FILES[@]} -eq 0 ] && FILES=("${TEXTURED[@]}" "${GEOMETRY[@]}")
tmp=$(mktemp -d)
for f in "${FILES[@]}"; do
  if grep -q EXT_meshopt_compression "$f"; then echo "skip (done) $f"; continue; fi
  before=$(stat -c %s "$f")
  cp "$f" "$tmp/a.glb"
  if [[ " ${TEXTURED[*]} " == *" $f "* ]]; then
    $GT resize "$tmp/a.glb" "$tmp/a.glb" --width 1024 --height 1024 >/dev/null
    $GT webp "$tmp/a.glb" "$tmp/a.glb" --quality 86 >/dev/null
  fi
  $GT meshopt "$tmp/a.glb" "$tmp/a.glb" --level high --quantize-position 14 --quantize-texcoord 14 --quantize-normal 10 >/dev/null
  cp "$tmp/a.glb" "$f"
  echo "$(( before / 1024 )) KB -> $(( $(stat -c %s "$f") / 1024 )) KB  $f"
done
rm -rf "$tmp"
