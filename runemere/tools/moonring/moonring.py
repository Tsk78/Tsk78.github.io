# The Moonring (Runemere stop E, skills), high-detail source model.
#   bpyenv/bin/python moonring.py <out.blend> [draft|final]
# Spec (plan 3.6 / 4.6): nine sarsens 2.5-4.2 m tall, 1-1.6 m wide, 0.6-0.9 m
# deep on a 14 m radius around a flat altar stone 3 x 1.5 x 0.8 m. Each stone
# carries one rune (gold, lights on hover/click) over its skill group's name in
# small runes (teal, the idle night glow). The altar carries a rune band round
# its sides and a ring with one notch per stone on top (teal).
# Local frame: ring centre at the origin on the knoll top, +x east, +y north.
import bpy, math, random, os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
import common as C

OUT, Q = C.cli()
VOX = {'draft': 2.0, 'final': 1.0}[Q]
C.reset()
CFG = json.load(open(os.path.join(C.HERE, 'skills.json')))
RAD = CFG['radius']; SINK = 0.45
rnd = random.Random(3)

def ground_z(x, y):
    """The knoll: a low dome, the ring sits on its crown (matches the ground mesh)."""
    r2 = x * x + y * y
    return -0.0035 * r2 + 0.25 * noise.fractal(Vector((x * 0.08, y * 0.08, 0.5)), 0.6, 2.0, 3)

def sarsen(i, w, d, h, seed):
    r = random.Random(seed)
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object; o.name = 'stone_%d' % i
    o.scale = (w, d, h + SINK); bpy.ops.object.transform_apply(scale=True)
    C.deform(o, lambda p: Vector((p.x, p.y, p.z + (h - SINK) / 2)))
    b = o.modifiers.new('bev', 'BEVEL'); b.width = min(w, d) * 0.12; b.segments = 4; b.limit_method = 'NONE'
    C.apply_all(o)
    C.remesh(o, 0.022 * VOX)
    # hewn but natural: uneven taper, a belly, a sloping broken top, a lean
    lean = r.uniform(-0.12, 0.12); sx = r.choice((-1, 1)) * r.uniform(0.12, 0.42) * h * 0.25
    sy = r.uniform(-0.12, 0.12); crown = r.uniform(0.04, 0.12)
    tx = r.uniform(0.1, 0.24); ty = r.uniform(0.12, 0.3); belly = r.uniform(0.03, 0.08); side = r.choice((-1, 1))
    def shape(p):
        t = max(0.0, min(1.0, p.z / h))
        k = 1.0 + belly * math.sin(math.pi * t)
        ax = 1.45 if p.x * side > 0 else 0.55                    # one shoulder falls away more
        x = p.x * (1 - tx * ax * t ** 1.5) * k; y = p.y * (1 - ty * t ** 1.5) * k
        u = p.x / (w / 2); v = p.y / (d / 2)
        z = p.z - (p.z / h) ** 4 * (u * u * crown)
        zc = h - abs(sx) + sx * u + sy * v                       # the sloping break across the top
        dz = z - zc
        if dz > -0.15: z = zc - 0.15 * math.exp(-(dz + 0.15) / 0.15)      # soft clamp under the break
        return Vector((x + lean * t * t, y, z))
    C.deform(o, shape)
    off = Vector((r.uniform(-50, 50), r.uniform(-50, 50), r.uniform(-50, 50)))
    C.along_normals(o, lambda p, n: 0.07 * noise.fractal((p + off) * 0.5, 0.7, 2.0, 4) + 0.02 * noise.noise((p + off) * 2.2))
    # the inner (-y) face: rune over name, cut 3 cm deep
    e = C.carve(o, 'stone%d' % i, (0, 0, h / 2), (w / 2, h / 2), (math.radians(90), 0, 0), 0.032,
                lambda co, n: n.y < -0.5 and co.z > 0.05)
    C.weather(o, (w / 2, d / 2, h / 2), seed, amt=0.55, strata=True)
    C.smooth(o)
    return o, e

stones = []
for i, s in enumerate(CFG['stones']):
    w, d, h = s['size']
    o, e = sarsen(i, w, d, h, 200 + i)
    a = math.radians(s['angle'])
    x, y = RAD * math.cos(a), RAD * math.sin(a)
    o.location = (x, y, ground_z(x, y) - 0.05)
    # inner face (-y local) turned to the altar, give or take a few degrees, slight lean
    o.rotation_euler = (math.radians(rnd.uniform(-2.5, 2.5)), math.radians(rnd.uniform(-2.5, 2.5)), a - math.pi / 2 + math.radians(rnd.uniform(-5, 5)))
    o['pivot'] = list(o.location)
    stones.append((o, e, s))

