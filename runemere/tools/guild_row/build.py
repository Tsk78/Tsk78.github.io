# Guild Row (Runemere stop C): eight jettied timber-frame workshops on a crescent street.
# Run: python build.py <out.blend> [draft|final]   (Blender's bpy module; see README.md)
#
# Every part is made twice: a 'low' mesh (what ships) and a 'high' copy (bevelled,
# stone remeshed and displaced, PBR materials) that the bake reads from. Parts are
# keyed: halls built from the same kit module share the same low and high mesh
# datablocks, so they share one region of the baked atlas (the plan's modular kit:
# 1 shell x 3 framing patterns x 4 roof shapes, plus per-project signs and props).
#
# Blender is Z up. Hall local frame: origin at the plot centre on the ground, the
# shop front faces -Y (the street), +X is to the right when you face the shop.
# World frame: the crescent centre (plan 178, 230, z 5) at the origin, +X east,
# +Y north, so plan (x, y, z) = (X + 178, Y + 230, Z + 5).
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix, noise

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.environ.get('GUILD_ASSETS', os.path.join(HERE, 'assets'))     # Poly Haven texture sets
TEX = os.environ.get('GUILD_TEX', os.path.join(HERE, 'tex'))         # emblems.py output
SCANS = os.environ.get('GUILD_SCANS', '')                            # optional ground-cover .glb
HDRI = os.environ.get('GUILD_HDRI', os.path.join(A, 'dusk.hdr'))
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1]
Q = sys.argv[-1] if sys.argv[-1] in ('draft', 'final') else 'draft'
VOX = {'draft': 2.0, 'final': 1.0}[Q]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rnd = random.Random(7)
def coll(name):
    c = bpy.data.collections.new(name); scene.collection.children.link(c); return c
C_LO, C_HI, C_ENV = coll('low'), coll('high'), coll('env')
C_LO.hide_render = True          # renders show the high copies; bake.py flips this

# ------------------------------------------------------------------ mesh helpers
def mesh(name, verts, faces, smooth=False):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    for p in me.polygons: p.use_smooth = smooth
    return me

BOX_F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
def box_vf(mn, mx, skip=()):
    x0, y0, z0 = mn; x1, y1, z1 = mx
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    names = ['-z', '+z', '-y', '+x', '+y', '-x']
    return v, [f for f, n in zip(BOX_F, names) if n not in skip]
def boxes(name, specs, smooth=False):
    """specs: [(min, max[, skip faces])] -> one mesh"""
    V, F = [], []
    for s in specs:
        v, f = box_vf(s[0], s[1], s[2] if len(s) > 2 else ())
        o = len(V); V += v; F += [tuple(i + o for i in ff) for ff in f]
    return mesh(name, V, F, smooth)
def slab(name, poly, t, back=True, smooth=False):
    """polygon (CCW, local XY) extruded from z=0 down to z=-t; top faces +Z"""
    n = len(poly)
    if sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n)) < 0: poly = poly[::-1]
    V = [(x, y, 0) for x, y in poly] + [(x, y, -t) for x, y in poly]
    F = [tuple(range(n))]
    if back: F.append(tuple(range(2 * n - 1, n - 1, -1)))
    for i in range(n):
        j = (i + 1) % n
        F.append((n + i, n + j, j, i))
    return mesh(name, V, F, smooth)
def bm_mesh(name, build, smooth=True):
    bm = bmesh.new(); build(bm)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    return me
def cyl(name, r, h, seg=12, r2=None, z0=0.0, smooth=True, caps=True):
    def b(bm):
        bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h,
                              matrix=Matrix.Translation((0, 0, z0 + h / 2)))
    return bm_mesh(name, b, smooth)
def sphere(name, r, seg=12, ring=8):
    return bm_mesh(name, lambda bm: bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=r))
def ring(name, R, r, seg=24, seg2=6):
    V, F = [], []
    for i in range(seg):
        a = i / seg * math.tau
        for j in range(seg2):
            b = j / seg2 * math.tau
            V.append(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
    for i in range(seg):
        for j in range(seg2):
            a, b = i * seg2 + j, ((i + 1) % seg) * seg2 + j
            F.append((a, b, ((i + 1) % seg) * seg2 + (j + 1) % seg2, i * seg2 + (j + 1) % seg2))
    return mesh(name, V, F, True)
def join_meshes(name, parts, smooth=False):
    """parts: [(mesh, Matrix)] -> one mesh (consumes the inputs)"""
    bm = bmesh.new()
    for me, M in parts:
        me.transform(M); bm.from_mesh(me); bpy.data.meshes.remove(me)
    out = bpy.data.meshes.new(name); bm.to_mesh(out); bm.free()
    return out

def frame(O, X, Y):
    """object matrix whose local X, Y map to X, Y and local Z to X x Y"""
    X = Vector(X).normalized(); Y = Vector(Y).normalized(); Z = X.cross(Y)
    M = Matrix((X, Y, Z)).transposed().to_4x4(); M.translation = Vector(O)
    return M
def beam_m(p, q, n=(0, -1, 0)):
    """matrix for a beam from p to q: local X along it, local Y = n (out of the wall)"""
    p, q = Vector(p), Vector(q); X = (q - p).normalized(); n = Vector(n)
    Y = (n - X * n.dot(X)).normalized()
    return frame((p + q) / 2, X, Y), (q - p).length

# ------------------------------------------------------------------ high copies
def uv_box(me, along=0, name='tex'):
    """Metre-scale box UVs: on each face V runs along `along` where it can (wood
    grain, roof fall), and on vertical faces U runs left to right as seen from
    outside, so lettering reads the right way round."""
    bm = bmesh.new(); bm.from_mesh(me)
    uv = bm.loops.layers.uv.get(name) or bm.loops.layers.uv.new(name)
    for f in bm.faces:
        n = f.normal; a = max(range(3), key=lambda i: abs(n[i]))
        ax = [i for i in range(3) if i != a]
        if along in ax: v_ax = along; u_ax = ax[0] if ax[1] == along else ax[1]
        else: u_ax, v_ax = ax
        sgn = 1.0
        if v_ax == 2 and a == 0: sgn = 1.0 if n[0] > 0 else -1.0
        if v_ax == 2 and a == 1: sgn = -1.0 if n[1] > 0 else 1.0
        for l in f.loops:
            co = l.vert.co; l[uv].uv = (co[u_ax] * sgn, co[v_ax])
    bm.to_mesh(me); bm.free()

def apply_mods(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

def make_high(lo, mat, along, bevel, hi_fn, smooth):
    me = lo.copy(); me.name = lo.name.replace('lo_', 'hi_')
    o = bpy.data.objects.new('tmp', me); scene.collection.objects.link(o)
    if bevel > 0:
        b = o.modifiers.new('bev', 'BEVEL'); b.width = bevel; b.segments = 2 if Q == 'draft' else 3
        b.limit_method = 'ANGLE'; b.angle_limit = math.radians(35); b.harden_normals = False
        apply_mods(o)
    if hi_fn: hi_fn(o)
    uv_box(o.data, along)
    for p in o.data.polygons: p.use_smooth = smooth or bevel > 0
    o.data.materials.clear(); o.data.materials.append(mat)
    me = o.data; bpy.data.objects.remove(o)
    return me

def stone_hi(strength=0.05, voxel=0.045):
    def f(o):
        r = o.modifiers.new('rem', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel * VOX
        apply_mods(o)
        uv_box(o.data, 2)
        t = bpy.data.textures.get('stone_disp') or bpy.data.textures.new('stone_disp', 'IMAGE')
        t.image = bpy.data.images.load(os.path.join(A, 'rustic_stone_wall', 'Displacement.jpg'), check_existing=True)
        d = o.modifiers.new('d', 'DISPLACE'); d.texture = t; d.texture_coords = 'UV'; d.uv_layer = 'tex'; d.strength = strength; d.mid_level = 0.6
        # mapping: one texture tile per 2.5 m
        me = o.data
        for l in me.uv_layers['tex'].data: l.uv = l.uv / 2.5
        apply_mods(o)
        for l in me.uv_layers['tex'].data: l.uv = l.uv * 2.5
    return f
def thatch_hi(o):
    r = o.modifiers.new('sub', 'SUBSURF'); r.levels = 2; r.subdivision_type = 'SIMPLE'
    apply_mods(o)
    me = o.data; me.update()
    N = len(me.vertices); co = [0.0] * 3 * N; nr = [0.0] * 3 * N
    me.vertices.foreach_get('co', co); me.vertices.foreach_get('normal', nr)
    for i in range(N):
        p = Vector(co[3 * i:3 * i + 3]); n = Vector(nr[3 * i:3 * i + 3])
        d = noise.fractal(p * 1.3, 0.6, 2.0, 3) * 0.05 + noise.noise(p * Vector((6, 6, 1.5))) * 0.015
        co[3 * i] += n.x * d; co[3 * i + 1] += n.y * d; co[3 * i + 2] += n.z * d
    me.vertices.foreach_set('co', co); me.update()

# ------------------------------------------------------------------ materials (for the highs)
def img_node(N, path, color=True, ext='REPEAT'):
    n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path, check_existing=True); n.extension = ext
    if not color: n.image.colorspace_settings.name = 'Non-Color'
    return n
MATS = {}
def pbr(name, folder, tile, tint=(1, 1, 1), sat=1.0, val=1.0, rot=0.0, rough=1.0, metal=0.0, nstr=1.0, hook=None, flatten=0.0):
    """tiling Poly Haven set on the 'tex' UVs (metres); `tile` metres per repeat"""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    uvn = N.new('ShaderNodeUVMap'); uvn.uv_map = 'tex'
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / tile, 1 / tile, 1); mp.inputs['Rotation'].default_value = (0, 0, math.radians(rot))
    L.new(uvn.outputs['UV'], mp.inputs['Vector'])
    path = lambda k: os.path.join(A, folder, k)
    nodes = {}
    for k, col in (('Diffuse.jpg', True), ('Rough.jpg', False), ('nor_gl.jpg', False)):
        if os.path.exists(path(k)):
            n = img_node(N, path(k), col); L.new(mp.outputs['Vector'], n.inputs['Vector']); nodes[k] = n
    if 'Diffuse.jpg' in nodes:
        hs = N.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = sat; hs.inputs['Value'].default_value = val
        L.new(nodes['Diffuse.jpg'].outputs['Color'], hs.inputs['Color'])
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
        L.new(hs.outputs['Color'], mx.inputs['A']); mx.inputs['B'].default_value = (*tint, 1)
        col = mx.outputs['Result']
        if flatten:
            fl = N.new('ShaderNodeMix'); fl.data_type = 'RGBA'; fl.inputs['Factor'].default_value = flatten
            L.new(col, fl.inputs['A']); fl.inputs['B'].default_value = (*tint, 1); col = fl.outputs['Result']
    else:
        rgb = N.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*tint, 1); col = rgb.outputs[0]
    if hook: col = hook(nt, col, mp)
    L.new(col, bs.inputs['Base Color'])
    if 'Rough.jpg' in nodes:
        rm = N.new('ShaderNodeMath'); rm.operation = 'MULTIPLY'; rm.inputs[1].default_value = rough
        L.new(nodes['Rough.jpg'].outputs['Color'], rm.inputs[0]); L.new(rm.outputs[0], bs.inputs['Roughness'])
    else: bs.inputs['Roughness'].default_value = rough
    if 'nor_gl.jpg' in nodes:
        nm = N.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstr; nm.uv_map = 'tex'
        L.new(nodes['nor_gl.jpg'].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
    bs.inputs['Metallic'].default_value = metal
    MATS[name] = m
    return m
def flat(name, col, rough=0.6, metal=0.0, emit=None, estr=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*col, 1); bs.inputs['Roughness'].default_value = rough; bs.inputs['Metallic'].default_value = metal
    if emit: bs.inputs['Emission Color'].default_value = (*emit, 1); bs.inputs['Emission Strength'].default_value = estr
    MATS[name] = m
    return m

# one value drives every emblem's glow: bake.py sets it to 1 for the emission pass
GLOW = bpy.data.node_groups.new('emblem_glow', 'ShaderNodeTree')
GLOW.interface.new_socket('v', in_out='OUTPUT', socket_type='NodeSocketFloat')
gv = GLOW.nodes.new('ShaderNodeValue'); gv.name = 'glow'; gv.outputs[0].default_value = 0.35
go = GLOW.nodes.new('NodeGroupOutput'); GLOW.links.new(gv.outputs[0], go.inputs[0])

def masked(name, base, mask, size, ink, off=(0, 0), ink_rough=0.5, ink_metal=0.0, bump=0.0, glow=None, ext='CLIP'):
    """`base` material copy with a mask image (white = ink) placed on the 'tex'
    UVs: `size` metres maps to the image, centred on local (0,0)+off"""
    m = base.copy(); m.name = name; nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    uvn = N.new('ShaderNodeUVMap'); uvn.uv_map = 'tex'
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / size[0], 1 / size[1], 1)
    mp.inputs['Location'].default_value = (0.5 - off[0] / size[0], 0.5 - off[1] / size[1], 0)
    L.new(uvn.outputs['UV'], mp.inputs['Vector'])
    im = img_node(N, os.path.join(TEX, mask), False, ext); L.new(mp.outputs['Vector'], im.inputs['Vector'])
    prev = bs.inputs['Base Color'].links[0].from_socket if bs.inputs['Base Color'].links else None
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(im.outputs['Color'], mx.inputs['Factor'])
    if prev: L.new(prev, mx.inputs['A'])
    else: mx.inputs['A'].default_value = bs.inputs['Base Color'].default_value
    mx.inputs['B'].default_value = (*ink, 1); L.new(mx.outputs['Result'], bs.inputs['Base Color'])
    rprev = bs.inputs['Roughness'].links[0].from_socket if bs.inputs['Roughness'].links else None
    rx = N.new('ShaderNodeMix'); rx.data_type = 'FLOAT'; L.new(im.outputs['Color'], rx.inputs['Factor'])
    if rprev: L.new(rprev, rx.inputs['A'])
    else: rx.inputs['A'].default_value = bs.inputs['Roughness'].default_value
    rx.inputs['B'].default_value = ink_rough; L.new(rx.outputs['Result'], bs.inputs['Roughness'])
    if ink_metal:
        L.new(im.outputs['Color'], bs.inputs['Metallic'])
    if bump:
        bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 1.0; bp.inputs['Distance'].default_value = bump
        L.new(im.outputs['Color'], bp.inputs['Height'])
        nprev = bs.inputs['Normal'].links[0].from_socket if bs.inputs['Normal'].links else None
        if nprev: L.new(nprev, bp.inputs['Normal'])
        L.new(bp.outputs['Normal'], bs.inputs['Normal'])
    if glow:
        g = N.new('ShaderNodeGroup'); g.node_tree = GLOW
        mm = N.new('ShaderNodeMath'); mm.operation = 'MULTIPLY'; L.new(im.outputs['Color'], mm.inputs[0]); L.new(g.outputs[0], mm.inputs[1])
        mm2 = N.new('ShaderNodeMath'); mm2.operation = 'MULTIPLY'; L.new(mm.outputs[0], mm2.inputs[0]); mm2.inputs[1].default_value = glow[1]
        bs.inputs['Emission Color'].default_value = (*glow[0], 1); L.new(mm2.outputs[0], bs.inputs['Emission Strength'])
    MATS[name] = m
    return m

