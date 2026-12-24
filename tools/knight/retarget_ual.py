"""Retarget clips from Quaternius' Universal Animation Library (CC0) onto the
knight rig and append them to assets/knight/knight.glb.

The source is the free "Standard" library as glTF (mirrored on GitHub at
J-Ponzo/gltf-universal-animation-library, CC0 1.0). Both rigs are Blender
metarig-style skeletons (every bone's +Y runs to its child, +X his left, facing
+Z), so a per-bone world-space retarget is enough:

    target_world(t) = source_world(t) * O,  O = (A * source_rest)^-1 * target_rest

where A is the smallest rotation that turns the source bone's rest direction
onto the target bone's (the A-pose arms of one rig against the other's). The
source has three spine bones to the target's two: Coluna follows spine.001,
Peito follows spine.003. The hips' path is scaled by the ratio of hip heights.

    git clone --depth 1 https://github.com/J-Ponzo/gltf-universal-animation-library /tmp/ual
    python3 tools/knight/retarget_ual.py /tmp/ual/glTF/AnimationLibrary_Godot_Standard.gltf

Re-running replaces earlier ual_* clips; the other clips are left as they are.
"""
import json, struct, sys, os
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = sys.argv[1]
DST = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'assets/knight/knight.glb')
OUT = sys.argv[3] if len(sys.argv) > 3 else DST
FPS = 30

# source clip -> name in knight.glb
CLIPS = {'Sword_Idle': 'ual_sword_idle', 'Sword_Attack': 'ual_sword_attack', 'Walk_Loop': 'ual_walk', 'Jog_Fwd_Loop': 'ual_jog'}
MAP = {
    'Quadril': 'DEF-hips', 'Coluna': 'DEF-spine.001', 'Peito': 'DEF-spine.003', 'Pescoco': 'DEF-neck', 'Cabeca': 'DEF-head',
    'Ombro_E': 'DEF-shoulder.L', 'Braco_E': 'DEF-upper_arm.L', 'Antebraco_E': 'DEF-forearm.L', 'Mao_E': 'DEF-hand.L',
    'Ombro_D': 'DEF-shoulder.R', 'Braco_D': 'DEF-upper_arm.R', 'Antebraco_D': 'DEF-forearm.R', 'Mao_D': 'DEF-hand.R',
    'Coxa_E': 'DEF-thigh.L', 'Canela_E': 'DEF-shin.L', 'Pe_E': 'DEF-foot.L',
    'Coxa_D': 'DEF-thigh.R', 'Canela_D': 'DEF-shin.R', 'Pe_D': 'DEF-foot.R',
}

# ---------------------------------------------------------------- quaternions [x, y, z, w]
def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])
def qinv(a): return np.array([-a[0], -a[1], -a[2], a[3]]) / np.dot(a, a)
def qrot(q, v): return qmul(qmul(q, np.array([*v, 0.0])), qinv(q))[:3]
def qnorm(q): return q / np.linalg.norm(q)
def qbetween(u, v):
    u = u / np.linalg.norm(u); v = v / np.linalg.norm(v)
    c = np.cross(u, v); d = np.dot(u, v)
    if d < -0.9999:
        ax = np.cross(u, [1, 0, 0]);
        if np.linalg.norm(ax) < 1e-6: ax = np.cross(u, [0, 1, 0])
        return qnorm(np.array([*ax, 0.0]))
    return qnorm(np.array([*c, 1 + d]))
def slerp(a, b, t):
    d = np.dot(a, b)
    if d < 0: b = -b; d = -d
    if d > 0.9995: return qnorm(a + (b - a) * t)
    th = np.arccos(d)
    return (np.sin((1 - t) * th) * a + np.sin(t * th) * b) / np.sin(th)

# ---------------------------------------------------------------- files
def read_glb(p):
    d = open(p, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl]); o = 20 + jl
    bl = struct.unpack('<I', d[o:o + 4])[0]
    return j, bytearray(d[o + 8:o + 8 + bl])
def read_gltf(p):
    j = json.load(open(p))
    return j, open(os.path.join(os.path.dirname(p), j['buffers'][0]['uri']), 'rb').read()

S, sbin = read_gltf(SRC)
D, dbin = read_glb(DST)

NC = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}
def acc(J, b, i):
    a = J['accessors'][i]; bv = J['bufferViews'][a['bufferView']]
    assert a['componentType'] == 5126
    n = NC[a['type']]; off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    arr = np.frombuffer(bytes(b[off:off + a['count'] * n * 4]), dtype='<f4').reshape(a['count'], n) if 'byteStride' not in bv or bv['byteStride'] == n * 4 else None
    return arr.astype(float)

def parents(J):
    p = {}
    for i, n in enumerate(J['nodes']):
        for c in n.get('children', []): p[c] = i
    return p
SP, DP = parents(S), parents(D)
sidx = {n['name']: i for i, n in enumerate(S['nodes'])}
didx = {n['name']: i for i, n in enumerate(D['nodes']) if 'name' in n}

def rest(n): return (np.array(n.get('translation', [0, 0, 0]), float), np.array(n.get('rotation', [0, 0, 0, 1]), float), np.array(n.get('scale', [1, 1, 1]), float))

def world(J, P, i, local):
    """world rotation and position of node i, local(i) -> (t, r, s); scales are ~1 and ignored"""
    chain = []
    while i is not None: chain.append(i); i = P.get(i)
    r = np.array([0, 0, 0, 1.0]); t = np.zeros(3)
    for k in reversed(chain):
        lt, lr, _ = local(k)
        t = t + qrot(r, lt); r = qnorm(qmul(r, lr))
    return t, r

