# Bake the high-detail arch down to a web mesh.
# bpyenv/bin/python bake.py out/arch_final.blend out/bake [texsize]   (see README.md)
# Decimates each arch stone to a budget, joins them, unwraps, bakes
# normal / AO / base colour / emission from the sculpt, writes a .glb.
import bpy, sys, os, time
f, out = sys.argv[1], sys.argv[2]
TS = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
out = os.path.abspath(out); os.makedirs(out, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
sc = bpy.context.scene
BUDGET = {'pier_W': 420, 'pier_E': 420, 'lintel': 560, 'plinth_0a': 90, 'plinth_0b': 90, 'plinth_1a': 90, 'plinth_1b': 90}
highs = [bpy.data.objects[n] for n in BUDGET]
# keep only what affects the bake: arch stones + ground (contact AO); hide scatter
for o in bpy.data.objects:
    if o.type == 'MESH' and o not in highs and o.name not in ('ground', 'road'): o.hide_render = True
lows = []
for h in highs:
    lo = h.copy(); lo.data = h.data.copy(); lo.name = h.name + '_lo'
    sc.collection.objects.link(lo)
    tris = sum(len(p.vertices) - 2 for p in h.data.polygons)
    d = lo.modifiers.new('dec', 'DECIMATE'); d.ratio = BUDGET[h.name] / tris
    bpy.context.view_layer.objects.active = lo
    bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True)
    bpy.ops.object.modifier_apply(modifier='dec')
    lows.append(lo)
bpy.ops.object.select_all(action='DESELECT')
for lo in lows: lo.select_set(True)
bpy.context.view_layer.objects.active = lows[0]
bpy.ops.object.join(); lo = bpy.context.object; lo.name = 'waystone'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for p in lo.data.polygons: p.use_smooth = True
lo.data.materials.clear()
tris = sum(len(p.vertices) - 2 for p in lo.data.polygons)
print('low tris', tris)
# unwrap
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=1.0)
bpy.ops.uv.pack_islands(margin=0.003)
bpy.ops.object.mode_set(mode='OBJECT')
# bake target material with one image node per pass
m = bpy.data.materials.new('waystone'); m.use_nodes = True; lo.data.materials.append(m)
N = m.node_tree.nodes
imgs = {}
for k, col in (('normal', False), ('ao', False), ('color', True), ('emit', True)):
    im = bpy.data.images.new('ws_' + k, TS, TS, float_buffer=False)
    if not col: im.colorspace_settings.name = 'Non-Color'
    n = N.new('ShaderNodeTexImage'); n.image = im; n.name = k; imgs[k] = (im, n)
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
bk = sc.render.bake
bk.use_selected_to_active = True; bk.cage_extrusion = 0.06; bk.max_ray_distance = 0.25; bk.margin = 8
def bake(kind, samples, **kw):
    for n in N: n.select = False
    N.active = imgs[kind][1]; imgs[kind][1].select = True
    bpy.ops.object.select_all(action='DESELECT')
    for h in highs: h.select_set(True)
    lo.select_set(True); bpy.context.view_layer.objects.active = lo
    sc.cycles.samples = samples
    t = time.time()
    bpy.ops.object.bake(**kw)
    imgs[kind][0].filepath_raw = os.path.join(out, 'ws_%s.png' % kind); imgs[kind][0].file_format = 'PNG'; imgs[kind][0].save()
    print('baked', kind, '%.0fs' % (time.time() - t))
bake('normal', 1, type='NORMAL', normal_space='TANGENT')
bake('color', 1, type='DIFFUSE', pass_filter={'COLOR'})
bake('emit', 1, type='EMIT')
bake('ao', 64, type='AO')
# wire the low material for the glb: colour, normal, emission
L = m.node_tree.links; bs = N['Principled BSDF']
L.new(imgs['color'][1].outputs['Color'], bs.inputs['Base Color'])
nm = N.new('ShaderNodeNormalMap'); L.new(imgs['normal'][1].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
L.new(imgs['emit'][1].outputs['Color'], bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = 1.0
bs.inputs['Roughness'].default_value = 0.9
# glTF occlusion goes through a 'glTF Material Output' group
g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
gn = N.new('ShaderNodeGroup'); gn.node_tree = g
sep = N.new('ShaderNodeSeparateColor'); L.new(imgs['ao'][1].outputs['Color'], sep.inputs['Color']); L.new(sep.outputs[0], gn.inputs['Occlusion'])
bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'waystone.glb'), use_selection=True, export_format='GLB',
                          export_image_format='JPEG', export_jpeg_quality=88, export_yup=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'waystone_lo.blend'))
print('done', tris, 'tris', os.path.getsize(os.path.join(out, 'waystone.glb')) // 1024, 'KB')
