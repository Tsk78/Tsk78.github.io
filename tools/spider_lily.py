"""Red spider lily (Lycoris radiata), procedural.

Real-time export (default):
    blender -b -P tools/spider_lily.py
    -> assets/real/spider_lily.glb with lily_clump_A..D (3, 5, 7, 9 stems) and lily_head
Hero render (the high-detail still):
    blender -b -P tools/spider_lily.py -- --render out.png [samples] [percent]

Metres, Z up in Blender (Y up in the glTF), each object's origin at its base.
Same anatomy in both modes: an umbel of 5-7 florets per stem, each floret with
six strongly recurved, ruffled tepals and seven long arching stamens.
The real-time mode uses fewer segments: tepals are 6x1 quad strips, stamens
are tapered 3-sided tubes, and there are no separate anthers.
"""
import bpy, math, random, sys, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
RENDER = '--render' in argv
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
TAU = math.pi * 2
UP = Vector((0, 0, 1))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

# detail levels: (tepal length segs, tepal width segs, stamen segs, stamen sides, tube sides, stem rings)
LOD = (16, 4, 13, 4, 5, 13) if RENDER else (6, 1, 4, 3, 3, 7)
PN, PW, SN, SS, TS, STEM_RINGS = LOD


class MB:
    def __init__(self): self.v, self.f, self.m = [], [], []
    def add(self, co): self.v.append(tuple(co)); return len(self.v) - 1
    def face(self, idx, mat): self.f.append(tuple(idx)); self.m.append(mat)
    def tris(self): return sum(len(f) - 2 for f in self.f)

    def obj(self, name, mats, loc=(0, 0, 0), smooth=True, subsurf=0):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f)
        used = sorted(set(self.m))
        for k in used: me.materials.append(mats[k])
        for p, k in zip(me.polygons, self.m):
            p.material_index = used.index(k); p.use_smooth = smooth
        ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); ob.location = loc
        if subsurf:
            md = ob.modifiers.new('s', 'SUBSURF'); md.levels = md.render_levels = subsurf
        return ob


def basis(a):
    a = a.normalized()
    t = UP if abs(a.dot(UP)) < 0.95 else Vector((1, 0, 0))
    r = a.cross(t).normalized(); return a, r, a.cross(r).normalized()


def petal(M, base, axis, radial, L, W, seed):
    r = random.Random(seed)
    a = axis.normalized()
    side = a.cross(radial).normalized(); radial = side.cross(a).normalized()
    phi0, curl = math.radians(r.uniform(55, 70)), math.radians(r.uniform(150, 200))
    twist = r.uniform(-0.5, 0.5)
    rows, p, ds = [], Vector(base), L / PN
    for i in range(PN + 1):
        s = i / PN
        phi = phi0 + curl * s ** 1.3
        d = (a * math.cos(phi) + radial * math.sin(phi)).normalized()
        nrm = d.cross(side).normalized()
        sd = (side * math.cos(twist * s) + nrm * math.sin(twist * s)).normalized()
        w = W * (math.sin(math.pi * min(1, s * 1.15 + 0.05)) ** 0.6) * (1 - 0.6 * s) + 0.0004
        row = []
        for j in range(PW + 1):
            u = j / PW * 2 - 1
            ruffle = math.sin(s * 23 + seed + u * 2) * 0.0016 * abs(u) ** 1.5 * (0.3 + s)
            cup = -0.0012 * (1 - u * u)
            row.append(M.add(p + sd * u * w + nrm * (ruffle + cup)))
        rows.append(row); p = p + d * ds
    for i in range(PN):
        for j in range(PW):
            M.face((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]), 'petal')


def tube(M, pts, r0, r1, seg, mat, cap=False):
    rings = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        _, a, b = basis(t)
        r = r0 + (r1 - r0) * i / (len(pts) - 1)
        rings.append([M.add(p + (a * math.cos(TAU * k / seg) + b * math.sin(TAU * k / seg)) * r) for k in range(seg)])
    for i in range(len(rings) - 1):
        for k in range(seg):
            M.face((rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]), mat)
    if cap:
        M.face(tuple(reversed(rings[0])), mat)


