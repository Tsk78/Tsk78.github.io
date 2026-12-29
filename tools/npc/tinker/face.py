# Run by stage2.py (shares its namespace): the head's place in the atlas and
# everything painted on it. MakeHuman's skin texture reaches this build at
# 512 px, where the whole face is about 50 px wide, so it serves only as the
# skin's broad colour. What makes it skin is made here, by position on the
# posed head (metres): colour zones, mottling, pores, lines, lips, stubble,
# and the hair, brows and moustache as strands. The same pass writes a second
# small texture for the head alone (skin_2k.png): the slope of a height field
# (pores, lines, strands) in r and g, and roughness in b.
skin_src = load(f'{A.npm}/skins/middleage_caucasian_male/textures/middleage_lightskinned_male_diffuse.png')
hl = islands(head); hi = {}
for l in np.unique(hl):
    s = hl == l; hi[l] = dict(sel=s, n=int((hl[head.tri[:, 0]] == l).sum()), c=head.P[s].mean(0), bb=bbox(head.uv[s]))
main = max(hi.values(), key=lambda d: d['n'])
mouth = [d for d in hi.values() if d['n'] > 100 and d is not main and abs(d['c'][0]) < 0.01 and d['c'][1] > 1.46]
sockets = [d for d in hi.values() if d['n'] > 100 and abs(d['c'][0]) > 0.015]
neckI = [d for d in hi.values() if d['n'] > 100 and d['c'][1] < 1.46]
kill = np.zeros(len(head.P), bool)
for d in mouth: kill |= d['sel']
for d in hi.values():
    if d['n'] <= 100: kill |= d['sel']

# The head's island, with the face given most of it: MakeHuman's unwrap spends
# two thirds of the island on the scalp. The island is stretched along both
# axes (piecewise, the joins lying under the hair), so the face lands at about
# 4.4 texels a millimetre.
RH = (1024, 0, 1024, 1620)
KX = [(0, 0), (0.327, 0.121), (1, 1)]                       # forehead to chin runs along x here
KY = [(0, 0), (0.268, 0.134), (0.733, 0.867), (1, 1)]       # ear to ear along y
def place_warp(src, box, rect, kx, ky):
    H, Wd = src.shape[:2]; u0, v0, u1, v1 = box; x, y, w, h = rect
    c0, r0, c1, r1 = int(u0 * Wd) - 2, int(v0 * H) - 2, int(np.ceil(u1 * Wd)) + 2, int(np.ceil(v1 * H)) + 2
    UP = 8
    big = np.asarray(Image.fromarray((np.clip(src, 0, 1) * 255).astype(np.uint8)).crop((c0, r0, c1, r1)).resize(((c1 - c0) * UP, (r1 - r0) * UP), Image.BICUBIC)).astype(float) / 255
    X = np.interp((np.arange(w) + 0.5) / w, [k[1] for k in kx], [k[0] for k in kx]); Y = np.interp((np.arange(h) + 0.5) / h, [k[1] for k in ky], [k[0] for k in ky])
    sx = np.clip((((u0 + X * (u1 - u0)) * Wd - c0) * UP).astype(int), 0, big.shape[1] - 1); sy = np.clip((((v0 + Y * (v1 - v0)) * H - r0) * UP).astype(int), 0, big.shape[0] - 1)
    atlas[y:y + h, x:x + w] = big[sy][:, sx]
    return lambda uv: np.stack([(x + np.interp((uv[:, 0] - u0) / (u1 - u0), [k[0] for k in kx], [k[1] for k in kx]) * w) / AT,
                                (y + np.interp((uv[:, 1] - v0) / (v1 - v0), [k[0] for k in ky], [k[1] for k in ky]) * h) / AT], 1)
