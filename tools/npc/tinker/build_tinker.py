#!/usr/bin/env python3
"""Builds the Tinker (Runemere's gentleman in the tailcoat and top hat) from
MakeHuman's CC0 base mesh, targets, rig weights, suit, shoes and skin, re-posed
onto this site's base rig (assets/knight/body.glb) so that file's walk, wave
and point clips drive him. numpy and Pillow only; make.sh fetches the inputs
and runs every step.

  python3 -I build_tinker.py --mh <makehuman/data> --npm <makehuman-data/public/data> \
      --rig assets/knight/body.glb --out <build dir>

What it does:
  1. the man: base.obj plus MakeHuman's macro targets (male, caucasian, about
     fifty) and the face targets in face.json
  2. the rig: MakeHuman's 163 bones collapse onto the base rig's 19 (fingers
     into the hand, face into the head, five spine bones into three by
     height); a transform per bone takes MakeHuman's pose (arms out, forearms
     forward, legs apart) to the rig's bind pose, joint to joint, and linear
     blend skinning with the collapsed weights bakes the mesh there
     (skeleton.py first gives him his own joints on the rig's bones; hands.py
     curls the fingers and turns the forearm on the base mesh)
  3. the clothes: MakeHuman's proxies (suit, shoes) fitted to the man by their
     own vertex references, weights taken from the body under them
  4. anatomy.py: the tailoring, done in the standing pose (waist, back,
     shoulder line, sleeves, trouser legs) and taken back to the bind pose
  5. stage2.py: the tailcoat cut, tails, hat, chain, pocket square, gloves,
     the atlas; face.py: the head's place in it and everything painted there
Writes <out>/parts.json + parts.bin (each part in the rig's bind space),
<out>/atlas_2k.png and <out>/skin_2k.png (the head's detail texture);
pack.cjs simplifies and merges the parts into the GLB.
"""
import argparse, json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mhlib import *

ap = argparse.ArgumentParser()
ap.add_argument('--mh'); ap.add_argument('--npm'); ap.add_argument('--rig'); ap.add_argument('--out')
ap.add_argument('--debug', action='store_true')
A = ap.parse_args()
os.makedirs(A.out, exist_ok=True)

# ----------------------------------------------------------------- the rig
rj, rbin = read_glb(A.rig)
skin = rj['skins'][0]
BONES = [rj['nodes'][i]['name'] for i in skin['joints']]
BI = {n: i for i, n in enumerate(BONES)}
a = rj['accessors'][skin['inverseBindMatrices']]; bv = rj['bufferViews'][a['bufferView']]
IBM = np.frombuffer(rbin, '<f4', a['count'] * 16, bv.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, 4, 4).transpose(0, 2, 1)
TJ = {n: np.linalg.inv(IBM[i])[:3, 3] for i, n in enumerate(BONES)}   # rest joints (m)
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'skeleton.py')).read())   # his own joints on the rig's bones

# ------------------------------------------------------- the human (dm)
V, VT, G = load_obj(f'{A.mh}/3dobjs/base.obj')
NV = len(V)
# a man in his fifties: MakeHuman's macro targets (gender, age, ethnicity)
AGE_OLD = 0.3
for name, w in [('universal-male-young-averagemuscle-averageweight', 1 - AGE_OLD), ('universal-male-old-averagemuscle-averageweight', AGE_OLD),
                ('caucasian-male-young', 1 - AGE_OLD), ('caucasian-male-old', AGE_OLD)]:
    V = V + w * load_target(f'{A.mh}/targets/macrodetails/{name}.target', NV)
# his own face (detail targets): a longer nose, a firm chin, strong brow
for name, w in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'face.json'))).items():
    p = f'{A.mh}/targets/{name}.target'
    if os.path.exists(p): V = V + w * load_target(p, NV)
    else: print('missing target', name)

sk = json.load(open(f'{A.mh}/rigs/default.mhskel'))
JP = lambda n: V[sk['joints'][n]].mean(0)
head_of = lambda b: JP(sk['bones'][b]['head'])

# MakeHuman bone -> rig bone (anything else inherits from its parent)
MAP = {'root': 'Quadril', 'pelvis': 'Quadril', 'spine05': 'Quadril', 'spine04': 'Coluna', 'spine03': 'Coluna', 'spine02': 'Peito', 'spine01': 'Peito', 'breast': 'Peito',
       'neck01': 'Pescoco', 'neck02': 'Pescoco', 'neck03': 'Pescoco', 'head': 'Cabeca', 'clavicle': 'Ombro', 'shoulder01': 'Ombro',
       'upperarm01': 'Braco', 'upperarm02': 'Braco', 'lowerarm01': 'Antebraco', 'lowerarm02': 'Antebraco', 'wrist': 'Mao',
       'upperleg01': 'Coxa', 'upperleg02': 'Coxa', 'lowerleg01': 'Canela', 'lowerleg02': 'Canela', 'foot': 'Pe'}
