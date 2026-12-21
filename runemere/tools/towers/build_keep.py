# Beacon Keep (Runemere stop F, plan 3.7 / 4.7): source model.
# Run: python build_keep.py <out.blend> [draft|final]
# A square keep 10 x 10 m, 26 m to the crenellations, on a battered plinth;
# a round turret on the NE corner with an external stair spiralling around it
# (it passes through the keep's corner once per lap); an iron brazier cage 3 m
# tall on the roof (the beacon); a two-storey timber rookery 8 x 6 m on the
# east side; two 6 m heraldic banners on the west face, toward the Mere.
# Blender Z up, origin at the centre of the base at ground level, authored in
# plan orientation (+X east, +Y north).
import bpy, bmesh, math, random, sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import *
from mathutils import Vector, Matrix
from mathutils import noise as mn

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1]
Q = sys.argv[-1] if sys.argv[-1] in ('draft', 'final') else 'draft'
setup(Q)
A = lib.A
rnd = random.Random(5)
S2 = math.sqrt(2)
HS = 192 if Q == 'final' else 96

# ------------------------------------------------------------------ materials
M_STONE = pbr('keep_stone', 'castle_wall_varriation', 3.0, tint=(0.86, 0.88, 0.9), sat=0.55, val=0.9, grime=0.35, streak=0.7, moss=0.6, macro=0.2)
M_TRIM = pbr('keep_trim', 'castle_wall_varriation', 4.0, tint=(0.9, 0.9, 0.9), sat=0.45, val=1.0, grime=0.4, streak=0.4)
M_SLATE = pbr('slate', 'roof_slates_03', 2.4, tint=(0.8, 0.84, 0.9), sat=0.6, val=0.85, bump=1.2)
M_OAK = pbr('oak', 'weathered_planks', 2.0, tint=(0.6, 0.48, 0.38), sat=1.0, val=0.5, grime=0.25)
M_PLANK = pbr('planks', 'medieval_wood', 2.0, tint=(1.0, 0.88, 0.74), val=1.25, grime=0.2)
M_IRON = pbr('iron', 'rust_coarse_01', 1.0, tint=(0.4, 0.37, 0.35), sat=0.35, val=0.45, metallic=0.55, rough_add=0.1)
M_DARK = simple('void', (0.012, 0.011, 0.01), rough=1.0)
M_GLASS = emissive('window_glass', (1.0, 0.62, 0.26), 9.0, tex=os.path.join(A, 'glass.png'))
M_COAL = emissive('beacon_coals', (1.0, 0.32, 0.08), 6.0)
M_FLAME = emissive('beacon_flame', (1.0, 0.62, 0.3), 12.0, tex=os.path.join(A, 'flame.png'), alpha=True)
M_BANNER = simple('heraldry', (1, 1, 1), rough=0.9, tex=os.path.join(A, 'heraldry.jpg'))
M_BANNER.use_backface_culling = False
STONE = os.path.join(A, 'castle_wall_varriation', 'Displacement.jpg')

def twin(fn, name, mat, mode='box', voxel=0.05, disp=STONE, tile=3.0, amp=0.05, noise_amp=0.03, seed=0, remesh=True, **kw):
    """Build a piece in LOW and its HIGH twin with the same generator."""
    lo = fn(name, 'LOW')
    hi = fn('src_' + name, 'HIGH')
    high(hi, name + '_hi', mat, mode, voxel=voxel, disp=disp, tile=tile, amp=amp, noise_amp=noise_amp, seed=seed, remesh=remesh, **kw)
    return lo

# ------------------------------------------------------------------ the keep body
H = 5.0                                   # half width of the walls
body = [(5.65 * S2, -0.3), (5.65 * S2, 0.4), (H * S2, 2.4),
        (H * S2, 11.8), ((H + 0.12) * S2, 11.84), ((H + 0.12) * S2, 12.14), (H * S2, 12.18),   # string course
        (H * S2, 24.6)]