def anther(M, p, d, size):
    a, r, b = basis(d.cross(UP) if abs(d.dot(UP)) < 0.95 else Vector((1, 0, 0)))
    v = [M.add(p + a * size), M.add(p - a * size)] + [M.add(p + (r * math.cos(TAU * k / 4) + b * math.sin(TAU * k / 4)) * size * 0.35) for k in range(4)]
    for k in range(4):
        M.face((v[0], v[2 + k], v[2 + (k + 1) % 4]), 'anther'); M.face((v[1], v[2 + (k + 1) % 4], v[2 + k]), 'anther')


def head(M, top, up, scale, seed):
    r = random.Random(seed)
    up = up.normalized()
    _, e1, e2 = basis(up)
    nflo = r.choice((5, 6, 6, 7))
    for k in range(nflo):
        ang = TAU * k / nflo + r.uniform(-0.25, 0.25)
        out = e1 * math.cos(ang) + e2 * math.sin(ang)
        tilt = math.radians(r.uniform(45, 75))
        fa = (up * math.cos(tilt) + out * math.sin(tilt)).normalized()
        ln = 0.024 * scale * r.uniform(0.8, 1.2)
        ped = [top + up * 0.004 * scale + (up * 0.4 + fa).normalized() * ln * t for t in ((0, 0.33, 0.66, 1) if RENDER else (0, 1))]
        tube(M, ped, 0.0016 * scale, 0.0013 * scale, TS, 'stem')
        c = ped[-1]
        if RENDER:
            tube(M, [c, c + fa * 0.008 * scale], 0.0018 * scale, 0.0024 * scale, TS, 'stem')
        c = c + fa * 0.008 * scale
        _, f1, f2 = basis(fa)
        for j in range(6):
            pa = TAU * j / 6 + r.uniform(-0.15, 0.15)
            petal(M, c, fa, f1 * math.cos(pa) + f2 * math.sin(pa), 0.042 * scale * r.uniform(0.85, 1.1), 0.0042 * scale, seed * 31 + k * 7 + j)
        for j in range(7):                       # six stamens and the style
            pa = TAU * j / 7 + r.uniform(-0.3, 0.3)
            rad = f1 * math.cos(pa) + f2 * math.sin(pa)
            L = 0.085 * scale * r.uniform(0.85, 1.12)
            pts, p = [], c.copy()
            for i in range(SN + 1):
                s = i / SN
                d = (fa * (1.0 - 0.3 * s) + rad * (0.22 + 0.25 * s) + UP * (0.9 * s ** 2)).normalized()
                pts.append(p.copy()); p += d * L / SN
            tube(M, pts, (0.0007 if RENDER else 0.0009) * scale, (0.00035 if RENDER else 0.0006) * scale, SS, 'stamen')
            if RENDER and j < 6:
                anther(M, pts[-1], pts[-1] - pts[-2], 0.0028 * scale)


def stem(M, base, top, bow, r0=0.0034, r1=0.0028):
    pts = []
    for i in range(STEM_RINGS):
        t = i / (STEM_RINGS - 1)
        pts.append(base.lerp(top, t) + bow * math.sin(math.pi * t))
    tube(M, pts, r0, r1, 7 if RENDER else 5, 'stem')
    return pts


