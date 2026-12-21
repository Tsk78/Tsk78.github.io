# Bake a high-detail build down to a web .glb.
#   bpyenv/bin/python bake.py built.blend outdir [texsize_override]
# The build stores its bake spec in scene['r4_bake'] (JSON):
#   {"atlases": [{"name", "size", "objects": {high_name: tri_budget}, "separate": bool}],
#    "aux": [names kept visible for AO], "out": glb basename}
# Per atlas: decimate each high object to its budget, join, smart-UV, turn
# every UV island upright (world +z -> +v, the site's glyph shader follows
# UVs), pack, bake normal / base colour / emission / AO selected-to-active,
# then (separate=True) split back into one node per source object with its
# origin at the object's 'pivot' so the runtime can address each one.
import bpy, bmesh, sys, os, time, json, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
f, out = argv[0], os.path.abspath(argv[1])
TSO = int(argv[2]) if len(argv) > 2 else 0
os.makedirs(out, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
sc = bpy.context.scene
SPEC = json.loads(sc['r4_bake'])
allhigh = {n for a in SPEC['atlases'] for n in a['objects']}
for o in bpy.data.objects:   # only what affects the bake stays renderable
    if o.type == 'MESH' and o.name not in allhigh and o.name not in SPEC.get('aux', []): o.hide_render = True
    if o.type == 'LIGHT': o.hide_render = True
# emission is baked at unit strength (runtime scales it with emissiveIntensity)
for m in bpy.data.materials:
    if m.use_nodes and 'GLOWK' in m.node_tree.nodes: m.node_tree.nodes['GLOWK'].outputs[0].default_value = 1.0

def upright_islands(me):
    """Rotate each UV island so world +z runs along +v (horizontal faces don't vote)."""
    bm = bmesh.new(); bm.from_mesh(me); uvl = bm.loops.layers.uv.active
    bm.faces.ensure_lookup_table()
    parent = list(range(len(bm.faces)))
    def find(i):
        while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
        return i
    for e in bm.edges:
        if len(e.link_faces) != 2: continue
        f0, f1 = e.link_faces
        def uvs(fc):
            d = {}
            for l in fc.loops: d[l.vert.index] = l[uvl].uv.copy()
            return d
        a, b = uvs(f0), uvs(f1)
        if all((a[v.index] - b[v.index]).length < 1e-5 for v in e.verts):
            parent[find(f0.index)] = find(f1.index)
    isl = {}
    for fc in bm.faces: isl.setdefault(find(fc.index), []).append(fc)
    turned = 0
    for faces in isl.values():
        gx = gy = 0.0
        for fc in faces:
            ls = fc.loops
            for k in range(1, len(ls) - 1):
                p0, p1, p2 = ls[0].vert.co, ls[k].vert.co, ls[k + 1].vert.co
                u0, u1, u2 = ls[0][uvl].uv, ls[k][uvl].uv, ls[k + 1][uvl].uv
                e1 = u1 - u0; e2 = u2 - u0; det = e1.x * e2.y - e1.y * e2.x
                if abs(det) < 1e-12: continue
                dz1 = p1.z - p0.z; dz2 = p2.z - p0.z
                g = Vector(((dz1 * e2.y - dz2 * e1.y) / det, (e1.x * dz2 - e2.x * dz1) / det))
                if g.length < 1e-9: continue
                n = (p1 - p0).cross(p2 - p0); area = n.length / 2
                if area < 1e-12: continue
                wgt = area * (1 - abs(n.normalized().z))
                g.normalize(); gx += g.x * wgt; gy += g.y * wgt
        if gx * gx + gy * gy < 1e-10: continue
        th = math.pi / 2 - math.atan2(gy, gx)
        if abs(th) < 1e-3: continue
        c, s = math.cos(th), math.sin(th)
        cen = Vector((0.0, 0.0)); n = 0
        for fc in faces:
            for l in fc.loops: cen += l[uvl].uv; n += 1
        cen /= n
        for fc in faces:
            for l in fc.loops:
                d = l[uvl].uv - cen; l[uvl].uv = (cen.x + c * d.x - s * d.y, cen.y + s * d.x + c * d.y)
        turned += 1
    bm.to_mesh(me); bm.free()
    print('upright: turned', turned, 'of', len(isl), 'islands')

def select_only(objs, active):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active

results = []
for at in SPEC['atlases']:
    TS = TSO or at['size']; name = at['name']
    highs = [bpy.data.objects[n] for n in at['objects']]
    lows = []
    for i, h in enumerate(highs):
        if h.name in at.get('lows', {}):          # a hand-made low version exists: bake onto it as is
            lo = bpy.data.objects[at['lows'][h.name]]; lo.hide_render = False; tgt = n = 1
        else:
            lo = h.copy(); lo.data = h.data.copy(); lo.name = h.name + '_lo'
            sc.collection.objects.link(lo)
            n = sum(len(p.vertices) - 2 for p in h.data.polygons)
            tgt = at['objects'][h.name]
        if tgt < n:
            d = lo.modifiers.new('dec', 'DECIMATE'); d.ratio = tgt / n
            d.use_collapse_triangulate = True
        select_only([lo], lo)
        for m in list(lo.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
        # one temporary material per source, so the join can be split again
        lo.data.materials.clear(); tm = bpy.data.materials.new('tmp_%s_%d' % (name, i)); tm.use_nodes = True
        lo.data.materials.append(tm); lo['src'] = h.name
        lows.append(lo)
    select_only(lows, lows[0])
    bpy.ops.object.join(); lo = bpy.context.object; lo.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if not at.get('flat'):
        for p in lo.data.polygons: p.use_smooth = True
    ntris = sum(len(p.vertices) - 2 for p in lo.data.polygons)
    print(name, 'low tris', ntris)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=1.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    upright_islands(lo.data)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=False, margin=0.003)
    bpy.ops.object.mode_set(mode='OBJECT')
    imgs = {}
    for k, col in (('normal', False), ('ao', False), ('color', True), ('emit', True)):
        im = bpy.data.images.new('%s_%s' % (name, k), TS, TS, float_buffer=False)
        if not col: im.colorspace_settings.name = 'Non-Color'
        imgs[k] = im
    for m in lo.data.materials:
        for k, im in imgs.items():
            nd = m.node_tree.nodes.new('ShaderNodeTexImage'); nd.image = im; nd.name = k
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    bk = sc.render.bake
    bk.use_selected_to_active = True; bk.cage_extrusion = at.get('cage', 0.06); bk.max_ray_distance = at.get('ray', 0.3); bk.margin = 8
    def bake(kind, samples, **kw):
        for m in lo.data.materials:
            N = m.node_tree.nodes
            for nd in N: nd.select = False
            N.active = N[kind]; N[kind].select = True
        select_only(highs + [lo], lo)
        sc.cycles.samples = samples
        t = time.time()
        bpy.ops.object.bake(**kw)
        im = imgs[kind]; im.filepath_raw = os.path.join(out, '%s_%s.png' % (name, kind)); im.file_format = 'PNG'; im.save()
        print('baked', name, kind, '%.0fs' % (time.time() - t))
    bake('normal', 1, type='NORMAL', normal_space='TANGENT')
    bake('color', 1, type='DIFFUSE', pass_filter={'COLOR'})
    bake('emit', 1, type='EMIT')
    bake('ao', at.get('ao_samples', 24), type='AO')
    # the web material: colour, normal, emission, occlusion
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
    nd = {}
    for k, im in imgs.items():
        x = N.new('ShaderNodeTexImage'); x.image = im; nd[k] = x
    bs = N['Principled BSDF']
    L.new(nd['color'].outputs['Color'], bs.inputs['Base Color'])
    nm = N.new('ShaderNodeNormalMap'); L.new(nd['normal'].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
    L.new(nd['emit'].outputs['Color'], bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = 1.0
    bs.inputs['Roughness'].default_value = at.get('rough', 0.9); bs.inputs['Metallic'].default_value = at.get('metal', 0.0)
    g = bpy.data.node_groups.get('glTF Material Output')
    if not g:
        g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    gn = N.new('ShaderNodeGroup'); gn.node_tree = g
    sep = N.new('ShaderNodeSeparateColor'); L.new(nd['ao'].outputs['Color'], sep.inputs['Color']); L.new(sep.outputs[0], gn.inputs['Occlusion'])
    parts = [lo]
    if 'src' in lo: del lo['src']          # the join kept the first part's tag; the whole atlas is one node
    if at.get('separate'):
        select_only([lo], lo)
        bpy.ops.mesh.separate(type='MATERIAL')
        parts = [o for o in bpy.context.selected_objects]
    for p in parts:
        src = p.data.materials[p.data.polygons[0].material_index].name if p.data.materials and p.data.polygons else ''
        srcname = None
        for i, h in enumerate(highs):
            if src == 'tmp_%s_%d' % (name, i): srcname = h.name
        p.data.materials.clear(); p.data.materials.append(m)
        if at.get('separate') and srcname:
            p.name = srcname + '_web'
            piv = bpy.data.objects[srcname].get('pivot')
            if piv is not None:
                sc.cursor.location = Vector(piv)
                select_only([p], p); bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
            p['src'] = srcname
        results.append(p)
# export: the web nodes take the source names (the high objects step aside)
for p in results:
    if p.get('src') and p['src'] in bpy.data.objects: bpy.data.objects[p['src']].name = p['src'] + '_hi'
for p in results:
    if p.get('src'): p.name = p['src']
    p.data.name = p.name
select_only(results, results[0])
glb = os.path.join(out, SPEC['out'] + '.glb')
bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format='GLB',
                          export_image_format='JPEG', export_jpeg_quality=86, export_yup=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, SPEC['out'] + '_lo.blend'))
total = sum(sum(len(pl.vertices) - 2 for pl in p.data.polygons) for p in results)
info = {'tris': total, 'bytes': os.path.getsize(glb),
        'nodes': {p.name: {'tris': sum(len(pl.vertices) - 2 for pl in p.data.polygons),
                           'origin_blender': list(p.location),
                           'bbox_blender': [list(map(min, *[p.matrix_world @ Vector(c) for c in p.bound_box])),
                                            list(map(max, *[p.matrix_world @ Vector(c) for c in p.bound_box]))]} for p in results}}
json.dump(info, open(os.path.join(out, SPEC['out'] + '_bake.json'), 'w'), indent=1)
print('done', total, 'tris', info['bytes'] // 1024, 'KB')
