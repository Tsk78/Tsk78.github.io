"""Build the crowned rune knight around the CC0 Scitizia rig.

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
        self.faces.append(tuple(idx)); self.fm.append(mat)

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


def loft(M, fr, secs, w, n=10, mat='steel', cap0=True, cap1=True, keel=0.0, rot=0.0,
         arc=None, back_keel=0.0):
    """Ring sections around fr.up. secs: (y, rs, rf, rb[, cf[, mat]]).
    rs side radius, rf front, rb back, cf forward shift of the centre.
    mat on a section colours the band from it to the next one.
    arc=(a0, a1) builds an open shell between those angles (radians, 0 = +s,
    pi/2 = front)."""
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
    (-0.055, 0.112, 0.118, 0.122, -0.012, 'edge'),
    (-0.040, 0.114, 0.122, 0.124, -0.012),
    (0.020, 0.116, 0.128, 0.128, -0.012),
    (0.105, 0.121, 0.134, 0.132, -0.012, 'edge'),
    (0.118, 0.123, 0.136, 0.134, -0.012),
    (0.190, 0.119, 0.130, 0.130, -0.012),
    (0.235, 0.100, 0.108, 0.112, -0.016),
    (0.262, 0.064, 0.068, 0.076, -0.020),
    (0.278, 0.022, 0.024, 0.030, -0.022),
], W_HEAD, n=12, keel=0.022, cap0=False)
# glowing visor: two straight eye slits slanting up and out (a broken V),
# over a T breath slit down the prow
for sgn in (1, -1):
    path = [(0.122 + 0.034 * i / 4, math.pi / 2 - sgn * (0.12 + 0.46 * i / 4)) for i in range(5)]
    vein(ARMOUR, helm, path, W_HEAD, 'glow_visor', width=0.017, off=0.002)
vein(ARMOUR, helm, [(0.112 - 0.013 * i, math.pi / 2) for i in range(6)], W_HEAD, 'glow_blue', width=0.008, off=0.002)
# brow plates jutting over each eye, following the slant
for sgn in (1, -1):
    P, N = [], []
    for i in range(5):
        p, nr = helm(0.146 + 0.036 * i / 4, math.pi / 2 - sgn * (0.06 + 0.56 * i / 4), 0.003)
        P.append(p); N.append(nr)
    ridge(ARMOUR, P, N, W_HEAD, width=0.022, height=0.014, mat='edge', taper=False)

# crown: gold band, nine tall and short spikes leaning out, three glowing gems
crown_fr = Frame(hd.o + hd.f * -0.014, hd.up)
loft(ARMOUR, crown_fr, [
    (0.186, 0.127, 0.140, 0.138, 0, 'gold'),
    (0.226, 0.122, 0.132, 0.131, 0, 'gold'),
    (0.232, 0.128, 0.139, 0.137, 0, 'gold'),
], W_HEAD, n=18, mat='gold', cap0=False, cap1=False)
for i in range(9):
    a = math.pi / 2 + TAU * i / 9
    tall = i % 2 == 0
    base = crown_fr.p(math.cos(a) * 0.126, 0.226, math.sin(a) * 0.137)
    out = crown_fr.d(math.cos(a), 0, math.sin(a))
    spike(ARMOUR, base, crown_fr.up * 1 + out * (0.16 if tall else 0.28), 0.115 if tall else 0.062,
          0.022 if tall else 0.016, W_HEAD, n=4, mat='gold', up=out)
    if tall:
        g = crown_fr.p(math.cos(a) * 0.141, 0.206, math.sin(a) * 0.152)
        spike(ARMOUR, g, out, 0.012, 0.011, W_HEAD, n=4, mat='glow_cyan')
        spike(ARMOUR, g, -out, 0.004, 0.011, W_HEAD, n=4, mat='glow_cyan')

# plume: one crimson flame crest streaming back off the crown, two smaller
# tongues beside it; diamond section so it reads from behind as well
W_PLUME = {'Cabeca': 1.0}
X = Vector((1, 0, 0))
def flame(x0, z0, k, ph, hk):
    st = 18
    rows = []
    for i in range(st + 1):
        t = i / st
        p = Vector((x0 * (1 + 1.5 * t) + 0.022 * math.sin(5 * t + ph) * t,
                    -0.03 + 0.50 * k * t ** 0.9,
                    z0 + 0.05 * math.sin(math.pi * min(1, t * 1.5)) - 0.52 * k * t ** 1.8))
        rows.append(p)
    ids = []
    for i, p in enumerate(rows):
        t = i / st
        tan = (rows[min(i + 1, st)] - rows[max(i - 1, 0)]).normalized()
        up = X.cross(tan).normalized()
        jag = (1.45, 0.75, 1.0)[i % 3]
        ht = hk * (0.075 * (1 - t) ** 0.6 + 0.01) * jag
        hb = hk * (0.03 * (1 - t) ** 0.8 + 0.004) * (1.3 if i % 4 == 2 else 1.0)
        w = 0.028 * (1 - t) ** 0.7 + 0.003
        ids.append([ARMOUR.vert(p + up * ht, W_PLUME), ARMOUR.vert(p + X * w, W_PLUME),
                    ARMOUR.vert(p - up * hb, W_PLUME), ARMOUR.vert(p - X * w, W_PLUME)])
    for i in range(st):
        a, b = ids[i], ids[i + 1]
        for q in range(4):
            ARMOUR.face((a[q], a[(q + 1) % 4], b[(q + 1) % 4], b[q]), 'plume')
    ARMOUR.face(tuple(reversed(ids[0])), 'plume')
top_z = hd.o.z + 0.262
flame(0.0, top_z, 1.0, 0.0, 1.0)
flame(0.04, top_z - 0.025, 0.72, 1.7, 0.6)
flame(-0.04, top_z - 0.025, 0.78, 3.0, 0.6)

# ================================================================ NECK / SCARF
nk = bone_frame('Pescoco')
W_NECK = {'Pescoco': 0.5, 'Peito': 0.5}
loft(ARMOUR, nk, [
    (-0.050, 0.150, 0.150, 0.150, 0.0, 'cloth'),
    (-0.010, 0.135, 0.130, 0.140, 0.0, 'cloth'),
    (0.030, 0.112, 0.112, 0.122, -0.005, 'cloth'),
    (0.065, 0.098, 0.100, 0.108, -0.008, 'cloth'),
    (0.075, 0.080, 0.080, 0.090, -0.008, 'cloth'),
], W_NECK, n=11, mat='cloth', cap0=False, cap1=False, rot=0.2)
# two torn tails off the back of the scarf
for sgn, ln in ((1, 0.34), (-1, 0.26)):
    pts, nrs = [], []
    for i in range(7):
        t = i / 6
        pts.append(Vector((sgn * (0.04 + 0.05 * t), 0.135 + 0.03 * t, 1.47 - ln * t)))
        nrs.append(Vector((0, 1, 0.15)).normalized())
    band(ARMOUR, pts, nrs, {'Peito': 1.0}, width=0.07, thick=0.008, mat='cloth')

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
# chest V of rune light with branching cracks
for sgn in (1, -1):
    path = [(0.235 - 0.215 * (i / 8), math.pi / 2 - sgn * (0.78 * (1 - i / 8) ** 1.1 + 0.02)) for i in range(9)]
    path = [(y + (0.008 if i % 2 else -0.004), a) for i, (y, a) in enumerate(path)]
    vein(ARMOUR, cuirass, path, W_CHEST, 'glow_cyan', width=0.013)
    vein(ARMOUR, cuirass, [(0.15 - 0.01 * i, math.pi / 2 - sgn * (0.42 + 0.09 * i)) for i in range(4)], W_CHEST, 'glow_blue', width=0.007)
    vein(ARMOUR, cuirass, [(0.10 + 0.012 * i, math.pi / 2 - sgn * (0.24 + 0.1 * i)) for i in range(3)], W_CHEST, 'glow_blue', width=0.006)
vein(ARMOUR, cuirass, [(0.02 - 0.012 * i, math.pi / 2 + (0.03 if i % 2 else -0.03)) for i in range(5)], W_CHEST, 'glow_cyan', width=0.010)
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
lames = [(-0.115, -0.005, 0.055, 0.150, 0.05), (-0.020, 0.075, 0.120, 0.160, 0.045), (0.060, 0.150, 0.110, 0.140, 0.035)]
for i, (y0, y1, ra, rb_, kl) in enumerate(lames):
    loft(L, pf, [
        (y0, ra * 0.85, ra, ra * 0.85, 0.0),
        (y1 - 0.016, rb_ * 0.92, rb_, rb_ * 0.92, 0.0, 'edge'),
        (y1, rb_ * 0.98, rb_ * 1.06, rb_ * 0.98, 0.0),
    ], W_PAUL, n=10, arc=(-0.25, math.pi + 0.25), keel=kl)
for j, (y, ang, ln) in enumerate([(-0.06, 1.35, 0.22), (0.00, 1.75, 0.17), (0.055, 2.15, 0.12)]):
    base = pf.p(math.cos(ang) * 0.10, y, math.sin(ang) * 0.12)
    d = pf.d(math.cos(ang) * 0.5, -0.7, math.sin(ang) * 0.8) + Vector((0, 0.2, 0.75))
    spike(L, base, d, ln, 0.032, W_PAUL, n=4, mat='steel')
# arm rune veins and a violet arc between the spikes
W_ARC = W_PAUL
a0 = pf.p(0.0, -0.01, 0.17); a1 = pf.p(-0.07, 0.10, 0.15)
pts = zigzag(a0, a1, 6, 0.012, pf.d(0, 1, 0), 3)
ridge(L, pts, [pf.d(0, 0, 1)] * len(pts), W_ARC, width=0.006, height=0.004, mat='glow_violet')

fa = bone_frame('Antebraco_E')
W_FA = {'Antebraco_E': 1.0}
# couter with a rear spike
loft(L, fa, [
    (-0.050, 0.040, 0.050, 0.060, 0.0),
    (-0.020, 0.072, 0.074, 0.088, 0.0, 'edge'),
    (0.010, 0.074, 0.076, 0.090, 0.0),
    (0.040, 0.050, 0.060, 0.065, 0.0),
], W_FA, n=8, back_keel=0.02)
spike(L, fa.p(0.0, 0.0, -0.088), fa.d(0.25, -0.2, -1), 0.09, 0.022, W_FA)
vamb = loft(L, fa, [
    (0.040, 0.060, 0.062, 0.064),
    (0.170, 0.052, 0.055, 0.056),
    (0.190, 0.056, 0.060, 0.060, 0, 'edge'),
    (0.230, 0.074, 0.080, 0.080),
    (0.240, 0.070, 0.074, 0.074),
], W_FA, n=8, rot=math.pi / 8, cap0=False, cap1=False, keel=0.012)
for k in range(4):        # jagged cuff flanges
    a = math.pi / 8 + k * math.pi / 2
    base = fa.p(math.cos(a) * 0.07, 0.205, math.sin(a) * 0.074)
    spike(L, base, fa.d(math.cos(a) * 0.9, -0.55, math.sin(a) * 0.9), 0.05, 0.02, W_FA)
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
for j in range(4):
    z = -0.036 + 0.026 * j
    base = hn.p(-0.004, 0.095, z)
    d = hn.d(0.55, 1.0, 0.05 * (j - 1.5))
    # two segments per claw: knuckle then talon curling toward the palm
    mid = base + d * 0.055
    spike(L, base, d, 0.055 + 0.01, 0.014, W_H, n=4, mat='steel')
    spike(L, mid, hn.d(1.1, 1.0, 0.0), 0.05 + (0.012 if j in (1, 2) else 0), 0.009, W_H, n=4, mat='edge')
spike(L, hn.p(0.02, 0.02, 0.06), hn.d(0.7, 0.6, 0.6), 0.07, 0.013, W_H, n=4, mat='edge')
# violet lightning crackling off the claws
for j, sd in ((0, 11), (1, 12)):
    a0 = hn.p(0.05, 0.16, -0.03 + 0.05 * j); a1 = a0 + hn.d(0.6, 1.0, 0.2 - 0.5 * j) * 0.09
    pts = zigzag(a0, a1, 5, 0.01, hn.d(0, 0, 1), sd)
    ridge(L, pts, [hn.d(-1, 0, 0)] * len(pts), W_H, width=0.005, height=0.004, mat='glow_violet')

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
spike(L, sh.p(0.0, -0.005, 0.15), sh.d(0, -0.5, 1), 0.06, 0.022, W_SH)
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
def make_sword(M, fr, w, blade=1.0):
    """Greatsword along fr.up, grip centred on fr.o, blade toward +up."""
    # grip and pommel
    loft(M, fr, [(-0.115, 0.016, 0.016, 0.016), (0.115, 0.018, 0.018, 0.018)], w, n=6, mat='leather')
    for y in (-0.08, -0.03, 0.02, 0.07):
        loft(M, fr, [(y - 0.004, 0.0195, 0.0195, 0.0195), (y + 0.004, 0.0195, 0.0195, 0.0195)], w, n=6, mat='gold', cap0=False, cap1=False)
    loft(M, fr, [(-0.170, 0.000, 0.000, 0.000), (-0.150, 0.034, 0.034, 0.034), (-0.125, 0.030, 0.030, 0.030), (-0.112, 0.012, 0.012, 0.012)], w, n=6, mat='gold')
    spike(M, fr.p(0, -0.152, 0.036), fr.d(0, 0, 1), 0.005, 0.01, w, n=4, mat='glow_cyan')
    spike(M, fr.p(0, -0.152, -0.036), fr.d(0, 0, -1), 0.005, 0.01, w, n=4, mat='glow_cyan')
    # curved gold crossguard sweeping toward the blade, split into a fork
    for sgn in (1, -1):
        pts, nrs = [], []
        for i in range(8):
            t = i / 7
            pts.append(fr.p(sgn * 0.17 * t, 0.12 + 0.06 * t ** 2.2, 0))
            nrs.append(fr.d(0, 0, 1))
        band(M, [p - fr.f * 0.014 for p in pts], nrs, w, width=0.03 - 0.016 * 0, thick=0.028, mat='gold')
        spike(M, pts[-1], fr.d(sgn * 0.5, 1, 0), 0.06, 0.016, w, n=4, mat='gold')
    box(M, fr.p(0, 0.122, 0), fr.s * 0.034, fr.up * 0.014, fr.f * 0.024, w, mat='gold')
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
        ridge(M, pts, [fr.d(0, 0, s2)] * len(pts), w, width=0.008, height=0.0015, mat='glow_cyan')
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

tip = make_sword(SWORD_H, Frame(Vector((0, 0, 0)), (0, 0, 1), f=(0, -1, 0)), {'Mao_D': 1.0})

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

mat('steel', (0.022, 0.024, 0.03), metal=0.6, rough=0.36)
mat('edge', (0.30, 0.31, 0.35), metal=0.6, rough=0.3)
mat('gold', (0.86, 0.56, 0.16), metal=1.0, rough=0.28, emit=(0.55, 0.32, 0.05), strength=0.35)
mat('cloth', (0.16, 0.008, 0.014), rough=0.9, emit=(0.05, 0.0, 0.004), strength=1.0)
mat('plume', (0.30, 0.012, 0.012), rough=0.8, emit=(0.50, 0.025, 0.015), strength=1.0)
mat('leather', (0.045, 0.026, 0.018), rough=0.85)
mat('blade', (0.55, 0.58, 0.64), metal=1.0, rough=0.2)
mat('mail', (0.025, 0.026, 0.03), metal=0.4, rough=0.7)
mat('glow_visor', (0.6, 0.95, 1.0), emit=(0.55, 0.95, 1.0), strength=6.0)
mat('glow_cyan', (0.2, 0.85, 1.0), emit=(0.15, 0.85, 1.0), strength=4.0)
mat('glow_blue', (0.25, 0.45, 1.0), emit=(0.22, 0.42, 1.0), strength=4.0)
mat('glow_violet', (0.55, 0.3, 1.0), emit=(0.55, 0.25, 1.0), strength=4.0)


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

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'knight.blend'))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'knight_noanim.glb'),
    export_format='GLB', export_animations=False, export_extras=True,
    export_skins=True, export_yup=True, export_apply=False,
    export_texcoords=False, export_attributes=False)
print('WROTE', os.path.join(OUT, 'knight_noanim.glb'))
