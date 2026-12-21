# Waystone Arch (Runemere stop A), high-detail source model.
# Run: python build.py <out.blend> [quality]   (Blender's bpy module; see README.md)
#   quality: 'draft' (coarse voxels, fast) or 'final'
# Spec (plan 4.1): two monolithic piers 1.6 x 1.2 x 7 m, one lintel 8 x 1.4 x 1.6 m
# (8.6 m overall), a slight lean for age, runic inscription on the lintel front,
# lichen on the north side and tops, iron lantern bracket on the west pier.
# Blender is Z up; the visitor approaches from -Y (south), so the front is -Y.
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix, Euler, noise

HERE = os.path.dirname(os.path.abspath(__file__))
# downloaded sources (see README): textures, HDRI, lantern, runes.png / runes_glow.png
A = os.environ.get('WAYSTONE_ASSETS', os.path.join(HERE, 'assets'))
# Poly Haven ground-cover models as .glb (grass_medium_01, fern_02, nettle_plant,
# rock_moss_set_01); the scatter is skipped if they're missing
SCANS = os.environ.get('WAYSTONE_SCANS', os.path.join(A, 'scans'))
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1]
Q = (sys.argv[-1] if sys.argv[-1] in ('draft', 'final') else 'draft')
VOX = {'draft': 2.0, 'final': 1.0}[Q]          # voxel size multiplier

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rnd = random.Random(11)

def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def tex(name, kind, **kw):
    t = bpy.data.textures.new(name, kind)
    for k, v in kw.items(): setattr(t, k, v)
    return t

def displace(o, t, strength, mid=0.5, coords='LOCAL', obj=None, group=None):
    d = o.modifiers.new('d', 'DISPLACE')
    d.texture = t; d.strength = strength; d.mid_level = mid; d.texture_coords = coords
    if obj: d.texture_coords_object = obj
    if group: d.vertex_group = group
    return d

