"""Realistic hero renders of the knight (Cycles).

    KNIGHT_HERO=1 blender -b -P tools/knight/build_knight.py   # dense mesh + strand mane
    blender -b -P tools/knight/hero.py -- [shot ...] [--samples N] [--pct P]

Shots: portrait (waist up, 16:9), full (full body, 4:5).
Lighting is the CC0 Poly Haven HDRI "Kloppenheim 06 (pure sky)", downloaded
to tools/knight/out/ on first run. Materials are procedural: worn silver plate
with scratches, edge wear and grime in the recesses, riveted mail, wool, leather.
"""
import bpy, math, os, sys, urllib.request
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'tools', 'knight', 'out')
REN = os.path.join(ROOT, 'tools', 'knight', 'renders')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def opt(name, d):
    return type(d)(argv[argv.index(name) + 1]) if name in argv else d
SAMPLES, PCT = opt('--samples', 256), opt('--pct', 100)
SHOTS = [a for a in argv if not a.startswith('--') and not a.replace('.', '').isdigit()] or ['portrait', 'full']

HDRI = os.path.join(OUT, 'kloppenheim_06_puresky_2k.hdr')
if not os.path.exists(HDRI):
    urllib.request.urlretrieve('https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloppenheim_06_puresky_2k.hdr', HDRI)

bpy.ops.wm.open_mainfile(filepath=os.path.join(OUT, 'knight_hero.blend'))
sc = bpy.context.scene
ob = bpy.data.objects
ARM = ob['Esqueleto']


# ---------------------------------------------------------------- node helpers
class NB:
    def __init__(self, mat):
        mat.use_nodes = True
        self.nt = mat.node_tree; self.nt.nodes.clear()
        self.out = self.n('ShaderNodeOutputMaterial')
    def n(self, kind, **inputs):
        node = self.nt.nodes.new(kind)
        for k, v in inputs.items():
            if k.startswith('_'): setattr(node, k[1:], v)
            else: node.inputs[k].default_value = v
        return node
    def link(self, a, b): self.nt.links.new(a, b)
    def math(self, op, a, b=None, clamp=False):
        m = self.n('ShaderNodeMath', _operation=op, _use_clamp=clamp)
        for i, x in enumerate((a, b)):
            if x is None: continue
            if isinstance(x, (int, float)): m.inputs[i].default_value = x
            else: self.link(x, m.inputs[i])
        return m.outputs[0]
    def ramp(self, src, stops):
        r = self.n('ShaderNodeValToRGB')
        el = r.color_ramp.elements
        for i, (pos, col) in enumerate(stops):
            e = el[i] if i < len(el) else el.new(pos)
            e.position = pos; e.color = col if len(col) == 4 else (*col, 1)
        self.link(src, r.inputs[0]); return r
    def mix(self, fac, a, b):
        m = self.n('ShaderNodeMix', _data_type='RGBA')
        for sock, v in ((m.inputs[0], fac), (m.inputs[6], a), (m.inputs[7], b)):
            if isinstance(v, tuple): sock.default_value = v if len(v) == 4 else (*v, 1)
            elif isinstance(v, (int, float)): sock.default_value = v
            else: self.link(v, sock)
        return m.outputs[2]


