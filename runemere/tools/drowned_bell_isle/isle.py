# Isle of the Drowned Bell (Runemere secret), high-detail source model.
#   bpyenv/bin/python isle.py <out.blend> [draft|final]
# Spec (plan 3.8 / 4.8): an 18 x 14 m rocky islet in the middle of the Mere
# (water z 0, islet top about z 2), the top 5 m of a drowned bell tower (only
# the belfry above water) and a 1.2 m bronze bell visible inside. The ferry
# lands on the west side (towards the Hearth jetty). Budget 3k tris.
# The bell is its own node with its origin at the headstock, so it can swing.
import bpy, math, random, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'moonring'))
from mathutils import Vector, Matrix, Euler, noise
import common as C

OUT, Q = C.cli()
VOX = {'draft': 2.0, 'final': 1.0}[Q]
C.reset()
rnd = random.Random(8)
R90 = math.radians(90)

# ------------------------------------------------------------------ rocks
parts = []
def boulder(loc, size, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1)
    o = bpy.context.object; o.scale = size; o.location = loc; o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    parts.append(o); return o
boulder((0, 0, -0.9), (8.4, 6.4, 2.6))                       # the main whaleback, top near z 1.7
boulder((1.6, 0.6, 0.2), (4.0, 3.4, 2.0))                    # the knuckle the tower stands in
for k in range(11):
    a = k / 11 * 6.283 + rnd.uniform(-0.2, 0.2)
    r = rnd.uniform(0.72, 0.98)
    x, y = math.cos(a) * 8.0 * r, math.sin(a) * 6.0 * r
    s = rnd.uniform(1.1, 2.3)
    boulder((x, y, rnd.uniform(-1.0, -0.1)), (s * rnd.uniform(1.0, 1.6), s, s * rnd.uniform(0.6, 0.95)), (0, 0, rnd.uniform(0, 6)))
# a low shelf on the west side where the ferry lands
boulder((-8.2, -0.8, -0.75), (2.6, 2.0, 0.95))
rocks = C.join(parts, 'rocks')
C.remesh(rocks, 0.07 * VOX)
off = Vector((13.1, 4.7, 2.2))
def rockify(p, n):
    q = p + off
    d = 0.35 * noise.fractal(q * 0.22, 0.8, 2.0, 4)
    dist, pts = noise.voronoi(q * 0.55)                       # faceted fracture planes
    d -= 0.28 * dist[0]
    d -= 0.18 * max(0.0, math.sin(p.z * 2.4 + 0.8 * noise.noise(q * 0.4))) ** 6   # bedding ledges
    d += 0.02 * noise.noise(q * 6)
    return d
C.along_normals(rocks, rockify)
C.deform(rocks, lambda p: Vector((p.x, p.y, max(p.z, -2.6))))  # nothing needed below the lake floor view
C.smooth(rocks)
rocks['pivot'] = [0, 0, 0]

# ------------------------------------------------------------------ the tower
TW, WT, ZB, ZT = 3.9, 0.6, -4.0, 5.2          # outer width, wall, buried base, broken top
tower = C.box('tower', (TW, TW, ZT - ZB), (0, 0, (ZT + ZB) / 2))
inner = C.box('in', (TW - 2 * WT, TW - 2 * WT, ZT - ZB + 2), (0, 0, (ZT + ZB) / 2))
C.boolean(tower, inner)
# a string course under the belfry
course = C.box('course', (TW + 0.24, TW + 0.24, 0.22), (0, 0, 1.3))
cin = C.box('cin', (TW - 0.4, TW - 0.4, 1.0), (0, 0, 1.3)); C.boolean(course, cin)
C.boolean(tower, course, 'UNION')
# belfry openings: one round-headed arch per side
for k in range(4):
    a = k * R90
    bx = C.box('op', (1.25, 3.0, 1.75), (0, 0, 2.55))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.625, depth=3.0, location=(0, 0, 3.42), rotation=(R90, 0, 0))
    cy = bpy.context.object
    C.boolean(bx, cy, 'UNION')
    bx.location = (math.cos(a) * TW / 2, math.sin(a) * TW / 2, 2.55); bx.rotation_euler = (0, 0, a + R90)
    C.boolean(tower, bx)