def stone(name, size, seed, voxel=0.02, chips=1.0, bevel=0.07, wobble=0.03, carve=None, strata=True):
    """A weathered dressed stone: jittered box, bevel, voxel remesh, then broad
    undulation, Voronoi chips and fine grain. `carve(o)` may cut into it."""
    r = random.Random(seed)
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object; o.name = name
    o.scale = size; bpy.ops.object.transform_apply(scale=True)
    for v in o.data.vertices:   # no two stones are true boxes
        v.co += Vector((r.uniform(-1, 1) * wobble, r.uniform(-1, 1) * wobble, r.uniform(-1, 1) * wobble * 0.6))
    b = o.modifiers.new('bev', 'BEVEL'); b.width = bevel * 1.6; b.segments = 4; b.limit_method = 'NONE'
    rm = o.modifiers.new('rem', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel * VOX
    apply_all(o)
    if carve: carve(o, Vector((0, 0, 0)))
    weather(o, [s / 2 for s in size], seed, chips, strata)
    for p in o.data.polygons: p.use_smooth = True
    return o

def weather(o, half, seed, amt=1.0, strata=True):
    """Age a dressed stone along its normals: broad undulation, faceted chips
    knocked off the arrises, branching cracks, bedding strata on the faces,
    pitting and grain. Units are metres."""
    r = random.Random(seed)
    off = Vector((r.uniform(-99, 99), r.uniform(-99, 99), r.uniform(-99, 99)))
    me = o.data; me.update()
    N = len(me.vertices)
    co = [0.0] * (3 * N); nr = [0.0] * (3 * N)
    me.vertices.foreach_get('co', co); me.vertices.foreach_get('normal', nr)
    out = co[:]
    m = min(half)
    band = min(0.28, m * 0.45)          # how far in from an arris chipping reaches
    sc = 1.0 / max(0.4, min(1.0, m))    # small stones get finer features
    for i in range(N):
        p = Vector(co[3 * i:3 * i + 3]); n = Vector(nr[3 * i:3 * i + 3]); q = p + off
        d = noise.fractal(q * 0.7 * sc, 0.8, 2.0, 4) * 0.045 * min(1.0, m * 1.4)
        # arris proximity: 1 on an edge, 0 a band's width in from it
        ex = sorted(max(0.0, abs(p[i]) - (half[i] - band)) / band for i in range(3))
        edge = min(1.0, ex[1])
        if edge > 0:
            dist, pts = noise.voronoi(q * 1.6 * sc)
            c = noise.cell(pts[0] * 1.7)                    # one random value per fracture cell
            if c > -0.2:
                # a sloped fracture plane per cell: deeper towards the arris
                depth = (0.08 + 0.2 * (c + 0.2) / 1.2) * (edge ** 1.3) * amt * min(1.0, m * 1.6)
                chip = depth * (0.75 + 0.25 * noise.noise(q * 6))
                # push towards the stone's core, not along the normal (no folds at arrises)
                inner = Vector([max(-(half[k] - band), min(half[k] - band, p[k])) for k in range(3)])
                cdir = (inner - p); cdir.normalize()
                p = p + cdir * chip
        # cracks: thin, branching, only in some regions
        if amt > 0.3:
            dist, pts = noise.voronoi(q * 0.32 * sc)
            gap = dist[1] - dist[0]
            mask = noise.fractal(q * 0.35, 0.5, 2.0, 2)
            if gap < 0.05 and mask > 0.22:
                d -= (1 - gap / 0.05) ** 2.5 * 0.05 * amt * min(1.0, (mask - 0.22) * 6)
        # bedding strata on the vertical faces
        if strata and abs(n.z) < 0.6:
            s = (p.z + 0.16 * noise.fractal(q * 0.4, 0.6, 2.0, 3)) / 0.61
            f = s - math.floor(s)
            g = math.exp(-((f - 0.5) / 0.05) ** 2)
            d -= g * 0.022 * amt * max(0.0, noise.noise(q * 0.3 + Vector((7, 0, 0))))
        # pits and grain
        pn = noise.noise(q * 7)
        if pn > 0.4: d -= (pn - 0.4) * 0.05
        d += noise.noise(q * 31) * 0.0035 + noise.noise(q * 90) * 0.0012
        out[3 * i] = p.x + n.x * d; out[3 * i + 1] = p.y + n.y * d; out[3 * i + 2] = p.z + n.z * d
    me.vertices.foreach_set('co', out); me.update()

def break_corner(o, at, size, rot, seed):
    """Knock a jagged chunk off a stone with a remeshed, noise-displaced cutter."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1)
    c = bpy.context.object; c.scale = size; c.location = at; c.rotation_euler = rot
    displace(c, tex('cut%d' % seed, 'VORONOI', noise_scale=0.35), 0.25)
    apply_all(c)
    b = o.modifiers.new('cut', 'BOOLEAN'); b.object = c; b.operation = 'DIFFERENCE'; b.solver = 'EXACT'
    apply_all(o); bpy.data.objects.remove(c)

def rune_carve(o, off):
    """Cut the inscription into the lintel's front (-Y) face as a V-groove."""
    vg = o.vertex_groups.new(name='front')
    me = o.data
    me.update()
    idx = [v.index for v in me.vertices if v.normal.y < -0.8 and abs(v.co.x - off.x) < 3.98 and abs(v.co.z - off.z) < 0.79]
    vg.add(idx, 1.0, 'REPLACE')
    img = bpy.data.images.load(os.path.join(A, 'runes.png'))
    t = bpy.data.textures.new('runes', 'IMAGE'); t.image = img; t.extension = 'CLIP'; t.use_interpolation = True
    e = bpy.data.objects.new('runes_space', None)   # maps lintel x,z onto the image
    bpy.context.collection.objects.link(e)
    e.location = off; e.rotation_euler = (math.radians(90), 0, 0); e.scale = (4.0, 0.8, 1.0)
    bpy.context.view_layer.update()
    displace(o, t, -0.045, mid=0.0, coords='OBJECT', obj=e, group='front')
    apply_all(o)
    bpy.data.objects.remove(e)
    break_corner(o, (4.05, -0.2, 0.75), (0.75, 0.6, 0.55), (0.4, 0.3, 0.5), 1)

# ------------------------------------------------------------------ stones
PIER = (1.6, 1.2, 7.0); LIN = (8.0, 1.4, 1.6); PX = 2.6
piers = []
for i, sx in enumerate((-1, 1)):
    p = stone(f'pier_{"W" if sx < 0 else "E"}', PIER, seed=21 + i, voxel=0.02)
    # a slight taper towards the top, like a hewn monolith
    for v in p.data.vertices:
        k = 1.0 - 0.06 * (v.co.z + 3.5) / 7.0
        v.co.x *= k; v.co.y *= k
    p.location = (sx * PX, 0, 0.62 + 3.5)
    p.rotation_euler = (math.radians(0.6 * sx), math.radians(-1.6 if sx < 0 else 0.8), 0)
    piers.append(p)
lintel = stone('lintel', LIN, seed=5, voxel=0.011, chips=0.8, carve=rune_carve)
lintel.location = (0.08, 0, 0.62 + 7.0 + 0.8 - 0.02)
lintel.rotation_euler = (0, math.radians(1.1), math.radians(0.8))
# stepped plinths under the piers
for i, sx in enumerate((-1, 1)):
    a = stone(f'plinth_{i}a', (2.5, 2.1, 0.36), seed=40 + i, voxel=0.025, bevel=0.06)
    a.location = (sx * PX, 0, 0.12); a.rotation_euler = (0, 0, math.radians(rnd.uniform(-3, 3)))
    b = stone(f'plinth_{i}b', (2.05, 1.65, 0.3), seed=50 + i, voxel=0.025, bevel=0.05)
    b.location = (sx * PX, 0, 0.46); b.rotation_euler = (0, 0, math.radians(rnd.uniform(-3, 3)))
# a fallen chunk of the lintel's end and a few spalls at the foot of the piers
frag = stone('fallen', (1.1, 0.8, 0.7), seed=77, voxel=0.02, chips=1.6, wobble=0.12)
frag.location = (4.6, -1.4, 0.25); frag.rotation_euler = (math.radians(18), math.radians(-12), math.radians(35))
for k in range(7):
    s = rnd.uniform(0.18, 0.42)
    c = stone(f'spall_{k}', (s, s * 0.8, s * 0.6), seed=90 + k, voxel=0.015, chips=1.4, wobble=0.06)
    c.location = (rnd.choice((-1, 1)) * rnd.uniform(1.4, 4.4), rnd.uniform(-2.2, 1.8), s * 0.2)
    c.rotation_euler = (rnd.uniform(0, 6), rnd.uniform(0, 6), rnd.uniform(0, 6))
# flagstone road through the arch, broken and sinking
flags = []
y = -14.0
while y < 7.0:
    x = -1.7
    h = rnd.uniform(0.55, 0.95)
    while x < 1.7:
        w = rnd.uniform(0.5, 1.0)
        if rnd.random() > 0.12 + 0.25 * max(0, abs(y + 3) - 6) / 8:   # more missing far from the arch
            f = stone(f'flag', (w - 0.06, h - 0.06, 0.16), seed=rnd.randint(0, 9999), voxel=0.03, chips=0.7, bevel=0.03, wobble=0.04, strata=False)
            f.location = (x + w / 2, y + h / 2, rnd.uniform(-0.04, 0.03))
            f.rotation_euler = (rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04), rnd.uniform(-0.06, 0.06))
            flags.append(f)
        x += w
    y += h