M_PLASTER = pbr('plaster', 'white_rough_plaster', 2.2, tint=(0.8, 0.75, 0.65), sat=0.4, val=0.95, rough=1.0, nstr=0.5, flatten=0.62)
M_OAK = pbr('oak', 'rough_wood', 1.4, tint=(0.62, 0.45, 0.32), sat=0.8, val=0.9, nstr=1.2)
M_OAK_DK = pbr('oak_dark', 'rough_wood', 1.4, tint=(0.3, 0.22, 0.17), sat=0.8, nstr=1.2)
M_PLANK_V = pbr('planks_v', 'brown_planks_05', 1.6, tint=(0.62, 0.48, 0.36), sat=0.7, rot=90, nstr=1.0)
M_PLANK_H = pbr('planks_h', 'brown_planks_05', 1.6, tint=(0.55, 0.42, 0.32), sat=0.7, nstr=1.0)
M_STONE = pbr('stone', 'rustic_stone_wall', 2.5, tint=(0.82, 0.8, 0.76), sat=0.55, nstr=1.0)
M_SLATE = pbr('slate', 'roof_slates_02', 2.0, tint=(0.62, 0.64, 0.68), sat=0.5, nstr=1.2)
M_CLAY = pbr('clay', 'clay_roof_tiles_02', 2.2, tint=(0.85, 0.7, 0.62), sat=0.8, nstr=1.2)
M_THATCH = pbr('thatch', 'thatch_roof_angled', 1.6, tint=(1.55, 1.12, 0.6), sat=1.6, val=1.25, nstr=1.0)
M_SHINGLE = pbr('shingle', 'roof_tiles_14', 2.0, tint=(0.75, 0.68, 0.6), sat=0.6, nstr=1.2)
M_IRON = pbr('iron', 'rusty_metal_02', 1.0, tint=(0.11, 0.1, 0.095), sat=0.4, rough=0.75, metal=0.7, nstr=0.6)
M_BRASS = flat('brass', (0.72, 0.5, 0.22), 0.32, 1.0)
M_GLASS = flat('glass', (0.02, 0.024, 0.03), 0.12)
M_LAMP = flat('lamp_glass', (0.9, 0.6, 0.3), 0.3, emit=(1.0, 0.58, 0.22), estr=12.0)
M_COAL = flat('coal', (0.04, 0.03, 0.03), 0.9, emit=(1.0, 0.32, 0.06), estr=14.0)
M_PAPER = flat('paper', (0.82, 0.77, 0.64), 0.8)
def cloth(name, col):
    return pbr(name, 'fabric_pattern_07', 0.6, tint=col, rough=0.9, nstr=0.6)
M_RED = cloth('cloth_red', (0.5, 0.045, 0.05)); M_TEAL = cloth('cloth_teal', (0.06, 0.3, 0.29))
M_OCHRE = cloth('cloth_ochre', (0.58, 0.38, 0.12)); M_GREEN = cloth('cloth_green', (0.16, 0.26, 0.13))
M_CORD = flat('cord', (0.45, 0.38, 0.28), 0.9)
M_WOVEN = masked('woven', M_RED, 'cloth.png', (0.5, 0.5), (0.8, 0.74, 0.6), ext='REPEAT')
M_PAGE = masked('page', M_PAPER, 'page.png', (0.3, 0.42), (0.05, 0.045, 0.04), off=(0, -0.21))
M_MAP = masked('map', M_PAPER, 'map.png', (1.3, 0.93), (0.25, 0.14, 0.06))
M_SIGN_BASE = pbr('sign_board', 'brown_planks_05', 1.2, tint=(0.16, 0.12, 0.1), sat=0.6, nstr=0.8)
M_TOLET = masked('tolet', pbr('tolet_board', 'brown_planks_05', 1.2, tint=(0.95, 0.88, 0.74), sat=0.3, val=1.2), 'tolet.png', (1.3, 0.54), (0.04, 0.03, 0.03))
M_CLOCK = masked('clock_face', flat('clock_paint', (0.78, 0.74, 0.64), 0.7), 'clock.png', (1.4, 1.4), (0.03, 0.03, 0.03), bump=0.004)
def sign_mat(pid):
    return masked('sign_' + pid, M_SIGN_BASE, 'sign_%s.png' % pid, (1.2, 0.8), (0.86, 0.6, 0.22), off=(0, -0.48),
                  ink_rough=0.35, ink_metal=1.0, bump=0.006, glow=((1.0, 0.7, 0.25), 6.0))
M_SEAL = masked('seal', flat('seal_bronze', (0.42, 0.28, 0.14), 0.45, 0.9), 'seal.png', (0.5, 0.5), (0.85, 0.62, 0.28), ink_rough=0.3, bump=0.006,
                glow=((1.0, 0.7, 0.25), 3.0))

# ------------------------------------------------------------------ parts
KEYS = {}
def part(hall, key, mk, mat, M, along=0, bevel=0.02, hi_fn=None, smooth=False, uvs=1.0, anim='', parent=None):
    """Place one part in a hall. `key` names the module: the first call builds
    its low mesh with mk() and its high copy; later calls with the same key
    reuse both (same atlas region)."""
    if key not in KEYS:
        lo = mk(); lo.name = 'lo_' + key
        hi = make_high(lo, mat, along, bevel, hi_fn, smooth)
        KEYS[key] = (lo, hi)
    lo, hi = KEYS[key]
    objs = []
    for role, me, c in (('low', lo, C_LO), ('high', hi, C_HI)):
        o = bpy.data.objects.new('%s|%s|%s' % (hall['name'], key, role[0]), me); c.objects.link(o)
        o.parent = parent[role == 'high'] if parent else hall['empty']
        o.matrix_basis = M
        o['role'] = role; o['hall'] = hall['name']; o['key'] = key; o['anim'] = anim; o['uvs'] = uvs
        objs.append(o)
    return objs     # [low, high]

def pivot(hall, name, M):
    """an animated node: an empty pair (low and high trees) that parts hang off"""
    out = []
    for role, c in (('low', C_LO), ('high', C_HI)):
        e = bpy.data.objects.new('%s|%s|%s' % (hall['name'], name, role[0]), None); c.objects.link(e)
        e.parent = hall['empty'] if role == 'low' else hall['empty']; e.matrix_basis = M
        e['role'] = role + '_pivot'; e['hall'] = hall['name']; e['anim'] = name
        e.empty_display_size = 0.3
        out.append(e)
    return out

def beam(hall, key, p, q, w=0.2, t=0.2, n=(0, -1, 0), mat=None, bevel=0.022, anim='', parent=None):
    """a squared timber from p to q (hall local); w across, t deep (along n)"""
    M, L = beam_m(p, q, n)
    k = 'beam_%s_%.2f_%.2f_%.2f' % (key, L, w, t)
    mk = lambda: boxes(k, [((-L / 2, -t / 2, -w / 2), (L / 2, t / 2, w / 2))])
    return part(hall, k, mk, mat or M_OAK, M, along=0, bevel=bevel, anim=anim, parent=parent)

# ------------------------------------------------------------------ walls
class Wall:
    """a wall plane: outer face through O, X to the right seen from outside, Y up, N out"""
    def __init__(s, O, X, N):
        s.O = Vector(O); s.X = Vector(X); s.N = Vector(N); s.Y = s.N.cross(s.X).normalized()
        assert abs(s.X.cross(s.Y).dot(s.N) - 1) < 1e-6
    def p(s, u, v, d=0.0): return s.O + s.X * u + s.Y * v + s.N * d
    def M(s, u=0, v=0, d=0): return frame(s.p(u, v, d), s.X, s.Y)

def split_panels(u0, u1, v0, v1, holes):
    """rectangle minus rectangular holes -> list of rects (columns at hole edges)"""
    us = sorted(set([u0, u1] + [h[0] for h in holes] + [h[1] for h in holes]))
    us = [u for u in us if u0 <= u <= u1]
    out = []
    for a, b in zip(us, us[1:]):
        if b - a < 1e-4: continue
        cuts = sorted([(h[2], h[3]) for h in holes if h[0] < b - 1e-4 and h[1] > a + 1e-4])
        v = v0
        for c0, c1 in cuts:
            if c0 > v + 1e-4: out.append((a, b, v, c0))
            v = max(v, c1)
        if v1 > v + 1e-4: out.append((a, b, v, v1))
    return out

