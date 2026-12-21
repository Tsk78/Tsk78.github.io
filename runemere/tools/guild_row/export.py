# Export Guild Row from a baked file: one glb with a node per hall, and the manifest.
# Run: python export.py <outdir>/guild_baked.blend <outdir>
#
# Node layout (glTF names; every mesh sits on a leaf node, so quantizing the
# glb never moves a pivot or an anchor):
#   guild_row                         the crescent centre (plan 178, 230, z 5)
#     guild_P1                        hall group, placed and turned to face the street
#       guild_P1_body                 the static hall (one mesh, one material)
#       guild_P1_sign                 pivot on the sign's bar -> guild_P1_sign_mesh
#       guild_P1_press_platen ...     one pivot per moving part -> <name>_mesh
#       guild_P1_anchor_interact ...  empties: interact, door, sign, seal, loop, lamp, camera, camera_target
#     guild_street, guild_bunting
import bpy, bmesh, sys, os, json, math
from mathutils import Vector, Matrix

f, out = sys.argv[1], os.path.abspath(sys.argv[2])
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
sc = bpy.context.scene; vl = bpy.context.view_layer
CENTRE = (178.0, 230.0, 5.0)
YF, YU = -4.0, -4.6
m = bpy.data.materials['guild_atlas']
TS = bpy.data.images['guild_color'].size[0]
# AO and the glow mask are low frequency: ship them smaller
bpy.data.images['guild_ao'].scale(TS // 2, TS // 2)
bpy.data.images['guild_emit'].scale(TS // 4, TS // 4)

def deselect():
    for o in vl.objects: o.select_set(False)
lows = [o for o in bpy.data.objects if o.get('role') == 'low' and o.type == 'MESH']
plots = sorted([o for o in bpy.data.objects if o.get('plot')], key=lambda o: o['plot'])
for e in plots: e.name = 'plot_' + e['plot']          # free the glTF names

def joined(name, parts):
    bm = bmesh.new()
    for o, Mx in parts:
        me = o.data.copy(); me.transform(Mx); bm.from_mesh(me); bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    while len(me.uv_layers) > 1:
        me.uv_layers.remove([u for u in me.uv_layers if u.name != 'atlas'][0])
    me.materials.clear(); me.materials.append(m)
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return ob
def empty(name, parent, M):
    e = bpy.data.objects.new(name, None); sc.collection.objects.link(e)
    e.parent = parent; e.matrix_parent_inverse = Matrix(); e.matrix_basis = M
    return e
def ntris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
def gl(v): return [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]    # Blender Z-up -> glTF Y-up

row = empty('guild_row', None, Matrix())
export = [row]; manifest = []
for e in plots:
    plot = e['plot']; name = 'guild_' + plot
    grp = empty(name, row, e.matrix_world.copy()); export.append(grp)
    mine = [o for o in lows if o['hall'] == plot]
    body = joined(name + '_body', [(o, o.matrix_basis) for o in mine if o.parent == e])
    body.parent = grp; export.append(body)
    total = ntris(body); moving = {}
    for pv in [o for o in bpy.data.objects if o.get('role') == 'low_pivot' and o['hall'] == plot]:
        pn = empty('%s_%s' % (name, pv['anim']), grp, pv.matrix_basis.copy()); export.append(pn)
        mm = joined(pn.name + '_mesh', [(o, o.matrix_basis) for o in mine if o.parent == pv]); mm.parent = pn; export.append(mm)
        moving[pv['anim']] = pn.name; total += ntris(mm)
    vs = [v.co for v in body.data.vertices]
    core = [v for v in vs if -3.6 < v.x < 4.2 and YU - 0.6 < v.y < 4.5 and v.z > -0.1]
    mn = Vector([min(v[i] for v in core) for i in range(3)]); mx = Vector([max(v[i] for v in core) for i in range(3)])
    cols = [{'kind': 'building', 'min': [round(mn.x, 2), 0.0, round(-mx.y, 2)], 'max': [round(mx.x, 2), round(mx.z, 2), round(-YF + 0.05, 2)]}]
    yard = [v for v in vs if v.y < YF - 0.35 and 0.05 < v.z < 3.0]
    if yard:
        a = Vector([min(v[i] for v in yard) for i in range(2)]); b = Vector([max(v[i] for v in yard) for i in range(2)])
        cols.append({'kind': 'yard', 'min': [round(a.x, 2), 0.0, round(-b.y, 2)], 'max': [round(b.x, 2), 2.2, round(-a.y, 2)]})
    A = {'interact': Vector((-1.2, YF - 3.2, 0.0)), 'door': Vector((-2.12, YF - 0.05, 1.5)), 'sign': Vector(e['signpos']), 'seal': Vector(e['sealpos']),
         'loop': Vector(e['looppos']), 'lamp': Vector(e['lamp']), 'camera': Vector((-7.0, -15.5, 3.0)), 'camera_target': Vector((0.3, 0.0, 4.3))}
    for k, v in A.items():
        export.append(empty('%s_anchor_%s' % (name, k), grp, Matrix.Translation(v)))
    px, py = e.location.x + CENTRE[0], e.location.y + CENTRE[1]
    manifest.append({
        'name': name, 'plot': plot, 'project': e['project'] or None, 'theme': e['theme'],
        'file': 'models/guild_row.glb', 'node': name, 'body': body.name,
        'origin': [round(px, 3), round(py, 3), CENTRE[2]], 'origin_three': [round(px, 3), CENTRE[2], round(-py, 3)],
        'scale': 1.0, 'yaw': round(e.rotation_euler.z, 5), 'footprint': [6.0, 8.0],
        'colliders': cols,
        'anchors': dict({k: gl(v) for k, v in A.items() if k != 'lamp'}, lights=[gl(A['lamp']) + ['#ff9a3c', 1.2]]),
        'moving_parts': moving,
        'glyph': {'cell': 0.035, 'density': 0.7},
        'tris': total,
    })
    print(plot, e['theme'], 'tris', total, 'moving', list(moving))

# street and bunting: flat cloth colours, cobbles at 512
st = bpy.data.objects.get('guild_street'); bu = bpy.data.objects.get('guild_bunting')
if bu:
    deselect(); bu.hide_render = False; bu.hide_set(False); bu.select_set(True); vl.objects.active = bu
    for md in list(bu.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    for p in bu.data.polygons: p.use_smooth = False
    for i, (nm, c) in enumerate((('bunting_red', (0.5, 0.045, 0.05)), ('bunting_bone', (0.78, 0.74, 0.64)), ('bunting_cord', (0.45, 0.38, 0.28)))):
        mt = bpy.data.materials.new(nm); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = 0.9
        bu.data.materials[i] = mt
if st:
    for n in st.data.materials[0].node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image.size[0] > 512: n.image.scale(512, 512)
for o in (st, bu):
    if o:
        o.hide_render = False; o.hide_set(False); o.parent = row; o.matrix_parent_inverse = Matrix(); export.append(o)

deselect()
for o in export: o.hide_set(False); o.select_set(True)
glb = os.path.join(out, 'guild_row.glb')
bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=85,
                          export_yup=True, export_apply=False, export_extras=False, export_cameras=False, export_lights=False)
size = os.path.getsize(glb)
total = sum(h['tris'] for h in manifest)
stt = sum(ntris(o) for o in (st, bu) if o)
doc = {
    'zone': 'Z1', 'file': 'models/guild_row.glb', 'bytes': size, 'tris_halls': total, 'tris_street_bunting': stt,
    'textures': {'guild_atlas': {'baseColor': TS, 'normal': TS, 'occlusion': TS // 2, 'emissive': TS // 4}, 'cobbles': 512},
    'row_node': 'guild_row', 'row_origin': list(CENTRE), 'row_origin_three': [CENTRE[0], CENTRE[2], -CENTRE[1]],
    'coords': ('origin: plan metres (x east, y north, z up); origin_three: (x, z, -y). Anchors, colliders and node transforms are '
               'glTF / three.js hall-local metres: +x to the right as you face the shop, +y up, +z out of the shop front towards '
               'the street. yaw turns about +y. In the glb the halls are already placed and turned under guild_row, whose origin '
               'is the crescent centre: drop guild_row at row_origin_three, or re-place each hall group from origin/yaw.'),
    'runtime': ('All hall meshes share material guild_atlas: clone it per hall group so each hall can light on its own '
                '(emissiveIntensity 0 = dark, 1 = lit: door lantern, forge coals, gilt emblem and seal). Moving parts are '
                'pivot nodes: sign swings/flips about its local z (the bar, pointing at the street), press_platen moves on y, hammer rocks about z, loom_beater about x, '
                'quill nods, globe and orrery spin about y, clock_hour / clock_minute turn about z (glTF local).'),
    'halls': manifest,
}
json.dump(doc, open(os.path.join(out, 'guild_row.json'), 'w'), indent=1)
print('done', total, 'hall tris', stt, 'street+bunting tris', size // 1024, 'KB')
