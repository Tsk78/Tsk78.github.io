"""Build the silver maned knight around the CC0 Scitizia rig.

Run from the repo root:
    blender -b -P tools/knight/build_knight.py
Writes tools/knight/out/knight_noanim.glb (mesh + skeleton, no clips).
tools/knight/attach_clips.py then copies the original clips in byte for byte.

Coordinates are Blender's: Z up, the character faces -Y, its left is +X.
Every armour piece is authored in a bone frame at the rig's rest pose
(an A-pose) and weighted to that bone, so plates stay rigid like real plate.
Left-side parts are built once and mirrored.
"""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'tools', 'knight', 'out')
# KNIGHT_HERO=1: dense geometry and strand hair for offline renders (see hero.py);
# writes out/knight_hero.blend and no GLB.
HERO = os.environ.get('KNIGHT_HERO') == '1'

os.makedirs(OUT, exist_ok=True)
random.seed(7)
TAU = math.pi * 2

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'assets', 'knight', 'body.glb'))
for o in list(bpy.data.objects):
    if o.type not in ('ARMATURE',) and o.name != 'piloto_h01':
        bpy.data.objects.remove(o)
ARM = bpy.data.objects['Esqueleto']
BODY = bpy.data.objects['piloto_h01']
for a in list(bpy.data.actions):          # clips are re-attached from body.glb later
    bpy.data.actions.remove(a)
if ARM.animation_data:
    ARM.animation_data_clear()

FWD = Vector((0, -1, 0))
UP = Vector((0, 0, 1))
# Weathered silver knight: what were rune veins become raised engraving,
# the visor slits are dark voids, gilt becomes aged brass.
REMAP = {'glow_cyan': 'engrave', 'glow_blue': 'engrave', 'glow_violet': 'engrave',
         'glow_visor': 'void', 'gold': 'brass'}


class Frame:
    """origin o; up along the bone; f = character forward made orthogonal;
    s = up x f (points to the character's left on the spine)."""
    def __init__(self, o, up, f=None):
        self.o = Vector(o)
        self.up = Vector(up).normalized()
        f = Vector(FWD if f is None else f)
        f = f - self.up * f.dot(self.up)
        if f.length < 1e-4:
            f = Vector((0, 0, 1)) - self.up * self.up.z
        self.f = f.normalized()
        self.s = self.up.cross(self.f).normalized()

    def p(self, x, y, z):            # x along s, y along up, z along f
        return self.o + self.s * x + self.up * y + self.f * z

    def d(self, x, y, z):
        return (self.s * x + self.up * y + self.f * z).normalized()


def bone_frame(name, f=None):
    b = ARM.data.bones[name]
    h = ARM.matrix_world @ b.head_local
    t = ARM.matrix_world @ b.tail_local
    fr = Frame(h, t - h, f)
    fr.L = (t - h).length
    fr.tail = t
    return fr


# ---------------------------------------------------------------- mesh builder
class Mesh:
    def __init__(self):
        self.v, self.w, self.faces, self.fm = [], [], [], []

    def vert(self, co, w):
        self.v.append(Vector(co)); self.w.append(dict(w)); return len(self.v) - 1

    def face(self, idx, mat):
        self.faces.append(tuple(idx)); self.fm.append(REMAP.get(mat, mat))

    def extend(self, other):
        off = len(self.v)
        self.v += other.v; self.w += other.w
        self.faces += [tuple(i + off for i in f) for f in other.faces]; self.fm += other.fm

    def mirrored(self):
        m = Mesh()
        swap = lambda n: n[:-2] + '_D' if n.endswith('_E') else (n[:-2] + '_E' if n.endswith('_D') else n)
        m.v = [Vector((-c.x, c.y, c.z)) for c in self.v]
        m.w = [{swap(k): x for k, x in w.items()} for w in self.w]
        m.faces = [tuple(reversed(f)) for f in self.faces]; m.fm = list(self.fm)
        return m

    def tris(self):
        return sum(len(f) - 2 for f in self.faces)


def lerp(a, b, t): return a + (b - a) * t