def plaster(hall, key, W, rects, inner=True, mat=None):
    """plaster infill set 0.04 behind the beam faces, 0.14 thick"""
    def mk():
        V, F = [], []
        for (a, b, c, d) in rects:
            v, f = box_vf((a, c, -0.18), (b, d, -0.04), () if inner else ('-z',))
            o = len(V); V += v; F += [tuple(i + o for i in ff) for ff in f]
        return mesh('pl', V, F)
    return part(hall, key, mk, mat or M_PLASTER, W.M(), along=1, bevel=0.0)

def wall_beam(hall, key, W, a, b, w=0.2, t=0.2, mat=None, d=-0.1):
    lo, hi = beam(hall, key, W.p(a[0], a[1], d), W.p(b[0], b[1], d), w, t, W.N, mat)
    j = Matrix.Rotation(math.radians(rnd.uniform(-0.6, 0.6)), 4, 'Y') @ Matrix.Translation((0, rnd.uniform(-0.008, 0.008), 0))
    lo.matrix_basis = lo.matrix_basis @ j; hi.matrix_basis = lo.matrix_basis.copy()
    return lo, hi

def window(hall, key, W, u0, u1, v0, v1, bars=True):
    """glazed casement: dark glass set back, a mullion and transom, sill"""
    def mk():
        sp = [((u0, v0, -0.16), (u1, v1, -0.15))]
        um = (u0 + u1) / 2; vm = v0 + (v1 - v0) * 0.62
        if bars:
            sp += [((um - 0.035, v0, -0.15), (um + 0.035, v1, -0.06)), ((u0, vm - 0.03, -0.15), (u1, vm + 0.03, -0.07))]
            for i in range(1, 4):   # leading
                vv = v0 + (v1 - v0) * i / 4
                if abs(vv - vm) > 0.08: sp.append(((u0, vv - 0.008, -0.15), (u1, vv + 0.008, -0.14)))
        sp.append(((u0 - 0.06, v0 - 0.08, -0.12), (u1 + 0.06, v0, 0.05)))      # sill
        me = boxes('win', sp)
        return me
    me_key = 'win_%s_%.2f_%.2f' % (key, u1 - u0, v1 - v0)
    W2 = Wall(W.O, W.X, W.N)
    return part(hall, me_key, lambda: boxes_win(u1 - u0, v1 - v0, bars), M_OAK_DK, W.M(u0, v0), along=0, bevel=0.01)
def boxes_win(w, h, bars):
    sp = [((0, 0, -0.17), (w, h, -0.15))]
    um = w / 2; vm = h * 0.62
    if bars:
        sp += [((um - 0.035, 0, -0.15), (um + 0.035, h, -0.06)), ((0, vm - 0.03, -0.15), (w, vm + 0.03, -0.07))]
        for i in (1, 3):
            vv = h * i / 4
            sp.append(((0, vv - 0.01, -0.15), (w, vv + 0.01, -0.13)))
        for i in (1, 3):
            uu = w * i / 4
            sp.append(((uu - 0.01, 0, -0.15), (uu + 0.01, h, -0.13)))
    sp.append(((-0.06, -0.08, -0.13), (w + 0.06, 0, 0.06)))
    return boxes('win', sp)

# ------------------------------------------------------------------ the hall shell
GF0, GF1 = 0.62, 3.05          # ground floor: sill plate top, girt bottom
UF0, UF1 = 3.42, 5.70          # upper floor: bressumer top, wall plate top
YF, YU = -4.0, -4.6            # ground and (jettied) upper front faces
YB = 4.0
DOOR = (-2.72, -1.52, GF0, 2.42)
SHOP = (-1.3, 2.72, 1.12, 2.52)   # the shop window (two bays split at x = 0.7)

def shell(h, framing):
    """ground floor, jetty and upper floor walls; `framing` F1/F2/F3 sets the
    upper floor pattern (its own module key)"""
    # stone plinth (buried 0.6 m so the halls sit on uneven ground)
    part(h, 'plinth', lambda: boxes('pl', [((-3.12, -4.12, -0.6), (3.12, 4.12, GF0 - 0.2))]), M_STONE, Matrix(), bevel=0.0, hi_fn=stone_hi(0.05))
    part(h, 'floor', lambda: boxes('fl', [((-2.85, -3.85, GF0 - 0.2), (2.85, -1.0, GF0 - 0.02), ('-z',))]), M_PLANK_H, Matrix(), along=0, bevel=0.0)
    # sole plates
    for i, (p, q, n) in enumerate((((-3, YF + 0.1, GF0 - 0.1), (3, YF + 0.1, GF0 - 0.1), (0, -1, 0)), ((-2.9, YF, GF0 - 0.1), (-2.9, YB, GF0 - 0.1), (-1, 0, 0)),
                                   ((2.9, YF, GF0 - 0.1), (2.9, YB, GF0 - 0.1), (1, 0, 0)), ((-3, YB - 0.1, GF0 - 0.1), (3, YB - 0.1, GF0 - 0.1), (0, 1, 0)))):
        beam(h, 'sole%d' % i, p, q, 0.22, 0.22, n)
    # --- ground floor front
    Wf = Wall((0, YF, 0), (1, 0, 0), (0, -1, 0))
    holes = [(DOOR[0], DOOR[1], DOOR[2], DOOR[3]), (SHOP[0], SHOP[1], SHOP[2], SHOP[3])]
    posts = [-2.9, -1.42, 0.7, 2.9]
    rects = split_panels(-3, 3, GF0, GF1, holes)
    plaster(h, 'gf_front', Wf, rects)
    for i, u in enumerate(posts):
        wall_beam(h, 'gfpost', Wf, (u, GF0), (u, GF1), 0.2 if i in (0, 3) else 0.18)
    wall_beam(h, 'doorhead', Wf, (-2.8, DOOR[3] + 0.08), (-1.5, DOOR[3] + 0.08), 0.16)
    wall_beam(h, 'shophead', Wf, (-1.5, SHOP[3] + 0.08), (2.8, SHOP[3] + 0.08), 0.16)
    wall_beam(h, 'shopsill', Wf, (-1.5, SHOP[2] - 0.08), (2.8, SHOP[2] - 0.08), 0.16, 0.26)
    wall_beam(h, 'girt', Wf, (-3.0, GF1 + 0.1), (3.0, GF1 + 0.1), 0.2, 0.22)
    # jetty: joist ends carrying the upper floor 0.6 m out
    for i in range(14):
        x = -2.86 + i * 0.44
        beam(h, 'joist', (x, YF + 0.2, GF1 + 0.27), (x, YU - 0.02, GF1 + 0.27), 0.14, 0.14, (-1, 0, 0))
    # curved jetty brackets at the corner posts, as straight braces
    for sx in (-1, 1):
        beam(h, 'jbrace', (sx * 2.9, YF - 0.1, 2.35), (sx * 2.9, YU + 0.12, GF1 + 0.2), 0.14, 0.14, (sx, 0, 0))
    # --- ground floor sides and back (posts, rail, braces)
    for side, sx in (('L', -1), ('R', 1)):
        Ws = Wall((sx * 3.0, 0, 0), (0, sx, 0), (sx, 0, 0))     # u = sx * y
        u_front, u_back, u_mid = sx * YF, sx * YB, sx * -1.0
        lo_u, hi_u = min(u_front, u_back), max(u_front, u_back)
        dirb = 1 if u_back > u_front else -1
        plaster(h, 'gf_side_f_' + side, Ws, [(min(u_front, u_mid), max(u_front, u_mid), GF0, GF1)], inner=True)
        plaster(h, 'gf_side_b_' + side, Ws, [(min(u_mid, u_back), max(u_mid, u_back), GF0, GF1)], inner=False)
        for u in (u_mid, sx * 1.6):
            wall_beam(h, 'sidepost', Ws, (u, GF0), (u, GF1))
        wall_beam(h, 'siderail', Ws, (lo_u, 1.75), (hi_u, 1.75), 0.16)
        wall_beam(h, 'sidegirt', Ws, (lo_u, GF1 + 0.1), (hi_u, GF1 + 0.1), 0.2, 0.22)
        wall_beam(h, 'sidebrace', Ws, (u_front + 0.2 * dirb, GF0), (u_front + 1.3 * dirb, 1.67), 0.15)
    Wb = Wall((0, YB, 0), (-1, 0, 0), (0, 1, 0))
    plaster(h, 'gf_back', Wb, [(-3, 3, GF0, GF1)], inner=False)
    for u in (-1.0, 1.0):
        wall_beam(h, 'backpost', Wb, (u, GF0), (u, GF1))
    wall_beam(h, 'backgirt', Wb, (-3, GF1 + 0.1), (3, GF1 + 0.1), 0.2, 0.22)
    # interior: partition at y = -1 and the ceiling (only seen through the shop window)
    part(h, 'partition', lambda: boxes('pt', [((-2.82, -1.05, GF0 - 0.02), (2.82, -0.95, GF1 + 0.2), ('+y',))]), M_PLANK_V, Matrix(), along=2, bevel=0.0)
    part(h, 'ceiling', lambda: boxes('cl', [((-2.82, -3.85, GF1 + 0.12), (2.82, -0.95, GF1 + 0.2), ('+z',))]), M_PLANK_H, Matrix(), along=1, bevel=0.0)
    for i in range(5):
        beam(h, 'ceiljoist', (-2.8 + i * 1.4, -3.8, GF1 + 0.04), (-2.8 + i * 1.4, -1.0, GF1 + 0.04), 0.14, 0.14, (1, 0, 0), M_OAK_DK)
    # front door: boarded with strap hinges, a step
    dw, dh = DOOR[1] - DOOR[0], DOOR[3] - DOOR[2]
    part(h, 'door', lambda: boxes('dr', [((0, -0.04, 0), (dw, 0.05, dh))]), M_PLANK_V, Matrix.Translation((DOOR[0], YF + 0.1, DOOR[2])), along=2, bevel=0.012)
    part(h, 'hinges', lambda: boxes('hg', [((0.04, -0.012, z), (dw * 0.8, 0.0, z + 0.05)) for z in (0.35, dh - 0.4)] + [((dw - 0.18, -0.03, dh * 0.5), (dw - 0.12, 0.0, dh * 0.5 + 0.14))]),
         M_IRON, Matrix.Translation((DOOR[0], YF + 0.06, DOOR[2])), bevel=0.004)
    part(h, 'step', lambda: boxes('st', [((-0.75, -0.3, -0.3), (0.75, 0.3, 0.2))]), M_STONE, Matrix.Translation(((DOOR[0] + DOOR[1]) / 2, YF - 0.3, 0.0)), bevel=0.0, hi_fn=stone_hi(0.03, 0.03))
    # --- upper floor (jettied front, sides run back to YB)
    Wu = Wall((0, YU, 0), (1, 0, 0), (0, -1, 0))
    wins = [(-2.25, -0.95, 3.95, 5.15), (0.95, 2.25, 3.95, 5.15)]
    beam(h, 'bressumer', (-3.05, YU + 0.1, UF0 - 0.12), (3.05, YU + 0.1, UF0 - 0.12), 0.24, 0.22)
    beam(h, 'wallplate', (-3.05, YU + 0.1, UF1 - 0.1), (3.05, YU + 0.1, UF1 - 0.1), 0.2, 0.22)
    upper_front(h, framing, Wu, wins)
    for i, (a, b, c, d) in enumerate(wins):
        part(h, 'upwin', lambda: boxes_win(b - a, d - c, True), M_OAK_DK, Wu.M(a, c), along=0, bevel=0.01)
    for side, sx in (('L', -1), ('R', 1)):
        Ws = Wall((sx * 3.0, 0, 0), (0, sx, 0), (sx, 0, 0))
        u_front, u_back = sx * YU, sx * YB
        lo_u, hi_u = min(u_front, u_back), max(u_front, u_back)
        plaster(h, 'uf_side_' + side + framing, Ws, [(lo_u, hi_u, UF0, UF1 - 0.2)], inner=False)
        for u in (u_front + (0.1 if u_front < u_back else -0.1), sx * -1.0, sx * 1.8, u_back + (-0.1 if u_front < u_back else 0.1)):
            wall_beam(h, 'ufsidepost', Ws, (u, UF0), (u, UF1 - 0.2))
        wall_beam(h, 'ufsiderail', Ws, (lo_u, 4.55), (hi_u, 4.55), 0.15)
        wall_beam(h, 'ufsideplate', Ws, (lo_u, UF1 - 0.1), (hi_u, UF1 - 0.1), 0.2, 0.22)
        wall_beam(h, 'ufsidesill', Ws, (lo_u, UF0 - 0.1), (hi_u, UF0 - 0.1), 0.2, 0.22)
        # framing-specific side braces
        a = sx * -1.0; b = sx * 1.8
        if framing == 'F2':
            wall_beam(h, 'ufbrace' + framing, Ws, (a, UF0), (b, UF1 - 0.2), 0.14)
            wall_beam(h, 'ufbrace' + framing, Ws, (a, UF1 - 0.2), (b, UF0), 0.14)
        elif framing == 'F3':
            m = (a + b) / 2
            wall_beam(h, 'ufbrace' + framing, Ws, (a, 4.55), (m, UF1 - 0.2), 0.13)
            wall_beam(h, 'ufbrace' + framing, Ws, (b, 4.55), (m, UF1 - 0.2), 0.13)
            wall_beam(h, 'ufbrace' + framing, Ws, (a, 4.55), (m, UF0), 0.13)
            wall_beam(h, 'ufbrace' + framing, Ws, (b, 4.55), (m, UF0), 0.13)
        else:
            for k in range(1, 4):
                u = a + (b - a) * k / 4
                wall_beam(h, 'ufstud' + framing, Ws, (u, UF0), (u, UF1 - 0.2), 0.12)
    Wub = Wall((0, YB, 0), (-1, 0, 0), (0, 1, 0))
    plaster(h, 'uf_back', Wub, [(-3, 3, UF0, UF1 - 0.2)], inner=False)
    for u in (-2.9, -1.0, 1.0, 2.9):
        wall_beam(h, 'ufbackpost', Wub, (u, UF0), (u, UF1 - 0.2))
    wall_beam(h, 'ufbackplate', Wub, (-3, UF1 - 0.1), (3, UF1 - 0.1), 0.2, 0.22)
    part(h, 'upwin_back', lambda: boxes_win(1.0, 1.0, True), M_OAK_DK, Wub.M(-0.5, 4.1), along=0, bevel=0.01)
    # the floor of the jetty overhang (underside boards)
    part(h, 'jettysoffit', lambda: boxes('js', [((-3.0, YU, GF1 + 0.32), (3.0, YF, GF1 + 0.36), ('+z',))]), M_PLANK_H, Matrix(), along=0, bevel=0.0)

