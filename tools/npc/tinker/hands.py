# Run by build_tinker.py (shares its namespace) on the base mesh, in
# MakeHuman's pose, before the clothes are fitted to it. MakeHuman's hand is
# flat with the fingers spread, and this rig has no finger bones, so the hand
# he is given is the hand he keeps: the fingers are curled here as a resting
# hand's are (more toward the little finger), the thumb brought in, and the
# forearm turned along its length so the palm faces the thigh.
def _rod(P, c, axis, ang):
    """rotate points P about the line (c, axis) by ang (one angle per point, or one for all)"""
    axis = axis / np.linalg.norm(axis); ang = np.broadcast_to(ang, (len(P),))[:, None]
    d = P - c
    return c + d * np.cos(ang) + np.cross(axis, d) * np.sin(ang) + axis * (d @ axis)[:, None] * (1 - np.cos(ang))
CURL = {2: (7, 12, 7), 3: (20, 26, 14), 4: (24, 30, 16), 5: (28, 32, 18)}      # degrees at the knuckle and the two joints
THUMB = (6, 14, 10)
TWX = float(os.environ.get('TWX', '-55'))       # degrees the wrist is turned beyond the elbow
for side in ('L', 'R'):
    bone = lambda n: sk['bones'][f'{n}.{side}']
    hd = lambda n: JP(bone(n)['head']); tl = lambda n: JP(bone(n)['tail'])
    wv = lambda n: np.array(MHW.get(f'{n}.{side}', np.zeros((0, 2))))
    # the palm's normal: across the knuckles x along the middle finger, pointing the way the fingers already lean
    along = hd('finger3-1') - hd('wrist'); across = hd('finger5-1') - hd('finger2-1')
    nrm = np.cross(along, across); nrm /= np.linalg.norm(nrm)
    lean = sum((tl(f'finger{k}-3') - hd(f'finger{k}-1')) @ nrm for k in (2, 3, 4, 5))
    if lean < 0: nrm = -nrm
    for k in (1, 2, 3, 4, 5):
        angs = THUMB if k == 1 else CURL[k]
        joints = [hd(f'finger{k}-{j}') for j in (1, 2, 3)] + [tl(f'finger{k}-3')]
        # innermost joint last, so each rotation carries what is beyond it
        for j in (3, 2, 1):
            c = joints[j - 1]; d = joints[j] - c
            axis = np.cross(d, nrm) if k > 1 else np.cross(d, hd('finger2-1') - c)      # the thumb folds toward the forefinger
            w = np.zeros(NV)
            for jj in range(j, 4):
                a_ = wv(f'finger{k}-{jj}')
                if len(a_): w[a_[:, 0].astype(int)] += a_[:, 1]
            sel = w > 0
            V[sel] = _rod(V[sel], c, axis, np.radians(angs[j - 1]) * np.clip(w[sel], 0, 1))
            for q in range(j, 4): joints[q] = _rod(joints[q][None], c, axis, np.radians(angs[j - 1]))[0]
    # the forearm's turn, growing from the elbow to the wrist; the hand takes all of it
    el, wr = hd('lowerarm01'), hd('wrist'); d = wr - el
    w = np.zeros(NV)
    for b in sk['bones']:
        if not b.endswith('.' + side): continue
        base = b[:-2]
        if base.startswith(('lowerarm', 'wrist', 'finger', 'metacarpal')):
            a_ = wv(base)
            if len(a_): w[a_[:, 0].astype(int)] += a_[:, 1]
    sel = w > 0
    t = np.clip(((V[sel] - el) @ d) / (d @ d), 0, 1)
    sg = 1 if side == 'L' else -1
    V[sel] = _rod(V[sel], el, d, sg * np.radians(TWX) * t * t * (3 - 2 * t) * np.clip(w[sel], 0, 1))
