"""Compare skeleton rest pose and animation clips of two GLBs.
Usage: python3 tools/knight/compare_rig.py assets/knight/body.glb assets/knight/knight.glb"""
import json, struct, sys, math

def load(p):
    d = open(p, 'rb').read()
    l = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + l])
    off = 20 + l
    bl = struct.unpack('<I', d[off:off + 4])[0]
    return j, d[off + 8: off + 8 + bl]

def acc(j, b, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    f = struct.unpack_from('<%df' % (a['count'] * n), b, o)
    return [f[k * n:(k + 1) * n] for k in range(a['count'])]

def bones(j):
    names = set()
    for s in j['skins']: names |= {j['nodes'][k]['name'] for k in s['joints']}
    out = {}
    for n in j['nodes']:
        if n.get('name') in names:
            out[n['name']] = (n.get('translation', [0, 0, 0]), n.get('rotation', [0, 0, 0, 1]), n.get('scale', [1, 1, 1]))
    return out

def qdiff(a, b):
    d = abs(sum(x * y for x, y in zip(a, b)))
    return math.degrees(2 * math.acos(min(1, d)))

A, ab = load(sys.argv[1]); B, bb = load(sys.argv[2])
ba, bbn = bones(A), bones(B)
worst_t = worst_r = 0
for k, (t, r, s) in ba.items():
    if k not in bbn: print('MISSING bone', k); continue
    t2, r2, s2 = bbn[k]
    worst_t = max(worst_t, max(abs(x - y) for x, y in zip(t, t2)))
    worst_r = max(worst_r, qdiff(r, r2))
print('bones: %d vs %d, max rest translation diff %.2e m, max rest rotation diff %.4f deg' % (len(ba), len(bbn), worst_t, worst_r))

def clips(j, b):
    out = {}
    for a in j['animations']:
        tracks = {}
        for c in a['channels']:
            s = a['samplers'][c['sampler']]
            tracks[(j['nodes'][c['target']['node']]['name'], c['target']['path'])] = (acc(j, b, s['input']), acc(j, b, s['output']))
        out[a['name']] = tracks
    return out

ca, cb = clips(A, ab), clips(B, bb)
for name, tr in ca.items():
    if name not in cb: print('MISSING clip', name); continue
    worst = 0; dur = max(t[0][-1][0] for t in tr.values())
    for key, (ti, vo) in tr.items():
        if key not in cb[name]: continue
        ti2, vo2 = cb[name][key]
        # sample at the original keys, nearest key in the other
        for t, v in zip(ti, vo):
            i = min(range(len(ti2)), key=lambda k: abs(ti2[k][0] - t[0]))
            if key[1] == 'rotation': worst = max(worst, qdiff(v, vo2[i]))
    print('clip %-10s %.2fs tracks %d/%d  max rot diff %.3f deg' % (name, dur, len(cb[name]), len(tr), worst))
