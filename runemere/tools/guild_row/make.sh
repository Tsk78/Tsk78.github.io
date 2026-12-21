#!/bin/sh
# Guild Row end to end. Usage: sh make.sh <workdir> [draft|final] [texsize] [ao_samples]
# Needs: BPY (python with the bpy module), GUILD_ASSETS / GUILD_TEX (see README), npx for gltf-transform.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
W=${1:-work}; Q=${2:-final}; TS=${3:-2048}; AO=${4:-48}
BPY=${BPY:-python}
mkdir -p "$W"
python3 "$HERE/emblems.py" "${GUILD_TEX:-$HERE/tex}"
nice -n 10 $BPY "$HERE/build.py" "$W/guild_$Q.blend" "$Q"
nice -n 10 $BPY "$HERE/bake.py" "$W/guild_$Q.blend" "$W/bake" "$TS" "$AO"
nice -n 10 $BPY "$HERE/export.py" "$W/bake/guild_baked.blend" "$W/bake"
# KHR_mesh_quantization (three.js GLTFLoader reads it with no extra decoder)
mkdir -p "$W/bake/ship"
npx --yes @gltf-transform/cli quantize "$W/bake/guild_row.glb" "$W/bake/ship/guild_row.glb" --quantize-normal 8
# mobile: the same file with the atlas at 1024
npx --yes @gltf-transform/cli resize "$W/bake/ship/guild_row.glb" "$W/bake/ship/guild_row.mobile.glb" --width 1024 --height 1024
python3 "$HERE/finish.py" "$W/bake" "${MODELS:-$W/models}"
