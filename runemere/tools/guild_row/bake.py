# Bake Guild Row's kit into one shared atlas and export the web models.
# Run: python bake.py <guild.blend> <outdir> [texsize=2048] [ao_samples=64]
#
# 1. Every distinct low mesh (kit module) gets an 'atlas' UV set: smart UV,
#    islands turned upright (glyphs follow UVs), signs and painted boards
#    enlarged (their 'uvs' factor), down-facing faces shrunk, one shared pack.
#    Halls that reuse a module reuse its UVs, so it is baked once.
# 2. One copy of each module (in its first hall, so AO has real context) is
#    joined into a bake target; normal / colour / emission / AO are baked from
#    the high copies (selected to active).
# 3. Saves <outdir>/guild_baked.blend for export.py (per-hall nodes, glb, manifest).
import bpy, bmesh, sys, os, time, json, math
from mathutils import Vector, Matrix

f, out = sys.argv[1], os.path.abspath(sys.argv[2])
TS = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
AOS = int(sys.argv[4]) if len(sys.argv) > 4 else 64
os.makedirs(out, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
sc = bpy.context.scene; vl = bpy.context.view_layer
CENTRE = (178.0, 230.0, 5.0)

def deselect():
    for o in vl.objects: o.select_set(False)

lows = [o for o in bpy.data.objects if o.get('role') == 'low' and o.type == 'MESH']
highs = [o for o in bpy.data.objects if o.get('role') == 'high' and o.type == 'MESH']
masters = {}
for o in lows:
    masters.setdefault(o.data.name, o)
M = list(masters.values())
print('lows', len(lows), 'modules', len(M), 'highs', len(highs))

# ------------------------------------------------------------------ 1. UVs
bpy.data.collections['low'].hide_render = False
for o in lows: o.hide_set(False)
for o in M:
    me = o.data
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='atlas')
deselect()
for o in M: o.select_set(True)
vl.objects.active = M[0]
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')