def upper_front(h, framing, Wu, wins):
    holes = [(a, b, c, d) for a, b, c, d in wins]
    rects = split_panels(-3, 3, UF0, UF1 - 0.2, holes)
    plaster(h, 'uf_front' + framing, Wu, rects, inner=False)
    for u in (-2.9, 2.9):
        wall_beam(h, 'ufcorner', Wu, (u, UF0), (u, UF1 - 0.2), 0.22)
    for a, b, c, d in wins:
        for u in (a - 0.08, b + 0.08):
            wall_beam(h, 'ufwinpost', Wu, (u, UF0), (u, UF1 - 0.2), 0.16)
        wall_beam(h, 'ufwinsill', Wu, (a - 0.16, c - 0.07), (b + 0.16, c - 0.07), 0.14)
        wall_beam(h, 'ufwinhead', Wu, (a - 0.16, d + 0.07), (b + 0.16, d + 0.07), 0.14)
    cL, cR = -0.79, 0.79       # the centre panel between the windows
    if framing == 'F1':        # close studding
        for u in (-0.4, 0.0, 0.4):
            wall_beam(h, 'ufstudF1', Wu, (u, UF0), (u, UF1 - 0.2), 0.13)
        for sx in (-1, 1):
            wall_beam(h, 'ufstudF1', Wu, (sx * 2.58, UF0), (sx * 2.58, UF1 - 0.2), 0.13)
        wall_beam(h, 'ufrailF1', Wu, (-0.8, 4.55), (0.8, 4.55), 0.12)
    elif framing == 'F2':      # St Andrew's crosses
        wall_beam(h, 'ufxF2', Wu, (cL, UF0), (cR, UF1 - 0.2), 0.14)
        wall_beam(h, 'ufxF2', Wu, (cL, UF1 - 0.2), (cR, UF0), 0.14)
        for sx in (-1, 1):
            wall_beam(h, 'ufdF2', Wu, (sx * 2.8, UF0), (sx * 2.38, UF1 - 0.2), 0.13)
    else:                      # F3: a lozenge with a mid rail
        m = (UF0 + UF1 - 0.2) / 2
        for (a, b) in (((0, UF0), (cR, m)), ((cR, m), (0, UF1 - 0.2)), ((0, UF1 - 0.2), (cL, m)), ((cL, m), (0, UF0))):
            wall_beam(h, 'ufzF3', Wu, a, b, 0.13)
        wall_beam(h, 'ufrailF3', Wu, (cL, m), (cR, m), 0.12)
        for sx in (-1, 1):
            wall_beam(h, 'ufvF3', Wu, (sx * 2.79, m), (sx * 2.42, UF1 - 0.2), 0.12)
            wall_beam(h, 'ufvF3', Wu, (sx * 2.79, m), (sx * 2.42, UF0), 0.12)

# ------------------------------------------------------------------ roofs
def roof_plane(h, key, mat, O, X, Y, poly, t, bevel=0.03, hi_fn=None):
    M = frame(O, X, Y)
    return part(h, key, lambda: slab(key, poly, t), mat, M, along=1, bevel=bevel, hi_fn=hi_fn)

def gable_wall(h, key, W, poly, beams_uv, inner=False):
    """a plaster gable (polygon in wall u,v) with its timbers"""
    def mk():
        me = slab('gw', poly, 0.14, back=inner)
        me.transform(Matrix.Translation((0, 0, -0.04)))
        return me
    part(h, key + '_pl', mk, M_PLASTER, W.M(), along=1, bevel=0.0)
    for a, b, w in beams_uv:
        wall_beam(h, key + '_b', W, a, b, w)

def roof(h, kind, mat, mname):
    t = 0.16
    if kind in ('R1', 'R4'):
        ez, rz, ex = (5.55, 8.3, 3.38) if kind == 'R1' else (5.5, 9.5, 3.38)
        y0, y1 = (-4.98, 4.36) if kind == 'R1' else (-5.2, 4.36)
        run, rise = ex, rz - ez; L = math.hypot(run, rise) + 0.06
        up = Vector((run, 0, rise)).normalized()
        roof_plane(h, '%s_%s_L' % (kind, mname), mat, (-ex, y1, ez), (0, -1, 0), up, [(0, 0), (y1 - y0, 0), (y1 - y0, L), (0, L)], t)
        roof_plane(h, '%s_%s_R' % (kind, mname), mat, (ex, y0, ez), (0, 1, 0), Vector((-run, 0, rise)), [(0, 0), (y1 - y0, 0), (y1 - y0, L), (0, L)], t)
        # ridge cap
        part(h, '%s_ridge' % kind, lambda: boxes('rc', [((-0.17, y0 - 0.02, -0.08), (0.17, y1 + 0.02, 0.1))]), M_IRON if mname == 'slate' else M_OAK_DK,
             Matrix.Translation((0, 0, rz + 0.06)), along=1, bevel=0.03)
        # gables
        yg = YU if kind == 'R1' else YU - 0.25
        top = rz - 0.32
        Wg = Wall((0, yg, 0), (1, 0, 0), (0, -1, 0))
        base = UF1 if kind == 'R1' else UF1 + 0.25
        if kind == 'R4':
            beam(h, 'R4_gbress', (-3.05, yg + 0.1, UF1 + 0.12), (3.05, yg + 0.1, UF1 + 0.12), 0.24, 0.22)
            for sx in (-1, 1):
                beam(h, 'R4_gbracket', (sx * 2.9, YU - 0.05, UF1 - 0.45), (sx * 2.9, yg + 0.12, UF1), 0.13, 0.13, (sx, 0, 0))
            part(h, 'R4_gsoffit', lambda: boxes('gs', [((-3.0, yg, UF1 - 0.02), (3.0, YU, UF1 + 0.02), ('+z',))]), M_PLANK_H, Matrix(), bevel=0.0)
        hw = 3.0
        cz = base + (top - base) * 0.45; cx = hw * (top - cz) / (top - base)
        bms = [((0, base), (0, top - 0.05), 0.16), ((-cx, cz), (cx, cz), 0.15),
               ((-hw * 0.55, base), (-0.12, cz - 0.08), 0.13), ((hw * 0.55, base), (0.12, cz - 0.08), 0.13)]
        gable_wall(h, '%s_gableF' % kind, Wg, [(-hw, base), (hw, base), (0, top)], bms)
        Wgb = Wall((0, YB, 0), (-1, 0, 0), (0, 1, 0))
        gable_wall(h, '%s_gableB' % kind, Wgb, [(-hw, UF1), (hw, UF1), (0, top)], [((0, UF1), (0, top - 0.05), 0.16), ((-cx, cz), (cx, cz), 0.15)])
        # bargeboards along the front verge
        for sx in (-1, 1):
            beam(h, '%s_barge' % kind, (sx * (ex + 0.02), y0 - 0.02, ez - 0.12), (0, y0 - 0.02, rz - 0.05), 0.3, 0.06, (0, -1, 0), M_OAK_DK)
        return {'ridge': rz, 'chimney': (0.0, 2.6)}
    if kind == 'R2':
        ez, rz, yr = 5.55, 8.6, -0.3
        y0, y1, ex = -4.98, 4.36, 3.38
        Lf = math.hypot(yr - y0, rz - ez) + 0.06; Lb = math.hypot(y1 - yr, rz - ez) + 0.06
        roof_plane(h, 'R2_%s_F' % mname, mat, (-ex, y0, ez), (1, 0, 0), Vector((0, yr - y0, rz - ez)), [(0, 0), (2 * ex, 0), (2 * ex, Lf), (0, Lf)], t)
        roof_plane(h, 'R2_%s_B' % mname, mat, (ex, y1, ez), (-1, 0, 0), Vector((0, yr - y1, rz - ez)), [(0, 0), (2 * ex, 0), (2 * ex, Lb), (0, Lb)], t)
        part(h, 'R2_ridge', lambda: boxes('rc', [((-ex - 0.02, -0.17, -0.08), (ex + 0.02, 0.17, 0.1))]), M_IRON if mname == 'slate' else M_OAK_DK,
             Matrix.Translation((0, yr, rz + 0.06)), along=0, bevel=0.03)
        for side, sx in (('L', -1), ('R', 1)):
            Ws = Wall((sx * 3.0, 0, 0), (0, sx, 0), (sx, 0, 0))
            top = rz - 0.3
            pts = [(sx * YU, UF1), (sx * YB, UF1), (sx * yr, top)]
            bm = [((sx * yr, UF1), (sx * yr, top - 0.05), 0.16), ((sx * (yr - 1.75), UF1 + 0.95), (sx * (yr + 1.75), UF1 + 0.95), 0.14)]
            gable_wall(h, 'R2_gable' + side, Ws, pts, bm)
            # verge boards
            beam(h, 'R2_barge', (sx * (ex + 0.02), y0, ez - 0.1), (sx * (ex + 0.02), yr, rz - 0.06), 0.3, 0.06, (sx, 0, 0), M_OAK_DK)
            beam(h, 'R2_bargeb', (sx * (ex + 0.02), y1, ez - 0.1), (sx * (ex + 0.02), yr, rz - 0.06), 0.3, 0.06, (sx, 0, 0), M_OAK_DK)
        return {'ridge': rz, 'chimney': (1.7, yr)}
    if kind == 'R3':
        ez, rz, ex = 5.42, 8.5, 3.5
        y0, y1 = -5.05, 4.45; hz = 7.25; hrun = 1.45
        run, rise = ex, rz - ez; L = math.hypot(run, rise)
        s1 = (hz - ez) / rise * L
        Ly = y1 - y0
        poly = [(0, 0), (Ly, 0), (Ly, s1), (Ly - hrun, L), (hrun, L), (0, s1)]
        tt = 0.38
        roof_plane(h, 'R3_L', mat, (-ex, y1, ez), (0, -1, 0), Vector((run, 0, rise)), poly, tt, bevel=0.12, hi_fn=thatch_hi)
        roof_plane(h, 'R3_R', mat, (ex, y0, ez), (0, 1, 0), Vector((-run, 0, rise)), poly, tt, bevel=0.12, hi_fn=thatch_hi)
        x1 = ex * (rz - hz) / rise
        Lh = math.hypot(hrun, rz - hz)
        roof_plane(h, 'R3_HF', mat, (-x1, y0, hz), (1, 0, 0), Vector((0, hrun, rz - hz)), [(0, 0), (2 * x1, 0), (x1, Lh)], tt, bevel=0.1, hi_fn=thatch_hi)
        roof_plane(h, 'R3_HB', mat, (x1, y1, hz), (-1, 0, 0), Vector((0, -hrun, rz - hz)), [(0, 0), (2 * x1, 0), (x1, Lh)], tt, bevel=0.1, hi_fn=thatch_hi)
        # ridge roll
        Mr = frame((0, (y0 + hrun + y1 - hrun) / 2, rz - 0.04), (0, 0, 1), (1, 0, 0))
        part(h, 'R3_roll', lambda: cyl('roll', 0.22, Ly - 2 * hrun + 0.3, 10, z0=-(Ly - 2 * hrun + 0.3) / 2), mat, frame((0, (y0 + y1) / 2, rz - 0.02), (1, 0, 0), (0, 0, 1)) @ Matrix.Rotation(math.radians(90), 4, 'X'),
             along=2, bevel=0.0, hi_fn=thatch_hi, smooth=True)
        for nm, yg, W in (('F', YU, Wall((0, YU, 0), (1, 0, 0), (0, -1, 0))), ('B', YB, Wall((0, YB, 0), (-1, 0, 0), (0, 1, 0)))):
            xa = 1.25
            gable_wall(h, 'R3_gable' + nm, W, [(-3.0, UF1), (3.0, UF1), (xa, hz - 0.05), (-xa, hz - 0.05)],
                       [((0, UF1), (0, hz - 0.1), 0.15), ((-xa, hz - 0.12), (xa, hz - 0.12), 0.15)])
        return {'ridge': rz, 'chimney': (0.0, 0.9)}