# the broken top: a jagged cutter, higher at the north-west corner
bpy.ops.mesh.primitive_grid_add(x_subdivisions=24, y_subdivisions=24, size=8)
cut = bpy.context.object
C.deform(cut, lambda p: Vector((p.x, p.y, 4.55 + 0.35 * (-p.x - p.y) / 4 + 0.35 * noise.noise(Vector((p.x, p.y, 0)) * 1.3) + 0.25 * (noise.cell(Vector((math.floor(p.x * 2.2), math.floor(p.y * 2.2), 0))) ))))
sol = cut.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 6; sol.offset = 1; C.apply_all(cut)
C.boolean(tower, cut)
b = tower.modifiers.new('bev', 'BEVEL'); b.width = 0.05; b.segments = 2; b.limit_method = 'ANGLE'
C.apply_all(tower)
C.remesh(tower, 0.035 * VOX)
C.weather(tower, (TW / 2, TW / 2, (ZT - ZB) / 2), 31, amt=0.6, strata=False)
C.smooth(tower)
TPOS = Vector((1.6, 0.6, 0)); TILT = (math.radians(2.0), math.radians(5.5), math.radians(12))
tower.location = TPOS; tower.rotation_euler = TILT
tower['pivot'] = [0, 0, 0]
bpy.context.view_layer.update()
TM = tower.matrix_world.copy()
# the lake inside the tower: clear the rock out of its shaft down below the waterline
shaft = C.box('shaft', (TW - 2 * WT - 0.1, TW - 2 * WT - 0.1, 8.0)); shaft.matrix_world = TM @ Matrix.Translation((0, 0, -0.8))
C.boolean(rocks, shaft)

# ------------------------------------------------------------------ timber: headstock, broken rafters, mooring post
def beam(name, size, loc_local, rot_local=(0, 0, 0), world=False):
    o = C.box(name, size)
    m = Matrix.Translation(loc_local) @ Euler(rot_local).to_matrix().to_4x4()
    o.matrix_world = m if world else TM @ m
    return o
timbers = [beam('headstock', (TW + 0.3, 0.32, 0.36), Vector((0, 0, 3.95))),
           beam('rafter1', (0.22, 0.2, 3.6), Vector((-0.6, 0.9, 5.4)), (math.radians(28), math.radians(-35), 0)),
           beam('rafter2', (0.2, 0.2, 2.6), Vector((0.9, -0.7, 5.1)), (math.radians(-40), math.radians(20), 0.4)),
           beam('post', (0.26, 0.26, 2.6), Vector((-9.2, -1.4, 0.3)), (math.radians(6), math.radians(-9), 0), world=True),
           beam('plank1', (1.8, 0.32, 0.08), Vector((-9.0, -0.6, 0.1)), (0, math.radians(-4), 0.25), world=True),
           beam('plank2', (1.6, 0.3, 0.08), Vector((-8.6, -0.1, 0.08)), (0.05, math.radians(3), 0.1), world=True)]
for t in timbers:
    bv = t.modifiers.new('bev', 'BEVEL'); bv.width = 0.03; bv.segments = 1
    C.apply_all(t)
timber = C.join(timbers, 'timber'); timber['pivot'] = [0, 0, 0]

def drop(x, y, names=('rocks',)):
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
    o = Vector((x, y, 30))
    for _ in range(4):
        hit, loc, nrm, idx, ob, mtx = bpy.context.scene.ray_cast(dg, o, Vector((0, 0, -1)))
        if not hit: return None, None
        if ob.name in names: return loc.z, nrm
        o = loc - Vector((0, 0, 0.01))
    return None, None
# fallen blocks from the belfry, on the rocks
blks = []
for k in range(5):
    s = rnd.uniform(0.35, 0.6)
    o = C.box('blk', (s * 1.6, s, s * 0.8))
    b = o.modifiers.new('bev', 'BEVEL'); b.width = 0.04; b.segments = 2; C.apply_all(o)
    C.remesh(o, 0.03 * VOX); C.weather(o, (s * 0.8, s * 0.5, s * 0.4), 60 + k, amt=1.0, strata=False)
    a = rnd.uniform(-1.2, 1.6); r = rnd.uniform(3.2, 5.2)
    x, y = TPOS.x + math.cos(a) * r, TPOS.y + math.sin(a) * r * 0.8
    z, n = drop(x, y)
    o.location = (x, y, (z if z is not None else 1.0) + s * 0.25)
    o.rotation_euler = (rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(0, 6))
    blks.append(o)
blocks = C.join(blks, 'blocks'); blocks['pivot'] = [0, 0, 0]

