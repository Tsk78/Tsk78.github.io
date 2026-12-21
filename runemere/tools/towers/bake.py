# Bake a landmark's HIGH sources onto its joined LOW game mesh and export a glb.
# python bake.py <built.blend> <outdir> <name> [texsize] [ao samples]
# - joins every LOW piece into one mesh <name>, unwraps it (smart project, then
#   each island rotated so world up runs up the UV v axis, as the site's glyph
#   shader follows UVs), packs without rotation
# - bakes tangent normal, diffuse colour and AO from HIGH (selected to active)
# - exports <name> plus every NODES object (lit windows, fire, banners, quill)
#   as separate glTF nodes with their own materials
import bpy, sys, os, time, json, math
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
f, out, NAME = argv[0], argv[1], argv[2]
TS = int(argv[3]) if len(argv) > 3 else 2048
AOS = int(argv[4]) if len(argv) > 4 else 64
out = os.path.abspath(out); os.makedirs(out, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
sc = bpy.context.scene
C = {c.name: c for c in sc.collection.children}
lows = [o for o in C['LOW'].objects if o.type == 'MESH']
highs = [o for o in C['HIGH'].objects if o.type == 'MESH']
nodes = [o for o in C['NODES'].objects if o.type == 'MESH']
# one BVH for all sources: selected-to-active casts against every selected
# object in turn, so a hundred small HIGH pieces would bake a hundred times slower
bpy.ops.object.select_all(action='DESELECT')
for h in highs: h.hide_set(False); h.select_set(True)
bpy.context.view_layer.objects.active = highs[0]
bpy.ops.object.join(); highs = [bpy.context.object]; highs[0].name = 'HIGH_ALL'
for o in C['ENV'].objects:
    if o.type == 'MESH' and o.name != 'ground': o.hide_render = True
for o in nodes:
    if 'flame' in o.name: o.hide_render = True
# ------------------------------------------------------------------ join + unwrap
bpy.ops.object.select_all(action='DESELECT')
for o in lows: o.hide_set(False); o.hide_render = False; o.select_set(True)
bpy.context.view_layer.objects.active = lows[0]
bpy.ops.object.join(); lo = bpy.context.object; lo.name = NAME
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = lo.data
while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
me.uv_layers.new(name='UVMap')
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
# split normals at hard edges so flat walls stay flat in the low mesh
try:
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
except Exception as e:
    print('smooth by angle failed', e)
me.materials.clear()
# drop faces nobody can see (backs of frames buried in walls, caps under the
# roof or in the ground): a face whose every hemisphere ray hits the model
# (or the ground) within 60 m is enclosed
import bmesh, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree
bm = bmesh.new(); bm.from_mesh(me)
gv = [bm.verts.new(p) for p in ((-200, -200, -0.02), (200, -200, -0.02), (200, 200, -0.02), (-200, 200, -0.02))]
gf = bm.faces.new(gv)
bm.faces.ensure_lookup_table()
tree = BVHTree.FromBMesh(bm)
rr = random.Random(1)
dirs = []
while len(dirs) < 48:
    d = Vector((rr.uniform(-1, 1), rr.uniform(-1, 1), rr.uniform(-1, 1)))
    if 0.05 < d.length <= 1: dirs.append(d.normalized())
dead = []
for f in bm.faces:
    if f is gf: continue
    n = f.normal; c = f.calc_center_median()
    hidden = True
    for d in dirs:
        if d.dot(n) <= 0.05: continue
        for pt in (c, f.verts[0].co * 0.7 + c * 0.3):
            hit = tree.ray_cast(pt + n * 0.004 + d * 0.002, d, 60.0)
            if hit[0] is None: hidden = False; break
        if not hidden: break
    if hidden: dead.append(f)
dead.append(gf)
print('culled', len(dead) - 1, 'hidden faces')
bmesh.ops.delete(bm, geom=dead, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in gv if v.is_valid], context='VERTS')
bm.to_mesh(me); bm.free(); me.update()
tris = sum(len(p.vertices) - 2 for p in me.polygons)
print('low tris', tris)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.003, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.align_rotation(method='GEOMETRY', axis='Z')
bpy.ops.uv.pack_islands(rotate=False, margin=0.004, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
# ------------------------------------------------------------------ bake
m = bpy.data.materials.new(NAME); m.use_nodes = True; me.materials.append(m)
N = m.node_tree.nodes; L = m.node_tree.links
imgs = {}
for k, col in (('normal', False), ('ao', False), ('color', True)):
    sz = TS // 2 if k == 'ao' else TS          # occlusion is low frequency: half size
    im = bpy.data.images.new(NAME + '_' + k, sz, sz, float_buffer=False)
    if not col: im.colorspace_settings.name = 'Non-Color'
    n = N.new('ShaderNodeTexImage'); n.image = im; n.name = k; imgs[k] = (im, n)
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
bk = sc.render.bake
bk.use_selected_to_active = True; bk.cage_extrusion = 0.08; bk.max_ray_distance = 0.3; bk.margin = 6
def bake(kind, samples, **kw):
    for n in N: n.select = False
    N.active = imgs[kind][1]; imgs[kind][1].select = True
    bpy.ops.object.select_all(action='DESELECT')
    for h in highs: h.select_set(True)
    lo.select_set(True); bpy.context.view_layer.objects.active = lo
    sc.cycles.samples = samples
    t = time.time()
    bpy.ops.object.bake(**kw)
    im = imgs[kind][0]
    p = os.path.join(out, '%s_%s.%s' % (NAME, kind, 'jpg'))
    im.filepath_raw = p; im.file_format = 'JPEG'
    sc.render.image_settings.quality = {'normal': 90, 'color': 85, 'ao': 85}[kind]
    im.save()
    print('baked', kind, '%.0fs' % (time.time() - t))
bake('normal', 1, type='NORMAL', normal_space='TANGENT')
bake('color', 1, type='DIFFUSE', pass_filter={'COLOR'})
bake('ao', AOS, type='AO')
# reload as JPEG files so the exporter keeps them as JPEG
for k, (im, n) in imgs.items():
    p = os.path.join(out, '%s_%s.jpg' % (NAME, k))
    n.image = bpy.data.images.load(p)
    if k != 'color': n.image.colorspace_settings.name = 'Non-Color'
bs = N['Principled BSDF']
L.new(imgs['color'][1].outputs['Color'], bs.inputs['Base Color'])
nm = N.new('ShaderNodeNormalMap'); L.new(imgs['normal'][1].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
bs.inputs['Roughness'].default_value = 0.88; bs.inputs['Metallic'].default_value = 0.0
g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
gn = N.new('ShaderNodeGroup'); gn.node_tree = g
sep = N.new('ShaderNodeSeparateColor'); L.new(imgs['ao'][1].outputs['Color'], sep.inputs['Color']); L.new(sep.outputs[0], gn.inputs['Occlusion'])
# ------------------------------------------------------------------ export
bpy.ops.object.select_all(action='DESELECT')
lo.select_set(True)
for o in nodes:
    o.hide_set(False); o.select_set(True)
glb = os.path.join(out, NAME + '.glb')
bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format='GLB', export_image_format='AUTO',
                          export_jpeg_quality=88, export_yup=True, export_apply=True)
ntris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in nodes}
info = dict(body_tris=tris, node_tris=ntris, total_tris=tris + sum(ntris.values()), glb_bytes=os.path.getsize(glb), tex=TS)
json.dump(info, open(os.path.join(out, NAME + '_bake.json'), 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, NAME + '_lo.blend'))
print('done', info)
