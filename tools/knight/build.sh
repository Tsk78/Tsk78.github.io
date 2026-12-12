#!/bin/sh
# Rebuild assets/knight/knight.glb and the preview renders. Run from anywhere.
set -e
cd "$(dirname "$0")/../.."
blender -b --python-exit-code 1 -P tools/knight/build_knight.py
python3 tools/knight/attach_clips.py
python3 tools/knight/compare_rig.py assets/knight/body.glb assets/knight/knight.glb
if [ "$1" != "--no-render" ]; then
  xvfb-run -a -s "-screen 0 1280x1024x24" blender -b --python-exit-code 1 -P tools/knight/render_previews.py -- $RENDERS
fi
