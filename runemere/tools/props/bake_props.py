# Bake the props scene into three kits that share one texture atlas each,
# export runemere/models/props/props_<kit>.glb and props.json.
# <bpy python> bake_props.py <props.blend> <outdir> [atlas px]
#
# Per prop: each mesh part gets a low copy (decimated to the prop's tri budget
# when the part is flagged dec=1), all lows of a kit are unwrapped together into
# one atlas, then colour / normal / emission / AO are baked part by part from
# the high parts of that prop (selected to active). Leaf cards (nobake=1) keep
# their UVs, which point at the painted leaf tiles in the top half of the
# foliage atlas.
import bpy, bmesh, sys, os, json, math, time, random
import numpy as np
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
src, out = os.path.abspath(argv[0]), os.path.abspath(argv[1])
TS = int(argv[2]) if len(argv) > 2 else 1024
os.makedirs(out, exist_ok=True)
tmp = os.path.join(os.path.dirname(src), 'bake_tmp'); os.makedirs(tmp, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=src)
sc = bpy.context.scene; vl = bpy.context.view_layer
GLYPH_IDS = {'dressed_stone': 0, 'rough_rock': 1, 'timber': 2, 'thatch': 3, 'foliage': 4, 'bark': 5, 'grass': 6,
             'water': 7, 'metal': 8, 'cloth': 9, 'rune': 10, 'glow': 11}
KITS = ['timber', 'stone', 'foliage']

def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
def kids(o):
    for c in o.children:
        yield c; yield from kids(c)
def select(objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    if active: vl.objects.active = active

roots = [o for o in sc.objects if o.type == 'EMPTY' and 'kit' in o.keys()]
for o in sc.objects:   # nothing renders unless asked to
    if o.type == 'MESH': o.hide_render = True

# ------------------------------------------------------------------ lows
LOW = {}    # low -> high
for r in roots:
    parts = [c for c in r.children if c.type == 'MESH']
    keep = [p for p in parts if p.get('nobake')]
    bake = [p for p in parts if not p.get('nobake') and not p.get('hionly')]
    avail = r['budget'] - sum(tris(p) for p in keep)
    fixed = sum(tris(p) for p in bake if not p.get('dec'))
    dec_t = sum(tris(p) for p in bake if p.get('dec'))
    for p in bake:
        lo = p.copy(); lo.data = p.data.copy(); lo.name = p.name + '__lo'
        sc.collection.objects.link(lo)
        lo.parent = p.parent; lo.matrix_parent_inverse = p.matrix_parent_inverse.copy(); lo.matrix_basis = p.matrix_basis.copy()
        lo.hide_render = False
        t = tris(p)
        if p.get('dec') and dec_t:
            share = max(24, (avail - fixed) * t / dec_t)
            if share < t:
                d = lo.modifiers.new('dec', 'DECIMATE'); d.ratio = share / t
                select([lo], lo); bpy.ops.object.modifier_apply(modifier='dec')
        # glyph class per vertex from the high's material slots (majority of faces)
        me = lo.data
        cls = [GLYPH_IDS.get(m.get('glyph', 'timber') if m else 'timber', 2) for m in me.materials] or [2]
        votes = [dict() for _ in me.vertices]
        for f in me.polygons:
            g = cls[min(f.material_index, len(cls) - 1)]
            for v in f.vertices: votes[v][g] = votes[v].get(g, 0) + f.area
        a = me.attributes.new('_glyph', 'FLOAT', 'POINT')
        a.data.foreach_set('value', [max(vv, key=vv.get) if vv else 2 for vv in votes])
        while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
        me.uv_layers.new(name='UVMap')
        LOW[lo] = p
    for p in keep:   # leaf cards: their own low
        me = p.data; cls = GLYPH_IDS.get(me.materials[0].get('glyph', 'foliage'), 4) if me.materials else 4
        a = me.attributes.new('_glyph', 'FLOAT', 'POINT'); a.data.foreach_set('value', [cls] * len(me.vertices))

# ------------------------------------------------------------------ unwrap + pack per kit
for kit in KITS:
    lows = [lo for lo in LOW if lo.parent and lo.parent['kit'] == kit]
    select(lows, lows[0])
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01, rotate_method='AXIS_ALIGNED_Y', area_weight=0.0, scale_to_bounds=False)
    if kit == 'foliage':
        # leaves take the top half: stretch islands 2x in v, pack, squash back into v 0..0.5
        bpy.ops.object.mode_set(mode='OBJECT')
        for lo in lows:
            uv = lo.data.uv_layers[0].data; arr = np.zeros(len(uv) * 2, np.float32); uv.foreach_get('uv', arr)
            arr[1::2] *= 2.0; uv.foreach_set('uv', arr)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(rotate=False, margin=0.004, shape_method='CONCAVE')
        bpy.ops.object.mode_set(mode='OBJECT')
        for lo in lows:
            uv = lo.data.uv_layers[0].data; arr = np.zeros(len(uv) * 2, np.float32); uv.foreach_get('uv', arr)
            arr[1::2] *= 0.5; uv.foreach_set('uv', arr)
    else:
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED_Y', margin=0.004, shape_method='CONCAVE')
        bpy.ops.object.mode_set(mode='OBJECT')
    print(kit, 'packed', len(lows), 'lows')

