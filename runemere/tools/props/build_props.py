# Runemere small-props library (plan 4.9): high-detail source scene.
# Run: <bpy python> build_props.py <out.blend> [draft|final]
#   assets come from fetch_assets.py (PROPS_ASSETS, default ./assets)
#
# Every prop is an Empty named after it (origin = where it stands, or the hang
# point for hanging props) with mesh parts and anchor empties as children.
# Mesh parts are the bake sources. Custom properties steer bake_props.py:
#   root:  kit (timber | stone | foliage), budget (tris), meta (json: collider,
#          uses, scale range, notes)
#   part:  dec=1  decimate this part to its share of the budget (scans, voxel stones)
#          nobake=1  keep as is (leaf cards: UVs already point at the leaf tiles)
#          pivot=1   exported as its own node (swinging lamp, banner cloth)
# Anchors are empties named anchor.<kind>.<n> with props (light colour, text size...).
# Blender is Z up, front of a prop is -Y.
import bpy, bmesh, math, random, sys, os, json
from mathutils import Vector, Matrix, Euler, noise

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.environ.get('PROPS_ASSETS', os.path.join(HERE, 'assets'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[0])
Q = argv[1] if len(argv) > 1 else 'draft'
VOX = {'draft': 1.6, 'final': 1.0}[Q]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection
R = random.Random(7)

# ------------------------------------------------------------------ helpers
def link(o):
    col.objects.link(o); return o

def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    return link(bpy.data.objects.new(name, me))

def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def set_mat(o, m):
    o.data.materials.clear(); o.data.materials.append(m)

def join(objs, name):
    objs = [o for o in objs if o]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.object; o.name = name; o.data.name = name
    return o

def bake_xform(o):
    # matrix_world is stale until a depsgraph update, so build it from loc/rot/scale
    mw = Matrix.LocRotScale(o.location, o.rotation_euler, o.scale)
    if o.parent: mw = o.parent.matrix_world @ o.matrix_parent_inverse @ mw
    o.data.transform(mw); o.location = (0, 0, 0); o.rotation_euler = (0, 0, 0); o.scale = (1, 1, 1)

def box(size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, jitter=0.0, seed=0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    r = random.Random(seed)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if jitter: v.co += Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * jitter
    o = mesh_obj('box', bm); o.location = loc; o.rotation_euler = rot
    if mat: set_mat(o, mat)
    bake_xform_later.append(o); return o

def cyl(r, depth, verts=8, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, r2=None, caps=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    o = mesh_obj('cyl', bm); o.location = loc; o.rotation_euler = rot
    if mat: set_mat(o, mat)
    bake_xform_later.append(o); return o

def tube(pts, radii, sides=6, mat=None, caps=(True, True), twist=0.0):
    """Sweep a ring along a polyline with parallel-transport frames."""
    pts = [Vector(p) for p in pts]
    if not isinstance(radii, (list, tuple)): radii = [radii] * len(pts)
    bm = bmesh.new(); rings = []
    t0 = (pts[1] - pts[0]).normalized()
    n = t0.orthogonal().normalized()
    for i, p in enumerate(pts):
        if i == 0: t = t0
        elif i == len(pts) - 1: t = (p - pts[i - 1]).normalized()
        else: t = ((p - pts[i - 1]).normalized() + (pts[i + 1] - p).normalized()).normalized()
        n = (n - t * n.dot(t)).normalized()
        b = t.cross(n)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides + twist * i
            ring.append(bm.verts.new(p + (n * math.cos(a) + b * math.sin(a)) * radii[i]))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(sides):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]))
    if caps[0] and sides > 2: bm.faces.new(list(reversed(rings[0])))
    if caps[1] and sides > 2: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj('tube', bm)
    if mat: set_mat(o, mat)
    return o

bake_xform_later = []
def flush():
    """Apply object transforms of the primitives made so far."""
    for o in bake_xform_later:
        if o.name in bpy.data.objects: bake_xform(o)
    bake_xform_later.clear()

def tex(name, kind, **kw):
    t = bpy.data.textures.new(name, kind)
    for k, v in kw.items(): setattr(t, k, v)
    return t

def displace(o, t, strength, mid=0.5, coords='LOCAL'):
    d = o.modifiers.new('d', 'DISPLACE'); d.texture = t; d.strength = strength; d.mid_level = mid; d.texture_coords = coords
    return d

def weather(o, half, seed, amt=1.0, strata=True):
    """Age a dressed stone along its normals (from the Waystone build): broad
    undulation, chips knocked off the arrises, cracks, strata, pits, grain."""
    r = random.Random(seed)
    off = Vector((r.uniform(-99, 99), r.uniform(-99, 99), r.uniform(-99, 99)))
    me = o.data; me.update(); N = len(me.vertices)
    co = [0.0] * (3 * N); nr = [0.0] * (3 * N)
    me.vertices.foreach_get('co', co); me.vertices.foreach_get('normal', nr)
    out = co[:]
    m = min(half); band = min(0.28, m * 0.45); sc = 1.0 / max(0.4, min(1.0, m))
    for i in range(N):
        p = Vector(co[3 * i:3 * i + 3]); n = Vector(nr[3 * i:3 * i + 3]); q = p + off
        d = noise.fractal(q * 0.7 * sc, 0.8, 2.0, 4) * 0.045 * min(1.0, m * 1.4)
        ex = sorted(max(0.0, abs(p[k]) - (half[k] - band)) / band for k in range(3))
        edge = min(1.0, ex[1])
        if edge > 0:
            dist, pts = noise.voronoi(q * 1.6 * sc); c = noise.cell(pts[0] * 1.7)
            if c > -0.2:
                depth = (0.08 + 0.2 * (c + 0.2) / 1.2) * (edge ** 1.3) * amt * min(1.0, m * 1.6)
                chip = depth * (0.75 + 0.25 * noise.noise(q * 6))
                inner = Vector([max(-(half[k] - band), min(half[k] - band, p[k])) for k in range(3)])
                cdir = inner - p
                if cdir.length > 1e-6: cdir.normalize(); p = p + cdir * chip
        if amt > 0.3:
            dist, pts = noise.voronoi(q * 0.32 * sc); gap = dist[1] - dist[0]
            mask = noise.fractal(q * 0.35, 0.5, 2.0, 2)
            if gap < 0.05 and mask > 0.22: d -= (1 - gap / 0.05) ** 2.5 * 0.05 * amt * min(1.0, (mask - 0.22) * 6)
        if strata and abs(n.z) < 0.6:
            s = (p.z + 0.16 * noise.fractal(q * 0.4, 0.6, 2.0, 3)) / 0.61; f = s - math.floor(s)
            d -= math.exp(-((f - 0.5) / 0.05) ** 2) * 0.022 * amt * max(0.0, noise.noise(q * 0.3 + Vector((7, 0, 0))))
        pn = noise.noise(q * 7)
        if pn > 0.4: d -= (pn - 0.4) * 0.05
        d += noise.noise(q * 31) * 0.0035 + noise.noise(q * 90) * 0.0012
        out[3 * i] = p.x + n.x * d; out[3 * i + 1] = p.y + n.y * d; out[3 * i + 2] = p.z + n.z * d
    me.vertices.foreach_set('co', out); me.update()

def stone(size, seed, voxel=0.03, chips=1.0, bevel=0.07, wobble=0.03, strata=True, taper=0.0, mat=None):
    r = random.Random(seed)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        v.co += Vector((r.uniform(-1, 1) * wobble, r.uniform(-1, 1) * wobble, r.uniform(-1, 1) * wobble * 0.6))
        if taper: k = 1.0 - taper * (v.co.z / size[2] + 0.5); v.co.x *= k; v.co.y *= k
    o = mesh_obj('stone', bm)
    b = o.modifiers.new('bev', 'BEVEL'); b.width = bevel * 1.6; b.segments = 4; b.limit_method = 'NONE'
    rm = o.modifiers.new('rem', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel * VOX
    apply_all(o)
    weather(o, [s / 2 for s in size], seed, chips, strata)
    for p in o.data.polygons: p.use_smooth = True
    if mat: set_mat(o, mat)
    o['dec'] = 1
    return o

# ------------------------------------------------------------------ materials
def img_node(N, path, color=True, proj='BOX'):
    n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path, check_existing=True)
    if not color: n.image.colorspace_settings.name = 'Non-Color'
    n.projection = proj; n.projection_blend = 0.3
    return n