# join flagstones into one object (fewer draw calls, simpler bake)
bpy.ops.object.select_all(action='DESELECT')
for f in flags: f.select_set(True)
bpy.context.view_layer.objects.active = flags[0]
bpy.ops.object.join(); road = bpy.context.object; road.name = 'road'

# ------------------------------------------------------------------ ground
bpy.ops.mesh.primitive_grid_add(x_subdivisions=220, y_subdivisions=220, size=60)
ground = bpy.context.object; ground.name = 'ground'
displace(ground, tex('g_und', 'CLOUDS', noise_scale=6.0, noise_depth=3), 0.5)
displace(ground, tex('g_fine', 'CLOUDS', noise_scale=0.6, noise_depth=2), 0.06)
apply_all(ground)
for v in ground.data.vertices:   # a rise: the arch sits on a crest, the road dips into it
    d = math.hypot(v.co.x, v.co.y)
    v.co.z += -0.012 * d * d * 0.35 - (0.12 if abs(v.co.x) < 1.9 else 0) - 0.08
for p in ground.data.polygons: p.use_smooth = True

# ------------------------------------------------------------------ lantern bracket
def iron_curve(name, pts, r=0.022):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts): sp.points[i].co = (*p, 1)
    cu.bevel_depth = r; cu.bevel_resolution = 1; cu.fill_mode = 'FULL'
    o = bpy.data.objects.new(name, cu); bpy.context.collection.objects.link(o)
    return o