remap(head, main['sel'], place_warp(skin_src, main['bb'], RH, KX, KY))
for d in neckI: remap(head, d['sel'], place(skin_src, d['bb'], (720, 1504, 300, 160)))
NECKR = [(720, 1504, 300, 160), (720, 1672, 256, 160)]
sb = (min(d['bb'][0] for d in sockets), min(d['bb'][1] for d in sockets), max(d['bb'][2] for d in sockets), max(d['bb'][3] for d in sockets))
fn = place(skin_src, sb, (720, 1672, 256, 160))
for d in sockets: remap(head, d['sel'], fn)
setcol(head, (0, 1, 0.12))
head = subset(head, ~kill[head.tri].any(1)); parts['head'] = head

# ---- what is where (posed space, metres)
pos, mk = raster(head)
head.normals(); _P = head.P; head.P = head.N; nrm, _ = raster(head); head.P = _P
inrect = np.zeros((AT, AT), bool); inrect[RH[1]:RH[1] + RH[3], RH[0]:RH[0] + RH[2]] = True
ys, xs = np.nonzero(mk & inrect)
p = pos[ys, xs]; ax = np.abs(p[:, 0]); py, pz = p[:, 1], p[:, 2]
nn = nrm[ys, xs]; nn = nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
eye = parts['eyes'].P[parts['eyes'].P[:, 0] > 0].mean(0); EY = eye[1]
lipU, lipL = LAND['lipU'], LAND['lipL']
mid = (np.abs(head.P[:, 0]) < 0.008)
NT = head.P[mid & (head.P[:, 1] > lipU[1]) & (head.P[:, 1] < EY)]; NT = NT[np.argmax(NT[:, 2])]              # the tip of the nose
CH = head.P[mid & (head.P[:, 1] < lipL[1] - 0.012) & (head.P[:, 1] > lipL[1] - 0.05)]; CH = CH[np.argmax(CH[:, 2])]   # the chin
_ec = {}
for t in head.tri:
    for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])): k = (min(e), max(e)); _ec[k] = _ec.get(k, 0) + 1
_bp = head.P[np.unique([v for e, c in _ec.items() if c == 1 for v in e])]
_bp = _bp[(np.abs(_bp[:, 0]) < 0.03) & (_bp[:, 1] > lipL[1] - 0.02) & (_bp[:, 1] < lipU[1] + 0.02) & (_bp[:, 2] > 0.1)]
MY, MXC = _bp[:, 1].mean(), np.abs(_bp[:, 0]).max()             # where the lips meet (the rim the mouth's inside was cut from), and its corners
es = (np.abs(head.P[:, 0]) > 0.074) & (head.P[:, 1] > EY - 0.092)      # the ears' outer rims stand clear of the skull
earv = np.abs(head.P)[es]; earv[:, 2] = head.P[es, 2]
ear_lo, ear_hi = earv.min(0) - np.array([0, 0.012, 0.006]), earv.max(0) + np.array([0, 0.004, 0.004])
print('eye', eye.round(3), 'ear', ear_lo.round(3), ear_hi.round(3), 'lipU', lipU.round(3), 'lipL', lipL.round(3), 'nose', NT.round(3), 'chin', CH.round(3))
front = ss(0.02, 0.09, pz)
g2 = lambda cx, cy, rx, ry: np.exp(-(((ax - cx) / rx) ** 2 + ((py - cy) / ry) ** 2))     # a soft patch on the face, mirrored
def crease(pts, w):
    """nearness (0..1) to a line drawn on the face (x mirrored, y), w its half width"""
    d = np.full(len(ax), 1e9)
    for (x0, y0), (x1, y1) in zip(pts[:-1], pts[1:]):
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((ax - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy), 0, 1)
        d = np.minimum(d, np.hypot(ax - x0 - t * dx, py - y0 - t * dy))
    return np.exp(-(d / w) ** 2)
