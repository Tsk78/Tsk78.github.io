# Hearthstead (Runemere stop B, "about", plan 4.2 / 3.2): a cruck-framed
# cottage, 10 x 7 m, a 1 m rubble ground course, timber and daub walls, a
# steep (50 deg) thatched roof with its ridge at 7.5 m, a crooked stone chimney
# (9 m) on the west gable, an undershot mill wheel (6 m) over the Millrace, a
# lean-to log store, a door left ajar with the hearth glowing inside, a lantern
# on a hook, a bench, and a small vegetable plot.
# Run: python hearthstead.py out.blend [draft|final]
# Local frame (Blender, Z up): X east, Y north, Z = 0 at the door threshold.
# The front (door, wheel) faces south (-Y). The map puts the Millrace south of
# the cottage centre ((112,182) vs the wheel at (107,175)), so the wheel sits
# on the south side over the race; its channel runs along y = -4.75 .. -8.75.
import sys, os, math, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'kit'))
import numpy as np
import bpy
from mathutils import Vector, Matrix, Euler
import common as C

OUT = sys.argv[1]; Q = sys.argv[2] if len(sys.argv) > 2 else 'draft'
C.reset(Q)
rnd = random.Random(42)
TAN = math.tan(math.radians(50))
XW, YW = 5.0, 3.5          # stone footprint half sizes
XP, YP = 4.88, 3.38        # plaster face
XT, YT = 4.92, 3.42        # timber face (proud of the plaster)
ZS, ZP = 1.0, 2.72         # top of the stone course, top of the wall plate
RIDGE = 7.5; THK = 0.70    # thatch top at the ridge line, vertical thickness
WHEEL = Vector((-3.2, -5.3, 2.0)); WR = 3.0; WW = 0.9
DOOR = (1.6, 2.6); WIN = (-0.1, 0.8)

def T(p0, p1, sx=0.2, sy=0.2): return C.beam(sx, sy, p0, p1)

# ------------------------------------------------------------------ materials
def soot(nt, col):
    """Chimney: soot creeping down from the top, damp at the foot."""
    N = nt.nodes; L = nt.links
    geo = N.new('ShaderNodeNewGeometry'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sp.inputs['Vector'])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.0; nz.inputs['Detail'].default_value = 5
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (4, 4, 0.4); L.new(geo.outputs['Position'], mp.inputs['Vector']); L.new(mp.outputs['Vector'], nz.inputs['Vector'])
    ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 1.6; L.new(sp.outputs['Z'], ad.inputs[2])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 8.0; mr.inputs['From Max'].default_value = 9.8; L.new(ad.outputs[0], mr.inputs['Value'])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; L.new(mr.outputs[0], mx.inputs['Factor'])
    L.new(col, mx.inputs['A']); mx.inputs['B'].default_value = (0.12, 0.11, 0.1, 1)
    return mx.outputs['Result']

def ridge_tone(nt, col):
    """Thatch: greyed and mossy low on the slope, fresher (golden) towards the ridge."""
    N = nt.nodes; L = nt.links
    geo = N.new('ShaderNodeNewGeometry'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sp.inputs['Vector'])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.9; nz.inputs['Detail'].default_value = 6
    ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 1.8; L.new(sp.outputs['Z'], ad.inputs[2])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 3.6; mr.inputs['From Max'].default_value = 7.2; L.new(ad.outputs[0], mr.inputs['Value'])
    old = N.new('ShaderNodeHueSaturation'); old.inputs['Saturation'].default_value = 0.7; old.inputs['Value'].default_value = 0.72; L.new(col, old.inputs['Color'])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(mr.outputs[0], mx.inputs['Factor'])
    L.new(old.outputs['Color'], mx.inputs['A']); L.new(col, mx.inputs['B'])
    return mx.outputs['Result']

C.define('stone', 'stacked_stone_wall', sat=0.28, val=1.0, tint=(0.95, 0.97, 1.0),
         extra=C.layer_grime(height=0.5, dark=0.55, moss=(0.32, 0.42, 0.22), moss_amt=0.3, scale=2.0))
C.define('chimney', 'stacked_stone_wall', sat=0.25, val=0.95, tint=(0.95, 0.96, 1.0),
         extra=C.chain(C.layer_grime(height=0.6, dark=0.55, moss=(0.32, 0.42, 0.22), moss_amt=0.22, scale=2.0), soot))
C.define('plaster', 'worn_mossy_plasterwall', sat=0.75, val=0.9, tint=(1.0, 0.95, 0.85), extra=C.layer_grime(height=1.5, dark=0.6))
C.define('timber', 'rough_wood', sat=0.55, val=0.55, tint=(0.95, 0.85, 0.75), extra=C.layer_grime(height=1.2, dark=0.65))
C.define('planks', 'weathered_planks', sat=0.6, val=0.75, tint=(0.95, 0.88, 0.8), extra=C.layer_grime(height=0.8, dark=0.6, moss=(0.3, 0.4, 0.2), moss_amt=0.03))
C.define('thatch', 'thatch_roof_angled', sat=1.25, val=1.35, tint=(1.25, 1.0, 0.68),
         extra=C.chain(ridge_tone, C.layer_grime(height=2.6, dark=0.7, moss=(0.28, 0.38, 0.18), moss_amt=0.32, scale=0.8)))
C.define('ridge', 'thatch_roof_angled', sat=1.3, val=1.55, tint=(1.3, 1.05, 0.66))
C.define('iron', 'rusty_metal_02', sat=0.15, val=0.09, metal=0.5, rough=0.65)
C.define('glow', base=(1.0, 0.62, 0.3), emit=(1.0, 0.5, 0.18), emit_strength=6.0, rough=0.5)
C.define('glow_dim', base=(0.9, 0.55, 0.3), emit=(1.0, 0.45, 0.15), emit_strength=2.5, rough=0.5)
C.define('soil', base=(0.06, 0.045, 0.03), rough=1.0)
C.define('leaf', base=(0.16, 0.26, 0.08), rough=0.7)
C.define('logs', 'rough_wood', sat=0.7, val=0.7, tint=(1.0, 0.85, 0.7), extra=lambda nt, col: endgrain(nt, col))

