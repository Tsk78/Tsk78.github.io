# Koi Bridge (Runemere, plan 4.4): a single-span arched timber bridge over the
# falls river, 10 m long, 2.4 m wide, vermilion lacquer, black iron caps, two
# lanterns (the only lamps lit from the start), stone abutments.
# Run: python koi_bridge.py out.blend [draft|final]
# Local frame (Blender, Z up): X = span (+X = map ESE), Y = across (+Y = upstream,
# towards the falls), Z = 0 at the deck ends; deck apex at Z = RISE.
import sys, os, math, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'kit'))
import numpy as np
import bpy
from mathutils import Vector, Matrix, Euler
import common as C

OUT = sys.argv[1]; Q = sys.argv[2] if len(sys.argv) > 2 else 'draft'
C.reset(Q)
rnd = random.Random(7)
HALF = 5.0; RISE = 1.1; W = 2.4

def zc(x): return RISE * (1 - (x / HALF) ** 2)          # deck centreline height
def dz(x): return -2 * RISE * x / HALF ** 2
def arclen(x):                                          # arc length from x = 0 (signed)
    xs = np.linspace(0, abs(x), 64); s = np.trapezoid(np.sqrt(1 + (2 * RISE * xs / HALF ** 2) ** 2), xs)
    return math.copysign(s, x)
S_TAB_X = np.linspace(-6, 6, 241); S_TAB = np.array([arclen(x) for x in S_TAB_X])

def proj_arc(co, n):
    """Curved members along X: v = arc length, u = across (top/bottom) or height above the arc (sides)."""
    s = np.interp(co[:, 0], S_TAB_X, S_TAB)
    side = np.abs(n[:, 1]) > 0.6
    endf = np.abs(n[:, 0]) > 0.9
    zrel = co[:, 2] - RISE * (1 - (co[:, 0] / HALF) ** 2)
    u = np.where(side, zrel * np.where(n[:, 1] > 0, 1, -1), co[:, 1])
    u = np.where(endf, co[:, 1], u); v = np.where(endf, zrel, s)
    return np.stack([u, v], 1)

def proj_grain_y(co, n):
    return C.proj_box(co[:, [0, 2, 1]], n[:, [0, 2, 1]])

def arc_member(y0, y1, off0, off1, x0, x1, segs):
    """A curved rectangular member following the deck arc: across y0..y1, from
    off0 to off1 above the deck line (measured vertically), x0..x1."""
    secs = []
    for i in range(segs + 1):
        x = x0 + (x1 - x0) * i / segs; z = zc(x)
        secs.append([(x, y0, z + off0), (x, y1, z + off0), (x, y1, z + off1), (x, y0, z + off1)])
    return C.loft(secs)

# ------------------------------------------------------------------ materials
def red_paint(nt, col):
    """Recolour the navy paint of wood_peeling_paint_weathered to worn vermilion lacquer."""
    N = nt.nodes; L = nt.links
    sep = N.new('ShaderNodeSeparateColor'); L.new(col, sep.inputs['Color'])
    d = N.new('ShaderNodeMath'); d.operation = 'SUBTRACT'; L.new(sep.outputs[2], d.inputs[0]); L.new(sep.outputs[0], d.inputs[1])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -0.08; mr.inputs['From Max'].default_value = 0.02
    L.new(d.outputs[0], mr.inputs['Value'])
    bw = N.new('ShaderNodeRGBToBW'); L.new(col, bw.inputs['Color'])
    pv = N.new('ShaderNodeMapRange'); pv.inputs['From Min'].default_value = 0.0; pv.inputs['From Max'].default_value = 0.25
    pv.inputs['To Min'].default_value = 0.55; pv.inputs['To Max'].default_value = 1.15; L.new(bw.outputs['Val'], pv.inputs['Value'])
    pc = N.new('ShaderNodeMix'); pc.data_type = 'RGBA'; pc.blend_type = 'MULTIPLY'; pc.inputs['Factor'].default_value = 1
    L.new(pv.outputs[0], pc.inputs['A']); pc.inputs['B'].default_value = (0.72, 0.05, 0.032, 1)
    wd = N.new('ShaderNodeHueSaturation'); wd.inputs['Saturation'].default_value = 0.6; wd.inputs['Value'].default_value = 0.55; L.new(col, wd.inputs['Color'])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(mr.outputs[0], mx.inputs['Factor'])
    L.new(wd.outputs['Color'], mx.inputs['A']); L.new(pc.outputs['Result'], mx.inputs['B'])
    return mx.outputs['Result']