pw = piers[0]
bx, by, bz = -PX, -0.62, 3.4          # bracket root on the west pier's front face
arm = [(bx, by, bz), (bx, by - 0.95, bz)]
brace = [(bx, by, bz - 0.55), (bx, by - 0.62, bz - 0.02)]
scroll = [(bx, by - 0.3 - 0.12 * math.cos(a), bz + 0.1 + 0.1 * math.sin(a)) for a in [i * 0.35 for i in range(18)]]
iron = [iron_curve('arm', arm, 0.028), iron_curve('brace', brace, 0.02), iron_curve('scroll', scroll, 0.014), iron_curve('hook', [(bx, by - 0.92, bz), (bx, by - 0.92, bz - 0.18)], 0.01)]
plate = stone('bracket_plate', (0.22, 0.04, 0.8), seed=3, voxel=0.008, chips=0.0, bevel=0.01, wobble=0.0, strata=False)
plate.location = (bx, by + 0.02, bz - 0.25)
bpy.ops.import_scene.gltf(filepath=os.path.join(A, 'lantern', 'Lantern_01_1k.gltf'))
lan_objs = list(bpy.context.selected_objects)
lan = bpy.data.objects.new('lantern', None); bpy.context.collection.objects.link(lan)
for o in lan_objs:
    if o.parent is None: o.parent = lan
bpy.context.view_layer.update()
# fit: about 0.42 m tall, hanging from the hook
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
for o in lan_objs:
    if o.type == 'MESH':
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
s = 0.7 / (mx.z - mn.z)
lan.scale = (s, s, s); lan.location = (bx - (mn.x + mx.x) / 2 * s, by - 0.92 - (mn.y + mx.y) / 2 * s, bz - 0.18 - mx.z * s)
flame = bpy.data.lights.new('flame', 'POINT'); flame.energy = 120; flame.color = (1.0, 0.62, 0.25); flame.shadow_soft_size = 0.04
fo = bpy.data.objects.new('flame', flame); bpy.context.collection.objects.link(fo)
fo.location = (bx, by - 0.92, bz - 0.18 - 0.36)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.05, location=fo.location); fl = bpy.context.object; fl.name = 'flame_core'
fm = bpy.data.materials.new('flame'); fm.use_nodes = True; fb = fm.node_tree.nodes['Principled BSDF']
fb.inputs['Emission Color'].default_value = (1.0, 0.55, 0.2, 1); fb.inputs['Emission Strength'].default_value = 40; fl.data.materials.append(fm)

# ------------------------------------------------------------------ scanned ground cover
def load_glb(name):
    # either <name>.glb or fetch_assets.py's <name>/<name>_1k.gltf
    paths = [os.path.join(SCANS, name + '.glb'), os.path.join(SCANS, name, name + '_1k.gltf')]
    path = next((p for p in paths if os.path.exists(p)), None)
    if not path: print('no scan', name, '- skipped'); return []
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.selected_objects if o.type == 'MESH']
    for o in objs: o.hide_render = True; o.hide_viewport = True
    return objs
