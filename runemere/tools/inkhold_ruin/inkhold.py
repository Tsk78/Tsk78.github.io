# Inkhold Ruin (Runemere skyline piece, not visitable), source model.
#   bpyenv/bin/python inkhold.py <out.blend> [draft|final]
# Spec (plan 3.9 / 7.2): a broken castle silhouette on the north ridge at
# (205, 342), z 58, about 52 x 14 m and 22 m tall, seen only from far away
# against the sky. Two versions come out of one set of primitives:
#   'inkhold_lo'  the clean, very low-poly silhouette (the web mesh, ~1k tris)
#   'inkhold'     a remeshed, weathered copy that is baked onto it.
# Local frame: ruin centre at the origin, ground z 0, it faces south (-y),
# towards the Mere and the rest of the valley.
import bpy, bmesh, math, random, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'moonring'))
from mathutils import Vector, noise
import common as C

OUT, Q = C.cli()
VOX = {'draft': 2.0, 'final': 1.0}[Q]
C.reset()
rnd = random.Random(42)

def prism(name, pts, y0, y1):
    """Extrude a polygon drawn in the x-z plane between y0 and y1 (cutters, broken tops)."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]; b = [bm.verts.new((x, y1, z)) for x, z in pts]
    bm.faces.new(a); bm.faces.new(list(reversed(b)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n; bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o

def jag(x0, x1, zlo, zhi, n, seed, y0=-30, y1=30):
    """A cutter that removes everything above a broken, stepped skyline line."""
    r = random.Random(seed); pts = [(x0 - 1, 60)]
    for i in range(n + 1):
        t = i / n; x = x0 + (x1 - x0) * t
        z = zlo + (zhi - zlo) * t + r.uniform(-1, 1) * (zhi - zlo + 2) * 0.18
        pts.append((x, z)); pts.append((x + (x1 - x0) / n * 0.5, z + r.uniform(-0.8, 0.8)))
    pts.append((x1 + 1, 60))
    return prism('jag', pts, y0, y1)

parts = []
# ---- the ridge the ruin stands on: a rough mound that hides where it meets the terrain
bpy.ops.mesh.primitive_grid_add(x_subdivisions=16, y_subdivisions=6, size=1)
skirt = bpy.context.object; skirt.name = 'skirt'
def ridge(p):
    x, y = p.x * 62, p.y * 22                          # 62 x 22 m
    u, v = abs(p.x) * 2, abs(p.y) * 2                  # 0 at the middle, 1 at the rim
    edge = max(u ** 3, v ** 2)
    z = 1.2 + 1.5 * noise.noise(Vector((x * 0.09, y * 0.09, 3.0))) - 7.0 * edge
    return Vector((x, y + 1.0, z))
C.deform(skirt, ridge)
sol = skirt.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 4.0; sol.offset = -1; C.apply_all(skirt)   # closed, so it remeshes
parts.append(skirt)

# ---- curtain wall, west round tower to the keep, with a breach
wall = C.box('wall', (44, 2.2, 10), (-1.5, 0, 5))
merl = []
for k in range(30):
    if rnd.random() < 0.35: continue                  # gaps where merlons have fallen
    x = -23 + k * 1.5
    merl.append(C.box('m', (0.8, 2.2, 1.2), (x, 0, 10.6)))
wall = C.join([wall] + merl, 'wall')
C.boolean(wall, prism('breach', [(-14.5, 12), (-12.0, 3.2), (-9.5, 3.8), (-7.0, 12)], -3, 3))      # the breach
C.boolean(wall, prism('lost', [(13, 13), (14.5, 7.5), (22, 6.0), (22, 13)], -3, 3))                 # wall falls away east of the keep
C.boolean(wall, jag(-23.5, -15, 10.8, 9.4, 6, 3))
gate = C.box('gate', (3.0, 6, 3.6), (0.6, 0, 1.8))                                                   # the gate arch, sky through it
bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=1.5, depth=6, location=(0.6, 0, 3.6), rotation=(math.radians(90), 0, 0))
C.boolean(gate, bpy.context.object, 'UNION'); C.boolean(wall, gate)
parts.append(wall)
# ---- west round tower (roof gone, top broken)
bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=3.6, depth=16, location=(-21, 0.6, 8))
rt = bpy.context.object; rt.name = 'roundtower'
bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=2.6, depth=16, location=(-21, 0.6, 9.5))
C.boolean(rt, bpy.context.object)
for k in range(7):                                  # a crown of merlons, half of them gone
    if k in (2, 3, 5): continue
    a = k / 7 * 6.283 + 0.2
    m = C.box('rm', (1.1, 1.0, 1.4), (-21 + math.cos(a) * 3.1, 0.6 + math.sin(a) * 3.1, 16.6), (0, 0, a))
    C.boolean(rt, m, 'UNION')
C.boolean(rt, prism('rtb', [(-26, 20), (-26, 14.8), (-21.5, 16.1), (-19.5, 13.2), (-16, 12.6), (-16, 20)], -6, 6))
C.boolean(rt, C.box('slit', (0.35, 12, 1.6), (-21, 0.6, 9.5)))
parts.append(rt)
# ---- the gate turret, tall and thin, by the breach
tt = C.box('turret', (3.6, 3.6, 17.5), (-4.5, -0.2, 8.75))
C.boolean(tt, C.box('tin', (2.4, 2.4, 18), (-4.5, -0.2, 10)))
C.boolean(tt, C.box('tw1', (0.7, 8, 2.2), (-4.5, -0.2, 13.2)))
C.boolean(tt, prism('ttb', [(-7, 20), (-7, 17.6), (-5.2, 16.2), (-3.6, 17.8), (-2, 15.4), (-2, 20)], -5, 5))
parts.append(tt)
# ---- the keep: 22 m, hollow, its top torn diagonally, lancet windows the sky shows through
kp = C.box('keep', (9.5, 9.0, 22.5), (8.5, 1.0, 11.25))
C.boolean(kp, C.box('kin', (7.3, 6.8, 24), (8.5, 1.0, 13)))
for z in (8.5, 13.5):
    for x in (6.6, 10.4):
        win = C.box('w', (0.9, 14, 2.4), (x, 1.0, z))
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.45, depth=14, location=(x, 1.0, z + 1.2), rotation=(math.radians(90), 0, 0))
        C.boolean(win, bpy.context.object, 'UNION'); C.boolean(kp, win)
win = C.box('w', (1.2, 14, 3.4), (8.5, 1.0, 18.4)); C.boolean(kp, win)
C.boolean(kp, prism('kb', [(3, 30), (3, 22.6), (5.6, 21.2), (7.2, 22.4), (9.0, 18.6), (10.6, 19.6), (12.0, 15.4), (14, 14.6), (14, 30)], -6, 8))
parts.append(kp)
# corner turret on the keep (a bartizan) - a strong silhouette accent
bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=1.1, depth=4.2, location=(3.9, -3.3, 20.0))
bz = bpy.context.object; bz.name = 'bartizan'
bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=1.1, radius2=0.2, depth=1.8, location=(3.9, -3.3, 17.0), rotation=(math.pi, 0, 0))
C.boolean(bz, bpy.context.object, 'UNION')
parts.append(bz)
# ---- the east stub: a broken corner tower
et = C.box('etower', (5, 5, 12), (21.5, 1.5, 6))
C.boolean(et, C.box('ein', (3.4, 3.4, 13), (21.5, 1.5, 7)))
C.boolean(et, prism('eb', [(18, 20), (18, 11.6), (20.2, 9.0), (22.4, 10.6), (25, 6.8), (25, 20)], -4, 6))
parts.append(et)
# ---- a leaning fragment of the old hall gable behind the wall (gives depth when seen from an angle)
gb = prism('gable', [(15, 0), (15, 10), (18.2, 14.5), (19.6, 12.2), (19.2, 0)], 4.5, 5.3)
parts.append(gb)

lo = C.join(parts, 'inkhold_lo')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bm = bmesh.new(); bm.from_mesh(lo.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.01)
bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1), verts=bm.verts, edges=bm.edges)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(lo.data); bm.free()
for p in lo.data.polygons: p.use_smooth = False
print('low tris', C.tris(lo))

# ---- the weathered high copy
hi = lo.copy(); hi.data = lo.data.copy(); hi.name = 'inkhold'; bpy.context.collection.objects.link(hi)
C.remesh(hi, 0.09 * VOX)
C.weather(hi, (40, 40, 40), 5, amt=1.2, strata=True, chips=False)
off = Vector((3.3, 1.1, 7.7))
C.along_normals(hi, lambda p, n: 0.12 * noise.fractal((p + off) * 0.3, 0.7, 2.0, 3) - 0.1 * max(0.0, noise.noise((p + off) * 0.9)))
C.smooth(hi)
hi['pivot'] = [0, 0, 0]; lo['pivot'] = [0, 0, 0]
lo.hide_render = True
mat = C.rock_material('m_inkhold', folder='medieval_blocks_02', scale=0.32, sat=0.12, val=1.0, lichen=0.5)
C.assign(hi, mat); C.assign(lo, mat)

# ---- scene: dusk behind it (it is a skyline piece), and night
C.world('dusk.hdr', 0.6, 180)
sun, sdir = C.sun('sun', 2.5, (1.0, 0.7, 0.45), 6, 300, 1.0)
C.cam('cam_hero', (-30.0, -170.0, -12.0), (0.0, 0.0, 9.0), 70)     # from the valley, ~170 m away and below
C.cam('cam_near', (-34.0, -52.0, 1.0), (2.0, 0.0, 9.0), 35)
C.cam('cam_front', (0.0, -95.0, 8.0), (0.0, 0.0, 9.0), 50)
bpy.context.scene.camera = bpy.data.objects['cam_hero']
C.cycles(48)
C.save(OUT, {'atlases': [{'name': 'inkhold', 'size': 1024, 'objects': {'inkhold': 0}, 'lows': {'inkhold': 'inkhold_lo'},
                          'separate': False, 'flat': True, 'cage': 0.3, 'ray': 0.8, 'ao_samples': 32}],
             'aux': [], 'out': 'inkhold_ruin'})