def cells(f, seed=0.0):
    """dots on a jittered grid about 1/f apart: 0..1 at each point, 1 at a dot's centre"""
    q = (p + seed) * f; i = np.floor(q); fr = q - i
    hsh = lambda a, k: (np.sin(a[:, 0] * 127.1 + a[:, 1] * 311.7 + a[:, 2] * 74.7 + k) * 43758.5453) % 1.0
    c = np.stack([0.25 + 0.5 * hsh(i, k) for k in (1.0, 2.0, 3.0)], 1)
    return np.clip(1 - np.linalg.norm(fr - c, axis=1) / 0.42, 0, 1), hsh(i, 4.0)

base = atlas[ys, xs].copy()
hgt = np.zeros(len(p)); rough = np.full(len(p), 0.56)

# ---- skin
lowf = Image.fromarray((np.clip(atlas[RH[1]:RH[1] + RH[3], RH[0]:RH[0] + RH[2]], 0, 1) * 255).astype(np.uint8))
# the lips, from what the source paints red there
rg = base[:, 0] / np.maximum(base[:, 1], 0.05)
lipw = np.exp(-((ax / 0.034) ** 4 + ((py - MY) / 0.02) ** 4)) * (pz > NT[2] - 0.05)
TINT = np.array([0.97, 0.955, 0.94])
def tone(c):
    l = c.mean(-1, keepdims=True); return (c * 0.86 + l * 0.14) * TINT        # MakeHuman's skin is a shade too orange
skc = tone(base)
# colour zones: the brow sallow, the middle of the face ruddy, the jaw cool
zone_brow = ss(EY + 0.018, EY + 0.04, py) * front
zone_jaw = ss(NT[1] - 0.004, NT[1] - 0.03, py) * front
skc *= 1 + zone_brow[:, None] * np.array([0.01, 0.0, -0.05])
m1 = vnoise(p, (70, 70, 70)) - 0.5; m2 = vnoise(p + 3.1, (220, 220, 220)) - 0.5; m3 = vnoise(p + 7.7, (800, 800, 800)) - 0.5
flush = (g2(0.046, EY - 0.034, 0.026, 0.022) * 0.20 + g2(0.0, NT[1] + 0.004, 0.016, 0.02) * 0.20 * (pz > NT[2] - 0.03)
         + g2(0.0, CH[1], 0.02, 0.012) * 0.06) * front + ((ax > ear_lo[0] - 0.004) & (py > ear_lo[1])) * 0.17
flush = np.clip(flush * (1 + 1.6 * m1 + 0.8 * m2), 0, 0.4)
skc = skc * (1 - flush[:, None]) + skc * np.array([1.07, 0.74, 0.70]) * flush[:, None]
mott = 0.5 * m1 + 0.35 * m2 + 0.25 * m3                                     # blood nearer or further under the skin
skc *= 1 + mott[:, None] * np.array([0.03, 0.085, 0.10])
# under the eye and in the socket: thinner, darker skin
under = g2(eye[0] + 0.002, EY - 0.014, 0.017, 0.007) * front
socket = g2(eye[0], EY + 0.006, 0.02, 0.011) * front
skc = skc * (1 - 0.14 * under[:, None]) + np.array([0.42, 0.30, 0.33]) * 0.14 * under[:, None]
skc *= 1 - socket[:, None] * np.array([0.05, 0.10, 0.10])
# surfaces that face down sit in their own shade: under the nose, the lip, the chin
down = ss(-0.25, -0.8, nn[:, 1]) * front * ss(NT[1] + 0.012, NT[1] + 0.002, py)
skc *= 1 - 0.22 * down[:, None] * np.array([0.85, 1.0, 1.0])
# pores: densest and largest on the nose and the cheeks beside it
porez = np.clip(0.35 + g2(0.0, NT[1] + 0.008, 0.03, 0.03) * 0.9 + g2(0.04, EY - 0.035, 0.03, 0.03) * 0.6 + zone_brow * 0.25, 0, 1.2) * front
pd, pr = cells(2300.0); pore = pd * (pr < 0.55) * porez
skc *= 1 - 0.13 * pore[:, None] * np.array([0.8, 1.0, 1.0])
hgt -= 70e-6 * pore
# the skin's own grain: fine crossing furrows
gr = np.abs(vnoise(p + 1.3, (1500, 1500, 1500)) - 0.5) * 2; gr2 = np.abs(vnoise(p + 9.1, (640, 640, 640)) - 0.5) * 2
hgt += 34e-6 * (gr - 0.5) + 30e-6 * (gr2 - 0.5)
skc *= 1 + 0.035 * (gr[:, None] - 0.5)
# lines of a man near fifty: across the brow, between the brows, at the eyes' corners, from nose to mouth
wav = lambda k: 0.0016 * np.sin(ax * 95 + k) + 0.0012 * (vnoise(p + k, (60, 60, 60)) - 0.5)
lines = np.zeros(len(p))
for k, (dy, dep, half) in enumerate([(0.036, 0.9, 0.048), (0.046, 1.0, 0.05), (0.056, 0.7, 0.042)]):
    lines += dep * np.exp(-((py - (EY + dy + wav(k * 2.1))) / 0.0007) ** 2) * ss(half, half - 0.018, ax) * (0.6 + 0.8 * vnoise(p + k, (40, 40, 40)))