def chimney(h, key, x, y, z0, z1, w=0.85, d=0.65):
    part(h, key, lambda: boxes('ch', [((-w / 2, -d / 2, 0), (w / 2, d / 2, z1 - z0)), ((-w / 2 - 0.07, -d / 2 - 0.07, z1 - z0 - 0.25), (w / 2 + 0.07, d / 2 + 0.07, z1 - z0 - 0.1))]),
         M_STONE, Matrix.Translation((x, y, z0)), bevel=0.0, hi_fn=stone_hi(0.035, 0.035))
    part(h, key + '_pots', lambda: cyl('pot', 0.13, 0.4, 10, r2=0.1), M_CLAY, Matrix.Translation((x, y, z1 - 0.1)), bevel=0.0, smooth=True)

# ------------------------------------------------------------------ shop dressing shared by every hall
def lantern(h, at, key='lantern'):
    x, y, z = at
    part(h, key + '_arm', lambda: boxes('la', [((-0.014, -0.42, -0.014), (0.014, 0.0, 0.014)), ((-0.01, -0.42, -0.14), (0.01, -0.4, 0.0)),
                                                ((-0.06, -0.03, -0.25), (0.06, 0.0, 0.1))]), M_IRON, Matrix.Translation((x, YF - 0.0, z)), bevel=0.0)
    def mk():
        sp = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                sp.append(((sx * 0.11 - 0.012, sy * 0.11 - 0.012, 0), (sx * 0.11 + 0.012, sy * 0.11 + 0.012, 0.34)))
        sp += [((-0.13, -0.13, -0.03), (0.13, 0.13, 0.02)), ((-0.14, -0.14, 0.34), (0.14, 0.14, 0.38)), ((-0.06, -0.06, 0.38), (0.06, 0.06, 0.48))]
        return boxes('lan', sp)
    part(h, key + '_cage', mk, M_IRON, Matrix.Translation((x, YF - 0.41, z - 0.62)), bevel=0.006)
    part(h, key + '_glass', lambda: boxes('lg', [((-0.1, -0.1, 0.02), (0.1, 0.1, 0.33))]), M_LAMP, Matrix.Translation((x, YF - 0.41, z - 0.62)), bevel=0.0)
    return Vector((x, YF - 0.41, z - 0.44))

def hanging_sign(h, pid):
    """an iron bracket off the left corner post and a board hanging from it,
    perpendicular to the street. The board is its own node (pivot on the bar)
    so the site can flip it."""
    x, z = -3.1, 3.0
    part(h, 'sbracket', lambda: boxes('sb', [((-0.025, -1.55, -0.025), (0.025, 0.1, 0.025)), ((-0.03, 0.02, -0.65), (0.03, 0.1, 0.05))]),
         M_IRON, Matrix.Translation((x, YF, z)), bevel=0.006)
    beam(h, 'sstay', (x, YF + 0.02, z - 0.6), (x, YF - 1.1, z - 0.03), 0.035, 0.035, (1, 0, 0), M_IRON, bevel=0.0)
    # pivot: on the bar, board centre 0.86 m out from the wall
    piv = pivot(h, 'sign', Matrix.Translation((x, YF - 0.88, z - 0.06)))
    mat = sign_mat(pid) if pid != 'blank' else MATS.get('sign_blank') or sign_mat('blank')
    def mk():
        sp = [((-0.03, -0.6, -0.88), (0.03, 0.6, -0.08))]                      # board (0.8 high, 1.2 wide)
        sp += [((-0.04, -0.62, -0.13), (0.04, 0.62, -0.06))]                   # top rail
        return boxes('sg', sp)
    part(h, 'signboard_' + pid, mk, mat, Matrix(), along=2, bevel=0.012, uvs=2.5, parent=piv)
    part(h, 'signrings', lambda: boxes('sr', [((-0.01, -0.45, -0.08), (0.01, -0.4, 0.02)), ((-0.01, 0.4, -0.08), (0.01, 0.45, 0.02))]), M_IRON, Matrix(), bevel=0.0, parent=piv)
    return Vector((x, YF - 0.88, z - 0.5))

def seal(h):
    W = Wall((-2.12, YU - 0.02, UF0 - 0.12), (1, 0, 0), (0, -1, 0))
    part(h, 'seal', lambda: bm_mesh('se', lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.25, radius2=0.23, depth=0.05,
                                                                        matrix=Matrix.Rotation(math.radians(90), 4, 'X') @ Matrix.Translation((0, 0, 0.025))), smooth=False),
         M_SEAL, Matrix.Translation(W.O), along=2, bevel=0.008, uvs=2.0)
    return W.O

# ------------------------------------------------------------------ making-loop props, per theme
def props_printer(h):
    """press behind the right window bay, sheets on a line across the shop,
    reams on a bench outside, a hoist beam in the gable"""
    px, py = 1.75, -2.55
    part(h, 'press_frame', lambda: boxes('pf', [((-0.55, -0.08, 0), (-0.4, 0.08, 2.05)), ((0.4, -0.08, 0), (0.55, 0.08, 2.05)), ((-0.6, -0.12, 1.8), (0.6, 0.12, 2.05)),
                                                 ((-0.55, -0.1, 0.95), (0.55, 0.1, 1.1)), ((-0.3, -0.6, 0.75), (0.3, 0.45, 0.85)), ((-0.42, -0.65, 0.0), (-0.32, -0.55, 0.75)),
                                                 ((0.32, -0.65, 0.0), (0.42, -0.55, 0.75))]),
         M_OAK_DK, Matrix.Translation((px, py, GF0)), bevel=0.012)
    piv = pivot(h, 'press_platen', Matrix.Translation((px, py, GF0 + 1.28)))
    part(h, 'press_platen', lambda: join_meshes('pp', [(boxes('p', [((-0.26, -0.22, -0.08), (0.26, 0.22, 0.0))]), Matrix()), (cyl('s', 0.045, 0.6, 10), Matrix()),
                                                         (cyl('b', 0.025, 0.9, 8), Matrix.Translation((0, 0, 0.36)) @ Matrix.Rotation(math.radians(90), 4, 'Y') @ Matrix.Translation((0, 0, -0.45)))]),
         M_OAK, Matrix(), bevel=0.006, parent=piv)
    part(h, 'press_iron', lambda: boxes('pi', [((-0.27, -0.23, -0.1), (0.27, 0.23, -0.08))]), M_IRON, Matrix(), bevel=0.0, parent=piv)
    part(h, 'press_forme', lambda: boxes('fo', [((-0.25, -0.2, 0), (0.25, 0.2, 0.05))]), M_IRON, Matrix.Translation((px, py - 0.05, GF0 + 0.85)), bevel=0.004)
    # type case: a slanted cabinet of little drawers
    part(h, 'typecase', lambda: boxes('tc', [((-0.5, -0.25, 0), (0.5, 0.25, 0.95)), ((-0.55, -0.32, 0.95), (0.55, 0.25, 1.02))]), M_OAK, Matrix.Translation((-0.45, -3.3, GF0)), bevel=0.01)
    part(h, 'typecase_top', lambda: boxes('tt', [((-0.52, -0.3, 0), (0.52, 0.3, 0.06))]), masked('typegrid', M_OAK_DK, 'page.png', (1.0, 0.6), (0.6, 0.5, 0.3)),
         frame((-0.45, -3.3, GF0 + 1.08), (1, 0, 0), (0, 0.94, 0.34)), along=1, bevel=0.005)
    # a line of drying sheets inside the window
    part(h, 'press_line', lambda: boxes('ln', [((-1.3, -0.006, -0.006), (2.65, 0.006, 0.006))]), M_CORD, Matrix.Translation((0, -3.55, 2.38)), bevel=0.0)
    for i, x in enumerate((-1.05, -0.55, 0.0, 0.95, 1.45, 2.05)):
        part(h, 'sheet', lambda: boxes('sh', [((-0.15, -0.004, -0.42), (0.15, 0.004, 0.0))]), M_PAGE, Matrix.Translation((x, -3.56, 2.37)) @ Matrix.Rotation(math.radians(rnd.uniform(-6, 6)), 4, 'Y'),
             along=2, bevel=0.0, uvs=1.6)
    # bench outside with reams of paper
    part(h, 'bench', lambda: boxes('bn', [((-0.8, -0.22, 0.42), (0.8, 0.22, 0.5)), ((-0.72, -0.18, 0), (-0.62, 0.18, 0.42)), ((0.62, -0.18, 0), (0.72, 0.18, 0.42))]),
         M_OAK, Matrix.Translation((1.0, YF - 0.45, 0)), bevel=0.01)
    for i, (x, n) in enumerate(((0.55, 3), (1.05, 2), (1.45, 4))):
        part(h, 'ream%d' % n, lambda n=n: boxes('rm', [((-0.18, -0.13, 0.12 * k), (0.18, 0.13, 0.12 * k + 0.11)) for k in range(n)]), M_PAPER,
             Matrix.Translation((x, YF - 0.45, 0.5)) @ Matrix.Rotation(math.radians(rnd.uniform(-10, 10)), 4, 'Z'), bevel=0.01)
    # hoist beam out of the front gable, a pulley, a rope
    beam(h, 'hoist', (0, YU + 0.3, 7.45), (0, YU - 1.05, 7.45), 0.2, 0.2, (1, 0, 0), M_OAK_DK)
    part(h, 'pulley', lambda: cyl('pu', 0.16, 0.08, 14), M_IRON, Matrix.Translation((0, YU - 0.9, 7.18)) @ Matrix.Rotation(math.radians(90), 4, 'Y') @ Matrix.Translation((0, 0, -0.04)), bevel=0.0, smooth=True)
    part(h, 'rope', lambda: cyl('ro', 0.018, 3.6, 6), M_CORD, Matrix.Translation((0, YU - 0.9 - 0.16, 3.5)), bevel=0.0, smooth=True)
    return Vector((px, py, GF0 + 1.2))

