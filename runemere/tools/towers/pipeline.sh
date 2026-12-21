#!/bin/sh
# pipeline.sh <tower|keep> <draft|final> <texsize> <ao samples>
# build -> bake -> shrink -> manifest. Run from this folder; writes work/, logs/
# and out/ here (not committed). BPY: a Python with the bpy module.
# R3_VOX=1.35 makes the final HIGH meshes coarser when memory is short.
set -e
K=$1; Q=$2; TS=$3; AO=$4
PY=${BPY:-python}
case $K in tower) N=chronicle_tower;; keep) N=beacon_keep;; esac
mkdir -p work logs out
nice -n 10 $PY build_$K.py work/${K}_$Q.blend $Q > logs/build_${K}_$Q.log 2>&1
nice -n 10 $PY bake.py work/${K}_$Q.blend out $N $TS $AO > logs/bake_${K}_$Q.log 2>&1
python3 shrink_glb.py out/$N.glb out/$N.glb 80 84
python3 -c "import json,os;p='out/${N}_bake.json';d=json.load(open(p));d['glb_bytes']=os.path.getsize('out/$N.glb');json.dump(d,open(p,'w'),indent=1)"
python3 manifest.py $K work/${K}_$Q.meta.json out/${N}_bake.json out/$N.json
