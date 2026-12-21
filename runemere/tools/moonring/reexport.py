# Re-export a baked <out>_lo.blend with its maps scaled down (keeps a .glb near
# the site's ~3 MB per model guide while baking at 2048 for clean filtering).
#   bpyenv/bin/python reexport.py <out>_lo.blend <out.glb> <normal_px> [other_px]
import bpy, sys, os
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
f, glb, npx = argv[0], os.path.abspath(argv[1]), int(argv[2])
opx = int(argv[3]) if len(argv) > 3 else npx
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
import json
atl = {a['name'] for a in json.loads(bpy.context.scene['r4_bake'])['atlases']}   # the web materials are named after the atlases
for im in bpy.data.images:
    if im.size[0] == 0 or not any(im.name.startswith(a + '_') for a in atl): continue
    px = npx if im.name.endswith('_normal') else opx
    if im.size[0] > px: im.scale(px, px); print('scaled', im.name, px)
objs = [o for o in bpy.data.objects if o.type == 'MESH' and o.data.materials and o.data.materials[0] and o.data.materials[0].name in atl]
for a in json.loads(bpy.context.scene['r4_bake'])['atlases']:   # one-node atlases are named after the atlas
    if not a.get('separate'):
        for o in objs:
            if o.data.materials[0].name == a['name']: o.name = a['name']; o.data.name = a['name']
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.hide_set(False); o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
print('export', [o.name for o in objs])
bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=86, export_yup=True)
print('done', os.path.getsize(glb) // 1024, 'KB')