C.define('lacquer', 'wood_peeling_paint_weathered', extra=C.chain(red_paint, C.layer_grime(height=-0.3, dark=0.6)), rough=0.55)
C.define('deck', 'rough_wood', tint=(0.85, 0.8, 0.72), sat=0.55, val=0.85, extra=C.layer_grime(height=-0.4, dark=0.7, moss=(0.35, 0.45, 0.25), moss_amt=0.0))
C.define('stone', 'stacked_stone_wall', sat=0.22, val=0.95, tint=(0.95, 0.97, 1.0),
         extra=C.layer_grime(height=-0.2, dark=0.6, moss=(0.3, 0.42, 0.2), moss_amt=0.35, scale=2.0))
C.define('iron', 'rusty_metal_02', sat=0.15, val=0.09, metal=0.5, rough=0.65)
C.define('glow', base=(1.0, 0.62, 0.3), emit=(1.0, 0.55, 0.2), emit_strength=8.0, rough=0.4)

def wood_weather(amp=0.006, sc=6.0):
    def f(co, n): return C.fbm(co * np.array([sc, sc, sc * 0.25]), 3) * amp
    return f

def stone_weather(co, n):
    return C.fbm(co * 1.3, 4) * 0.04 + np.minimum(0, C.vnoise(co * 5.0) + 0.3) * 0.02

# ------------------------------------------------------------------ stringers
for sy in (-1, 1):
    y = sy * 1.02
    vf = arc_member(y - 0.11, y + 0.11, -0.42, -0.07, -HALF - 0.15, HALF + 0.15, 14)
    C.part('stringer_%d' % (sy > 0), vf, 'lacquer', 'lacquer', proj=proj_arc, voxel=0.012, disp=0.004, tile=1.2,
           weather=wood_weather(), smooth=False)
# cross beams under the deck at the posts (visible from the banks)
xs_cb = [-4.0, -2.0, 0.0, 2.0, 4.0]
cb = []
for x in xs_cb:
    z = zc(x) - 0.3
    v, f = C.box(0.16, W - 0.3, 0.16, (x, 0, z)); cb.append((v, f))
C.part('crossbeams', C.merge(*cb), 'lacquer', 'lacquer', proj=proj_grain_y, voxel=0.012, disp=0.003, tile=1.2, weather=wood_weather())

# ------------------------------------------------------------------ deck planks
planks = []
x = -HALF - 0.1
while x < HALF + 0.1:
    w = rnd.uniform(0.26, 0.34)
    xm = x + w / 2; t = dz(xm); nrm = Vector((-t, 0, 1)).normalized()
    v, f = C.box(w - 0.025, W + rnd.uniform(-0.04, 0.06), 0.06)
    # tilt to the arc and lift to the deck line; a little warp and twist per plank
    m = Matrix.Translation((xm + rnd.uniform(-0.01, 0.01), rnd.uniform(-0.03, 0.03), zc(xm) - 0.04)) @ \
        Matrix.Rotation(math.atan(t) * -1 + rnd.uniform(-0.01, 0.01), 4, 'Y') @ Matrix.Rotation(rnd.uniform(-0.012, 0.012), 4, 'X')
    planks.append(C.xform((v, f), m))
    x += w