def metal(mat, base, rough=0.35, wear=1.0, grime=1.0, scratch=1.0, polish=0.0, blood=0.0):
    """Worn plate: scratches, edge polish on convex edges, grime in recesses."""
    b = NB(mat)
    tc = b.n('ShaderNodeTexCoord')
    bs = b.n('ShaderNodeBsdfPrincipled')
    # long fine scratches: noise stretched along one axis
    mp = b.n('ShaderNodeMapping', Scale=(1.0, 1.0, 60.0))
    b.link(tc.outputs['Object'], mp.inputs[0])
    sn = b.n('ShaderNodeTexNoise', Scale=60.0, Detail=6.0, Roughness=0.7)
    b.link(mp.outputs[0], sn.inputs[0])
    scr = b.ramp(sn.outputs['Fac'], [(0.0, (0, 0, 0)), (0.62, (0, 0, 0)), (0.66, (1, 1, 1))]).outputs[0]
    # cloudy roughness variation and dents
    cn = b.n('ShaderNodeTexNoise', Scale=9.0, Detail=8.0, Roughness=0.6)
    b.link(tc.outputs['Object'], cn.inputs[0])
    # convex edges (pointiness) polished bright, cavities (AO) dark and dirty
    geo = b.n('ShaderNodeNewGeometry')
    edge = b.ramp(geo.outputs['Pointiness'], [(0.5, (0, 0, 0)), (0.56, (1, 1, 1))]).outputs[0]
    ao = b.n('ShaderNodeAmbientOcclusion', Distance=0.03, _samples=12)
    cav = b.ramp(ao.outputs['AO'], [(0.35, (1, 1, 1)), (0.85, (0, 0, 0))]).outputs[0]
    dirt = b.ramp(cn.outputs['Fac'], [(0.35, (0.2, 0.2, 0.2)), (0.7, (1, 1, 1))]).outputs[0]
    cavd = b.math('MULTIPLY', cav, b.math('MULTIPLY', dirt, grime))
    col = b.mix(b.math('MULTIPLY', edge, 0.6 * wear), base, tuple(min(1, c * 1.35 + 0.08) for c in base))
    col = b.mix(cavd, col, (0.045, 0.036, 0.028))
    col = b.mix(b.math('MULTIPLY', scr, 0.35 * scratch), col, tuple(min(1, c * 1.25 + 0.1) for c in base))
    # broad tarnish patches
    tn = b.n('ShaderNodeTexNoise', Scale=2.5, Detail=4.0)
    b.link(tc.outputs['Object'], tn.inputs[0])
    tar = b.ramp(tn.outputs['Fac'], [(0.45, (0, 0, 0)), (0.7, (1, 1, 1))]).outputs[0]
    col = b.mix(b.math('MULTIPLY', tar, 0.55), col, tuple(c * 0.45 for c in base))
    # dried blood: sparse splatter, darker and glossier
    bn = b.n('ShaderNodeTexNoise', Scale=14.0, Detail=12.0, Roughness=0.75)
    b.link(tc.outputs['Object'], bn.inputs[0])
    bl = b.ramp(bn.outputs['Fac'], [(0.66, (0, 0, 0)), (0.71, (1, 1, 1))]).outputs[0]
    bl = b.math('MULTIPLY', bl, blood)
    col = b.mix(bl, col, (0.07, 0.008, 0.006))
    b.link(col, bs.inputs['Base Color'])
    b.link(b.math('SUBTRACT', 1.0, b.math('MULTIPLY', bl, 0.85)), bs.inputs['Metallic'])
    r = b.math('ADD', b.math('MULTIPLY', cn.outputs['Fac'], 0.25), rough - 0.12)
    r = b.math('ADD', r, b.math('MULTIPLY', cavd, 0.35))
    r = b.math('SUBTRACT', r, b.math('MULTIPLY', edge, 0.15 * wear + polish))
    r = b.math('SUBTRACT', r, b.math('MULTIPLY', scr, 0.1 * scratch))
    r = b.math('ADD', r, b.math('MULTIPLY', tar, 0.15))
    r = b.math('SUBTRACT', r, b.math('MULTIPLY', bl, 0.2), clamp=True)
    b.link(r, bs.inputs['Roughness'])
    bump = b.n('ShaderNodeBump', Strength=0.45, Distance=0.003)
    h = b.math('ADD', b.math('MULTIPLY', cn.outputs['Fac'], 0.6), b.math('MULTIPLY', scr, -0.4 * scratch))
    b.link(h, bump.inputs['Height'])
    b.link(bump.outputs[0], bs.inputs['Normal'])
    b.link(bs.outputs[0], b.out.inputs[0])


