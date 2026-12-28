# Second half of build_tinker.py (run by it; shares its namespace): the
# tailcoat cut, tails, hat, watch chain, pocket square, the texture atlas and
# its painting, and the export for pack.mjs.
from PIL import Image, ImageFilter
rng = np.random.default_rng(7)
srgb = lambda h: np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255
VERMILION = srgb(0xe0391c)

def islands(m):
    n = len(m.P); par = np.arange(n)
    def find(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for a, b, c in m.tri:
        ra = find(a); par[find(b)] = ra; par[find(c)] = ra
    return np.array([find(a) for a in range(n)])

def subset(m, keep_tri):
    """a copy of m with only the triangles in the mask"""
    tri = m.tri[keep_tri]; used = np.unique(tri); re = -np.ones(len(m.P), int); re[used] = np.arange(len(used))
    o = Mesh.__new__(Mesh)
    o.P, o.rest, o.uv, o.W, o.src = m.P[used], m.rest[used], m.uv[used], m.W[used], m.src[used]
    o.tri = re[tri].astype(np.uint32); o.col = None if m.col is None else m.col[used]; o.N = None
    return o

def clip(m, f):
    """keep the side of m where f > 0 (f: one value per vertex), splitting the triangles that cross"""
    P, R, UV, Wt, SRC = [list(x) for x in (m.P, m.rest, m.uv, m.W, m.src)]
    COL = None if m.col is None else list(m.col)
    nsrc = [int(m.src.max()) + 1]; cache, skey = {}, {}
    def cut(a, b):
        k = (min(a, b), max(a, b))
        if k in cache: return cache[k]
        t = f[a] / (f[a] - f[b])
        for L, A_ in ((P, m.P), (R, m.rest), (UV, m.uv), (Wt, m.W)): L.append(A_[a] * (1 - t) + A_[b] * t)
        if COL is not None: COL.append(m.col[a])
        sk = (min(m.src[a], m.src[b]), max(m.src[a], m.src[b]))
        if sk not in skey: skey[sk] = nsrc[0]; nsrc[0] += 1
        SRC.append(skey[sk]); cache[k] = len(P) - 1
        return cache[k]
    tri = []
    for t in m.tri:
        ins = [f[i] > 0 for i in t]
        if all(ins): tri.append(tuple(t)); continue
        if not any(ins): continue
        poly = []
        for k in range(3):
            a, b = int(t[k]), int(t[(k + 1) % 3])
            if f[a] > 0: poly.append(a)
            if (f[a] > 0) != (f[b] > 0): poly.append(cut(a, b))
        for k in range(1, len(poly) - 1): tri.append((poly[0], poly[k], poly[k + 1]))
    o = Mesh.__new__(Mesh)
    o.P, o.rest, o.uv, o.W, o.src = np.array(P), np.array(R), np.array(UV), np.array(Wt), np.array(SRC)
    o.col = None if COL is None else np.array(COL); o.tri = np.array(tri, np.uint32); o.N = None
    return subset(o, np.ones(len(o.tri), bool))

def raw_mesh(P, tri, uv, W, col):
    o = Mesh.__new__(Mesh)
    o.P = np.array(P, float); o.rest = o.P.copy(); o.tri = np.array(tri, np.uint32); o.uv = np.array(uv, float)
    o.W = W; o.src = np.arange(len(o.P)); o.col = np.tile(np.array(col, float), (len(o.P), 1)); o.N = None
    return o

def merge(ms):
    o = Mesh.__new__(Mesh); off = 0; soff = 0; tris = []; srcs = []
    for m in ms:
        tris.append(m.tri + off); srcs.append(m.src + soff); off += len(m.P); soff += int(m.src.max()) + 1
    o.P = np.concatenate([m.P for m in ms]); o.rest = np.concatenate([m.rest for m in ms]); o.uv = np.concatenate([m.uv for m in ms])
    o.W = np.concatenate([m.W for m in ms]); o.col = np.concatenate([m.col for m in ms]); o.tri = np.concatenate(tris).astype(np.uint32); o.src = np.concatenate(srcs); o.N = None
    return o

# masks, as a vertex colour: r cloth weave, g skin, b gloss (1 = metal)
def setcol(m, c): m.col = np.tile(np.array(c, float), (len(m.P), 1))

# --------------------------------------------------------------- the atlas
AT = 2048
atlas = np.zeros((AT, AT, 3))
def load(path): return np.asarray(Image.open(path).convert('RGB')).astype(float) / 255
def place(src, box, rect):
    """src image region box (u0, v0, u1, v1 in 0..1) -> atlas rect (x, y, w, h); returns the uv transform"""
    H, Wd = src.shape[:2]; u0, v0, u1, v1 = box; x, y, w, h = rect
    crop = Image.fromarray((np.clip(src, 0, 1) * 255).astype(np.uint8)).crop((int(u0 * Wd), int(v0 * H), int(np.ceil(u1 * Wd)), int(np.ceil(v1 * H))))
    b = (int(u0 * Wd) / Wd, int(v0 * H) / H, int(np.ceil(u1 * Wd)) / Wd, int(np.ceil(v1 * H)) / H)
    atlas[y:y + h, x:x + w] = np.asarray(crop.resize((w, h), Image.LANCZOS)).astype(float) / 255
    return lambda uv: np.stack([(x + (uv[:, 0] - b[0]) / (b[2] - b[0]) * w) / AT, (y + (uv[:, 1] - b[1]) / (b[3] - b[1]) * h) / AT], 1)
def bbox(uv, pad=0.004): return (uv[:, 0].min() - pad, uv[:, 1].min() - pad, uv[:, 0].max() + pad, uv[:, 1].max() + pad)
def remap(m, sel, fn): m.uv[sel] = fn(m.uv[sel])
# flat colours
SW = {}; SWR = (1728, 960, 320, 320)
def swatch(name, rgb):
    i = len(SW); x = SWR[0] + (i % 5) * 64; y = SWR[1] + (i // 5) * 64
    atlas[y:y + 64, x:x + 64] = rgb; SW[name] = ((x + 32) / AT, (y + 32) / AT); return SW[name]

def raster(m, sel_tri=None):
    """atlas-space maps of a part: posed position per texel and a coverage mask"""
    pos = np.zeros((AT, AT, 3)); mask = np.zeros((AT, AT), bool)
    tris = m.tri if sel_tri is None else m.tri[sel_tri]
    for t in tris:
        uv = m.uv[t] * AT; p = m.P[t]
        x0, y0 = np.floor(uv.min(0)).astype(int) - 1; x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, AT - 1), min(y1, AT - 1)
        if x1 <= x0 or y1 <= y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (uv[1, 1] - uv[2, 1]) * (uv[0, 0] - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (uv[0, 1] - uv[2, 1])
        if abs(d) < 1e-9: continue
        a_ = ((uv[1, 1] - uv[2, 1]) * (X - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (Y - uv[2, 1])) / d
        b_ = ((uv[2, 1] - uv[0, 1]) * (X - uv[2, 0]) + (uv[0, 0] - uv[2, 0]) * (Y - uv[2, 1])) / d
        c_ = 1 - a_ - b_
        ins = np.minimum(np.minimum(a_, b_), c_) >= -0.35      # a little past the edges, so seams have no gaps
        sub = pos[y0:y1 + 1, x0:x1 + 1]; sm = mask[y0:y1 + 1, x0:x1 + 1]
        new = ins & (~sm | (np.minimum(np.minimum(a_, b_), c_) >= 0))
        sub[new] = (a_[..., None] * p[0] + b_[..., None] * p[1] + c_[..., None] * p[2])[new]; sm |= ins
    return pos, mask

def vnoise(p, f):
    """value noise on 3D points p (..., 3) at frequencies f (3,), 0..1"""
    q = p * np.array(f); i = np.floor(q).astype(np.int64); t = q - i; t = t * t * (3 - 2 * t)
    def h(ix, iy, iz):
        n = (ix * 374761393 + iy * 668265263 + iz * 2147483647) & 0xffffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffff) / 65535.0
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (t[..., 0] if dx else 1 - t[..., 0]) * (t[..., 1] if dy else 1 - t[..., 1]) * (t[..., 2] if dz else 1 - t[..., 2])
                out = out + w * h(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz)
    return out

# ------------------------------------------------------------- suit
suit = parts['suit']; lab = islands(suit)
suit_src = load(f'{A.npm}/proxies/clothes/male_elegantsuit01/textures/male_elegantsuit01_diffuse.png')
isl = {}
for l in np.unique(lab):
    s = lab == l; uvc = suit.uv[s]
    c = suit_src[np.clip((uvc[:, 1] * 512).astype(int), 0, 511), np.clip((uvc[:, 0] * 512).astype(int), 0, 511)].mean()
    isl[l] = dict(sel=s, n=int((lab[suit.tri[:, 0]] == l).sum()), c=suit.P[s].mean(0), lo=suit.P[s].min(0), hi=suit.P[s].max(0), lum=c)
setcol(suit, (1, 0, 0.0))
front_cut = 0.985
def cut_line(P):
    th = np.arctan2(np.abs(P[:, 0]), P[:, 2])
    return front_cut - (front_cut - 0.78) * ss(np.radians(58), np.radians(118), th)
f = np.ones(len(suit.P)); drop = np.zeros(len(suit.P), bool)
for l, d in isl.items():
    s = d['sel']
    if d['lum'] > 0.4: suit.col[s] = (0.25, 0, 0.05)                            # shirt, collar, cuffs, tie: cotton
    elif d['n'] < 80: suit.col[s] = (0, 0, 0.7)                                 # buttons
    body_panel = d['n'] > 1200 and d['hi'][1] > 1.3 and abs(d['c'][0]) < 0.2    # the jacket's back and fronts
    if body_panel: f[s] = suit.P[s, 1] - cut_line(suit.P[s])
    if d['n'] < 80 and abs(d['c'][0]) < 0.05 and d['c'][1] < front_cut: drop |= s   # the lower front button goes with the skirt
jacket_back = max((d for d in isl.values() if d['n'] > 1200 and d['c'][2] < 0), key=lambda d: d['n'])['sel'].copy()
JB = suit.P[jacket_back]; JBW = suit.W[jacket_back]
JF = suit.P[~jacket_back & (suit.P[:, 2] > 0.05) & (np.abs(suit.P[:, 0]) < 0.2) & (suit.P[:, 1] > 0.98)]; JFW = suit.W[~jacket_back & (suit.P[:, 2] > 0.05) & (np.abs(suit.P[:, 0]) < 0.2) & (suit.P[:, 1] > 0.98)]
suit_uv0 = suit.uv.copy()
suit = subset(suit, ~drop[suit.tri].any(1)); f = f[np.unique(parts['suit'].tri[~drop[parts['suit'].tri].any(1)])]
suit = clip(suit, f)
to_suit = place(suit_src, (0, 0, 1, 1), (0, 0, 1024, 1024))
suit.uv = to_suit(suit.uv)
# the tie: the striped island beside the shirt front, repainted in vermilion
ty0, ty1, tx0, tx1 = 0, int(0.2 * 1024), int(0.33 * 1024), int(0.52 * 1024)
reg = atlas[ty0:ty1, tx0:tx1]
blue = (reg[..., 2] - reg[..., 0] > 0.035)
tie = np.asarray(Image.fromarray((blue * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(15)).filter(ImageFilter.MinFilter(13)).filter(ImageFilter.GaussianBlur(1.5))).astype(float) / 255
lum = reg.mean(-1, keepdims=True)
stripe = np.clip((lum - 0.35) * 2.2, 0, 1)
tiec = VERMILION * (0.45 + 0.4 * (1 - stripe)) + np.array([0.9, 0.82, 0.7]) * stripe * 0.55
reg[:] = reg * (1 - tie[..., None]) + tiec * tie[..., None]
# the wool: the source is one flat charcoal, too dark to read in a world drawn in glyphs. The coat goes
# to a deep indigo, the trousers to the dove grey of morning dress with a fine stripe down the leg.
COAT, TROUSER = np.array([0.15, 0.185, 0.30]), np.array([0.43, 0.43, 0.47])
wool = atlas[:1024, :1024]; wl = wool.mean(-1); dark = wl < 0.33
ref = np.median(wl[dark & (wl > 0.03)])
shade = np.clip(wl / ref, 0.25, 2.0)[..., None] ** 0.85
legs = np.zeros((1024, 1024), bool); legs[484:, :760] = True
xx = np.arange(1024)[None, :].repeat(1024, 0)
stripe = 0.86 + 0.14 * np.clip(np.cos(xx * 2 * np.pi / 10.0) * 2.5 + 1.0, 0, 1)
fleck = 1 + (rng.random((1024, 1024, 1)) - 0.5) * 0.08
wool[:] = np.where(dark[..., None], np.clip(np.where(legs[..., None], TROUSER * stripe[..., None] * np.clip(shade, 0.8, 1.25), COAT * shade) * fleck, 0, 1), wool)
parts['suit'] = suit

# ------------------------------------------------------------- tails
coat_rgb = COAT * 0.95
uv_coat, uv_line = swatch('coat', coat_rgb), swatch('lining', VERMILION * 0.8)
uv_silk, uv_band, uv_gold = swatch('silk', np.array([0.035, 0.037, 0.045])), swatch('band', VERMILION * 0.85), swatch('gold', np.array([0.92, 0.7, 0.3]))
uv_glove, uv_red = swatch('glove', np.array([0.8, 0.77, 0.7])), swatch('red', VERMILION)
def back_z(x, y):
    yy = max(y, 0.84)
    w = np.exp(-(((JB[:, 0] - x) ** 2 + (JB[:, 1] - yy) ** 2) / 0.018 ** 2))
    z = (w * JB[:, 2]).sum() / max(w.sum(), 1e-9)
    t = max(0.0, 0.84 - y) / 0.34
    return z - 0.008 - 0.055 * t ** 1.3
def near_w(p):
    return JBW[np.argmin(((JB - p) ** 2).sum(1))]
def tail(sgn):
    R, C = 15, 8; Gd = []
    for r in range(R):
        t = r / (R - 1); y = 1.035 - (1.035 - 0.5) * t ** 0.9
        x0 = 0.004 + 0.022 * ss(0.12, 1, t); x1 = 0.168 - 0.085 * t ** 1.2 + 0.012 * np.sin(t * 3.0)
        row = []
        for c in range(C):
            u = c / (C - 1); x = x0 + (x1 - x0) * u
            fold = 0.012 * ss(0.3, 1, t) * np.cos(u * 7.0 + 1.3 + sgn) * (0.4 + 0.6 * u)
            row.append(np.array([sgn * x, y - 0.03 * t * (1 - u) ** 2 * 0 - 0.035 * t * u ** 2, back_z(x, y) + fold + 0.03 * t * u * u]))
        Gd.append(row)
    Gd = np.array(Gd)
    # normals of the grid, pointing back
    du = np.gradient(Gd, axis=1); dv = np.gradient(Gd, axis=0); Nn = np.cross(du, dv); Nn /= np.linalg.norm(Nn, axis=2, keepdims=True)
    Nn *= np.sign(-Nn[..., 2:3] + 1e-9)
    In = Gd - Nn * 0.006
    P, uv, tri = [], [], []
    def grid(Q, uvc, flip):
        o = len(P)
        for r in range(R):
            for c in range(C): P.append(Q[r, c]); uv.append(uvc)
        for r in range(R - 1):
            for c in range(C - 1):
                a, b, c2, d = o + r * C + c, o + r * C + c + 1, o + (r + 1) * C + c, o + (r + 1) * C + c + 1
                tri.extend([(a, c2, b), (b, c2, d)] if flip else [(a, b, c2), (b, d, c2)])
    flip = sgn > 0
    grid(Gd, uv_coat, flip); grid(In, uv_line, not flip)
    # the rim: outer to inner along the three free edges
    edge = [(r, 0) for r in range(R)] + [(R - 1, c) for c in range(1, C)] + [(r, C - 1) for r in range(R - 2, -1, -1)]
    o = len(P)
    for r, c in edge: P.append(Gd[r, c]); uv.append(uv_coat); P.append(In[r, c]); uv.append(uv_coat)
    for k in range(len(edge) - 1):
        a, b, c2, d = o + 2 * k, o + 2 * k + 1, o + 2 * k + 2, o + 2 * k + 3
        tri.extend([(a, b, c2), (b, d, c2)] if flip else [(a, c2, b), (b, c2, d)])
    P = np.array(P); Wt = np.zeros((len(P), len(BONES)))
    for i, p in enumerate(P):
        w = near_w(np.array([p[0], max(p[1], 0.86), p[2]])).copy()
        k = 0.42 * ss(0.92, 0.55, p[1]); side = ss(-0.08, 0.08, p[0])
        w *= 1 - k; w[BI['Coxa_E']] += k * side; w[BI['Coxa_D']] += k * (1 - side)
        Wt[i] = w / w.sum()
    return raw_mesh(P, tri, uv, Wt, (1, 0, 0.0))
tails = merge([tail(1), tail(-1)])
# two buttons on the waist seam at the back
def blob(c, r, n=8, squash=(1, 1, 0.45)):
    P, tri = [c + np.array([0, 0, -r * squash[2]])], []
    for i in range(n): a = i / n * 2 * np.pi; P.append(c + np.array([np.cos(a) * r, np.sin(a) * r, 0]))
    for i in range(n): tri.append((0, 1 + (i + 1) % n, 1 + i))
    return np.array(P), tri
for sx in (-0.045, 0.045):
    bp, bt = blob(np.array([sx, 1.028, back_z(abs(sx), 1.028) - 0.002]), 0.011)
    w = np.tile(near_w(bp[0]), (len(bp), 1))
    tails = merge([tails, raw_mesh(bp, bt, [uv_silk] * len(bp), w, (0, 0, 0.75))])
parts['tails'] = tails

# ------------------------------------------- watch chain and pocket square
def front_z(x, y):
    w = np.exp(-(((JF[:, 0] - x) ** 2 + (JF[:, 1] - y) ** 2) / 0.015 ** 2))
    return (w * JF[:, 2]).sum() / max(w.sum(), 1e-9)
def tube(path, r, n=5):
    P, tri = [], []
    for i, p in enumerate(path):
        tdir = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]; tdir /= np.linalg.norm(tdir)
        a_ = np.cross(tdir, [0, 0, 1.0]); a_ /= np.linalg.norm(a_); b_ = np.cross(tdir, a_)
        for k in range(n): ang = k / n * 2 * np.pi; P.append(p + (np.cos(ang) * a_ + np.sin(ang) * b_) * r)
    for i in range(len(path) - 1):
        for k in range(n):
            a0, a1, b0, b1 = i * n + k, i * n + (k + 1) % n, (i + 1) * n + k, (i + 1) * n + (k + 1) % n
            tri.extend([(a0, b0, a1), (a1, b0, b1)])
    return np.array(P), tri
ch = []
for i in range(15):
    u = i / 14; x = 0.004 + 0.105 * u; y = 1.07 - 0.03 * u - 0.05 * np.sin(u * np.pi) ** 1.0
    ch.append(np.array([x, y, front_z(x, max(y, 1.0)) + 0.005 + 0.004 * np.sin(u * np.pi)]))
cp, ct = tube(ch, 0.0028)
chw = np.array([JFW[np.argmin(((JF - p) ** 2).sum(1))] for p in cp])
chain = raw_mesh(cp, ct, [uv_gold] * len(cp), chw, (0, 0, 1.0))
# the pocket square: three points of vermilion silk over the breast pocket
px, py = 0.098, 1.285
sq_p, sq_t = [], []
for k, (dx, hgt) in enumerate([(-0.022, 0.02), (0.0, 0.032), (0.022, 0.022)]):
    o = len(sq_p)
    for (ax, ay) in [(dx - 0.014, 0), (dx + 0.014, 0), (dx + 0.004, hgt), (dx - 0.006, hgt * 0.9)]:
        sq_p.append([px + ax, py + ay, front_z(px + ax, py + ay) + 0.004 + 0.002 * k + (0.004 if ay > 0 else -0.002)])
    sq_t += [(o, o + 1, o + 2), (o, o + 2, o + 3)]
sq_p = np.array(sq_p); sqw = np.array([JFW[np.argmin(((JF - p) ** 2).sum(1))] for p in sq_p])
parts['trim'] = merge([chain, raw_mesh(sq_p, sq_t, [uv_red] * len(sq_p), sqw, (0.2, 0, 0.3))])

# ------------------------------------------------------------- the hat
head = parts['head']
HB = 1.632                                     # the brim's height at the sides
ring = head.P[np.abs(head.P[:, 1] - (HB + 0.01)) < 0.008]
ha = np.abs(ring[:, 0]).max() + 0.003; zc = (ring[:, 2].max() + ring[:, 2].min()) / 2; hc = (ring[:, 2].max() - ring[:, 2].min()) / 2 + 0.003
prof = [(1, -0.006, -0.002, 0), (1, 0.0, -0.004, 0), (1, 0.027, -0.004, 0), (1, 0.042, -0.001, 0), (1, 0.046, 0.005, 0), (1, 0.042, 0.011, 0), (1, 0.027, 0.009, 0), (1, 0.005, 0.009, 0),
        (1, 0.003, 0.012, 1), (1, 0.005, 0.014, 1), (1, 0.005, 0.044, 1), (1, 0.003, 0.046, 1),
        (1, 0.001, 0.048, 0), (1, -0.001, 0.09, 0), (1, 0.004, 0.142, 0), (1, 0.006, 0.155, 0), (1, 0.003, 0.162, 0), (0.93, 0, 0.166, 0), (0.5, 0, 0.168, 0), (0.0, 0, 0.168, 0)]
SEG = 28; hp, huv, htri = [], [], []
for j, (s, d, h, band) in enumerate(prof):
    for i in range(SEG):
        a_ = i / SEG * 2 * np.pi; sx, cz = np.sin(a_), np.cos(a_)
        e = np.clip(d / 0.046, 0, 1) if j <= 7 else 0
        y = HB + h + e * e * (0.03 * sx * sx - 0.01 * cz * cz)
        hp.append([(ha * s + d) * sx, y, zc + (hc * s + d) * cz]); huv.append(uv_band if band else uv_silk)
for j in range(len(prof) - 1):
    for i in range(SEG):
        a0, a1, b0, b1 = j * SEG + i, j * SEG + (i + 1) % SEG, (j + 1) * SEG + i, (j + 1) * SEG + (i + 1) % SEG
        htri += [(a0, a1, b0), (a1, b1, b0)]
hw = np.zeros((len(hp), len(BONES))); hw[:, BI['Cabeca']] = 1
hat = raw_mesh(hp, htri, huv, hw, (0.0, 0, 0.5))      # silk plush: a soft sheen, not a mirror
parts['hat'] = hat

# ------------------------------------------------------------- head
skin_src = load(f'{A.npm}/skins/middleage_caucasian_male/textures/middleage_lightskinned_male_diffuse.png')
hl = islands(head); hi = {}
for l in np.unique(hl):
    s = hl == l; hi[l] = dict(sel=s, n=int((hl[head.tri[:, 0]] == l).sum()), c=head.P[s].mean(0), bb=bbox(head.uv[s]))
main = max(hi.values(), key=lambda d: d['n'])
mouth = [d for d in hi.values() if d['n'] > 100 and d is not main and abs(d['c'][0]) < 0.01 and d['c'][1] > 1.47]
sockets = [d for d in hi.values() if d['n'] > 100 and abs(d['c'][0]) > 0.015]
neckI = [d for d in hi.values() if d['n'] > 100 and d['c'][1] < 1.47]
kill = np.zeros(len(head.P), bool)
for d in mouth: kill |= d['sel']
for d in hi.values():
    if d['n'] <= 100: kill |= d['sel']
head_uv0 = head.uv.copy()
RH = (1024, 0, 704, 1344)
remap(head, main['sel'], place(skin_src, main['bb'], RH))
for d in neckI: remap(head, d['sel'], place(skin_src, d['bb'], (1728, 576, 320, 168)))
sb = (min(d['bb'][0] for d in sockets), min(d['bb'][1] for d in sockets), max(d['bb'][2] for d in sockets), max(d['bb'][3] for d in sockets))
fn = place(skin_src, sb, (1728, 744, 256, 160))
for d in sockets: remap(head, d['sel'], fn)
setcol(head, (0, 1, 0.12))
head = subset(head, ~kill[head.tri].any(1)); parts['head'] = head

# paint the head by position (posed space, metres)
pos, mk = raster(head)
ys, xs = np.nonzero(mk & (np.arange(AT)[None, :] >= RH[0]) & (np.arange(AT)[None, :] < RH[0] + RH[2]) & (np.arange(AT)[:, None] < RH[1] + RH[3]))
p = pos[ys, xs]; ax = np.abs(p[:, 0])
eye = parts['eyes'].P[parts['eyes'].P[:, 0] > 0].mean(0); EY = eye[1]
lipU = LAND['lipU']
es = (np.abs(head.P[:, 0]) > 0.074) & (head.P[:, 1] > 1.47)      # the ears' outer rims stand clear of the skull
earv = np.abs(head.P)[es]; earv[:, 2] = head.P[es, 2]
ear_lo, ear_hi = earv.min(0) - np.array([0, 0.012, 0.006]), earv.max(0) + np.array([0, 0.004, 0.004])
print('eye', eye.round(3), 'ear', ear_lo.round(3), ear_hi.round(3), 'lipU', lipU.round(3))
base = atlas[ys, xs].copy()
# skin: pores, a little blood in the cheeks, nose and ears
pore = vnoise(p, (900, 900, 900)) - 0.5
skc = base * (1 + 0.05 * pore[:, None])
flush = np.exp(-(((ax - 0.045) / 0.022) ** 2 + ((p[:, 1] - (EY - 0.032)) / 0.02) ** 2)) * (p[:, 2] > 0.06) * 0.14 \
      + np.exp(-((ax / 0.014) ** 2 + ((p[:, 1] - (EY - 0.035)) / 0.014) ** 2)) * (p[:, 2] > 0.13) * 0.12 + ((ax > ear_lo[0] - 0.002) & (p[:, 1] > ear_lo[1])) * 0.10
skc = skc * (1 - flush[:, None]) + skc * np.array([1.08, 0.72, 0.66]) * flush[:, None]
# beard shadow on the jaw and upper lip
shade = ss(lipU[1] + 0.012, lipU[1] - 0.012, p[:, 1]) * ss(0.0, 0.05, p[:, 2]) * (1 - np.exp(-((ax / 0.022) ** 2 + ((p[:, 1] - (lipU[1] - 0.012)) / 0.011) ** 2)))
skc = skc * (1 - 0.13 * shade[:, None]) + np.array([0.33, 0.33, 0.36]) * 0.13 * shade[:, None]
atlas[ys, xs] = np.clip(skc, 0, 1)
# hair: dark, greying at the temples; the hairline by azimuth round the head
def hair_at(p):
    """0..1: how much of each point of the head (posed space) is under hair; also the sideburn part and the azimuth"""
    ax = np.abs(p[:, 0])
    phi = np.degrees(np.arctan2(ax, p[:, 2] - zc))
    ET = ear_hi[1] + 0.001
    line = np.interp(phi, [0, 25, 50, 68, 80, 100, 112, 128, 150, 180], [EY + 0.068, EY + 0.068, EY + 0.05, EY + 0.036, ET, ET, EY - 0.01, EY - 0.05, EY - 0.066, EY - 0.07])
    jit = (vnoise(p, (70, 25, 70)) - 0.5) * 0.008 + (vnoise(p, (700, 60, 700)) - 0.5) * 0.004
    is_ear = (ax > 0.0715) & (p[:, 1] > ear_lo[1] - 0.003) & (p[:, 1] < ear_hi[1] - 0.003) & (p[:, 2] < ear_hi[2] + 0.003) & (p[:, 2] > ear_lo[2] + 0.005)
    hair = ss(-0.003, 0.003, p[:, 1] - line + jit)
    # sideburns, down in front of the ear to the lobe
    sb_ = ss(ear_hi[2] - 0.002, ear_hi[2] + 0.003, p[:, 2]) * ss(ear_hi[2] + 0.021, ear_hi[2] + 0.013, p[:, 2] + jit) * ss(ear_lo[1] + 0.016, ear_lo[1] + 0.026, p[:, 1] + jit) * (p[:, 1] < EY + 0.045) * (ax > 0.045)
    return np.maximum(hair, sb_) * (~is_ear), sb_, phi
hair, sb_, phi = hair_at(p)
# (hair is matt: the vertices under it leave the skin's sheen and scatter behind)
hv = hair_at(head.P)[0]
head.col = head.col * (1 - hv[:, None]) + np.array([0.0, 0.12, 0.0]) * hv[:, None]
strand = vnoise(p, (1500, 90, 1500)) * 0.6 + vnoise(p, (600, 30, 600)) * 0.4
grey = np.clip(ss(35, 70, phi) * ss(140, 100, phi) * ss(EY + 0.075, EY + 0.0, p[:, 1]) * 0.8 + sb_ * ss(EY + 0.04, EY + 0.02, p[:, 1]) * 0.45, 0, 0.9) * (0.4 + 0.9 * vnoise(p, (900, 60, 900)))
hc_ = (np.array([0.1, 0.082, 0.07])[None] * (0.55 + 0.9 * strand[:, None])) * (1 - grey[:, None]) + np.array([0.5, 0.5, 0.52])[None] * (0.5 + 0.7 * strand[:, None]) * grey[:, None]
atlas[ys, xs] = atlas[ys, xs] * (1 - hair[:, None] * 0.96) + hc_ * hair[:, None] * 0.96
# eyebrows: an arc over each eye, fuller at the nose and thin at the temple
u = np.clip((ax - 0.008) / 0.05, 0, 1)
by = EY + 0.0185 + 0.0065 * np.sin(u * np.pi * 0.7) - 0.003 * u * u
th = 0.0058 - 0.003 * u
bst = vnoise(p, (500, 1800, 500)) * 0.6 + vnoise(p, (2000, 3000, 2000)) * 0.4
brow = ss(th, th * 0.15, np.abs(p[:, 1] - by)) * ss(0.006, 0.013, ax) * ss(0.057, 0.047, ax) * (p[:, 2] > 0.09) * (0.45 + 0.75 * bst)
blend_c = np.array([0.16, 0.13, 0.11]) * (1 - 0.3 * u[:, None]) + np.array([0.4, 0.4, 0.4]) * 0.3 * u[:, None]
atlas[ys, xs] = atlas[ys, xs] * (1 - np.clip(brow, 0, 0.85)[:, None]) + blend_c * np.clip(brow, 0, 0.85)[:, None]
# the moustache: full under the nose, following the lip out to the corners
mu = np.clip(ax / 0.036, 0, 1)
my = lipU[1] + 0.0085 - 0.009 * mu ** 1.8
mth = 0.0078 * (1 - 0.6 * mu ** 2)
mst = vnoise(p, (2200, 400, 700)) * 0.6 + vnoise(p, (900, 200, 300)) * 0.4
mo = ss(mth, mth * 0.3, np.abs(p[:, 1] - my)) * ss(0.037, 0.031, ax) * (p[:, 2] > 0.1) * (0.55 + 0.6 * mst)
mcol = np.array([0.13, 0.105, 0.09])[None] * (0.6 + 0.8 * mst[:, None]) * 0.7 + np.array([0.5, 0.5, 0.52])[None] * 0.3 * (0.3 + mst[:, None])
atlas[ys, xs] = atlas[ys, xs] * (1 - np.clip(mo, 0, 0.93)[:, None]) + mcol * np.clip(mo, 0, 0.93)[:, None]
# a dark line where the lids meet the eye (lashes)
de = np.sqrt((ax - eye[0]) ** 2 + (p[:, 1] - eye[1]) ** 2 * 3.2 + (p[:, 2] - eye[2]) ** 2 * 0.2)
lash = ss(0.0145, 0.012, de) * (p[:, 2] > eye[2] - 0.004) * 0.4
atlas[ys, xs] = atlas[ys, xs] * (1 - lash[:, None]) + np.array([0.1, 0.07, 0.06]) * lash[:, None]

# ------------------------------------------------------------- hands: kid gloves
hands = parts['hands']; gl_ = islands(hands)
big = [l for l in np.unique(gl_) if (gl_[hands.tri[:, 0]] == l).sum() > 1000]
selb = np.isin(gl_, big)
hb = bbox(hands.uv[selb]); RG = (0, 1024, 1024, 472)
remap(hands, selb, place(skin_src, hb, RG)); hands.uv[~selb] = uv_glove
g = atlas[RG[1]:RG[1] + RG[3], RG[0]:RG[0] + RG[2]]
gim = Image.fromarray((np.clip(g, 0, 1) * 255).astype(np.uint8)).convert('L')
detail = np.asarray(gim).astype(float) / np.maximum(np.asarray(gim.filter(ImageFilter.GaussianBlur(14))).astype(float), 1)
g[:] = np.clip(np.array([0.8, 0.77, 0.7]) * np.clip(detail[..., None], 0.6, 1.15) ** 1.6, 0, 1)
hands.normals(); hands.P = hands.P + hands.N * 0.0014
setcol(hands, (0.12, 0, 0.3)); parts['hands'] = hands

# ------------------------------------------------------------- shoes and eyes
shoes = parts['shoes']
shoe_src = load(f'{A.npm}/proxies/clothes/shoes03/textures/shoes03_diffuse.png')
shoes.uv = place(shoe_src, (0, 0, 1, 1), (1728, 0, 320, 320))(shoes.uv); setcol(shoes, (0, 0, 0.82))
eyes = parts['eyes']
eye_src = load(f'{A.mh}/eyes/materials/brown_eye.png')
# amber-hazel irises (the automaton's amber eyes, kept as a man's)
el = eye_src.mean(-1, keepdims=True); sat = eye_src.max(-1, keepdims=True) - eye_src.min(-1, keepdims=True)
iris = np.clip((sat - 0.1) / 0.1, 0, 1) * np.clip((0.6 - el) / 0.1, 0, 1)
amber = np.clip(el / 0.2, 0, 1.25) * np.array([0.8, 0.52, 0.2])
eye_src = eye_src * (1 - iris) + amber * iris
eyes.uv = place(eye_src, (0, 0, 1, 1), (1728, 320, 256, 256))(eyes.uv); setcol(eyes, (0, 0, 0.93))

# ------------------------------------------------------------- export
lift = -min(m.P[:, 1].min() for m in parts.values())
meta = {'bones': BONES, 'lift': float(lift), 'height': float(parts['hat'].P[:, 1].max() + lift), 'head_top': float(parts['head'].P[:, 1].max()), 'hat_brim': HB, 'parts': {},
        'land': {k: v.round(4).tolist() for k, v in LAND.items()}}
blob = b''
for n, m in parts.items():
    m.normals()
    order = np.argsort(-m.W, 1)[:, :4]; w4 = np.take_along_axis(m.W, order, 1); w4 = w4 / w4.sum(1, keepdims=True)
    d = {'verts': len(m.P), 'tris': len(m.tri)}
    for k, arr in (('position', m.P.astype('<f4')), ('normal', m.N.astype('<f4')), ('uv', m.uv.astype('<f4')), ('joints', order.astype('<u2')), ('weights', w4.astype('<f4')),
                   ('color', m.col.astype('<f4')), ('src', m.src.astype('<u4')), ('index', m.tri.astype('<u4').reshape(-1))):
        d[k] = [len(blob), arr.size]; blob += np.ascontiguousarray(arr).tobytes()
    meta['parts'][n] = d
    print(n, d['verts'], d['tris'])
meta['ibm'] = IBM.transpose(0, 2, 1).reshape(-1).round(7).tolist()
meta['nodes'] = rj['nodes']; meta['root'] = rj['scenes'][0]['nodes'][0]; meta['joints'] = skin['joints']
json.dump(meta, open(f'{A.out}/parts.json', 'w')); open(f'{A.out}/parts.bin', 'wb').write(blob)
im = Image.fromarray((np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8))
im.save(f'{A.out}/atlas_2k.png')
print('lift', lift, 'height', meta['height'])