def resample(secs, sub=3):
    """Catmull-Rom through the section parameters, sub rings per segment,
    each new band keeping the material of the segment it came from."""
    def par(sec): return [sec[0], sec[1], sec[2], sec[3], sec[4] if len(sec) > 4 else 0.0]
    P = [par(x) for x in secs]
    out = []
    for i in range(len(P) - 1):
        a, b = P[max(i - 1, 0)], P[i]
        c, d = P[i + 1], P[min(i + 2, len(P) - 1)]
        m = secs[i][5] if len(secs[i]) > 5 else None
        # thin bands (rims) stay linear so they keep their width
        k = sub if abs(c[0] - b[0]) > 0.02 else 1
        for j in range(k):
            t = j / k
            v = [0.5 * (2 * b[q] + (-a[q] + c[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t
                        + (-a[q] + 3 * b[q] - 3 * c[q] + d[q]) * t ** 3) for q in range(5)]
            if k == 1: v = b
            out.append(tuple(v) + ((m,) if m else ()))
    out.append(tuple(P[-1]))
    return out


def loft(M, fr, secs, w, n=10, mat='steel', cap0=True, cap1=True, keel=0.0, rot=0.0,
         arc=None, back_keel=0.0):
    """Ring sections around fr.up. secs: (y, rs, rf, rb[, cf[, mat]]).
    rs side radius, rf front, rb back, cf forward shift of the centre.
    mat on a section colours the band from it to the next one.
    arc=(a0, a1) builds an open shell between those angles (radians, 0 = +s,
    pi/2 = front)."""
    if HERO:
        n = n * 3
        secs = resample(secs)
    rings = []
    count = n + 1 if arc else n
    for sec in secs:
        y, rs, rf, rb = sec[:4]
        cf = sec[4] if len(sec) > 4 else 0.0
        ring = []
        for k in range(count):
            a = (arc[0] + (arc[1] - arc[0]) * k / n) if arc else (rot + TAU * k / n)
            c, s = math.cos(a), math.sin(a)
            z = s * (rf if s > 0 else rb)
            if s > 0: z += keel * s ** 8
            else: z -= back_keel * (-s) ** 8
            ring.append(M.vert(fr.p(c * rs, y, z + cf), w))
        rings.append(ring)
    for i in range(len(rings) - 1):
        bm = secs[i][5] if len(secs[i]) > 5 else mat
        A, B = rings[i], rings[i + 1]
        for k in range(n):
            k2 = (k + 1) % count
            M.face((A[k], A[k2], B[k2], B[k]), bm)
    if not arc:
        if cap0:
            c = M.vert(fr.p(0, secs[0][0], secs[0][4] if len(secs[0]) > 4 else 0), w)
            for k in range(n): M.face((rings[0][(k + 1) % n], rings[0][k], c), mat)
        if cap1:
            c = M.vert(fr.p(0, secs[-1][0], secs[-1][4] if len(secs[-1]) > 4 else 0), w)
            for k in range(n): M.face((rings[-1][k], rings[-1][(k + 1) % n], c), mat)

    def surf(y, a, off=0.004):
        ys = [s[0] for s in secs]
        if y <= ys[0]: i, t = 0, 0.0
        elif y >= ys[-1]: i, t = len(ys) - 2, 1.0
        else:
            i = max(j for j in range(len(ys) - 1) if ys[j] <= y)
            t = (y - ys[i]) / max(1e-6, ys[i + 1] - ys[i])
        g = lambda j, d=0.0: lerp(secs[i][j] if len(secs[i]) > j else d, secs[i + 1][j] if len(secs[i + 1]) > j else d, t)
        rs, rf, rb, cf = g(1), g(2), g(3), g(4)
        c, s = math.cos(a), math.sin(a)
        rz = rf if s > 0 else rb
        z = s * rz + (keel * s ** 8 if s > 0 else -back_keel * (-s) ** 8)
        nrm = fr.d(c / max(rs, 1e-3), 0, s / max(rz, 1e-3))
        return fr.p(c * rs, y, z + cf) + nrm * off, nrm
    return surf


def ridge(M, pts, nrms, w, width=0.009, height=0.004, mat='glow_cyan', taper=True):
    """A thin triangular prism laid along a path: veins, trims, straps."""
    n = len(pts)
    rows = []
    for i, (p, nr) in enumerate(zip(pts, nrms)):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(nr).normalized()
        k = 1.0
        if taper: k = 0.35 + 0.65 * math.sin(math.pi * (i + 0.5) / n) ** 0.5
        hw = width * 0.5 * k
        rows.append((M.vert(p + side * hw, w), M.vert(p + nr * height * k, w), M.vert(p - side * hw, w)))
    for i in range(n - 1):
        a, b = rows[i], rows[i + 1]
        M.face((a[0], b[0], b[1], a[1]), mat)
        M.face((a[1], b[1], b[2], a[2]), mat)
    M.face(rows[0], mat); M.face(tuple(reversed(rows[-1])), mat)


def band(M, pts, nrms, w, width, thick=0.006, mat='leather'):
    """A flat strap with thickness along a path."""
    rows = []
    n = len(pts)
    for i, (p, nr) in enumerate(zip(pts, nrms)):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(nr).normalized() * width * 0.5
        rows.append([M.vert(p + side, w), M.vert(p + side + nr * thick, w),
                     M.vert(p - side + nr * thick, w), M.vert(p - side, w)])
    for i in range(n - 1):
        a, b = rows[i], rows[i + 1]
        for k in range(4):
            M.face((a[k], b[k], b[(k + 1) % 4], a[(k + 1) % 4]), mat)
    M.face(tuple(reversed(rows[0])), mat); M.face(tuple(rows[-1]), mat)


def spike(M, base, d, length, r, w, n=4, mat='steel', up=None, flat=1.0):
    d = Vector(d).normalized()
    u = Vector(up) if up is not None else (Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0)))
    a = d.cross(u).normalized(); b = d.cross(a).normalized()
    ring = []
    for k in range(n):
        t = TAU * k / n + math.pi / n
        ring.append(M.vert(Vector(base) + a * math.cos(t) * r + b * math.sin(t) * r * flat, w))
    tip = M.vert(Vector(base) + d * length, w)
    for k in range(n): M.face((ring[k], ring[(k + 1) % n], tip), mat)
    M.face(tuple(reversed(ring)), mat)


