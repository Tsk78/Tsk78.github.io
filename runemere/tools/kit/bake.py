# Bake a landmark's high twins onto its low parts and export one .glb.
# python bake.py built.blend outdir name [texsize] [ao_samples] [ao_distance]
# Low parts (LO_*) are joined per runtime node (custom prop 'node': 'main', or
# e.g. 'mill_wheel' for something that animates), share one atlas, and keep one
# material per glyph group (stone, timber, thatch, ...), so the site can give
# each its own glyph cell. KOI_* objects (vertex-coloured) are exported as is.
import bpy, sys, os, time, json
f, out, name = sys.argv[1:4]
TS = int(sys.argv[4]) if len(sys.argv) > 4 else 1024
AOS = int(sys.argv[5]) if len(sys.argv) > 5 else 32
AOD = float(sys.argv[6]) if len(sys.argv) > 6 else 2.0
out = os.path.abspath(out); os.makedirs(out, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
sc = bpy.context.scene
lows = [o for o in bpy.data.objects if o.name.startswith('LO_')]
highs = [o for o in bpy.data.objects if o.name.startswith('HI_')]
koi = [o for o in bpy.data.objects if o.name.startswith('KOI_')]
# only what shapes the bake stays renderable: highs, and the ground for contact AO
for o in bpy.data.objects:
    if o.type == 'MESH' and o not in highs and o.name != 'ground': o.hide_render = True
for o in lows: o.hide_render = False
sc.world.light_settings.distance = AOD
# one high object: selected-to-active casts against every selected object per pixel
bpy.ops.object.select_all(action='DESELECT')
for o in highs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
bpy.context.view_layer.objects.active = highs[0]
bpy.ops.object.join(); highs = [bpy.context.object]; highs[0].name = 'HI_all'
# remember each low's runtime node, then join everything into one bake target
nodes = sorted({o.get('node', 'main') for o in lows}, key=lambda n: (n != 'main', n))
for o in lows:
    a = o.data.attributes.new('node_id', 'INT', 'FACE')
    a.data.foreach_set('value', [nodes.index(o.get('node', 'main'))] * len(o.data.polygons))
bpy.ops.object.select_all(action='DESELECT')
for o in lows: o.select_set(True)
bpy.context.view_layer.objects.active = lows[0]
bpy.ops.object.join(); lo = bpy.context.object; lo.name = name
groups = [m.name[2:] for m in lo.data.materials]          # slot -> glyph group
tris = sum(len(p.vertices) - 2 for p in lo.data.polygons)
print('low tris', tris, 'groups', groups, 'nodes', nodes)
bm = bpy.data.materials.new('BAKE'); bm.use_nodes = True
for i in range(len(lo.data.materials)): lo.data.materials[i] = bm
N = bm.node_tree.nodes
imgs = {}
for k, col in (('normal', False), ('ao', False), ('color', True), ('emit', True)):
    im = bpy.data.images.new('%s_%s' % (name, k), TS, TS, float_buffer=False)
    if not col: im.colorspace_settings.name = 'Non-Color'
    n = N.new('ShaderNodeTexImage'); n.image = im; imgs[k] = (im, n)
# emission at a bakeable level (renders use brighter values)
for m in bpy.data.materials:
    if m.get('emit_strength', 0) > 0 and m.use_nodes:
        m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 1.0
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
bk = sc.render.bake
bk.use_selected_to_active = True; bk.cage_extrusion = float(os.environ.get('BAKE_CAGE', 0.08))
bk.max_ray_distance = float(os.environ.get('BAKE_RAY', 0.22)); bk.margin = 6
def bake(kind, samples, **kw):
    for n in N: n.select = False
    N.active = imgs[kind][1]; imgs[kind][1].select = True
    bpy.ops.object.select_all(action='DESELECT')
    for h in highs: h.select_set(True)
    lo.select_set(True); bpy.context.view_layer.objects.active = lo
    sc.cycles.samples = samples
    t = time.time(); bpy.ops.object.bake(**kw)
    imgs[kind][0].filepath_raw = os.path.join(out, '%s_%s.png' % (name, kind)); imgs[kind][0].file_format = 'PNG'; imgs[kind][0].save()
    print('baked', kind, '%.0fs' % (time.time() - t), flush=True)
only = os.environ.get('BAKE_ONLY', 'normal,color,emit,ao').split(',')
if 'normal' in only: bake('normal', 1, type='NORMAL', normal_space='TANGENT')
if 'color' in only: bake('color', 1, type='DIFFUSE', pass_filter={'COLOR'})
if 'emit' in only: bake('emit', 1, type='EMIT')
if 'ao' in only: bake('ao', AOS, type='AO')
for k in imgs:   # reuse earlier passes when only some were re-baked
    p = os.path.join(out, '%s_%s.png' % (name, k))
    if k not in only and os.path.exists(p):
        imgs[k][0].source = 'FILE'; imgs[k][0].filepath = p; imgs[k][0].reload()
# missed rays leave invalid normals (blue < 0.55): flatten them, and fill the
# same texels in the other maps from their valid neighbours
import numpy as np
def arr(im):
    a = np.empty(TS * TS * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(TS, TS, 4)
def put(im, a, k):
    im.pixels.foreach_set(a.ravel()); im.filepath_raw = os.path.join(out, '%s_%s.png' % (name, k)); im.file_format = 'PNG'; im.save()
mpath = os.path.join(out, '%s_miss.npy' % name)
nimg = imgs['normal'][0]; na = arr(nimg)
if 'normal' in only or not os.path.exists(mpath):
    np.save(mpath, (na[:, :, 2] < 0.55) & (na[:, :, 3] > 0))
miss = np.load(mpath)
if miss.any():
    na[miss] = (0.5, 0.5, 1.0, 1.0); put(nimg, na, 'normal')
    for k in ('color', 'ao'):
        a = arr(imgs[k][0]); m = miss.copy(); valid = ~m & (a[:, :, :3].sum(2) > 0.003)
        for it in range(24):
            if not m.any(): break
            acc = np.zeros_like(a); cnt = np.zeros(a.shape[:2], np.float32)
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (2, 0), (-2, 0), (0, 2), (0, -2)):
                v = np.roll(valid, (dy, dx), (0, 1)); acc += np.roll(a, (dy, dx), (0, 1)) * v[:, :, None]; cnt += v
            fill = m & (cnt > 0)
            a[fill] = acc[fill] / cnt[fill][:, None]; valid |= fill; m &= ~fill
        put(imgs[k][0], a, k)
    print('filled', int(miss.sum()), 'missed texels', flush=True)
# one material per glyph group, all on the same four maps
LOOK = {'stone': (0.92, 0.0), 'timber': (0.85, 0.0), 'thatch': (1.0, 0.0), 'plaster': (0.9, 0.0), 'iron': (0.6, 0.3),
        'glow': (0.5, 0.0), 'lacquer': (0.5, 0.0), 'deck': (0.85, 0.0), 'wood': (0.85, 0.0), 'water': (0.2, 0.0)}
g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
for i, grp in enumerate(groups):
    m = bpy.data.materials.new(grp); m.use_nodes = True; nt = m.node_tree; L = nt.links; bs = nt.nodes['Principled BSDF']
    t = {}
    for k in imgs:
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = imgs[k][0]; t[k] = n
    L.new(t['color'].outputs['Color'], bs.inputs['Base Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap'); L.new(t['normal'].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
    L.new(t['emit'].outputs['Color'], bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = 1.0
    r, mt = LOOK.get(grp, (0.9, 0.0)); bs.inputs['Roughness'].default_value = r; bs.inputs['Metallic'].default_value = mt
    gn = nt.nodes.new('ShaderNodeGroup'); gn.node_tree = g
    sp = nt.nodes.new('ShaderNodeSeparateColor'); L.new(t['ao'].outputs['Color'], sp.inputs['Color']); L.new(sp.outputs[0], gn.inputs['Occlusion'])
    lo.data.materials[i] = m
# split runtime nodes (e.g. the mill wheel) into their own objects, pivot on their axle
objs = {'main': lo}
for k, nn in enumerate(nodes):
    if nn == 'main': continue
    bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    vals = [0] * len(lo.data.polygons); lo.data.attributes['node_id'].data.foreach_get('value', vals)
    for p, v in zip(lo.data.polygons, vals): p.select = (v == k)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    o = [x for x in bpy.context.selected_objects if x != lo][0]; o.name = nn
    piv = sc.get('pivot_' + nn)
    if piv:
        sc.cursor.location = piv; bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    objs[nn] = o
for o in objs.values():
    if 'node_id' in o.data.attributes: o.data.attributes.remove(o.data.attributes['node_id'])
    o.data.materials[:]  # keep slots
    # drop unused material slots per node
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.material_slot_remove_unused()
bpy.ops.object.select_all(action='DESELECT')
for o in list(objs.values()) + koi:
    o.hide_render = False; o.hide_viewport = False; o.hide_set(False); o.select_set(True)
glb = os.path.join(out, name + '.glb')
bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format='GLB', export_image_format='JPEG',
                          export_jpeg_quality=86, export_yup=True, export_apply=True)
info = {'tris': {k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in objs.items()},
        'koi_tris': sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in koi), 'groups': groups,
        'kb': os.path.getsize(glb) // 1024}
json.dump(info, open(os.path.join(out, name + '_info.json'), 'w'), indent=1)
# landmark manifest: the build's colliders and anchors (Blender, Z up) in the glb's frame (Y up)
man = json.loads(sc.get('manifest', '{}'))
if man:
    P = lambda p: [round(p[0], 3), round(p[2], 3), round(-p[1], 3)]
    def conv(v):
        if isinstance(v, dict): return {k: conv(x) for k, x in v.items()}
        if isinstance(v, list) and len(v) >= 3 and all(isinstance(x, (int, float)) for x in v[:3]): return P(v[:3]) + list(v[3:])
        if isinstance(v, list): return [conv(x) for x in v]
        return v
    man['colliders'] = [{'min': [round(a[0], 3), round(a[2], 3), round(-b[1], 3)], 'max': [round(b[0], 3), round(b[2], 3), round(-a[1], 3)]} for a, b in man['colliders']]
    man['anchors'] = conv(man['anchors'])
    for k, nd in man.get('nodes', {}).items():
        for f in ('pivot', 'axis'):
            if f in nd: nd[f] = P(nd[f])
    man['tris'] = dict(info['tris']); man['tris']['total'] = sum(info['tris'].values())
    if info['koi_tris']: man['tris']['koi_template'] = info['koi_tris']
    man['textures'] = {'size': TS, 'maps': ['baseColor', 'normal', 'occlusion', 'emissive'], 'format': 'jpeg in glb', 'shared_by_materials': groups}
    man['bytes'] = os.path.getsize(glb)
    json.dump(man, open(os.path.join(out, name + '.json'), 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, name + '_lo.blend'))
print('done', json.dumps(info))