def chainmail(mat):
    b = NB(mat)
    tc = b.n('ShaderNodeTexCoord')
    bs = b.n('ShaderNodeBsdfPrincipled', Metallic=1.0)
    mp = b.n('ShaderNodeMapping', Scale=(1.0, 1.0, 1.6))
    b.link(tc.outputs['Object'], mp.inputs[0])
    v = b.n('ShaderNodeTexVoronoi', Scale=180.0, _feature='F1')
    b.link(mp.outputs[0], v.inputs[0])
    ring = b.ramp(v.outputs['Distance'], [(0.18, (0, 0, 0)), (0.30, (1, 1, 1)), (0.42, (1, 1, 1)), (0.52, (0, 0, 0))]).outputs[0]
    b.link(b.mix(ring, (0.02, 0.018, 0.016), (0.32, 0.31, 0.30)), bs.inputs['Base Color'])
    b.link(b.math('SUBTRACT', 0.75, b.math('MULTIPLY', ring, 0.4)), bs.inputs['Roughness'])
    bump = b.n('ShaderNodeBump', Strength=0.8, Distance=0.002)
    b.link(ring, bump.inputs['Height']); b.link(bump.outputs[0], bs.inputs['Normal'])
    b.link(bs.outputs[0], b.out.inputs[0])


def fabric(mat, base, sheen=0.6, scale=900.0, rough=0.95):
    b = NB(mat)
    tc = b.n('ShaderNodeTexCoord')
    bs = b.n('ShaderNodeBsdfPrincipled', Roughness=rough)
    bs.inputs['Sheen Weight'].default_value = sheen
    w1 = b.n('ShaderNodeTexWave', Scale=scale, _wave_type='BANDS', _bands_direction='X', Distortion=1.5)
    w2 = b.n('ShaderNodeTexWave', Scale=scale, _wave_type='BANDS', _bands_direction='Z', Distortion=1.5)
    for w in (w1, w2): b.link(tc.outputs['Object'], w.inputs[0])
    weave = b.math('MULTIPLY', w1.outputs['Fac'], w2.outputs['Fac'])
    cn = b.n('ShaderNodeTexNoise', Scale=6.0, Detail=6.0)
    b.link(tc.outputs['Object'], cn.inputs[0])
    col = b.mix(b.math('MULTIPLY', cn.outputs['Fac'], 0.8), tuple(c * 0.6 for c in base), tuple(min(1, c * 1.6) for c in base))
    b.link(col, bs.inputs['Base Color'])
    bump = b.n('ShaderNodeBump', Strength=0.35, Distance=0.001)
    b.link(weave, bump.inputs['Height']); b.link(bump.outputs[0], bs.inputs['Normal'])
    b.link(bs.outputs[0], b.out.inputs[0])


def leather(mat, base):
    b = NB(mat)
    tc = b.n('ShaderNodeTexCoord')
    bs = b.n('ShaderNodeBsdfPrincipled')
    v = b.n('ShaderNodeTexVoronoi', Scale=400.0); b.link(tc.outputs['Object'], v.inputs[0])
    cn = b.n('ShaderNodeTexNoise', Scale=12.0, Detail=6.0); b.link(tc.outputs['Object'], cn.inputs[0])
    b.link(b.mix(cn.outputs['Fac'], tuple(c * 0.6 for c in base), tuple(min(1, c * 1.7) for c in base)), bs.inputs['Base Color'])
    b.link(b.math('ADD', b.math('MULTIPLY', cn.outputs['Fac'], 0.35), 0.4), bs.inputs['Roughness'])
    bump = b.n('ShaderNodeBump', Strength=0.3, Distance=0.001)
    b.link(v.outputs['Distance'], bump.inputs['Height']); b.link(bump.outputs[0], bs.inputs['Normal'])
    b.link(bs.outputs[0], b.out.inputs[0])