C.part('deck', C.merge(*planks), 'timber', 'deck', proj=proj_grain_y, voxel=0.01, disp=0.006, tile=1.4,
       weather=lambda co, n: C.fbm(co * np.array([3.0, 0.6, 3.0]), 3) * 0.006, drop=())

# ------------------------------------------------------------------ railings
XP = [-4.75, -3.2, -1.6, 0.0, 1.6, 3.2, 4.75]
TOP = 0.95
for sy in (-1, 1):
    y = sy * 1.1
    posts = []
    for i, xp in enumerate(XP):
        end = i in (0, len(XP) - 1)
        lantern_post = end and sy < 0
        h = 2.25 if lantern_post else (TOP + 0.22 if end else TOP)
        b = 0.16 if end else 0.13
        z0 = zc(xp) - 0.4
        posts.append(C.box(b, b, h + 0.4, (xp, y, z0 + (h + 0.4) / 2)))
    C.part('posts_%d' % (sy > 0), C.merge(*posts), 'lacquer', 'lacquer', voxel=0.01, disp=0.004, tile=1.2, weather=wood_weather())
    # top rail (kasagi), overhanging the end posts, and a mid rail
    C.part('toprail_%d' % (sy > 0), arc_member(y - 0.075, y + 0.075, TOP, TOP + 0.09, -4.95, 4.95, 16), 'lacquer', 'lacquer',
           proj=proj_arc, voxel=0.01, disp=0.004, tile=1.2, weather=wood_weather())
    C.part('midrail_%d' % (sy > 0), arc_member(y - 0.04, y + 0.04, 0.42, 0.5, -4.7, 4.7, 12), 'lacquer', 'lacquer',
           proj=proj_arc, voxel=0.008, disp=0.003, tile=1.2, weather=wood_weather())

# ------------------------------------------------------------------ iron: caps (giboshi), rail shoes, lantern arms
def lathe(profile, n=8, z0=0.0):
    secs = [[(r * math.cos(2 * math.pi * i / n + math.pi / n), r * math.sin(2 * math.pi * i / n + math.pi / n), z0 + z) for i in range(n)] for r, z in profile]
    return C.loft(secs)
CAP = [(0.1, 0.0), (0.1, 0.06), (0.085, 0.07), (0.1, 0.12), (0.075, 0.2), (0.02, 0.27), (0.012, 0.31)]
iron = []
for sy in (-1, 1):
    y = sy * 1.1
    for i, xp in enumerate(XP):
        end = i in (0, len(XP) - 1)
        if sy < 0 and end: continue         # lantern posts get a different top
        h = TOP + 0.22 if end else TOP + 0.09
        if end or i == 3:
            v, f = lathe(CAP, 6); iron.append(C.xform((v, f), Matrix.Translation((xp, y, zc(xp) + h))))
        else:
            iron.append(C.box(0.16, 0.17, 0.035, (xp, y, zc(xp) + TOP + 0.105)))
    for xp in (-4.75, 4.75):   # iron shoes where the stringers meet the abutments
        iron.append(C.box(0.36, 0.26, 0.05, (math.copysign(4.9, xp), sy * 1.02, zc(4.9) - 0.1)))