cover = {k: load_glb(k) for k in ('grass_medium_01', 'fern_02', 'nettle_plant', 'rock_moss_set_01')}
def scatter(srcs, n, ring, scale, avoid_road=True):
    if not srcs: return
    for i in range(n):
        for _ in range(20):
            a = rnd.uniform(0, 6.283); rr = rnd.uniform(*ring)
            x, y = math.cos(a) * rr, math.sin(a) * rr * 1.3
            if avoid_road and abs(x) < 1.8 and -14 < y < 7: continue
            break
        src = rnd.choice(srcs)
        o = src.copy(); bpy.context.collection.objects.link(o)
        o.hide_render = False; o.hide_viewport = False; o.parent = None
        o.location = (x, y, -0.012 * (x * x + y * y) * 0.35 - 0.1)
        o.rotation_euler = (0, 0, rnd.uniform(0, 6.283))
        k = scale * rnd.uniform(0.7, 1.3); o.scale = (k, k, k)
scatter(cover['grass_medium_01'], 260, (1.2, 16), 1.0)
scatter(cover['fern_02'], 30, (1.3, 9), 0.8)
scatter(cover['nettle_plant'], 20, (2, 12), 0.9)
scatter(cover['rock_moss_set_01'], 10, (3, 14), 1.0)
# tufts hugging the plinths
for sx in (-1, 1):
    for k in range(26 if cover['grass_medium_01'] + cover['fern_02'] else 0):
        src = rnd.choice(cover['grass_medium_01'] + cover['fern_02'])
        o = src.copy(); bpy.context.collection.objects.link(o); o.hide_render = False; o.hide_viewport = False; o.parent = None
        a = rnd.uniform(0, 6.283)
        o.location = (sx * PX + math.cos(a) * 1.35, math.sin(a) * 1.15, -0.1)
        o.rotation_euler = (0, 0, rnd.uniform(0, 6.283)); kk = rnd.uniform(0.5, 1.0); o.scale = (kk, kk, kk)

# ------------------------------------------------------------------ materials
def img(nodes, path, color=True):
    n = nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path, check_existing=True)
    if not color: n.image.colorspace_settings.name = 'Non-Color'
    n.projection = 'BOX'; n.projection_blend = 0.25
    return n
def pbr_set(nt, folder, scale):
    N = nt.nodes; L = nt.links
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3
    L.new(tc.outputs['Object'], mp.inputs['Vector'])
    d = img(N, os.path.join(A, folder, 'Diffuse.jpg')); r = img(N, os.path.join(A, folder, 'Rough.jpg'), False); n = img(N, os.path.join(A, folder, 'nor_gl.jpg'), False)
    for x in (d, r, n): L.new(mp.outputs['Vector'], x.inputs['Vector'])
    nm = N.new('ShaderNodeNormalMap'); L.new(n.outputs['Color'], nm.inputs['Color'])
    return d.outputs['Color'], r.outputs['Color'], nm.outputs['Normal']