def endgrain(nt, col):
    """Split logs: pale, cracked end grain where the surface faces along the log (world X)."""
    N = nt.nodes; L = nt.links
    geo = N.new('ShaderNodeNewGeometry'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sp.inputs['Vector'])
    ab = N.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; L.new(sp.outputs['X'], ab.inputs[0])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.6; mr.inputs['From Max'].default_value = 0.85; L.new(ab.outputs[0], mr.inputs['Value'])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 14; nz.inputs['Detail'].default_value = 4
    cr = N.new('ShaderNodeValToRGB'); L.new(nz.outputs['Fac'], cr.inputs['Fac'])
    cr.color_ramp.elements[0].color = (0.3, 0.19, 0.1, 1); cr.color_ramp.elements[1].color = (0.62, 0.45, 0.27, 1)
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(mr.outputs[0], mx.inputs['Factor']); L.new(col, mx.inputs['A']); L.new(cr.outputs['Color'], mx.inputs['B'])
    return mx.outputs['Result']

def wood_w(amp=0.008):
    return lambda co, n: C.fbm(co * np.array([5.0, 5.0, 0.8]), 3) * amp
def stone_w(co, n):
    return C.fbm(co * 1.1, 4) * 0.035 + np.minimum(0, C.vnoise(co * 4.0) + 0.35) * 0.025
def plaster_w(co, n):
    return C.fbm(co * 0.9, 3) * 0.018 + C.fbm(co * 6, 2) * 0.003
def thatch_w(co, n):
    # lumpy coat, combed streaks running down the slope, a sagging, nibbled eave
    lump = C.fbm(co * np.array([0.7, 0.9, 0.9]), 3) * 0.06
    streak = C.fbm(co * np.array([9.0, 1.2, 0.9]), 2) * 0.018
    eave = np.clip((3.6 - co[:, 2]) / 1.2, 0, 1) * C.fbm(co * np.array([3.0, 3.0, 3.0]), 2) * 0.05
    return lump + streak + eave

# ------------------------------------------------------------------ stone ground course
STONE = dict(group='stone', mat='stone', voxel=0.022, disp=0.07, tile=1.5, weather=stone_w, drop=('-z',))
def course(name, x0, x1, y0, y1, z1=ZS, z0=-0.25):
    C.part(name, C.box(x1 - x0, y1 - y0, z1 - z0, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)), **STONE)
course('plinth_S1', -XW, DOOR[0] - 0.18, -YW, -YW + 0.62)
course('plinth_S2', DOOR[1] + 0.18, XW, -YW, -YW + 0.62)
course('plinth_N', -XW, XW, YW - 0.62, YW)
course('plinth_W', -XW, -XW + 0.62, -YW + 0.62, YW - 0.62)
course('plinth_E', XW - 0.62, XW, -YW + 0.62, YW - 0.62)
course('threshold', DOOR[0] - 0.35, DOOR[1] + 0.35, -YW - 0.45, -YW + 0.3, z1=0.0, z0=-0.3)

# ------------------------------------------------------------------ daub panels (plaster)
PL = dict(group='plaster', mat='plaster', voxel=0.025, disp=0.025, tile=1.8, weather=plaster_w)
def panel(name, x0, x1, y0, y1, z0, z1, drop):
    C.part(name, C.box(x1 - x0, y1 - y0, z1 - z0, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)), drop=drop, **PL)