def simple(mat, base, rough, metal_=0.0):
    b = NB(mat)
    bs = b.n('ShaderNodeBsdfPrincipled', Roughness=rough, Metallic=metal_)
    bs.inputs['Base Color'].default_value = (*base, 1)
    b.link(bs.outputs[0], b.out.inputs[0])


def hair(mat):
    b = NB(mat)
    h = b.n('ShaderNodeBsdfHairPrincipled', _parametrization='MELANIN')
    h.inputs['Melanin'].default_value = 0.035
    h.inputs['Melanin Redness'].default_value = 0.08
    h.inputs['Roughness'].default_value = 0.42
    h.inputs['Radial Roughness'].default_value = 0.4
    h.inputs['Random Roughness'].default_value = 0.3
    h.inputs['Random Color'].default_value = 0.25
    info = b.n('ShaderNodeHairInfo')
    b.link(info.outputs['Random'], h.inputs['Random'])
    b.link(h.outputs[0], b.out.inputs[0])


M = bpy.data.materials
metal(M['steel'], (0.40, 0.40, 0.41), rough=0.46, grime=1.4, blood=1.0)
metal(M['edge'], (0.56, 0.56, 0.57), rough=0.32, wear=1.3, polish=0.05, blood=0.6)
metal(M['engrave'], (0.50, 0.50, 0.51), rough=0.36, grime=1.8)
metal(M['blade'], (0.62, 0.62, 0.63), rough=0.24, grime=0.8, blood=0.6)
metal(M['iron'], (0.16, 0.15, 0.14), rough=0.5, grime=1.2)
metal(M['brass'], (0.45, 0.33, 0.17), rough=0.42, grime=1.4)
chainmail(M['chain']); chainmail(M['mail'])
fabric(M['cloth'], (0.03, 0.026, 0.024))
leather(M['leather'], (0.07, 0.045, 0.03))
simple(M['void'], (0.002, 0.002, 0.002), 0.9)
simple(M['blood'], (0.09, 0.006, 0.005), 0.22)
hm = bpy.data.materials.new('mane'); hair(hm)
ob['Mane'].data.materials.append(hm)

# ---------------------------------------------------------------- geometry polish
for name in ('Armour', 'Sword_Back', 'Sword_Hand', 'Body'):
    o = ob[name]
    for p in o.data.polygons: p.use_smooth = True
    o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.radians(42)
if True:
    a = ob['Armour']
    so = a.modifiers.new('thick', 'SOLIDIFY'); so.thickness = 0.0022; so.offset = -1; so.use_even_offset = True
    a.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
c = ob['Cape']
for p in c.data.polygons: p.use_smooth = True
so = c.modifiers.new('thick', 'SOLIDIFY'); so.thickness = 0.003
ss = c.modifiers.new('sub', 'SUBSURF'); ss.levels = ss.render_levels = 2
ob['Sword_Hand'].hide_render = True

# ---------------------------------------------------------------- pose: idle
act = next((x for x in bpy.data.actions if x.name.startswith('parado')), None)
if act is None:
    # the hero blend has no clips: load the idle from body.glb's copy in knight.glb
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'assets', 'knight', 'knight.glb'))
    act = next(x for x in bpy.data.actions if x.name.startswith('parado'))
    for o in set(bpy.data.objects) - before: bpy.data.objects.remove(o, do_unlink=True)
ARM.animation_data_create(); ARM.animation_data.action = act
sc.frame_set(int(act.frame_range[0] + (act.frame_range[1] - act.frame_range[0]) * 0.25))

