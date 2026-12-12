"""Copy every animation clip from body.glb into the Blender export, byte for byte.

Blender re-samples clips on export (up to ~16 degrees of drift on fast clips),
so the build exports no animation and this script grafts the original
samplers on, remapping each channel to the node with the same bone name.

    python3 tools/knight/attach_clips.py [src.glb] [mesh.glb] [out.glb]
"""
import json, struct, sys, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets/knight/body.glb')
dst = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'tools/knight/out/knight_noanim.glb')
out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, 'assets/knight/knight.glb')


def read(p):
    d = open(p, 'rb').read()
    assert d[:4] == b'glTF'
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', d[o:o + 4])[0]
    return j, bytearray(d[o + 8:o + 8 + bl])


S, sb = read(src)
D, db = read(dst)
D.pop('animations', None)
name_to_node = {}
for i, n in enumerate(D['nodes']):
    if 'name' in n:
        assert n['name'] not in name_to_node or 'mesh' in n, 'duplicate node name ' + n['name']
        name_to_node.setdefault(n['name'], i)

acc_map, bv_map = {}, {}
def copy_view(k):
    if k in bv_map: return bv_map[k]
    bv = S['bufferViews'][k]
    start = bv.get('byteOffset', 0)
    chunk = sb[start:start + bv['byteLength']]
    while len(db) % 4: db.append(0)
    nbv = {'buffer': 0, 'byteOffset': len(db), 'byteLength': len(chunk)}
    if 'byteStride' in bv: nbv['byteStride'] = bv['byteStride']
    db.extend(chunk)
    D['bufferViews'].append(nbv)
    bv_map[k] = len(D['bufferViews']) - 1
    return bv_map[k]

def copy_accessor(i):
    if i in acc_map: return acc_map[i]
    a = dict(S['accessors'][i])
    a['bufferView'] = copy_view(a['bufferView'])
    D['accessors'].append(a)
    acc_map[i] = len(D['accessors']) - 1
    return acc_map[i]

anims = []
for an in S['animations']:
    samplers = []
    for s in an['samplers']:
        samplers.append({'input': copy_accessor(s['input']), 'output': copy_accessor(s['output']),
                         'interpolation': s.get('interpolation', 'LINEAR')})
    chans = []
    for c in an['channels']:
        bone = S['nodes'][c['target']['node']]['name']
        if bone not in name_to_node:
            raise SystemExit('bone %s missing in %s' % (bone, dst))
        chans.append({'sampler': c['sampler'], 'target': {'node': name_to_node[bone], 'path': c['target']['path']}})
    anims.append({'name': an['name'], 'samplers': samplers, 'channels': chans})
D['animations'] = anims

while len(db) % 4: db.append(0)
D['buffers'][0]['byteLength'] = len(db)
js = json.dumps(D, separators=(',', ':')).encode()
js += b' ' * ((4 - len(js) % 4) % 4)
total = 12 + 8 + len(js) + 8 + len(db)
with open(out, 'wb') as f:
    f.write(b'glTF' + struct.pack('<II', 2, total))
    f.write(struct.pack('<I', len(js)) + b'JSON' + js)
    f.write(struct.pack('<I', len(db)) + b'BIN\x00' + bytes(db))
print('wrote %s: %d clips, %.1f KB' % (out, len(anims), total / 1024))