panel('wall_S1', -XP, DOOR[0], -YP, -YP + 0.3, ZS, ZP, ('+y',))
panel('wall_S2', DOOR[1], XP, -YP, -YP + 0.3, ZS, ZP, ('+y',))
panel('wall_S3', DOOR[0], DOOR[1], -YP, -YP + 0.3, 2.08, ZP, ('+y', '-z'))
panel('wall_N', -XP, XP, YP - 0.3, YP, ZS, ZP, ('-y',))
panel('wall_W', -XP, -XP + 0.3, -YP + 0.3, YP - 0.3, ZS, ZP, ('+x',))
panel('wall_E', XP - 0.3, XP, -YP + 0.3, YP - 0.3, ZS, ZP, ('-x',))
# gable triangles, tucked up under the thatch
def gable(name, xs):
    zt = RIDGE - THK + 0.1
    prof = [(-YP, ZP - 0.05), (YP, ZP - 0.05), (YP, zt - TAN * YP), (0, zt), (-YP, zt - TAN * YP)]
    x0, x1 = (xs * XP - xs * 0.3, xs * XP)
    V = [(x0, y, z) for y, z in prof] + [(x1, y, z) for y, z in prof]
    n = len(prof)
    F = [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    C.part(name, (V, F), drop=('-x',) if xs > 0 else ('+x',), **PL)
gable('gable_W', -1); gable('gable_E', 1)

# ------------------------------------------------------------------ timber frame
TIM = dict(group='timber', mat='timber', voxel=0.013, disp=0.006, tile=1.6, weather=wood_w())
nb = [0]
def tim(p0, p1, sx=0.2, sy=0.2, **kw):
    vf, loc, rot = T(p0, p1, sx, sy); nb[0] += 1
    a = dict(TIM); a.update(kw)
    C.part('tim_%02d' % nb[0], vf, loc=loc, rot=rot, **a)
yS, yN = -YT + 0.1, YT - 0.1           # centre lines of the long-wall timbers (0.2 deep)
xW, xE = -XT + 0.1, XT - 0.1
# sills on the stone, wall plates on top
tim((-XT, yS, ZS + 0.1), (DOOR[0] - 0.09, yS, ZS + 0.1)); tim((DOOR[1] + 0.09, yS, ZS + 0.1), (XT, yS, ZS + 0.1))
tim((-XT, yN, ZS + 0.1), (XT, yN, ZS + 0.1))
tim((xW, -YT, ZS + 0.1), (xW, YT, ZS + 0.1)); tim((xE, -YT, ZS + 0.1), (xE, YT, ZS + 0.1))
for y in (yS, yN): tim((-XT - 0.25, y, ZP - 0.11), (XT + 0.25, y, ZP - 0.11), 0.2, 0.22)
for x in (xW, xE): tim((x, -YT, ZP - 0.11), (x, YT, ZP - 0.11), 0.2, 0.22)     # tie beams
# posts: south wall, with the door and window openings
for x in (-4.78, -3.3, -1.8, WIN[0] - 0.09, WIN[1] + 0.09, 3.8, 4.78):
    tim((x, yS, ZS + 0.2), (x, yS, ZP - 0.22), 0.18, 0.2)
for x in (DOOR[0] - 0.09, DOOR[1] + 0.09):                       # door jambs go down to the threshold
    tim((x, yS, 0.0), (x, yS, 2.08), 0.18, 0.22)
tim((DOOR[0] - 0.35, yS, 2.18), (DOOR[1] + 0.35, yS, 2.18), 0.2, 0.22)        # door lintel
tim((WIN[0] - 0.18, yS, 1.36), (WIN[1] + 0.18, yS, 1.36), 0.12, 0.22)        # window sill
tim((WIN[0] - 0.18, yS, 2.24), (WIN[1] + 0.18, yS, 2.24), 0.12, 0.2)         # window head
for a, b in ((-4.69, -3.39), (-3.21, -1.89), (3.89, 4.69)):                   # mid rails
    tim((a, yS, 1.86), (b, yS, 1.86), 0.14, 0.18)
tim((-4.7, yS, ZS + 0.22), (-3.4, yS, ZP - 0.25), 0.15, 0.18)               # braces
tim((4.7, yS, ZS + 0.22), (3.9, yS, ZP - 0.25), 0.15, 0.18)
# north wall: regular studs, two braces
for x in (-4.78, -3.2, -1.6, 0.0, 1.6, 3.2, 4.78): tim((x, yN, ZS + 0.2), (x, yN, ZP - 0.22), 0.18, 0.2)
for a, b in ((-4.69, -3.29), (-1.51, -0.09), (0.09, 1.51), (3.29, 4.69)): tim((a, yN, 1.86), (b, yN, 1.86), 0.14, 0.18)
# end walls: corner posts are shared, add a centre stud and rails
for x in (xW, xE):
    for y in (-1.2, 1.2): tim((x, y, ZS + 0.2), (x, y, ZP - 0.22), 0.2, 0.18)
# crucks: curved blades on both gables, collar, short king strut
CRUCK = [(3.1, 1.0), (3.12, 2.0), (3.0, 2.9), (2.55, 3.7), (1.95, 4.5), (1.3, 5.3), (0.65, 6.05), (0.12, 6.7)]
def cruck(name, xs, sgn):
    x0 = xs * XT - xs * 0.12; x1 = xs * XT + xs * 0.02
    secs = []
    pts = [Vector((0, sgn * y, z)) for y, z in CRUCK]
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        nrm = Vector((0, -t.z, t.y)) * 0.12   # half width 0.12 across the blade
        a, b = p + nrm, p - nrm
        secs.append([(x0, a.y, a.z), (x1, a.y, a.z), (x1, b.y, b.z), (x0, b.y, b.z)])
    zs = np.array([z for _, z in CRUCK]); arc = np.concatenate([[0], np.cumsum([(pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)])])
    def proj(co, n):
        s = np.interp(co[:, 2], zs, arc)
        face = np.abs(n[:, 0]) > 0.7
        u = np.where(face, co[:, 1] * np.sign(n[:, 0] + 1e-9), co[:, 0])
        return np.stack([u, s], 1)
    a = dict(TIM); a['drop'] = ('-x',) if xs > 0 else ('+x',)
    C.part(name, C.loft(secs), proj=proj, **a)
for xs in (-1, 1):
    for sg in (-1, 1): cruck('cruck_%s%s' % ('WE'[xs > 0], 'SN'[sg > 0]), xs, sg)
    x = xs * XT - xs * 0.05
    tim((x, -1.75, 5.05), (x, 1.75, 5.05), 0.16, 0.12)          # collar
    tim((x, 0, ZP), (x, 0, 5.0), 0.14, 0.12)                    # king strut
    tim((x, -2.6, ZP), (x, -2.0, 4.2), 0.12, 0.12); tim((x, 2.6, ZP), (x, 2.0, 4.2), 0.12, 0.12)

# ------------------------------------------------------------------ thatch
def thatch_profile(sag=0.0, wob=0.0, seed=0):
    r = random.Random(seed)
    top = lambda y: RIDGE - TAN * abs(y)
    und = lambda y: RIDGE - THK - TAN * abs(y)
    e = r.uniform(-0.09, 0.05)          # the eave line sags and bulges along its length
    half = [(3.75, top(3.75) + wob * r.uniform(-1, 1) + e * 0.5), (3.98 + e * 0.3, top(3.75) - 0.27 + e), (4.06 + e * 0.4, top(3.75) - 0.58 + e),
            (3.98, und(3.98) + 0.02 + e), (3.86, und(3.86) + e * 0.5)]
    ridge = [(0.0, RIDGE + 0.2 - sag), (0.32, RIDGE + 0.16 - sag), (0.62, RIDGE - 0.14 - sag), (1.0, top(1.0) + 0.17 - sag * 0.6), (1.06, top(1.06) - sag * 0.5)]
    mid = [(y, top(y) - sag * (1 - y / 3.8) + wob * r.uniform(-0.5, 0.5)) for y in (1.8, 2.6, 3.2)]
    right = ridge + mid + half + [(YP, und(YP)), (YP, ZP - 0.02)]
    # closed loop: ridge -> north half -> under the wall top -> across -> south half back up
    return right + [(-y, z) for y, z in reversed(right[1:])]
XS = [-5.48, -5.4] + list(np.linspace(-5.2, 5.2, 17)) + [5.4, 5.48]
secs = []
for i, x in enumerate(XS):
    t = abs(x) / 5.2
    sag = 0.07 * (1 - min(1, t) ** 2)
    prof = thatch_profile(sag, 0.05, i)
    if abs(x) > 5.3:            # rounded verge: pull the end sections in
        k = 0.96 if abs(x) < 5.45 else 0.9
        prof = [(y * k, 4.9 + (z - 4.9) * k) for y, z in prof]
    secs.append([(x + rnd.uniform(-0.02, 0.02) * (abs(x) < 5.3), y, z) for y, z in prof])
thatch_vf = C.loft(secs)
C.part('thatch', thatch_vf, 'thatch', 'thatch', smooth=True, proj=C.proj_slope(math.radians(50)), voxel=0.026, disp=0.09, tile=1.1, weather=thatch_w)
# ridge binding: hazel liggers along the ridge block and criss-cross spars (high only)
rods = []
for sg in (-1, 1):
    for yy, zz in ((0.52, RIDGE - 0.02), (0.95, RIDGE - 0.47)):
        v, f = C.cyl(0.018, 10.6, 6, -5.3); m = Matrix.Translation((0, sg * yy, zz)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        rods.append(C.xform((v, f), m))
    for k in range(26):
        x0 = -5.1 + k * 0.4
        for d in (-1, 1):
            a = Vector((x0, sg * 0.52, RIDGE - 0.02)); b = Vector((x0 + d * 0.38, sg * 0.97, RIDGE - 0.5))
            v, f = C.cyl(0.013, (b - a).length, 5)
            rods.append(C.xform((v, f), Matrix.Translation(a) @ C.look_rot(b - a).to_matrix().to_4x4()))
C.detail('liggers', C.merge(*rods), 'ridge', voxel=0.008, disp=0.0, weather=None)

# ------------------------------------------------------------------ chimney (west gable, outside)
CH = dict(group='stone', mat='chimney', voxel=0.022, disp=0.07, tile=1.5, weather=stone_w)
cx0, cx1 = -XW - 0.95, -XW + 0.04
C.part('chim_base', C.box(cx1 - cx0, 2.2, 3.45, ((cx0 + cx1) / 2, 0, 3.45 / 2 - 0.25)), drop=('-z',), **CH)
# sloped shoulders (a frustum from 2.2 wide to 1.25 wide)
sh = [(cx0, -1.1, 3.2), (cx1, -1.1, 3.2), (cx1, 1.1, 3.2), (cx0, 1.1, 3.2), (cx0 + 0.1, -0.62, 4.1), (cx1, -0.62, 4.1), (cx1, 0.62, 4.1), (cx0 + 0.1, 0.62, 4.1)]
C.part('chim_shoulder', (sh, [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]), drop=('-z',), **CH)
C.part('chim_stack', C.box(0.86, 1.24, 2.4, (cx0 + 0.53, 0, 4.0 + 1.2)), **CH)
# the crooked top: leans north-west and twists a little
crook = Matrix.Translation((cx0 + 0.5, 0.04, 6.3)) @ Matrix.Rotation(math.radians(-6.0), 4, 'X') @ Matrix.Rotation(math.radians(3.0), 4, 'Y') @ Matrix.Rotation(math.radians(7), 4, 'Z')
v, f = C.box(0.8, 1.16, 2.55, (0, 0, 1.25))
C.part('chim_top', C.xform((v, f), crook), **CH)
capm = crook @ Matrix.Translation((0, 0, 2.6))
C.part('chim_cap', C.xform(C.box(0.98, 1.34, 0.14), capm), **CH)
C.part('chim_flue', C.xform(C.box(0.5, 0.8, 0.06), capm @ Matrix.Translation((0, 0, 0.08))), 'stone', 'soil', voxel=None)
CHIMNEY_TOP = tuple(capm @ Vector((0, 0, 0.2)))

# ------------------------------------------------------------------ door, interior glow, window, shutters, lantern
DL = 1.0; DH = 1.95
# hinged on the east jamb and swung in towards the west, so the hearth light shows past it from the approach
door_m = Matrix.Translation((DOOR[1] - 0.03, -YP + 0.18, 0.02)) @ Matrix.Rotation(math.radians(122), 4, 'Z')
planks = []
for k in range(5):
    w = DL / 5
    planks.append(C.box(w - 0.012, 0.055, DH - rnd.uniform(0, 0.03), (k * w + w / 2, 0, DH / 2)))
C.part('door', C.xform(C.merge(*planks), door_m), 'timber', 'planks', voxel=0.009, disp=0.005, tile=1.4, weather=wood_w(0.004))
straps = [C.box(0.75, 0.012, 0.06, (0.4, -0.035, z)) for z in (0.35, 1.6)] + [C.box(0.05, 0.02, 0.05, (0.9, -0.04, 1.0))]
C.detail('door_iron', C.xform(C.merge(*straps), door_m), 'iron', voxel=0.006)
C.part('door_brace', C.xform(C.box(0.1, 0.04, 1.2), door_m @ Matrix.Translation((0.5, 0.05, 0.98)) @ Matrix.Rotation(math.radians(48), 4, 'Y')),
       'timber', 'planks', voxel=0.009, disp=0.004, tile=1.4)
# the room beyond the door: a warm wall of hearth light and a dark earth floor
_, hg = C.part('hearth_glow', C.box(1.9, 0.05, 2.3, ((DOOR[0] + DOOR[1]) / 2, -YP + 1.25, 1.15)), 'glow', 'glow', voxel=None, drop=('+y',))
C.part('floor', C.box(2.0, 1.3, 0.05, ((DOOR[0] + DOOR[1]) / 2, -YP + 0.6, 0.0)), 'stone', 'soil', voxel=None, drop=('-z',))
# south window: frame, mullion, warm panes, open shutters
wx = (WIN[0] + WIN[1]) / 2
_, wg = C.part('window_glow', C.box(WIN[1] - WIN[0] + 0.04, 0.02, 0.82, (wx, -YP - 0.005, 1.8)), 'glow', 'glow_dim', voxel=None, drop=('+y',))
C.part('window_mull', C.box(0.07, 0.12, 0.84, (wx, -YP - 0.03, 1.8)), 'timber', 'timber', voxel=0.01, disp=0.003)
C.part('window_bar', C.box(WIN[1] - WIN[0], 0.08, 0.06, (wx, -YP - 0.02, 1.85)), 'timber', 'timber', voxel=0.01, disp=0.003)
for sgn, xx in ((-1, WIN[0] - 0.22), (1, WIN[1] + 0.22)):
    sh_ = [C.box(0.105, 0.035, 0.82, (xx - 0.17 + k * 0.113, -YT - 0.03, 1.8)) for k in range(4)]
    sh_ += [C.box(0.46, 0.03, 0.08, (xx, -YT - 0.06, z)) for z in (1.55, 2.05)]
    C.part('shutter_%d' % (sgn > 0), C.merge(*sh_), 'timber', 'planks', voxel=0.009, disp=0.004, tile=1.4, drop=('+y',))
# east gable loft window
_, eg = C.part('loft_glow', C.box(0.02, 0.62, 0.62, (XP + 0.005, 0, 3.75)), 'glow', 'glow_dim', voxel=None, drop=('-x',))
for y0, z0, y1, z1 in ((-0.38, 3.4, 0.38, 3.4), (-0.38, 4.1, 0.38, 4.1), (-0.36, 3.4, -0.36, 4.1), (0.36, 3.4, 0.36, 4.1), (0, 3.4, 0, 4.1)):
    tim((XT - 0.04, y0, z0), (XT - 0.04, y1, z1) if (y0, z0) != (y1, z1) else (XT, y1, z1), 0.08, 0.1)
# lantern on a hook by the door (the clip's lantern)
LX = DOOR[1] + 0.45
lan = []
lan.append(C.box(0.06, 0.03, 0.4, (LX, -YT - 0.015, 1.95)))                                     # wall plate
vf, loc, rot = T((LX, -YT, 2.05), (LX, -YT - 0.42, 2.05), 0.035, 0.035); lan.append(C.xform(vf, Matrix.Translation(loc) @ rot.to_matrix().to_4x4()))
vf, loc, rot = T((LX, -YT, 1.8), (LX, -YT - 0.3, 2.04), 0.025, 0.025); lan.append(C.xform(vf, Matrix.Translation(loc) @ rot.to_matrix().to_4x4()))
hx, hy, hz = LX, -YT - 0.38, 2.03
lan.append(C.box(0.012, 0.012, 0.12, (hx, hy, hz - 0.06)))
lz = hz - 0.12 - 0.34
lan.append(C.box(0.2, 0.2, 0.025, (hx, hy, lz + 0.012)))
for a in (-1, 1):
    for b in (-1, 1): lan.append(C.box(0.02, 0.02, 0.26, (hx + a * 0.088, hy + b * 0.088, lz + 0.15)))
rv = [(hx + a * 0.14, hy + b * 0.14, lz + 0.27) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] + [(hx, hy, lz + 0.38)]
lan.append((rv, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)]))
C.part('lantern_iron', C.merge(*lan), 'iron', 'iron', voxel=0.006, disp=0.002, tile=0.8)
_, lg = C.part('lantern_glow', C.box(0.16, 0.16, 0.22, (hx, hy, lz + 0.14)), 'glow', 'glow', voxel=None)
LANTERN = (hx, hy, lz + 0.14)
for o in (hg, wg, eg, lg): o.visible_shadow = False
# bench under the lantern
bench = [C.box(1.3, 0.34, 0.06, (3.85, -YT - 0.3, 0.46)), C.box(0.06, 0.3, 0.43, (3.35, -YT - 0.3, 0.215)), C.box(0.06, 0.3, 0.43, (4.35, -YT - 0.3, 0.215))]
C.part('bench', C.merge(*bench), 'timber', 'planks', voxel=0.009, disp=0.004, tile=1.4, drop=('-z',))