# ---------------------------------------------------------------- materials
MATS = {}
def material(name, base, rough, sss=0.0, translucent=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = False
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*base, 1)
    bs.inputs['Roughness'].default_value = rough
    if RENDER and sss:
        bs.inputs['Subsurface Weight'].default_value = sss
        bs.inputs['Subsurface Radius'].default_value = (1.0, 0.15, 0.1)
        bs.inputs['Subsurface Scale'].default_value = 0.004
        bs.inputs['Sheen Weight'].default_value = 0.4
    if RENDER and translucent:
        nt = m.node_tree; out = nt.nodes['Material Output']
        tr = nt.nodes.new('ShaderNodeBsdfTranslucent'); tr.inputs['Color'].default_value = (*translucent, 1)
        mix = nt.nodes.new('ShaderNodeMixShader'); mix.inputs[0].default_value = 0.35
        nt.links.new(bs.outputs[0], mix.inputs[1]); nt.links.new(tr.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out.inputs[0])
    MATS[name] = m

material('petal', (0.62, 0.025, 0.045), 0.42, 0.25, (0.9, 0.06, 0.05))
material('stamen', (0.55, 0.03, 0.05), 0.42, 0.25, (0.8, 0.05, 0.05))
material('anther', (0.35, 0.06, 0.03), 0.6)
material('stem', (0.09, 0.22, 0.05), 0.38)


def clump(n, seed, height=(0.36, 0.5)):
    """n stems from one bulb, fanning a little; origin at the base."""
    r = random.Random(seed)
    M = MB()
    for i in range(n):
        a = TAU * i / n + r.uniform(-0.4, 0.4)
        rr = 0.012 + 0.018 * math.sqrt(r.random()) if n > 1 else 0
        base = Vector((math.cos(a) * rr, math.sin(a) * rr, 0))
        spread = 0.025 + 0.012 * n ** 0.5
        h = r.uniform(*height)
        top = Vector((math.cos(a) * spread * r.uniform(0.6, 1.3), math.sin(a) * spread * r.uniform(0.6, 1.3), h))
        bow = Vector((r.uniform(-0.012, 0.012), r.uniform(-0.012, 0.012), 0))
        pts = stem(M, base, top, bow)
        up = (top - pts[-3]).normalized() * 0.7 + UP * 0.3
        head(M, top, up, r.uniform(0.95, 1.1), seed * 100 + i)
    return M


if not RENDER:
    out = os.path.join(ROOT, 'assets', 'real', 'spider_lily.glb')
    for k, (letter, n) in enumerate(zip('ABCD', (3, 5, 7, 9))):
        M = clump(n, 11 + k)
        M.obj('lily_clump_' + letter, MATS, loc=(k * 0.45, 0, 0))
        print('TRIS lily_clump_%s (%d stems) %d' % (letter, n, M.tris()))
    H = MB(); head(H, Vector((0, 0, 0)), UP, 1.0, 7)
    H.obj('lily_head', MATS, loc=(4 * 0.45, 0, 0))
    print('TRIS lily_head %d' % H.tris())
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True,
                              export_texcoords=False, export_yup=True, export_animations=False)
    print('WROTE', out, os.path.getsize(out))
    sys.exit(0)

# ================================================================ hero render
OUT = argv[argv.index('--render') + 1] if len(argv) > argv.index('--render') + 1 else '/tmp/lily.png'
rest = argv[argv.index('--render') + 2:]
SAMPLES = int(rest[0]) if rest else 400
PCT = int(rest[1]) if len(rest) > 1 else 100
rnd = random.Random(4)

M = MB()
grip = Vector((0.03, 0.02, 0.12))
heads = [(-0.07, 0.00, 0.49), (0.03, -0.04, 0.53), (0.10, 0.02, 0.47), (-0.02, 0.05, 0.60),
         (0.07, 0.07, 0.62), (-0.12, 0.06, 0.43), (0.13, 0.08, 0.56), (-0.05, 0.10, 0.52), (0.01, 0.02, 0.44)]
for i, h in enumerate(heads):
    top = Vector(h)
    pts = [grip.lerp(top, (k / 12) ** 1.15) + Vector((0, -0.01, 0)) * math.sin(math.pi * k / 12) for k in range(13)]
    tube(M, pts, 0.0034, 0.0028, 7, 'stem')
    tube(M, [grip + Vector((rnd.uniform(-.004, .004), rnd.uniform(-.004, .004), -0.5)), grip], 0.0034, 0.0034, 7, 'stem')
    head(M, top, (top - pts[-3]).normalized() * 0.7 + UP * 0.3, rnd.uniform(0.95, 1.1), 100 + i)