def rig_bone(b):
    while b:
        base, _, side = b.partition('.')
        if base in MAP:
            t = MAP[base]
            return t if t in BI else t + ('_E' if side == 'L' else '_D')
        b = sk['bones'][b]['parent']
    return 'Quadril'
Wb = np.zeros((NV, len(BONES)))
MHW = json.load(open(f'{A.mh}/rigs/default_weights.mhw'))['weights']
for b, lst in MHW.items():
    arr = np.array(lst); Wb[arr[:, 0].astype(int), BI[rig_bone(b)]] += arr[:, 1]

S = 0.1   # dm -> m, then scaled so the legs fit the rig
hipL, hipR = head_of('upperleg01.L'), head_of('upperleg01.R')
kneeL, ankL = head_of('lowerleg01.L'), head_of('foot.L')
g = (TJ['Quadril'][1] - TJ['Pe_E'][1]) / ((hipL[1] - ankL[1]) * S)
S *= g
V = V * S
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hands.py')).read())   # relaxed hands, before the clothes are fitted
hip = (head_of('upperleg01.L') + head_of('upperleg01.R')) / 2
neck, headj = head_of('neck01'), head_of('head')
zref = hip[2]
kS = (TJ['Pescoco'][1] - TJ['Quadril'][1]) / (neck[1] - hip[1])       # one scale along the whole spine
yC = hip[1] + (TJ['Coluna'][1] - TJ['Quadril'][1]) / kS
yP = hip[1] + (TJ['Peito'][1] - TJ['Quadril'][1]) / kS
# the spine's share, by height (the rig has three spine bones where MakeHuman has five)
iq, ic, ip = BI['Quadril'], BI['Coluna'], BI['Peito']
def respine(W, y):
    m = W[:, iq] + W[:, ic] + W[:, ip]
    a_, b_ = ss(yC - 0.05, yC + 0.05, y), ss(yP - 0.06, yP + 0.06, y)
    W[:, iq], W[:, ic], W[:, ip] = m * (1 - a_), m * a_ * (1 - b_), m * b_
    s = W.sum(1, keepdims=True); s[s == 0] = 1
    return W / s
Wb = respine(Wb, V[:, 1])
Wb[Wb.sum(1) == 0, iq] = 1

# ------------------------------------------- bone transforms: MH pose -> rig bind pose
T = {}
def setT(name, h, t, R=np.eye(3)):
    M = np.eye(4); M[:3, :3] = R; M[:3, 3] = t - R @ h; T[name] = M
sy = lambda k: np.diag([1, k, 1.0])
setT('Quadril', np.array([0, hip[1], zref]), TJ['Quadril'], sy(kS))
setT('Coluna', np.array([0, yC, zref]), TJ['Coluna'], sy(kS))
setT('Peito', np.array([0, yP, zref]), TJ['Peito'], sy(kS))
kN = (TJ['Cabeca'][1] - TJ['Pescoco'][1]) / (headj[1] - neck[1])
setT('Pescoco', np.array([0, neck[1], zref]), TJ['Pescoco'], sy(kN))
setT('Cabeca', np.array([0, headj[1], zref]), TJ['Cabeca'] * np.array([1, 1, 0]))
TWU, TWF = [float(x) for x in os.environ.get('TW', '30,85').split(',')]   # degrees of twist: upper arm, forearm and hand
for side, sfx in (('L', '_E'), ('R', '_D')):
    sh, el, wr = head_of('upperarm01.' + side), head_of('lowerarm01.' + side), head_of('wrist.' + side)
    tS, tE, tW = TJ['Braco' + sfx], TJ['Antebraco' + sfx], TJ['Mao' + sfx]
    # the shoulder girdle rides with the chest, moved so the joint lands on the rig's
    chest_sh = (T['Peito'] @ np.append(sh, 1))[:3]
    setT('Ombro' + sfx, sh, chest_sh * 0.5 + tS * 0.5, sy(kS))
    sg = 1 if side == 'L' else -1
    Ru = rot_axis(tE - tS, sg * np.radians(TWU)) @ from_to(el - sh, tE - tS)
    setT('Braco' + sfx, sh, tS, Ru @ axis_scale(el - sh, np.linalg.norm(tE - tS) / np.linalg.norm(el - sh)))
    Rf = from_to(wr - el, tW - tE)
    # MakeHuman's forearm is pronated forward; turn the palm in toward the thigh
    tw = rot_axis(tW - tE, sg * np.radians(TWF))
    setT('Antebraco' + sfx, el, tE, tw @ Rf @ axis_scale(wr - el, np.linalg.norm(tW - tE) / np.linalg.norm(wr - el)))
    setT('Mao' + sfx, wr, tW, tw @ Rf)
    hp, kn, an = head_of('upperleg01.' + side), head_of('lowerleg01.' + side), head_of('foot.' + side)
    tH, tK, tA = TJ['Coxa' + sfx], TJ['Canela' + sfx], TJ['Pe' + sfx]
    setT('Coxa' + sfx, hp, tH, from_to(kn - hp, tK - tH) @ axis_scale(kn - hp, np.linalg.norm(tK - tH) / np.linalg.norm(kn - hp)))
    setT('Canela' + sfx, kn, tK, from_to(an - kn, tA - tK) @ axis_scale(an - kn, np.linalg.norm(tA - tK) / np.linalg.norm(an - kn)))
    setT('Pe' + sfx, an, tA)