# ------------------------------------------------------------------ the bell (1.2 m mouth, 1.2 m tall), hangs plumb
PROF = [(0.60, 0.00), (0.625, 0.04), (0.61, 0.10), (0.55, 0.20), (0.47, 0.36), (0.42, 0.55), (0.395, 0.75),
        (0.385, 0.90), (0.37, 1.00), (0.33, 1.07), (0.22, 1.11), (0.0, 1.12)]
INNER = [(0.0, 1.05), (0.2, 1.04), (0.31, 1.0), (0.335, 0.9), (0.345, 0.75), (0.37, 0.55), (0.42, 0.36), (0.5, 0.2), (0.555, 0.08), (0.56, 0.0)]
import bmesh
SEG = 48
bm = bmesh.new()
loop = PROF + INNER
rings = []
for (r, z) in loop:
    ring = []
    for k in range(SEG):
        a = k / SEG * 6.2832
        ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
    rings.append(ring)
for i in range(len(rings)):
    j = (i + 1) % len(rings)
    for k in range(SEG):
        k2 = (k + 1) % SEG
        try: bm.faces.new((rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]))
        except ValueError: pass
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
bell_me = bpy.data.meshes.new('bell'); bm.to_mesh(bell_me); bm.free()
bell = bpy.data.objects.new('bell', bell_me); bpy.context.collection.objects.link(bell)
# crown loops and the clapper
bpy.ops.mesh.primitive_torus_add(major_radius=0.12, minor_radius=0.035, location=(0, 0, 1.2), rotation=(R90, 0, 0))
crown = bpy.context.object
bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.025, depth=0.8, location=(0, 0, 0.62))
rod = bpy.context.object
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.1, segments=12, ring_count=8, location=(0, 0, 0.22))
ball = bpy.context.object
bell = C.join([bell, crown, rod, ball], 'bell')
sub = bell.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; C.apply_all(bell)
C.along_normals(bell, lambda p, n: 0.004 * noise.noise(p * 14) - 0.006 * max(0.0, noise.noise(p * 5)))
C.smooth(bell)
# hang it: crown just under the headstock, plumb (the tower leans, the bell doesn't)
hang = TM @ Vector((0, 0, 3.95 - 0.18))
bell.location = hang - Vector((0, 0, 1.24)); bell.rotation_euler = (0, 0, 0.3)
bell['pivot'] = list(hang)

# ------------------------------------------------------------------ materials
# the bell's band: runes round its waist, cylinder-mapped, glowing teal when rung
def bell_material():
    m = C.bronze_material('m_bell')
    nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sp.inputs['Vector'])
    at = N.new('ShaderNodeMath'); at.operation = 'ARCTAN2'; L.new(sp.outputs['Y'], at.inputs[0]); L.new(sp.outputs['X'], at.inputs[1])
    u = N.new('ShaderNodeMath'); u.operation = 'MULTIPLY_ADD'; L.new(at.outputs[0], u.inputs[0]); u.inputs[1].default_value = 1 / 6.2832; u.inputs[2].default_value = 0.5
    v = N.new('ShaderNodeMapRange'); L.new(sp.outputs['Z'], v.inputs['Value']); v.inputs['From Min'].default_value = 0.2; v.inputs['From Max'].default_value = 0.36
    cv = N.new('ShaderNodeCombineXYZ'); L.new(u.outputs[0], cv.inputs['X']); L.new(v.outputs[0], cv.inputs['Y'])
    gi = N.new('ShaderNodeTexImage'); gi.image = bpy.data.images.load(os.path.join(C.CARVE, 'bell_band_g.png')); gi.extension = 'CLIP'
    L.new(cv.outputs['Vector'], gi.inputs['Vector'])
    L.new(gi.outputs['Color'], bs.inputs['Emission Color'])
    k = N.new('ShaderNodeValue'); k.name = 'GLOWK'; k.outputs[0].default_value = 5.0; L.new(k.outputs[0], bs.inputs['Emission Strength'])
    # the band is also cast in relief: bump from the same map
    hi = N.new('ShaderNodeTexImage'); hi.image = bpy.data.images.load(os.path.join(C.CARVE, 'bell_band_h.png')); hi.extension = 'CLIP'
    hi.image.colorspace_settings.name = 'Non-Color'; L.new(cv.outputs['Vector'], hi.inputs['Vector'])
    old = bs.inputs['Normal'].links[0].from_node if bs.inputs['Normal'].links else None
    bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.6; bp.inputs['Distance'].default_value = 0.004
    L.new(hi.outputs['Color'], bp.inputs['Height'])
    if old: L.new(old.outputs['Normal'], bp.inputs['Normal'])
    L.new(bp.outputs['Normal'], bs.inputs['Normal'])
    return m