# lantern posts (downstream side, both ends): iron arm, chain, lantern
lan_glow = []
for xp in (-4.75, 4.75):
    top = zc(xp) + 2.25
    iron.append(C.box(0.2, 0.2, 0.05, (xp, -1.1, top + 0.025)))
    v, f = lathe([(0.06, 0), (0.06, 0.03), (0.03, 0.1), (0.008, 0.16)], 6); iron.append(C.xform((v, f), Matrix.Translation((xp, -1.1, top + 0.05))))
    ax = -0.62 if xp > 0 else 0.62      # arm reaches in over the approach
    vf, loc, rot = C.beam(0.045, 0.045, (xp, -1.1, top - 0.18), (xp, -1.1 + 0.62, top - 0.18)); iron.append(C.xform(vf, Matrix.Translation(loc) @ rot.to_matrix().to_4x4()))
    vf, loc, rot = C.beam(0.03, 0.03, (xp, -1.1, top - 0.55), (xp, -1.1 + 0.4, top - 0.2)); iron.append(C.xform(vf, Matrix.Translation(loc) @ rot.to_matrix().to_4x4()))
    hx, hy, hz = xp, -1.1 + 0.55, top - 0.18
    iron.append(C.box(0.015, 0.015, 0.16, (hx, hy, hz - 0.08)))            # hanger
    lz = hz - 0.16 - 0.46                                                     # lantern bottom
    # lantern: base plate, four corner bars, pyramid roof, finial ring
    iron.append(C.box(0.32, 0.32, 0.035, (hx, hy, lz + 0.017)))
    for cx in (-1, 1):
        for cy in (-1, 1): iron.append(C.box(0.03, 0.03, 0.36, (hx + cx * 0.145, hy + cy * 0.145, lz + 0.21)))
    v, f = lathe([(0.24, 0.0), (0.24, 0.025), (0.03, 0.17), (0.045, 0.2)], 4); iron.append(C.xform((v, f), Matrix.Translation((hx, hy, lz + 0.38))))
    lan_glow.append(C.box(0.26, 0.26, 0.34, (hx, hy, lz + 0.205)))
C.part('iron', C.merge(*iron), 'iron', 'iron', voxel=0.006, disp=0.002, tile=0.8)
_, hg = C.part('lantern_glow', C.merge(*lan_glow), 'glow', 'glow', voxel=None)
hg.visible_shadow = False
LANTERNS = [(xp, -1.1 + 0.55, zc(xp) + 2.25 - 0.18 - 0.16 - 0.46 + 0.205) for xp in (-4.75, 4.75)]

# ------------------------------------------------------------------ abutments
stones = []
for sx in (-1, 1):
    x0 = sx * 5.25
    # two courses of big blocks under the deck end, a wing stone each side
    for k, (yy, w) in enumerate([(-0.85, 1.0), (0.1, 0.9), (0.95, 0.75)]):
        h = rnd.uniform(0.62, 0.72)
        stones.append(C.xform(C.box(1.25 + rnd.uniform(-0.1, 0.1), w - 0.04, h), Matrix.Translation((x0, yy, -0.3 - h / 2 + 0.02)) @ Matrix.Rotation(rnd.uniform(-0.05, 0.05), 4, 'Z')))
    for k, (yy, w) in enumerate([(-0.55, 1.4), (0.75, 1.2)]):
        h = rnd.uniform(0.55, 0.65)
        stones.append(C.xform(C.box(1.35, w - 0.05, h), Matrix.Translation((x0 + sx * 0.05, yy, -0.3 - 0.68 - h / 2 + 0.03)) @ Matrix.Rotation(rnd.uniform(-0.05, 0.05), 4, 'Z')))
    for sy in (-1, 1):
        stones.append(C.xform(C.box(1.0, 0.55, 0.75), Matrix.Translation((x0 + sx * 0.35, sy * 1.6, -0.55)) @ Matrix.Rotation(sy * sx * 0.35, 4, 'Z') @ Matrix.Rotation(sx * 0.12, 4, 'Y')))
    # cap stone the stringers land on
    stones.append(C.xform(C.box(0.9, W + 0.3, 0.26), Matrix.Translation((sx * 5.05, 0, -0.29)) @ Matrix.Rotation(sx * 0.03, 4, 'Y')))
C.part('abutments', C.merge(*stones), 'stone', 'stone', voxel=0.02, disp=0.05, tile=1.6, weather=stone_weather)