TM = np.stack([T[b] for b in BONES])   # (19, 4, 4)
def pose(P, W):
    Ph = np.concatenate([P, np.ones((len(P), 1))], 1)
    return np.einsum('vb,bij,vj->vi', W, TM, Ph)[:, :3]

# ------------------------------------------------------------- the parts
parts = {}
def fit(ref, w, off):
    return (V[ref] * w[:, :, None]).sum(1) + off * S
def proxy(path, fitted=True):
    d = json.load(open(path))
    ref, w, off = np.array(d['ref_vIdxs']), np.array(d['weights']), np.array(d['offsets'])
    P = fit(ref, w, off)
    faces = three_json_faces(d['faces'])
    m = Mesh(P, faces, np.array(d['uvs'][0]).reshape(-1, 2), flip_v=True)
    m.W = (Wb[ref] * w[:, :, None]).sum(1)[m.src]
    m.W = np.clip(m.W, 0, None); m.W /= m.W.sum(1, keepdims=True)
    return m

body = G['body']
wm = Wb
head_w = wm[:, BI['Cabeca']] + wm[:, BI['Pescoco']]
hand_w = wm[:, BI['Mao_E']] + wm[:, BI['Mao_D']]
hf = [f for f in body if max(head_w[v] for v, _ in f) > 0.25]
gf = [f for f in body if max(hand_w[v] for v, _ in f) > 0.3]
mk = lambda faces: Mesh(V, [([v for v, _ in f], [t for _, t in f]) for f in faces], VT, flip_v=True)
parts['head'] = mk(hf); parts['head'].W = Wb[parts['head'].src]
parts['hands'] = mk(gf); parts['hands'].W = Wb[parts['hands'].src]

# eyes: MakeHuman's low-poly eye proxy (its vertices are base-mesh vertices)
ev, evt, eg = load_obj(f'{A.mh}/eyes/low-poly/low-poly.obj')
ref = []
on = False
for l in open(f'{A.mh}/eyes/low-poly/low-poly.mhclo'):
    if l.startswith('verts'): on = True; continue
    if on:
        p = l.split()
        if len(p) == 1 and p[0].isdigit(): ref.append(int(p[0]))
        elif p: on = False
ref = np.array(ref)
assert len(ref) == len(ev), (len(ref), len(ev))
eyes = Mesh(V[ref], [([v for v, _ in f], [t for _, t in f]) for fs in eg.values() for f in fs], evt, flip_v=True)
eyes.W = np.zeros((len(eyes.P), len(BONES))); eyes.W[:, BI['Cabeca']] = 1
parts['eyes'] = eyes
parts['suit'] = proxy(f'{A.npm}/proxies/clothes/male_elegantsuit01/male_elegantsuit01.json')
def smooth_weights(m, it=6, lam=0.5):
    # soften the proxy's weights along the cloth, so sleeves and shoulders bend without a crease
    s = m.src[m.tri]; n = m.src.max() + 1
    for _ in range(it):
        acc = np.zeros((n, m.W.shape[1])); cnt = np.zeros(n)
        Ws = np.zeros((n, m.W.shape[1])); Ws[m.src] = m.W
        for a, b in ((0, 1), (1, 2), (2, 0)):
            np.add.at(acc, s[:, a], Ws[s[:, b]]); np.add.at(acc, s[:, b], Ws[s[:, a]]); np.add.at(cnt, s[:, a], 1); np.add.at(cnt, s[:, b], 1)
        Ws = Ws * (1 - lam) + lam * acc / np.maximum(cnt, 1)[:, None]
        m.W = Ws[m.src]
    m.W /= m.W.sum(1, keepdims=True)
smooth_weights(parts['suit'])
parts['shoes'] = proxy(f'{A.npm}/proxies/clothes/shoes03/shoes03.json')

for n, m in parts.items():
    m.rest = m.P.copy()            # MakeHuman pose (m), for painting by position
    m.P = pose(m.P, m.W)
    print(n, 'verts', len(m.P), 'tris', len(m.tri), 'y', m.P[:, 1].min().round(3), m.P[:, 1].max().round(3))

LAND = {k: (T['Cabeca'] @ np.append(head_of(b) if isinstance(b, str) else b, 1))[:3] for k, b in
        {'eyeL': 'eye.L', 'eyeR': 'eye.R', 'jaw': 'jaw', 'lipU': 'oris05', 'lipL': 'oris01', 'headj': 'head'}.items()}
print({k: v.round(3).tolist() for k, v in LAND.items()})
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'anatomy.py')).read())   # the tailoring, in the standing pose
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'stage2.py')).read())