lines += 0.5 * crease([(0.0058, EY + 0.014), (0.0048, EY + 0.021), (0.0052, EY + 0.026)], 0.0008) * (0.5 + vnoise(p, (150, 150, 150)))
for a_, l_ in ((0.25, 0.012), (-0.2, 0.013), (-0.62, 0.011)):
    x0, y0 = eye[0] + 0.0185, EY - 0.001
    lines += 0.7 * crease([(x0, y0), (x0 + l_ * np.cos(a_), y0 + l_ * np.sin(a_))], 0.00055) * ss(0.0, 0.006, ax - x0 + 0.002)
lines += 0.45 * crease([(eye[0] - 0.012, EY - 0.0125), (eye[0] - 0.004, EY - 0.0155), (eye[0] + 0.004, EY - 0.016), (eye[0] + 0.012, EY - 0.014)], 0.0009)
fold = crease([(0.0165, NT[1] - 0.001), (0.024, NT[1] - 0.014), (0.0295, MY + 0.002), (0.031, MY - 0.01)], 0.0016)
lines = lines * front; fold = fold * front
hgt -= 210e-6 * lines + 420e-6 * fold
skc *= 1 - (0.08 * np.clip(lines, 0, 1) + 0.08 * fold)[:, None] * np.array([0.8, 1.0, 1.0])
# lips: a muted rose, creased across, darker where they meet
lip = np.clip(ss(1.33, 1.5, rg) * lipw * 1.2 + np.exp(-((py - MY) / 0.0045) ** 2) * ss(0.026, 0.019, ax) * (pz > NT[2] - 0.05), 0, 1)
lcr = vnoise(np.stack([p[:, 0] * 2600, p[:, 1] * 260, p[:, 2] * 300], 1), (1, 1, 1))
lipc = np.array([0.69, 0.44, 0.41]) * (0.86 + 0.28 * lcr[:, None]) * (1 - 0.25 * np.exp(-((py - MY) / 0.0035) ** 2))[:, None]
skc = skc * (1 - 0.7 * lip[:, None]) + lipc * 0.7 * lip[:, None]
hgt += lip * 130e-6 * (lcr - 0.5)
seam = np.exp(-((py - (MY - 0.0006 + 0.0012 * np.cos(ax * 60))) / 0.0013) ** 2) * ss(0.027, 0.02, ax) * (pz > NT[2] - 0.045)
skc *= 1 - 0.62 * seam[:, None]
# beard shadow: the hairs themselves, cut short, under the skin of the jaw and the upper lip
shade = ss(NT[1] - 0.006, NT[1] - 0.026, py) * ss(0.0, 0.05, pz) * (1 - 0.85 * lip) * ss(ear_lo[1] - 0.05, ear_lo[1] - 0.02, py + pz * 0.35 + 0.02)
shade = np.clip(shade * (0.75 + 0.5 * vnoise(p, (50, 50, 50))), 0, 1)
sd, sr = cells(1700.0, 5.0); stub = sd * (sr < 0.7) * shade
skc = skc * (1 - 0.10 * shade[:, None]) + np.array([0.36, 0.36, 0.40]) * 0.10 * shade[:, None]
skc = skc * (1 - 0.34 * stub[:, None]) + np.array([0.16, 0.14, 0.14]) * 0.34 * stub[:, None]
hgt += 45e-6 * stub
# how it shines: the brow, nose and chin carry more oil; the cheeks and jaw are drier
tz = np.clip(g2(0.0, EY + 0.04, 0.035, 0.03) + g2(0.0, NT[1] + 0.012, 0.014, 0.03) * (pz > NT[2] - 0.03) + 0.7 * g2(0.0, CH[1] + 0.004, 0.016, 0.012), 0, 1) * front
rough = rough - 0.11 * tz + 0.06 * shade - 0.06 * under + 0.05 * (m2 * 2) + 0.05 * pore
rough = rough * (1 - lip) + (0.40 + 0.1 * lcr) * lip + 0.3 * seam
atlas[ys, xs] = np.clip(skc, 0, 1)
# (the neck's other islands come from elsewhere on the source: brought to the colour of the skin they touch)
_cell = lambda P: set(map(tuple, np.floor(P / 0.012).astype(int)))
_main = {}
for c_, v_ in zip(map(tuple, np.floor(p / 0.012).astype(int)), np.clip(skc, 0, 1)): _main.setdefault(c_, v_)
for (x_, y_, w_, h_) in NECKR:
    r_ = tone(atlas[y_:y_ + h_, x_:x_ + w_]); m_ = mk[y_:y_ + h_, x_:x_ + w_]
    if not m_.any(): continue
    near = [_main[c_] for c_ in _cell(pos[y_:y_ + h_, x_:x_ + w_][m_]) if c_ in _main]
    if len(near) > 20: atlas[y_:y_ + h_, x_:x_ + w_] = np.clip(r_ * (np.mean(near, 0) / r_[m_].mean(0)), 0, 1)