twin(lambda n, c: lathe(n, body, 4, c, a0=math.pi / 4), 'keep_body', M_STONE, voxel=0.05, seed=1)
# machicolated parapet: an overhanging band on stepped corbels, then merlons
PO, PI = 5.42, 4.72
band = [(PO * S2, 23.8), (PO * S2, 25.2), (PI * S2, 25.2), (PI * S2, 23.8), (PO * S2, 23.8)]
twin(lambda n, c: lathe(n, band, 4, c, cap_bottom=False, cap_top=False, a0=math.pi / 4), 'parapet', M_TRIM, voxel=0.035, seed=2, amp=0.03)
CORB = [(-0.2, 0.0), (0.12, 0.0), (0.12, 0.25), (0.26, 0.25), (0.26, 0.5), (0.42, 0.5), (0.42, 0.82), (-0.2, 0.82)]
SIDES = [('x', 1), ('x', -1), ('y', 1), ('y', -1)]
def corbels(n, c):
    ps = []
    for ax, sg in SIDES:
        for i in range(9):
            u = -4.4 + i * 1.1
            w = 0.34
            Sx = Matrix(((0, 1, 0, -w / 2), (1, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
            ps.append(prism(n, CORB, w, wall_frame(ax, sg, H, u, 23.0) @ Sx, c))
    return join(ps, n)
twin(corbels, 'corbels', M_TRIM, voxel=0.025, seed=3, amp=0.02, noise_amp=0.015)
MER = []
def merlons(n, c):
    ps = []
    for ax, sg in SIDES:
        for i in range(6):
            u = -4.95 + i * 1.65
            M = wall_frame(ax, sg, (PO + PI) / 2, u, 25.2)
            ps.append(box(n, (0.92, PO - PI, 1.0), (0, 0, 0.5), cname=c))
            xform(ps[-1], M)
            if c == 'LOW': MER.append(list(M @ Vector((0, 0, 1.0))))
    return join(ps, n)
twin(merlons, 'merlons', M_TRIM, voxel=0.03, seed=4, amp=0.03)

# ------------------------------------------------------------------ NE turret and its spiral stair
TC = (6.0, 6.0); TR = 2.0
tprof = [(2.3, -0.3), (2.3, 0.4), (TR, 2.4), (TR, 25.0), (2.3, 25.5), (2.3, 26.6), (1.75, 26.6), (1.75, 26.25)]
twin(lambda n, c: lathe(n, tprof, 32 if c == 'LOW' else HS, c, centre=TC), 'turret', M_STONE, 'cyl', voxel=0.05, seed=5, rref=TR, centre=TC)
def tmerlons(n, c):
    ps = []
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        M = frame_at(a, 2.03, 26.6); M = Matrix.Translation((*TC, 0)) @ M
        ps.append(box(n, (0.75, 0.55, 0.9), (0, 0, 0.45), cname=c)); xform(ps[-1], M)
    return join(ps, n)
twin(tmerlons, 'turret_merlons', M_TRIM, voxel=0.03, seed=6, amp=0.03)
# the stair: three laps, each 270 degrees of cantilevered wedge steps from the
# east wall round to the north wall, then through the keep's corner (a doorway
# in each wall face) for the remaining 90 degrees
NSTEP, RISE, DA = 24, 0.315, math.radians(270 / 24)
STAIR = []
def wedge(bm, r0, r1, a0, a1, z0, z1):
    vs = []
    for z in (z0, z1):
        for r, a in ((r0, a0), (r1, a0), (r1, a1), (r0, a1)):
            vs.append(bm.verts.new((TC[0] + r * math.cos(a), TC[1] + r * math.sin(a), z)))
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([vs[i] for i in f])
DOORS = []
def stair(n, c):
    bm = bmesh.new()
    z = 0.3
    for lap in range(3):
        a = math.radians(270)
        for s in range(NSTEP):
            top = z + (s + 1) * RISE
            wedge(bm, TR - 0.1, TR + 1.15, a + s * DA - 0.01, a + (s + 1) * DA + 0.01, top - 0.42, top)
            if lap == 0 and c == 'LOW': STAIR.append((TC[0] + (TR + 0.6) * math.cos(a + (s + 0.5) * DA), TC[1] + (TR + 0.6) * math.sin(a + (s + 0.5) * DA), top))
        zend = z + NSTEP * RISE
        if c == 'LOW' and lap < 2: DOORS.append(('y', zend)); DOORS.append(('x', zend + 0.8))
        z = zend + 0.8
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to(n, bm, c)
twin(stair, 'stair', M_TRIM, 'box', voxel=0.03, seed=7, amp=0.02, noise_amp=0.015)
STAIR_TOP = 0.3 + 3 * NSTEP * RISE + 2 * 0.8
# a landing where the last lap reaches the wall-walk, and the stair doorways
twin(lambda n, c: box(n, (1.3, 1.2, 0.4), (3.45, 5.8, STAIR_TOP - 0.2), cname=c), 'landing', M_TRIM, voxel=0.03, seed=8, amp=0.02)
def doorway_m(ax, zb):
    # north wall (facing north, right is west): x = -u ; east wall (right is north): y = u
    return wall_frame('y', 1, H, -3.45, zb) if ax == 'y' else wall_frame('x', 1, H, 3.45, zb)
sd_in = round_arch(0.95, 1.55, 6); sd_out = round_arch(0.95, 1.55, 6, off=0.22)
for i, (ax, zb) in enumerate(DOORS):
    if zb is None: continue
    M = doorway_m(ax, zb)
    twin(lambda n, c: ring_frame(n, sd_out, sd_in, -0.3, 0.16, M, c), 'sdoor_%d' % i, M_TRIM, voxel=0.02, seed=20 + i, amp=0.015, noise_amp=0.01)
    twin(lambda n, c: flat(n, sd_in, M @ Matrix.Translation((0, 0.02, 0)), c), 'sdoor_void_%d' % i, M_DARK, remesh=False, disp=None, noise_amp=0)

# ------------------------------------------------------------------ west door, slits, lit windows
WD = wall_frame('x', -1, H, 0.0, 0.45)
din = round_arch(1.8, 2.3, 8); dout = round_arch(1.8, 2.3, 8, off=0.38)
twin(lambda n, c: ring_frame(n, dout, din, -0.4, 0.4, WD, c), 'door_frame', M_TRIM, voxel=0.025, seed=30, amp=0.02, noise_amp=0.012)
twin(lambda n, c: flat(n, din, WD @ Matrix.Translation((0, 0.05, 0)), c), 'door', M_PLANK, remesh=False, disp=None, noise_amp=0)
for zz in (0.5, 1.4, 2.3):
    s = box('src_strap', (1.72, 0.03, 0.1), (0, 0.08, zz), cname='HIGH'); xform(s, WD)
    high(s, 'strap_hi', M_IRON, 'box', remesh=False, noise_amp=0, bevel=0.008)
WD0 = wall_frame('x', -1, H, 0.0, 0.0)
for lvl, (sz, ct) in enumerate((((2.8, 0.8, 0.75), (0, 0.85, 0.075)), ((3.6, 0.7, 0.52), (0, 1.55, -0.04)))):
    twin(lambda n, c: xform(box(n, sz, ct, cname=c), WD0), 'step_%d' % lvl, M_TRIM, voxel=0.03, seed=31 + lvl, amp=0.02)
# arrow slits (frame + dark void), per wall: (axis, sign, u, z)
SLITS = [('y', -1, -2.6, 6.0), ('y', -1, 2.6, 6.0), ('y', -1, 0.0, 9.0), ('y', -1, -2.2, 19.5), ('y', -1, 2.2, 19.5),
         ('y', 1, -1.5, 7.0), ('y', 1, 1.0, 17.0),
         ('x', -1, -2.6, 6.5), ('x', -1, 2.6, 6.5), ('x', -1, 0.0, 9.5),
         ('x', 1, 0.0, 13.5), ('x', 1, -2.4, 19.0), ('x', 1, 2.0, 21.0)]
sin_ = [(-0.09, 0), (0.09, 0), (0.09, 1.25), (0, 1.38), (-0.09, 1.25)]
sout = [(-0.32, -0.25), (0.32, -0.25), (0.32, 1.45), (0, 1.68), (-0.32, 1.45)]
def slits(n, c, void=False):
    ps = []
    for ax, sg, u, z in SLITS:
        M = wall_frame(ax, sg, H, u, z)
        ps.append(flat(n, sin_, M @ Matrix.Translation((0, 0.03, 0)), c) if void else ring_frame(n, sout, sin_, -0.2, 0.12, M, c))
    return join(ps, n)
twin(slits, 'slits', M_TRIM, voxel=0.02, seed=40, amp=0.0, noise_amp=0.01)
twin(lambda n, c: slits(n, c, True), 'slit_voids', M_DARK, remesh=False, disp=None, noise_amp=0)
# two lit two-light windows high on the south and north faces (the watch room)
KWIN = []
for i, (ax, sg, u) in enumerate((('y', -1, 0.0), ('y', 1, 1.8))):
    M = wall_frame(ax, sg, H, u, 15.2)
    for side in (-0.42, 0.42):
        Ms = M @ Matrix.Translation((side, 0, 0))
        inner = lancet(0.6, 1.3, 5); outer = lancet(0.6, 1.3, 5, off=0.18)
        twin(lambda n, c: ring_frame(n, outer, inner, -0.25, 0.25, Ms, c), 'kwin_%d' % i, M_TRIM, voxel=0.02, seed=50 + i, amp=0.015, noise_amp=0.01)
        p = flat('keep_window_%d%s' % (i, 'ab'[side > 0]), inner, Ms @ Matrix.Translation((0, 0.06, 0)), 'NODES', M_GLASS)
    twin(lambda n, c: xform(box(n, (2.2, 0.5, 0.15), (0, 0.1, -0.3), cname=c), M), 'ksill_%d' % i, M_TRIM, voxel=0.02, seed=55 + i, amp=0.015)
    KWIN.append(dict(centre=list(M @ Vector((0, 0.0, 1.0))), normal=list((M.to_3x3() @ Vector((0, 1, 0))).normalized())))

# ------------------------------------------------------------------ banners on the west face
BAN = []
def banner(i, y):
    W_, L_ = 1.7, 6.0
    top = 22.4; x0 = -H - 0.32
    bm = bmesh.new(); lay = bm.loops.layers.uv.new('UVMap')
    nx, nz = 6, 16
    grid = []
    for j in range(nz + 1):
        row = []
        t = j / nz
        for k in range(nx + 1):
            s = k / nx
            yy = y + (s - 0.5) * W_
            zz = top - t * L_
            # swallowtail: the middle of the bottom edge is cut up
            if j == nz: zz += 0.75 * (1 - abs(s - 0.5) * 2)
            fold = 0.07 * math.sin(s * math.pi * 3 + i) * (0.4 + t)
            row.append(bm.verts.new((x0 - fold - 0.15 * t * t, yy, zz)))
        grid.append(row)
    for j in range(nz):
        for k in range(nx):
            f = bm.faces.new((grid[j][k], grid[j + 1][k], grid[j + 1][k + 1], grid[j][k + 1]))
            for l, (jj, kk) in zip(f.loops, ((j, k), (j + 1, k), (j + 1, k + 1), (j, k + 1))):
                vz = 1 - jj / nz
                if jj == nz: vz += 0.75 * (1 - abs(kk / nx - 0.5) * 2) / L_
                # facing west, the viewer's right is south (-y): u runs from +y to -y
                l[lay].uv = (i * 0.5 + (1 - kk / nx) * 0.5, vz)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.x > 0: f.normal_flip()
    o = bm_to('banner_%s' % 'SK'[i], bm, 'NODES', M_BANNER)
    smooth(o)
    BAN.append(dict(name=o.name, top=[x0, y, top], width=W_, length=L_))
    return o
for i, y in enumerate((2.6, -2.6)):
    banner(i, y)
    # iron pole from the wall with a cross-bar and a finial knob
    def pole(n, c, y=y):
        a = iron_bar(n, [(-H + 0.1, y, 22.45), (-H - 0.5, y, 22.45)], 0.04, 4, c)
        b = iron_bar(n + 'x', [(-H - 0.32, y - 0.95, 22.45), (-H - 0.32, y + 0.95, 22.45)], 0.035, 4, c)
        k = iron_bar(n + 'k', [(-H - 0.32, y - 1.0, 22.45), (-H - 0.32, y - 1.05, 22.45)], 0.07, 4, c)
        k2 = iron_bar(n + 'k2', [(-H - 0.32, y + 1.0, 22.45), (-H - 0.32, y + 1.05, 22.45)], 0.07, 4, c)
        return join([a, b, k, k2], n)
    twin(pole, 'pole_%d' % i, M_IRON, remesh=False, disp=None, noise_amp=0)

# ------------------------------------------------------------------ the beacon: plinth, brazier cage, fire
pprof = [(2.0, 24.5), (2.0, 25.1), (1.6, 25.15), (1.6, 26.3), (1.3, 26.35), (1.3, 27.9), (1.45, 27.95), (1.45, 28.3)]   # a stepped beacon stage, so the fire clears the merlons
twin(lambda n, c: lathe(n, pprof, 8, c, a0=math.pi / 8), 'beacon_plinth', M_TRIM, voxel=0.03, seed=60, amp=0.03)
BZ = 28.3
def cage(n, c):
    ps = []
    rings = [(0.45, BZ + 0.35), (0.85, BZ + 1.05), (1.2, BZ + 2.0)]
    for i, (r, z) in enumerate(rings):
        pts = [(r * math.cos(2 * math.pi * k / 24), r * math.sin(2 * math.pi * k / 24), z) for k in range(25)]
        ps.append(iron_bar(n + 'r%d' % i, pts, 0.07 if i == 2 else 0.055, 4, c))
    for k in range(12):
        a = 2 * math.pi * k / 12
        prof = [(0.32, BZ + 0.05), (0.45, BZ + 0.35), (0.85, BZ + 1.05), (1.2, BZ + 2.0), (1.32, BZ + 2.5), (1.18, BZ + 2.85), (1.02, BZ + 2.75)]
        pts = [(r * math.cos(a), r * math.sin(a), z) for r, z in prof]
        ps.append(iron_bar(n + 'b%d' % k, pts, 0.05, 4, c))
    for k in range(3):                         # legs down to the plinth
        a = 2 * math.pi * k / 3 + 0.3
        ps.append(iron_bar(n + 'l%d' % k, [(0.45 * math.cos(a), 0.45 * math.sin(a), BZ + 0.35), (0.8 * math.cos(a), 0.8 * math.sin(a), BZ - 0.02)], 0.05, 4, c))
    bowl = lathe(n + 'bowl', [(0.0, BZ + 0.05), (0.36, BZ + 0.05), (0.5, BZ + 0.38), (0.46, BZ + 0.4), (0.0, BZ + 0.2)], 12, c, cap_bottom=False, cap_top=False)
    ps.append(bowl)
    return join(ps, n)
twin(cage, 'brazier', M_IRON, remesh=False, disp=None, noise_amp=0)
coals = lathe('beacon_coals', [(0.0, BZ + 0.25), (0.62, BZ + 0.35), (0.78, BZ + 0.75), (0.5, BZ + 1.0), (0.0, BZ + 1.1)], 10, 'NODES')
for v in coals.data.vertices:
    v.co += Vector((rnd.uniform(-0.06, 0.06), rnd.uniform(-0.06, 0.06), rnd.uniform(-0.05, 0.08)))
coals.data.materials.append(M_COAL)
fl = []
for k in range(3):
    a = math.pi * k / 3
    M = Matrix.Translation((0, 0, BZ + 0.6)) @ Matrix.Rotation(a, 4, 'Z')
    fl.append(flat('fl%d' % k, [(-0.85, 0), (0.85, 0), (0.85, 2.7), (-0.85, 2.7)], M, 'NODES', M_FLAME))
flame = join(fl, 'beacon_flame')
M_FLAME.use_backface_culling = False

# ------------------------------------------------------------------ the rookery (east)
RX0, RX1, RY0, RY1 = H, H + 6.0, -5.0, 2.6
JET = 0.35                     # the upper storey is jettied out
def rk_box(n, c, x0, x1, y0, y1, z0, z1):
    return box(n, (x1 - x0, y1 - y0, z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), cname=c)
twin(lambda n, c: rk_box(n, c, RX0 - 0.2, RX1 + 0.1, RY0 - 0.1, RY1 + 0.1, -0.6, 0.65), 'rk_footing', M_STONE, voxel=0.04, seed=70)
twin(lambda n, c: rk_box(n, c, RX0 - 0.2, RX1, RY0, RY1, 0.65, 3.45), 'rk_lower', M_PLANK, remesh=False, disp=None, noise_amp=0, grain='z')
twin(lambda n, c: rk_box(n, c, RX0 - 0.2, RX1 + JET, RY0 - JET, RY1 + JET, 3.45, 6.4), 'rk_upper', M_PLANK, remesh=False, disp=None, noise_amp=0, grain='z')
# gable ends above the upper storey (east and west), ridge along x
RZ = 6.4; RIDGE = 9.4
def gable(n, c):
    ps = []
    for x in (RX0 - 0.2, RX1 + JET):
        pts = [(RY0 - JET, RZ), (RY1 + JET, RZ), ((RY0 + RY1) / 2, RIDGE)]
        M = Matrix(((0, 1, 0, x - 0.1), (1, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
        ps.append(prism(n, pts, 0.2, M, c))
    return join(ps, n)
twin(gable, 'rk_gable', M_PLANK, remesh=False, disp=None, noise_amp=0, grain='z')
# roof: two slabs from the ridge, overhanging 0.45
hw = (RY1 - RY0) / 2 + JET + 0.45; ym = (RY0 + RY1) / 2
pitch = math.atan2(RIDGE - RZ, hw - 0.45)
slen = (hw) / math.cos(pitch)
for sgn in (-1, 1):
    ang = pitch * sgn
    cy = ym + sgn * hw / 2; cz = RIDGE - (hw / 2) * math.tan(pitch) + 0.1
    twin(lambda n, c: box(n, (RX1 - RX0 + JET + 0.75, slen + 0.1, 0.16), ((RX0 + RX1 + JET) / 2 + 0.0, cy, cz), rot=(-ang, 0, 0), cname=c),
         'rk_roof_%d' % (sgn > 0), M_SLATE, remesh=False, disp=None, noise_amp=0, grain='y', bevel=0.0)
twin(lambda n, c: box(n, (RX1 - RX0 + JET + 0.8, 0.22, 0.22), ((RX0 + RX1 + JET) / 2, ym, RIDGE + 0.12), cname=c), 'rk_ridge', M_OAK, remesh=False, disp=None, noise_amp=0, grain='x', bevel=0.01)
# timber frame: posts, rails and braces proud of the plank infill
def frame(n, c):
    ps = []
    def beam(size, loc, rot=(0, 0, 0)): ps.append(box(n, size, loc, rot, c))
    for y in (RY0, (RY0 + RY1) / 2, RY1):            # east wall posts, lower storey
        beam((0.24, 0.24, 2.8), (RX1 + 0.04, y, 2.05))
    for x in (RX0 + 1.0, RX0 + 3.5, RX1):            # south and north wall posts
        for y in (RY0 - 0.04, RY1 + 0.04):
            beam((0.24, 0.24, 2.8), (x, y, 2.05))
    beam((0.3, RY1 - RY0 + 0.4, 0.3), (RX1 + 0.06, (RY0 + RY1) / 2, 3.45))   # jetty bressumer (east)
    for y in (RY0 - 0.06, RY1 + 0.06):
        beam((RX1 - RX0 + 0.4, 0.3, 0.3), ((RX0 + RX1) / 2, y, 3.45))
    for k in range(7):                                # joist ends under the jetty
        beam((0.5, 0.16, 0.16), (RX1 + 0.2, RY0 + 0.4 + k * (RY1 - RY0 - 0.8) / 6, 3.22))
    for y in (RY0 - JET, (RY0 + RY1) / 2, RY1 + JET):  # upper storey posts (east)
        beam((0.22, 0.22, 2.95), (RX1 + JET + 0.04, y, 4.92))
    for x in (RX0 + 1.0, RX0 + 3.5, RX1 + JET):
        for y in (RY0 - JET - 0.04, RY1 + JET + 0.04):
            beam((0.22, 0.22, 2.95), (x, y, 4.92))
    beam((0.24, RY1 - RY0 + 2 * JET + 0.3, 0.24), (RX1 + JET + 0.06, (RY0 + RY1) / 2, 6.36))   # wall plate
    for y in (RY0 - JET - 0.06, RY1 + JET + 0.06):
        beam((RX1 - RX0 + JET + 0.4, 0.24, 0.24), ((RX0 + RX1 + JET) / 2, y, 6.36))
    # braces on the long walls
    for x0 in (RX0 + 1.0, RX0 + 3.5):
        for y in (RY0 - JET - 0.05, RY1 + JET + 0.05):
            beam((0.16, 0.16, 2.6), (x0 + 1.0, y, 4.95), (0, math.radians(38), 0))
    return join(ps, n)
twin(frame, 'rk_frame', M_OAK, remesh=False, disp=None, noise_amp=0, grain='z', bevel=0.012)
# nest holes and perches on the east gable; a door and a lit window on the south
NEST = []
NESTS = [(-2.6, 7.0), (-1.2, 7.0), (0.2, 7.0), (-1.9, 8.1), (-0.5, 8.1)]
def nests(n, c, holes):
    ps = []
    for yy, zz in NESTS:
        if holes:
            oct_ = [(0.24 * math.cos(2 * math.pi * i / 8), 0.24 * math.sin(2 * math.pi * i / 8)) for i in range(8)]
            M = Matrix(((0, 1, 0, RX1 + JET + 0.13), (1, 0, 0, yy), (0, 0, 1, zz), (0, 0, 0, 1)))
            ps.append(flat(n, oct_, M, c))
        else:
            ps.append(box(n, (0.5, 0.05, 0.05), (RX1 + JET + 0.35, yy, zz - 0.32), cname=c))
    return join(ps, n)
NEST = [[RX1 + JET + 0.5, yy, zz - 0.28] for yy, zz in NESTS]
twin(lambda n, c: nests(n, c, True), 'rk_nest_holes', M_DARK, remesh=False, disp=None, noise_amp=0)
twin(lambda n, c: nests(n, c, False), 'rk_nest_perches', M_OAK, remesh=False, disp=None, noise_amp=0, grain='x')
SD = wall_frame('y', -1, -RY0, RX0 + 4.6, 0.65)
rdi = [(-0.5, 0), (0.5, 0), (0.5, 1.9), (-0.5, 1.9)]
twin(lambda n, c: flat(n, rdi, SD @ Matrix.Translation((0, 0.04, 0)), c), 'rk_door', M_OAK, remesh=False, disp=None, noise_amp=0)
SW_ = wall_frame('y', -1, -(RY0 - JET), RX0 + 2.3, 4.3)
rwi = [(-0.4, 0), (0.4, 0), (0.4, 0.9), (-0.4, 0.9)]
flat('rookery_window', rwi, SW_ @ Matrix.Translation((0, 0.04, 0)), 'NODES', M_GLASS)
twin(lambda n, c: ring_frame(n, [(-0.55, -0.15), (0.55, -0.15), (0.55, 1.05), (-0.55, 1.05)], rwi, -0.1, 0.14, SW_, c), 'rk_wframe', M_OAK, remesh=False, disp=None, noise_amp=0, grain='z', bevel=0.01)
# perch poles sticking out of the gable and the keep
PERCH = []
def perches(n, c):
    ps = []
    for (x, y, z, dx, dy, dz) in [(RX1 + JET, 1.0, 6.9, 1.4, 0.2, 0.25), (RX1 + JET, -3.8, 7.6, 1.2, -0.3, 0.2), (H, -1.0, 17.5, 1.3, 0.0, 0.3), (H, 3.0, 10.5, 1.0, 0.4, 0.15)]:
        ps.append(iron_bar(n, [(x - 0.2, y, z), (x + dx, y + dy, z + dz)], 0.04, 4, c))
        if c == 'LOW': PERCH.append([x + dx * 0.85, y + dy * 0.85, z + dz * 0.85 + 0.05])
    return join(ps, n)
twin(perches, 'perches', M_OAK, remesh=False, disp=None, noise_amp=0)

# ------------------------------------------------------------------ environment (hero only)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=220, y_subdivisions=220, size=220)
g = bpy.context.object; g.name = 'ground'; link(g, 'ENV')
for v in g.data.vertices:
    x, y = v.co.x, v.co.y
    d = math.hypot(x, y)
    h = 0.0
    # a headland: falls away steeply to the west and south-west (the Mere), gentler east
    if d > 11:
        k = 1.0 if x < 0 else 0.35
        h -= min(33.0, ((d - 11) * 0.9) ** 1.25 * k)
    h += mn.fractal(Vector((x * 0.04, y * 0.04, 0)), 0.7, 2.0, 4) * (0.6 + 0.08 * max(0, d - 10))
    h += mn.noise(Vector((x * 0.4, y * 0.4, 1))) * 0.08
    v.co.z = h - 0.05
smooth(g)
mg = bpy.data.materials.new('ground'); mg.use_nodes = True; nt = mg.node_tree; N = nt.nodes; L = nt.links
tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.25,) * 3
L.new(tc.outputs['Object'], mp.inputs['Vector'])
ARCH = A
def gi(f, col=True):
    n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(os.path.join(ARCH, f), check_existing=True); n.projection = 'BOX'; n.projection_blend = 0.3
    if not col: n.image.colorspace_settings.name = 'Non-Color'
    L.new(mp.outputs['Vector'], n.inputs['Vector']); return n
rd = gi('rock_face/Diffuse.jpg'); tr = gi('rocky_trail/Diffuse.jpg'); rn = gi('rock_face/nor_gl.jpg', False)
geo = N.new('ShaderNodeNewGeometry'); sz = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sz.inputs['Vector'])
fl_ = N.new('ShaderNodeMapRange'); fl_.inputs['From Min'].default_value = 0.75; fl_.inputs['From Max'].default_value = 0.9; L.new(sz.outputs['Z'], fl_.inputs['Value'])
# rock stays grey, the flats go dark green-brown
rk = N.new('ShaderNodeMix'); rk.data_type = 'RGBA'; rk.blend_type = 'MULTIPLY'; rk.inputs['Factor'].default_value = 1; rk.inputs['B'].default_value = (0.62, 0.62, 0.64, 1)
L.new(rd.outputs['Color'], rk.inputs['A'])
gr = N.new('ShaderNodeMix'); gr.data_type = 'RGBA'; gr.blend_type = 'MULTIPLY'; gr.inputs['Factor'].default_value = 1; gr.inputs['B'].default_value = (0.26, 0.31, 0.2, 1)
L.new(tr.outputs['Color'], gr.inputs['A'])
mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(fl_.outputs['Result'], mx.inputs['Factor']); L.new(rk.outputs['Result'], mx.inputs['A']); L.new(gr.outputs['Result'], mx.inputs['B'])
bs = N['Principled BSDF']; L.new(mx.outputs['Result'], bs.inputs['Base Color'])
nmp = N.new('ShaderNodeNormalMap'); L.new(rn.outputs['Color'], nmp.inputs['Color']); L.new(nmp.outputs['Normal'], bs.inputs['Normal'])
bs.inputs['Roughness'].default_value = 0.9
g.data.materials.append(mg)
SC = os.environ.get('R3_SCANS', os.path.join(A, 'scans'))
cover = {k: load_glb(os.path.join(SC, k + '.glb')) for k in ('grass_medium_01', 'fern_02', 'rock_moss_set_01', 'boulder_01')}
for k in range(300 if Q == 'final' else 90):
    a = rnd.uniform(0, 6.283); rr = rnd.uniform(7.5, 14)
    x, y = math.cos(a) * rr, math.sin(a) * rr
    if x > 4 and -6 < y < 4: continue
    srcs = cover['grass_medium_01'] + cover['fern_02'] * (k % 6 == 0)
    if srcs: place_copy(rnd.choice(srcs), (x, y, -0.05), rnd.uniform(0, 6.3), rnd.uniform(0.7, 1.3))
for k in range(12):
    a = rnd.uniform(0, 6.283); rr = rnd.uniform(9, 15)
    x, y = math.cos(a) * rr, math.sin(a) * rr
    srcs = cover['rock_moss_set_01'] + cover['boulder_01']
    if srcs: place_copy(rnd.choice(srcs), (x, y, -0.15), rnd.uniform(0, 6.3), rnd.uniform(0.8, 1.8))

# ------------------------------------------------------------------ lights, world, cameras
world(os.path.join(A, 'dusk.hdr'), strength=0.32, rot=60)
light('moon', 'SUN', 0.5, (0.72, 0.8, 1.0), (0, 0, 0), (math.radians(55), 0, math.radians(300)), size=1.0)
BEACON = Vector((0, 0, BZ + 1.4))
light('beacon', 'POINT', 3500, (1.0, 0.55, 0.2), tuple(BEACON), size=0.6)
for k in KWIN:
    light('kwin', 'POINT', 20, (1.0, 0.6, 0.28), tuple(Vector(k['centre']) + Vector(k['normal']) * 0.4), size=0.2)
light('rk_lamp', 'POINT', 15, (1.0, 0.6, 0.28), tuple(SW_ @ Vector((0, 0.5, 0.45))), size=0.1)
light('door_lamp', 'POINT', 25, (1.0, 0.58, 0.25), tuple(WD @ Vector((1.4, 0.8, 2.8))), size=0.1)
cam('cam_hero', (-28.0, -30.0, 9.5), (0.5, 0.0, 17.0), 30)         # from the Weir Bridge road, SW
cam('cam_east', (34.0, -20.0, 6.0), (3.0, -0.5, 12.0), 35)          # rookery side
cam('cam_beacon', (-9.5, -10.0, 29.5), (0.0, 0.0, 26.8), 35)        # the brazier and battlements
cam('cam_far', (-130.0, -40.0, 8.0), (0.0, 0.0, 16.0), 70)          # read from across the Mere
bpy.context.scene.camera = bpy.data.objects['cam_hero']
render_setup(1080, 1350, 48)

low_tris = sum(tris(o) for o in coll('LOW').objects) + sum(tris(o) for o in coll('NODES').objects)
meta = dict(beacon=list(BEACON), windows=KWIN, banners=BAN, merlons=MER, nests=NEST, perches=PERCH,
            door=list(WD0 @ Vector((0, 2.8, 0))), stair_bottom=list(STAIR[0]) if STAIR else None,
            rookery_window=list(SW_ @ Vector((0, 0.3, 0.45))), low_tris=low_tris, stair_top=[3.45, 5.8, STAIR_TOP],
            colliders=[[[-5.65, -5.65, 0.0], [5.65, 5.65, 26.2]], bbox_of(['turret']), bbox_of(['stair', 'landing']), bbox_of(['rk_']), bbox_of(['step_']), bbox_of(['beacon_plinth', 'brazier'])],
            height=BZ + 2.85)
bpy.context.scene['meta'] = json.dumps(meta)
json.dump(meta, open(os.path.splitext(os.path.abspath(OUT))[0] + '.meta.json', 'w'), indent=1)
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT))
hi_tris = sum(tris(o) for o in coll('HIGH').objects)
print('saved', OUT, Q, 'low tris', low_tris, 'high tris', hi_tris)