def props_smithy(h):
    """a pentice over the forge yard, a stone forge with live coals, the side
    chimney, an anvil on a stump, a hammer (animated), a quench tub, bellows"""
    # pentice: two posts, a plate, a plank roof from the girt down to 2.45 m
    for x in (-1.25, 2.85):
        beam(h, 'pentpost', (x, YF - 2.4, 0), (x, YF - 2.4, 2.4), 0.18, 0.18, (0, -1, 0))
    beam(h, 'pentplate', (-1.4, YF - 2.4, 2.48), (3.0, YF - 2.4, 2.48), 0.2, 0.2)
    for x in (-1.25, 0.8, 2.85):
        beam(h, 'pentrafter', (x, YF + 0.05, 3.0), (x, YF - 2.7, 2.48), 0.14, 0.12, (1, 0, 0))
    rl = math.hypot(2.85, 0.55)
    roof_plane(h, 'pent_roof', M_PLANK_H, (-1.45, YF - 2.85, 2.58), (1, 0, 0), Vector((0, 2.85, 0.55)), [(0, 0), (4.55, 0), (4.55, rl), (0, rl)], 0.06, bevel=0.01)
    # forge
    fx, fy = 2.0, YF - 1.25
    part(h, 'forge', lambda: boxes('fg', [((-0.6, -0.5, -0.2), (0.6, 0.5, 0.78)), ((-0.5, -0.4, 0.78), (0.5, 0.4, 0.82), ('-z',))]), M_STONE, Matrix.Translation((fx, fy, 0)), bevel=0.0, hi_fn=stone_hi(0.03, 0.03))
    part(h, 'coals', lambda: bm_mesh('co', lambda bm: bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.36, matrix=Matrix.Diagonal((1.15, 0.9, 0.22, 1))), smooth=False),
         M_COAL, Matrix.Translation((fx, fy, 0.82)), bevel=0.0)
    part(h, 'hood', lambda: slab('hd', [(-0.55, 0), (0.55, 0), (0.18, 0.9), (-0.18, 0.9)], 0.04), M_IRON, frame((fx, fy + 0.1, 1.45), (1, 0, 0), (0, 0, 1)), along=1, bevel=0.0)
    part(h, 'flue', lambda: cyl('fl', 0.16, 1.4, 12), M_IRON, Matrix.Translation((fx, fy + 0.1, 2.3)), bevel=0.0, smooth=True)
    # bellows by the forge
    part(h, 'bellows', lambda: slab('bw', [(0, 0), (1.0, 0.18), (1.0, -0.18)][::-1], 0.35), M_OAK_DK, frame((fx - 0.4, fy - 0.6, 0.6), (1, 0, 0), (0, 1, 0)) @ Matrix.Rotation(math.radians(-30), 4, 'Z'), bevel=0.01)
    # anvil on a stump
    ax, ay = 0.45, YF - 1.35
    part(h, 'stump', lambda: cyl('sp', 0.32, 0.55, 12, r2=0.29), M_OAK, Matrix.Translation((ax, ay, -0.05)), along=2, bevel=0.0, smooth=True)
    def anvil():
        V = []; F = []
        def add(me, M=Matrix()):
            me.transform(M); return me
        parts = [(boxes('a1', [((-0.18, -0.12, 0), (0.18, 0.12, 0.08)), ((-0.1, -0.08, 0.08), (0.1, 0.08, 0.24)), ((-0.3, -0.11, 0.24), (0.25, 0.11, 0.36))]), Matrix()),
                 (cyl('horn', 0.1, 0.32, 10, r2=0.01), Matrix.Translation((-0.3, 0, 0.31)) @ Matrix.Rotation(math.radians(-90), 4, 'Y'))]
        return join_meshes('anvil', parts)
    part(h, 'anvil', anvil, M_IRON, Matrix.Translation((ax, ay, 0.5)), bevel=0.01)
    piv = pivot(h, 'hammer', Matrix.Translation((ax + 0.55, ay, 1.05)))
    part(h, 'hammer', lambda: join_meshes('hm', [(cyl('hd', 0.035, 0.55, 8), Matrix.Rotation(math.radians(-90), 4, 'Y')),
                                                  (boxes('hh', [((-0.6, -0.05, -0.05), (-0.42, 0.05, 0.08))]), Matrix())]), M_OAK_DK, Matrix(), bevel=0.004, parent=piv)
    # quench tub, tongs rack
    part(h, 'tub', lambda: cyl('tb', 0.32, 0.6, 14, r2=0.35), M_OAK, Matrix.Translation((-0.55, YF - 0.75, 0)), along=2, bevel=0.0, smooth=True)
    part(h, 'water', lambda: cyl('wt', 0.31, 0.02, 14), M_GLASS, Matrix.Translation((-0.55, YF - 0.75, 0.55)), bevel=0.0)
    for i in range(4):
        part(h, 'tongs', lambda: boxes('tg', [((-0.012, -0.01, 0), (0.012, 0.01, 0.75)), ((0.03, -0.01, 0.05), (0.054, 0.01, 0.75))]), M_IRON,
             Matrix.Translation((-1.0 + i * 0.12, YF - 0.06, 1.05)) @ Matrix.Rotation(math.radians(8 - i * 5), 4, 'Y'), bevel=0.0)
    # the side chimney: a broad stone stack against the right wall
    part(h, 'forge_stack', lambda: boxes('fs', [((0, -0.8, -0.6), (1.1, 0.8, 3.4)), ((0.05, -0.55, 3.4), (0.85, 0.55, 10.4)),
                                                 ((0.0, -0.62, 10.1), (0.9, 0.62, 10.3)), ((0.0, -0.8, 3.15), (1.1, 0.8, 3.4))]),
         M_STONE, Matrix.Translation((3.02, 0.2, 0)), bevel=0.0, hi_fn=stone_hi(0.04))
    return Vector((ax, ay, 0.9))

def props_cartographer(h):
    """green cloth awning on poles over a slanted map table, a globe, a quill"""
    awning(h, M_GREEN, 'green')
    tx, ty = 0.8, YF - 1.05
    part(h, 'maptable', lambda: boxes('mt', [((-0.68, -0.48, 0), (-0.6, -0.4, 0.9)), ((0.6, -0.48, 0), (0.68, -0.4, 0.9)), ((-0.68, 0.4, 0), (-0.6, 0.48, 1.1)),
                                              ((0.6, 0.4, 0), (0.68, 0.48, 1.1)), ((-0.7, -0.5, 0.35), (0.7, 0.5, 0.4))]), M_OAK_DK, Matrix.Translation((tx, ty, 0)), bevel=0.008)
    Mt = frame((tx, ty, 1.0), (1, 0, 0), (0, 0.97, 0.24))
    part(h, 'maptop', lambda: boxes('mtt', [((-0.72, -0.52, -0.05), (0.72, 0.52, 0.0))]), M_OAK, Mt, along=0, bevel=0.01)
    part(h, 'mapsheet', lambda: boxes('ms', [((-0.65, -0.465, 0.0), (0.65, 0.465, 0.004))]), M_MAP, Mt, along=1, bevel=0.0, uvs=2.0)
    piv = pivot(h, 'quill', Mt @ Matrix.Translation((0.25, 0.05, 0.01)))
    part(h, 'quill', lambda: bm_mesh('ql', lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.004, radius2=0.03, depth=0.38,
                                                                         matrix=Matrix.Translation((0, 0, 0.19)) @ Matrix.Diagonal((1, 0.3, 1, 1)))),
         M_PAPER, Matrix.Rotation(math.radians(25), 4, 'X'), bevel=0.0, parent=piv)
    part(h, 'inkpot', lambda: cyl('ip', 0.05, 0.07, 10), M_GLASS, Mt @ Matrix.Translation((0.55, 0.35, 0.0)), bevel=0.0, smooth=True)
    # globe on a stand
    gx, gy = -0.75, YF - 0.9
    part(h, 'globestand', lambda: join_meshes('gs', [(cyl('a', 0.2, 0.05, 12), Matrix()), (cyl('b', 0.03, 0.85, 8), Matrix())]), M_OAK_DK, Matrix.Translation((gx, gy, 0)), bevel=0.0, smooth=True)
    part(h, 'globering', lambda: ring('gr', 0.31, 0.015, 24, 5), M_BRASS, Matrix.Translation((gx, gy, 1.12)) @ Matrix.Rotation(math.radians(90), 4, 'X'), bevel=0.0, smooth=True)
    piv = pivot(h, 'globe', Matrix.Translation((gx, gy, 1.12)) @ Matrix.Rotation(math.radians(23), 4, 'Y'))
    part(h, 'globe', lambda: sphere('gl', 0.26, 16, 10), masked('globe_map', M_PAPER, 'map.png', (1.6, 1.0), (0.12, 0.25, 0.22), ext='REPEAT'), Matrix(), along=2, bevel=0.0, smooth=True, parent=piv)
    # map rolls in a barrel
    part(h, 'rollbarrel', lambda: cyl('rb', 0.25, 0.7, 12, r2=0.28), M_OAK, Matrix.Translation((2.4, YF - 0.6, 0)), along=2, bevel=0.0, smooth=True)
    for i in range(5):
        a = i * 1.25
        part(h, 'maproll', lambda: cyl('mr', 0.045, 0.95, 8), M_PAPER, Matrix.Translation((2.4 + math.cos(a) * 0.12, YF - 0.6 + math.sin(a) * 0.12, 0.2)) @ Matrix.Rotation(math.radians(rnd.uniform(-12, 12)), 4, 'X'),
             along=2, bevel=0.0, smooth=True)
    return Vector((tx, ty, 1.1))

