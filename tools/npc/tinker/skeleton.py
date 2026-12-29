# Run by build_tinker.py (shares its namespace), right after the rig is read.
# The Tinker keeps the rig's bones (names, rest rotations, so its clips still
# drive him) but stands on his own joints: the clips only turn bones (and move
# the hips), so a joint may sit wherever a man's does. What changes:
#   - the upper arm is a man's length (the rig's is 15% long for his frame)
#   - the neck is not stretched to the rig's
#   - the upper arm hangs closer to the body, the elbow rests a little bent,
#     so an arm that the clips hang straight down hangs like an arm, not a rod
# Also here: the clips themselves (read as data), for posing him in the build.
def quat_m(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
NODE_OF = {rj['nodes'][i]['name']: i for i in skin['joints']}
PARENT = {}
for i, n in enumerate(rj['nodes']):
    for c in n.get('children', []):
        if rj['nodes'][c].get('name') in BI: PARENT[rj['nodes'][c]['name']] = n.get('name') if n.get('name') in BI else None
ORDER = []          # parents first
def _walk(b):
    ORDER.append(b)
    for c in rj['nodes'][NODE_OF[b]].get('children', []):
        if rj['nodes'][c].get('name') in BI: _walk(rj['nodes'][c]['name'])
_walk('Quadril')
RW = {n: np.linalg.inv(IBM[i])[:3, :3] for i, n in enumerate(BONES)}      # the bones' rest rotations (world)
for n in RW:
    u, _, vt = np.linalg.svd(RW[n]); RW[n] = u @ vt

def _acc(i):
    a_ = rj['accessors'][i]; bv_ = rj['bufferViews'][a_['bufferView']]; k = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a_['type']]
    return np.frombuffer(rbin, '<f4', a_['count'] * k, bv_.get('byteOffset', 0) + a_.get('byteOffset', 0)).reshape(-1, k)
def clip_rot(name, t):
    """world rotation of every bone at time t (0..1) of a clip, and the hips' place"""
    an = next(a_ for a_ in rj['animations'] if a_['name'] == name)
    loc = {b: quat_m(rj['nodes'][NODE_OF[b]].get('rotation', [0, 0, 0, 1])) for b in BONES}; hips = None
    for c in an['channels']:
        b = rj['nodes'][c['target']['node']]['name']; smp = an['samplers'][c['sampler']]
        times, out = _acc(smp['input'])[:, 0], _acc(smp['output'])
        k = int(np.clip(np.searchsorted(times, t * times[-1]), 0, len(times) - 1))
        if c['target']['path'] == 'rotation': loc[b] = quat_m(out[k] / np.linalg.norm(out[k]))
        elif c['target']['path'] == 'translation': hips = out[k].astype(float)
    Rw = {}
    for b in ORDER: Rw[b] = loc[b] if PARENT[b] is None else Rw[PARENT[b]] @ loc[b]
    return Rw, hips

# ---- his joints
ARM_U = 0.245                      # shoulder to elbow (m)
ELBOW, WRIST_IN, ARM_IN = np.radians(13), np.radians(1), np.radians(4)
RI, _ = clip_rot('parado', 0.25)   # the standing pose
SHOULDER = np.array([0.166, 1.362, 0.0])   # the rig carries its shoulders wide and shrugged
for sfx in ('_E', '_D'):
    TJ['Braco' + sfx] = SHOULDER * np.array([1 if sfx == '_E' else -1, 1, 1])
    tS, tE, tW = TJ['Braco' + sfx], TJ['Antebraco' + sfx], TJ['Mao' + sfx]
    lF = np.linalg.norm(tW - tE)
    inw0 = np.array([-1.0 if sfx == '_E' else 1.0, 0, 0])
    Db = RI['Braco' + sfx] @ RW['Braco' + sfx].T                        # rest -> standing, for what the upper arm carries
    du = Db @ RW['Braco' + sfx][:, 1]; du = du + np.tan(ARM_IN) * (inw0 - (inw0 @ du) * du); dU = Db.T @ (du / np.linalg.norm(du))   # the rig hangs its arms out from the body
    D = RI['Antebraco' + sfx] @ RW['Antebraco' + sfx].T                 # rest -> standing, for what the forearm carries
    d = D @ ((tW - tE) / lF)                                            # the forearm as he stands: straight down
    fwd = np.array([0, 0, 1.0]); fwd -= (fwd @ d) * d; fwd /= np.linalg.norm(fwd)
    inw = np.array([-1.0 if sfx == '_E' else 1.0, 0, 0]); inw -= (inw @ d) * d; inw /= np.linalg.norm(inw)
    d2 = d + np.tan(ELBOW) * fwd + np.tan(WRIST_IN) * inw; d2 /= np.linalg.norm(d2)
    TJ['Antebraco' + sfx] = tS + dU * ARM_U
    TJ['Mao' + sfx] = TJ['Antebraco' + sfx] + (D.T @ d2) * lF
NECK_K = 1.04
TJ['Cabeca'] = TJ['Cabeca'] + np.array([0, (NECK_K / 1.1538 - 1) * (TJ['Cabeca'][1] - TJ['Pescoco'][1]), 0])

# ---- the rig's nodes with those joints, and the inverse bind matrices that go with them
NODES2 = json.loads(json.dumps(rj['nodes']))
for b in ORDER:
    p = PARENT[b]
    NODES2[NODE_OF[b]]['translation'] = (TJ[b] if p is None else RW[p].T @ (TJ[b] - TJ[p])).round(6).tolist()
    NODES2[NODE_OF[b]].pop('scale', None)
BIND = np.stack([np.block([[RW[b], TJ[b][:, None]], [np.zeros((1, 3)), np.ones((1, 1))]]) for b in BONES])
IBM = np.linalg.inv(BIND)

def clip_pose(name, t, sway=False):
    """skin matrices (bind space -> the clip's pose) and the posed joints"""
    Rw, hips = clip_rot(name, t)
    J = {}
    for b in ORDER:
        p = PARENT[b]
        J[b] = (hips if hips is not None else TJ[b]).copy() if p is None else J[p] + Rw[p] @ (RW[p].T @ (TJ[b] - TJ[p]))
    if not sway: J0 = J['Quadril'][0]; J = {b: v - np.array([J0, 0, 0]) for b, v in J.items()}
    Mw = np.stack([np.block([[Rw[b], J[b][:, None]], [np.zeros((1, 3)), np.ones((1, 1))]]) for b in BONES])
    return Mw @ IBM, J
