# The Inkhold impostor: a 2-triangle alpha card of the ruin seen from the valley.
#   bpyenv/bin/python card.py <inkhold_final.blend> <outdir>
# Renders the weathered model orthographic from the south (-y) with a
# transparent film under soft, even moonlight, then writes
# <outdir>/inkhold_ruin_card.png and <outdir>/inkhold_ruin_card.glb
# (one quad, 64 x 32 m, origin at the ruin base, front facing +Z in glTF).
import bpy, sys, os, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
f, out = argv[0], os.path.abspath(argv[1]); os.makedirs(out, exist_ok=True)
W, H, Z0 = 64.0, 32.0, -6.0          # card size (m) and its bottom edge below the origin
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(f))
sc = bpy.context.scene
for o in bpy.data.objects:
    if o.type == 'MESH': o.hide_render = o.name != 'inkhold'
    if o.type == 'LIGHT': o.hide_render = True
c = bpy.data.cameras.new('card'); c.type = 'ORTHO'; c.ortho_scale = W
co = bpy.data.objects.new('card', c); sc.collection.objects.link(co)
co.location = (0, -200, Z0 + H / 2); co.rotation_euler = (math.radians(90), 0, 0)
sc.camera = co
w = bpy.data.worlds.new('flat'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.58, 0.66, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
l = bpy.data.lights.new('key', 'SUN'); l.energy = 1.6; l.color = (0.8, 0.85, 1.0); l.angle = math.radians(8)
lo = bpy.data.objects.new('key', l); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(55), 0, math.radians(-35))
sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = True
sc.render.film_transparent = True
sc.render.resolution_x = 1024; sc.render.resolution_y = 512
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'
png = os.path.join(out, 'inkhold_ruin_card.png'); sc.render.filepath = png
bpy.ops.render.render(write_still=True)
# the card
bpy.ops.wm.read_factory_settings(use_empty=True)
me = bpy.data.meshes.new('inkhold_card')
me.from_pydata([(-W / 2, 0, Z0), (W / 2, 0, Z0), (W / 2, 0, Z0 + H), (-W / 2, 0, Z0 + H)], [], [(0, 1, 2), (0, 2, 3)])
uv = me.uv_layers.new(); uvs = [(0, 0), (1, 0), (1, 1), (0, 1)]
for poly in me.polygons:
    for li in poly.loop_indices: uv.data[li].uv = uvs[me.loops[li].vertex_index]
o = bpy.data.objects.new('inkhold_card', me); bpy.context.collection.objects.link(o)
m = bpy.data.materials.new('inkhold_card'); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(png)
b = N['Principled BSDF']; L.new(t.outputs['Color'], b.inputs['Base Color'])
rd = N.new('ShaderNodeMath'); rd.operation = 'ROUND'; L.new(t.outputs['Alpha'], rd.inputs[0]); L.new(rd.outputs[0], b.inputs['Alpha'])   # glTF alphaMode MASK, cutoff 0.5
b.inputs['Roughness'].default_value = 1.0
me.materials.append(m)
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'inkhold_ruin_card.glb'), use_selection=True, export_format='GLB', export_yup=True)
print('card', os.path.getsize(os.path.join(out, 'inkhold_ruin_card.glb')) // 1024, 'KB')
