# Re-export one kit from props_lo.blend (saved by bake_props.py) without re-baking.
# <bpy python> reexport.py <props_lo.blend> <outdir> <kit> [JPEG|WEBP]
import bpy, sys, os, json
f, out, kit = sys.argv[-4:-1] if len(sys.argv) > 4 and sys.argv[-1] in ('JPEG', 'WEBP') else sys.argv[-3:]
fmt = sys.argv[-1] if sys.argv[-1] in ('JPEG', 'WEBP') else 'JPEG'
bpy.ops.wm.open_mainfile(filepath=f)
roots = [o for o in bpy.data.objects if o.type == 'EMPTY' and o.get('kit') == kit]
def kids(o):
    for c in o.children: yield c; yield from kids(c)
bpy.ops.object.select_all(action='DESELECT')
for r in roots:
    r.select_set(True)
    for c in kids(r): c.select_set(True)
bpy.context.view_layer.objects.active = roots[0]
p = os.path.join(out, 'props_%s.glb' % kit)
bpy.ops.export_scene.gltf(filepath=p, use_selection=True, export_format='GLB', export_extras=True, export_attributes=True,
                          export_image_format=fmt, export_image_quality=85, export_yup=True, export_texcoords=True, export_normals=True)
m = json.load(open(os.path.join(out, 'props.json'))); m['files']['props_%s.glb' % kit]['bytes'] = os.path.getsize(p)
json.dump(m, open(os.path.join(out, 'props.json'), 'w'), indent=1)
print('exported', p, os.path.getsize(p) // 1024, 'KB')
