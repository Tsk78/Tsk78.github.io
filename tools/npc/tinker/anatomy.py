# Run by build_tinker.py (shares its namespace) once every part is in the
# rig's bind pose. The tailoring is done where he is looked at: standing, arms
# down. Each part is skinned to that pose, shaped there, and taken back to the
# bind pose through the inverse of its own blended bone matrices, so the
# standing figure in the game is exactly the shaped one.
MI, JI = clip_pose('parado', 0.25)
def to_pose(m, M=None):
    B = np.einsum('vb,bij->vij', m.W, MI if M is None else M)
    return np.einsum('vij,vj->vi', B, np.concatenate([m.P, np.ones((len(m.P), 1))], 1))[:, :3], B
def from_pose(Q, B):
    return np.einsum('vij,vj->vi', np.linalg.inv(B), np.concatenate([Q, np.ones((len(Q), 1))], 1))[:, :3]
ARMS = [BI[b + s] for b in ('Braco', 'Antebraco', 'Mao') for s in ('_E', '_D')]

# ---- the coat and trousers (MakeHuman's suit hangs like a sack: wider at the waist than the chest,
# a flat back, a paunch, shoulders padded out square, sleeves and legs like pipes)
tab = lambda ys, vs: (lambda y: np.interp(y, ys[::-1], vs[::-1]))
HY = np.array([1.44, 1.36, 1.28, 1.20, 1.12, 1.06, 1.00, 0.92, 0.86, 0.76])
SX = tab(HY, np.array([1.00, 1.02, 1.04, 0.92, 0.85, 0.83, 0.85, 0.90, 0.93, 1.00]))    # chest out, waist in
SF = tab(HY, np.array([1.00, 1.00, 0.97, 0.80, 0.72, 0.68, 0.68, 0.74, 0.86, 1.00]))    # the front: no paunch
SB = tab(HY, np.array([1.00, 1.00, 1.00, 0.95, 0.86, 0.82, 0.84, 0.96, 1.00, 1.00]))    # the small of the back
Z0 = 0.03
WAIST_K = float(SX(1.03))
def slim(Q, W, chain, bones, ks):
    """draw the cloth in toward a limb: chain = its joints, ks = the factor at each joint, bones = whose weights count"""
    for sfx in ('_E', '_D'):
        w = W[:, [BI[b + sfx] for b in bones]].sum(1); sel = w > 0.02
        if not sel.any(): continue
        P = Q[sel]; best = np.full(len(P), 1e9); C = np.zeros_like(P); K = np.ones(len(P))
        for i in range(len(chain) - 1):
            a_, b_ = JI[chain[i] + sfx], JI[chain[i + 1] + sfx]; d = b_ - a_
            t = np.clip(((P - a_) @ d) / (d @ d), 0, 1); c = a_ + t[:, None] * d; dist = np.linalg.norm(P - c, axis=1)
            nearer = dist < best; best[nearer] = dist[nearer]; C[nearer] = c[nearer]; K[nearer] = (ks[i] + (ks[i + 1] - ks[i]) * t)[nearer]
        Q[sel] = C + (P - C) * (1 + w[sel, None] * (K[:, None] - 1))
    return Q
sx_, sy_ = abs(JI['Braco_E'][0]), JI['Braco_E'][1]
NX, NY, PX, PY, RD = 0.055, sy_ + 0.095, sx_ + 0.002, sy_ + 0.03, 0.052
def top_line(ax):
    arc = PY - RD + np.sqrt(np.clip(RD ** 2 - (ax - PX) ** 2, 0, None))
    return np.where(ax < PX, NY + (PY - NY) * (ax - NX) / (PX - NX), arc)
def tailor(m, prof=None):
    Q, B = to_pose(m)
    torso = 1 - np.clip(m.W[:, ARMS].sum(1) * 1.6, 0, 1)                 # the sleeves hang where they are
    y = Q[:, 1]; dz = Q[:, 2] - Z0
    Q[:, 0] *= 1 + torso * (SX(y) - 1)
    Q[:, 2] = Z0 + dz * (1 + torso * (np.where(dz > 0, SF(y), SB(y)) - 1))
    Q = slim(Q, m.W, ['Braco', 'Antebraco', 'Mao'], ['Braco', 'Antebraco'], [0.86, 0.88, 0.92])
    Q = slim(Q, m.W, ['Coxa', 'Canela', 'Pe'], ['Coxa', 'Canela'], [0.96, 0.86, 0.97])
    # the shoulder line: down from the neck to the point of the shoulder, then round over the deltoid
    ax = np.abs(Q[:, 0])
    if prof is None:
        bins = np.arange(NX, PX + RD + 0.012, 0.008); cur = np.full(len(bins), -1.0)
        for i, bx in enumerate(bins):
            s_ = np.abs(ax - bx) < 0.008
            if s_.any(): cur[i] = Q[s_, 1].max()
        ok = cur > 0; bins, cur = bins[ok], cur[ok]
        ybins = np.arange(sy_ - 0.14, PY + 0.01, 0.01); out = np.full(len(ybins), 0.0)
        for i, by in enumerate(ybins):
            s_ = np.abs(Q[:, 1] - by) < 0.01
            if s_.any(): out[i] = ax[s_].max()
        prof = (bins, cur, ybins, out)
    bins, cur, ybins, out = prof
    top = np.interp(ax, bins, cur)
    drop = np.clip(top - top_line(np.clip(ax, NX, PX + RD)), 0, None) * ss(NX - 0.015, NX + 0.02, ax)
    Q[:, 1] -= drop * np.exp(-np.clip(top - Q[:, 1] - 0.03, 0, None) / 0.07)
    # ... and in at the sleeve head, so the arm leaves the shoulder without a corner
    lim = PX + np.sqrt(np.clip(RD ** 2 - np.clip(ybins - (PY - RD), 0, None) ** 2, 0, None))
    push = np.interp(Q[:, 1], ybins, np.clip(out - lim, 0, None), left=0, right=0)
    edge = np.interp(Q[:, 1], ybins, out, left=1, right=1)
    Q[:, 0] -= np.sign(Q[:, 0]) * push * np.exp(-np.clip(edge - np.abs(Q[:, 0]), 0, None) / 0.05)
    m.P = from_pose(Q, B)
    return prof
PROF = tailor(parts['suit'])
tailor(parts['head'], PROF)      # the skin of the neck goes down with the collar over it
# (the shoes' collars come in with the trouser legs over them)
_sh = parts['shoes']; _Q, _B = to_pose(_sh)
_sh.P = from_pose(slim(_Q, _sh.W, ['Canela', 'Pe'], ['Canela'], [0.84, 0.84]), _B)
if os.environ.get('DBG'): exec(open(os.environ['DBG']).read())
