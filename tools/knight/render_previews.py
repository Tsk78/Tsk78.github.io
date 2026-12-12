"""Eevee preview renders of assets/knight/knight.glb.

Needs a display for Eevee; headless:
    xvfb-run -a -s "-screen 0 1280x1024x24" blender -b -P tools/knight/render_previews.py
Writes tools/knight/renders/*.jpg. Importing the final GLB here doubles as a
check that the exported file, skin and clips are sound.
"""
import bpy, math, os, sys
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'tools', 'knight', 'renders')
os.makedirs(OUT, exist_ok=True)
ONLY = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'assets', 'knight', 'knight.glb'))
sc = bpy.context.scene
arm = next(o for o in sc.objects if o.type == 'ARMATURE')
for o in sc.objects:
    if o.get('hidden'):
        o.hide_render = True

# ---------------------------------------------------------------- stage
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = 900, 1200
sc.render.film_transparent = False
sc.render.image_settings.file_format = 'JPEG'
sc.render.image_settings.quality = 92
sc.eevee.use_bloom = True
sc.eevee.bloom_threshold = 1.0
sc.eevee.bloom_intensity = 0.06
sc.eevee.bloom_radius = 4.0
sc.eevee.use_soft_shadows = True
sc.eevee.use_gtao = True
sc.eevee.gtao_distance = 0.3
sc.eevee.taa_render_samples = 64
sc.eevee.shadow_cube_size = '2048'
sc.view_settings.view_transform = 'Filmic'
sc.view_settings.look = 'Medium High Contrast'

world = bpy.data.worlds.new('W'); sc.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.018, 0.02, 0.026, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0

bpy.ops.mesh.primitive_circle_add(vertices=64, radius=3.0, fill_type='NGON', location=(0, 0, 0))
floor = bpy.context.object
fm = bpy.data.materials.new('floor'); fm.use_nodes = True
nt = fm.node_tree; nt.nodes.remove(nt.nodes['Principled BSDF'])
dif = nt.nodes.new('ShaderNodeBsdfDiffuse')
dif.inputs['Color'].default_value = (0.02, 0.021, 0.025, 1)
nt.links.new(dif.outputs[0], nt.nodes['Material Output'].inputs[0])
floor.data.materials.append(fm)


def light(name, kind, loc, energy, color, size=1.0, target=(0, 0, 1.1)):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy; d.color = color
    if kind == 'AREA': d.size = size
    o = bpy.data.objects.new(name, d); sc.collection.objects.link(o)
    o.location = loc
    dvec = Vector(target) - Vector(loc)
    o.rotation_euler = dvec.to_track_quat('-Z', 'Y').to_euler()
    return o

rig = bpy.data.objects.new('LightRig', None); sc.collection.objects.link(rig)
for l in (light('key', 'AREA', (-2.2, -2.6, 3.2), 420, (1.0, 0.92, 0.84), 1.6),
          light('fill', 'AREA', (2.6, -2.0, 1.4), 70, (0.70, 0.78, 1.0), 2.5),
          light('rimL', 'AREA', (-2.0, 2.4, 2.4), 520, (0.62, 0.78, 1.0), 1.0),
          light('rimR', 'AREA', (2.3, 2.2, 2.0), 300, (1.0, 0.78, 0.66), 1.0),
          light('top', 'AREA', (0, 0.4, 4.0), 90, (1, 1, 1), 1.5)):
    l.parent = rig

cam_d = bpy.data.cameras.new('cam'); cam_d.lens = 70
cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
pivot = bpy.data.objects.new('pivot', None); sc.collection.objects.link(pivot)
cam.parent = pivot
cam.location = (0, -5.0, 1.0)
cam.rotation_euler = (math.radians(89.5), 0, 0)


def pose(action_prefix, frac):
    act = next((a for a in bpy.data.actions if a.name.startswith(action_prefix)), None)
    arm.animation_data_create()
    arm.animation_data.action = act
    if act is None:
        for pb in arm.pose.bones: pb.matrix_basis.identity()
        sc.frame_set(0); return
    f0, f1 = act.frame_range
    sc.frame_set(int(round(f0 + (f1 - f0) * frac)))


def shot(name, yaw_deg, action=None, frac=0.0, close=False):
    if ONLY and name not in ONLY: return
    cam.location = (0, -2.3, 1.42) if close else (0, -5.0, 1.0)
    pose(action, frac) if action else pose('__none__', 0)
    pivot.rotation_euler = (0, 0, math.radians(yaw_deg))
    rig.rotation_euler = (0, 0, math.radians(yaw_deg))
    sc.render.filepath = os.path.join(OUT, name + '.jpg')
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name)

# turnarounds use the rest pose (the rig's A-pose), poses use the clips
shot('front', 0)
shot('side', 90)
shot('back', 180)
shot('three_quarter', 35)
shot('idle', 25, 'parado', 0.25)
shot('walk', 60, 'andar', 0.25)
shot('arms_raised', 20, 'torcer', 0.5)
shot('close_front', 20, close=True)
shot('close_back', 160, close=True)