def stone_material(name, lichen=True, runes=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    dc, rc, nn = pbr_set(nt, 'rock_face', 0.45)
    hs = N.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 0.18; hs.inputs['Value'].default_value = 1.25
    L.new(dc, hs.inputs['Color']); dc = hs.outputs['Color']
    col = dc
    if lichen:
        lc, lr, ln = pbr_set(nt, 'lichen_rock', 0.6)
        # lichen_rock's own colour is a warm brown rock; keep only its pattern
        # (luminance) and recolour it grey-green: dark grey stone -> pale sage crust
        bw = N.new('ShaderNodeRGBToBW'); L.new(lc, bw.inputs['Color'])
        lr_ = N.new('ShaderNodeValToRGB'); L.new(bw.outputs['Val'], lr_.inputs['Fac'])
        lr_.color_ramp.elements[0].position = 0.06; lr_.color_ramp.elements[0].color = (0.13, 0.14, 0.13, 1)
        lr_.color_ramp.elements[1].position = 0.42; lr_.color_ramp.elements[1].color = (0.47, 0.56, 0.41, 1)
        lc = lr_.outputs['Color']
        geo = N.new('ShaderNodeNewGeometry'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sep.inputs['Vector'])
        # lichen on tops and the north (+Y) side, broken up by noise
        mx = N.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'; L.new(sep.outputs['Z'], mx.inputs[0]); L.new(sep.outputs['Y'], mx.inputs[1])
        nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.6; nz.inputs['Detail'].default_value = 8
        ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 1.2; L.new(mx.outputs[0], ad.inputs[2])
        rp = N.new('ShaderNodeMapRange'); rp.inputs['From Min'].default_value = 1.05; rp.inputs['From Max'].default_value = 1.35
        L.new(ad.outputs[0], rp.inputs['Value'])
        mc = N.new('ShaderNodeMix'); mc.data_type = 'RGBA'; L.new(rp.outputs[0], mc.inputs['Factor']); L.new(dc, mc.inputs['A']); L.new(lc, mc.inputs['B'])
        col = mc.outputs['Result']
    # cavity dirt and worn arrises from pointiness
    geo2 = N.new('ShaderNodeNewGeometry'); cr = N.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.46; cr.color_ramp.elements[0].color = (0.35, 0.33, 0.3, 1)
    cr.color_ramp.elements[1].position = 0.56; cr.color_ramp.elements[1].color = (1.15, 1.12, 1.08, 1)
    L.new(geo2.outputs['Pointiness'], cr.inputs['Fac'])
    mul = N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
    L.new(col, mul.inputs['A']); L.new(cr.outputs['Color'], mul.inputs['B'])
    L.new(mul.outputs['Result'], bs.inputs['Base Color']); L.new(rc, bs.inputs['Roughness']); L.new(nn, bs.inputs['Normal'])
    if runes:
        # the inscription glows faintly amber in its grooves (the waystone is awake)
        tc = N.new('ShaderNodeTexCoord'); e = bpy.data.objects.get('runes_glow_space')
        tc.object = e
        mp = N.new('ShaderNodeMapping'); mp.inputs['Location'].default_value = (0.5, 0.5, 0); mp.inputs['Scale'].default_value = (0.5, 0.5, 1)
        L.new(tc.outputs['Object'], mp.inputs['Vector'])
        ri = N.new('ShaderNodeTexImage'); ri.image = bpy.data.images.load(os.path.join(A, 'runes_glow.png'), check_existing=True); ri.extension = 'CLIP'   # letters only, no border
        ri.image.colorspace_settings.name = 'Non-Color'
        L.new(mp.outputs['Vector'], ri.inputs['Vector'])
        geo3 = N.new('ShaderNodeNewGeometry'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(geo3.outputs['Normal'], sp.inputs['Vector'])
        fr = N.new('ShaderNodeMath'); fr.operation = 'MULTIPLY_ADD'; fr.use_clamp = True
        L.new(sp.outputs['Y'], fr.inputs[0]); fr.inputs[1].default_value = -3.333; fr.inputs[2].default_value = -2.0
        mm = N.new('ShaderNodeMath'); mm.operation = 'MULTIPLY'; L.new(ri.outputs['Color'], mm.inputs[0]); L.new(fr.outputs[0], mm.inputs[1])
        pw_ = N.new('ShaderNodeMath'); pw_.operation = 'POWER'; L.new(mm.outputs[0], pw_.inputs[0]); pw_.inputs[1].default_value = 2.2
        bs.inputs['Emission Color'].default_value = (1.0, 0.55, 0.18, 1)
        sc = N.new('ShaderNodeMath'); sc.operation = 'MULTIPLY'; L.new(pw_.outputs[0], sc.inputs[0]); sc.inputs[1].default_value = 3.0
        L.new(sc.outputs[0], bs.inputs['Emission Strength'])
    return m
# rune glow mapping follows the lintel
eg = bpy.data.objects.new('runes_glow_space', None); bpy.context.collection.objects.link(eg)
eg.parent = lintel; eg.rotation_euler = (math.radians(90), 0, 0); eg.scale = (4.0, 0.8, 1.0)
M_STONE = stone_material('stone'); M_LINTEL = stone_material('lintel', runes=True); M_FLAG = stone_material('flag', lichen=False)
for o in bpy.data.objects:
    if o.type != 'MESH' or o.hide_render: continue
    if o.name == 'lintel': o.data.materials.clear(); o.data.materials.append(M_LINTEL)
    elif o.name == 'road': o.data.materials.append(M_FLAG)
    elif o.name == 'ground':
        m = bpy.data.materials.new('ground'); m.use_nodes = True; nt = m.node_tree
        dc, rc, nn = pbr_set(nt, 'rocky_trail', 0.25)
        bs = nt.nodes['Principled BSDF']; dk = nt.nodes.new('ShaderNodeMix'); dk.data_type = 'RGBA'; dk.blend_type = 'MULTIPLY'
        dk.inputs['Factor'].default_value = 1; dk.inputs['B'].default_value = (0.55, 0.6, 0.45, 1)
        nt.links.new(dc, dk.inputs['A']); nt.links.new(dk.outputs['Result'], bs.inputs['Base Color'])
        nt.links.new(rc, bs.inputs['Roughness']); nt.links.new(nn, bs.inputs['Normal'])
        o.data.materials.append(m)
    elif not o.data.materials or o.name.startswith(('pier', 'plinth', 'fallen', 'spall', 'bracket')):
        if not o.data.materials: o.data.materials.append(M_STONE)
iron_m = bpy.data.materials.new('iron'); iron_m.use_nodes = True
b = iron_m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.05, 0.045, 0.04, 1); b.inputs['Metallic'].default_value = 0.85; b.inputs['Roughness'].default_value = 0.65
for o in iron: o.data.materials.append(iron_m)

# ------------------------------------------------------------------ world, light, cameras
w = bpy.data.worlds.new('dusk'); scene.world = w; w.use_nodes = True
env = w.node_tree.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(os.path.join(A, 'dusk.hdr'))
mpw = w.node_tree.nodes.new('ShaderNodeMapping'); tcw = w.node_tree.nodes.new('ShaderNodeTexCoord')
mpw.inputs['Rotation'].default_value = (0, 0, math.radians(200))
w.node_tree.links.new(tcw.outputs['Generated'], mpw.inputs['Vector']); w.node_tree.links.new(mpw.outputs['Vector'], env.inputs['Vector'])
w.node_tree.links.new(env.outputs['Color'], w.node_tree.nodes['Background'].inputs['Color'])
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.45
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.5; sun.color = (1.0, 0.72, 0.45); sun.angle = math.radians(1.5)
so = bpy.data.objects.new('sun', sun); bpy.context.collection.objects.link(so)
so.rotation_euler = (math.radians(78), 0, math.radians(150))     # low, from behind-left: rim light on the piers
def cam(name, loc, look, lens):
    c = bpy.data.cameras.new(name); c.lens = lens
    o = bpy.data.objects.new(name, c); bpy.context.collection.objects.link(o)
    o.location = loc
    d = Vector(look) - Vector(loc); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o
cam('cam_hero', (-6.2, -14.5, 1.35), (0.2, 0, 4.6), 30)
cam('cam_front', (0.0, -15.5, 4.3), (0, 0, 4.4), 35)
cam('cam_runes', (1.4, -4.6, 6.5), (0.2, -0.7, 8.0), 45)
cam('cam_back', (5.5, 13.0, 2.2), (0, 0, 4.4), 32)
cam('cam_inscription', (0.1, -9.5, 7.4), (0.1, 0, 8.35), 38)   # the whole lintel front, square on
scene.camera = bpy.data.objects['cam_hero']
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.render.resolution_x = 1600; scene.render.resolution_y = 900
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT))
tris = 0
for o in bpy.data.objects:
    if o.type == 'MESH' and not o.hide_render and o.name in ('lintel', 'road') or o.name.startswith(('pier', 'plinth')):
        tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
print('saved', OUT, 'quality', Q, 'arch+road tris', tris)