def box(M, c, ax, ay, az, w, mat='steel'):
    """Oriented box: centre c, half-axis vectors ax, ay, az."""
    c = Vector(c); ax, ay, az = Vector(ax), Vector(ay), Vector(az)
    v = [M.vert(c + ax * i + ay * j + az * k, w) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
        M.face(tuple(v[i] for i in f), mat)


def zigzag(a, b, n, amp, side, seed):
    """Points from a to b with a jagged sideways jitter (lightning / cracks)."""
    rnd = random.Random(seed)
    pts = []
    for i in range(n + 1):
        t = i / n
        j = 0 if i in (0, n) else (amp * (1 if i % 2 else -1) * (0.6 + 0.8 * rnd.random()))
        pts.append(a.lerp(b, t) + side * j)
    return pts


def vein(M, surf, path, w, mat, width=0.010, off=0.003):
    """path: list of (y, angle) on a loft surface."""
    P, N = [], []
    for y, a in path:
        p, nr = surf(y, a, off)
        P.append(p); N.append(nr)
    ridge(M, P, N, w, width=width, height=0.005, mat=mat)


ARMOUR, CAPE, SWORD_B, SWORD_H = Mesh(), Mesh(), Mesh(), Mesh()
L = Mesh()            # left-side parts, mirrored at the end

# ================================================================ HELM
hd = bone_frame('Cabeca')
W_HEAD = {'Cabeca': 1.0}
helm = loft(ARMOUR, hd, [
    (-0.060, 0.110, 0.120, 0.122, -0.012, 'edge'),
    (-0.046, 0.113, 0.124, 0.124, -0.012),
    (0.040, 0.117, 0.132, 0.128, -0.012),
    (0.118, 0.120, 0.136, 0.132, -0.012),
    (0.180, 0.116, 0.130, 0.130, -0.014),
    (0.225, 0.100, 0.112, 0.116, -0.016),
    (0.258, 0.072, 0.080, 0.086, -0.018),
    (0.280, 0.038, 0.042, 0.048, -0.020),
    (0.290, 0.004, 0.004, 0.006, -0.020),
], W_HEAD, n=14, keel=0.026, cap0=False)
# one straight eye slit across the face, a heavy brow over it, breaths below
vein(ARMOUR, helm, [(0.128, math.pi / 2 + 0.78 - 1.56 * i / 8) for i in range(9)], W_HEAD, 'void', width=0.014, off=0.001)
P, N = [], []
for i in range(9):
    p, nr = helm(0.146, math.pi / 2 + 0.86 - 1.72 * i / 8, 0.003)
    P.append(p); N.append(nr)
ridge(ARMOUR, P, N, W_HEAD, width=0.02, height=0.012, mat='edge', taper=False)
for sgn in (1, -1):
    for k in range(3):
        a = math.pi / 2 - sgn * (0.28 + 0.12 * k)
        vein(ARMOUR, helm, [(0.045 + 0.012 * i, a) for i in range(4)], W_HEAD, 'void', width=0.006, off=0.001)
# fluted dome: raised ribs fanning from the brow to the crown
for k in range(-3, 4):
    a = math.pi / 2 + k * 0.42
    vein(ARMOUR, helm, [(0.165 + 0.02 * i, a) for i in range(6)], W_HEAD, 'engrave', width=0.008, off=0.002)
vein(ARMOUR, helm, [(0.0 + 0.026 * i, math.pi / 2) for i in range(5)], W_HEAD, 'engrave', width=0.010, off=0.003)

# mane: long pale horsehair rooted along the crest and round the back of the
# helm, streaming back over the shoulders and blown to the left
W_MANE = {'Cabeca': 1.0}
MANE = []
rmane = random.Random(5)
roots = []
for i in range(28):                      # along the crest, brow to nape
    t = i / 27
    if t < 0.45: roots.append((0.235 + 0.05 * t / 0.45, math.pi / 2 + rmane.uniform(-0.12, 0.12), 0.0))
    else: roots.append((0.285 - 0.10 * (t - 0.45) / 0.55, 1.5 * math.pi + rmane.uniform(-0.15, 0.15), 0.0))
for i in range(44):                      # ring round the sides and back of the helm
    a = math.pi * 0.95 + (math.pi * 1.1) * i / 43
    roots.append((rmane.uniform(0.16, 0.26), a, 0.0))
wind = Vector((0.35, 0.0, 0.0))
for n_, (y, a, _) in enumerate(roots):
    p0, nr = helm(y, a, -0.004)
    length = rmane.uniform(0.55, 1.0)
    segs = 11
    pts = [p0]
    p = p0.copy()
    ph = rmane.uniform(0, TAU)
    for i in range(1, segs + 1):
        t = i / segs
        back = Vector((0, 1, 0)) * (0.85 - 0.3 * t)
        d = (nr * (0.45 * (1 - t) ** 2) + back * 0.75 + UP * (0.12 - 1.7 * t) + wind * t
             + Vector((math.sin(ph + t * 6) * 0.18, 0, 0))).normalized()
        p = p + d * length / segs
        pts.append(p.copy())
    if HERO:
        MANE.append((pts, nr)); continue
    ids = []
    for i, q in enumerate(pts):
        t = i / segs
        tan = (pts[min(i + 1, segs)] - pts[max(i - 1, 0)]).normalized()
        side = tan.cross(nr).normalized()
        if side.length < 0.5: side = Vector((1, 0, 0))
        w = 0.022 * (1 - t) ** 0.8 + 0.0015
        k = 0.85 * t ** 1.5
        wts = {'Cabeca': 1 - k, 'Peito': k + 1e-4}
        ids.append((ARMOUR.vert(q + side * w, wts), ARMOUR.vert(q - side * w, wts)))
    for i in range(segs):
        ARMOUR.face((ids[i][0], ids[i][1], ids[i + 1][1], ids[i + 1][0]), 'hair')

# ================================================================ NECK / SCARF
nk = bone_frame('Pescoco')
W_NECK = {'Pescoco': 0.5, 'Peito': 0.5}
loft(ARMOUR, nk, [
    (-0.080, 0.200, 0.165, 0.175, 0.0, 'chain'),
    (-0.040, 0.165, 0.140, 0.150, 0.0, 'chain'),
    (0.010, 0.120, 0.118, 0.126, -0.004, 'chain'),
    (0.060, 0.100, 0.104, 0.110, -0.008, 'chain'),
    (0.085, 0.092, 0.096, 0.100, -0.010, 'chain'),
], W_NECK, n=14, mat='chain', cap0=False, cap1=False, rot=0.2)

# ================================================================ TORSO
ch = bone_frame('Peito')
W_CHEST = {'Peito': 1.0}
cuirass = loft(ARMOUR, ch, [
    (-0.035, 0.172, 0.140, 0.124, 0, 'edge'),
    (-0.022, 0.176, 0.143, 0.127),
    (0.060, 0.194, 0.156, 0.136),
    (0.150, 0.198, 0.158, 0.140),
    (0.215, 0.186, 0.146, 0.138),
    (0.255, 0.160, 0.124, 0.132, -0.004, 'edge'),
    (0.268, 0.128, 0.104, 0.120, -0.006),
    (0.272, 0.090, 0.086, 0.100, -0.006),
], W_CHEST, n=14, keel=0.03, back_keel=0.01, cap0=False)
# raised keel and a pair of swept ridges either side of it
vein(ARMOUR, cuirass, [(0.0 + 0.03 * i, math.pi / 2) for i in range(9)], W_CHEST, 'glow_cyan', width=0.012)
for sgn in (1, -1):
    vein(ARMOUR, cuirass, [(0.03 + 0.025 * i, math.pi / 2 - sgn * (0.16 + 0.05 * i + 0.006 * i * i)) for i in range(8)], W_CHEST, 'glow_blue', width=0.008)
# angular breastplate ridges: flanking plates
for sgn in (1, -1):
    P, N = [], []
    for i in range(6):
        p, nr = cuirass(0.03 + 0.04 * i, math.pi / 2 - sgn * (1.05 - 0.05 * i), 0.002)
        P.append(p); N.append(nr)
    ridge(ARMOUR, P, N, W_CHEST, width=0.016, height=0.010, mat='edge', taper=False)

# abdomen lames
sp = bone_frame('Coluna')
for i, (y0, y1, wb) in enumerate([(0.105, 0.165, {'Peito': 0.6, 'Coluna': 0.4}), (0.055, 0.115, {'Coluna': 1.0}), (0.005, 0.065, {'Coluna': 1.0})]):
    loft(ARMOUR, sp, [
        (y0, 0.170 - i * 0.004, 0.134, 0.124, 0, 'edge'),
        (y0 + 0.010, 0.172 - i * 0.004, 0.137, 0.126),
        (y1, 0.168 - i * 0.004, 0.134, 0.124),
    ], wb, n=14, keel=0.02, cap0=False, cap1=False)
# belt and buckle
hp = bone_frame('Quadril')
W_HIP = {'Quadril': 1.0}
belt = loft(ARMOUR, hp, [
    (0.050, 0.180, 0.142, 0.135, 0, 'leather'),
    (0.090, 0.178, 0.142, 0.134, 0, 'leather'),
], W_HIP, n=14, mat='leather', cap0=False, cap1=False)
bk, bn = belt(0.07, math.pi / 2, 0.006)
box(ARMOUR, bk, (0.03, 0, 0), (0, 0, 0.026), bn * 0.008, W_HIP, mat='gold')
# fauld skirt
loft(ARMOUR, hp, [
    (0.052, 0.182, 0.144, 0.138),
    (-0.020, 0.196, 0.158, 0.150, 0, 'edge'),
    (-0.032, 0.200, 0.162, 0.154),
], W_HIP, n=14, keel=0.012, cap0=False, cap1=False)

# baldric across the chest: right shoulder to left hip, with a gold buckle
P, N = [], []
for i in range(12):
    t = i / 11
    y = 0.262 - 0.29 * t
    a = math.pi / 2 + 0.95 - 1.75 * t       # starts on the character's right
    p, nr = cuirass(y, a, 0.004)
    P.append(p); N.append(nr)
band(ARMOUR, P, N, W_CHEST, width=0.05, thick=0.007, mat='leather')
box(ARMOUR, P[6] + N[6] * 0.009, (P[7] - P[5]).normalized() * 0.022, N[6].cross((P[7] - P[5]).normalized()) * 0.03, N[6] * 0.005, W_CHEST, mat='gold')
# and over the back to the scabbard
P2 = [Vector((-0.17, 0.10, 1.43)), Vector((-0.12, 0.15, 1.38)), Vector((-0.02, 0.16, 1.30)), Vector((0.08, 0.16, 1.21)), Vector((0.16, 0.14, 1.14))]
band(ARMOUR, P2, [Vector((0, 1, 0))] * 5, W_CHEST, width=0.05, thick=0.007, mat='leather')

# ================================================================ TABARD (front, back)
def tabard(front):
    sgn = -1 if front else 1           # -Y is forward
    cols, rows = 6, 9
    top, bot = 0.975, 0.40
    ids = []
    for r in range(rows):
        v = r / (rows - 1)
        row = []
        for c in range(cols):
            u = c / (cols - 1) - 0.5
            width = 0.21 + 0.06 * v
            z = top - (top - bot) * v
            if r == rows - 1:      # torn hem
                z += [0.0, 0.07, 0.015, 0.09, 0.02, 0.05][c] * (1 if front else 1.2)
            depth = 0.163 + 0.03 * v + 0.012 * math.cos(u * math.pi * 3)
            co = Vector((u * width, sgn * depth, z))
            k = max(0.0, (v - 0.15) / 0.85)
            wts = {'Quadril': 1 - 0.75 * k, 'Coxa_E': 0.375 * k + 0.001, 'Coxa_D': 0.375 * k + 0.001}
            row.append(ARMOUR.vert(co, wts))
        ids.append(row)
    for r in range(rows - 1):
        for c in range(cols - 1):
            q = (ids[r][c], ids[r][c + 1], ids[r + 1][c + 1], ids[r + 1][c])
            ARMOUR.face(q if front else tuple(reversed(q)), 'cloth')
tabard(True); tabard(False)

# ================================================================ ARMS (left)
up_ = bone_frame('Braco_E')
W_UA = {'Braco_E': 1.0}
loft(L, up_, [
    (0.08, 0.072, 0.074, 0.074, 0, 'edge'),
    (0.09, 0.070, 0.072, 0.072),
    (0.26, 0.062, 0.064, 0.064, 0, 'edge'),
    (0.27, 0.064, 0.066, 0.066),
], W_UA, n=8, rot=math.pi / 8, cap0=False, cap1=False)
# pauldron: three stacked lames over the top and outside of the shoulder,
# pointed lower edges, and three spikes raking up and back
W_PAUL = {'Braco_E': 0.65, 'Ombro_E': 0.35}
axis = up_.up
top = (Vector((0, 0, 1)) - axis * axis.z).normalized()
pf = Frame(up_.o, axis, f=top)          # f now points up/out, away from the body
# each lame is a flared bell: tucked in at the top, kicked out at a pointed
# lower edge, so the stack reads as overlapping shingles, not a tube
lames = [(-0.120, -0.020, 0.050, 0.150, 0.055), (-0.060, 0.030, 0.136, 0.154, 0.05), (-0.015, 0.075, 0.132, 0.148, 0.045),
         (0.030, 0.118, 0.126, 0.140, 0.04), (0.075, 0.160, 0.118, 0.130, 0.035)]
for i, (y0, y1, ra, rb_, kl) in enumerate(lames):
    loft(L, pf, [
        (y0, ra * 0.85, ra, ra * 0.85, 0.0),
        (y1 - 0.010, rb_ * 0.93, rb_, rb_ * 0.93, 0.0, 'edge'),
        (y1, rb_ * 0.95, rb_ * 1.02, rb_ * 0.95, 0.0),
    ], W_PAUL, n=10, arc=(-0.25, math.pi + 0.25), keel=kl)
for k in range(5):
    ang = 0.5 + 0.55 * k
    pts = [pf.p(math.cos(ang) * (0.08 + 0.07 * i / 4), -0.09 + 0.07 * i / 4, math.sin(ang) * (0.10 + 0.06 * i / 4) + 0.012) for i in range(5)]
    ridge(L, pts, [pf.d(math.cos(ang), 0, math.sin(ang))] * 5, W_PAUL, width=0.008, height=0.004, mat='engrave')

fa = bone_frame('Antebraco_E')
W_FA = {'Antebraco_E': 1.0}
# couter with a rear spike
loft(L, fa, [
    (-0.050, 0.040, 0.050, 0.060, 0.0),
    (-0.020, 0.072, 0.074, 0.088, 0.0, 'edge'),
    (0.010, 0.074, 0.076, 0.090, 0.0),
    (0.040, 0.050, 0.060, 0.065, 0.0),
], W_FA, n=8, back_keel=0.02)
vamb = loft(L, fa, [
    (0.040, 0.060, 0.062, 0.064),
    (0.170, 0.052, 0.055, 0.056),
    (0.190, 0.056, 0.060, 0.060, 0, 'edge'),
    (0.230, 0.074, 0.080, 0.080),
    (0.240, 0.070, 0.074, 0.074),
], W_FA, n=8, rot=math.pi / 8, cap0=False, cap1=False, keel=0.012)
# veins: a crack running the outside of the forearm (glow_blue to violet)
outer = math.pi * 1.5 if False else -math.pi / 2 + 0.8
vein(L, vamb, [(0.05 + 0.024 * i, outer + (0.18 if i % 2 else -0.15)) for i in range(7)], W_FA, 'glow_blue', width=0.009)
uvein = loft(Mesh(), up_, [(0.09, 0.070, 0.072, 0.072), (0.26, 0.062, 0.064, 0.064)], W_UA, n=8, rot=math.pi / 8)
vein(L, uvein, [(0.10 + 0.026 * i, -0.4 + (0.16 if i % 2 else -0.14)) for i in range(7)], W_UA, 'glow_cyan', width=0.009)

# gauntlet with four claws and a thumb talon
hn = bone_frame('Mao_E')
W_H = {'Mao_E': 1.0}
gl = loft(L, hn, [
    (-0.030, 0.050, 0.060, 0.058, 0.0, 'edge'),
    (-0.015, 0.048, 0.064, 0.060, 0.0),
    (0.060, 0.034, 0.064, 0.050, 0.0),
    (0.100, 0.030, 0.058, 0.044, 0.0),
], W_H, n=8, rot=math.pi / 8)
vein(L, gl, [(-0.01 + 0.02 * i, -math.pi / 2 - 0.9 + (0.25 if i % 2 else -0.2)) for i in range(6)], W_H, 'glow_violet', width=0.008)
for j in range(4):                       # two lames per finger, curling to the palm
    z = -0.036 + 0.024 * j
    p = hn.p(-0.002, 0.098, z)
    d = hn.d(0.25, 1.0, 0.0)
    for seg, ln in enumerate((0.034, 0.03)):
        c = p + d * ln * 0.5
        box(L, c, d.cross(hn.f).normalized() * 0.011, d * ln * 0.5, hn.f * 0.0105, W_H, mat='steel' if seg == 0 else 'edge')
        p = p + d * ln
        d = (d + hn.s * 0.55).normalized()
c = hn.p(0.018, 0.035, 0.062)
box(L, c, hn.s * 0.012, hn.d(0.4, 0.6, 0.7) * 0.026, hn.d(0, -0.7, 0.6) * 0.011, W_H, mat='edge')

# ================================================================ LEGS (left)
th = bone_frame('Coxa_E')
W_TH = {'Coxa_E': 1.0}
cuisse = loft(L, th, [
    (0.020, 0.110, 0.122, 0.118, 0, 'edge'),
    (0.035, 0.112, 0.126, 0.120),
    (0.200, 0.100, 0.118, 0.115),
    (0.360, 0.080, 0.096, 0.094),
    (0.395, 0.078, 0.090, 0.090),
], W_TH, n=10, keel=0.025, cap0=False, cap1=False)
# tasset: two angled lames hanging from the belt on the front-outside
for i in range(2):
    y0 = -0.01 + i * 0.085
    loft(L, th, [
        (y0, 0.135, 0.150, 0.13, 0.0, 'edge'),
        (y0 + 0.012, 0.137, 0.154, 0.13),
        (y0 + 0.10, 0.142, 0.160, 0.135),
    ], W_TH, n=6, arc=(-0.6, math.pi / 2 + 0.7), keel=0.02)
vein(L, cuisse, [(0.06 + 0.04 * i, math.pi / 2 - 0.55 + (0.16 if i % 2 else -0.12)) for i in range(8)], W_TH, 'glow_blue', width=0.010)
vein(L, cuisse, [(0.22 + 0.035 * i, math.pi / 2 - 0.25 - 0.18 * i) for i in range(4)], W_TH, 'glow_violet', width=0.007)

sh = bone_frame('Canela_E')
W_SH = {'Canela_E': 1.0}
# poleyn: knee cop with a fan wing on the outside and a short spike
loft(L, sh, [
    (-0.060, 0.050, 0.080, 0.050, 0.02),
    (-0.030, 0.085, 0.112, 0.070, 0.02, 'edge'),
    (0.025, 0.088, 0.116, 0.072, 0.02),
    (0.060, 0.060, 0.080, 0.060, 0.01),
], W_SH, n=8, keel=0.03)
loft(L, sh, [
    (-0.035, 0.025, 0.07, 0.05, 0.0),
    (0.000, 0.040, 0.10, 0.07, 0.0, 'edge'),
    (0.035, 0.025, 0.07, 0.05, 0.0),
], W_SH, n=4, arc=(-0.5, 0.9), cap0=False)
greave = loft(L, sh, [
    (0.060, 0.074, 0.090, 0.100),
    (0.180, 0.072, 0.088, 0.104),
    (0.330, 0.058, 0.070, 0.074),
    (0.355, 0.064, 0.078, 0.080, 0, 'edge'),
    (0.370, 0.062, 0.074, 0.076),
], W_SH, n=10, keel=0.03, cap0=False, cap1=False)
vein(L, greave, [(0.08 + 0.03 * i, math.pi / 2 + 0.0 + (0.1 if i % 2 else -0.1)) for i in range(8)], W_SH, 'glow_violet', width=0.008, off=0.006)

# sabaton: pointed, segmented, flat soled
ft = bone_frame('Pe_E')
W_FT = {'Pe_E': 1.0}
ank = ft.o
sab = Frame(Vector((ank.x, ank.y + 0.08, 0.0)), (0, -1, 0), f=(0, 0, 1))
loft(L, sab, [
    (0.000, 0.050, 0.060, 0.000, 0.060),
    (0.040, 0.058, 0.070, 0.000, 0.060, 'edge'),
    (0.075, 0.060, 0.075, 0.000, 0.060),
    (0.140, 0.056, 0.045, 0.000, 0.040, 'edge'),
    (0.165, 0.052, 0.040, 0.000, 0.035),
    (0.215, 0.040, 0.030, 0.000, 0.022, 'edge'),
    (0.235, 0.034, 0.026, 0.000, 0.018),
    (0.300, 0.004, 0.006, 0.000, 0.008),
], W_FT, n=8, keel=0.012)

# ================================================================ SWORD
def make_sword(M, fr, w, blade=1.0, blood=False):
    """Greatsword along fr.up, grip centred on fr.o, blade toward +up."""
    # grip and pommel
    loft(M, fr, [(-0.115, 0.016, 0.016, 0.016), (0.115, 0.018, 0.018, 0.018)], w, n=6, mat='leather')
    for y in (-0.08, -0.03, 0.02, 0.07):
        loft(M, fr, [(y - 0.004, 0.0195, 0.0195, 0.0195), (y + 0.004, 0.0195, 0.0195, 0.0195)], w, n=6, mat='iron', cap0=False, cap1=False)
    loft(M, fr, [(-0.170, 0.000, 0.000, 0.000), (-0.150, 0.034, 0.034, 0.034), (-0.125, 0.030, 0.030, 0.030), (-0.112, 0.012, 0.012, 0.012)], w, n=6, mat='iron')
    spike(M, fr.p(0, -0.152, 0.036), fr.d(0, 0, 1), 0.005, 0.01, w, n=4, mat='iron')
    spike(M, fr.p(0, -0.152, -0.036), fr.d(0, 0, -1), 0.005, 0.01, w, n=4, mat='iron')
    # curved gold crossguard sweeping toward the blade, split into a fork
    for sgn in (1, -1):
        pts, nrs = [], []
        for i in range(8):
            t = i / 7
            pts.append(fr.p(sgn * 0.17 * t, 0.12 + 0.06 * t ** 2.2, 0))
            nrs.append(fr.d(0, 0, 1))
        band(M, [p - fr.f * 0.014 for p in pts], nrs, w, width=0.03 - 0.016 * 0, thick=0.028, mat='iron')
        spike(M, pts[-1], fr.d(sgn * 0.5, 1, 0), 0.06, 0.016, w, n=4, mat='iron')
    box(M, fr.p(0, 0.122, 0), fr.s * 0.034, fr.up * 0.014, fr.f * 0.024, w, mat='iron')
    # blade: diamond section, slight flare under the guard, long tapering tip
    b0 = 0.135
    loft(M, fr, [
        (b0, 0.030, 0.007, 0.007),
        (b0 + 0.08, 0.034, 0.008, 0.008),
        (b0 + blade * 0.80, 0.028, 0.007, 0.007),
        (b0 + blade, 0.001, 0.001, 0.001),
    ], w, n=4, mat='blade', cap1=False)
    # fuller rune glow down the middle of both faces
    for s2 in (1, -1):
        pts = [fr.p(0, b0 + 0.05 + i * 0.09, s2 * 0.0085) for i in range(7)]
        ridge(M, pts, [fr.d(0, 0, s2)] * len(pts), w, width=0.008, height=0.0015, mat='iron')
    if blood:
        loft(M, fr, [(b0 + 0.01, 0.0315, 0.0078, 0.0078), (b0 + 0.18, 0.0345, 0.0085, 0.0085), (b0 + 0.42, 0.0325, 0.0081, 0.0081)],
             w, n=4, mat='blood', cap0=False, cap1=False)
    return fr.p(0, b0 + blade, 0)

# back: hilt over the right shoulder, blade raking down to the left hip,
# inside a scabbard that stays on the armour when the sword is drawn
W_BACK = {'Peito': 1.0}
grip = Vector((-0.20, 0.205, 1.56))
bdir = Vector((0.36, 0.13, -1.0)).normalized()
back_fr = Frame(grip, bdir, f=Vector((0, 1, 0)))
make_sword(SWORD_B, Frame(Vector((0, 0, 0)), (0, 0, 1), f=(0, -1, 0)), W_BACK)   # authored at origin, placed later
scab = Frame(grip + bdir * 0.12, bdir, f=back_fr.f)
loft(ARMOUR, scab, [
    (0.000, 0.048, 0.022, 0.022, 0, 'gold'),
    (0.045, 0.048, 0.022, 0.022),
    (0.940, 0.040, 0.018, 0.018, 0, 'gold'),
    (1.000, 0.030, 0.014, 0.014, 0, 'gold'),
    (1.040, 0.004, 0.006, 0.006),
], W_BACK, n=6, mat='steel', cap0=False)
for y in (0.25, 0.55):
    loft(ARMOUR, scab, [(y, 0.050, 0.024, 0.024, 0, 'gold'), (y + 0.02, 0.050, 0.024, 0.024)], W_BACK, n=6, mat='gold', cap0=False, cap1=False)

tip = make_sword(SWORD_H, Frame(Vector((0, 0, 0)), (0, 0, 1), f=(0, -1, 0)), {'Mao_D': 1.0}, blood=True)

# ================================================================ CAPE
cols, rows = 13, 15
rnd = random.Random(11)
hem = [rnd.uniform(0.0, 0.16) * (1 if c % 2 else 0.35) for c in range(cols)]
ids = []
for r in range(rows):
    v = r / (rows - 1)
    row = []
    for c in range(cols):
        u = c / (cols - 1) - 0.5
        width = 0.40 + 0.38 * v ** 0.8
        x = u * width
        z = 1.43 - 1.20 * v
        if r == rows - 1: z += hem[c]
        elif r == rows - 2: z += hem[c] * 0.35
        y = 0.125 + 0.20 * v ** 1.2 + 0.035 * math.sin(u * math.pi * 5 + 0.6) * v ** 0.7 + 0.05 * (abs(u) * 2) ** 2 * (1 - v) * 0.6
        # shoulders: the top rows curve forward over the shoulder line
        if r == 0: y -= 0.04 * (abs(u) * 2) ** 2
        k1 = max(0.0, 1 - v * 2.6)
        k3 = max(0.0, (v - 0.35) / 0.65) ** 1.4
        k2 = max(0.0, 1 - k1 - k3)
        side = 'Coxa_E' if x > 0 else 'Coxa_D'
        wts = {'Peito': k1 + 0.001, 'Coluna': k2 * 0.6, 'Quadril': k2 * 0.4 + k3 * 0.72, side: k3 * 0.28}
        row.append(CAPE.vert((x, y, z), wts))
    ids.append(row)
holes = set()
for r in range(rows - 1):
    for c in range(cols - 1):
        if (r, c) in holes: continue
        # slits in the lower cape: drop a few quads near the hem
        if r >= rows - 3 and c % 4 == 1 and rnd.random() < 0.7: continue
        CAPE.face((ids[r][c], ids[r + 1][c], ids[r + 1][c + 1], ids[r][c + 1]), 'cloth')

# ================================================================ ASSEMBLE
ARMOUR.extend(L); ARMOUR.extend(L.mirrored())

MATS = {}
def mat(name, base, metal=0.0, rough=0.6, emit=None, strength=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = False
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*base, 1)
    bs.inputs['Metallic'].default_value = metal
    bs.inputs['Roughness'].default_value = rough
    if emit:
        bs.inputs['Emission Color'].default_value = (*emit, 1)
        bs.inputs['Emission Strength'].default_value = strength
    MATS[name] = m
    return m

mat('steel', (0.15, 0.15, 0.155), metal=0.9, rough=0.5)
mat('edge', (0.42, 0.42, 0.43), metal=0.95, rough=0.34)
mat('engrave', (0.40, 0.40, 0.41), metal=0.95, rough=0.36)
mat('void', (0.004, 0.004, 0.005), rough=0.9)
mat('brass', (0.32, 0.24, 0.13), metal=0.9, rough=0.5)
mat('iron', (0.11, 0.105, 0.10), metal=0.85, rough=0.55)
mat('blood', (0.16, 0.012, 0.01), metal=0.2, rough=0.3)
mat('cloth', (0.022, 0.020, 0.019), rough=0.95)
mat('hair', (0.42, 0.41, 0.38), rough=0.8)
mat('chain', (0.13, 0.13, 0.135), metal=0.8, rough=0.6)
mat('leather', (0.05, 0.035, 0.025), rough=0.85)
mat('blade', (0.50, 0.50, 0.50), metal=1.0, rough=0.3)
mat('mail', (0.025, 0.026, 0.03), metal=0.4, rough=0.7)

def build_object(name, M, skinned=True, smooth=False):
    names = sorted(set(M.fm), key=lambda n: list(MATS).index(n))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in M.v], [], M.faces)
    for n in names: me.materials.append(MATS[n])
    for p, mn in zip(me.polygons, M.fm):
        p.material_index = names.index(mn)
        p.use_smooth = smooth
    me.validate(); me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if skinned:
        groups = {}
        for i, w in enumerate(M.w):
            tot = sum(w.values()) or 1
            for b, x in w.items():
                if x <= 0: continue
                if b not in groups: groups[b] = ob.vertex_groups.new(name=b)
                groups[b].add([i], x / tot, 'REPLACE')
        ob.parent = ARM
        mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = ARM
    return ob


