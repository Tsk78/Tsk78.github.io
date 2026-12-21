# Re-encode a glb's embedded JPEG textures at a lower quality (PNG left alone)
# and mark the solid materials single sided.
# python shrink_glb.py in.glb out.glb [quality=80] [normal_quality=84]
import sys, json, struct, io
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
Q = int(sys.argv[3]) if len(sys.argv) > 3 else 80
QN = int(sys.argv[4]) if len(sys.argv) > 4 else 84
data = open(src, 'rb').read()
magic, ver, total = struct.unpack_from('<III', data, 0)
jl, jt = struct.unpack_from('<II', data, 12)
gl = json.loads(data[20:20 + jl])
bl, bt = struct.unpack_from('<II', data, 20 + jl)
bin_ = data[28 + jl:28 + jl + bl]
# closed or wall-backed surfaces are single sided (banners, flame cards and the quill stay double sided)
for m in gl.get('materials', []):
    if not any(k in m['name'] for k in ('heraldry', 'flame', 'quill')): m['doubleSided'] = False
normals = {m['normalTexture']['index'] for m in gl.get('materials', []) if 'normalTexture' in m}
norm_imgs = {gl['textures'][t]['source'] for t in normals}
views = [bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in gl['bufferViews']]
for i, im in enumerate(gl.get('images', [])):
    if im.get('mimeType') != 'image/jpeg': continue
    v = im['bufferView']
    pic = Image.open(io.BytesIO(views[v]))
    buf = io.BytesIO(); pic.save(buf, 'JPEG', quality=QN if i in norm_imgs else Q, optimize=True)
    if len(buf.getvalue()) < len(views[v]): views[v] = buf.getvalue()
out = bytearray()
for v, b in zip(gl['bufferViews'], views):
    while len(out) % 4: out.append(0)
    v['byteOffset'] = len(out); v['byteLength'] = len(b); out += b
while len(out) % 4: out.append(0)
gl['buffers'][0]['byteLength'] = len(out)
js = json.dumps(gl, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
res = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + bytes(out)
open(dst, 'wb').write(res)
print(src, len(data) // 1024, 'KB ->', dst, len(res) // 1024, 'KB')
