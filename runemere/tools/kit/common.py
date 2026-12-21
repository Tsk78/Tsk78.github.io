# Shared kit for the Runemere landmark builds (Hearthstead, Koi Bridge).
#
# A landmark is a set of PARTS. Each part is one closed low-poly mesh built in
# its own local frame (metres, Z up) plus a high-detail twin made from it:
#   low  : the web mesh. UVs are projected per face in the part's local frame
#          (v = local Z on walls, so beams built along local Z get v along the
#          grain and thatch gets v down the slope) and later packed into one
#          atlas without rotation, so the site's glyph shader, which follows
#          UVs, prints its strokes along grain, courses and strands.
#   high : voxel-remeshed copy, displaced by the Poly Haven height map sampled
#          with the *same* projection (so colour, normal and geometry agree),
#          plus a procedural weathering pass. Only the high is rendered in
#          Cycles; bake.py bakes it onto the low.
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.environ.get('RUNEMERE_ASSETS', os.path.join(HERE, 'assets'))
SCANS = os.environ.get('RUNEMERE_SCANS', os.path.join(ASSETS, 'scans'))
VOXMUL = 1.0
PARTS = []          # (low, high) pairs in build order
MATS = {}           # high materials by key

def reset(quality='draft'):
    global VOXMUL
    bpy.ops.wm.read_factory_settings(use_empty=True)
    VOXMUL = float(os.environ.get('RUNEMERE_VOXMUL', 0)) or {'draft': 2.0, 'final': 1.4}[quality]
    PARTS.clear(); MATS.clear(); IMG.clear()

# ------------------------------------------------------------------ numpy noise
def _hash(ix, iy, iz):
    n = (ix * 374761393 + iy * 668265263 + iz * 1274126177).astype(np.int64)
    n = (n ^ (n >> 13)) * 1274126177
    n = n ^ (n >> 16)
    return (n & 0xffff).astype(np.float64) / 65535.0

def vnoise(p):
    """Value noise in [-1, 1] for points p (N, 3)."""
    i = np.floor(p).astype(np.int64); f = p - i; f = f * f * (3 - 2 * f)
    x, y, z = i[:, 0], i[:, 1], i[:, 2]; fx, fy, fz = f[:, 0], f[:, 1], f[:, 2]
    def L(a, b, t): return a + (b - a) * t
    c = [[[_hash(x + a, y + b, z + c_) for c_ in (0, 1)] for b in (0, 1)] for a in (0, 1)]
    r = L(L(L(c[0][0][0], c[0][0][1], fz), L(c[0][1][0], c[0][1][1], fz), fy),
          L(L(c[1][0][0], c[1][0][1], fz), L(c[1][1][0], c[1][1][1], fz), fy), fx)
    return r * 2 - 1

def fbm(p, octaves=4, lac=2.0, gain=0.5):
    a, s, t = 1.0, 1.0, 0.0
    for k in range(octaves):
        t = t + a * vnoise(p * s + k * 17.3); s *= lac; a *= gain
    return t

# ------------------------------------------------------------------ images
IMG = {}
def img_arr(path, channel=0):
    key = (path, channel)
    if key in IMG: return IMG[key]
    im = bpy.data.images.load(path, check_existing=True)
    im.colorspace_settings.name = 'Non-Color'
    w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
    IMG[key] = a.reshape(h, w, 4)[:, :, channel].copy()
    return IMG[key]

def sample(a, uv):
    """Bilinear, wrapping. uv (N, 2) in tile units."""
    h, w = a.shape
    x = (uv[:, 0] % 1.0) * w - 0.5; y = (uv[:, 1] % 1.0) * h - 0.5
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = x - x0; fy = y - y0
    x0 %= w; y0 %= h; x1 = (x0 + 1) % w; y1 = (y0 + 1) % h
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x1] * fx * (1 - fy) +
            a[y1, x0] * (1 - fx) * fy + a[y1, x1] * fx * fy)

# ------------------------------------------------------------------ projections
def _sg(x): return np.where(x >= 0, 1.0, -1.0)