# a ladder left leaning on the south eave
lb, lt = Vector((4.35, -4.55, -0.02)), Vector((4.2, -3.98, 2.8))
for dx in (-0.22, 0.22):
    vf, loc, rot = T(lb + Vector((dx, 0, 0)), lt + Vector((dx, 0, 0)), 0.05, 0.07)
    C.part('ladder_rail_%d' % (dx > 0), vf, loc=loc, rot=rot, group='timber', mat='timber', voxel=0.008, disp=0.003)
rungs = []
for k in range(1, 8):
    p = lb.lerp(lt, k / 8.4)
    rungs.append(C.xform(C.cyl(0.02, 0.5, 5, -0.25), Matrix.Translation(p) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
C.part('ladder_rungs', C.merge(*rungs), 'timber', 'timber', voxel=0.007, disp=0.002, proj=lambda co, n: C.proj_box(co[:, [2, 1, 0]], n[:, [2, 1, 0]]))

# ------------------------------------------------------------------ mill wheel (own node, turns about its axle)
WM = dict(group='timber', mat='timber', voxel=0.012, disp=0.006, tile=1.6, weather=wood_w(0.006), node='mill_wheel')
yy = (WHEEL.y + WW / 2 - 0.06, WHEEL.y - WW / 2 + 0.06)
NSEG = 24
def ring(ri, ro, y, th, n=NSEG):
    secs = []
    V = []; F = []
    for i in range(n):
        a = 2 * math.pi * i / n
        c, s = math.cos(a), math.sin(a)
        V += [(WHEEL.x + ri * c, y - th / 2, WHEEL.z + ri * s), (WHEEL.x + ro * c, y - th / 2, WHEEL.z + ro * s),
              (WHEEL.x + ro * c, y + th / 2, WHEEL.z + ro * s), (WHEEL.x + ri * c, y + th / 2, WHEEL.z + ri * s)]
    for i in range(n):
        a, b = 4 * i, 4 * ((i + 1) % n)
        for k in range(4): F.append((a + k, b + k, b + (k + 1) % 4, a + (k + 1) % 4))
    return V, F
def proj_ring(co, n):
    # rims: v runs round the wheel (grain), u across
    d = co - np.array(WHEEL)
    ang = np.arctan2(d[:, 2], d[:, 0]); r = np.hypot(d[:, 0], d[:, 2])
    side = np.abs(n[:, 1]) > 0.7
    u = np.where(side, r, co[:, 1]); v = ang * 2.75
    return np.stack([u, v], 1)
for k, y in enumerate(yy):
    C.part('rim_%d' % k, ring(WR - 0.42, WR - 0.12, y, 0.12), proj=proj_ring, smooth=False, **WM)
# floats (paddles) between the rims, radial
fl = []
for i in range(NSEG):
    a = 2 * math.pi * (i + 0.5) / NSEG
    m = Matrix.Translation(WHEEL) @ Matrix.Rotation(-a, 4, 'Y') @ Matrix.Translation((WR - 0.26, 0, 0))
    fl.append(C.xform(C.box(0.62, WW, 0.05), m))
WMp = dict(WM); WMp['mat'] = 'planks'
C.part('floats', C.merge(*fl), proj=lambda co, n: C.proj_box(co[:, [0, 2, 1]], n[:, [0, 2, 1]]), **WMp)
# spokes: 8 per side, hub to rim (each its own grain frame)
for k, y in enumerate(yy):
    for i in range(8):
        a = 2 * math.pi * i / 8 + (0.2 if k else 0.0) * 0
        p0 = WHEEL + Vector((math.cos(a) * 0.3, 0, math.sin(a) * 0.3)); p0.y = y
        p1 = WHEEL + Vector((math.cos(a) * (WR - 0.3), 0, math.sin(a) * (WR - 0.3))); p1.y = y
        vf, loc, rot = T(p0, p1, 0.11, 0.13)
        C.part('spoke_%d_%d' % (k, i), vf, loc=loc, rot=rot, **WM)
RX = (math.pi / 2, 0, 0)       # local Z -> world -Y
C.part('hub', C.cyl(0.34, WW + 0.1, 10, -(WW + 0.1) / 2), loc=tuple(WHEEL), rot=RX, proj=C.proj_cyl(), smooth=True, **WM)
WI = dict(WM); WI.update(group='iron', mat='iron', voxel=0.006, disp=0.002, tile=0.8, weather=None)
for k, y in enumerate(yy):
    C.part('hub_band_%d' % k, C.cyl(0.36, 0.06, 10, -0.03), loc=(WHEEL.x, y, WHEEL.z), rot=RX, proj=C.proj_cyl(), smooth=True, **WI)
C.part('axle', C.cyl(0.13, 3.0, 8), loc=(WHEEL.x, -YT + 0.05, WHEEL.z), rot=RX, proj=C.proj_cyl(), smooth=True, **WM)
bpy.context.scene['pivot_mill_wheel'] = tuple(WHEEL)

# ------------------------------------------------------------------ race works: revetment along the bank, wheel pier
RV = dict(group='stone', mat='stone', voxel=0.022, disp=0.07, tile=1.5, weather=stone_w)
C.part('revetment', C.box(7.4, 0.5, 1.45, (-3.0, -4.75 + 0.25, -0.62)), drop=('+y', '-z'), **RV)
C.part('pier', C.box(1.0, 0.7, 3.25, (WHEEL.x, -6.35, 2.0 - 1.62 - 0.17)), drop=('-z',), **RV)
C.part('bearing', C.box(0.5, 0.5, 0.22, (WHEEL.x, -6.35, 2.0 - 0.17)), 'timber', 'timber', voxel=0.01, disp=0.004)
C.part('bearing_w', C.box(0.5, 0.4, 0.22, (WHEEL.x, -YT - 0.2, 2.0 - 0.2)), 'timber', 'timber', voxel=0.01, disp=0.004, drop=('+y',))

# ------------------------------------------------------------------ lean-to log store (east gable)
x0, x1 = XT, XT + 2.0
z_hi, z_lo = 2.5, 1.95
for y in (-2.05, 2.05): tim((x1 - 0.12, y, 0.0), (x1 - 0.12, y, z_lo - 0.08), 0.14, 0.14)
tim((x1 - 0.12, -2.3, z_lo - 0.02), (x1 - 0.12, 2.3, z_lo - 0.02), 0.14, 0.14)
tim((x0 + 0.06, -2.3, z_hi - 0.04), (x0 + 0.06, 2.3, z_hi - 0.04), 0.12, 0.12)
vf, loc, rot = T((x0, 0, z_hi + 0.06), (x1 + 0.18, 0, z_lo + 0.02), 4.75, 0.06)
C.part('leanto_roof', vf, loc=loc, rot=rot, group='timber', mat='planks', voxel=0.012, disp=0.008, tile=1.4, weather=wood_w(0.01))
# the stack: one low block; the high is a filler block plus every log end
C.part('logstack', C.box(1.5, 3.7, 1.45, (x0 + 0.85, 0, 0.725)), 'timber', 'logs', hi=False, drop=('-z', '-x'))
C.detail('log_fill', C.box(1.3, 3.55, 1.3, (x0 + 0.78, 0, 0.66)), 'soil', voxel=None)
logs = []
rl = random.Random(5)
for row in range(9):
    z = 0.09 + row * 0.155
    y = -1.8
    while y < 1.8:
        r = rl.uniform(0.065, 0.1)
        if z + r > 1.45: break
        v, f = C.cyl(r, rl.uniform(0.55, 0.65), 7, 0.0, r * rl.uniform(0.9, 1.0))
        logs.append(C.xform((v, f), Matrix.Translation((x0 + 1.55 + rl.uniform(-0.07, 0.04), y + r, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Translation((0, 0, -0.6)) @ Matrix.Rotation(rl.uniform(0, 6), 4, 'Z')))
        y += 2 * r + 0.008
C.detail('logs', C.merge(*logs), 'logs', voxel=0.012, disp=0.004, tile=1.2, weather=wood_w(0.005))
# chopping block and axe
C.part('chopblock', C.cyl(0.26, 0.5, 9, 0.0), 'timber', 'logs', loc=(x1 + 0.7, -1.6, 0), proj=C.proj_cyl(), smooth=True, voxel=0.012, disp=0.005, tile=1.2, drop=('-z',))
vf, loc, rot = T((x1 + 0.72, -1.55, 0.48), (x1 + 0.95, -1.15, 0.95), 0.04, 0.03)
C.part('axe_haft', vf, loc=loc, rot=rot, group='timber', mat='timber', voxel=0.006)
C.part('axe_head', C.box(0.06, 0.2, 0.12, (x1 + 0.7, -1.58, 0.52)), 'iron', 'iron', voxel=0.006, rot=(0, 0, 0))

# ------------------------------------------------------------------ vegetable plot (east of the log store)
bed = []
for (bx, by) in ((8.6, -0.9), (8.6, 1.4)):
    bed += [C.box(2.6, 0.08, 0.3, (bx, by - 0.5, 0.15)), C.box(2.6, 0.08, 0.3, (bx, by + 0.5, 0.15)),
            C.box(0.08, 1.0, 0.3, (bx - 1.3, by, 0.15)), C.box(0.08, 1.0, 0.3, (bx + 1.3, by, 0.15))]
C.part('beds', C.merge(*bed), 'timber', 'planks', voxel=0.01, disp=0.004, tile=1.4, drop=('-z',))
C.part('soil', C.merge(C.box(2.52, 0.92, 0.26, (8.6, -0.9, 0.12)), C.box(2.52, 0.92, 0.26, (8.6, 1.4, 0.12))), 'stone', 'soil', voxel=0.02, disp=0.0,
       weather=lambda co, n: C.fbm(co * 3, 3) * 0.03, drop=('-z',))
cab = []
for (bx, by) in ((8.6, -0.9), (8.6, 1.4)):
    for k in range(5):
        cx_ = bx - 1.0 + k * 0.5 + rnd.uniform(-0.05, 0.05); cy_ = by + rnd.uniform(-0.12, 0.12); r = rnd.uniform(0.13, 0.19)
        v = [(cx_ + r * math.cos(a), cy_ + r * math.sin(a), 0.27) for a in np.linspace(0, 2 * math.pi, 7)[:-1]] + [(cx_, cy_, 0.27 + r * 1.1)]
        f = [(i, (i + 1) % 6, 6) for i in range(6)]
        cab.append((v, f))
C.part('cabbages', C.merge(*cab), 'leaf', 'leaf', voxel=None, hi=False)
leaves = []
for (bx, by) in ((8.6, -0.9), (8.6, 1.4)):
    for k in range(5):
        cx_ = bx - 1.0 + k * 0.5; cy_ = by
        for j in range(9):
            a = j * 2.4; r = 0.05 + 0.012 * j
            v, f = C.box(0.16, 0.12, 0.02, (0, 0, 0))
            leaves.append(C.xform((v, f), Matrix.Translation((cx_ + math.cos(a) * r, cy_ + math.sin(a) * r, 0.3 + 0.1 * (1 - j / 9))) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(-0.5 - 0.05 * j, 4, 'Y')))
C.detail('cab_leaves', C.merge(*leaves), 'leaf', voxel=0.008)
C.pack_atlas(0.003)

# ------------------------------------------------------------------ dressing for the hero renders (not exported)
dress = bpy.data.collections.new('dress'); bpy.context.scene.collection.children.link(dress)
def to_dress(o):
    for c in o.users_collection: c.objects.unlink(o)
    dress.objects.link(o); return o
bpy.ops.mesh.primitive_grid_add(x_subdivisions=240, y_subdivisions=240, size=70)
g = bpy.context.object; g.name = 'ground'
gv = np.array([v.co[:] for v in g.data.vertices]); x, y = gv[:, 0], gv[:, 1]
def ground_h(x, y):
    yc = -6.75 - 0.12 * x                         # the race centre line, drifting south to the east
    d = np.abs(y - yc)
    ch = np.clip((d - 1.6) / 1.2, 0, 1); ch = ch * ch * (3 - 2 * ch)
    z = -1.5 + ch * 1.65
    p = np.stack([x, y, np.zeros_like(x)], 1)
    z += C.fbm(p * 0.12, 3) * 0.5 * ch + C.fbm(p * 1.5, 2) * 0.03
    z += np.clip((-y - 12) * 0.08, 0, 2) * 0 + np.clip((y - 8) * 0.06, 0, 1.5)
    # flatten the yard round the cottage
    yard = np.clip(1 - (np.maximum(np.abs(x) - 7, 0) + np.maximum(np.abs(y) - 4.2, 0) * (y > 0)) / 3, 0, 1)
    return z * (1 - yard * (y > -4.6)) + (-0.06) * yard * (y > -4.6)
gv[:, 2] = ground_h(x, y)
g.data.vertices.foreach_set('co', gv.ravel()); g.data.update()
for p in g.data.polygons: p.use_smooth = True
gm = C.ground_mat()
g.data.materials.append(gm); to_dress(g)
bpy.ops.mesh.primitive_plane_add(size=70, location=(0, 0, -0.62)); wtr = to_dress(bpy.context.object); wtr.name = 'water'
wm = bpy.data.materials.new('water'); wm.use_nodes = True; nt = wm.node_tree; bw = nt.nodes['Principled BSDF']
bw.inputs['Base Color'].default_value = (0.01, 0.03, 0.035, 1); bw.inputs['Roughness'].default_value = 0.08
bw.inputs['Transmission Weight'].default_value = 0.8
wn = nt.nodes.new('ShaderNodeTexNoise'); wn.inputs['Scale'].default_value = 2.0; wn.inputs['Detail'].default_value = 6
mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.25, 1, 1); tc = nt.nodes.new('ShaderNodeTexCoord')
nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], wn.inputs['Vector'])
bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.15
nt.links.new(wn.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], bw.inputs['Normal'])
wtr.data.materials.append(wm)
# scatter
TMP = C.SCANS
src = {k: C.load_glb(os.path.join(TMP, k + '.glb')) for k in ('grass_medium_01', 'fern_02', 'nettle_plant', 'rock_moss_set_01', 'boulder_01', 'shrub_01', 'shrub_04', 'wooden_barrels_01', 'dandelion_01')}
def gz(px, py): return float(ground_h(np.array([px]), np.array([py]))[0])
def inside(px, py):
    if -XW - 1.1 < px < XT + 2.2 and -4.8 < py < YW + 0.3: return True      # cottage, log store
    if 6.9 < px < 10.2 and -1.6 < py < 2.1: return True                    # plot
    if -6.5 < px < 0.2 and -6.8 < py < -4.3: return True                   # wheel
    if abs(py + 6.75 + 0.12 * px) < 2.0: return True                       # race
    if 0.9 < px < 3.4 and -4.9 < py < -3.4: return True                    # door path
    return False