# ------------------------------------------------------------------ koi (separate node; GPU-animated at runtime)
# kept out of the atlas: vertex colours only (red / white / orange patches)
def koi_mesh():
    secs = []
    L = 0.62; n = 10
    prof = [(0.0, 0.0), (0.03, 0.035), (0.08, 0.06), (0.16, 0.075), (0.28, 0.07), (0.4, 0.05), (0.5, 0.03), (0.58, 0.018), (0.62, 0.012)]
    for x, r in prof:
        secs.append([(x - 0.3, r * 0.85 * math.cos(2 * math.pi * i / n), r * 1.05 * math.sin(2 * math.pi * i / n)) for i in range(n)])
    V, F = C.loft(secs)
    def fin(pts):
        o = len(V); V.extend(pts); F.append(tuple(range(o, o + len(pts)))); F.append(tuple(reversed(range(o, o + len(pts)))))
    fin([(0.3, 0, 0.012), (0.44, 0.0, 0.1), (0.48, 0, 0.02), (0.48, 0, -0.02), (0.44, 0, -0.1), (0.3, 0, -0.012)])   # tail
    fin([(-0.05, 0.0, 0.07), (0.05, 0, 0.1), (0.16, 0, 0.07)])                                                           # dorsal
    fin([(-0.14, 0.05, -0.04), (-0.08, 0.13, -0.07), (-0.06, 0.06, -0.05)]); fin([(-0.14, -0.05, -0.04), (-0.08, -0.13, -0.07), (-0.06, -0.06, -0.05)])
    return V, F
def koi_colors(o, seed):
    r = random.Random(seed); me = o.data
    col = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
    off = np.array([r.uniform(0, 50) for _ in range(3)])
    co = np.array([v.co[:] for v in me.vertices])
    nz = C.fbm(co * 9 + off, 3)
    white = np.array([0.92, 0.9, 0.86]); red = np.array([0.75, 0.06, 0.04]); orng = np.array([0.95, 0.38, 0.06])
    kind = seed % 3
    for i, v in enumerate(me.vertices):
        c = white
        if nz[i] > (-0.1 if kind == 0 else 0.15): c = red if kind != 2 else orng
        if v.co.z > 0.03 and kind == 1 and nz[i] < -0.35: c = np.array([0.05, 0.05, 0.06])
        col.data[i].color = (*c, 1)
KOI = []
for k in range(1):
    vf = koi_mesh()
    o = C.make_obj('KOI_%d' % k, vf, (0.6, 0.2, -1.05), (0, 0, 0.4), smooth=True)
    o['node'] = 'koi'; koi_colors(o, 3); KOI.append(o)
    m = bpy.data.materials.new('koi'); m.use_nodes = True
    a = m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    m.node_tree.links.new(a.outputs['Color'], m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.35
    o.data.materials.append(m)

C.pack_atlas()

# ------------------------------------------------------------------ dressing for the hero renders (not exported)
dress = bpy.data.collections.new('dress'); bpy.context.scene.collection.children.link(dress)
def to_dress(o):
    for c in o.users_collection: c.objects.unlink(o)
    dress.objects.link(o)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=200, y_subdivisions=200, size=60)