# ---- hair: dark, greying at the temples; the hairline by azimuth round the head
def hair_at(p):
    """0..1: how much of each point of the head (posed space) is under hair; also the sideburn part and the azimuth"""
    ax = np.abs(p[:, 0])
    phi = np.degrees(np.arctan2(ax, p[:, 2] - zc))
    ET = ear_hi[1] + 0.001
    line = np.interp(phi, [0, 25, 50, 68, 80, 100, 112, 128, 150, 180], [EY + 0.068, EY + 0.068, EY + 0.05, EY + 0.036, ET, ET, EY - 0.01, EY - 0.05, EY - 0.066, EY - 0.07])
    # single hairs break the edge: fine streaks that run with the hair
    jit = (vnoise(p, (70, 25, 70)) - 0.5) * 0.008 + (vnoise(p, (700, 60, 700)) - 0.5) * 0.006 + (vnoise(p + 2.0, (1500, 110, 1500)) - 0.5) * 0.007
    is_ear = (ax > 0.0715) & (p[:, 1] > ear_lo[1] - 0.003) & (p[:, 1] < ear_hi[1] - 0.003) & (p[:, 2] < ear_hi[2] + 0.003) & (p[:, 2] > ear_lo[2] + 0.005)
    hair = ss(-0.004, 0.004, p[:, 1] - line + jit)
    sb_ = ss(ear_hi[2] - 0.002, ear_hi[2] + 0.003, p[:, 2]) * ss(ear_hi[2] + 0.021, ear_hi[2] + 0.013, p[:, 2] + jit) * ss(ear_lo[1] + 0.016, ear_lo[1] + 0.026, p[:, 1] + jit) * (p[:, 1] < EY + 0.045) * (ax > 0.045)
    return np.maximum(hair, sb_) * (~is_ear), sb_, phi
