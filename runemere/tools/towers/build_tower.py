# Chronicle Tower (Runemere stop D, plan 3.5 / 4.5): source model.
# Run: python build_tower.py <out.blend> [draft|final]
# Round tower in pale stone, 8 m across and 32 m to the eaves, an 8 m conical
# slate roof, eight lancet windows spiralling up (one per chronicle entry,
# oldest at the bottom), an oak scriptorium gallery cantilevered toward the
# falls at +27 m with a lectern, an open book and the self-writing quill.
# Blender is Z up, origin at the centre of the base at ground level, authored in
# plan orientation (+X east, +Y north): door to the SW (Koi Bridge), gallery
# to the WNW (Silverstair Falls).
import bpy, math, random, sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import *
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1]
Q = sys.argv[-1] if sys.argv[-1] in ('draft', 'final') else 'draft'
setup(Q)
A = lib.A
rnd = random.Random(7)
HS = 288 if Q == 'final' else 160          # segments of round HIGH sources
LS = 48                                     # segments of the round LOW pieces

def R(z):                                   # shaft radius, a slight taper
    return 4.0 - 0.15 * min(max(z, 0), 30) / 30

# ------------------------------------------------------------------ materials
M_STONE = pbr('pale_stone', 'white_sandstone_blocks_02', 3.2, tint=(0.9, 0.93, 0.97), sat=0.55, val=0.85, grime=0.4, streak=0.9, moss=0.8, macro=0.25)
M_TRIM = pbr('pale_trim', 'white_sandstone_blocks_02', 4.0, tint=(0.97, 0.97, 0.98), sat=0.4, val=0.98, grime=0.4, streak=0.5, macro=0.15)
M_SLATE = pbr('slate', 'roof_slates_02', 2.4, tint=(0.82, 0.86, 0.92), sat=0.6, val=0.85, bump=1.2)
M_OAK = pbr('oak', 'weathered_planks', 2.0, tint=(1.0, 0.86, 0.7), sat=1.0, val=1.05, grime=0.2)
M_DOOR = pbr('door_oak', 'medieval_wood', 2.0, tint=(0.95, 0.8, 0.66), val=0.95)
M_IRON = pbr('iron', 'rust_coarse_01', 1.0, tint=(0.4, 0.37, 0.35), sat=0.35, val=0.45, metallic=0.55, rough_add=0.1)
M_GLASS = emissive('window_glass', (1.0, 0.62, 0.26), 9.0, tex=os.path.join(A, 'glass.png'))
M_LAMP = emissive('lamp_glow', (1.0, 0.6, 0.25), 25.0)
M_QUILL = emissive('quill', (0.95, 0.7, 0.23), 1.5)          # faintly rune-gold: it writes on its own
M_QUILL.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.86, 0.82, 0.74, 1)
M_PAGE = simple('page', (0.82, 0.77, 0.66), rough=0.9)

STONE = dict(mode='box', disp=os.path.join(A, 'white_sandstone_blocks_02', 'Displacement.jpg'), tile=2.0, amp=0.04, noise_amp=0.02)

# ------------------------------------------------------------------ shaft
prof = [(4.65, -0.3), (4.65, 0.6), (4.1, 2.3),                   # battered plinth
        (4.24, 2.32), (4.24, 2.66), (R(2.7), 2.7)]                # roll moulding
for zc in (3.45,):                                               # a band under the first window
    prof += [(R(zc), zc), (R(zc) + 0.12, zc + 0.04), (R(zc) + 0.12, zc + 0.26), (R(zc), zc + 0.3)]
prof += [(R(30), 30.0), (R(30), 30.9), (4.42, 31.05), (4.42, 32.0)]   # corbelled band under the eaves
shaft = lathe('shaft', prof, LS, 'LOW')
high(lathe('src_shaft', prof, HS, 'HIGH'), 'shaft_hi', M_STONE, 'cyl', voxel=0.05, rref=4.0, seed=1,
     disp=STONE['disp'], tile=3.2, amp=0.05, noise_amp=0.03)