def props_clockmaker(h):
    """a clock face on the jettied gable (hands are nodes), an orrery in the
    shop window (spinning node), a pocket watch hanging as a trade sign"""
    cz = 7.15
    W = Wall((0, YU - 0.25, 0), (1, 0, 0), (0, -1, 0))
    RX = Matrix.Rotation(math.radians(90), 4, 'X')        # local +Z -> -Y (out of the gable)
    part(h, 'clockrim', lambda: bm_mesh('cr', lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.8, radius2=0.78, depth=0.08,
                                                                            matrix=Matrix.Translation((0, 0, 0.04)))),
         M_BRASS, Matrix.Translation(W.p(0, cz, 0.0)) @ RX, bevel=0.01)
    part(h, 'clockface', lambda: bm_mesh('cf', lambda bm: bmesh.ops.create_circle(bm, cap_ends=True, segments=32, radius=0.7), smooth=False),
         M_CLOCK, Matrix.Translation(W.p(0, cz, 0.085)) @ RX, along=2, bevel=0.0, uvs=2.0)
    for nm, L, w in (('clock_hour', 0.38, 0.05), ('clock_minute', 0.58, 0.035)):
        piv = pivot(h, nm, Matrix.Translation(W.p(0, cz, 0.1)))
        part(h, nm, lambda L=L, w=w: boxes('hd', [((-w / 2, -0.012, -0.08), (w / 2, 0.012, L))]), M_IRON, Matrix(), bevel=0.0, parent=piv)
    # orrery behind the left window bay
    ox, oy = -0.35, -3.05
    part(h, 'orrerybase', lambda: join_meshes('ob', [(cyl('a', 0.3, 0.75, 12, r2=0.22), Matrix()), (cyl('b', 0.03, 0.5, 8), Matrix.Translation((0, 0, 0.75)))]), M_OAK_DK, Matrix.Translation((ox, oy, GF0)), bevel=0.0, smooth=True)
    piv = pivot(h, 'orrery', Matrix.Translation((ox, oy, GF0 + 1.25)))
    part(h, 'orrerysun', lambda: sphere('os', 0.12, 12, 8), M_BRASS, Matrix(), bevel=0.0, smooth=True, parent=piv)
    for i, (r, s) in enumerate(((0.32, 0.05), (0.52, 0.07), (0.72, 0.06))):
        a = i * 2.2
        part(h, 'orbit%d' % i, lambda r=r: ring('or', r, 0.01, 28, 4), M_BRASS, Matrix.Rotation(0.1 * i, 4, 'X'), bevel=0.0, smooth=True, parent=piv)
        part(h, 'planet%d' % i, lambda s=s: sphere('pl', s, 10, 6), M_BRASS if i != 1 else M_TEAL, Matrix.Rotation(0.1 * i, 4, 'X') @ Matrix.Translation((math.cos(a) * r, math.sin(a) * r, 0)),
             bevel=0.0, smooth=True, parent=piv)
    # gears hanging in the right bay
    for i, (x, z, r) in enumerate(((1.4, 2.0, 0.22), (1.85, 1.75, 0.15), (2.25, 2.05, 0.25))):
        def gear(r=r):
            pts = []
            for k in range(48):
                a = k / 48 * math.tau; rr = r * (1.0 if (k // 2) % 2 else 0.84)
                pts.append((math.cos(a) * rr, math.sin(a) * rr))
            return slab('gr', pts, 0.03)
        part(h, 'gear%d' % i, gear, M_BRASS, frame((x, -3.4, z), (1, 0, 0), (0, 0, 1)), along=2, bevel=0.0)
    return Vector((0, YU - 0.35, cz))

def props_weaver(h):
    """red awning, a floor loom (beater and shuttle are nodes), bolts of cloth"""
    awning(h, M_RED, 'red')
    lx, ly = 0.9, YF - 1.45
    sp = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            sp.append(((sx * 0.75 - 0.05, sy * 0.55 - 0.05, 0), (sx * 0.75 + 0.05, sy * 0.55 + 0.05, 1.55 if sy > 0 else 1.0)))
        sp.append(((sx * 0.75 - 0.05, -0.55, 0.15), (sx * 0.75 + 0.05, 0.55, 0.22)))
    sp += [((-0.8, 0.5, 1.5), (0.8, 0.6, 1.6)), ((-0.8, -0.6, 0.95), (0.8, -0.5, 1.03))]
    part(h, 'loomframe', lambda: boxes('lf', sp), M_OAK, Matrix.Translation((lx, ly, 0)), bevel=0.01)
    # warp (back) and the woven cloth (front) as two sheets meeting at the fell
    part(h, 'warp', lambda: boxes('wp', [((-0.62, 0, -0.002), (0.62, 0.75, 0.002))]), masked('warpthreads', M_PAPER, 'page.png', (0.25, 1.4), (0.42, 0.35, 0.25), ext='REPEAT'),
         frame((lx, ly - 0.15, 0.98), (1, 0, 0), (0, 0.85, 0.53)), along=1, bevel=0.0)
    part(h, 'cloth', lambda: boxes('cw', [((-0.62, 0, -0.002), (0.62, 0.45, 0.002))]), M_WOVEN, frame((lx, ly - 0.55, 1.0), (1, 0, 0), (0, 0.9, 0.05)), along=1, bevel=0.0, uvs=1.5)
    part(h, 'clothbeam', lambda: cyl('cb', 0.09, 1.3, 12, z0=-0.65), M_WOVEN, Matrix.Translation((lx, ly - 0.55, 1.0)) @ Matrix.Rotation(math.radians(90), 4, 'Y'), along=2, bevel=0.0, smooth=True)
    piv = pivot(h, 'loom_beater', Matrix.Translation((lx, ly - 0.12, 0.2)))
    part(h, 'beater', lambda: boxes('bt', [((-0.7, -0.03, 0), (-0.64, 0.03, 0.95)), ((0.64, -0.03, 0), (0.7, 0.03, 0.95)), ((-0.7, -0.05, 0.78), (0.7, 0.05, 0.9))]),
         M_OAK_DK, Matrix(), bevel=0.006, parent=piv)
    piv = pivot(h, 'loom_shuttle', Matrix.Translation((lx - 0.4, ly - 0.2, 1.02)))
    part(h, 'shuttle', lambda: bm_mesh('su', lambda bm: bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=0.1, matrix=Matrix.Diagonal((1.6, 0.35, 0.3, 1)))),
         M_OAK, Matrix(), bevel=0.0, smooth=True, parent=piv)
    # bolts of cloth on a trestle by the door
    part(h, 'trestle', lambda: boxes('tr', [((-0.6, -0.25, 0.55), (0.6, 0.25, 0.62)), ((-0.55, -0.2, 0), (-0.47, 0.2, 0.55)), ((0.47, -0.2, 0), (0.55, 0.2, 0.55))]),
         M_OAK, Matrix.Translation((-0.65, YF - 0.5, 0)), bevel=0.01)
    for i, (m, nm) in enumerate(((M_TEAL, 'teal'), (M_OCHRE, 'ochre'), (M_WOVEN, 'woven'), (M_GREEN, 'green'))):
        x = -1.05 + (i % 3) * 0.26 + (0.13 if i == 3 else 0); z = 0.75 if i < 3 else 0.98
        part(h, 'bolt_' + nm, lambda: cyl('bo', 0.13, 0.45, 12, z0=-0.225), m, Matrix.Translation((x, YF - 0.5, z)) @ Matrix.Rotation(math.radians(90), 4, 'X'), along=2, bevel=0.0, smooth=True)
    return Vector((lx, ly, 1.0))

def awning(h, mat, nm):
    """a cloth awning over the shop window on two poles"""
    y0, y1, z0, z1 = YF - 0.05, YF - 2.0, 2.85, 2.25
    L = math.hypot(y1 - y0, z1 - z0)
    def mk():
        # a slightly sagging sheet with a scalloped valance
        V, F = [], []
        nx, ny = 8, 4
        for j in range(ny + 1):
            for i in range(nx + 1):
                u = i / nx; v = j / ny
                V.append(((u - 0.5) * 4.3, v * L, -0.12 * math.sin(math.pi * u) * math.sin(math.pi * v)))
        for j in range(ny):
            for i in range(nx):
                a = j * (nx + 1) + i
                F.append((a, a + 1, a + nx + 2, a + nx + 1))
        me = mesh('aw', V, F)
        return me
    Mw = frame((0.7, y0, z0), (-1, 0, 0), Vector((0, y1 - y0, z1 - z0)))
    part(h, 'awning_' + nm, mk, mat, Mw, along=1, bevel=0.0, hi_fn=lambda o: (setattr(o.modifiers.new('so', 'SOLIDIFY'), 'thickness', 0.02), apply_mods(o)))
    part(h, 'valance_' + nm, lambda: boxes('va', [((-2.15, -0.01, -0.3), (2.15, 0.01, 0.0))]), mat, Matrix.Translation((0.7, y1, z1)), along=2, bevel=0.0)
    for x in (-1.4, 2.8):
        beam(h, 'awpole', (x, y1 + 0.05, 0), (x, y1 + 0.05, z1 + 0.02), 0.08, 0.08, (0, -1, 0), M_OAK_DK)

def shutters_closed(h):
    """To let: boarded shop window and a nailed bar across the door"""
    def mk():
        sp = []
        for b, (u0, u1) in enumerate(((SHOP[0], 0.61), (0.79, SHOP[1]))):
            n = int((u1 - u0) / 0.24)
            for k in range(n):
                a = u0 + (u1 - u0) * k / n
                sp.append(((a + 0.005, 0, SHOP[2]), (a + (u1 - u0) / n - 0.005, 0.05, SHOP[3])))
        return boxes('sh', sp)
    part(h, 'shutters', mk, M_PLANK_V, Matrix.Translation((0, YF - 0.06, 0)), along=2, bevel=0.008)
    for i, (a, b) in enumerate((((SHOP[0] + 0.1, SHOP[2] + 0.25), (0.55, SHOP[3] - 0.2)), ((0.85, SHOP[3] - 0.25), (SHOP[1] - 0.1, SHOP[2] + 0.2)))):
        beam(h, 'shbar', (a[0], YF - 0.14, a[1]), (b[0], YF - 0.14, b[1]), 0.14, 0.04, (0, -1, 0), M_PLANK_H, bevel=0.006)
    beam(h, 'doorbar', (DOOR[0] - 0.1, YF - 0.06, 0.9), (DOOR[1] + 0.1, YF - 0.06, 1.95), 0.16, 0.05, (0, -1, 0), M_PLANK_H, bevel=0.006)
    part(h, 'tolet', lambda: boxes('tl', [((-0.65, -0.02, -0.27), (0.65, 0.02, 0.27))]), M_TOLET, Matrix.Translation((0.7, YF - 0.12, 1.9)) @ Matrix.Rotation(math.radians(-3), 4, 'Y'),
         along=2, bevel=0.008, uvs=2.0)
    return Vector((0.7, YF - 0.2, 1.8))

# ------------------------------------------------------------------ the row
PROJECTS = [  # (plot, plan centre, project id from js/projects.js, theme, framing, roof, roof material)
    ('P1', (140, 250), 'keyglance', 'printer', 'F1', 'R1', 'slate'),
    ('P2', (146, 259), 'mvp', 'smithy', 'F2', 'R2', 'clay'),
    ('P3', (154, 266), '4fingers', 'cartographer', 'F3', 'R3', 'thatch'),
    ('P4', (164, 271), 'telebot', 'clockmaker', 'F1', 'R4', 'shingle'),
    ('P5', (174, 273), 'mylifeos', 'weaver', 'F2', 'R1', 'clay'),
    ('P6', (185, 272), None, 'tolet', 'F3', 'R2', 'slate'),
    ('P7', (195, 269), None, 'tolet', 'F1', 'R3', 'thatch'),
    ('P8', (204, 264), None, 'tolet', 'F2', 'R4', 'shingle'),
]
CENTRE = (178.0, 230.0); STREET_Z = 5.0
ROOFMAT = {'slate': M_SLATE, 'clay': M_CLAY, 'thatch': M_THATCH, 'shingle': M_SHINGLE}
HALLS = []
for plot, (px, py), pid, theme, fr, rf, rm in PROJECTS:
    x, y = px - CENTRE[0], py - CENTRE[1]
    yaw = math.atan2(-x, y)          # front (-Y local) faces the crescent centre
    e = bpy.data.objects.new('guild_' + plot, None); C_ENV.objects.link(e)
    e.location = (x, y, 0); e.rotation_euler = (0, 0, yaw); e.empty_display_size = 2
    e['plot'] = plot; e['project'] = pid or ''; e['theme'] = theme
    h = {'name': plot, 'empty': e, 'pid': pid, 'theme': theme, 'yaw': yaw, 'plan': (px, py)}
    shell(h, fr)
    info = roof(h, rf, ROOFMAT[rm], rm)
    if theme != 'smithy':
        cx, cy = info['chimney']
        chimney(h, 'chimney_' + rf, cx, cy, 5.0, info['ridge'] + 1.15)
    h['lamp'] = lantern(h, (-1.25, YF, 2.62))
    h['sign'] = hanging_sign(h, pid or 'blank')
    h['seal'] = seal(h)
    h['loop'] = {'printer': props_printer, 'smithy': props_smithy, 'cartographer': props_cartographer,
                 'clockmaker': props_clockmaker, 'weaver': props_weaver, 'tolet': shutters_closed}[theme](h)
    HALLS.append(h)
    e['lamp'] = list(h['lamp']); e['signpos'] = list(h['sign']); e['sealpos'] = list(h['seal']); e['looppos'] = list(h['loop'])
bpy.context.view_layer.update()

# ------------------------------------------------------------------ street, bunting, ground (env; exported separately)
def street():
    r0, r1, a0, a1 = 33.0, 39.0, math.radians(30), math.radians(172)
    n = 72; V = []; F = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        for r in (r0, r1):
            V.append((math.cos(a) * r, math.sin(a) * r, 0.02 + 0.03 * math.sin(i * 0.9)))
    for i in range(n):
        F.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    me = mesh('street', V, F)
    o = bpy.data.objects.new('guild_street', me); C_ENV.objects.link(o)
    # UVs: u along the street, v across, in metres
    uv = me.uv_layers.new(name='tex')
    for p in me.polygons:
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index; i = vi // 2; side = vi % 2
            uv.data[li].uv = ((a0 + (a1 - a0) * i / n) * 36.0, side * 6.0)
    m = pbr('cobbles', 'cobblestone_floor_08', 2.4, tint=(0.62, 0.62, 0.6), sat=0.5)
    o.data.materials.append(m)
    o['role'] = 'street'
    return o
STREET = street()

def bunting():
    """pennant strings between neighbouring halls' front corners, swagging ~0.7 m"""
    V, F, mats = [], [], []
    for a, b in zip(HALLS, HALLS[1:]):
        pa = a['empty'].matrix_world @ Vector((2.95, YU - 0.05, 5.05)); pb = b['empty'].matrix_world @ Vector((-2.95, YU - 0.05, 5.05))
        L = (pb - pa).length; n = int(L / 0.42)
        pts = [pa.lerp(pb, i / n) - Vector((0, 0, 0.7 * math.sin(math.pi * i / n))) for i in range(n + 1)]
        for i in range(n):
            p, q = pts[i], pts[i + 1]
            m = (p + q) / 2 - Vector((0, 0, 0.34))
            side = (q - p).normalized()
            o = len(V); V += [p + side * 0.02, q - side * 0.02, m]
            F.append((o, o + 1, o + 2)); mats.append(i % 2)
        # the cord
        for i in range(n):
            p, q = pts[i], pts[i + 1]; o = len(V)
            V += [p, q, q + Vector((0, 0, 0.025)), p + Vector((0, 0, 0.025))]; F.append((o, o + 1, o + 2, o + 3)); mats.append(2)
    me = mesh('bunting', V, F)
    for p, mi in zip(me.polygons, mats): p.material_index = mi
    o = bpy.data.objects.new('guild_bunting', me); C_ENV.objects.link(o)
    sol = o.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.006
    for m in (M_RED, flat('bone_cloth', (0.78, 0.74, 0.64), 0.9), M_CORD): o.data.materials.append(m)
    o['role'] = 'bunting'
    return o
BUNT = bunting()

# ground (render only): a wide plane falling to the Mere in front of the street
bpy.ops.mesh.primitive_grid_add(x_subdivisions=160, y_subdivisions=160, size=160)
G = bpy.context.object; G.name = 'ground'; G.users_collection[0].objects.unlink(G); C_ENV.objects.link(G)
for v in G.data.vertices:
    r = math.hypot(v.co.x, v.co.y)
    v.co.z = -0.1 + noise.fractal(v.co * 0.05, 0.5, 2.0, 4) * (0.12 if r < 46 else 0.5)
    if r < 32.5: v.co.z -= min(3.0, (32.5 - r) * 0.35)                # the bank down to the water
    if r > 47: v.co.z += min(9.0, (r - 47) * 0.25)                     # rising behind the row
for p in G.data.polygons: p.use_smooth = True
G.data.uv_layers.new(name='tex')
for l in G.data.loops:
    co = G.data.vertices[l.vertex_index].co; G.data.uv_layers['tex'].data[l.index].uv = (co.x, co.y)
G.data.materials.append(pbr('ground', 'rocky_trail', 3.0, tint=(0.2, 0.25, 0.17), sat=0.6) if os.path.exists(os.path.join(A, 'rocky_trail')) else flat('ground', (0.2, 0.22, 0.17), 1.0))
G['role'] = 'env'
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -1.4))
Wt = bpy.context.object; Wt.name = 'mere'; Wt.users_collection[0].objects.unlink(Wt); C_ENV.objects.link(Wt)
wm = flat('mere', (0.01, 0.03, 0.035), 0.05); Wt.data.materials.append(wm); Wt['role'] = 'env'