# ------------------------------------------------------------------ altar
AW, AD, AH = 3.0, 1.5, 0.8
bpy.ops.mesh.primitive_cube_add(size=1)
altar = bpy.context.object; altar.name = 'altar'
altar.scale = (AW, AD, AH + 0.25); bpy.ops.object.transform_apply(scale=True)
C.deform(altar, lambda p: Vector((p.x, p.y, p.z + (AH - 0.25) / 2)))
b = altar.modifiers.new('bev', 'BEVEL'); b.width = 0.09; b.segments = 4; b.limit_method = 'NONE'
C.apply_all(altar)
C.remesh(altar, 0.016 * VOX)
C.deform(altar, lambda p: Vector((p.x, p.y, p.z - 0.04 * (p.x / 1.5) ** 2 + 0.03 * p.x / 1.5)))
C.along_normals(altar, lambda p, n: 0.02 * noise.fractal(p * 0.9 + Vector((9, 3, 1)), 0.7, 2.0, 3))
R90 = math.radians(90)
alt_glows = []
spec = [('altar_top', (0, 0, AH), (AW / 2, AD / 2), (0, 0, 0), (0, 0, 1), lambda co, n: n.z > 0.6),
        ('altar_long', (0, 0, 0.42), (AW / 2, 0.18), (R90, 0, 0), (0, -1, 0), lambda co, n: n.y < -0.6),
        ('altar_long', (0, 0, 0.42), (AW / 2, 0.18), (R90, 0, math.pi), (0, 1, 0), lambda co, n: n.y > 0.6),
        ('altar_short', (0, 0, 0.42), (AD / 2, 0.18), (R90, 0, R90), (1, 0, 0), lambda co, n: n.x > 0.6),
        ('altar_short', (0, 0, 0.42), (AD / 2, 0.18), (R90, 0, -R90), (-1, 0, 0), lambda co, n: n.x < -0.6)]
for name, c, hf, rot, nrm, pick in spec:
    e = C.carve(altar, name, c, hf, rot, 0.022, pick)
    alt_glows.append((e, name, nrm))
C.weather(altar, (AW / 2, AD / 2, AH / 2), 77, amt=0.45, strata=False)
C.smooth(altar)
altar.location = (0, 0, ground_z(0, 0) - 0.04)
altar['pivot'] = list(altar.location)

# ------------------------------------------------------------------ ground (bake AO + renders only)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=int(160 / VOX), y_subdivisions=int(160 / VOX), size=80)
ground = bpy.context.object; ground.name = 'ground'
C.deform(ground, lambda p: Vector((p.x, p.y, ground_z(p.x, p.y) + 0.05 * noise.fractal(Vector((p.x, p.y, 0)) * 0.7, 0.6, 2.0, 3))))
C.smooth(ground)
gm = bpy.data.materials.new('ground'); gm.use_nodes = True; nt = gm.node_tree
dc, rc, nn = C.pbr_set(nt, 'rocky_trail', 0.25)
bs = nt.nodes['Principled BSDF']; dk = nt.nodes.new('ShaderNodeMix'); dk.data_type = 'RGBA'; dk.blend_type = 'MULTIPLY'
dk.inputs['Factor'].default_value = 1; dk.inputs['B'].default_value = (0.42, 0.5, 0.34, 1)
nt.links.new(dc, dk.inputs['A']); nt.links.new(dk.outputs['Result'], bs.inputs['Base Color'])
nt.links.new(rc, bs.inputs['Roughness']); nt.links.new(nn, bs.inputs['Normal'])
ground.data.materials.append(gm)

# ------------------------------------------------------------------ materials
for o, e, s in stones:
    C.assign(o, C.rock_material('m_' + o.name, lichen=0.9, lichen_dir=(0.0, 0.0, 1.0), sat=0.12, val=1.3,
                                glows=[(e, o.name.replace('_', ''), (0, -1, 0))], glow_k=7.0))
C.assign(altar, C.rock_material('m_altar', lichen=0.5, sat=0.1, val=1.15, glows=alt_glows, glow_k=7.0))