def islands(bm, uv):
    """faces grouped into UV islands (connected through edges with matching UVs)"""
    parent = {f.index: f.index for f in bm.faces}
    def find(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for e in bm.edges:
        if len(e.link_faces) != 2: continue
        f1, f2 = e.link_faces
        def uvs(fc):
            d = {}
            for l in fc.loops: d[l.vert.index] = l[uv].uv.copy()
            return d
        u1, u2 = uvs(f1), uvs(f2)
        if all((u1[v.index] - u2[v.index]).length < 1e-5 for v in e.verts):
            parent[find(f1.index)] = find(f2.index)
    groups = {}
    for fc in bm.faces: groups.setdefault(find(fc.index), []).append(fc)
    return list(groups.values())

for o in M:
    s = float(o.get('uvs', 1.0))
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table()
    uv = bm.loops.layers.uv['atlas']
    nrm = o.matrix_world.to_3x3()
    for isl in islands(bm, uv):
        down = all((nrm @ fc.normal).normalized().z < -0.5 for fc in isl)
        k = s * (0.35 if down else 1.0)
        if abs(k - 1) < 1e-6: continue
        c = Vector((0, 0)); n = 0
        for fc in isl:
            for l in fc.loops: c += l[uv].uv; n += 1
        c /= n
        for fc in isl:
            for l in fc.loops: l[uv].uv = c + (l[uv].uv - c) * k
    bm.to_mesh(o.data); bm.free()

bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.align_rotation(method='GEOMETRY', axis='Z')
bpy.ops.uv.pack_islands(rotate=False, margin=0.0025)
bpy.ops.object.mode_set(mode='OBJECT')

# ------------------------------------------------------------------ 2. bake
deselect()
copies = []
for o in M:
    c = o.copy(); c.data = o.data.copy(); c.parent = None; c.matrix_world = o.matrix_world.copy()
    sc.collection.objects.link(c); copies.append(c)
for c in copies: c.select_set(True)
vl.objects.active = copies[0]
bpy.ops.object.join(); lo = vl.objects.active; lo.name = 'atlas_lo'
for p in lo.data.polygons: p.use_smooth = False
lo.data.materials.clear()
tris = sum(len(p.vertices) - 2 for p in lo.data.polygons)
print('bake target tris', tris)
# one joined high (selected-to-active costs pixels x selected objects)
deselect()
hc = []
for h in highs:
    c = h.copy(); c.data = h.data.copy(); c.parent = None; c.matrix_world = h.matrix_world.copy()
    sc.collection.objects.link(c); hc.append(c)
for c in hc: c.select_set(True)
vl.objects.active = hc[0]
bpy.ops.object.join(); hi = vl.objects.active; hi.name = 'atlas_hi'
for h in highs: h.hide_render = True
print('bake source tris', sum(len(p.vertices) - 2 for p in hi.data.polygons), flush=True)
highs = [hi]
# lows are invisible to bake rays (they sit on the highs and would shade them)
for o in lows + [lo]:
    o.visible_camera = o.visible_diffuse = o.visible_glossy = o.visible_transmission = o.visible_shadow = o.visible_volume_scatter = False
for o in bpy.data.objects:
    if o.type == 'MESH' and o.get('role') not in ('high', 'low') and o.name not in ('ground', 'atlas_lo'):
        o.hide_render = True
m = bpy.data.materials.new('guild_atlas'); m.use_nodes = True; lo.data.materials.append(m)
N = m.node_tree.nodes
imgs = {}
for k, col in (('normal', False), ('ao', False), ('color', True), ('emit', True)):
    sz = TS // 2 if k == 'ao' else TS          # AO is low frequency: half size, more samples
    im = bpy.data.images.new('guild_' + k, sz, sz, float_buffer=False)
    if not col: im.colorspace_settings.name = 'Non-Color'
    n = N.new('ShaderNodeTexImage'); n.image = im; n.name = k; imgs[k] = (im, n)
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
bk = sc.render.bake
bk.use_selected_to_active = True; bk.cage_extrusion = 0.08; bk.max_ray_distance = 0.25; bk.margin = 6
def bake(kind, samples, **kw):
    for n in N: n.select = False
    N.active = imgs[kind][1]; imgs[kind][1].select = True
    deselect()
    for h in highs: h.select_set(True)
    lo.select_set(True); vl.objects.active = lo
    sc.cycles.samples = samples
    t = time.time()
    bpy.ops.object.bake(**kw)
    imgs[kind][0].filepath_raw = os.path.join(out, 'guild_%s.png' % kind); imgs[kind][0].file_format = 'PNG'; imgs[kind][0].save()
    print('baked', kind, '%.0fs' % (time.time() - t), flush=True)
bake('normal', 1, type='NORMAL', normal_space='TANGENT')
# metals bake as their base colour (a diffuse pass returns black for metallic=1)
for mt in {s.material for s in hi.material_slots if s.material}:
    b = mt.node_tree.nodes.get('Principled BSDF')
    if b:
        for l in list(b.inputs['Metallic'].links): mt.node_tree.links.remove(l)
        b.inputs['Metallic'].default_value = 0.0
bake('color', 1, type='DIFFUSE', pass_filter={'COLOR'})
g = bpy.data.node_groups.get('emblem_glow')
if g: g.nodes['glow'].outputs[0].default_value = 1.0
bake('emit', 1, type='EMIT')
bake('ao', AOS, type='AO')

# the shipped material: colour, normal, emission, occlusion
L = m.node_tree.links; bs = N['Principled BSDF']
L.new(imgs['color'][1].outputs['Color'], bs.inputs['Base Color'])
nm = N.new('ShaderNodeNormalMap'); nm.uv_map = 'atlas'
L.new(imgs['normal'][1].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
L.new(imgs['emit'][1].outputs['Color'], bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = 1.0
bs.inputs['Roughness'].default_value = 0.85
gg = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
gg.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
gn = N.new('ShaderNodeGroup'); gn.node_tree = gg
sep = N.new('ShaderNodeSeparateColor'); L.new(imgs['ao'][1].outputs['Color'], sep.inputs['Color']); L.new(sep.outputs[0], gn.inputs['Occlusion'])

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'guild_baked.blend'))
print('saved', os.path.join(out, 'guild_baked.blend'))