srest = lambda k: rest(S['nodes'][k])
drest = lambda k: rest(D['nodes'][k])
Y = np.array([0, 1.0, 0])
O, hipK = {}, None
for tb, sb in MAP.items():
    _, Sr = world(S, SP, sidx[sb], srest)
    _, Tr = world(D, DP, didx[tb], drest)
    A = qbetween(qrot(Sr, Y), qrot(Tr, Y))
    O[tb] = qmul(qinv(qmul(A, Sr)), Tr)
s_hip, _ = world(S, SP, sidx['DEF-hips'], srest)
t_hip, _ = world(D, DP, didx['Quadril'], drest)
hipK = t_hip[1] / s_hip[1]
print('hip heights: source %.3f target %.3f (x%.3f)' % (s_hip[1], t_hip[1], hipK))

def sampler(an, s):
    sm = an['samplers'][s]
    return acc(S, sbin, sm['input'])[:, 0], acc(S, sbin, sm['output']), sm.get('interpolation', 'LINEAR')
def sample(times, vals, interp, t, rot):
    if interp == 'CUBICSPLINE': vals = vals[1::3]
    if t <= times[0]: return vals[0]
    if t >= times[-1]: return vals[-1]
    j = np.searchsorted(times, t) - 1
    if interp == 'STEP': return vals[j]
    u = (t - times[j]) / (times[j + 1] - times[j])
    return slerp(vals[j], vals[j + 1], u) if rot else vals[j] + (vals[j + 1] - vals[j]) * u

out_anims = []
for src_name, dst_name in CLIPS.items():
    an = next(a for a in S['animations'] if a['name'] == src_name)
    ch = {}
    dur = 0
    for c in an['channels']:
        times, vals, interp = sampler(an, c['sampler'])
        ch[(c['target']['node'], c['target']['path'])] = (times, vals, interp)
        dur = max(dur, times[-1])
    n = max(2, int(round(dur * FPS)) + 1)
    T = np.linspace(0, dur, n)
    rot = {tb: [] for tb in MAP}; hip = []
    for t in T:
        def local(k, t=t):
            lt, lr, ls = srest(k)
            if (k, 'translation') in ch: lt = sample(*ch[(k, 'translation')], t, False)
            if (k, 'rotation') in ch: lr = qnorm(sample(*ch[(k, 'rotation')], t, True))
            return lt, lr, ls
        W = {}
        for tb, sb in MAP.items():
            p, r = world(S, SP, sidx[sb], local)
            W[tb] = qnorm(qmul(r, O[tb]))
            if tb == 'Quadril': hip.append(p * hipK)
        for tb in MAP:
            pr = DP.get(didx[tb]); pn = D['nodes'][pr]['name']
            pw = W[pn] if pn in W else world(D, DP, pr, drest)[1]
            q = qnorm(qmul(qinv(pw), W[tb]))
            if rot[tb] and np.dot(rot[tb][-1], q) < 0: q = -q   # keep the hemisphere for linear interpolation
            rot[tb].append(q)
    out_anims.append((dst_name, T, rot, np.array(hip)))
    print('%s -> %s: %.2f s, %d frames' % (src_name, dst_name, dur, n))

# ---------------------------------------------------------------- write
keep = [a for a in D.get('animations', []) if not a['name'].startswith('ual_')]
def add(arr, typ):
    arr = np.ascontiguousarray(arr, dtype='<f4')
    while len(dbin) % 4: dbin.append(0)
    D['bufferViews'].append({'buffer': 0, 'byteOffset': len(dbin), 'byteLength': arr.nbytes})
    dbin.extend(arr.tobytes())
    a = {'bufferView': len(D['bufferViews']) - 1, 'componentType': 5126, 'count': arr.shape[0], 'type': typ}
    if typ == 'SCALAR': a['min'] = [float(arr.min())]; a['max'] = [float(arr.max())]
    D['accessors'].append(a)
    return len(D['accessors']) - 1
for name, T, rot, hip in out_anims:
    ti = add(T.reshape(-1, 1), 'SCALAR')
    samplers, chans = [], []
    samplers.append({'input': ti, 'output': add(hip, 'VEC3'), 'interpolation': 'LINEAR'})
    chans.append({'sampler': 0, 'target': {'node': didx['Quadril'], 'path': 'translation'}})
    for tb, qs in rot.items():
        samplers.append({'input': ti, 'output': add(np.array(qs), 'VEC4'), 'interpolation': 'LINEAR'})
        chans.append({'sampler': len(samplers) - 1, 'target': {'node': didx[tb], 'path': 'rotation'}})
    keep.append({'name': name, 'samplers': samplers, 'channels': chans})
D['animations'] = keep
# (old ual_* data stays in the buffer as dead bytes when re-run; rebuild from
# attach_clips.py first for a clean file)
while len(dbin) % 4: dbin.append(0)
D['buffers'][0]['byteLength'] = len(dbin)
js = json.dumps(D, separators=(',', ':')).encode()
js += b' ' * ((4 - len(js) % 4) % 4)
total = 12 + 8 + len(js) + 8 + len(dbin)
with open(OUT, 'wb') as f:
    f.write(b'glTF' + struct.pack('<II', 2, total))
    f.write(struct.pack('<I', len(js)) + b'JSON' + js)
    f.write(struct.pack('<I', len(dbin)) + b'BIN\x00' + bytes(dbin))
print('wrote %s: %d clips, %.1f KB' % (OUT, len(keep), total / 1024))