def proj_box(co, n):
    """Dominant-axis projection in metres, v = local Z on side faces."""
    a = np.abs(n); ax = np.argmax(a, 1)
    u = np.where(ax == 0, co[:, 1] * _sg(n[:, 0]), np.where(ax == 1, -co[:, 0] * _sg(n[:, 1]), co[:, 0]))
    v = np.where(ax == 2, co[:, 1] * _sg(n[:, 2]), co[:, 2])
    return np.stack([u, v], 1)

def proj_slope(pitch):
    """Thatch: X-facing (verge) as box; slopes get v = true distance along the slope."""
    s = 1.0 / math.sin(pitch)
    def f(co, n):
        uv = proj_box(co, n)
        a = np.abs(n); slope = (a[:, 0] < np.maximum(a[:, 1], a[:, 2]))
        uv[:, 0] = np.where(slope, co[:, 0] * np.where(n[:, 1] >= 0, -1.0, 1.0), uv[:, 0])
        uv[:, 1] = np.where(slope, co[:, 2] * s, uv[:, 1])
        return uv
    return f

def proj_cyl(axis_len_v=True):
    """Round sections along local Z (posts, logs, axles): u around, v along."""
    def f(co, n):
        cap = np.abs(n[:, 2]) > 0.7
        r = np.maximum(1e-4, np.hypot(co[:, 0], co[:, 1]))
        ang = np.arctan2(co[:, 1], co[:, 0])
        u = np.where(cap, co[:, 0], ang * np.mean(r))
        v = np.where(cap, co[:, 1], co[:, 2])
        return np.stack([u, v], 1)
    return f