def scat(name, n, r0, r1, s, near=None):
    if not src.get(name): return
    for i in range(n):
        for _ in range(40):
            if near: px, py = near[0] + rnd.uniform(-near[2], near[2]), near[1] + rnd.uniform(-near[2], near[2])
            else:
                a = rnd.uniform(0, 6.283); rr = rnd.uniform(r0, r1); px, py = math.cos(a) * rr * 1.3, math.sin(a) * rr
            if not inside(px, py): break
        else: continue
        o = C.instance(rnd.choice(src[name]), (px, py, gz(px, py) - 0.02), rnd.uniform(0, 6.283), s * rnd.uniform(0.7, 1.3))
        to_dress(o)
scat('grass_medium_01', 1700, 3.5, 26, 1.15)
scat('fern_02', 40, 5, 14, 0.9)
scat('nettle_plant', 40, 5, 12, 0.9)
scat('dandelion_01', 40, 5, 14, 1.0)
for xx in (-5.0, 5.2, -6.2):
    scat('nettle_plant', 6, 0, 0, 0.9, near=(xx, 3.9, 0.6))
scat('rock_moss_set_01', 14, 8, 24, 1.1)
scat('shrub_01', 10, 12, 26, 1.4); scat('shrub_04', 8, 12, 26, 1.4)
if src.get('wooden_barrels_01'):
    b = to_dress(C.instance(src['wooden_barrels_01'][0], (-0.55, -3.9, 0.0), 0.4, 0.9))
