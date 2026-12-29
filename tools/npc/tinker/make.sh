#!/bin/bash
# Rebuilds runemere/models/life/tinker.glb, its two atlases and the head's two detail textures.
#   bash tools/npc/tinker/make.sh <work dir>      (from the repo root; needs git, node, npm, python3 with numpy and Pillow)
# The inputs are MakeHuman's CC0 assets (see runemere/models/life/CREDITS.txt).
# They are data only: nothing that comes with them is run.
set -euo pipefail
W=$(mkdir -p "$1" && cd "$1" && pwd); R=$(pwd); T=$R/tools/npc/tinker
# 1. MakeHuman's data folder: the base mesh, rig, eyes and the targets used
if [ ! -d "$W/mh" ]; then git clone -q --depth 1 --filter=blob:none --no-checkout https://github.com/makehumancommunity/makehuman "$W/mh"; fi
FILES="3dobjs/base.obj rigs/default.mhskel rigs/default_weights.mhw eyes/low-poly/low-poly.obj eyes/low-poly/low-poly.mhclo eyes/materials/brown_eye.png"
for t in universal-male-young-averagemuscle-averageweight universal-male-old-averagemuscle-averageweight caucasian-male-young caucasian-male-old; do FILES="$FILES targets/macrodetails/$t.target"; done
for t in $(python3 -I -c "import json,sys; print(' '.join(json.load(open(sys.argv[1]))))" "$T/face.json"); do FILES="$FILES targets/$t.target"; done
for f in $FILES; do mkdir -p "$W/mhdata/$(dirname "$f")"; [ -s "$W/mhdata/$f" ] || git -C "$W/mh" show "HEAD:makehuman/data/$f" > "$W/mhdata/$f"; done
# 2. the suit, shoes and skin: MakeHuman 1.1's bundled clothes and skins, from the npm mirror
if [ ! -d "$W/npm/package" ]; then mkdir -p "$W/npm"; curl -sS -o "$W/npm/makehuman-data.tgz" https://registry.npmjs.org/makehuman-data/-/makehuman-data-0.0.2.tgz; tar xzf "$W/npm/makehuman-data.tgz" -C "$W/npm"; fi
# 3. the tools (meshoptimizer's simplifier, gltfpack), outside the repo
if [ ! -d "$W/node/node_modules/gltfpack" ]; then mkdir -p "$W/node"; (cd "$W/node" && npm init -y > /dev/null && npm i meshoptimizer@1 gltfpack@1 > /dev/null); fi
# 4. build, pack, compress
python3 -I "$T/build_tinker.py" --mh "$W/mhdata" --npm "$W/npm/package/public/data" --rig "$R/assets/knight/body.glb" --out "$W/build"
NODE_PATH="$W/node/node_modules" node "$T/pack.cjs" "$W/build" "$W/build/tinker_raw.glb"
"$W/node/node_modules/.bin/gltfpack" -i "$W/build/tinker_raw.glb" -o "$R/runemere/models/life/tinker.glb" -cc -kn -ke -kv -vp 14 -vtf -vn 8
python3 -I "$T/textures.py" "$W/build" "$R/runemere/models/life"
ls -la "$R/runemere/models/life" | grep tinker
