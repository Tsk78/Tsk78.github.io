# Render cameras from a built .blend (Cycles).
#   bpyenv/bin/python render.py file.blend outdir samples W H clay(0/1) cam1,cam2 [hide=name1,name2]
# clay=1 overrides every material with grey clay (emission off) to judge form.
import bpy, sys, os
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
f, out, spp, W, H, clay, cams = argv[:7]
extra = dict(a.split('=', 1) for a in argv[7:])
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
s = bpy.context.scene
s.cycles.samples = int(spp); s.render.resolution_x = int(W); s.render.resolution_y = int(H)
s.cycles.use_adaptive_sampling = True
s.render.threads_mode = 'FIXED'; s.render.threads = int(extra.get('threads', 2))
for n in extra.get('hide', '').split(','):
    if n and n in bpy.data.objects: bpy.data.objects[n].hide_render = True
if clay == '1':
    m = bpy.data.materials.new('clay'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (0.55, 0.53, 0.5, 1); b.inputs['Roughness'].default_value = 0.8
    s.view_layers[0].material_override = m
    if 'exposure' not in extra: s.view_settings.exposure = 1.0
if 'exposure' in extra: s.view_settings.exposure = float(extra['exposure'])
os.makedirs(out, exist_ok=True)
for c in cams.split(','):
    s.camera = bpy.data.objects[c]
    s.render.filepath = os.path.join(os.path.abspath(out), c + ('_clay' if clay == '1' else '') + '.png')
    bpy.ops.render.render(write_still=True)
    print('wrote', s.render.filepath)