# scanned ground cover along the wall feet and the street edge (render only)
def load_glb(name):
    p = os.path.join(SCANS, name + '.glb')
    if not SCANS or not os.path.exists(p): return []
    bpy.ops.import_scene.gltf(filepath=p)
    objs = [o for o in bpy.context.selected_objects if o.type == 'MESH']
    for o in objs: o.hide_render = True; o.hide_viewport = True
    return objs
cover = {k: load_glb(k) for k in ('grass_medium_01', 'fern_02', 'nettle_plant', 'shrub_02', 'wooden_barrels_01', 'wooden_crate_01')}
def sprinkle(srcs, pts, scale):
    for (x, y, z) in pts:
        if not srcs: return
        o = rnd.choice(srcs).copy(); C_ENV.objects.link(o); o.hide_render = False; o.hide_viewport = False; o.parent = None
        o.location = (x, y, z); o.rotation_euler = (0, 0, rnd.uniform(0, 6.28)); k = scale * rnd.uniform(0.7, 1.3); o.scale = (k, k, k)
pts = []
for h in HALLS:
    Mw = h['empty'].matrix_world
    for k in range(26):
        side = rnd.choice(((-3.25, rnd.uniform(-4.2, 4.2)), (3.25, rnd.uniform(-4.2, 4.2)), (rnd.uniform(-3, 3), 4.3), (rnd.uniform(-3.3, -5.5), rnd.uniform(-3, 4)), (rnd.uniform(3.3, 5.5), rnd.uniform(-3, 4))))
        p = Mw @ Vector((side[0], side[1], 0)); pts.append((p.x, p.y, -0.05))
sprinkle(cover['grass_medium_01'] + cover['nettle_plant'], pts, 0.9)
edge = []
for i in range(220):
    a = math.radians(rnd.uniform(28, 174)); r = rnd.choice((rnd.uniform(31.0, 32.9), rnd.uniform(39.2, 41)))
    edge.append((math.cos(a) * r, math.sin(a) * r, -0.15 if r < 33 else -0.05))
sprinkle(cover['grass_medium_01'] + cover['fern_02'], edge, 1.0)
# a few barrels and crates by the doors (render dressing; the shared prop library is another task)
for h, (lx, ly) in zip(HALLS, ((3.6, -4.6), (-3.7, -4.9), (3.7, -4.5), (-3.6, -4.7), (3.8, -4.4), (-3.6, -4.5), (3.6, -4.8), (-3.7, -4.4))):
    p = h['empty'].matrix_world @ Vector((lx, ly, 0))
    sprinkle(cover['wooden_barrels_01'] if h['name'] in ('P1', 'P4', 'P6') else cover['wooden_crate_01'], [(p.x, p.y, 0.02)], 1.0)
sprinkle(cover['shrub_02'], [(math.cos(math.radians(a)) * 30.5, math.sin(math.radians(a)) * 30.5, -0.9) for a in range(35, 170, 11)], 1.4)

# ------------------------------------------------------------------ light, world, cameras
w = bpy.data.worlds.new('dusk'); scene.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']
if os.path.exists(HDRI):
    env = w.node_tree.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(HDRI)
    mpw = w.node_tree.nodes.new('ShaderNodeMapping'); tcw = w.node_tree.nodes.new('ShaderNodeTexCoord')
    mpw.inputs['Rotation'].default_value = (0, 0, math.radians(120))
    w.node_tree.links.new(tcw.outputs['Generated'], mpw.inputs['Vector']); w.node_tree.links.new(mpw.outputs['Vector'], env.inputs['Vector'])
    w.node_tree.links.new(env.outputs['Color'], bg.inputs['Color'])
bg.inputs['Strength'].default_value = 0.32
moon = bpy.data.lights.new('moon', 'SUN'); moon.energy = 1.4; moon.color = (0.72, 0.8, 1.0); moon.angle = math.radians(1.0)
mo = bpy.data.objects.new('moon', moon); C_ENV.objects.link(mo); mo.rotation_euler = (math.radians(58), 0, math.radians(-35))
dusk = bpy.data.lights.new('dusk', 'SUN'); dusk.energy = 2.2; dusk.color = (1.0, 0.62, 0.38); dusk.angle = math.radians(2)
do = bpy.data.objects.new('dusk', dusk); C_ENV.objects.link(do); do.rotation_euler = (math.radians(80), 0, math.radians(205))
for h in HALLS:
    Mw = h['empty'].matrix_world
    lit = h['pid'] is not None
    L = bpy.data.lights.new('lamp_' + h['name'], 'POINT'); L.energy = 70 if lit else 0; L.color = (1.0, 0.6, 0.26); L.shadow_soft_size = 0.06
    lo = bpy.data.objects.new('lamp_' + h['name'], L); C_ENV.objects.link(lo); lo.location = Mw @ h['lamp']
    if lit:   # a warm interior, seen through the shop window
        L2 = bpy.data.lights.new('shop_' + h['name'], 'POINT'); L2.energy = 160; L2.color = (1.0, 0.66, 0.34); L2.shadow_soft_size = 0.4
        o2 = bpy.data.objects.new('shop_' + h['name'], L2); C_ENV.objects.link(o2); o2.location = Mw @ Vector((0.6, -2.0, 2.4))
    if h['theme'] == 'smithy':
        L3 = bpy.data.lights.new('forge', 'POINT'); L3.energy = 140; L3.color = (1.0, 0.38, 0.1); L3.shadow_soft_size = 0.3
        o3 = bpy.data.objects.new('forge', L3); C_ENV.objects.link(o3); o3.location = Mw @ Vector((2.0, YF - 1.25, 1.2))

def cam(name, loc, look, lens):
    c = bpy.data.cameras.new(name); c.lens = lens; c.clip_end = 500
    o = bpy.data.objects.new(name, c); C_ENV.objects.link(o)
    o.location = loc; o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o
def onstreet(deg, r, z):
    a = math.radians(deg); return (math.cos(a) * r, math.sin(a) * r, z)
cam('cam_hero', onstreet(150, 34.2, 1.75), onstreet(108, 40, 4.4), 28)
cam('cam_wide', (-4.0, -30.0, 22.0), (-5.0, 32.0, 2.0), 28)
cam('cam_row', onstreet(90, 22.0, 5.0), onstreet(100, 41, 4.0), 24)
for h in HALLS:
    Mw = h['empty'].matrix_world
    cam('cam_' + h['name'], Mw @ Vector((-7.0, -15.5, 3.0)), Mw @ Vector((0.3, 0, 4.3)), 30)
scene.camera = bpy.data.objects['cam_hero']
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 48; scene.cycles.use_denoising = True
scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Medium High Contrast'
scene.render.resolution_x = 1600; scene.render.resolution_y = 900
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT))
# triangle report per hall (lows)
for h in HALLS:
    t = 0
    for o in C_LO.objects:
        if o.get('hall') == h['name'] and o.type == 'MESH':
            t += sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('hall', h['name'], h['theme'], 'low tris', t)
print('modules', len(KEYS), 'saved', OUT, Q)