lean = Matrix.Translation(grip) @ Matrix.Rotation(math.radians(-9), 4, 'Y') @ Matrix.Rotation(math.radians(6), 4, 'X') @ Matrix.Translation(-grip)
M.obj('Bouquet', MATS, subsurf=1).matrix_world = lean

B = MB()
spots = [(-0.30, 0.45, 0.22), (-0.42, 0.7, 0.05), (-0.22, 0.9, 0.30), (-0.55, 1.1, 0.35), (0.35, 0.6, 0.18),
         (0.48, 0.9, 0.42), (0.28, 1.2, 0.55), (-0.15, 1.4, 0.62), (0.15, 1.0, -0.02), (-0.6, 0.5, -0.05),
         (0.6, 1.3, 0.12), (-0.35, 1.6, 0.15), (-0.17, -0.38, 0.17), (-0.07, -0.42, 0.10), (0.20, -0.35, 0.05)]
for i, p in enumerate(spots):
    head(B, Vector(p), UP + Vector((rnd.uniform(-.4, .4), rnd.uniform(-.4, .2), 0)), 1.15, 500 + i)
B.obj('BokehLilies', MATS)

glint = bpy.data.materials.new('glint'); glint.use_nodes = True
g = glint.node_tree.nodes['Principled BSDF']
g.inputs['Emission Color'].default_value = (1.0, 0.55, 0.45, 1); g.inputs['Emission Strength'].default_value = 8
for i in range(16):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=rnd.uniform(0.002, 0.006), segments=10, ring_count=5,
                                         location=(rnd.uniform(-0.9, 0.9), rnd.uniform(1.0, 2.6), rnd.uniform(0.0, 1.3)))
    bpy.context.object.data.materials.append(glint)

w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; bg = nt.nodes['Background']
grad = nt.nodes.new('ShaderNodeTexGradient'); tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
mp.inputs['Rotation'].default_value = (0, math.radians(-90), 0)
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (0.004, 0.010, 0.012, 1)
ramp.color_ramp.elements[1].color = (0.03, 0.07, 0.075, 1)
nt.links.new(tc.outputs['Generated'], mp.inputs[0]); nt.links.new(mp.outputs[0], grad.inputs[0])
nt.links.new(grad.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])

def area(loc, energy, color, size, target):
    d = bpy.data.lights.new('l', 'AREA'); d.energy = energy; d.color = color; d.size = size
    o = bpy.data.objects.new('l', d); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

area((0.9, 1.6, 1.5), 260, (1.0, 0.72, 0.5), 0.6, (0, 0.05, 0.5))
area((-0.8, 1.2, 0.9), 70, (1.0, 0.55, 0.45), 0.8, (0, 0.05, 0.5))
area((-0.7, -0.9, 0.7), 18, (0.6, 0.8, 0.9), 1.2, (0, 0.05, 0.5))
area((0.0, 2.2, 0.9), 160, (1.0, 0.6, 0.45), 2.5, (0, 0.8, 0.2))

cd = bpy.data.cameras.new('c'); cd.lens = 70
cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (-0.02, -1.08, 0.37)
cam.rotation_euler = (Vector((-0.05, 0.05, 0.47)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cd.dof.use_dof = True; cd.dof.aperture_fstop = 2.2
cd.dof.focus_distance = (Vector((-0.04, 0.0, 0.52)) - cam.location).length

r = sc.render
r.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = False
r.resolution_x, r.resolution_y, r.resolution_percentage = 1080, 1920, PCT
sc.view_settings.view_transform = 'Filmic'; sc.view_settings.look = 'Medium High Contrast'
r.filepath = OUT
bpy.ops.render.render(write_still=True)
print('DONE', OUT)