hair, sb_, phi = hair_at(p)
hv = hair_at(head.P)[0]                         # (hair is matt: the vertices under it leave the skin's sheen and scatter behind)
head.col = head.col * (1 - hv[:, None]) + np.array([0.0, 0.12, 0.0]) * hv[:, None]
st1 = vnoise(p, (1500, 70, 1500)); st2 = vnoise(p + 4.0, (900, 40, 900)); st3 = vnoise(p + 8.0, (260, 18, 260))
strand = st1 * 0.45 + st2 * 0.35 + st3 * 0.2
grey = np.clip(ss(35, 70, phi) * ss(140, 100, phi) * ss(EY + 0.075, EY + 0.0, py) * 0.8 + sb_ * ss(EY + 0.04, EY + 0.02, py) * 0.45, 0, 0.9) * (0.4 + 0.9 * vnoise(p, (900, 60, 900)))
grey = np.clip(grey + 0.3 * ss(0.7, 0.8, st2) * ss(0.2, 0.5, grey + 0.2), 0, 0.95)       # and single white hairs
hc_ = (np.array([0.115, 0.09, 0.075])[None] * (0.4 + 1.2 * strand[:, None])) * (1 - grey[:, None]) + np.array([0.55, 0.55, 0.57])[None] * (0.45 + 0.8 * strand[:, None]) * grey[:, None]
atlas[ys, xs] = atlas[ys, xs] * (1 - hair[:, None] * 0.97) + hc_ * hair[:, None] * 0.97
hgt = hgt * (1 - hair) + hair * (320e-6 * (st1 - 0.5) + 420e-6 * (st2 - 0.5) + 500e-6 * (st3 - 0.5))
rough = rough * (1 - hair) + hair * (0.50 + 0.2 * (1 - strand))

def tuft(u, w, ang, fine, coarse, seed):
    """strands lying at an angle that turns along u (0..1): returns 0..1, high on a hair"""
    ca, sa = np.cos(ang), np.sin(ang)
    s_ = ax * ca + py * sa; t_ = -ax * sa + py * ca
    q = np.stack([s_ * coarse, t_ * fine, pz * 40 + seed], 1)
    return vnoise(q, (1, 1, 1)) * 0.65 + vnoise(q * np.array([0.5, 0.45, 1]) + 11.0, (1, 1, 1)) * 0.35