def pbr(name, folder, scale, tint=(1, 1, 1), sat=1.0, val=1.0, rough=None, metal=0.0, bevel=0.012, glyph='timber', emit=None, coord='Object', rot=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3
    if rot: mp.inputs['Rotation'].default_value = rot
    L.new(tc.outputs[coord], mp.inputs['Vector'])
    d = img_node(N, os.path.join(A, folder, 'Diffuse.jpg')); n = img_node(N, os.path.join(A, folder, 'nor_gl.jpg'), False)
    rr = img_node(N, os.path.join(A, folder, 'Rough.jpg'), False)
    for x in (d, n, rr): L.new(mp.outputs['Vector'], x.inputs['Vector'])
    hs = N.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = sat; hs.inputs['Value'].default_value = val
    L.new(d.outputs['Color'], hs.inputs['Color'])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
    L.new(hs.outputs['Color'], mx.inputs['A']); mx.inputs['B'].default_value = (*tint, 1)
    L.new(mx.outputs['Result'], bs.inputs['Base Color'])
    nm = N.new('ShaderNodeNormalMap'); L.new(n.outputs['Color'], nm.inputs['Color'])
    if bevel:   # rounded arrises in the baked normal without the geometry
        bv = N.new('ShaderNodeBevel'); bv.inputs['Radius'].default_value = bevel; bv.samples = 6
        L.new(nm.outputs['Normal'], bv.inputs['Normal']); L.new(bv.outputs['Normal'], bs.inputs['Normal'])
    else: L.new(nm.outputs['Normal'], bs.inputs['Normal'])
    if rough is None: L.new(rr.outputs['Color'], bs.inputs['Roughness'])
    else: bs.inputs['Roughness'].default_value = rough
    bs.inputs['Metallic'].default_value = metal
    if emit:
        bs.inputs['Emission Color'].default_value = (*emit[0], 1); bs.inputs['Emission Strength'].default_value = emit[1]
    m['glyph'] = glyph
    return m

def flat(name, color, rough=0.8, glyph='cloth', emit=None, noise_amt=0.15, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 14; nz.inputs['Detail'].default_value = 6
    ramp = N.new('ShaderNodeValToRGB')
    c0 = [max(0, c * (1 - noise_amt)) for c in color]; c1 = [min(1, c * (1 + noise_amt)) for c in color]
    ramp.color_ramp.elements[0].color = (*c0, 1); ramp.color_ramp.elements[1].color = (*c1, 1)
    L.new(nz.outputs['Fac'], ramp.inputs['Fac']); L.new(ramp.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = rough; bs.inputs['Metallic'].default_value = metal
    bv = N.new('ShaderNodeBevel'); bv.inputs['Radius'].default_value = 0.008; L.new(bv.outputs['Normal'], bs.inputs['Normal'])
    if emit:
        bs.inputs['Emission Color'].default_value = (*emit[0], 1); bs.inputs['Emission Strength'].default_value = emit[1]
    m['glyph'] = glyph
    return m

def stone_mat(name, lichen=0.5, glyph='dressed_stone', tint=(1, 1, 1)):
    m = pbr(name, 'rock_face', 0.5, tint=tint, sat=0.2, val=1.2, bevel=0, glyph=glyph)
    if lichen <= 0: return m
    nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    base = bs.inputs['Base Color'].links[0].from_socket
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.6,) * 3
    L.new(tc.outputs['Object'], mp.inputs['Vector'])
    lc = img_node(N, os.path.join(A, 'lichen_rock', 'Diffuse.jpg')); L.new(mp.outputs['Vector'], lc.inputs['Vector'])
    bw = N.new('ShaderNodeRGBToBW'); L.new(lc.outputs['Color'], bw.inputs['Color'])
    lr = N.new('ShaderNodeValToRGB'); L.new(bw.outputs['Val'], lr.inputs['Fac'])
    lr.color_ramp.elements[0].position = 0.06; lr.color_ramp.elements[0].color = (0.13, 0.14, 0.13, 1)
    lr.color_ramp.elements[1].position = 0.42; lr.color_ramp.elements[1].color = (0.45, 0.55, 0.38, 1)
    geo = N.new('ShaderNodeNewGeometry'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sep.inputs['Vector'])
    mx = N.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'; L.new(sep.outputs['Z'], mx.inputs[0]); L.new(sep.outputs['Y'], mx.inputs[1])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.2; nz.inputs['Detail'].default_value = 8
    ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 1.2; L.new(mx.outputs[0], ad.inputs[2])
    rp = N.new('ShaderNodeMapRange'); rp.inputs['From Min'].default_value = 1.35 - 0.3 * lichen; rp.inputs['From Max'].default_value = 1.6 - 0.3 * lichen
    L.new(ad.outputs[0], rp.inputs['Value'])
    mc = N.new('ShaderNodeMix'); mc.data_type = 'RGBA'; L.new(rp.outputs[0], mc.inputs['Factor']); L.new(base, mc.inputs['A']); L.new(lr.outputs['Color'], mc.inputs['B'])
    L.new(mc.outputs['Result'], bs.inputs['Base Color'])
    return m

AMBER = (1.0, 0.55, 0.2); GOLD = (0.95, 0.62, 0.15)
M = {}
M['oak'] = pbr('oak', 'planks', 0.9, tint=(0.95, 0.78, 0.62), sat=0.9, val=1.0, glyph='timber')
M['oak_dark'] = pbr('oak_dark', 'planks2', 0.9, tint=(0.75, 0.6, 0.48), sat=0.85, glyph='timber')
M['board'] = pbr('board', 'planks', 1.2, tint=(1.15, 1.02, 0.86), sat=0.6, val=1.25, glyph='timber')   # sign faces: pale, blank
M['bark'] = pbr('bark', 'bark', 1.0, tint=(0.9, 0.8, 0.7), sat=0.9, glyph='bark', bevel=0)
M['birch'] = None
M['iron'] = pbr('iron', 'iron', 1.5, tint=(0.35, 0.3, 0.27), sat=0.5, val=0.7, metal=0.8, rough=0.6, glyph='metal', bevel=0.004)
def straw_mat(name, stretch=(45, 45, 1.2)):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch
    L.new(tc.outputs['Object'], mp.inputs['Vector'])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Detail'].default_value = 3; nz.inputs['Scale'].default_value = 1.0
    L.new(mp.outputs['Vector'], nz.inputs['Vector'])
    rp = N.new('ShaderNodeValToRGB'); L.new(nz.outputs['Fac'], rp.inputs['Fac'])
    e = rp.color_ramp.elements; e[0].position = 0.3; e[0].color = (0.16, 0.1, 0.035, 1); e[1].position = 0.7; e[1].color = (0.62, 0.45, 0.2, 1)
    L.new(rp.outputs['Color'], bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = 0.85
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.5; L.new(nz.outputs['Fac'], bump.inputs['Height']); L.new(bump.outputs['Normal'], bs.inputs['Normal'])
    m['glyph'] = 'thatch'
    return m
M['straw'] = straw_mat('straw')
M['hay'] = straw_mat('hay', (14, 14, 3))
M['thatch'] = pbr('thatch', 'thatch', 1.0, tint=(1.05, 0.92, 0.7), sat=0.9, glyph='thatch', bevel=0)
M['rope'] = flat('rope', (0.42, 0.33, 0.2), glyph='thatch', noise_amt=0.3)
M['red'] = flat('heraldic_red', (0.58, 0.03, 0.035), glyph='cloth', rough=0.9)
M['bone'] = flat('bone', (0.82, 0.77, 0.66), glyph='cloth', rough=0.9)
M['paper'] = flat('paper', (0.9, 0.7, 0.45), glyph='glow', emit=(AMBER, 2.2), rough=0.9, noise_amt=0.1)
def paper_ribs(m):
    # bamboo ribs: dark bands round the lantern that also dim the glow
    N = m.node_tree.nodes; L = m.node_tree.links; bs = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); wv = N.new('ShaderNodeTexWave'); wv.wave_type = 'BANDS'; wv.bands_direction = 'Z'
    wv.inputs['Scale'].default_value = 3.2; wv.wave_profile = 'SIN'
    L.new(tc.outputs['Object'], wv.inputs['Vector'])
    rp = N.new('ShaderNodeValToRGB'); L.new(wv.outputs['Fac'], rp.inputs['Fac'])
    rp.color_ramp.elements[0].position = 0.08; rp.color_ramp.elements[0].color = (0.12, 0.06, 0.03, 1)
    rp.color_ramp.elements[1].position = 0.2; rp.color_ramp.elements[1].color = (1, 1, 1, 1)
    base = bs.inputs['Base Color'].links[0].from_socket
    mb = N.new('ShaderNodeMix'); mb.data_type = 'RGBA'; mb.blend_type = 'MULTIPLY'; mb.inputs['Factor'].default_value = 1
    L.new(base, mb.inputs['A']); L.new(rp.outputs['Color'], mb.inputs['B']); L.new(mb.outputs['Result'], bs.inputs['Base Color'])
    me = N.new('ShaderNodeMix'); me.data_type = 'RGBA'; me.blend_type = 'MULTIPLY'; me.inputs['Factor'].default_value = 1
    me.inputs['A'].default_value = (*AMBER, 1); L.new(rp.outputs['Color'], me.inputs['B']); L.new(me.outputs['Result'], bs.inputs['Emission Color'])
paper_ribs(M['paper'])
M['glass'] = flat('glass', (0.9, 0.6, 0.3), glyph='glow', emit=(AMBER, 10.0), rough=0.3, noise_amt=0.05)
M['rune'] = flat('rune', (0.9, 0.6, 0.2), glyph='rune', emit=(GOLD, 8.0), noise_amt=0.05)
M['ember'] = flat('ember', (0.35, 0.08, 0.03), glyph='glow', emit=((1.0, 0.3, 0.08), 4.0), noise_amt=0.4)
M['stone'] = stone_mat('stone', lichen=0.6)
M['stone_rough'] = stone_mat('stone_rough', lichen=0.9, glyph='rough_rock', tint=(0.95, 0.95, 0.9))
M['flag'] = stone_mat('flag', lichen=0.2)
M['water'] = flat('well_water', (0.02, 0.05, 0.05), glyph='water', rough=0.1, noise_amt=0.05)

def birch_mat():
    m = bpy.data.materials.new('birch'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sep.inputs['Vector'])
    # dark horizontal lenticels: noise stretched around the trunk
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (6, 6, 40); L.new(tc.outputs['Object'], mp.inputs['Vector'])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Detail'].default_value = 4; L.new(mp.outputs['Vector'], nz.inputs['Vector'])
    rp = N.new('ShaderNodeValToRGB'); L.new(nz.outputs['Fac'], rp.inputs['Fac'])
    rp.color_ramp.elements[0].position = 0.36; rp.color_ramp.elements[0].color = (0.04, 0.035, 0.03, 1)
    rp.color_ramp.elements[1].position = 0.42; rp.color_ramp.elements[1].color = (0.78, 0.76, 0.7, 1)
    L.new(rp.outputs['Color'], bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = 0.7
    m['glyph'] = 'bark'
    return m
M['birch'] = birch_mat()

# ------------------------------------------------------------------ leaf atlas (painted)
# 1024 x 512 RGBA, 4 x 2 tiles of 256 px. It becomes the top half of the
# foliage kit's atlas; leaf cards' UVs point at their tile in that layout.
import numpy as np
LW, LH, T = 1024, 512, 256
leaf = np.zeros((LH, LW, 4), np.float32)   # row 0 = bottom (Blender pixel order)
TILES = {'broadleaf': 0, 'maple': 1, 'birch': 2, 'pine': 3, 'pampas': 4, 'darkleaf': 5, 'reedtip': 6, 'hay': 7}
def tile_origin(k): return (k % 4) * T, (k // 4) * T
def tile_uv(k, u, v):   # u, v in 0..1 within the tile -> kit atlas uv (leaf half is v 0.5..1)
    x0, y0 = tile_origin(k)
    return ((x0 + u * T) / LW, 0.5 + (y0 + v * T) / LH * 0.5)
def paint_ellipse(k, cx, cy, a, b, ang, col, rib=None):
    x0, y0 = tile_origin(k)
    r = int(max(a, b)) + 2
    xs = np.arange(max(0, int(cx) - r), min(T, int(cx) + r + 1)); ys = np.arange(max(0, int(cy) - r), min(T, int(cy) + r + 1))
    if len(xs) == 0 or len(ys) == 0: return
    X, Y = np.meshgrid(xs, ys)
    dx, dy = X - cx, Y - cy
    ca, sa = math.cos(ang), math.sin(ang)
    u = (dx * ca + dy * sa) / a; v = (-dx * sa + dy * ca) / b
    d = u * u + v * v
    msk = d < 1.0
    shade = 0.75 + 0.35 * (u + 1) / 2 - 0.25 * d          # darker at the base and the rim
    if rib is not None: shade = shade - rib * np.exp(-(v * b / 1.2) ** 2) * (np.abs(u) < 0.95)
    sub = leaf[y0 + ys[0]:y0 + ys[-1] + 1, x0 + xs[0]:x0 + xs[-1] + 1]
    for c in range(3): sub[..., c] = np.where(msk, col[c] * shade, sub[..., c])
    sub[..., 3] = np.where(msk, 1.0, sub[..., 3])
def paint_line(k, p0, p1, w, col):
    n = int(max(abs(p1[0] - p0[0]), abs(p1[1] - p0[1])) * 1.5) + 2
    for i in range(n):
        t = i / (n - 1); x = p0[0] + (p1[0] - p0[0]) * t; y = p0[1] + (p1[1] - p0[1]) * t
        paint_ellipse(k, x, y, w, w, 0, [c * (0.85 + 0.3 * t) for c in col])
def cluster(k, n, palette, size, rib=0.25, lobes=1, rad=0.42):
    rr = random.Random(k * 31)
    pts = []
    for i in range(n):
        a = rr.uniform(0, 6.283); d = rad * T * math.sqrt(rr.random())
        pts.append((T / 2 + math.cos(a) * d, T / 2 + math.sin(a) * d * 0.95, a))
    pts.sort(key=lambda p: p[1])     # lower leaves first, upper ones overlap them
    for cx, cy, a in pts:
        c = palette[rr.randrange(len(palette))]; c = [x * rr.uniform(0.8, 1.15) for x in c]
        s = size * rr.uniform(0.7, 1.2); ang = a + rr.uniform(-0.8, 0.8)
        for l in range(lobes):
            la = ang + (l - (lobes - 1) / 2) * 0.75
            paint_ellipse(k, cx + math.cos(la) * s * 0.3, cy + math.sin(la) * s * 0.3, s, s * 0.42, la, c, rib)
# broadleaf: moss tones (#4d7a4a -> #a3c48a), linear
def lin(h): h = h.lstrip('#'); return [((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (0, 2, 4)]
cluster(TILES['broadleaf'], 170, [lin('#4d7a4a'), lin('#5f8a52'), lin('#7aa266'), lin('#a3c48a')], 15)
cluster(TILES['darkleaf'], 190, [lin('#2f4a30'), lin('#3d5c3a'), lin('#4d7a4a'), lin('#5d6e3a')], 12)
cluster(TILES['maple'], 120, [lin('#c8501e'), lin('#e07a2a'), lin('#b8341c'), lin('#f0a040'), lin('#8a2a18')], 15, lobes=3)
cluster(TILES['birch'], 230, [lin('#8aa848'), lin('#b8c860'), lin('#6e9040'), lin('#d0c86a')], 8, rib=0.1)
# pine: a sprig, twig up the middle, needles angled outwards
kp = TILES['pine']; rr = random.Random(5)
for s in range(5):
    x = 40 + s * 44
    paint_line(kp, (x, 10), (x + rr.uniform(-10, 10), 246), 2.2, lin('#3a2a1a'))
    for j in range(46):
        y = 14 + j * 5; L_ = 30 * (1 - abs(y - 128) / 160)
        for sd in (-1, 1):
            c = rr.choice([lin('#1f3a2a'), lin('#2a4a32'), lin('#36583a'), lin('#4d6e44')])
            paint_line(kp, (x, y), (x + sd * L_, y + L_ * 0.55), 1.3, c)
# pampas plume: feathery strands about a curved axis, beige (thatch #b08a4a -> bone)
kq = TILES['pampas']; rr = random.Random(9)
for j in range(420):
    t = rr.random(); y = 20 + t * 220; ax = 128 + 18 * math.sin(t * 2.0)
    w = 46 * math.sin(math.pi * min(1, t * 1.15)) ** 0.7
    c = rr.choice([lin('#b08a4a'), lin('#c8a66a'), lin('#e0cfa8'), lin('#d8bf8a')])
    sd = rr.choice((-1, 1))
    paint_line(kq, (ax, y), (ax + sd * w * rr.uniform(0.4, 1), y + rr.uniform(4, 22)), 1.1, c)
paint_line(kq, (128, 0), (128 + 18 * math.sin(0.1), 30), 2.5, lin('#8a7448'))
# reed tip (narrow leaves) and hay strands
kr = TILES['reedtip']; rr = random.Random(3)
for j in range(60):
    x = rr.uniform(20, 236); c = rr.choice([lin('#5d6e3a'), lin('#7a8a4a'), lin('#8f8e7f'), lin('#4a5a34')])
    paint_line(kr, (x, 0), (x + rr.uniform(-40, 40), rr.uniform(150, 250)), 1.6, c)
kh = TILES['hay']; rr = random.Random(4)
for j in range(400):
    x = rr.uniform(0, 256); y = rr.uniform(0, 256); a = rr.uniform(-0.6, 0.6) + math.pi / 2
    c = rr.choice([lin('#b08a4a'), lin('#c8a060'), lin('#8a6a38'), lin('#d0b070')])
    paint_line(kh, (x, y), (x + math.cos(a) * 40, y + math.sin(a) * 40), 1.2, c)
leaf_img = bpy.data.images.new('leaves', LW, LH, alpha=True)
lf = leaf.copy(); lf[..., :3] = np.clip(lf[..., :3], 0, 1) ** (1 / 2.2)   # store as sRGB
leaf_img.pixels.foreach_set(lf.ravel())
leaf_img.filepath_raw = os.path.join(os.path.dirname(OUT), 'leaves.png'); leaf_img.file_format = 'PNG'; leaf_img.save()
# preview material for leaf cards: the leaf image placed at the top half of a 1:1 atlas
def leaf_mat():
    m = bpy.data.materials.new('leaves'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    uv = N.new('ShaderNodeUVMap'); mp = N.new('ShaderNodeMapping'); mp.inputs['Location'].default_value = (0, -1, 0); mp.inputs['Scale'].default_value = (1, 2, 1)
    L.new(uv.outputs['UV'], mp.inputs['Vector'])
    t = N.new('ShaderNodeTexImage'); t.image = leaf_img; t.interpolation = 'Closest'; L.new(mp.outputs['Vector'], t.inputs['Vector'])
    L.new(t.outputs['Color'], bs.inputs['Base Color'])
    gt = N.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.5
    L.new(t.outputs['Alpha'], gt.inputs[0]); L.new(gt.outputs[0], bs.inputs['Alpha'])
    bs.inputs['Roughness'].default_value = 0.75
    sss = bs.inputs.get('Subsurface Weight')
    m['glyph'] = 'foliage'
    return m
M['leaves'] = leaf_mat()

def cards(name, quads, k, crown=None, mat=None):
    """Leaf cards: quads = [(centre, size, (rx, ry, rz))]; uv into tile k (or per-quad k).
    With crown=(centre, squash) the normals point out of the crown (soft, tree-like shading)."""
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    for q in quads:
        c, s, rot = q[:3]; kk = q[3] if len(q) > 3 else k
        sx, sy = (s, s) if not isinstance(s, (tuple, list)) else s
        mtx = Euler(rot).to_matrix()
        vs = [bm.verts.new(Vector(c) + mtx @ Vector((x * sx / 2, 0, (z + 1) / 2 * sy - sy * q[4] if len(q) > 4 else z * sy / 2)))
              for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        f = bm.faces.new(vs)
        for l, (u, v) in zip(f.loops, ((0.02, 0.02), (0.98, 0.02), (0.98, 0.98), (0.02, 0.98))):
            l[uvl].uv = tile_uv(kk, u, v)
    o = mesh_obj(name, bm); set_mat(o, mat or M['leaves'])
    o['nobake'] = 1
    if crown:
        cc, sq = Vector(crown[0]), crown[1]
        nrm = []
        for v in o.data.vertices:
            d = v.co - cc; d.z *= sq; d.normalize(); nrm.append(d)
        o.data.normals_split_custom_set_from_vertices(nrm)
    return o

# ------------------------------------------------------------------ prop registry
PROPS = []
GRID = {'timber': 0, 'stone': 0, 'foliage': 0}
KIT_Y = {'timber': 0, 'stone': 40, 'foliage': 80}
def prop(name, kit, budget, parts, anchors=(), meta=None, spacing=7.0):
    """Parent parts and anchors under an Empty at the kit's next grid slot."""
    flush()
    i = GRID[kit]; GRID[kit] += 1
    at = Vector(((i % 8) * spacing, KIT_Y[kit] + (i // 8) * spacing * 1.4, 0))
    root = link(bpy.data.objects.new(name, None)); root.empty_display_size = 0.3
    root['kit'] = kit; root['budget'] = budget; root['meta'] = json.dumps(meta or {})
    for p in parts:
        if p is None: continue
        if p.type == 'MESH' and not p.name.startswith(name): p.name = name + ('.body' if p.name == 'main' else '.' + p.name)
        p.parent = root
    for a in anchors: a.parent = root; a.name = '%s.%s.%d' % (name, a['anchor'], a['index'])
    root.location = at
    PROPS.append(root)
    return root

def anchor(kind, n, loc, **kw):
    e = link(bpy.data.objects.new('anchor.%s.%d' % (kind, n), None)); e.empty_display_size = 0.15
    e.location = loc; e['anchor'] = kind; e['index'] = n
    for k, v in kw.items(): e[k] = v
    return e

def named(o, n):
    o.name = n; return o

def part(objs, n, **kw):
    flush()
    o = join(objs, n)
    for k, v in kw.items(): o[k] = v
    return o

def cool_scan(m):
    """Desaturate and cool a scan's base colour (warm sandstone -> grey stone)."""
    if m.get('cooled') or not m.use_nodes: return
    N = m.node_tree.nodes; L = m.node_tree.links; bs = next((n for n in N if n.type == 'BSDF_PRINCIPLED'), None)
    if not bs or not bs.inputs['Base Color'].links: return
    src = bs.inputs['Base Color'].links[0].from_socket
    hs = N.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 0.3; hs.inputs['Value'].default_value = 1.15
    L.new(src, hs.inputs['Color'])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
    L.new(hs.outputs['Color'], mx.inputs['A']); mx.inputs['B'].default_value = (0.92, 0.97, 1.0, 1)
    L.new(mx.outputs['Result'], bs.inputs['Base Color']); m['cooled'] = 1

def import_scan(name, keep=None):
    path = os.path.join(A, name, name + '_1k.gltf')
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.selected_objects]
    meshes = []
    for o in objs:
        if o.type == 'MESH' and (keep is None or o.name in keep):
            mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw; bake_xform(o); meshes.append(o)
    for o in objs:
        if o not in meshes: bpy.data.objects.remove(o)
    for o in meshes:
        o['dec'] = 1
        for m in o.data.materials: m['glyph'] = m.get('glyph', 'timber')
    return meshes

# ================================================================== TIMBER KIT
# --- lanterns (3 sizes) --------------------------------------------------
def paper_lantern():
    # the clip's paper lantern: a ribbed oval of paper between dark wooden caps
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=0.2)
    for v in bm.verts:
        v.co.z *= 1.25
        a = math.atan2(v.co.y, v.co.x); k = 1 - 0.06 * abs(math.cos(5 * a))   # ribs between the panels
        v.co.x *= k; v.co.y *= k
    body = mesh_obj('body', bm); set_mat(body, M['paper'])
    body.location = (0, 0, -0.42)
    top = cyl(0.09, 0.05, 10, loc=(0, 0, -0.18), mat=M['oak_dark'])
    bot = cyl(0.07, 0.04, 10, loc=(0, 0, -0.67), mat=M['oak_dark'])
    cord = cyl(0.006, 0.16, 4, loc=(0, 0, -0.08), mat=M['rope'])
    tassel = cyl(0.025, 0.12, 6, loc=(0, 0, -0.74), mat=M['red'], r2=0.005)
    bake_xform_later.append(body)
    p = part([body, top, bot, cord, tassel], 'main')
    return prop('lantern_paper', 'timber', 220, [p],
                [anchor('hang', 0, (0, 0, 0)), anchor('light', 0, (0, 0, -0.42), color='#ff9a3c', intensity=1.0, range=8.0)],
                {'collider': 'none', 'hanging': True, 'size': 'small',
                 'uses': ['strings of 3-7 across Guild Row and the Koi Bridge', 'eaves of Hearthstead', 'jetty posts'],
                 'notes': 'origin is the hang point; swing about it; emissive paper is the glow'})

def iron_lantern(name='lantern_iron', standalone=True):
    ms = import_scan('wooden_lantern_01')
    for o in ms:
        for i, m in enumerate(o.data.materials):
            if 'glass' in m.name: m['glyph'] = 'glow'; o.data.materials[i] = M['glass']
    lamp = join(ms, 'lamp'); lamp['dec'] = 1
    # hang point at the top of the handle
    zmax = max((lamp.matrix_world @ v.co).z for v in lamp.data.vertices)
    lamp.data.transform(Matrix.Translation((0, 0, -zmax))); lamp.data.update()
    if not standalone: return lamp
    return prop(name, 'timber', 520, [named(lamp, 'main')],
                [anchor('hang', 0, (0, 0, 0)), anchor('light', 0, (0, 0, -0.22), color='#ff9a3c', intensity=1.4, range=12.0)],
                {'collider': 'none', 'hanging': True, 'size': 'medium',
                 'uses': ['doorways (Guild Row: dark until that project is read)', 'the Waystone bracket', 'carried by the Ferrywoman'],
                 'notes': 'origin is the handle top; glass is emissive (raise emissiveIntensity when lit)'})

def post_lantern():
    post = box((0.16, 0.16, 2.7), loc=(0, 0, 1.35), mat=M['oak'], jitter=0.01, seed=3)
    arm = box((0.62, 0.1, 0.1), loc=(0.3, 0, 2.48), mat=M['oak'])
    brace = box((0.5, 0.07, 0.07), loc=(0.17, 0, 2.27), rot=(0, math.radians(42), 0), mat=M['oak'])
    cap = cyl(0.13, 0.08, 4, loc=(0, 0, 2.74), rot=(0, 0, math.radians(45)), mat=M['oak_dark'], r2=0.02)
    foot = box((0.4, 0.4, 0.12), loc=(0, 0, 0.06), mat=M['stone'], jitter=0.02, seed=4)
    hook = tube([(0.55, 0, 2.43), (0.55, 0, 2.33), (0.55, 0.03, 2.3)], 0.012, 4, M['iron'])
    p = part([post, arm, brace, cap, foot, hook], 'main')
    lamp = iron_lantern(standalone=False); lamp.location = (0.55, 0, 2.3); lamp['pivot'] = 1
    return prop('lantern_post', 'timber', 640, [p, lamp],
                [anchor('light', 0, (0.55, 0, 2.08), color='#ff9a3c', intensity=1.6, range=16.0)],
                {'collider': {'type': 'cylinder', 'radius': 0.22, 'height': 2.8}, 'size': 'large',
                 'uses': ['path markers along the Lakeside Loop every 30-40 m', 'each landmark stop (one warm light each)', 'jetty end'],
                 'notes': 'the lamp is a child node (lantern_post.lamp) pivoting at its hook for wind sway'})

# --- signs -----------------------------------------------------------
def arrow_board(length, h=0.24, t=0.045, seed=0):
    """A plank with a pointed end along +X (origin at the post end)."""
    bm = bmesh.new(); r = random.Random(seed)
    pts = [(0, -h / 2), (length - h * 0.55, -h / 2), (length, 0), (length - h * 0.55, h / 2), (0, h / 2)]
    top = [bm.verts.new((x, -t / 2, z + r.uniform(-0.004, 0.004))) for x, z in pts]
    bot = [bm.verts.new((x, t / 2, z)) for x, z in pts]
    bm.faces.new(top); bm.faces.new(list(reversed(bot)))
    for i in range(len(pts)):
        j = (i + 1) % len(pts); bm.faces.new((top[j], top[i], bot[i], bot[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj('board', bm); set_mat(o, M['board']); return o

def signpost():
    post = box((0.13, 0.13, 2.5), loc=(0, 0, 1.25), mat=M['oak'], jitter=0.008, seed=8)
    cap = cyl(0.11, 0.1, 4, loc=(0, 0, 2.55), rot=(0, 0, math.radians(45)), mat=M['oak_dark'], r2=0.01)
    parts = [post, cap]; anchors = []
    for i, (z, ang, ln) in enumerate(((2.2, 20, 1.0), (1.88, 160, 0.9), (1.56, 75, 0.85))):
        b = arrow_board(ln, seed=i); b.location = (0.07, 0, z)
        b.rotation_euler = (0, 0, 0); bake_xform(b)
        b.data.transform(Matrix.Rotation(math.radians(ang), 4, 'Z')); parts.append(b)
        nail = cyl(0.015, 0.06, 6, loc=Matrix.Rotation(math.radians(ang), 4, 'Z') @ Vector((0.16, 0, z)), rot=(0, 0, 0), mat=M['iron'])
        nail.rotation_euler = (math.radians(90), 0, math.radians(ang)); parts.append(nail)
        c = Matrix.Rotation(math.radians(ang), 4, 'Z') @ Vector((0.07 + ln * 0.45, 0, z))
        for side, sgn in (('front', -1), ('back', 1)):
            nrm = Matrix.Rotation(math.radians(ang), 3, 'Z') @ Vector((0, sgn, 0))
            pos = c + nrm * 0.024
            anchors.append(anchor('text', len(anchors), pos, normal=list(nrm), right=list(Matrix.Rotation(math.radians(ang), 3, 'Z') @ Vector((-sgn, 0, 0))),
                                  width=round(ln * 0.8, 3), height=0.18, board=i, side=side))
    p = part(parts, 'main')
    return prop('signpost', 'timber', 420, [p], anchors,
                {'collider': {'type': 'cylinder', 'radius': 0.12, 'height': 2.6},
                 'uses': ['every path fork (glyph arrows naming the next stop)', 'Waystone Rise trailhead'],
                 'notes': 'three blank arrow boards; rotate a board by turning the whole post, or write any direction text on the faces. '
                          'Text anchors: right = reading direction, normal = face normal (Y-up prop space)'})

def hanging_sign():
    post = box((0.14, 0.14, 2.6), loc=(0, 0, 1.3), mat=M['oak'], jitter=0.008, seed=9)
    arm = box((0.95, 0.09, 0.09), loc=(0.45, 0, 2.45), mat=M['oak'])
    brace = box((0.55, 0.06, 0.06), loc=(0.2, 0, 2.22), rot=(0, math.radians(45), 0), mat=M['oak'])
    foot = box((0.36, 0.36, 0.1), loc=(0, 0, 0.05), mat=M['stone'], jitter=0.02)
    p = part([post, arm, brace, foot], 'main')
    board = box((0.72, 0.045, 0.46), loc=(0, 0, -0.38), mat=M['board'], jitter=0.005)
    rim = box((0.76, 0.05, 0.05), loc=(0, 0, -0.14), mat=M['oak_dark'])
    chains = [tube([(sx, 0, 0), (sx, 0, -0.12)], 0.008, 4, M['iron']) for sx in (-0.3, 0.3)]
    for c in chains: bake_xform_later.append(c)
    hb = part([board, rim] + chains, 'board', pivot=1); hb.location = (0.5, 0, 2.4)
    anchors = [anchor('text', 0, (0.5, -0.026, 2.02), normal=[0, -1, 0], right=[1, 0, 0], width=0.62, height=0.36, side='front'),
               anchor('text', 1, (0.5, 0.026, 2.02), normal=[0, 1, 0], right=[-1, 0, 0], width=0.62, height=0.36, side='back')]
    return prop('sign_hanging', 'timber', 360, [p, hb], anchors,
                {'collider': {'type': 'cylinder', 'radius': 0.12, 'height': 2.7},
                 'uses': ['guild sign at each Guild Row shop (project title on the board)', 'Hearthstead gate', 'inn-style marker at the jetty'],
                 'notes': 'the board is a child node (sign_hanging.board) hung from the arm end, so it can swing; text anchors are at rest pose'})

def notice_board():
    legs = [box((0.12, 0.12, 2.1), loc=(sx, 0, 1.05), mat=M['oak'], jitter=0.008, seed=int(sx * 10)) for sx in (-0.7, 0.7)]
    panel = box((1.3, 0.05, 0.9), loc=(0, 0, 1.35), mat=M['board'], jitter=0.004)
    frame = [box((1.42, 0.07, 0.07), loc=(0, -0.01, z), mat=M['oak_dark']) for z in (0.87, 1.83)]
    roof = [box((1.7, 0.42, 0.04), loc=(0, sy * 0.17, 2.16), rot=(sy * math.radians(28), 0, 0), mat=M['oak_dark'], jitter=0.005) for sy in (-1, 1)]
    p = part(legs + [panel] + frame + roof, 'main')
    return prop('notice_board', 'timber', 220, [p],
                [anchor('text', 0, (0, -0.027, 1.35), normal=[0, -1, 0], right=[1, 0, 0], width=1.2, height=0.8, side='front')],
                {'collider': {'type': 'box', 'size': [1.6, 0.4, 2.3]},
                 'uses': ['Codex entry / notes at Hearthstead', 'quest-log style board at Guild Row', 'credits board by the jetty'],
                 'notes': 'one blank panel facing -Z in Y-up space'})

# --- fences ------------------------------------------------------------
def fence_rail():
    posts = [box((0.13, 0.13, 1.2), loc=(x, 0, 0.6), rot=(R.uniform(-.04, .04), R.uniform(-.04, .04), R.uniform(0, 1)), mat=M['oak'], jitter=0.015, seed=i)
             for i, x in enumerate((-1.0, 1.0))]
    rails = []
    for z in (0.5, 0.92):
        pts = [(-1.08, 0, z + R.uniform(-.03, .03)), (0, 0.02, z + R.uniform(-.04, .02)), (1.08, 0, z + R.uniform(-.03, .03))]
        rails.append(tube(pts, [0.05, 0.055, 0.045], 5, M['oak']))
    p = part(posts + rails, 'main')
    return prop('fence_rail', 'timber', 120, [p],
                [anchor('joint', 0, (-1.0, 0, 0)), anchor('joint', 1, (1.0, 0, 0))],
                {'collider': {'type': 'box', 'size': [2.15, 0.2, 1.1]},
                 'uses': ['Hearthstead paddock (the palfrey)', 'field edges', 'along the falls path'],
                 'notes': '2 m section, posts at x = -1 and +1 (anchors); chain sections end to end, rotate freely about a joint'})

def fence_wattle():
    stakes = [cyl(0.03, 1.0, 4, loc=(x, 0, 0.5), mat=M['bark'], r2=0.022) for x in [-1 + i * 0.4 for i in range(6)]]
    weaves = []
    for j in range(6):
        z = 0.2 + j * 0.12; ph = j % 2
        pts = [(-1.04 + i * 0.16, 0.03 * math.cos((i / 2.5 + ph) * math.pi), z + 0.01 * math.sin(i)) for i in range(14)]
        weaves.append(tube(pts, 0.017, 3, M['bark'], caps=(False, False)))
    p = part(stakes + weaves, 'main')
    return prop('fence_wattle', 'timber', 560, [p],
                [anchor('joint', 0, (-1.0, 0, 0)), anchor('joint', 1, (1.0, 0, 0))],
                {'collider': {'type': 'box', 'size': [2.1, 0.15, 0.9]},
                 'uses': ['Hearthstead vegetable plot', 'pell yard edge at Guild Row', 'sheep-fold look on the Moonring meadow'],
                 'notes': 'woven hurdle, 2 m; reads as the timber glyph `- =` bands'})

# --- containers ---------------------------------------------------------
def lathe(profile, segs, mat, cap_top=True, cap_bot=True):
    """Revolve [(radius, z)] about Z."""
    bm = bmesh.new(); rings = []
    if profile[0][0] == 0: profile = profile[1:]      # a zero radius closes with a cap instead
    if profile[-1][0] == 0: profile = profile[:-1]
    for r, z in profile:
        rings.append([bm.verts.new((math.cos(2 * math.pi * k / segs) * r, math.sin(2 * math.pi * k / segs) * r, z)) for k in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segs): bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    if cap_bot: bm.faces.new(list(reversed(rings[0])))
    if cap_top: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj('lathe', bm); set_mat(o, mat)
    for f in o.data.polygons: f.use_smooth = True
    return o

def scan_proxy(scan_name, profile, segs, extra=()):
    """A clean low shell (lathe) to bake a scan onto: the scan parts become
    bake-only highs (hionly), so thin staves never get decimated into holes."""
    ms = import_scan(scan_name)
    for o in ms: o['hionly'] = 1; o.pop('dec', None)
    low = lathe(profile, segs, M['oak']); low['proxy'] = 1
    for e in extra: e['proxy'] = 1
    return low, ms

def barrel():
    # profile fitted to wine_barrel_01: 0.87 m tall, 0.37 m belly, 0.30 m heads (inset lids)
    prof = [(0.0, 0.05), (0.27, 0.05), (0.30, 0.02), (0.31, 0.0)] + \
           [(0.31 + 0.065 * math.sin(math.pi * z / 0.87), z) for z in (0.12, 0.25, 0.37, 0.5, 0.62, 0.75)] + [(0.31, 0.87), (0.30, 0.85), (0.27, 0.82), (0.0, 0.82)]
    low, ms = scan_proxy('wine_barrel_01', prof, 16)
    low.name = 'main'
    return prop('barrel', 'timber', 420, [low] + ms, [],
                {'collider': {'type': 'cylinder', 'radius': 0.37, 'height': 0.87}, 'scale': [0.85, 1.1],
                 'uses': ['by Guild Row doorways', 'the jetty (with crates)', 'rain barrel at Hearthstead'],
                 'notes': 'Poly Haven wine_barrel_01 (CC0) baked onto a clean lathe shell'})

def crate():
    parts = []
    s = 0.7
    for (sx, sy, sz) in ((1, 1, 0.06), (1, 0.06, 1), (0.06, 1, 1)):
        for k in (-1, 1):
            off = Vector(((sx < 0.1) * k, (sy < 0.1) * k, (sz < 0.1) * k)) * (s / 2 - 0.03)
            parts.append(box((sx * s - 0.0, sy * s - 0.0, sz * s - 0.0), loc=off + Vector((0, 0, s / 2)), mat=M['oak'], jitter=0.004, seed=len(parts)))
    for k in (-1, 1):
        for j in (-1, 1):   # corner battens and a diagonal brace on two faces
            parts.append(box((0.07, 0.07, s + 0.01), loc=(k * (s / 2 - 0.01), j * (s / 2 - 0.01), s / 2), mat=M['oak_dark']))
        parts.append(box((0.06, 0.03, s * 1.25), loc=(0, k * (s / 2 + 0.012), s / 2), rot=(0, math.radians(45), 0), mat=M['oak_dark']))
    return prop('crate', 'timber', 160, [part(parts, 'main')], [],
                {'collider': {'type': 'box', 'size': [0.72, 0.72, 0.72]}, 'scale': [0.7, 1.1], 'stackable': True,
                 'uses': ['stacks of 2-4 on the jetty', 'Guild Row workshop yards', 'beside the cart']})

def chest():
    ms = import_scan('wooden_crate_01')
    return prop('crate_long', 'timber', 380, [part(ms, 'main', dec=1)], [],
                {'collider': {'type': 'box', 'size': [0.84, 0.42, 0.34]},
                 'uses': ['lidded tool box at Guild Row', 'in the boat', 'on the cart bed'],
                 'notes': 'Poly Haven wooden_crate_01 (CC0)'})

def bucket(standalone=True):
    if not standalone:
        ms = import_scan('wooden_bucket_01'); return join(ms, 'bucket')
    prof = [(0.0, 0.02), (0.135, 0.02), (0.14, 0.0), (0.175, 0.33), (0.16, 0.33), (0.135, 0.06), (0.0, 0.06)]
    low, ms = scan_proxy('wooden_bucket_01', prof, 12)
    handle = tube([(-0.175, 0, 0.3)] + [(math.cos(a) * -0.175, 0, 0.3 + math.sin(a) * 0.22) for a in [i * math.pi / 6 for i in range(1, 6)]] + [(0.175, 0, 0.3)], 0.006, 3, M['iron'])
    handle['proxy'] = 1
    low.name = 'main'; low['proxy'] = 1; flush()
    body = join([low, handle], 'main'); body['proxy'] = 1
    return prop('bucket', 'timber', 200, [body] + ms, [],
                {'collider': 'none', 'uses': ['by the well', 'Hearthstead door', 'jetty'], 'notes': 'Poly Haven wooden_bucket_01 (CC0) baked onto a lathe shell'})

# --- cart ----------------------------------------------------------------
def wheel(r=0.55, w=0.08):
    rim = []
    n = 16
    pts = [(math.cos(2 * math.pi * i / n) * r, 0, math.sin(2 * math.pi * i / n) * r) for i in range(n + 1)]
    rim.append(tube(pts, 0.045, 4, M['oak_dark'], caps=(False, False)))
    tyre = [(math.cos(2 * math.pi * i / n) * (r + 0.035), 0, math.sin(2 * math.pi * i / n) * (r + 0.035)) for i in range(n + 1)]
    rim.append(tube(tyre, 0.022, 4, M['iron'], caps=(False, False)))
    hub = cyl(0.09, 0.2, 8, rot=(math.radians(90), 0, 0), mat=M['oak_dark']); rim.append(hub)
    for i in range(8):
        a = 2 * math.pi * i / 8
        rim.append(box((0.04, 0.035, r - 0.05), loc=(math.cos(a) * r / 2, 0, math.sin(a) * r / 2), rot=(0, -a + math.pi / 2, 0), mat=M['oak']))
    flush()
    return join(rim, 'wheel')

def cart():
    parts = []
    L_, W_, H = 1.6, 1.0, 0.75
    for i in range(5):   # bed planks
        parts.append(box((L_, W_ / 5 - 0.012, 0.04), loc=(0, -W_ / 2 + (i + 0.5) * W_ / 5, H), mat=M['oak'], jitter=0.004, seed=i))
    for sy in (-1, 1):   # side boards and stakes
        for j in range(2): parts.append(box((L_, 0.035, 0.15), loc=(0, sy * W_ / 2, H + 0.12 + j * 0.18), mat=M['oak'], jitter=0.004, seed=10 + j))
        for x in (-0.75, 0, 0.75): parts.append(box((0.06, 0.06, 0.46), loc=(x, sy * (W_ / 2 + 0.04), H + 0.2), mat=M['oak_dark']))
        parts.append(box((L_ + 1.5, 0.08, 0.08), loc=(0.55, sy * 0.36, H - 0.07), rot=(0, math.radians(-4), 0), mat=M['oak_dark']))   # shafts
    for sx in (-1, 1): parts.append(box((0.035, W_, 0.3), loc=(sx * L_ / 2, 0, H + 0.17), mat=M['oak'], jitter=0.004))
    parts.append(cyl(0.04, W_ + 0.3, 6, loc=(0, 0, 0.55), rot=(math.radians(90), 0, 0), mat=M['iron']))     # axle
    parts.append(box((0.08, 0.08, 0.5), loc=(-0.72, 0, 0.42), rot=(0, math.radians(15), 0), mat=M['oak_dark']))  # prop leg at the back
    for sy in (-1, 1):
        w = wheel(); w.location = (0, sy * (W_ / 2 + 0.16), 0.58); bake_xform(w); parts.append(w)
    p = part(parts, 'main')
    return prop('cart', 'timber', 1100, [p],
                [anchor('load', 0, (0, 0, H + 0.02))],
                {'collider': {'type': 'box', 'size': [3.2, 1.45, 1.2], 'offset': [0.5, 0, 0]},
                 'uses': ['Hearthstead yard (hay or barrels on it)', 'the road below Waystone Rise', 'Guild Row deliveries'],
                 'notes': 'shafts point +X in Blender (+X in Y-up); load anchor is the bed top'})

# --- furniture & structures --------------------------------------------
def bench():
    seat = box((1.6, 0.34, 0.07), loc=(0, 0, 0.45), mat=M['oak'], jitter=0.006, seed=21)
    legs = []
    for sx in (-0.6, 0.6):
        for sy in (-1, 1):
            legs.append(box((0.07, 0.07, 0.5), loc=(sx, sy * 0.11, 0.21), rot=(sy * math.radians(10), 0, 0), mat=M['oak_dark'], jitter=0.005))
        legs.append(box((0.06, 0.32, 0.06), loc=(sx, 0, 0.2), mat=M['oak_dark']))
    return prop('bench', 'timber', 150, [part([seat] + legs, 'main')],
                [anchor('seat', 0, (-0.4, 0, 0.49)), anchor('seat', 1, (0.4, 0, 0.49))],
                {'collider': {'type': 'box', 'size': [1.6, 0.36, 0.5]},
                 'uses': ['the "REST" bench (a floating word sits over it)', 'lake-view seats on the Lakeside Loop', 'Moonring meadow'],
                 'notes': 'seat anchors are where Folio sits when idle'})

def well():
    parts = []
    n = 12; r = 0.95
    for c in range(3):   # dry-stone ring, three courses, staggered
        for i in range(n):
            a = 2 * math.pi * (i + 0.5 * (c % 2)) / n
            parts.append(box((0.48, 0.32, 0.26), loc=(math.cos(a) * r, math.sin(a) * r, 0.13 + c * 0.27), rot=(0, 0, a + math.pi / 2),
                             mat=M['stone'], jitter=0.025, seed=c * 20 + i))
    parts.append(cyl(r - 0.12, 0.05, 12, loc=(0, 0, 0.35), mat=M['water']))
    for sx in (-1, 1):
        parts.append(box((0.14, 0.14, 2.3), loc=(sx * 1.05, 0, 1.15), mat=M['oak'], jitter=0.01, seed=40 + sx))
    parts.append(box((2.4, 0.1, 0.1), loc=(0, 0, 2.18), mat=M['oak_dark']))
    for sy in (-1, 1):   # gable roof, thatch boards
        parts.append(box((2.6, 0.95, 0.07), loc=(0, sy * 0.38, 2.45), rot=(sy * math.radians(35), 0, 0), mat=M['thatch'], jitter=0.01, seed=50 + sy))
    parts.append(box((2.65, 0.1, 0.1), loc=(0, 0, 2.72), mat=M['oak_dark']))
    parts.append(cyl(0.09, 2.15, 8, loc=(0, 0, 1.62), rot=(0, math.radians(90), 0), mat=M['oak_dark']))    # windlass drum
    crank = [(1.12, 0, 1.62), (1.24, 0, 1.62), (1.24, 0, 1.38), (1.38, 0, 1.38)]
    parts.append(tube(crank, 0.018, 4, M['iron']))
    parts.append(cyl(0.012, 1.0, 4, loc=(0.1, 0, 1.08), mat=M['rope']))
    b = bucket(standalone=False); b.location = (0.1, 0, 0.42); bake_xform(b); b['dec'] = 1
    main = part(parts, 'main')
    return prop('well', 'timber', 950, [main, named(b, 'bucket')],
                [anchor('interact', 0, (0, -1.2, 0.9))],
                {'collider': {'type': 'cylinder', 'radius': 1.15, 'height': 2.8},
                 'uses': ['Hearthstead yard centrepiece', 'Guild Row square'],
                 'notes': 'bucket is a separate child node (well.bucket) so it can be lowered'})

def haystack():
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=1.0)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.25], context='VERTS')
    for v in bm.verts:
        v.co.z = (v.co.z + 0.25) * 1.35; v.co.x *= 1.05
        q = v.co * 1.7
        v.co += v.co.normalized() * noise.noise(q) * 0.08
    o = mesh_obj('hay', bm); set_mat(o, M['hay'])
    bmesh_fill = None
    stake = cyl(0.03, 0.5, 5, loc=(0.05, 0.05, 1.85), mat=M['bark'], r2=0.015)
    ties = [tube([(math.cos(a) * 0.9, math.sin(a) * 0.9, 0.55), (math.cos(a) * 0.5, math.sin(a) * 0.5, 1.35), (0, 0, 1.68)], 0.015, 3, M['rope']) for a in (0.3, 2.4, 4.4)]
    return prop('haystack', 'timber', 320, [part([o, stake] + ties, 'main')], [],
                {'collider': {'type': 'cylinder', 'radius': 1.0, 'height': 1.7}, 'scale': [0.8, 1.2],
                 'uses': ['Hearthstead fields in twos and threes', 'Moonring meadow edge']})

def straw_bundle():
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.15, radius2=0.15, depth=0.9)
    for v in bm.verts:
        f = 1.0 + 0.35 * (abs(v.co.z) * 2) ** 2; v.co.x *= f; v.co.y *= f
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.5], cuts=2)
    for v in bm.verts:
        if abs(v.co.z) < 0.36: f = 0.82; v.co.x *= f; v.co.y *= f
    o = mesh_obj('sheaf', bm); set_mat(o, M['straw']); o.location = (0, 0, 0.45)
    ties = [cyl(0.13, 0.035, 10, loc=(0, 0, 0.45 + z), mat=M['rope']) for z in (-0.11, 0.11)]
    bake_xform_later.append(o)
    return prop('straw_bundle', 'timber', 200, [part([o] + ties, 'main')], [],
                {'collider': {'type': 'cylinder', 'radius': 0.2, 'height': 0.9}, 'sliceable': True,
                 'uses': ['the pell yard slash targets (easter egg 6.4): stand on end on the pell post spikes or on the ground'],
                 'notes': 'stands upright; for the slash game, cut it in the shader or swap for two halves at the hit height'})

def pell_post():
    post = cyl(0.11, 1.9, 8, loc=(0, 0, 0.95), mat=M['oak'], r2=0.1)
    wrap = cyl(0.17, 0.9, 10, loc=(0, 0, 1.3), mat=M['straw'], r2=0.16)
    ties = [cyl(0.175, 0.03, 10, loc=(0, 0, z), mat=M['rope']) for z in (0.95, 1.3, 1.65)]
    arm = box((0.9, 0.07, 0.07), loc=(0, 0, 1.55), mat=M['oak_dark'])
    base = [box((0.9, 0.12, 0.12), loc=(0, 0, 0.06), rot=(0, 0, a), mat=M['oak_dark']) for a in (0, math.pi / 2)]
    return prop('pell_post', 'timber', 260, [part([post, wrap, arm] + ties + base, 'main')],
                [anchor('target', 0, (0, 0, 1.3))],
                {'collider': {'type': 'cylinder', 'radius': 0.25, 'height': 1.9},
                 'uses': ['Guild Row pell yard (click to start the slash test)'],
                 'notes': 'target anchor is the straw wrap centre'})

def banner_pole():
    pole = cyl(0.045, 3.6, 8, loc=(0, 0, 1.8), mat=M['oak_dark'], r2=0.035)
    bar = cyl(0.025, 0.9, 6, loc=(0, -0.0, 3.3), rot=(0, math.radians(90), 0), mat=M['oak_dark'])
    fin = cyl(0.06, 0.16, 6, loc=(0, 0, 3.66), mat=M['iron'], r2=0.0)
    p = part([pole, bar, fin], 'main')
    # the cloth: a swallow-tailed heraldic banner, subdivided for sway
    bm = bmesh.new(); W, H, nx, nz = 0.8, 1.6, 4, 8
    vs = [[bm.verts.new((-W / 2 + W * i / nx, 0.02 * math.sin(i * 1.7 + j * 0.6), -H * j / nz)) for i in range(nx + 1)] for j in range(nz + 1)]
    for j in range(nz):
        for i in range(nx):
            if j == nz - 1 and i in (nx // 2 - 1, nx // 2): continue   # the swallow-tail notch
            bm.faces.new((vs[j][i], vs[j + 1][i], vs[j + 1][i + 1], vs[j][i + 1]))
    vs[nz][nx // 2].co.z += H / nz * 0.9
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    cl = mesh_obj('cloth', bm); set_mat(cl, M['red'])
    sol = cl.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.012; apply_all(cl)
    # a bone-coloured border stitch: faces near the edge
    cl.data.materials.append(M['bone'])
    for f in cl.data.polygons:
        c = f.center
        if abs(c.x) > W / 2 - W / nx * 0.6 or c.z > -H / nz * 0.8 or (c.z < -H + H / nz and abs(c.x) > W / nx): f.material_index = 1
    cl.location = (0, 0, 3.28); cl['pivot'] = 1
    return prop('banner_pole', 'timber', 260, [p, cl], [],
                {'collider': {'type': 'cylinder', 'radius': 0.08, 'height': 3.6},
                 'uses': ['Beacon Keep approach (owner heraldry)', 'Koi Bridge ends', 'Guild Row entrance'],
                 'notes': 'heraldic-red cloth with a bone border; banner_pole.cloth pivots at the crossbar for wind sway (vertex shader on the cloth node)'})

def bunting():
    L_ = 6.0; sag = 0.45; n = 10
    pts = [(L_ * i / 16, 0, -sag * 4 * (i / 16) * (1 - i / 16)) for i in range(17)]
    rope = tube(pts, 0.008, 3, M['rope'], caps=(False, False))
    flags = []
    bm = bmesh.new()
    for k in range(n):
        x = L_ * (k + 0.5) / n; z = -sag * 4 * (x / L_) * (1 - x / L_)
        a = bm.verts.new((x - 0.16, 0, z)); b = bm.verts.new((x + 0.16, 0, z)); c = bm.verts.new((x, 0.01, z - 0.38))
        f = bm.faces.new((a, c, b)); f.material_index = k % 2
    fo = mesh_obj('flags', bm); fo.data.materials.append(M['red']); fo.data.materials.append(M['bone'])
    sol = fo.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.008; apply_all(fo)
    return prop('bunting', 'timber', 140, [part([rope, fo], 'main')],
                [anchor('end', 0, (0, 0, 0)), anchor('end', 1, (L_, 0, 0))],
                {'collider': 'none', 'hanging': True,
                 'uses': ['across Guild Row street (heraldic red, plan 3.3)', 'between lantern posts at the Koi Bridge'],
                 'notes': '6 m span along +X from the origin; scale X to fit, or chain them; ends are the tie points'})

def boat():
    # a clinker rowing boat lofted from U-shaped sections
    Lb, nx, ny = 3.6, 10, 6
    bm = bmesh.new(); rows = []
    for i in range(nx + 1):
        t = i / nx; x = -Lb / 2 + Lb * t
        w = 0.62 * math.sin(math.pi * (0.06 + 0.88 * t)) ** 0.8 + (0.08 if t < 0.5 else 0.0) * (1 - t * 2)   # wider stern
        d = 0.45 * (0.55 + 0.45 * math.sin(math.pi * t)); sheer = 0.12 * (2 * t - 1) ** 2
        row = []
        for j in range(ny + 1):
            a = math.pi * j / ny
            y = -math.cos(a) * w; z = -math.sin(a) * d * (1 if 0 < j < ny else 0) + 0.62 + sheer
            if 0 < j < ny: z = 0.62 + sheer - math.sin(a) ** 0.7 * d
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    for i in range(nx):
        for j in range(ny):
            bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
    bm.faces.new([rows[0][j] for j in range(ny + 1)])   # transom
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    rim = [[tuple(rows[i][j].co) for i in range(nx + 1)] for j in (0, ny)]
    hull = mesh_obj('hull', bm); set_mat(hull, M['oak_dark'])
    sol = hull.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.04; apply_all(hull)
    gun = [tube([(x, y, z + 0.01) for x, y, z in line], 0.03, 4, M['oak']) for line in rim]
    seats = [box((0.25, 1.0 * (0.62 * math.sin(math.pi * (0.06 + 0.88 * ((x + Lb / 2) / Lb))) ** 0.8) * 2 - 0.08, 0.04), loc=(x, 0, 0.42), mat=M['oak']) for x in (-0.9, 0.1, 0.9)]
    oars = [tube([(-1.0, sy * 0.5, 0.75), (1.2, sy * 0.75, 0.48)], 0.025, 4, M['oak']) for sy in (-1, 1)]
    blades = [box((0.45, 0.13, 0.02), loc=(1.25, sy * 0.76, 0.47), rot=(0, 0, sy * 0.11), mat=M['oak']) for sy in (-1, 1)]
    return prop('boat', 'timber', 760, [part([hull] + gun + seats + oars + blades, 'main')],
                [anchor('seat', 0, (-0.9, 0, 0.46)), anchor('seat', 1, (0.9, 0, 0.46)), anchor('waterline', 0, (0, 0, 0.3))],
                {'collider': {'type': 'box', 'size': [3.7, 1.35, 0.8]},
                 'uses': ["the Ferrywoman's boat at Hearth jetty (stern seat anchor 0)", 'beached by the Mere'],
                 'notes': 'bow +X; waterline anchor: put it at the water height to float; the hull is open (do not cull back faces)'})

# ================================================================== STONE KIT
def standing_stone(name, size, seed, taper):
    s = stone(size, seed, voxel=0.035, taper=taper, wobble=0.06, mat=M['stone'])
    s.location = (0, 0, size[2] / 2 - 0.12); bake_xform(s)
    return prop(name, 'stone', 340, [named(s, 'main')], [],
                {'collider': {'type': 'box', 'size': [size[0], size[1], size[2]]}, 'scale': [0.7, 1.3],
                 'uses': ['the Moonring (9 on a 14 m ring; it has its own, these are outliers)', 'path edges on Waystone Rise', 'lake shore'],
                 'notes': 'sunk 0.12 m below the origin; lean it a few degrees when placing'})

def cairn():
    parts = []
    z = 0.0
    for i, (w, h) in enumerate(((0.9, 0.32), (0.75, 0.28), (0.62, 0.26), (0.5, 0.22), (0.38, 0.2), (0.26, 0.17))):
        s = stone((w, w * 0.85, h), 60 + i, voxel=0.022, chips=1.3, bevel=0.08, wobble=0.04, strata=False)
        s.location = (R.uniform(-.04, .04), R.uniform(-.04, .04), z + h / 2); s.rotation_euler = (R.uniform(-.1, .1), R.uniform(-.1, .1), R.uniform(0, 6))
        bake_xform(s); parts.append(s); z += h * 0.88
    for i in range(4):
        w = R.uniform(0.25, 0.4)
        s = stone((w, w * 0.8, w * 0.55), 80 + i, voxel=0.02, chips=1.3, wobble=0.04, strata=False)
        a = i * 1.6; s.location = (math.cos(a) * 0.6, math.sin(a) * 0.6, w * 0.2); s.rotation_euler = (R.uniform(0, 1), R.uniform(0, 1), R.uniform(0, 6))
        bake_xform(s); parts.append(s)
    p = part(parts, 'main', dec=1); set_mat(p, M['stone_rough'])
    return prop('cairn', 'stone', 520, [p], [anchor('top', 0, (0, 0, z))],
                {'collider': {'type': 'cylinder', 'radius': 0.55, 'height': z},
                 'uses': ['trail markers on the ridge path to Chronicle Tower', 'beside the Beacon Keep road'],
                 'notes': 'top anchor: a candle or a rune spark can sit there'})

RUNE_STROKES = {   # a few Elder Futhark letters as polylines in a unit box (x -0.5..0.5, z 0..1)
    'ansuz': [[(-0.2, 1), (-0.2, 0)], [(-0.2, 0.9), (0.25, 0.65)], [(-0.2, 0.65), (0.25, 0.4)]],
    'raido': [[(-0.2, 1), (-0.2, 0)], [(-0.2, 1), (0.2, 0.78), (-0.2, 0.55)], [(-0.2, 0.55), (0.22, 0)]],
    'kenaz': [[(0.2, 0.85), (-0.15, 0.5), (0.2, 0.15)]],
    'algiz': [[(0, 0), (0, 1)], [(0, 0.55), (-0.3, 0.95)], [(0, 0.55), (0.3, 0.95)]],
    'tiwaz': [[(0, 0), (0, 1)], [(-0.3, 0.7), (0, 1), (0.3, 0.7)]],
}
def rune_marker(name, rune, seed):
    h = 1.1
    s = stone((0.5, 0.32, h), seed, voxel=0.022, taper=0.15, wobble=0.03, mat=M['stone'])
    s.location = (0, 0, h / 2 - 0.08); bake_xform(s)
    # the rune: thin emissive bars set just proud of the front face (fills the carved look in the glyph pass)
    front = min(v.co.y for v in s.data.vertices if abs(v.co.x) < 0.1 and 0.4 < v.co.z < 0.7)
    bars = []
    for stroke in RUNE_STROKES[rune]:
        for a, b in zip(stroke, stroke[1:]):
            pa = Vector((a[0] * 0.36, front - 0.004, 0.36 + a[1] * 0.42)); pb = Vector((b[0] * 0.36, front - 0.004, 0.36 + b[1] * 0.42))
            d = pb - pa; c = (pa + pb) / 2
            bx = box((0.035, 0.03, d.length + 0.03), loc=c, rot=(0, math.atan2(d.x, d.z), 0), mat=M['rune']); bars.append(bx)
    flush()
    r_ = join(bars, 'rune')
    return prop(name, 'stone', 360, [named(s, 'main'), r_],
                [anchor('light', 0, (0, front - 0.25, 0.6), color='#f2b23a', intensity=0.6, range=4.0),
                 anchor('interact', 0, (0, front - 0.6, 0.0))],
                {'collider': {'type': 'box', 'size': [0.5, 0.34, h]},
                 'uses': ['marks each discoverable easter egg', 'stop markers where a landmark trail begins', 'the Moonring altar approach'],
                 'notes': 'rune-gold emissive strokes (separate node %s.rune) - plan rule: runes glow only when lit, so drive its emissiveIntensity 0 -> 1' % name})

def flagstones():
    parts = []
    rr = random.Random(12)
    for i, (x, y, w, h) in enumerate(((-0.55, -0.5, 0.95, 0.85), (0.5, -0.55, 0.9, 0.75), (-0.6, 0.45, 0.8, 0.95), (0.42, 0.38, 1.0, 0.9), (0.0, 1.25, 0.7, 0.55))):
        s = stone((w, h, 0.14), 100 + i, voxel=0.025, chips=0.7, bevel=0.03, wobble=0.05, strata=False)
        s.location = (x, y, -0.03 + rr.uniform(-0.02, 0.02)); s.rotation_euler = (rr.uniform(-.03, .03), rr.uniform(-.03, .03), rr.uniform(-.1, .1))
        bake_xform(s); parts.append(s)
    p = part(parts, 'main', dec=1); set_mat(p, M['flag'])
    return prop('flagstones', 'stone', 300, [p], [],
                {'collider': 'none', 'walkable': True, 'uses': ['door steps, yard paving and path patches (rotate and overlap)', 'under the well and benches'],
                 'notes': 'about 2 x 2.4 m patch, tops at z = 0.04'})

def rocks():
    keep = [('rock_moss_set_01', 'rock_moss_set_01_rock03'), ('rock_moss_set_01', 'rock_moss_set_01_rock06'), ('rock_moss_set_01', 'rock_moss_set_01_rock04'),
            ('rock_moss_set_02', 'rock_moss_set_02_rock08'), ('rock_moss_set_02', 'rock_moss_set_02_rock13'), ('rock_moss_set_02', 'rock_moss_set_02_rock11')]
    for i, (src, n) in enumerate(keep):
        ms = import_scan(src, keep=[n]); o = ms[0]
        for m in o.data.materials: m['glyph'] = 'rough_rock'; cool_scan(m)
        # centre on its footprint, sit the bottom slightly below the ground
        vs = [v.co for v in o.data.vertices]
        cx = (min(v.x for v in vs) + max(v.x for v in vs)) / 2; cy = (min(v.y for v in vs) + max(v.y for v in vs)) / 2; z0 = min(v.z for v in vs)
        hgt = max(v.z for v in vs) - z0
        o.data.transform(Matrix.Translation((-cx, -cy, -z0 - hgt * 0.12)))
        sz = [max(v.co[k] for v in o.data.vertices) - min(v.co[k] for v in o.data.vertices) for k in range(3)]
        prop('rock_%s' % 'abcdef'[i], 'stone', 220, [named(o, 'main')], [],
             {'collider': {'type': 'box', 'size': [round(sz[0], 2), round(sz[1], 2), round(sz[2] * 0.88, 2)]}, 'scale': [0.5, 2.5],
              'uses': ['scatter on slopes, shores and around landmarks (6 shapes; scale 0.5-2.5 and rotate)'],
              'notes': 'Poly Haven %s (CC0), decimated and baked; 12%% sunk below the origin' % src})

def fire_pit():
    ms = import_scan('stone_fire_pit')
    o = ms[0]; z0 = min(v.co.z for v in o.data.vertices); o.data.transform(Matrix.Translation((0, 0, -z0 - 0.03)))
    for m in o.data.materials: m['glyph'] = 'rough_rock'
    logs = []
    for i in range(4):
        a = i * math.pi / 2 + 0.3
        logs.append(tube([(math.cos(a) * 0.45, math.sin(a) * 0.45, 0.06), (math.cos(a) * 0.05, math.sin(a) * 0.05, 0.32)], [0.06, 0.05], 6, M['bark']))
    ember = cyl(0.3, 0.06, 8, loc=(0, 0, 0.05), mat=M['ember']); flush()
    lg = join(logs + [ember], 'logs')
    return prop('fire_pit', 'stone', 520, [part([o], 'main', dec=1), lg],
                [anchor('light', 0, (0, 0, 0.5), color='#ff9a3c', intensity=1.8, range=14.0), anchor('fx', 0, (0, 0, 0.3), effect='fire')],
                {'collider': {'type': 'cylinder', 'radius': 0.72, 'height': 0.4},
                 'uses': ['Hearthstead yard', 'the Ferrywoman\'s camp on the jetty shore', 'pell yard'],
                 'notes': 'Poly Haven stone_fire_pit (CC0) + logs and an ember disc; fx anchor for the flame particles'})

# ================================================================== FOLIAGE KIT
def branch_tree(seed, trunk_h, trunk_r, levels, spread, droop, gnarl, mat, sides=7):
    """Recursive limbs as swept tubes. Returns (objects, tips) where tips are
    (position, direction, radius) of the outermost twigs for leaf placement."""
    rr = random.Random(seed); objs = []; tips = []
    def grow(p, d, length, r, lvl):
        n = max(3, int(length / 0.35) + 2)
        pts = [p.copy()]; rad = [r]; q = p.copy(); dd = d.copy()
        for i in range(1, n):
            t = i / (n - 1)
            # gnarl: bend with noise, droop with gravity at the outer levels
            w = Vector((noise.noise(q * 0.8 + Vector((seed, 0, 0))), noise.noise(q * 0.8 + Vector((0, seed, 0))), 0.3 * noise.noise(q * 0.8 + Vector((0, 0, seed)))))
            dd = (dd + w * gnarl - Vector((0, 0, droop * lvl * 0.15))).normalized()
            q = q + dd * length / (n - 1)
            pts.append(q.copy()); rad.append(r * (1 - 0.62 * t))
        objs.append(tube(pts, rad, max(3, sides - lvl * 2), mat, caps=(lvl == 0, True)))
        if lvl >= levels - 1:
            for i in range(1, len(pts) - 1, 2): tips.append((pts[i].copy(), dd.copy(), rad[i]))
        if lvl >= levels:
            tips.append((q.copy(), dd.copy(), rad[-1])); return
        kids = 3 if lvl == 0 else rr.choice((2, 3))
        for k in range(kids):
            t = rr.uniform(0.55, 0.95) if lvl else rr.uniform(0.72, 0.95)
            i = min(len(pts) - 1, int(t * (len(pts) - 1)))
            a = 2 * math.pi * (k + rr.random() * 0.5) / kids
            side = Vector((math.cos(a), math.sin(a), 0))
            nd = (dd * (1 - spread) + side * spread + Vector((0, 0, 0.15))).normalized()
            grow(pts[i], nd, length * rr.uniform(0.55, 0.75), rad[i] * 0.72, lvl + 1)
        if lvl > 0: tips.append((q.copy(), dd.copy(), rad[-1]))
    grow(Vector((0, 0, -0.1)), Vector((0, 0, 1)), trunk_h, trunk_r, 0)
    return objs, tips

def crown_cards(tips, rr, k, size, per=3, ks=None, centre=None):
    quads = []
    for p, d, r in tips:
        for j in range(per):
            off = Vector((rr.uniform(-1, 1), rr.uniform(-1, 1), rr.uniform(-0.4, 0.8))) * size * 0.35
            s = size * rr.uniform(0.75, 1.25)
            kk = rr.choice(ks) if ks else k
            quads.append((p + off, s, (rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), rr.uniform(0, 6.283)), kk))
    return quads

def tree(name, seed, trunk_h, trunk_r, levels, spread, droop, gnarl, mat, leaf_k, leaf_size, per, budget, meta, ks=None, roots=0, sides=7):
    rr = random.Random(seed)
    objs, tips = branch_tree(seed, trunk_h, trunk_r, levels, spread, droop, gnarl, mat, sides)
    for i in range(roots):   # root flare: short tubes diving into the ground
        a = 2 * math.pi * i / roots + rr.uniform(-.3, .3)
        objs.append(tube([(0, 0, 0.5), (math.cos(a) * trunk_r * 1.4, math.sin(a) * trunk_r * 1.4, 0.15), (math.cos(a) * trunk_r * 2.6, math.sin(a) * trunk_r * 2.6, -0.15)],
                         [trunk_r * 0.6, trunk_r * 0.45, trunk_r * 0.15], 5, mat))
    wood = part(objs, 'main')
    tips = [t for t in tips if t[0].z > trunk_h * 0.55] or tips   # keep the crown off the lower trunk
    allp = [t[0] for t in tips]
    c = sum(allp, Vector()) / len(allp)
    lv = cards(name + '.leaves', crown_cards(tips, rr, leaf_k, leaf_size, per, ks), leaf_k, crown=(c, 1.6))
    h = max(v.co.z for v in lv.data.vertices)
    meta = dict(meta); meta.setdefault('collider', {'type': 'cylinder', 'radius': round(trunk_r * 1.2, 2), 'height': round(trunk_h, 2)})
    meta['height'] = round(h, 2)
    return prop(name, 'foliage', budget, [wood, lv], [], meta, spacing=10)

def pine(name, seed, h, budget):
    rr = random.Random(seed)
    trunk = cyl(0.22, h, 7, loc=(0, 0, h / 2 - 0.1), mat=M['bark'], r2=0.03)
    quads = []
    tiers = 13
    for t in range(tiers):   # drooping tiers of needle cards, smaller towards the top
        f = t / (tiers - 1); z = 1.6 + f * (h - 2.0); rad = 2.0 * (1 - f) ** 1.1 + 0.3
        n = max(4, int(12 * (1 - f) + 4))
        for i in range(n):
            a = 2 * math.pi * (i + rr.random() * 0.4) / n
            c = Vector((math.cos(a) * rad * 0.5, math.sin(a) * rad * 0.5, z - rad * 0.12))
            quads.append((c, (rad * 1.05, rad * 0.75), (math.radians(-112 - rr.uniform(0, 15)), 0, a - math.pi / 2), TILES['pine']))
    flush()
    lv = cards(name + '.leaves', [(q[0], q[1], (q[2][0], 0, q[2][2]), q[3]) for q in quads], TILES['pine'], crown=(Vector((0, 0, h * 0.4)), 1.0))
    # pine cards are rotated about the card's own X: Euler XYZ gives tilt then yaw
    return prop(name, 'foliage', budget, [named(trunk, 'main'), lv], [],
                {'collider': {'type': 'cylinder', 'radius': 0.3, 'height': h}, 'height': h,
                 'uses': ['the ridge shelf around Chronicle Tower', 'the owl\'s pine near D', 'northern slopes in groups'],
                 'lod': 'LOD1 = %s_lod1 (fewer tiers)' % name}, spacing=10)

def bush(name, seed, k, r, budget, ks=None):
    rr = random.Random(seed)
    stems = [tube([(0, 0, -0.05), (math.cos(a) * r * 0.4, math.sin(a) * r * 0.4, r * 0.5), (math.cos(a) * r * 0.7, math.sin(a) * r * 0.7, r * 0.9)],
                  [0.03, 0.02, 0.01], 3, M['bark']) for a in [i * 2.1 for i in range(3)]]
    quads = []
    for i in range(int(40 * r) + 10):
        u = rr.uniform(0, 6.283); v = rr.uniform(0.1, 1.3)
        c = Vector((math.cos(u) * math.sin(v) * r, math.sin(u) * math.sin(v) * r, math.cos(v) * r * 0.75 + r * 0.35))
        quads.append((c, r * rr.uniform(0.8, 1.2), (rr.uniform(-0.7, 0.7), rr.uniform(-0.7, 0.7), rr.uniform(0, 6.283)), rr.choice(ks) if ks else k))
    lv = cards(name + '.leaves', quads, k, crown=(Vector((0, 0, r * 0.3)), 1.4))
    return prop(name, 'foliage', budget, [part(stems, 'main'), lv], [],
                {'collider': 'none', 'height': round(r * 1.6, 2), 'scale': [0.6, 1.6],
                 'uses': ['scatter at building bases, path edges, the lake shore', 'hide terrain seams']}, spacing=10)

def reeds():
    rr = random.Random(21)
    bm = bmesh.new()
    for i in range(42):   # tapering blades: 3 segments, flat ribbons
        a = rr.uniform(0, 6.283); d = rr.uniform(0, 0.55); base = Vector((math.cos(a) * d, math.sin(a) * d, -0.05))
        h = rr.uniform(1.1, 2.0); lean = Vector((rr.uniform(-1, 1), rr.uniform(-1, 1), 0)) * 0.25 + Vector((math.cos(a), math.sin(a), 0)) * d * 0.4
        w = rr.uniform(0.018, 0.03); ang = rr.uniform(0, 3.14); side = Vector((math.cos(ang), math.sin(ang), 0)) * w
        prev = None
        for s in range(4):
            t = s / 3; p = base + Vector((0, 0, h * t)) + lean * t * t * h
            ww = side * (1 - t * 0.9)
            cur = (bm.verts.new(p - ww), bm.verts.new(p + ww)) if s < 3 else (bm.verts.new(p),)
            if prev:
                if len(cur) == 2: bm.faces.new((prev[0], prev[1], cur[1], cur[0]))
                else: bm.faces.new((prev[0], prev[1], cur[0]))
            prev = cur
    o = mesh_obj('blades', bm); set_mat(o, M['reed'])
    heads = []
    for i in range(7):   # bulrush heads on stiff stalks
        a = rr.uniform(0, 6.283); d = rr.uniform(0, 0.4); x, y = math.cos(a) * d, math.sin(a) * d; h = rr.uniform(1.5, 2.1)
        heads.append(cyl(0.006, h, 3, loc=(x, y, h / 2), mat=M['reed']))
        heads.append(cyl(0.028, 0.2, 6, loc=(x, y, h - 0.15), mat=M['cattail']))
    return prop('reeds', 'foliage', 420, [part([o] + heads, 'main')], [],
                {'collider': 'none', 'height': 2.0, 'scale': [0.6, 1.3],
                 'uses': ['the Mere shallows and the falls river banks (clusters of 3-8)', 'heron shallows near (200, 130)'],
                 'notes': 'geometry blades (glyph: grass), bulrush heads; sway in the vertex shader by height'}, spacing=10)

def pampas():
    rr = random.Random(33)
    bm = bmesh.new()
    for i in range(46):   # arching leaves from a tussock
        a = rr.uniform(0, 6.283); out = Vector((math.cos(a), math.sin(a), 0)); h = rr.uniform(0.7, 1.3)
        w = 0.025; side = Vector((-out.y, out.x, 0)) * w; prev = None
        for s in range(5):
            t = s / 4; p = out * (0.1 + t * h * 0.7) + Vector((0, 0, h * math.sin(t * 2.2) * 0.8))
            ww = side * (1 - t * 0.9)
            cur = (bm.verts.new(p - ww), bm.verts.new(p + ww)) if s < 4 else (bm.verts.new(p),)
            if prev:
                if len(cur) == 2: bm.faces.new((prev[0], prev[1], cur[1], cur[0]))
                else: bm.faces.new((prev[0], prev[1], cur[0]))
            prev = cur
    o = mesh_obj('blades', bm); set_mat(o, M['reed'])
    stalks = []; quads = []
    for i in range(8):   # tall stalks with plume cards
        a = rr.uniform(0, 6.283); d = rr.uniform(0, 0.25); h = rr.uniform(1.9, 2.6)
        tip = Vector((math.cos(a) * (d + 0.25), math.sin(a) * (d + 0.25), h))
        stalks.append(tube([(math.cos(a) * d, math.sin(a) * d, 0), tip], 0.008, 3, M['pampas_stalk']))
        for j in range(2):
            quads.append((tip, (0.32, 0.75), (0, 0, a + j * math.pi / 2), TILES['pampas'], 0.05))
    lv = cards('pampas.leaves', quads, TILES['pampas'])
    return prop('pampas', 'foliage', 520, [part([o] + stalks, 'main'), lv], [],
                {'collider': 'none', 'height': 2.6, 'scale': [0.7, 1.2],
                 'uses': ['Moonring meadow and the knoll slopes (the clip\'s pampas, thatch-beige glyphs)', 'Waystone Rise verges'],
                 'notes': 'plumes are alpha cards (tile pampas); leaves are geometry'}, spacing=10)

def stump():
    # a felled trunk: tapered sides, a sawn top with end-grain rings, root flare
    rr = random.Random(77)
    body = lathe([(0.42, -0.1), (0.38, 0.12), (0.34, 0.3), (0.33, 0.48)], 12, M['bark'], cap_top=False)
    for v in body.data.vertices:
        v.co.x += noise.noise(v.co * 3) * 0.03; v.co.y += noise.noise(v.co * 3 + Vector((5, 0, 0))) * 0.03
    top = cyl(0.33, 0.02, 12, loc=(0, 0, 0.48), mat=M['endgrain'])
    roots = []
    for i in range(5):
        a = 2 * math.pi * i / 5 + rr.uniform(-.3, .3)
        roots.append(tube([(math.cos(a) * 0.2, math.sin(a) * 0.2, 0.25), (math.cos(a) * 0.45, math.sin(a) * 0.45, 0.08), (math.cos(a) * 0.75, math.sin(a) * 0.75, -0.08)],
                          [0.16, 0.11, 0.04], 5, M['bark']))
    return prop('stump', 'foliage', 300, [part([body, top] + roots, 'main')], [anchor('seat', 0, (0, 0, 0.49))],
                {'collider': {'type': 'cylinder', 'radius': 0.42, 'height': 0.5},
                 'uses': ['the pell yard chopping block', 'cleared edges by Hearthstead', 'a seat for Folio'],
                 'notes': 'sawn top with end-grain rings (timber end-grain glyphs `o`)'}, spacing=10)

def endgrain_mat():
    m = bpy.data.materials.new('endgrain'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); wv = N.new('ShaderNodeTexWave'); wv.wave_type = 'RINGS'; wv.inputs['Scale'].default_value = 9
    wv.inputs['Distortion'].default_value = 3; L.new(tc.outputs['Object'], wv.inputs['Vector'])
    rp = N.new('ShaderNodeValToRGB'); L.new(wv.outputs['Fac'], rp.inputs['Fac'])
    rp.color_ramp.elements[0].color = (0.25, 0.14, 0.07, 1); rp.color_ramp.elements[1].color = (0.62, 0.45, 0.28, 1)
    L.new(rp.outputs['Color'], bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = 0.8
    m['glyph'] = 'timber'
    return m
M['endgrain'] = endgrain_mat()

M['reed'] = flat('reed', (0.16, 0.2, 0.1), glyph='grass', noise_amt=0.35, rough=0.7)
M['cattail'] = flat('cattail', (0.18, 0.09, 0.04), glyph='grass', noise_amt=0.2)
M['pampas_stalk'] = flat('pampas_stalk', (0.45, 0.36, 0.2), glyph='grass')

# ------------------------------------------------------------------ build all
paper_lantern(); iron_lantern(); post_lantern()
signpost(); hanging_sign(); notice_board()
fence_rail(); fence_wattle()
barrel(); crate(); chest(); bucket()
cart(); bench(); well()
haystack(); straw_bundle(); pell_post()
banner_pole(); bunting(); boat()

standing_stone('standing_stone_a', (0.95, 0.6, 3.2), 201, 0.12)
standing_stone('standing_stone_b', (1.25, 0.5, 2.3), 202, 0.2)
cairn(); rune_marker('rune_marker', 'raido', 301); rune_marker('rune_marker_b', 'algiz', 302)
flagstones(); rocks(); fire_pit()

tree('tree_gnarled', 11, 3.4, 0.34, 3, 0.55, 0.1, 0.5, M['bark'], TILES['darkleaf'], 1.2, 3, 2600,
     {'uses': ['the clip\'s gnarled tree: Hearthstead, the knoll, the isle of the Drowned Bell', 'lone tree silhouettes on ridges'],
      'notes': 'twisted trunk with root flare; leaf cards mix dark and broad leaf tiles'}, ks=[TILES['darkleaf'], TILES['broadleaf']], roots=5)
tree('tree_maple', 23, 3.2, 0.24, 3, 0.5, 0.15, 0.3, M['bark'], TILES['maple'], 1.5, 3, 2000,
     {'uses': ['the falls river and Koi Bridge (orange leaf glyphs fall from these: 5.1 leaves spawn at the crown)', 'Guild Row'],
      'notes': 'maple-orange cards; ambient falling leaves can spawn from the leaves node bounds'})
pine('tree_pine', 41, 7.5, 1100)
tree('tree_birch', 57, 4.6, 0.14, 3, 0.35, 0.2, 0.12, M['birch'], TILES['birch'], 0.8, 3, 1500,
     {'uses': ['light groves on the Moonring knoll', 'the lake shore near Hearthstead'], 'notes': 'white bark with dark lenticels'}, sides=6)
bush('bush_a', 61, TILES['broadleaf'], 0.7, 420, ks=[TILES['broadleaf'], TILES['darkleaf']])
bush('bush_b', 62, TILES['darkleaf'], 0.5, 300, ks=[TILES['darkleaf'], TILES['birch']])
reeds(); pampas(); stump()
flush()

# ------------------------------------------------------------------ studio light for checking the high scene
w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.05, 0.06, 0.08, 1)
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3; so = link(bpy.data.objects.new('sun', sun)); so.rotation_euler = (math.radians(50), 0, math.radians(140))
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'
for r in PROPS:
    t = sum(sum(len(p.vertices) - 2 for p in c.data.polygons) for c in r.children if c.type == 'MESH')
    print('%-18s %-8s high tris %7d  budget %5d' % (r.name, r['kit'], t, r['budget']))
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('saved', OUT, len(PROPS), 'props')