# ------------------------------------------------------------------ bake
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
bk = sc.render.bake
bk.use_selected_to_active = True; bk.use_clear = False; bk.margin = 6; bk.margin_type = 'EXTEND'
PASSES = [('color', True, dict(type='DIFFUSE', pass_filter={'COLOR'}), 1),
          ('normal', False, dict(type='NORMAL', normal_space='TANGENT'), 8),
          ('emit', True, dict(type='EMIT'), 1),
          ('ao', False, dict(type='AO'), 48)]
IM = {}
for kit in KITS:
    lows = [lo for lo in LOW if lo.parent and lo.parent['kit'] == kit]
    mat = bpy.data.materials.new('kit_' + kit); mat.use_nodes = True
    imgs = {}
    for k, colr, _, _ in PASSES:
        bg = {'normal': (0.5, 0.5, 1, 1), 'ao': (1, 1, 1, 1), 'color': (0, 0, 0, 0), 'emit': (0, 0, 0, 1)}[k]
        im = bpy.data.images.new('%s_%s' % (kit, k), TS, TS, alpha=(k == 'color'), float_buffer=False)
        im.generated_color = bg
        if not colr: im.colorspace_settings.name = 'Non-Color'
        n = mat.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; n.name = k; imgs[k] = (im, n)
    IM[kit] = (mat, imgs)
    for lo in lows: lo.data.materials.clear(); lo.data.materials.append(mat)
    t0 = time.time()
    by_root = {}
    for lo in lows: by_root.setdefault(lo.parent, []).append(lo)
    for r, rl in by_root.items():
        hionly = [c for c in r.children if c.type == 'MESH' and c.get('hionly')]
        highs = [LOW[lo] for lo in rl if not LOW[lo].get('proxy')] + hionly
        # all of this prop's parts render (contact AO between parts), nothing else
        for o in sc.objects:
            if o.type == 'MESH': o.hide_render = not (o in highs or o in rl or (o.parent is r and o.get('nobake')))
        dist = 0.12 if any(h.get('dec') for h in highs) else 0.05 if hionly else 0.03
        bk.cage_extrusion = dist * 0.5; bk.max_ray_distance = dist
        for lo in rl:
            for k, _, kw, spp in PASSES:
                N = mat.node_tree.nodes
                for n in N: n.select = False
                N.active = imgs[k][1]; imgs[k][1].select = True
                sc.cycles.samples = spp
                hs = [h for h in highs if h is not LOW[lo] or not lo.get('proxy')]
                select(hs + [lo], lo)
                bpy.ops.object.bake(**kw)
    print(kit, 'baked %.0fs' % (time.time() - t0))
    for k, (im, n) in imgs.items():
        if kit == 'foliage' and k == 'color':
            # paste the painted leaf tiles into the top half
            leaf = bpy.data.images.get('leaves') or bpy.data.images.load(os.path.join(os.path.dirname(src), 'leaves.png'))
            lw, lh = leaf.size
            lp = np.zeros(lw * lh * 4, np.float32); leaf.pixels.foreach_get(lp); lp = lp.reshape(lh, lw, 4)
            px = np.zeros(TS * TS * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(TS, TS, 4)
            sub = lp[np.linspace(0, lh - 1, TS // 2).astype(int)][:, np.linspace(0, lw - 1, TS).astype(int)]
            px[TS // 2:, :, :] = sub
            im.pixels.foreach_set(px.ravel())
        if kit == 'foliage' and k == 'normal':
            px = np.zeros(TS * TS * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(TS, TS, 4)
            px[TS // 2:, :, :] = (0.5, 0.5, 1.0, 1.0); im.pixels.foreach_set(px.ravel())
        if kit == 'foliage' and k == 'ao':
            px = np.zeros(TS * TS * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(TS, TS, 4)
            px[TS // 2:, :, :] = 1.0; im.pixels.foreach_set(px.ravel())
        im.filepath_raw = os.path.join(tmp, '%s_%s.png' % (kit, k)); im.file_format = 'PNG'; im.save()

# ------------------------------------------------------------------ kit materials for export
for kit, (mat, imgs) in IM.items():
    N = mat.node_tree.nodes; L = mat.node_tree.links; bs = N['Principled BSDF']
    L.new(imgs['color'][1].outputs['Color'], bs.inputs['Base Color'])
    nm = N.new('ShaderNodeNormalMap'); L.new(imgs['normal'][1].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
    L.new(imgs['emit'][1].outputs['Color'], bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = 1.0
    bs.inputs['Roughness'].default_value = 0.85
    g = bpy.data.node_groups.get('glTF Material Output') or bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    if not g.interface.items_tree: g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    gn = N.new('ShaderNodeGroup'); gn.node_tree = g
    sep = N.new('ShaderNodeSeparateColor'); L.new(imgs['ao'][1].outputs['Color'], sep.inputs['Color']); L.new(sep.outputs[0], gn.inputs['Occlusion'])
    mat.use_backface_culling = kit != 'foliage'
    if kit == 'foliage':
        gt = N.new('ShaderNodeMath'); gt.operation = 'ROUND'
        L.new(imgs['color'][1].outputs['Alpha'], gt.inputs[0]); L.new(gt.outputs[0], bs.inputs['Alpha'])
        mat.use_backface_culling = False
    for o in sc.objects:
        if o.type == 'MESH' and o.get('nobake') and o.parent and o.parent['kit'] == kit:
            o.data.materials.clear(); o.data.materials.append(mat)
            uv = o.data.uv_layers[0]; uv.name = 'UVMap'

# ------------------------------------------------------------------ swap highs for lows
for o in [o for o in sc.objects if o.type == 'MESH' and o.get('hionly')]: bpy.data.objects.remove(o)
for lo, hi in LOW.items():
    n = hi.name; ch = list(hi.children)
    for c in ch: mw = c.matrix_world.copy(); c.parent = lo; c.matrix_world = mw
    bpy.data.objects.remove(hi); lo.name = n; lo.data.name = n
for o in sc.objects:
    if o.type == 'MESH':
        o.hide_render = False
        if o.get('nobake'): continue
        select([o], o); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))

# ------------------------------------------------------------------ tree LOD1: 35 % bark, half the cards
for r in [r for r in roots if r['kit'] == 'foliage' and r.name.startswith('tree_')]:
    lr = bpy.data.objects.new(r.name + '_lod1', None); sc.collection.objects.link(lr)
    for k in r.keys(): lr[k] = r[k]
    lr['lod_of'] = r.name; lr.location = r.location
    for c in [c for c in r.children if c.type == 'MESH']:
        d = c.copy(); d.data = c.data.copy(); sc.collection.objects.link(d); d.parent = lr
        d.name = c.name.replace(r.name, lr.name)
        if c.get('nobake'):
            bm = bmesh.new(); bm.from_mesh(d.data); rr = random.Random(1)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if rr.random() < 0.5], context='FACES')
            # survivors grow a little to keep the crown's coverage
            for f in bm.faces:
                c0 = f.calc_center_median()
                for v in f.verts: v.co = c0 + (v.co - c0) * 1.3
            bm.to_mesh(d.data); bm.free()
        else:
            m = d.modifiers.new('dec', 'DECIMATE'); m.ratio = 0.35
            select([d], d); bpy.ops.object.modifier_apply(modifier='dec')
    roots.append(lr)

# ------------------------------------------------------------------ manifest + export
def yup(v): return [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]
GLYPH_NAMES = {v: k for k, v in GLYPH_IDS.items()}
manifest = {'version': 1, 'units': 'metres, Y up, origin at the base centre (or the hang point for hanging props)',
            'files': {}, 'glyph_ids': GLYPH_IDS, 'props': []}
for kit in KITS:
    rs = sorted([r for r in roots if r['kit'] == kit], key=lambda r: r.name)
    meshes = []
    for r in rs:
        r.location = (0, 0, 0)
    vl.update()
    for r in rs:
        meta = json.loads(r['meta'])
        ms = [c for c in kids(r) if c.type == 'MESH']; meshes += ms
        pts = [r.matrix_world.inverted() @ (c.matrix_world @ v.co) for c in ms for v in c.data.vertices]
        mn = Vector([min(p[i] for p in pts) for i in range(3)]); mx = Vector([max(p[i] for p in pts) for i in range(3)])
        rad = max(math.hypot(p.x, p.y) for p in pts)
        glyphs = sorted({GLYPH_NAMES[int(v.value)] for c in ms for v in c.data.attributes['_glyph'].data})
        anchors = []
        for a in sorted([c for c in kids(r) if c.type == 'EMPTY'], key=lambda a: a.name):
            e = {'kind': a['anchor'], 'node': a.name, 'position': yup(r.matrix_world.inverted() @ a.matrix_world.translation)}
            for k in a.keys():
                if k in ('anchor', 'index'): continue
                v = a[k]
                if k in ('normal', 'right'): v = yup(Vector(v))
                elif hasattr(v, 'to_list'): v = v.to_list()
                e[k] = v
            anchors.append(e)
        col = meta.pop('collider', None)
        if isinstance(col, dict):
            col = dict(col)
            if col['type'] == 'box': col['size'] = [col['size'][0], col['size'][2], col['size'][1]]; col.setdefault('center', [0, round(col['size'][1] / 2, 3), 0])
            if 'offset' in col: o_ = col.pop('offset'); col['center'] = [o_[0], col.get('center', [0, 0, 0])[1], -o_[1]]
            if col['type'] == 'cylinder': col.setdefault('center', [0, round(col['height'] / 2, 3), 0])
        entry = {'name': r.name, 'file': 'props_%s.glb' % kit, 'node': r.name, 'kit': kit,
                 'tris': sum(tris(c) for c in ms),
                 'parts': [{'node': c.name, 'tris': tris(c), **({'pivot': True} if c.get('pivot') else {}), **({'alphaTest': True} if c.get('nobake') else {})} for c in ms],
                 'bounds': {'min': yup(Vector((mn.x, mx.y, mn.z))), 'max': yup(Vector((mx.x, mn.y, mx.z)))},
                 'footprint': {'width': round(mx.x - mn.x, 2), 'depth': round(mx.y - mn.y, 2), 'radius': round(rad, 2)},
                 'colliders': [col] if isinstance(col, dict) else [], 'glyph': glyphs, 'anchors': anchors}
        if 'lod_of' in r.keys(): entry['lod_of'] = r['lod_of']
        entry.update(meta); entry.setdefault('scale', [1, 1])
        manifest['props'].append(entry)
        for k in list(r.keys()):
            if k in ('meta', 'budget'): del r[k]
    sel = rs + [c for r in rs for c in kids(r)]
    for o in sel:
        for k in ('dec', 'nobake', 'cooled', 'proxy', 'hionly'):
            if k in o.keys(): del o[k]
    select(sel, rs[0])
    f = os.path.join(out, 'props_%s.glb' % kit)
    bpy.ops.export_scene.gltf(filepath=f, use_selection=True, export_format='GLB', export_extras=True, export_attributes=True,
                              export_image_format='WEBP' if kit == 'foliage' else 'JPEG', export_image_quality=85, export_yup=True,
                              export_apply=True, export_texcoords=True, export_normals=True)
    manifest['files']['props_%s.glb' % kit] = {'bytes': os.path.getsize(f), 'material': 'kit_' + kit,
                                               'atlas': TS, 'alphaTest': 0.5 if kit == 'foliage' else None}
    print('exported', f, os.path.getsize(f) // 1024, 'KB')
total = sum(p['tris'] for p in manifest['props'] if 'lod_of' not in p)
manifest['total_tris'] = total
json.dump(manifest, open(os.path.join(out, 'props.json'), 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(src), 'props_lo.blend'))
print('done; total tris (LOD0)', total)
