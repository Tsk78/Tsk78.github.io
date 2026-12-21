# Shared Blender helpers for the Moonring, the Drowned Bell isle and Inkhold.
# Adapted from the Waystone Arch tools (tools/waystone): the weathering pass,
# Poly Haven PBR stone materials and the scene setup. Blender is Z up, metres.
import bpy, math, random, os, sys, json
from mathutils import Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
# downloaded CC0 sources (see README): Poly Haven textures/HDRIs, carvings from runes.py
A = os.environ.get('R4_ASSETS', os.path.join(HERE, 'assets'))
SCANS = os.path.join(A, 'scans')
CARVE = os.path.join(A, 'carve')

def cli():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    out = argv[0]
    q = argv[1] if len(argv) > 1 and argv[1] in ('draft', 'final') else 'draft'
    return out, q

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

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

def remesh(o, voxel):
    rm = o.modifiers.new('rem', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel
    apply_all(o)

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

def box(name, size, loc=(0, 0, 0), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    o.location = loc; o.rotation_euler = rot
    return o

def boolean(o, cutter, op='DIFFERENCE', remove=True):
    b = o.modifiers.new('b', 'BOOLEAN'); b.object = cutter; b.operation = op; b.solver = 'EXACT'
    apply_all(o)
    if remove: bpy.data.objects.remove(cutter)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); o = bpy.context.object; o.name = name
    return o

def deform(o, fn):
    """Move every vertex with fn(Vector) -> Vector, in bulk (foreach_get/set)."""
    me = o.data; N = len(me.vertices); co = [0.0] * (3 * N)
    me.vertices.foreach_get('co', co)
    for i in range(N):
        p = fn(Vector(co[3 * i:3 * i + 3])); co[3 * i:3 * i + 3] = p[:]
    me.vertices.foreach_set('co', co); me.update()

def along_normals(o, fn):
    """Offset every vertex along its normal by fn(position, normal) metres.
    Normals are read once up front (writing co inside a normal loop is O(n^2))."""
    me = o.data; me.update(); N = len(me.vertices)
    co = [0.0] * (3 * N); nr = [0.0] * (3 * N)
    me.vertices.foreach_get('co', co); me.vertices.foreach_get('normal', nr)
    for i in range(N):
        p = Vector(co[3 * i:3 * i + 3]); n = Vector(nr[3 * i:3 * i + 3])
        d = fn(p, n)
        co[3 * i] += n.x * d; co[3 * i + 1] += n.y * d; co[3 * i + 2] += n.z * d
    me.vertices.foreach_set('co', co); me.update()

def weather(o, half, seed, amt=1.0, strata=True, chips=True):
    """Age a stone along its normals: broad undulation, faceted chips knocked
    off the arrises, branching cracks, bedding strata, pitting and grain
    (the Waystone pass, unchanged in spirit). Units are metres."""
    r = random.Random(seed)
    off = Vector((r.uniform(-99, 99), r.uniform(-99, 99), r.uniform(-99, 99)))
    me = o.data; me.update()
    N = len(me.vertices)
    co = [0.0] * (3 * N); nr = [0.0] * (3 * N)
    me.vertices.foreach_get('co', co); me.vertices.foreach_get('normal', nr)
    out = co[:]
    m = min(half)
    band = min(0.28, m * 0.45)
    sc = 1.0 / max(0.4, min(1.0, m))
    for i in range(N):
        p = Vector(co[3 * i:3 * i + 3]); n = Vector(nr[3 * i:3 * i + 3]); q = p + off
        d = noise.fractal(q * 0.7 * sc, 0.8, 2.0, 4) * 0.045 * min(1.0, m * 1.4)
        if chips:
            ex = sorted(max(0.0, abs(p[k]) - (half[k] - band)) / band for k in range(3))
            edge = min(1.0, ex[1])
            if edge > 0:
                dist, pts = noise.voronoi(q * 1.6 * sc)
                c = noise.cell(pts[0] * 1.7)
                if c > -0.2:
                    depth = (0.08 + 0.2 * (c + 0.2) / 1.2) * (edge ** 1.3) * amt * min(1.0, m * 1.6)
                    chip = depth * (0.75 + 0.25 * noise.noise(q * 6))
                    inner = Vector([max(-(half[k] - band), min(half[k] - band, p[k])) for k in range(3)])
                    cdir = (inner - p); cdir.normalize()
                    p = p + cdir * chip
        if amt > 0.3:
            dist, pts = noise.voronoi(q * 0.32 * sc)
            gap = dist[1] - dist[0]
            mask = noise.fractal(q * 0.35, 0.5, 2.0, 2)
            if gap < 0.05 and mask > 0.22:
                d -= (1 - gap / 0.05) ** 2.5 * 0.05 * amt * min(1.0, (mask - 0.22) * 6)
        if strata and abs(n.z) < 0.6:
            s = (p.z + 0.16 * noise.fractal(q * 0.4, 0.6, 2.0, 3)) / 0.61
            f = s - math.floor(s)
            g = math.exp(-((f - 0.5) / 0.05) ** 2)
            d -= g * 0.022 * amt * max(0.0, noise.noise(q * 0.3 + Vector((7, 0, 0))))
        pn = noise.noise(q * 7)
        if pn > 0.4: d -= (pn - 0.4) * 0.05
        d += noise.noise(q * 31) * 0.0035 + noise.noise(q * 90) * 0.0012
        out[3 * i] = p.x + n.x * d; out[3 * i + 1] = p.y + n.y * d; out[3 * i + 2] = p.z + n.z * d
    me.vertices.foreach_set('co', out); me.update()

def carve(o, img_name, center, half, rot, depth, pick):
    """Cut a height map (runes.py *_h.png) into o along its normals.
    The image spans `half` (x, y) around `center` in an empty rotated by `rot`;
    `pick(co, normal)` chooses which vertices may be cut."""
    me = o.data; me.update()
    vg = o.vertex_groups.new(name='carve_' + img_name)
    vg.add([v.index for v in me.vertices if pick(v.co, v.normal)], 1.0, 'REPLACE')
    im = bpy.data.images.load(os.path.join(CARVE, img_name + '_h.png'), check_existing=True)
    t = bpy.data.textures.new(img_name, 'IMAGE'); t.image = im; t.extension = 'CLIP'; t.use_interpolation = True
    e = bpy.data.objects.new('cs_' + img_name, None); bpy.context.collection.objects.link(e)
    e.parent = o; e.location = center; e.rotation_euler = rot; e.scale = (half[0], half[1], 1.0)
    bpy.context.view_layer.update()
    displace(o, t, -depth, mid=0.0, coords='OBJECT', obj=e, group=vg.name)
    apply_all(o)
    return e   # kept: the material maps the matching glow image with it

# ------------------------------------------------------------------ materials
def img(N, path, color=True, box=True):
    n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path, check_existing=True)
    if not color: n.image.colorspace_settings.name = 'Non-Color'
    if box: n.projection = 'BOX'; n.projection_blend = 0.25
    return n