# ------------------------------------------------------------------ mesh kit
def box(sx, sy, sz, c=(0, 0, 0)):
    """Closed box (verts, faces), full sizes, centred at c."""
    x, y, z = sx / 2, sy / 2, sz / 2
    V = [(c[0] + i * x, c[1] + j * y, c[2] + k * z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return V, F

def cyl(r, h, n=8, z0=0.0, r2=None, caps=True):
    r2 = r if r2 is None else r2
    V = [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z0) for i in range(n)]
    V += [(r2 * math.cos(2 * math.pi * i / n), r2 * math.sin(2 * math.pi * i / n), z0 + h) for i in range(n)]
    F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    if caps: F += [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    return V, F

def merge(*parts):
    V, F = [], []
    for v, f in parts:
        o = len(V); V += list(v); F += [tuple(i + o for i in ff) for ff in f]
    return V, F

def xform(vf, m):
    v, f = vf
    return [tuple(m @ Vector(p)) for p in v], f

def loft(sections, closed=False, cap=True):
    """Join a list of equal-length point rings (closed polygons) into a tube."""
    n = len(sections[0]); V = [p for s in sections for p in s]; F = []
    for k in range(len(sections) - 1):
        a, b = k * n, (k + 1) * n
        for i in range(n):
            j = (i + 1) % n
            F.append((a + i, a + j, b + j, b + i))
    if cap and not closed:
        F.append(tuple(reversed(range(n)))); F.append(tuple(range((len(sections) - 1) * n, len(sections) * n)))
    return V, F

def make_obj(name, vf, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False, coll=None):
    me = bpy.data.meshes.new(name); me.from_pydata(vf[0], [], vf[1]); me.validate(); me.update()
    # consistent outward normals
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); (coll or bpy.context.scene.collection).objects.link(o)
    o.location = loc; o.rotation_euler = rot if isinstance(rot, Euler) else Euler(rot)
    for p in me.polygons: p.use_smooth = smooth
    return o

def apply_mods(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def look_rot(direction, up=(0, 0, 1)):
    """Euler that turns local +Z onto `direction` (beams are built along Z)."""
    d = Vector(direction).normalized()
    upv = Vector(up)
    if abs(d.dot(upv)) > 0.99: upv = Vector((0, 1, 0))
    x = upv.cross(d).normalized(); y = d.cross(x)
    return Matrix((x, y, d)).transposed().to_euler()

def beam(sx, sy, p0, p1):
    """A box of section sx * sy from p0 to p1 (local Z = grain). Returns (vf, loc, rot)."""
    p0, p1 = Vector(p0), Vector(p1); L = (p1 - p0).length
    return box(sx, sy, L, (0, 0, L / 2)), tuple(p0), look_rot(p1 - p0)

# ------------------------------------------------------------------ parts
def part(name, vf, group, mat, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False, proj=proj_box,
         voxel=0.02, disp=0.0, tile=1.0, drop=(), weather=None, node='main', hi=True, hi_vf=None,
         hi_smooth=True, ray=None, uv_scale=1.0):
    """Register one part. group: glyph material of the low ('stone', 'timber', ...).
    mat: key into MATS for the high's look. voxel: remesh size (None keeps the low as is).
    disp: height-map displacement amplitude (m). drop: local normal directions
    ('-z', '+y', ...) whose faces are deleted from the low (hidden faces).
    weather(co, n) -> extra displacement (m) for the high, in local coords."""
    lo = make_obj('LO_' + name, vf, loc, rot, smooth)
    lo['group'] = group; lo['node'] = node
    lo.data.materials.append(group_mat(group))
    hv = hi_vf or vf
    if hi:
        h = make_obj('HI_' + name, hv, loc, rot, hi_smooth)
        h['mat'] = mat
        build_high(h, proj, voxel, disp, tile, weather, mat)
    else:
        h = None
    # low: delete hidden faces, then per-face metre UVs (unique per part, so no overlaps)
    if drop:
        bm = bmesh.new(); bm.from_mesh(lo.data)
        dirs = [Vector({'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[d[1]]) * (1 if d[0] == '+' else -1) for d in drop]
        kill = [f for f in bm.faces if any(f.normal.dot(d) > 0.95 for d in dirs)]
        bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(lo.data); bm.free()
    project_uv(lo, proj, uv_scale)
    if ray: lo['ray'] = ray
    PARTS.append((lo, h))
    return lo, h

def detail(name, vf, mat, loc=(0, 0, 0), rot=(0, 0, 0), proj=proj_box, voxel=0.02, disp=0.0, tile=1.0, weather=None, smooth=True):
    """High-only geometry (bakes into whatever low lies under it): rods, straps, log ends."""
    h = make_obj('HI_' + name, vf, loc, rot, smooth); h['mat'] = mat
    build_high(h, proj, voxel, disp, tile, weather, mat)
    PARTS.append((None, h))
    return h

def project_uv(o, proj, scale=1.0):
    me = o.data
    if not me.uv_layers: me.uv_layers.new(name='UVMap')
    nl = len(me.loops)
    if nl == 0: return
    vi = np.empty(nl, np.int64); me.loops.foreach_get('vertex_index', vi)
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    fn = np.empty(len(me.polygons) * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    ls = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(len(me.polygons), np.int64); me.polygons.foreach_get('loop_total', lt)
    face_of_loop = np.repeat(np.arange(len(me.polygons)), lt)
    uv = proj(co[vi], fn[face_of_loop]) * scale
    me.uv_layers[0].data.foreach_set('uv', uv.astype(np.float32).ravel())

def build_high(h, proj, voxel, disp, tile, weather, mat):
    if voxel:
        r = h.modifiers.new('rem', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel * VOXMUL
        apply_mods(h)
    me = h.data
    for p in me.polygons: p.use_smooth = True
    N = len(me.vertices)
    co = np.empty(N * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    nr = np.empty(N * 3); me.vertices.foreach_get('normal', nr); nr = nr.reshape(-1, 3)
    uv = proj(co, nr)
    d = np.zeros(N)
    spec = MATS.get(mat, {})
    if disp and spec.get('folder') and voxel:
        hm = img_arr(os.path.join(ASSETS, spec['folder'], 'Displacement.jpg'))
        d += (sample(hm, uv / tile) - 0.5) * disp
    if weather is not None and voxel:
        d += weather(co, nr)
    co = co + nr * d[:, None]
    me.vertices.foreach_set('co', co.ravel()); me.update()
    # metre UVs for the high's material (recomputed after displacement on the same frame)
    if not me.uv_layers: me.uv_layers.new(name='UVMap')
    vi = np.empty(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', vi)
    me.uv_layers[0].data.foreach_set('uv', (uv[vi] / tile).astype(np.float32).ravel())
    h.data.materials.clear(); h.data.materials.append(high_mat(mat))

# ------------------------------------------------------------------ materials
GROUP_COL = {'stone': (0.5, 0.5, 0.5), 'timber': (0.35, 0.22, 0.12), 'plaster': (0.8, 0.78, 0.7), 'thatch': (0.6, 0.45, 0.25),
             'iron': (0.05, 0.05, 0.05), 'glow': (1, 0.6, 0.2), 'lacquer': (0.7, 0.08, 0.06), 'deck': (0.4, 0.3, 0.2),
             'wood': (0.4, 0.3, 0.2), 'koi': (1, 1, 1)}
def group_mat(g):
    m = bpy.data.materials.get('G_' + g)
    if m: return m
    m = bpy.data.materials.new('G_' + g); m.diffuse_color = (*GROUP_COL.get(g, (0.5, 0.5, 0.5)), 1)
    return m

def define(key, folder=None, tint=(1, 1, 1), sat=1.0, val=1.0, rough=None, metal=0.0, emit=None, emit_strength=6.0,
           extra=None, base=None, normal_strength=1.0):
    """Register a high material: a Poly Haven set (UV-mapped, tile handled by the UVs)
    with colour grading, or a flat base colour. extra(nt, color_socket) -> socket may
    add procedural layers (paint, moss, grime)."""
    MATS[key] = dict(folder=folder, tint=tint, sat=sat, val=val, rough=rough, metal=metal, emit=emit,
                     emit_strength=emit_strength, extra=extra, base=base, normal_strength=normal_strength)

def high_mat(key):
    name = 'H_' + key
    if name in bpy.data.materials: return bpy.data.materials[name]
    s = MATS[key]
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    col = None
    if s['folder']:
        f = os.path.join(ASSETS, s['folder'])
        uvn = N.new('ShaderNodeUVMap')
        def im(fn, color):
            n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(os.path.join(f, fn), check_existing=True)
            if not color: n.image.colorspace_settings.name = 'Non-Color'
            L.new(uvn.outputs['UV'], n.inputs['Vector']); return n
        d = im('Diffuse.jpg', True); r = im('Rough.jpg', False); nm_ = im('nor_gl.jpg', False)
        hs = N.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = s['sat']; hs.inputs['Value'].default_value = s['val']
        L.new(d.outputs['Color'], hs.inputs['Color'])
        mt = N.new('ShaderNodeMix'); mt.data_type = 'RGBA'; mt.blend_type = 'MULTIPLY'; mt.inputs['Factor'].default_value = 1
        L.new(hs.outputs['Color'], mt.inputs['A']); mt.inputs['B'].default_value = (*s['tint'], 1)
        col = mt.outputs['Result']
        nmap = N.new('ShaderNodeNormalMap'); nmap.inputs['Strength'].default_value = s['normal_strength']
        L.new(nm_.outputs['Color'], nmap.inputs['Color']); L.new(nmap.outputs['Normal'], bs.inputs['Normal'])
        if s['rough'] is None: L.new(r.outputs['Color'], bs.inputs['Roughness'])
    if s['base'] is not None and col is None:
        rgb = N.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*s['base'], 1); col = rgb.outputs[0]
    if s['extra']: col = s['extra'](nt, col)
    if col is not None: L.new(col, bs.inputs['Base Color'])
    if s['rough'] is not None: bs.inputs['Roughness'].default_value = s['rough']
    bs.inputs['Metallic'].default_value = s['metal']
    if s['emit']:
        bs.inputs['Emission Color'].default_value = (*s['emit'], 1); bs.inputs['Emission Strength'].default_value = s['emit_strength']
    m['emit_strength'] = s['emit_strength'] if s['emit'] else 0.0
    return m

# procedural layers for `extra`
def layer_grime(height=0.9, dark=0.55, moss=None, moss_amt=0.0, scale=1.5):
    """Darken towards the ground (splash-back) and add moss on up-facing / low areas."""
    def f(nt, col):
        N = nt.nodes; L = nt.links
        geo = N.new('ShaderNodeNewGeometry'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sep.inputs['Vector'])
        nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 6
        ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 0.6; L.new(sep.outputs['Z'], ad.inputs[2])
        mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.2; mr.inputs['From Max'].default_value = height + 0.3
        L.new(ad.outputs[0], mr.inputs['Value'])
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
        inv = N.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; L.new(mr.outputs[0], inv.inputs[1])
        L.new(inv.outputs[0], mx.inputs['Factor']); L.new(col, mx.inputs['A']); mx.inputs['B'].default_value = (dark, dark * 0.95, dark * 0.9, 1)
        out = mx.outputs['Result']
        if moss is not None and moss_amt > 0:
            sn = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sn.inputs['Vector'])
            n2 = N.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 3.0; n2.inputs['Detail'].default_value = 8
            a2 = N.new('ShaderNodeMath'); a2.operation = 'MULTIPLY_ADD'; L.new(n2.outputs['Fac'], a2.inputs[0]); a2.inputs[1].default_value = 1.0; L.new(sn.outputs['Z'], a2.inputs[2])
            a3 = N.new('ShaderNodeMath'); a3.operation = 'MULTIPLY_ADD'; L.new(mr.outputs[0], a3.inputs[0]); a3.inputs[1].default_value = -0.5; L.new(a2.outputs[0], a3.inputs[2])
            m2 = N.new('ShaderNodeMapRange'); m2.inputs['From Min'].default_value = 1.0 - moss_amt; m2.inputs['From Max'].default_value = 1.25 - moss_amt
            L.new(a3.outputs[0], m2.inputs['Value'])
            mm = N.new('ShaderNodeMix'); mm.data_type = 'RGBA'; L.new(m2.outputs[0], mm.inputs['Factor']); L.new(out, mm.inputs['A'])
            mc = N.new('ShaderNodeMix'); mc.data_type = 'RGBA'; mc.blend_type = 'MULTIPLY'; mc.inputs['Factor'].default_value = 1
            L.new(n2.outputs['Color'], mc.inputs['A']); mc.inputs['B'].default_value = (*moss, 1)
            L.new(mc.outputs['Result'], mm.inputs['B'])
            out = mm.outputs['Result']
        return out
    return f

def chain(*fs):
    def f(nt, col):
        for g in fs: col = g(nt, col)
        return col
    return f

# ------------------------------------------------------------------ atlas
def pack_atlas(margin=0.004):
    """Scale every low's metre UVs alike and pack them into one 0-1 atlas, no rotation."""
    lows = [lo for lo, _ in PARTS if lo]
    bpy.ops.object.select_all(action='DESELECT')
    for lo in lows: lo.select_set(True)
    bpy.context.view_layer.objects.active = lows[0]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=False, scale=True, margin=margin, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')

# ------------------------------------------------------------------ scene helpers
def load_glb(path, hide=True):
    if not os.path.exists(path): print('missing', path); return []
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.selected_objects if o.type == 'MESH']
    for o in objs:
        if hide: o.hide_render = True; o.hide_viewport = True
    return objs

def instance(src, loc, rot_z, s):
    o = src.copy(); bpy.context.scene.collection.objects.link(o)
    o.hide_render = False; o.hide_viewport = False; o.parent = None
    o.location = loc; o.rotation_euler = (0, 0, rot_z); o.scale = (s, s, s)
    return o

def world_hdri(path, strength=0.45, rot=200):
    sc = bpy.context.scene
    w = bpy.data.worlds.new('dusk'); sc.world = w; w.use_nodes = True; nt = w.node_tree
    env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(path)
    mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord')
    mp.inputs['Rotation'].default_value = (0, 0, math.radians(rot))
    nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], env.inputs['Vector'])
    nt.links.new(env.outputs['Color'], nt.nodes['Background'].inputs['Color'])
    nt.nodes['Background'].inputs['Strength'].default_value = strength

def light(kind, name, loc, energy, color, size=0.05, rot=None):
    l = bpy.data.lights.new(name, kind); l.energy = energy; l.color = color
    if kind == 'SUN': l.angle = size
    else: l.shadow_soft_size = size
    o = bpy.data.objects.new(name, l); bpy.context.scene.collection.objects.link(o); o.location = loc
    if rot: o.rotation_euler = rot
    return o

def cam(name, loc, look, lens):
    c = bpy.data.cameras.new(name); c.lens = lens; c.clip_start = 0.05; c.clip_end = 400
    o = bpy.data.objects.new(name, c); bpy.context.scene.collection.objects.link(o)
    o.location = loc; o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o

def render_setup(cam_name, w=1600, h=900, samples=48):
    sc = bpy.context.scene
    sc.camera = bpy.data.objects[cam_name]
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.render.resolution_x = w; sc.render.resolution_y = h

def tris(objs):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o and o.type == 'MESH')

def save(out):
    for lo, _ in PARTS:
        if lo: lo.hide_render = True                  # Cycles shows the high twins
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out))
    lows = [lo for lo, _ in PARTS if lo]; highs = [h for _, h in PARTS if h]
    print('saved', out, 'low tris', tris(lows), 'high tris', tris(highs))

def ground_mat(scale=0.35, tint=(0.5, 0.56, 0.42)):
    """Render-only ground: two Poly Haven ground sets blended by noise, darkened and wet near the water."""
    m = bpy.data.materials.new('ground'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3
    L.new(tc.outputs['Object'], mp.inputs['Vector'])
    def im(folder, fn, color):
        n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(os.path.join(ASSETS, folder, fn), check_existing=True)
        if not color: n.image.colorspace_settings.name = 'Non-Color'
        L.new(mp.outputs['Vector'], n.inputs['Vector']); return n
    a, b = im('rocky_trail', 'Diffuse.jpg', True), im('brown_mud_leaves_01', 'Diffuse.jpg', True)
    na, nb = im('rocky_trail', 'nor_gl.jpg', False), im('brown_mud_leaves_01', 'nor_gl.jpg', False)
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.08; nz.inputs['Detail'].default_value = 4
    L.new(tc.outputs['Object'], nz.inputs['Vector'])
    mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.42; mr.inputs['From Max'].default_value = 0.58; L.new(nz.outputs['Fac'], mr.inputs['Value'])
    mc = N.new('ShaderNodeMix'); mc.data_type = 'RGBA'; L.new(mr.outputs[0], mc.inputs['Factor']); L.new(a.outputs['Color'], mc.inputs['A']); L.new(b.outputs['Color'], mc.inputs['B'])
    mn = N.new('ShaderNodeMix'); mn.data_type = 'RGBA'; L.new(mr.outputs[0], mn.inputs['Factor']); L.new(na.outputs['Color'], mn.inputs['A']); L.new(nb.outputs['Color'], mn.inputs['B'])
    tt = N.new('ShaderNodeMix'); tt.data_type = 'RGBA'; tt.blend_type = 'MULTIPLY'; tt.inputs['Factor'].default_value = 1
    L.new(mc.outputs['Result'], tt.inputs['A']); tt.inputs['B'].default_value = (*tint, 1)
    # wet, darker banks below z = -0.2
    geo = N.new('ShaderNodeNewGeometry'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sp.inputs['Vector'])
    wr = N.new('ShaderNodeMapRange'); wr.inputs['From Min'].default_value = -0.2; wr.inputs['From Max'].default_value = -0.9; L.new(sp.outputs['Z'], wr.inputs['Value'])
    wd = N.new('ShaderNodeMix'); wd.data_type = 'RGBA'; wd.blend_type = 'MULTIPLY'; L.new(wr.outputs[0], wd.inputs['Factor'])
    L.new(tt.outputs['Result'], wd.inputs['A']); wd.inputs['B'].default_value = (0.4, 0.42, 0.4, 1)
    L.new(wd.outputs['Result'], bs.inputs['Base Color'])
    rr = N.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = 0.95; rr.inputs['To Max'].default_value = 0.35; L.new(wr.outputs[0], rr.inputs['Value'])
    L.new(rr.outputs[0], bs.inputs['Roughness'])
    nm = N.new('ShaderNodeNormalMap'); L.new(mn.outputs['Result'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
    bs.inputs['Specular IOR Level'].default_value = 0.3
    return m