C.world_hdri(os.path.join(C.ASSETS, 'dusk.hdr'), 0.5, rot=200)
C.light('SUN', 'sun', (0, 0, 10), 4.0, (1.0, 0.7, 0.45), size=0.02, rot=(math.radians(80), 0, math.radians(-140)))
C.light('POINT', 'lantern', LANTERN, 45, (1.0, 0.6, 0.28), size=0.05)
C.light('POINT', 'hearth', ((DOOR[0] + DOOR[1]) / 2 + 0.3, -YP + 0.8, 0.8), 260, (1.0, 0.5, 0.2), size=0.3)
C.light('POINT', 'win', (wx, -YP + 0.5, 1.8), 50, (1.0, 0.55, 0.25), size=0.2)
C.cam('cam_hero', (9.5, -15.5, 1.6), (0.2, 0, 3.4), 30)
C.cam('cam_front', (0, -20, 3.5), (0, 0, 3.6), 32)
C.cam('cam_wheel', (-9.5, -11.5, 2.0), (-2.6, -4.6, 2.4), 30)
C.cam('cam_back', (-8, 15, 4), (0, 0, 3.5), 32)
C.cam('cam_door', (4.6, -8.2, 1.6), (1.8, -3.2, 1.3), 26)
C.cam('cam_east', (17, 4, 3), (5, 0, 2.6), 32)
C.render_setup('cam_hero', 1600, 900, 48)
import json
bpy.context.scene['manifest'] = json.dumps({
    'name': 'hearthstead', 'file': 'models/hearthstead.glb',
    'origin': [112, 182, 4], 'scale': 1, 'yaw': 0,
    'frame': 'origin: map metres (x east, y north, z up) of the model origin = cottage centre at threshold level; yaw: degrees '
             'counter-clockwise seen from above (= three.js rotation.y in radians); colliders and anchors: model-local glTF metres '
             '(Y up, -Z = north). The door, mill wheel and Millrace face south (+Z in glTF).',
    'footprint': [10.0, 7.0], 'footprint_note': '+6 m wheel on the south side, +2 m log store and +3.5 m vegetable plot to the east',
    'height': 9.2,
    'colliders': [[(-XW, -YW, 0), (XW, YW, ZP)], [(-XW, -2.4, ZP), (XW, 2.4, 6.0)], [(-XW - 0.95, -1.1, 0), (-XW + 0.04, 1.1, 9.2)],
                  [(XT, -2.35, 0), (XT + 2.2, 2.35, 2.5)], [(WHEEL.x - WR, WHEEL.y - WW / 2, -1.0), (WHEEL.x + WR, WHEEL.y + WW / 2, WHEEL.z + WR)],
                  [(WHEEL.x - 0.5, -6.7, -1.4), (WHEEL.x + 0.5, -6.0, 2.1)], [(-6.7, -4.75, -1.4), (0.7, -4.25, 0.1)],
                  [(7.25, -1.45, 0), (9.95, 1.95, 0.35)], [(3.15, -3.95, 0), (4.55, -3.55, 0.5)]],
    'anchors': {
        'interact': [(DOOR[0] + DOOR[1]) / 2, -4.25, 0.0],
        'door': [(DOOR[0] + DOOR[1]) / 2, -YP, 1.0], 'camera_dolly_to': [(DOOR[0] + DOOR[1]) / 2, -4.0, 1.5],
        'chimney_smoke': list(CHIMNEY_TOP),
        'lantern_moths': list(LANTERN),
        'hearth_fire_text': [(DOOR[0] + DOOR[1]) / 2, -YP + 1.2, 0.5],
        'folio_seat': [3.85, -YT - 0.3, 0.49],
        'lights': [[*LANTERN, '#ff9a3c', 6, 'lantern on the hook (the clip lantern)'],
                   [(DOOR[0] + DOOR[1]) / 2, -YP + 0.8, 0.9, '#ff8a30', 8, 'hearth through the open door; also casts the amber glyph rays'],
                   [-5.45, 0.0, 9.3, '#5a1a10', 0.05, 'ember glow on the chimney until the landmark is read']],
        'millrace': {'centre_line': [[-30, -6.75 + 3.6, -0.62], [-3.2, -6.4, -0.62], [30, -6.75 - 3.6, -0.62]], 'width': 4.0,
                     'note': 'water level 0.62 m below the threshold; the stone revetment holds the north bank at local y -4.75 (Blender)'},
        'paddle_digits': [WHEEL.x, WHEEL.y, -0.6],
    },
    'nodes': {'mill_wheel': {'pivot': list(WHEEL), 'axis': [0, 1, 0], 'rpm': 4, 'note': 'node origin is the axle centre; spin about its local axis (glTF Z)'}},
    'glyph': {'cell': 0.25, 'density': 0.7, 'materials': {'stone': 0.25, 'plaster': 0.2, 'timber': 0.12, 'thatch': 0.10, 'iron': 0.06, 'glow': 0.06, 'leaf': 0.08},
              'note': 'one material per glyph group, all sharing one baked atlas; UV v runs along the grain of beams and crucks, down the slope on the thatch, upright on walls'},
})
bpy.context.scene['chimney_top'] = CHIMNEY_TOP; bpy.context.scene['lantern'] = LANTERN
C.save(OUT)