C.assign(bell, bell_material())
C.assign(rocks, C.rock_material('m_rocks', lichen=0.45, sat=0.15, val=1.1, wet_below=0.3))
C.assign(tower, C.rock_material('m_tower', folder='medieval_blocks_02', scale=0.85, sat=0.2, val=1.15, lichen=0.6, wet_below=0.35))
C.assign(blocks, C.rock_material('m_blocks', folder='medieval_blocks_02', scale=0.85, sat=0.2, val=1.1, lichen=0.4, wet_below=0.3))
C.assign(timber, C.wood_material('m_timber', tint=(0.3, 0.22, 0.16)))

# ------------------------------------------------------------------ render-only: the Mere, tufts, night
bpy.ops.mesh.primitive_plane_add(size=600, location=(0, 0, 0))
water = bpy.context.object; water.name = 'water'; water['render_only'] = True
wm = bpy.data.materials.new('water'); wm.use_nodes = True; wb = wm.node_tree.nodes['Principled BSDF']
wb.inputs['Base Color'].default_value = (0.003, 0.012, 0.012, 1); wb.inputs['Roughness'].default_value = 0.04
wn = wm.node_tree.nodes.new('ShaderNodeTexNoise'); wn.inputs['Scale'].default_value = 0.9; wn.inputs['Detail'].default_value = 6
wbp = wm.node_tree.nodes.new('ShaderNodeBump'); wbp.inputs['Strength'].default_value = 0.08
wm.node_tree.links.new(wn.outputs['Fac'], wbp.inputs['Height']); wm.node_tree.links.new(wbp.outputs['Normal'], wb.inputs['Normal'])
water.data.materials.append(wm)
grass = C.load_scan('grass_medium_01'); ferns = C.load_scan('fern_02'); mossy = C.load_scan('rock_moss_set_02')
dens = 1.0 if Q == 'final' else 0.4
for k in range(int(160 * dens)):
    x, y = rnd.uniform(-8, 8), rnd.uniform(-6, 6)
    if (Vector((x, y, 0)) - TPOS).length < 2.6: continue
    z, n = drop(x, y, ('rocks', 'blocks'))
    if z is None or z < 0.45 or n.z < 0.75: continue
    C.place(rnd.choice(grass + ferns), (x, y, z - 0.03), rnd.uniform(0, 6.3), rnd.uniform(0.5, 1.0))
for k in range(int(10 * dens) + 2):
    x, y = rnd.uniform(-8, 8), rnd.uniform(-6, 6)
    z, n = drop(x, y)
    if z is None or z < 0.2: continue
    C.place(rnd.choice(mossy), (x, y, z - 0.05), rnd.uniform(0, 6.3), rnd.uniform(0.6, 1.2)) if mossy else None
C.world('night.hdr', 0.35, 200)
moon, mdir = C.sun('moonlight', 0.7, (0.72, 0.8, 1.0), 24, 112, 0.6)
C.moon_disc(mdir, k=5.0)
glow = C.point('bell_glow', TM @ Vector((0, 0, 2.6)), 90, (0.37, 0.88, 0.82), 0.4); glow['render_only'] = True
# cameras: from the ferry (west, low over the water), a close look into the belfry, overview
C.cam('cam_hero', (-24.0, -9.0, 1.3), (1.0, 0.5, 2.6), 40)
C.cam('cam_bell', (-4.6, -1.6, 3.3), (TPOS.x, TPOS.y, 3.0), 30)
C.cam('cam_top', (-20.0, -24.0, 15.0), (0.5, 0.0, 1.0), 32)
C.cam('cam_east', (22.0, 10.0, 2.4), (1.0, 0.5, 2.4), 38)
bpy.context.scene.camera = bpy.data.objects['cam_hero']
C.cycles(48)
C.save(OUT, {'atlases': [{'name': 'isle', 'size': 2048, 'objects': {'rocks': 1000, 'tower': 1260, 'timber': 140, 'blocks': 150}, 'separate': False, 'ray': 0.4},
                         {'name': 'bell', 'size': 512, 'objects': {'bell': 420}, 'separate': True, 'rough': 0.5, 'metal': 0.6, 'cage': 0.02, 'ray': 0.05}],
             'aux': [], 'out': 'drowned_bell_isle'})