# ------------------------------------------------------------------ scatter: grass, and the ring of white flowers
grass = C.load_scan('grass_medium_01'); flowers = C.load_scan('dandelion_01'); ferns = C.load_scan('fern_02')
rocks = C.load_scan('rock_moss_set_01')
for f in flowers:                       # dandelion scan -> pale moon-white flowers (plan: a ring of white flowers)
    for m in f.data.materials:
        if not m or not m.use_nodes or 'Principled BSDF' not in m.node_tree.nodes: continue
        b = m.node_tree.nodes['Principled BSDF']; inp = b.inputs['Base Color']
        if inp.links:
            src = inp.links[0].from_socket; hs = m.node_tree.nodes.new('ShaderNodeHueSaturation')
            hs.inputs['Saturation'].default_value = 0.08; hs.inputs['Value'].default_value = 1.6
            m.node_tree.links.new(src, hs.inputs['Color']); m.node_tree.links.new(hs.outputs['Color'], inp)
def scatter(srcs, n, rmin, rmax, k, avoid=0.0):
    if not srcs: return
    for _ in range(n):
        for _t in range(30):
            a = rnd.uniform(0, 6.2832); rr = math.sqrt(rnd.uniform(rmin * rmin, rmax * rmax))
            x, y = math.cos(a) * rr, math.sin(a) * rr
            if abs(x) < 1.9 and abs(y) < 1.2: continue                  # not through the altar
            if any((Vector((x, y, 0)) - Vector((o.location.x, o.location.y, 0))).length < 0.9 + avoid for o, _, _ in stones): continue
            break
        C.place(rnd.choice(srcs), (x, y, ground_z(x, y) - 0.03), rnd.uniform(0, 6.28), k * rnd.uniform(0.7, 1.3))
dens = 1.0 if Q == 'final' else 0.35
scatter(grass, int(900 * dens), 2.0, 34, 1.0)
scatter(grass, int(140 * dens), 0.9, 2.4, 0.7)
scatter(ferns, int(40 * dens), 15, 30, 0.8)
scatter(flowers, int(260 * dens), RAD + 1.2, RAD + 3.2, 0.6)                # the ring of white flowers
scatter(flowers, int(60 * dens), 3, 30, 0.55)
scatter(rocks, int(12 * dens) + 2, 18, 32, 1.0)
for o, e, s in stones:                                                    # tufts hugging each stone's foot
    for k in range(int(14 * dens) + 2):
        if not grass: break
        a = rnd.uniform(0, 6.28); w = s['size'][0]
        x = o.location.x + math.cos(a) * w * 0.7; y = o.location.y + math.sin(a) * w * 0.55
        C.place(rnd.choice(grass + ferns), (x, y, ground_z(x, y) - 0.03), rnd.uniform(0, 6.28), rnd.uniform(0.45, 0.9))

# ------------------------------------------------------------------ night: moon in the ESE, the altar's warm light
C.world('night.hdr', 0.35, 30)
moon, mdir = C.sun('moonlight', 0.9, (0.72, 0.8, 1.0), 19, 112, 0.6)
C.moon_disc(mdir, k=5.0)
lamp = C.point('altar_light', (0, 0, ground_z(0, 0) + 1.8), 260, (1.0, 0.6, 0.25), 0.3)
lamp['render_only'] = True
# cameras: K6 from the plan (395, 205, z 30 -> ring (410, 232, z 22)), a low hero, details
C.cam('cam_hero', (-27.0, -9.0, 1.7), (6.0, -6.0, 4.6), 26)
C.cam('cam_k6', (-15.0, -27.0, 8.0), (0.0, 1.0, 1.4), 30)
C.cam('cam_stone', (0.6, 3.6, 1.7), (0.5, 13.5, 2.6), 38)
C.cam('cam_altar', (2.6, -4.2, 3.6), (0.0, 0.0, 0.5), 32)
C.cam('cam_top', (0.0, -38.0, 30.0), (0.0, 0.0, 0.0), 30)
bpy.context.scene.camera = bpy.data.objects['cam_hero']
C.cycles(48)

budget = {}
for o, e, s in stones:
    w, d, h = s['size']; budget[o.name] = int(390 + 55 * h)
budget['altar'] = 640
C.save(OUT, {'atlases': [{'name': 'moonring', 'size': 2048, 'objects': budget, 'separate': True}],
             'aux': ['ground'], 'out': 'moonring'})
