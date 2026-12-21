# Render one Cycles tile per prop, then a labelled contact sheet (ImageMagick montage).
# <bpy python> render_sheet.py <props.blend | dir with props_*.glb> <outdir> [spp] [tile px] [only,names]
# Props are the objects carrying a 'kit' custom property (blend roots, or glb
# nodes whose extras came back as custom properties).
import bpy, sys, os, math, glob, subprocess
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
src, out = argv[0], os.path.abspath(argv[1])
spp = int(argv[2]) if len(argv) > 2 else 24
px = int(argv[3]) if len(argv) > 3 else 360
only = argv[4].split(',') if len(argv) > 4 and argv[4] else None
HERE = os.path.dirname(os.path.abspath(__file__))
HDR = os.environ.get('PROPS_HDR', os.path.join(os.environ.get('PROPS_ASSETS', os.path.join(HERE, 'assets')), 'dusk.hdr'))
if src.endswith('.blend'):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(src))
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for f in sorted(glob.glob(os.path.join(src, 'props_*.glb'))):
        bpy.ops.import_scene.gltf(filepath=f)
s = bpy.context.scene
s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = spp; s.cycles.use_denoising = True
s.cycles.use_adaptive_sampling = True; s.cycles.max_bounces = 4
s.render.resolution_x = px; s.render.resolution_y = px
s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
w = bpy.data.worlds.new('sheet'); s.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']
if os.path.exists(HDR):
    env = w.node_tree.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(HDR)
    w.node_tree.links.new(env.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.5
else:
    bg.inputs['Color'].default_value = (0.3, 0.33, 0.4, 1); bg.inputs['Strength'].default_value = 0.6
for o in list(s.objects):
    if o.type in ('LIGHT', 'CAMERA'): bpy.data.objects.remove(o)
sun = bpy.data.lights.new('key', 'SUN'); sun.energy = 3.5; sun.color = (1.0, 0.78, 0.55); sun.angle = math.radians(3)
so = bpy.data.objects.new('key', sun); s.collection.objects.link(so); so.rotation_euler = (math.radians(58), 0, math.radians(-38))
cam = bpy.data.objects.new('sheetcam', bpy.data.cameras.new('sheetcam')); s.collection.objects.link(cam); s.camera = cam
cam.data.lens = 50
# ground disc
bpy.ops.mesh.primitive_plane_add(size=400); gnd = bpy.context.object; gnd.name = 'sheet_ground'
gm = bpy.data.materials.new('sheet_ground'); gm.use_nodes = True
gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.045, 0.043, 0.04, 1)
gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1
gnd.data.materials.append(gm)

roots = [o for o in s.objects if 'kit' in o.keys() and o.type == 'EMPTY']
roots.sort(key=lambda o: ({'timber': 0, 'stone': 1, 'foliage': 2}.get(o['kit'], 3), o.name))
if only: roots = [r for r in roots if r.name in only]
def desc(o):
    for c in o.children:
        yield c; yield from desc(c)
os.makedirs(os.path.join(out, 'tiles'), exist_ok=True)
all_meshes = [o for o in s.objects if o.type == 'MESH' and o is not gnd]
names = []
for r in roots:
    mine = [c for c in desc(r) if c.type == 'MESH']
    for o in all_meshes: o.hide_render = o not in mine
    bpy.context.view_layer.update()
    pts = [c.matrix_world @ Vector(b) for c in mine for b in c.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)]); mx = Vector([max(p[i] for p in pts) for i in range(3)])
    gnd.location = (r.matrix_world.translation.x, r.matrix_world.translation.y, min(0.0, mn.z) if mn.z > -0.5 else mn.z)
    gnd.location.z = r.matrix_world.translation.z + (0 if mn.z > r.matrix_world.translation.z - 0.5 else -50)   # hanging props: no ground
    ctr = (mn + mx) / 2; rad = max((mx - mn).length / 2, 0.15)
    d = rad / math.tan(math.atan(18 / cam.data.lens) * 0.92)
    az, el = math.radians(-32), math.radians(16)
    cam.location = ctr + Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))) * d
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_start = d * 0.05; cam.data.clip_end = d * 10
    s.render.filepath = os.path.join(out, 'tiles', r.name + '.png')
    bpy.ops.render.render(write_still=True)
    tris = sum(sum(len(p.vertices) - 2 for p in c.data.polygons) for c in mine)
    names.append((r.name, tris))
    print('tile', r.name, tris)
if not only:
    args = ['montage']
    for n, t in names: args += ['-label', '%s  %d tris' % (n, t), os.path.join(out, 'tiles', n + '.png')]
    args += ['-tile', '8x', '-geometry', '+4+4', '-background', '#0b0b10', '-fill', '#e9e3d6', '-pointsize', '15',
             os.path.join(out, 'contact_cycles.png')]
    subprocess.run(args, check=True)
    print('sheet', os.path.join(out, 'contact_cycles.png'))