g = bpy.context.object; g.name = 'ground'
gv = np.array([v.co[:] for v in g.data.vertices])
x, y = gv[:, 0], gv[:, 1]
# river channel along Y, about 6 m wide at the water line, banks up to the abutments
ax = np.abs(x + 0.4 * np.sin(y * 0.15))
bank = np.clip((ax - 2.6) / 2.4, 0, 1); bank = bank * bank * (3 - 2 * bank)
z = -1.9 + bank * 1.75 + C.fbm(gv * 0.35, 4) * 0.35 * (0.3 + bank) + C.fbm(gv * 2.5, 2) * 0.04
z += np.clip((ax - 8) * 0.04, 0, 1)
gv[:, 2] = z
g.data.vertices.foreach_set('co', gv.ravel()); g.data.update()
for p in g.data.polygons: p.use_smooth = True
gm = C.ground_mat()
g.data.materials.append(gm); to_dress(g)
# water
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.95)); wtr = bpy.context.object; wtr.name = 'water'
wm = bpy.data.materials.new('water'); wm.use_nodes = True; nt = wm.node_tree; bw = nt.nodes['Principled BSDF']
bw.inputs['Base Color'].default_value = (0.01, 0.03, 0.035, 1); bw.inputs['Roughness'].default_value = 0.12
bw.inputs['Transmission Weight'].default_value = 0.85; bw.inputs['IOR'].default_value = 1.33
wn = nt.nodes.new('ShaderNodeTexNoise'); wn.inputs['Scale'].default_value = 1.8; wn.inputs['Detail'].default_value = 6
mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 0.25, 1); tc = nt.nodes.new('ShaderNodeTexCoord')
nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], wn.inputs['Vector'])
bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.12
nt.links.new(wn.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], bw.inputs['Normal'])
vol = nt.nodes.new('ShaderNodeVolumeAbsorption'); vol.inputs['Color'].default_value = (0.25, 0.6, 0.55, 1); vol.inputs['Density'].default_value = 0.9
nt.links.new(vol.outputs[0], nt.nodes['Material Output'].inputs['Volume'])
bpy.ops.object.modifier_add(type='SOLIDIFY'); wtr.modifiers[-1].thickness = 1.2
wtr.data.materials.append(wm); to_dress(wtr)
# koi school for the renders
for k in range(1, 6):
    o = KOI[0].copy(); o.data = KOI[0].data.copy(); o.name = 'koi_dress_%d' % k; dress.objects.link(o)
    koi_colors(o, k + 3)
    o.location = (rnd.uniform(-2, 2.5), rnd.uniform(-2.5, 3), -1.05 - rnd.uniform(0, 0.15)); o.rotation_euler = (0, 0, rnd.uniform(1.2, 1.9) + rnd.choice((0, math.pi)))
    s = rnd.uniform(0.8, 1.2); o.scale = (s, s, s)
# scanned cover: rocks, ferns, grass on the banks
TMP = C.SCANS
src = {k: C.load_glb(os.path.join(TMP, k + '.glb')) for k in ('grass_medium_01', 'fern_02', 'rock_moss_set_01', 'boulder_01', 'shrub_02', 'nettle_plant')}
def ground_z(px, py):
    axx = abs(px + 0.4 * math.sin(py * 0.15)); b = min(1, max(0, (axx - 2.6) / 2.4)); b = b * b * (3 - 2 * b)
    return -1.9 + b * 1.75 + float(C.fbm(np.array([[px, py, 0.0]]) * 0.35, 4)[0]) * 0.35 * (0.3 + b) + min(1, max(0, (axx - 8) * 0.04))
def scat(name, n, xr, yr, s, avoid=True):
    if not src.get(name): return
    for i in range(n):
        for _ in range(30):
            px = rnd.uniform(*xr) * rnd.choice((-1, 1)); py = rnd.uniform(*yr)
            if avoid and abs(px) < 6.0 and abs(py) < 2.2: continue
            break
        o = instance(rnd.choice(src[name]), (px, py, ground_z(px, py) - 0.03), rnd.uniform(0, 6.28), s * rnd.uniform(0.7, 1.3))
def instance(srco, loc, rz, s):
    o = C.instance(srco, loc, rz, s)
    for c in o.users_collection: c.objects.unlink(o)
    dress.objects.link(o); return o
scat('grass_medium_01', 1600, (3.3, 22), (-25, 25), 1.15)
scat('fern_02', 70, (3.4, 14), (-14, 14), 0.9)
scat('nettle_plant', 20, (4.5, 14), (-14, 14), 0.8)
scat('rock_moss_set_01', 18, (2.3, 5.0), (-18, 18), 1.2, avoid=True)
scat('boulder_01', 6, (2.0, 3.6), (-16, 16), 0.8, avoid=True)
scat('shrub_02', 10, (7, 16), (-16, 16), 1.6)

