# Copy the shipped files into a models folder and record their sizes in the manifest.
# Run: python3 finish.py <bakedir> <modelsdir>   (after quantize/resize in make.sh)
import json, os, shutil, sys
src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
doc = json.load(open(os.path.join(src, 'guild_row.json')))
for f in ('guild_row.glb', 'guild_row.mobile.glb'):
    shutil.copy(os.path.join(src, 'ship', f), os.path.join(dst, f))
doc['bytes'] = os.path.getsize(os.path.join(dst, 'guild_row.glb'))
doc['file_mobile'] = 'models/guild_row.mobile.glb'
doc['bytes_mobile'] = os.path.getsize(os.path.join(dst, 'guild_row.mobile.glb'))
doc['textures']['mobile'] = 'atlas maps at 1024 (occlusion 1024, emissive 512)'
doc['compression'] = 'KHR_mesh_quantization (positions 14-bit, normals 8-bit); JPEG textures. No meshopt or KTX2, so no decoders are needed.'
json.dump(doc, open(os.path.join(dst, 'guild_row.json'), 'w'), indent=1)
print('wrote', dst, doc['bytes'], doc['bytes_mobile'])
