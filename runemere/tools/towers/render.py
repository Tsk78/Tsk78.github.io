# Render cameras from a built .blend (HIGH + NODES + ENV; LOW is hidden).
# python render.py file.blend outdir samples W H clay(0/1) cam1,cam2 [low]
#   low: render the LOW game meshes instead of HIGH (checks the blockout)
import bpy, sys, os
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
f, out, spp, W, H, clay, cams = argv[:7]
uselow = len(argv) > 7 and argv[7] == 'low'
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
s = bpy.context.scene
s.cycles.samples = int(spp); s.render.resolution_x = int(W); s.render.resolution_y = int(H)
s.cycles.use_adaptive_sampling = True
for c in s.collection.children:
    if c.name == 'LOW': c.hide_render = not uselow
    if c.name == 'HIGH': c.hide_render = uselow
if clay == '1':
    m = bpy.data.materials.new('clay'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.55, 0.53, 0.5, 1); b.inputs['Roughness'].default_value = 0.8
    s.view_layers[0].material_override = m
    s.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.45
    for o in s.objects:
        if o.type == 'LIGHT' and o.data.type == 'SUN': o.data.energy = 2.0; o.data.color = (1, 1, 1)
os.makedirs(out, exist_ok=True)
for c in cams.split(','):
    s.camera = bpy.data.objects[c]
    s.render.filepath = os.path.join(os.path.abspath(out), c + ('_clay' if clay == '1' else '') + ('_low' if uselow else '') + '.png')
    bpy.ops.render.render(write_still=True)
    print('wrote', s.render.filepath)