# corbels under the band: stepped profile (radial a, height c), extruded across
CORB = [(-0.2, 0.0), (0.18, 0.0), (0.18, 0.22), (0.34, 0.22), (0.34, 0.5), (0.5, 0.5), (0.5, 0.95), (-0.2, 0.95)]
def corbel(name, th, cname):
    w = 0.32
    S = Matrix(((0, 1, 0, -w / 2), (1, 0, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
    M = frame_at(th, R(30), 30.0) @ S
    return prism(name, CORB, w, M, cname)
corbs_lo = []; corbs_hi = []
for i in range(32):
    th = 2 * math.pi * (i + 0.5) / 32
    corbs_lo.append(corbel('corbel', th, 'LOW'))
    corbs_hi.append(corbel('src_corbel', th, 'HIGH'))
join(corbs_lo, 'corbels')
high(join(corbs_hi, 'src_corbels'), 'corbels_hi', M_TRIM, 'cyl', voxel=0.025, rref=4.0, seed=2, disp=STONE['disp'], tile=2.0, amp=0.02, noise_amp=0.015)

# ------------------------------------------------------------------ roof
rprof = [(4.78, 31.88), (4.62, 32.05), (4.35, 32.5), (3.2, 34.3), (1.6, 37.0), (0.5, 39.1), (0.0, 40.0)]
roof = lathe('roof', rprof, LS, 'LOW')
src = lathe('src_roof', rprof, HS, 'HIGH')
high(src, 'roof_hi', M_SLATE, 'cone', voxel=0.04, apex=40.0, seed=3,
     disp=os.path.join(A, 'roof_slates_02', 'Displacement.jpg'), tile=2.4, amp=0.035, noise_amp=0.04)
# iron finial with a quill-shaped weathervane
fprof = [(0.16, 39.55), (0.16, 39.9), (0.06, 40.2), (0.11, 40.45), (0.11, 40.6), (0.035, 40.8), (0.02, 42.3), (0.0, 42.45)]
fin = lathe('finial', fprof, 8, 'LOW')
high(lathe('src_finial', fprof, 24, 'HIGH'), 'finial_hi', M_IRON, 'cyl', remesh=False, noise_amp=0, rref=0.1)
FEATHER = [(0.0, 0.0), (0.12, 0.05), (0.3, 0.16), (0.55, 0.22), (0.85, 0.2), (1.05, 0.12), (1.15, 0.0), (0.95, 0.04), (0.6, 0.02), (0.3, -0.02), (0.1, -0.02)]
vane_M = Matrix.Translation((-0.55, -0.015, 41.6)) @ Matrix.Rotation(math.radians(8), 4, 'Y')
vane = prism('vane', FEATHER, 0.03, vane_M, 'LOW')
vh = vane.copy(); vh.data = vane.data.copy(); vh.name = 'src_vane'; coll('HIGH').objects.link(vh)
for c in list(vh.users_collection):
    if c.name != 'HIGH': c.objects.unlink(vh)
high(vh, 'vane_hi', M_IRON, 'box', remesh=False, noise_amp=0, bevel=0.004)

# ------------------------------------------------------------------ windows
# eight lancets spiralling up, 45 degrees apart; window 0 is the oldest entry
WIN = []
WW, WHS = 1.0, 2.35
for k in range(8):
    th = math.radians(245 + 45 * k)
    z = 4.6 + 3.0 * k
    M = frame_at(th, R(z), z)
    inner = lancet(WW, WHS, 6); outer = lancet(WW, WHS, 6, off=0.24)
    for cn, nm in (('LOW', 'win_frame_%d' % k), ('HIGH', 'src_win_%d' % k)):
        f = ring_frame(nm, outer, inner, -0.3, 0.36, M, cn)
        if cn == 'HIGH':
            high(f, 'win_frame_%d_hi' % k, M_TRIM, 'box', voxel=0.02, seed=10 + k, disp=STONE['disp'], tile=2.0, amp=0.015, noise_amp=0.01)
    # hood mould over the arch and a sill
    hood_o = lancet(WW, WHS, 6, off=0.36); hood_i = lancet(WW, WHS, 6, off=0.24)
    hood_o = hood_o[2:]; hood_i = hood_i[2:]                          # the arched part only
    hpts = hood_o + list(reversed(hood_i))
    for cn, nm in (('LOW', 'hood_%d' % k), ('HIGH', 'src_hood_%d' % k)):
        h = prism(nm, hpts, 0.42, M @ Matrix.Translation((0, -0.2, 0)), cn)
        if cn == 'HIGH': high(h, 'hood_%d_hi' % k, M_TRIM, 'box', voxel=0.02, seed=30 + k, noise_amp=0.01)
    for cn, nm in (('LOW', 'sill_%d' % k), ('HIGH', 'src_sill_%d' % k)):
        s = box(nm, (WW + 0.8, 0.6, 0.16), (0, 0.12, -0.3), cname=cn)
        xform(s, M)
        if cn == 'HIGH': high(s, 'sill_%d_hi' % k, M_TRIM, 'box', voxel=0.02, seed=50 + k, noise_amp=0.012)
    pane = flat('window_%d' % k, inner, M @ Matrix.Translation((0, 0.09, 0)), 'NODES', M_GLASS)
    pane['window'] = k
    c = M @ Vector((0, 0.0, WHS * 0.75))
    n = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
    WIN.append(dict(index=k, centre=list(c), normal=list(n), height=WHS + WW * 0.866, width=WW))

# ------------------------------------------------------------------ door (SW)
TD = math.radians(225)
DM = frame_at(TD, 4.65, 0.45); DM0 = frame_at(TD, 4.65, 0.0)
din = round_arch(1.5, 2.3, 8); dout = round_arch(1.5, 2.3, 8, off=0.32)
for cn, nm in (('LOW', 'door_frame'), ('HIGH', 'src_door_frame')):
    f = ring_frame(nm, dout, din, -0.8, 0.35, DM, cn)
    if cn == 'HIGH': high(f, 'door_frame_hi', M_TRIM, 'box', voxel=0.025, seed=60, disp=STONE['disp'], tile=2.0, amp=0.02, noise_amp=0.012)
door = flat('door', din, DM @ Matrix.Translation((0, 0.02, 0)), 'LOW')
dh = flat('src_door', din, DM @ Matrix.Translation((0, 0.02, 0)), 'HIGH')
high(dh, 'door_hi', M_DOOR, 'box', remesh=False, noise_amp=0)
# iron straps and studs on the door (HIGH only: they bake into the normal map)
for zz in (0.5, 1.4, 2.2):
    s = box('src_strap', (1.42, 0.03, 0.09), (0, 0.04, zz), cname='HIGH'); xform(s, DM)
    high(s, 'strap_hi', M_IRON, 'box', remesh=False, noise_amp=0, bevel=0.008)
for lvl, (sz, ct) in enumerate((((2.4, 0.7, 0.75), (0, 0.6, 0.075)), ((3.0, 0.6, 0.52), (0, 1.2, -0.04)))):
    for cn, nm in (('LOW', 'step_%d' % lvl), ('HIGH', 'src_step_%d' % lvl)):
        s_ = box(nm, sz, ct, cname=cn)
        xform(s_, DM0)
        if cn == 'HIGH': high(s_, 'step_%d_hi' % lvl, M_TRIM, 'box', voxel=0.025, seed=70 + lvl, disp=STONE['disp'], amp=0.015, noise_amp=0.015)

# ------------------------------------------------------------------ gallery (WNW, +27 m)
TG = math.radians(155); ZG = 27.0; RG = R(ZG)
GM = frame_at(TG, RG, ZG)
def gbox(name, size, loc, mat, grain, rot=(0, 0, 0), hi_only=False, bevel=0.01):
    lo = None
    if not hi_only:
        lo = box(name, size, loc, rot, 'LOW'); xform(lo, GM)
    h = box('src_' + name, size, loc, rot, 'HIGH'); xform(h, GM)
    high(h, name + '_hi', mat, 'box', remesh=False, noise_amp=0, bevel=bevel, grain=grain)
    return lo
# grain axes are given in world space after the transform, so pick by the
# piece's dominant world direction
def gaxis(v):
    w = GM.to_3x3() @ Vector(v)
    return 'xyz'[max(range(3), key=lambda i: abs(w[i]))]
DEP, WID = 3.0, 4.0
gbox('g_floor', (WID, DEP + 0.4, 0.14), (0, DEP / 2 - 0.2, -0.07), M_OAK, gaxis((0, 1, 0)))
for x in (-1.85, -0.92, 0.0, 0.92, 1.85):
    gbox('g_joist', (0.2, DEP + 0.7, 0.28), (x, DEP / 2 - 0.35, -0.28), M_OAK, gaxis((0, 1, 0)))
for x in (-1.85, 0.0, 1.85):                      # diagonal struts into the wall
    L_ = math.hypot(2.3, 2.6); a = math.atan2(2.6, 2.3)
    gbox('g_strut', (0.18, L_, 0.18), (x, 1.15 - 0.05, -0.4 - 1.3), M_OAK, gaxis((0, 1, 0)), rot=(a, 0, 0))
    gbox('g_pad', (0.4, 0.25, 0.5), (x, 0.0, -2.75), M_TRIM, 'z')     # stone corbel the strut sits on
# railing
posts = [(-1.95, DEP - 0.08), (-0.98, DEP - 0.08), (0.0, DEP - 0.08), (0.98, DEP - 0.08), (1.95, DEP - 0.08),
         (-1.95, 1.0), (-1.95, 2.0), (1.95, 1.0), (1.95, 2.0)]
for x, y in posts:
    gbox('g_post', (0.12, 0.12, 1.05), (x, y, 0.525), M_OAK, 'z')
for zz, hh in ((1.02, 0.1), (0.55, 0.06)):
    gbox('g_rail', (WID, 0.1, hh), (0, DEP - 0.08, zz), M_OAK, gaxis((1, 0, 0)))
    for sx in (-1.95, 1.95):
        gbox('g_rail', (0.1, DEP - 0.2, hh), (sx, DEP / 2 + 0.0, zz), M_OAK, gaxis((0, 1, 0)))
# roof posts and a lean-to slate roof
for sx in (-1.95, 1.95):
    gbox('g_rpost', (0.16, 0.16, 2.6), (sx, DEP - 0.08, 1.3), M_OAK, 'z')
gbox('g_plate', (WID + 0.2, 0.18, 0.2), (0, DEP - 0.08, 2.65), M_OAK, gaxis((1, 0, 0)))
ra = math.atan2(0.6, DEP + 0.5)
gbox('g_roof', (WID + 0.6, DEP + 0.9, 0.12), (0, (DEP + 0.5) / 2 - 0.2, 2.75 + 0.3 + 0.06), M_SLATE, gaxis((0, 1, 0)), rot=(-ra, 0, 0), bevel=0.0)
# doorway onto the gallery
gin = lancet(1.1, 1.55, 5); gout = lancet(1.1, 1.55, 5, off=0.22)
for cn, nm in (('LOW', 'g_doorframe'), ('HIGH', 'src_g_doorframe')):
    f = ring_frame(nm, gout, gin, -0.3, 0.22, GM, cn)
    if cn == 'HIGH': high(f, 'g_doorframe_hi', M_TRIM, 'box', voxel=0.02, seed=80, noise_amp=0.01)
flat('g_door', gin, GM @ Matrix.Translation((0, 0.09, 0)), 'LOW')
high(flat('src_g_door', gin, GM @ Matrix.Translation((0, 0.09, 0)), 'HIGH'), 'g_door_hi', M_DOOR, 'box', remesh=False, noise_amp=0)
# lectern with the open book
LX, LY = 0.95, 2.15
gbox('lectern_post', (0.14, 0.14, 1.05), (LX, LY, 0.52), M_OAK, 'z')
gbox('lectern_foot', (0.55, 0.45, 0.08), (LX, LY, 0.04), M_OAK, gaxis((1, 0, 0)))
gbox('lectern_top', (0.66, 0.5, 0.05), (LX, LY, 1.1), M_OAK, gaxis((1, 0, 0)), rot=(math.radians(-22), 0, 0))
for sx, a in ((-1, 8), (1, -8)):
    gbox('book_page', (0.3, 0.42, 0.035), (LX + sx * 0.155, LY - 0.01, 1.16), M_PAGE, gaxis((0, 1, 0)), rot=(math.radians(-22), math.radians(a), 0), bevel=0.004)
# hanging lantern (light anchor) under the roof, front-left
LP = Vector((-1.2, DEP - 0.4, 2.05))
gbox('lantern_cap', (0.32, 0.32, 0.06), (LP.x, LP.y, LP.z + 0.2), M_IRON, 'z', bevel=0.004)
gbox('lantern_base', (0.28, 0.28, 0.05), (LP.x, LP.y, LP.z - 0.19), M_IRON, 'z', bevel=0.004)
for cx_ in (-0.12, 0.12):
    for cy_ in (-0.12, 0.12):
        gbox('lantern_bar', (0.025, 0.025, 0.38), (LP.x + cx_, LP.y + cy_, LP.z), M_IRON, 'z', bevel=0.0)
lampg = box('gallery_lamp', (0.16, 0.16, 0.24), tuple(LP), cname='NODES', mat=M_LAMP); xform(lampg, GM)
gbox('lantern_chain', (0.03, 0.03, 0.55), (LP.x, LP.y, LP.z + 0.45), M_IRON, 'z', bevel=0.0)
# the quill, hovering over the open book, nib down (its own node, animated at runtime)
qM = GM @ Matrix.Translation((LX + 0.02, LY - 0.06, 1.2)) @ Matrix.Rotation(math.radians(-58), 4, 'Y') @ Matrix.Rotation(math.radians(-15), 4, 'Z') @ Matrix.Diagonal((0.5, 1, 0.5, 1))   # nib on the page, feather up
quill = prism('quill', FEATHER, 0.012, qM @ Matrix.Translation((-0.0, -0.006, 0)), 'NODES', M_QUILL)
QUILL = qM @ Vector((0, 0, 0))

# ------------------------------------------------------------------ environment (hero only, not exported)
import bmesh
bpy.ops.mesh.primitive_grid_add(x_subdivisions=200, y_subdivisions=200, size=180)
g = bpy.context.object; g.name = 'ground'; link(g, 'ENV')
from mathutils import noise as mn
for v in g.data.vertices:
    x, y = v.co.x, v.co.y
    s = (x + y) * 0.7071                              # NE: the scarp rises behind
    t = (x - y) * 0.7071
    d = math.hypot(x, y)
    h = 0.0
    if s > 16:
        # the scarp: stepped ledges of bedded rock with crags
        c = min(24.0, (s - 16) ** 1.2 * 1.2) * (0.65 + 0.35 * mn.noise(Vector((t * 0.04, 0, 3))))
        c = math.floor(c / 2.2) * 2.2 + 2.2 * min(1.0, ((c / 2.2) % 1.0) * 3.0)
        h += c + mn.fractal(Vector((x * 0.15, y * 0.15, 5)), 0.6, 2.0, 4) * min(2.5, c * 0.3)
    if s < -13: h -= min(16.0, (-13 - s) * 0.55)      # the shelf drops toward the valley
    if d > 9: h += mn.fractal(Vector((x * 0.05, y * 0.05, 0)), 0.7, 2.0, 4) * (0.4 + 0.05 * min(d - 9, 60))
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
fl = N.new('ShaderNodeMapRange'); fl.inputs['From Min'].default_value = 0.75; fl.inputs['From Max'].default_value = 0.9; L.new(sz.outputs['Z'], fl.inputs['Value'])
# rock stays grey, the flats go dark green-brown
rk = N.new('ShaderNodeMix'); rk.data_type = 'RGBA'; rk.blend_type = 'MULTIPLY'; rk.inputs['Factor'].default_value = 1; rk.inputs['B'].default_value = (0.62, 0.62, 0.64, 1)
L.new(rd.outputs['Color'], rk.inputs['A'])
gr = N.new('ShaderNodeMix'); gr.data_type = 'RGBA'; gr.blend_type = 'MULTIPLY'; gr.inputs['Factor'].default_value = 1; gr.inputs['B'].default_value = (0.26, 0.31, 0.2, 1)
L.new(tr.outputs['Color'], gr.inputs['A'])
mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(fl.outputs['Result'], mx.inputs['Factor']); L.new(rk.outputs['Result'], mx.inputs['A']); L.new(gr.outputs['Result'], mx.inputs['B'])
bs = N['Principled BSDF']; L.new(mx.outputs['Result'], bs.inputs['Base Color'])
nmp = N.new('ShaderNodeNormalMap'); L.new(rn.outputs['Color'], nmp.inputs['Color']); L.new(nmp.outputs['Normal'], bs.inputs['Normal'])
bs.inputs['Roughness'].default_value = 0.9
g.data.materials.append(mg)
SC = os.environ.get('R3_SCANS', os.path.join(A, 'scans'))
cover = {k: load_glb(os.path.join(SC, k + '.glb')) for k in ('grass_medium_01', 'fern_02', 'rock_moss_set_01', 'boulder_01')}
for k in range(520 if Q == 'final' else 80):
    a = rnd.uniform(0, 6.283); rr = rnd.uniform(5.0, 16)
    x, y = math.cos(a) * rr, math.sin(a) * rr
    if (x + y) * 0.7071 > 8: continue
    if abs(math.atan2(y, x) - TD) < 0.25 and rr < 8: continue
    srcs = cover['grass_medium_01'] + cover['fern_02'] * (k % 6 == 0)
    if srcs: place_copy(rnd.choice(srcs), (x, y, -0.05), rnd.uniform(0, 6.3), rnd.uniform(0.7, 1.3))
for k in range(14):
    a = rnd.uniform(0, 6.283); rr = rnd.uniform(6, 14)
    x, y = math.cos(a) * rr, math.sin(a) * rr
    srcs = cover['rock_moss_set_01'] + cover['boulder_01']
    if srcs: place_copy(rnd.choice(srcs), (x, y, -0.1), rnd.uniform(0, 6.3), rnd.uniform(0.8, 1.8))

# ------------------------------------------------------------------ lights, world, cameras
world(os.path.join(A, 'dusk.hdr'), strength=0.32, rot=200)
light('moon', 'SUN', 0.5, (0.72, 0.8, 1.0), (0, 0, 0), (math.radians(55), 0, math.radians(110)), size=1.0)
for w in WIN:
    p = Vector(w['centre']) + Vector(w['normal']) * 0.35
    light('winlight', 'POINT', 18, (1.0, 0.6, 0.28), tuple(p), size=0.25)
light('gallery_lamp', 'POINT', 40, (1.0, 0.58, 0.25), tuple(GM @ LP), size=0.1)
light('door_lamp', 'POINT', 25, (1.0, 0.58, 0.25), tuple(DM @ Vector((1.15, 0.8, 2.6))), size=0.1)
cam('cam_hero', (-24.0, -33.0, 3.0), (0.0, 0.0, 19.0), 32)          # from the valley path, SW, looking up
cam('cam_side', (-40.0, 14.0, 22.0), (0.0, 0.0, 22.0), 50)         # from across the falls, gallery in profile
cam('cam_gallery', (-11.5, 2.0, 30.5), (-4.6, 1.8, 28.0), 35)      # close on the gallery and quill
cam('cam_far', (-70.0, -110.0, 12.0), (0.0, 0.0, 20.0), 60)        # sightline read from the mere
bpy.context.scene.camera = bpy.data.objects['cam_hero']
render_setup(1080, 1350, 48)

# ------------------------------------------------------------------ data for the manifest
low_tris = sum(tris(o) for o in coll('LOW').objects) + sum(tris(o) for o in coll('NODES').objects)
meta = dict(windows=WIN, gallery_lamp=list(GM @ LP), quill=list(QUILL), door=list(DM0 @ Vector((0, 2.6, 0))),
            gallery=list(GM @ Vector((0, DEP / 2, 0))), low_tris=low_tris,
            door_angle=225, gallery_angle=155,
            colliders=[[[-4.65, -4.65, 0.0], [4.65, 4.65, 32.0]], bbox_of(['g_']), bbox_of(['step_']), [[-4.8, -4.8, 32.0], [4.8, 4.8, 40.0]]],
            height=42.45)
bpy.context.scene['meta'] = json.dumps(meta)
json.dump(meta, open(os.path.splitext(os.path.abspath(OUT))[0] + '.meta.json', 'w'), indent=1)
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT))
hi_tris = sum(tris(o) for o in coll('HIGH').objects)
print('saved', OUT, Q, 'low tris', low_tris, 'high tris', hi_tris)