# eyebrows: hairs, not a painted bar; they start upright by the nose and lie over toward the temple
u = np.clip((ax - 0.007) / 0.052, 0, 1)
by = EY + 0.0185 + 0.0065 * np.sin(u * np.pi * 0.7) - 0.0035 * u * u
th = 0.0062 - 0.0034 * u
bh = tuft(u, None, np.radians(62) * (1 - u) ** 1.5 + np.radians(8) - np.radians(14) * u, 1500, 300, 1.0)
edge = ss(th, th * 0.1, np.abs(py - by) + (bh - 0.5) * 0.004)
brow = edge * ss(0.004, 0.012, ax + (bh - 0.5) * 0.004) * ss(0.060, 0.045, ax + (bh - 0.5) * 0.006) * (pz > 0.085) * ss(0.36, 0.60, bh + 0.5 * edge - 0.10 * u)
bcol = (np.array([0.20, 0.155, 0.125]) * (1 - 0.35 * u[:, None]) + np.array([0.42, 0.41, 0.41]) * 0.35 * u[:, None]) * (0.7 + 0.6 * bh[:, None])
brow = np.clip(brow, 0, 0.84)
atlas[ys, xs] = atlas[ys, xs] * (1 - brow[:, None]) + bcol * brow[:, None]
atlas[ys, xs] *= 1 - 0.10 * (edge * (1 - brow) * front * ss(0.004, 0.012, ax) * ss(0.058, 0.046, ax))[:, None]                 # the skin under them shows through, a little shaded
hgt += brow * 110e-6 * bh; rough = rough * (1 - brow) + 0.78 * brow
# the moustache: full under the nose, combed out and down to the corners of the mouth
mu = np.clip(ax / (MXC + 0.009), 0, 1)
mtop = NT[1] - 0.0095 - 0.0065 * mu ** 2.2; mbot = MY + 0.0052 - 0.0078 * mu ** 1.6
mh = tuft(mu, None, -np.radians(58) + np.radians(26) * mu, 1450, 240, 5.0)
mo = ss(-0.0008, 0.0016, mtop - py + (mh - 0.5) * 0.003) * ss(-0.0008, 0.0014, py - mbot + (mh - 0.5) * 0.004) * ss(MXC + 0.011, MXC + 0.004, ax + (mh - 0.5) * 0.005) * (pz > NT[2] - 0.05)
mden = np.clip(mo * ss(0.24, 0.52, mh + 0.22 * mo), 0, 0.95)
mcol = np.array([0.14, 0.11, 0.092])[None] * (0.55 + 0.95 * mh[:, None]) * 0.72 + np.array([0.52, 0.52, 0.54])[None] * 0.28 * (0.3 + 1.0 * (mh[:, None] > 0.62))
atlas[ys, xs] = atlas[ys, xs] * (1 - mden[:, None]) + mcol * mden[:, None]
hgt += mo * (700e-6 + 380e-6 * (mh - 0.5)); rough = rough * (1 - mden) + 0.62 * mden
# lashes: a dark line where the lids meet the eye, heavier on the upper lid
de = np.sqrt((ax - eye[0]) ** 2 + (py - eye[1]) ** 2 * 3.2 + (pz - eye[2]) ** 2 * 0.2)
lash = ss(0.0148, 0.012, de) * (pz > eye[2] - 0.004) * (0.34 + 0.3 * (py > EY))
atlas[ys, xs] = atlas[ys, xs] * (1 - lash[:, None]) + np.array([0.09, 0.065, 0.055]) * lash[:, None]

# ---- the detail texture of the head's rect: slopes of the height field along u and v, and roughness
Hm = np.zeros((AT, AT)); Hm[ys, xs] = hgt; valid = np.zeros((AT, AT), bool); valid[ys, xs] = True
def slope(axis):
    a_ = np.roll(Hm, -1, axis); b_ = np.roll(Hm, 1, axis)
    ok = valid & np.roll(valid, -1, axis) & np.roll(valid, 1, axis)
    dist = np.linalg.norm(np.roll(pos, -1, axis) - np.roll(pos, 1, axis), axis=2)
    return np.where(ok & (dist > 1e-6) & (dist < 0.004), (a_ - b_) / np.maximum(dist, 1e-6), 0.0)
GMAX = 0.8
skin_detail = np.zeros((AT, AT, 3)); skin_detail[..., 0] = 0.5 + 0.5 * np.clip(slope(1) / GMAX, -1, 1); skin_detail[..., 1] = 0.5 + 0.5 * np.clip(slope(0) / GMAX, -1, 1)
skin_detail[..., 2] = 0.56; skin_detail[ys, xs, 2] = np.clip(rough, 0.2, 0.95)
skin_detail = skin_detail[RH[1]:RH[1] + RH[3], RH[0]:RH[0] + RH[2]]
meta_face = {'rect': [RH[0] / AT, RH[1] / AT, RH[2] / AT, RH[3] / AT], 'gmax': GMAX}