C.world_hdri(os.path.join(C.ASSETS, 'dusk.hdr'), 0.3, rot=210)
C.light('SUN', 'sun', (0, 0, 10), 3.0, (1.0, 0.7, 0.45), size=0.02, rot=(math.radians(80), 0, math.radians(150)))
C.light('SUN', 'moon', (0, 0, 10), 0.5, (0.75, 0.82, 1.0), size=0.01, rot=(math.radians(55), 0, math.radians(20)))
for i, p in enumerate(LANTERNS):
    C.light('POINT', 'lantern_%d' % i, p, 60, (1.0, 0.6, 0.28), size=0.06)
C.cam('cam_hero', (-4.2, -9.0, 0.9), (0.6, 0.0, 0.7), 30)
C.cam('cam_k4', (0.3, -13.4, 3.1), (0.0, 2.0, 0.6), 32)
C.cam('cam_side', (-10.5, -3.0, 1.2), (0.5, 0.2, 0.4), 32)
C.cam('cam_rail', (-2.6, -2.1, 1.75), (2.0, -0.6, 1.1), 26)
C.cam('cam_up', (7.5, 8.5, 2.6), (0, 0, 0.5), 30)
C.render_setup('cam_hero', 1600, 900, 48)
import json
cols = [[(-6.0, -1.9, -2.0), (-4.5, 1.9, 0.0)], [(4.5, -1.9, -2.0), (6.0, 1.9, 0.0)]]     # abutments
for k in range(5):                                                                        # deck, in five steps up the arch
    xa, xb = -HALF + 2 * k, -HALF + 2 * (k + 1)
    cols.append([(xa, -1.2, min(zc(xa), zc(xb)) - 0.45), (xb, 1.2, max(zc(xa), zc(xb)))])
for sy in (-1, 1): cols.append([(-HALF, sy * 1.1 - 0.1, 0.0), (HALF, sy * 1.1 + 0.1, RISE + TOP + 0.1)])   # rails
bpy.context.scene['manifest'] = json.dumps({
    'name': 'koi_bridge', 'file': 'models/koi_bridge.glb',
    'origin': [284, 260, round(4.0 - RISE, 2)], 'scale': 1, 'yaw': -28,
    'frame': 'origin: map metres (x east, y north, z up) of the model origin, which is the deck-end level at mid-span; '
             'yaw: degrees counter-clockwise seen from above (= three.js rotation.y in radians after conversion); '
             'colliders and anchors: model-local glTF metres (Y up, -Z = model north before yaw). Local +X runs along the span '
             '(map ESE after yaw), local -Z (Blender +Y) points upstream to the falls. Apex of the deck at y = %.2f.' % RISE,
    'footprint': [10.0, 2.4], 'height': round(RISE + 2.25, 2),
    'colliders': cols,
    'anchors': {
        'interact': [0.0, -1.5, zc(0.0)],
        'camera_K4': [0.3, -13.4, 3.1], 'camera_K4_target': [0.0, 2.0, 0.6],
        'folio_seat': [0.8, -1.1, zc(0.8) + TOP + 0.09],
        'lights': [[p[0], p[1], p[2], '#ff9a3c', 6, 'lantern: lit from the start'] for p in LANTERNS],
        'river': {'flow_dir': [0.0, -1.0, 0.0], 'note': 'flow direction (downstream, away from the falls); water surface about 0.95 m below the deck ends', 'water_y': -0.95, 'width': 6.0},
        'koi_template': 'node KOI_0 (vertex colours, about 180 tris, nose along +X): clone x6 and animate on the GPU',
    },
    'glyph': {'cell': 0.12, 'density': 0.7, 'materials': {'lacquer': 0.12, 'timber': 0.12, 'stone': 0.25, 'iron': 0.06, 'glow': 0.06},
              'note': 'one material per glyph group, all sharing one baked atlas; UV v runs along the grain of every member (curved rails and stringers included)'},
})
for o in KOI: o.hide_render = False
C.save(OUT)