armour = build_object('Armour', ARMOUR)
cape = build_object('Cape', CAPE, smooth=True)


def bone_child(name, M, bone, world):
    ob = build_object(name, M, skinned=False)
    ob.parent = ARM; ob.parent_type = 'BONE'; ob.parent_bone = bone
    bpy.context.view_layer.update()
    ob.matrix_world = world
    return ob


# the sword mesh was authored with s=X, f=-Y, up=Z, so map those columns
basis = Matrix((back_fr.s, -back_fr.f, back_fr.up)).transposed()
sb = bone_child('Sword_Back', SWORD_B, 'Peito', Matrix.Translation(grip) @ basis.to_4x4())

hf = bone_frame('Mao_D')
grip_h = hf.p(0, 0.07, 0)
# in the hand: blade along the hand bone, guard across the palm
basis_h = Matrix((hf.s, -hf.f, hf.up)).transposed()
shand = bone_child('Sword_Hand', SWORD_H, 'Mao_D', Matrix.Translation(grip_h) @ basis_h.to_4x4())
shand['hidden'] = True
tip_ob = bpy.data.objects.new('Sword_Tip', None)
bpy.context.scene.collection.objects.link(tip_ob)
tip_ob.parent = shand
tip_ob.location = tip

# undersuit: the body becomes dark mail; drop the head (the helm replaces it)
BODY.name = 'Body'
BODY.data.materials.clear(); BODY.data.materials.append(MATS['mail'])
bm = bmesh.new(); bm.from_mesh(BODY.data)
dl = bm.verts.layers.deform.active
gi = BODY.vertex_groups['Cabeca'].index
gp = BODY.vertex_groups['Pescoco'].index
kill = [v for v in bm.verts if v[dl].get(gi, 0) > 0.5 or (v[dl].get(gp, 0) > 0.5 and (BODY.matrix_world @ v.co).z > 1.50)]
bmesh.ops.delete(bm, geom=kill, context='VERTS')
bm.to_mesh(BODY.data); bm.free()
for p in BODY.data.polygons: p.use_smooth = False
for img in list(bpy.data.images): bpy.data.images.remove(img)