# ---- eyes: MakeHuman's eye texture is 256 px for both eyes; the irises are redrawn over it at twice that
def paint_eyes(src):
    el = src.mean(-1); sat = src.max(-1) - src.min(-1)
    iris = (np.clip((sat - 0.1) / 0.1, 0, 1) * np.clip((0.6 - el) / 0.1, 0, 1)) > 0.5
    N = 768
    out = np.asarray(Image.fromarray((src * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC)).astype(float) / 255
    yy, xx = np.mgrid[0:N, 0:N] + 0.5
    lab = islands_img(iris)
    for l in np.unique(lab[lab > 0]):
        m_ = lab == l
        if m_.sum() < 200: continue
        iy, ix = np.nonzero(m_); k = N / src.shape[0]
        cx, cy, R = ix.mean() * k + k / 2, iy.mean() * k + k / 2, np.sqrt(m_.sum() / np.pi) * k * 1.04
        r = np.hypot(xx - cx, yy - cy) / R; th_ = np.arctan2(yy - cy, xx - cx)
        q = np.stack([th_ * 14, r * 2.2, np.full_like(r, l * 3.0)], -1).reshape(-1, 3)
        q[:, 0] = np.where(q[:, 0] < 0, q[:, 0] + 2 * np.pi * 14, q[:, 0])
        fib = (vnoise(q, (1, 1, 1)) * 0.55 + vnoise(q * np.array([2.6, 1.6, 1]) + 5.0, (1, 1, 1)) * 0.45).reshape(N, N)
        blot = vnoise(np.stack([xx / R * 3.1, yy / R * 3.1, np.full_like(r, l * 1.0)], -1).reshape(-1, 3), (1, 1, 1)).reshape(N, N)
        amber, deep, gold = np.array([0.62, 0.40, 0.16]), np.array([0.22, 0.13, 0.06]), np.array([0.80, 0.60, 0.26])
        t_ = np.clip((r - 0.36) / 0.6, 0, 1)[..., None]
        c = (deep * (1 - t_) + amber * t_) * (0.55 + 0.9 * fib[..., None]) ; c = c * (1 - 0.35 * ss(0.36, 0.5, r) * ss(0.62, 0.5, r))[..., None] + gold * (0.5 * ss(0.36, 0.5, r) * ss(0.62, 0.5, r) * fib * (0.6 + 0.8 * blot))[..., None]
        c = c * (1 - 0.72 * ss(0.8, 1.0, r))[..., None]                                  # the dark ring at the iris's rim
        c = c * (1 - ss(0.37, 0.33, r))[..., None] + np.array([0.012, 0.01, 0.01]) * ss(0.37, 0.33, r)[..., None]     # the pupil
        a_ = ss(1.07, 0.97, r)[..., None]
        # the white: not white; warmer and darker away from the iris, where the lids shade it, with a few vessels
        ves = np.clip(1 - np.abs(vnoise(np.stack([xx / R * 2.3, yy / R * 2.3, np.full_like(r, 9.0 + l)], -1).reshape(-1, 3), (1, 1, 1)).reshape(N, N) - 0.5) * 16, 0, 1) * ss(1.2, 2.2, r)
        wh = np.array([0.90, 0.89, 0.875]) * (1 - 0.22 * ss(1.1, 2.6, r))[..., None] * np.array([1.0, 0.97, 0.95]) ** ss(1.1, 2.6, r)[..., None]
        wh = wh * (1 - 0.3 * ves[..., None]) + np.array([0.62, 0.25, 0.22]) * 0.3 * ves[..., None]
        near = (r < 3.2)[..., None]
        out = np.where(near, wh * (1 - a_) + c * a_, out)
    return np.clip(out, 0, 1)
def islands_img(mask):
    """labels of the 4-connected blobs of a small boolean image"""
    lab = np.zeros(mask.shape, int); n = 0
    for y0, x0 in zip(*np.nonzero(mask)):
        if lab[y0, x0]: continue
        n += 1; stack = [(y0, x0)]; lab[y0, x0] = n
        while stack:
            y_, x_ = stack.pop()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy_, xx_ = y_ + dy, x_ + dx
                if 0 <= yy_ < mask.shape[0] and 0 <= xx_ < mask.shape[1] and mask[yy_, xx_] and not lab[yy_, xx_]: lab[yy_, xx_] = n; stack.append((yy_, xx_))
    return lab