# ---------------------------------------------------------------- world and lights
w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True
nt = w.node_tree; nt.nodes.clear()
tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
mp.inputs['Rotation'].default_value = (0, math.radians(-8), math.radians(140))
env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(HDRI)
bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.45
out = nt.nodes.new('ShaderNodeOutputWorld')
# what the camera sees directly: a darker, colder, desaturated storm sky
hsv = nt.nodes.new('ShaderNodeHueSaturation'); hsv.inputs['Saturation'].default_value = 0.25; hsv.inputs['Value'].default_value = 0.55
tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'
tint.inputs[0].default_value = 1.0; tint.inputs[7].default_value = (0.62, 0.72, 0.74, 1)
cbg = nt.nodes.new('ShaderNodeBackground'); cbg.inputs['Strength'].default_value = 0.6
lp = nt.nodes.new('ShaderNodeLightPath'); mixs = nt.nodes.new('ShaderNodeMixShader')
nt.links.new(tc.outputs['Generated'], mp.inputs[0]); nt.links.new(mp.outputs[0], env.inputs[0])
nt.links.new(env.outputs[0], bg.inputs[0])
nt.links.new(env.outputs[0], hsv.inputs['Color']); nt.links.new(hsv.outputs[0], tint.inputs[6])
nt.links.new(tint.outputs[2], cbg.inputs[0])
nt.links.new(lp.outputs['Is Camera Ray'], mixs.inputs[0])
nt.links.new(bg.outputs[0], mixs.inputs[1]); nt.links.new(cbg.outputs[0], mixs.inputs[2])
nt.links.new(mixs.outputs[0], out.inputs[0])

def area(name, loc, energy, color, size, target=(0, 0, 1.3)):
    d = bpy.data.lights.new(name, 'AREA'); d.energy = energy; d.color = color; d.size = size
    o = bpy.data.objects.new(name, d); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

area('key', (-2.4, -2.2, 2.8), 150, (1.0, 0.93, 0.86), 1.2)
area('rim_l', (-1.8, 2.2, 2.2), 420, (0.75, 0.85, 1.0), 0.6)
area('rim_r', (2.0, 2.0, 2.4), 300, (0.85, 0.9, 1.0), 0.8)

bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
ground = bpy.context.object
gm = bpy.data.materials.new('ground'); ground.data.materials.append(gm)
gb = NB(gm)
gbs = gb.n('ShaderNodeBsdfPrincipled', Roughness=0.95)
gn = gb.n('ShaderNodeTexNoise', Scale=3.0, Detail=10.0)
gb.link(gb.mix(gn.outputs['Fac'], (0.006, 0.006, 0.0055), (0.02, 0.019, 0.017)), gbs.inputs['Base Color'])
gbump = gb.n('ShaderNodeBump', Strength=0.6); gb.link(gn.outputs['Fac'], gbump.inputs['Height']); gb.link(gbump.outputs[0], gbs.inputs['Normal'])
gb.link(gbs.outputs[0], gb.out.inputs[0])

# ---------------------------------------------------------------- render
r = sc.render
r.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.samples = SAMPLES; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.02
sc.cycles.use_denoising = False
sc.cycles.max_bounces = 8; sc.cycles.glossy_bounces = 4
sc.cycles.sample_clamp_indirect = 6.0
sc.view_settings.view_transform = 'Filmic'; sc.view_settings.look = 'High Contrast'
r.image_settings.file_format = 'JPEG'; r.image_settings.quality = 93
r.resolution_percentage = PCT

cd = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cd)
sc.collection.objects.link(cam); sc.camera = cam
SHOT = {
    # (resolution, lens, camera location, look-at, f-stop)
    'portrait': ((1920, 1080), 55, (-0.85, -2.2, 1.05), (0.02, 0.0, 1.42), 2.8),
    'full': ((1440, 1800), 50, (-1.4, -4.2, 0.55), (0.0, 0.0, 1.0), 4.0),
}
for name in SHOTS:
    (rx, ry), lens, loc, look, fstop = SHOT[name]
    r.resolution_x, r.resolution_y = rx, ry
    cd.lens = lens; cam.location = loc
    cam.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cd.dof.use_dof = True; cd.dof.aperture_fstop = fstop
    cd.dof.focus_distance = (Vector(look) + Vector((0, -0.12, 0)) - Vector(loc)).length
    r.filepath = os.path.join(REN, 'hero_' + name + '.jpg')
    bpy.ops.render.render(write_still=True)
    print('RENDERED', r.filepath)