tri = lambda ob: sum(len(p.vertices) - 2 for p in ob.data.polygons)
total = 0
for ob in (BODY, armour, cape, sb, shand):
    print('TRIS %-11s %6d' % (ob.name, tri(ob))); total += tri(ob)
print('TRIS total       %6d' % total)

if HERO:
    # strand mane: clumps of child hairs around each guide, parented to the head
    rh = random.Random(9)
    strands = []
    for pts, nr in MANE:
        for c in range(70):
            u, v = rh.gauss(0, 1), rh.gauss(0, 1)
            spread = rh.uniform(0.006, 0.02)
            ph = rh.uniform(0, TAU)
            sl = rh.uniform(0.75, 1.05)
            q = []
            for i, p in enumerate(pts):
                t = i / (len(pts) - 1)
                tan = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
                s1 = tan.cross(nr).normalized(); s2 = tan.cross(s1).normalized()
                k = spread * (0.35 + 1.6 * t ** 1.4)
                wav = 0.004 * math.sin(ph + t * 9) * t
                q.append(p + s1 * (u * k + wav) + s2 * (v * k * 0.6))
            # shorten some hairs for a ragged end
            cut = max(4, int(len(q) * sl))
            strands.append(q[:cut] if sl < 0.9 else q)
    hc = bpy.data.hair_curves.new('Mane')
    hc.add_curves([len(q) for q in strands])
    flat = [c for q in strands for p in q for c in p]
    hc.attributes['position'].data.foreach_set('vector', flat)
    rad = hc.attributes.new('radius', 'FLOAT', 'POINT')
    rv = []
    for q in strands:
        rv += [0.00035 * (1 - 0.7 * i / (len(q) - 1)) for i in range(len(q))]
    rad.data.foreach_set('value', rv)
    mane = bpy.data.objects.new('Mane', hc)
    bpy.context.scene.collection.objects.link(mane)
    mane.parent = ARM; mane.parent_type = 'BONE'; mane.parent_bone = 'Cabeca'
    bpy.context.view_layer.update()
    mane.matrix_world = Matrix.Identity(4)
    print('MANE strands', len(strands))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'knight_hero.blend'))
    print('WROTE', os.path.join(OUT, 'knight_hero.blend'))
    sys.exit(0)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'knight.blend'))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'knight_noanim.glb'),
    export_format='GLB', export_animations=False, export_extras=True,
    export_skins=True, export_yup=True, export_apply=False,
    export_texcoords=False, export_attributes=False)
print('WROTE', os.path.join(OUT, 'knight_noanim.glb'))