def pbr_set(nt, folder, scale):
    N = nt.nodes; L = nt.links
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3
    L.new(tc.outputs['Object'], mp.inputs['Vector'])
    d = img(N, os.path.join(A, folder, 'Diffuse.jpg')); r = img(N, os.path.join(A, folder, 'Rough.jpg'), False); n = img(N, os.path.join(A, folder, 'nor_gl.jpg'), False)
    for x in (d, r, n): L.new(mp.outputs['Vector'], x.inputs['Vector'])
    nm = N.new('ShaderNodeNormalMap'); L.new(n.outputs['Color'], nm.inputs['Color'])
    return d.outputs['Color'], r.outputs['Color'], nm.outputs['Normal']

def rock_material(name, folder='rock_face', scale=0.45, sat=0.18, val=1.25, lichen=0.0, lichen_dir=(0, 0, 1),
                  glows=(), glow_k=6.0, wet_below=None, tint=None):
    """Poly Haven rock with lichen on the up/`lichen_dir` side, cavity dirt from
    pointiness, optional glowing carvings and an optional wet/dark band below
    a height (the drowned isle's waterline). glows: [(empty, image_name, (nx,ny,nz))]
    where the normal is the carved face's object-space direction."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    dc, rc, nn = pbr_set(nt, folder, scale)
    hs = N.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = sat; hs.inputs['Value'].default_value = val
    L.new(dc, hs.inputs['Color']); col = hs.outputs['Color']
    if tint:
        tm = N.new('ShaderNodeMix'); tm.data_type = 'RGBA'; tm.blend_type = 'MULTIPLY'; tm.inputs['Factor'].default_value = 1
        tm.inputs['B'].default_value = (*tint, 1); L.new(col, tm.inputs['A']); col = tm.outputs['Result']
    if lichen > 0:
        lc, lr, ln = pbr_set(nt, 'lichen_rock', 0.6)
        bw = N.new('ShaderNodeRGBToBW'); L.new(lc, bw.inputs['Color'])
        lr_ = N.new('ShaderNodeValToRGB'); L.new(bw.outputs['Val'], lr_.inputs['Fac'])
        lr_.color_ramp.elements[0].position = 0.06; lr_.color_ramp.elements[0].color = (0.13, 0.14, 0.13, 1)
        lr_.color_ramp.elements[1].position = 0.42; lr_.color_ramp.elements[1].color = (0.47, 0.56, 0.41, 1)
        geo = N.new('ShaderNodeNewGeometry')
        dp = N.new('ShaderNodeVectorMath'); dp.operation = 'DOT_PRODUCT'; dp.inputs[1].default_value = lichen_dir
        L.new(geo.outputs['Normal'], dp.inputs[0])
        nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.6; nz.inputs['Detail'].default_value = 8
        ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 1.2; L.new(dp.outputs['Value'], ad.inputs[2])
        rp = N.new('ShaderNodeMapRange'); rp.inputs['From Min'].default_value = 1.35 - 0.3 * lichen; rp.inputs['From Max'].default_value = 1.65 - 0.3 * lichen
        L.new(ad.outputs[0], rp.inputs['Value'])
        mc = N.new('ShaderNodeMix'); mc.data_type = 'RGBA'; L.new(rp.outputs[0], mc.inputs['Factor']); L.new(col, mc.inputs['A']); L.new(lr_.outputs['Color'], mc.inputs['B'])
        col = mc.outputs['Result']
    if wet_below is not None:
        # darker, smoother, algae-tinted rock under the tide line
        geo = N.new('ShaderNodeNewGeometry'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sp.inputs['Vector'])
        nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.0
        ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 0.25; L.new(sp.outputs['Z'], ad.inputs[2])
        rp = N.new('ShaderNodeMapRange'); rp.inputs['From Min'].default_value = wet_below + 0.25; rp.inputs['From Max'].default_value = wet_below - 0.05
        rp.inputs['To Min'].default_value = 0; rp.inputs['To Max'].default_value = 1; L.new(ad.outputs[0], rp.inputs['Value'])
        wm = N.new('ShaderNodeMix'); wm.data_type = 'RGBA'; wm.blend_type = 'MULTIPLY'; L.new(rp.outputs[0], wm.inputs['Factor'])
        wm.inputs['B'].default_value = (0.32, 0.38, 0.3, 1); L.new(col, wm.inputs['A']); col = wm.outputs['Result']
    geo2 = N.new('ShaderNodeNewGeometry'); cr = N.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.46; cr.color_ramp.elements[0].color = (0.35, 0.33, 0.3, 1)
    cr.color_ramp.elements[1].position = 0.56; cr.color_ramp.elements[1].color = (1.15, 1.12, 1.08, 1)
    L.new(geo2.outputs['Pointiness'], cr.inputs['Fac'])
    mul = N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
    L.new(col, mul.inputs['A']); L.new(cr.outputs['Color'], mul.inputs['B'])
    L.new(mul.outputs['Result'], bs.inputs['Base Color']); L.new(rc, bs.inputs['Roughness']); L.new(nn, bs.inputs['Normal'])
    if glows:
        add_glows(m, glows, glow_k)
    return m

def add_glows(m, glows, glow_k):
    """Emission from runes.py *_g.png glow maps, each mapped through the same
    empty as its carving and masked to the carved face."""
    nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    acc = None
    for e, name, nrm in glows:
        tc = N.new('ShaderNodeTexCoord'); tc.object = e
        mp = N.new('ShaderNodeMapping'); mp.inputs['Location'].default_value = (0.5, 0.5, 0); mp.inputs['Scale'].default_value = (0.5, 0.5, 1)
        L.new(tc.outputs['Object'], mp.inputs['Vector'])
        gi = N.new('ShaderNodeTexImage'); gi.image = bpy.data.images.load(os.path.join(CARVE, name + '_g.png'), check_existing=True); gi.extension = 'CLIP'
        L.new(mp.outputs['Vector'], gi.inputs['Vector'])
        oc = N.new('ShaderNodeTexCoord')
        dp = N.new('ShaderNodeVectorMath'); dp.operation = 'DOT_PRODUCT'; dp.inputs[1].default_value = nrm
        L.new(oc.outputs['Normal'], dp.inputs[0])
        fr = N.new('ShaderNodeMapRange'); fr.inputs['From Min'].default_value = 0.35; fr.inputs['From Max'].default_value = 0.6
        L.new(dp.outputs['Value'], fr.inputs['Value'])
        mm = N.new('ShaderNodeMix'); mm.data_type = 'RGBA'; mm.blend_type = 'MULTIPLY'; mm.inputs['Factor'].default_value = 1
        L.new(gi.outputs['Color'], mm.inputs['A'])
        cv = N.new('ShaderNodeCombineColor'); L.new(fr.outputs[0], cv.inputs[0]); L.new(fr.outputs[0], cv.inputs[1]); L.new(fr.outputs[0], cv.inputs[2])
        L.new(cv.outputs['Color'], mm.inputs['B'])
        if acc is None: acc = mm.outputs['Result']
        else:
            ad = N.new('ShaderNodeMix'); ad.data_type = 'RGBA'; ad.blend_type = 'ADD'; ad.inputs['Factor'].default_value = 1
            L.new(acc, ad.inputs['A']); L.new(mm.outputs['Result'], ad.inputs['B']); acc = ad.outputs['Result']
    L.new(acc, bs.inputs['Emission Color'])
    k = N.new('ShaderNodeValue'); k.name = 'GLOWK'; k.outputs[0].default_value = glow_k
    L.new(k.outputs[0], bs.inputs['Emission Strength'])

def simple_material(name, color, rough=0.8, metal=0.0, emit=None, emit_k=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        k = m.node_tree.nodes.new('ShaderNodeValue'); k.name = 'GLOWK'; k.outputs[0].default_value = emit_k
        m.node_tree.links.new(k.outputs[0], b.inputs['Emission Strength'])
    return m

def wood_material(name, scale=1.0, tint=(0.42, 0.3, 0.2)):
    """Procedural old timber (wave grain + noise), darkened and weathered."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    b = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale * 0.6, scale * 0.6, scale * 6)
    L.new(tc.outputs['Object'], mp.inputs['Vector'])
    w = N.new('ShaderNodeTexWave'); w.wave_type = 'RINGS'; w.inputs['Scale'].default_value = 3.0; w.inputs['Distortion'].default_value = 8; w.inputs['Detail'].default_value = 6
    L.new(mp.outputs['Vector'], w.inputs['Vector'])
    cr = N.new('ShaderNodeValToRGB'); L.new(w.outputs['Fac'], cr.inputs['Fac'])
    cr.color_ramp.elements[0].color = (tint[0] * 0.45, tint[1] * 0.45, tint[2] * 0.45, 1); cr.color_ramp.elements[1].color = (*tint, 1)
    L.new(cr.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.85
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.3; L.new(w.outputs['Fac'], bump.inputs['Height']); L.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m

def bronze_material(name, glows=(), glow_k=4.0):
    """Old bronze: dark metal with verdigris collecting in cavities and on top."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    b = N['Principled BSDF']
    geo = N.new('ShaderNodeNewGeometry'); nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 9; nz.inputs['Detail'].default_value = 10
    sp = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sp.inputs['Vector'])
    ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 0.9; L.new(sp.outputs['Z'], ad.inputs[2])
    pt = N.new('ShaderNodeMath'); pt.operation = 'MULTIPLY_ADD'; L.new(geo.outputs['Pointiness'], pt.inputs[0]); pt.inputs[1].default_value = -2.0; L.new(ad.outputs[0], pt.inputs[2])
    rp = N.new('ShaderNodeMapRange'); rp.inputs['From Min'].default_value = -0.35; rp.inputs['From Max'].default_value = 0.1; L.new(pt.outputs[0], rp.inputs['Value'])
    mc = N.new('ShaderNodeMix'); mc.data_type = 'RGBA'; L.new(rp.outputs[0], mc.inputs['Factor'])
    mc.inputs['A'].default_value = (0.34, 0.2, 0.09, 1); mc.inputs['B'].default_value = (0.22, 0.42, 0.34, 1)
    L.new(mc.outputs['Result'], b.inputs['Base Color'])
    mt = N.new('ShaderNodeMapRange'); L.new(rp.outputs[0], mt.inputs['Value']); mt.inputs['To Min'].default_value = 0.9; mt.inputs['To Max'].default_value = 0.0
    L.new(mt.outputs[0], b.inputs['Metallic'])
    rr = N.new('ShaderNodeMapRange'); L.new(rp.outputs[0], rr.inputs['Value']); rr.inputs['To Min'].default_value = 0.38; rr.inputs['To Max'].default_value = 0.85
    L.new(rr.outputs[0], b.inputs['Roughness'])
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.15; L.new(nz.outputs['Fac'], bump.inputs['Height']); L.new(bump.outputs['Normal'], b.inputs['Normal'])
    if glows: add_glows(m, glows, glow_k)
    return m

def assign(o, m):
    o.data.materials.clear(); o.data.materials.append(m)

# ------------------------------------------------------------------ scene
def world(hdr, strength, rot_deg=0):
    w = bpy.data.worlds.new('sky'); bpy.context.scene.world = w; w.use_nodes = True
    nt = w.node_tree
    env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(os.path.join(A, hdr))
    mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord')
    mp.inputs['Rotation'].default_value = (0, 0, math.radians(rot_deg))
    nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], env.inputs['Vector'])
    nt.links.new(env.outputs['Color'], nt.nodes['Background'].inputs['Color'])
    nt.nodes['Background'].inputs['Strength'].default_value = strength
    return w

def sun(name, energy, color, elev_deg, azim_deg, angle_deg=0.5):
    """azim: compass bearing the light comes FROM (0 = north/+y, 90 = east/+x)."""
    l = bpy.data.lights.new(name, 'SUN'); l.energy = energy; l.color = color; l.angle = math.radians(angle_deg)
    o = bpy.data.objects.new(name, l); bpy.context.collection.objects.link(o)
    a = math.radians(azim_deg); e = math.radians(elev_deg)
    d = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))   # towards the light
    o.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    return o, d

def point(name, loc, energy, color, radius=0.1):
    l = bpy.data.lights.new(name, 'POINT'); l.energy = energy; l.color = color; l.shadow_soft_size = radius
    o = bpy.data.objects.new(name, l); bpy.context.collection.objects.link(o); o.location = loc
    return o

def moon_disc(d, dist=900, radius=30, k=6.0):
    """A visible moon in the sky in the direction d (render only, never baked)."""
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=d * dist, segments=32, ring_count=16)
    o = bpy.context.object; o.name = 'moon'
    m = bpy.data.materials.new('moon'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0, 0, 0, 1); b.inputs['Emission Color'].default_value = (0.85, 0.9, 1.0, 1); b.inputs['Emission Strength'].default_value = k
    o.data.materials.append(m); o.visible_shadow = False
    o['render_only'] = True
    return o

def cam(name, loc, look, lens):
    c = bpy.data.cameras.new(name); c.lens = lens; c.clip_end = 3000
    o = bpy.data.objects.new(name, c); bpy.context.collection.objects.link(o)
    o.location = loc
    d = Vector(look) - Vector(loc); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o

def load_scan(name):
    path = os.path.join(SCANS, name + '.glb')
    if not os.path.exists(path): print('no scan', name, '- skipped'); return []
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.selected_objects if o.type == 'MESH']
    for o in objs: o.hide_render = True; o.hide_viewport = True
    return objs

def place(src, loc, rotz, k):
    o = src.copy(); bpy.context.collection.objects.link(o)
    o.hide_render = False; o.hide_viewport = False; o.parent = None
    o.location = loc; o.rotation_euler = (0, 0, rotz); o.scale = (k, k, k)
    o['render_only'] = True
    return o

def cycles(samples=48, W=1600, H=900):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = samples; s.cycles.use_denoising = True
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    s.render.resolution_x = W; s.render.resolution_y = H

def save(out, bake_spec):
    bpy.context.scene['r4_bake'] = json.dumps(bake_spec)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out))
    n = sum(tris(o) for o in bpy.data.objects if o.type == 'MESH' and not o.get('render_only') and not o.hide_render)
    print('saved', out, 'high tris (excl. scatter)', n)
