# Shared helpers for the Runemere tall landmarks (Chronicle Tower, Beacon Keep).
#
# Every piece is authored twice from the same generator: a clean low-poly game
# mesh (collection LOW) and a dense source (collection HIGH) that is voxel
# remeshed, given world-scale texture UVs ('tex', metres) by an analytic
# projection, displaced by its Poly Haven height map plus weathering noise, and
# shaded with PBR materials. bake.py bakes HIGH onto the joined LOW.
# Pieces that must stay separate glTF nodes (lit windows, beacon fire, banners,
# quill) live in NODES with their own materials and are shared by both.
import bpy, bmesh, math, random, os
import numpy as np
from mathutils import Vector, Matrix, noise

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.environ.get('R3_ASSETS', os.path.join(HERE, 'assets'))   # see fetch_assets.py
Q = 'draft'
VOX = 1.0        # voxel multiplier (draft 2.0)

def setup(quality):
    global Q, VOX
    Q = quality; VOX = {'draft': 2.0, 'final': float(os.environ.get('R3_VOX', 1.0))}[quality]   # R3_VOX: coarser finals if memory is short
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for c in ('LOW', 'HIGH', 'NODES', 'ENV'): coll(c)

def coll(name):
    c = bpy.data.collections.get(name)
    if not c:
        c = bpy.data.collections.new(name); bpy.context.scene.collection.children.link(c)
    return c

def link(o, cname):
    for c in list(o.users_collection): c.objects.unlink(o)
    coll(cname).objects.link(o)
    return o

def new_obj(name, me, cname):
    o = bpy.data.objects.new(name, me); coll(cname).objects.link(o); return o

def apply_all(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def smooth(o, on=True):
    o.data.polygons.foreach_set('use_smooth', [on] * len(o.data.polygons))
    return o

def bm_to(name, bm, cname, mat=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = new_obj(name, me, cname)
    if mat: o.data.materials.append(mat)
    return o

# ------------------------------------------------------------------ generators
def lathe(name, prof, seg, cname, cap_bottom=True, cap_top=True, a0=0.0, centre=(0, 0)):
    """Surface of revolution about Z through `centre` from a (r, z) profile
    listed bottom to top. Caps close r>0 ends with an n-gon."""
    bm = bmesh.new()
    rings = []
    for r, z in prof:
        ring = []
        for i in range(seg):
            a = a0 + 2 * math.pi * i / seg
            ring.append(bm.verts.new((centre[0] + r * math.cos(a), centre[1] + r * math.sin(a), z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        A_, B_ = rings[k], rings[k + 1]
        for i in range(seg):
            j = (i + 1) % seg
            if prof[k][0] < 1e-6:
                bm.faces.new((A_[i], B_[j], B_[i]))
            elif prof[k + 1][0] < 1e-6:
                bm.faces.new((A_[i], A_[j], B_[i]))
            else:
                bm.faces.new((A_[i], A_[j], B_[j], B_[i]))
    if cap_bottom and prof[0][0] > 1e-6: bm.faces.new(list(reversed(rings[0])))
    if cap_top and prof[-1][0] > 1e-6: bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to(name, bm, cname)

def box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), cname='LOW', mat=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    M = Matrix.Translation(loc) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    return bm_to(name, bm, cname, mat)

def prism(name, pts, depth, M, cname, mat=None):
    """Extrude a closed 2D outline (x, z in a local frame; y is depth from 0
    to `depth`) and place it with matrix M."""
    bm = bmesh.new()
    f = [bm.verts.new((x, 0, z)) for x, z in pts]
    b = [bm.verts.new((x, depth, z)) for x, z in pts]
    n = len(pts)
    bm.faces.new(f); bm.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((f[i], f[j], b[j], b[i]))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to(name, bm, cname, mat)

def ring_frame(name, outer, inner, y0, y1, M, cname, mat=None):
    """A frame between two closed outlines with the same point count (front at
    y1, back at y0), e.g. a lancet surround. Local x right, y out, z up."""
    bm = bmesh.new(); n = len(outer)
    of = [bm.verts.new((x, y1, z)) for x, z in outer]; ifr = [bm.verts.new((x, y1, z)) for x, z in inner]
    ob = [bm.verts.new((x, y0, z)) for x, z in outer]; ib = [bm.verts.new((x, y0, z)) for x, z in inner]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((of[i], of[j], ifr[j], ifr[i]))
        bm.faces.new((ob[j], ob[i], ib[i], ib[j]))
        bm.faces.new((ifr[i], ifr[j], ib[j], ib[i]))
        bm.faces.new((ob[i], ob[j], of[j], of[i]))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to(name, bm, cname, mat)

def flat(name, pts, M, cname, mat=None, uv=None):
    """One flat n-gon (x, z local, y = 0) triangulated as a fan, with UVs
    mapped from its bounding box (or `uv` per point)."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, 0, z)) for x, z in pts]
    f = bm.faces.new(vs)
    f.normal_update()
    if f.normal.y < 0: f.normal_flip()          # face local +y (outward)
    bmesh.ops.triangulate(bm, faces=[f])
    xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
    lay = bm.loops.layers.uv.new('UVMap')
    for face in bm.faces:
        for l in face.loops:
            x, _, z = l.vert.co
            l[lay].uv = ((x - min(xs)) / (max(xs) - min(xs)), (z - min(zs)) / (max(zs) - min(zs)))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    if M.determinant() < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    o = bm_to(name, bm, cname, mat)
    return o

def xform(o, M):
    """Transform mesh data; a mirroring matrix flips the faces back out."""
    o.data.transform(M)
    if M.determinant() < 0: o.data.flip_normals()
    o.data.update()
    return o

def lancet(w, hs, n=6, off=0.0):
    """Outline of an equilateral pointed arch, width w, springing at hs, bottom
    at z = 0, counter-clockwise from bottom left; `off` grows it outward."""
    W = w + 2 * off; r = W
    pts = [(-W / 2, -off), (W / 2, -off), (W / 2, hs)]
    for i in range(1, n + 1):             # right half: centre on the left springer
        a = math.radians(0 + 60 * i / n)
        pts.append((-W / 2 + r * math.cos(a), hs + r * math.sin(a)))
    for i in range(n - 1, 0, -1):         # left half: mirror (apex already added)
        x, z = pts[3 + i - 1]
        pts.append((-x, z))
    pts.append((-W / 2, hs))
    return pts

def round_arch(w, hs, n=8, off=0.0):
    W = w + 2 * off; r = W / 2
    pts = [(-W / 2, -off), (W / 2, -off)]
    for i in range(n + 1):
        a = math.pi * i / n
        pts.append((r * math.cos(a), hs + r * math.sin(a)))
    return pts

def frame_at(theta, radius, z):
    """Matrix placing a local frame (x tangent, y radial out, z up) on a
    cylinder of `radius` at angle theta, height z."""
    out = Vector((math.cos(theta), math.sin(theta), 0)); tan = Vector((-math.sin(theta), math.cos(theta), 0))
    M = Matrix.Identity(4)
    M.col[0][:3] = tan; M.col[1][:3] = out; M.col[2][:3] = (0, 0, 1)
    M.col[3][:3] = out * radius + Vector((0, 0, z))
    return M

def wall_frame(normal_axis, sign, plane_pos, u, z):
    """Frame on a flat wall of a box: normal along +-X or +-Y."""
    n = Vector((sign, 0, 0)) if normal_axis == 'x' else Vector((0, sign, 0))
    t = Vector((0, 0, 1)).cross(n)          # x right when facing the wall from outside
    M = Matrix.Identity(4)
    M.col[0][:3] = t; M.col[1][:3] = n; M.col[2][:3] = (0, 0, 1)
    M.col[3][:3] = n * plane_pos + t * u + Vector((0, 0, z))
    return M

def iron_bar(name, pts, r, sides, cname, mat=None):
    bpy.ops.object.select_all(action='DESELECT')
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts): sp.points[i].co = (*p, 1)
    cu.bevel_depth = r; cu.bevel_resolution = max(0, sides // 4 - 1); cu.fill_mode = 'FULL'; cu.use_fill_caps = True
    o = bpy.data.objects.new(name, cu); coll(cname).objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    if mat: o.data.materials.clear(); o.data.materials.append(mat)
    o.select_set(False)
    return o

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); o = bpy.context.object; o.name = name
    return o

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

# ------------------------------------------------------------------ high-poly
def numpy_mesh(me):
    nV = len(me.vertices); nP = len(me.polygons); nL = len(me.loops)
    co = np.empty(nV * 3, np.float64); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    vi = np.empty(nL, np.int64); me.loops.foreach_get('vertex_index', vi)
    ls = np.empty(nP, np.int64); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(nP, np.int64); me.polygons.foreach_get('loop_total', lt)
    fn = np.empty(nP * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
    order = np.argsort(ls)
    pid = np.repeat(order, lt[order])   # loops are contiguous per polygon
    return co, vi, ls, lt, fn, pid

def project_uv(o, mode, **kw):
    """World-scale texture UVs (metres) in a layer 'tex'.
    mode 'cyl': u = angle * rref about kw['centre'], v = z; caps planar.
    mode 'box': per face, the dominant normal axis is dropped; walls keep v = z
                (or the long axis kw['grain'] for timber), tops use x, y.
    mode 'cone': u = angle * radius, v = distance down the slope from the apex."""
    me = o.data; me.update()
    co, vi, ls, lt, fn, pid = numpy_mesh(me)
    P = co[vi]; N = fn[pid]
    cx, cy = kw.get('centre', (0.0, 0.0))
    uv = np.zeros((len(vi), 2))
    if mode in ('cyl', 'cone'):
        dx = P[:, 0] - cx; dy = P[:, 1] - cy
        th = np.arctan2(dy, dx)
        # unwrap across the seam per face
        order = np.argsort(ls)
        mx = np.maximum.reduceat(th, ls[order]); mn = np.minimum.reduceat(th, ls[order])
        span = np.empty(len(ls)); span[order] = mx - mn
        wrap = span[pid] > math.pi
        th = np.where(wrap & (th < 0), th + 2 * math.pi, th)
        if mode == 'cyl':
            uv[:, 0] = th * kw.get('rref', 4.0); uv[:, 1] = P[:, 2]
        else:
            r = np.hypot(dx, dy); apex = kw['apex']
            uv[:, 0] = th * np.maximum(r, 0.3); uv[:, 1] = -np.hypot(r, apex - P[:, 2])
        cap = np.abs(N[:, 2]) > (0.8 if mode == 'cyl' else 0.98)
        uv[cap, 0] = P[cap, 0]; uv[cap, 1] = P[cap, 1]
    else:
        g = kw.get('grain')
        ax = np.argmax(np.abs(N), axis=1)
        sgn = np.sign(N[np.arange(len(N)), ax])
        # walls facing +-X: u = -y*sign, v = z ; facing +-Y: u = x*sign, v = z ; tops: x, y
        uv[:, 0] = np.where(ax == 0, -P[:, 1] * sgn, np.where(ax == 1, P[:, 0] * sgn, P[:, 0]))
        uv[:, 1] = np.where(ax == 2, P[:, 1], P[:, 2])
        if g is not None:
            # timber: grain (texture v) along the piece's long axis
            gi = 'xyz'.index(g)
            idx = np.arange(len(N))
            side = ax != gi
            uax = 3 - ax - gi
            uv[side, 1] = P[idx[side], gi]
            uv[side, 0] = P[idx[side], uax[side]]
    lay = me.uv_layers.get('tex') or me.uv_layers.new(name='tex')
    lay.data.foreach_set('uv', uv.astype(np.float32).ravel())
    return uv, vi

IMG_CACHE = {}
def height_map(path):
    if path in IMG_CACHE: return IMG_CACHE[path]
    im = bpy.data.images.load(path, check_existing=True)
    w, h = im.size
    px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px)
    a = px.reshape(h, w, 4)[:, :, 0].copy()
    # box blur (~1.5% of the tile) so the voxel mesh gets the stone shapes,
    # not aliased joints; the fine joints come back through the normal map
    k = max(1, w // 64)
    for ax in (0, 1):
        c = np.cumsum(np.concatenate([a.take(range(-k, 0), axis=ax), a, a.take(range(k), axis=ax)], axis=ax), axis=ax)
        a = (c.take(range(2 * k, c.shape[ax]), axis=ax) - c.take(range(0, c.shape[ax] - 2 * k), axis=ax)) / (2 * k)
    IMG_CACHE[path] = a
    return a

def sample(a, u, v):
    h, w = a.shape
    x = np.mod(u, 1.0) * (w - 1); y = np.mod(v, 1.0) * (h - 1)
    return a[y.astype(np.int64), x.astype(np.int64)]

def displace(o, uv, vi, disp_path=None, tile=2.0, amp=0.02, noise_amp=0.02, seed=0, mask=None, grain=1.0):
    """Push vertices along their normals by the texture height (sampled at the
    'tex' UVs) plus broad undulation and fine pitting noise."""
    me = o.data; me.update()
    nV = len(me.vertices)
    co = np.empty(nV * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    nr = np.empty(nV * 3); me.vertices.foreach_get('normal', nr); nr = nr.reshape(-1, 3)
    d = np.zeros(nV)
    if disp_path:
        hl = sample(height_map(disp_path), uv[:, 0] / tile, uv[:, 1] / tile)
        acc = np.zeros(nV); cnt = np.zeros(nV)
        np.add.at(acc, vi, hl); np.add.at(cnt, vi, 1)
        d += (acc / np.maximum(cnt, 1) - 0.5) * amp
    if noise_amp:
        r = random.Random(seed); off = Vector((r.uniform(-99, 99), r.uniform(-99, 99), r.uniform(-99, 99)))
        fr = noise.fractal; nn = noise.noise
        for i in range(nV):
            q = Vector(co[i]) + off
            d[i] += fr(q * 0.6, 0.8, 2.0, 3) * noise_amp + nn(q * 9.0) * noise_amp * 0.15 * grain
    if mask is not None: d *= mask(co)
    co += nr * d[:, None]
    me.vertices.foreach_set('co', co.ravel()); me.update()

def high(low_or_src, name, mat, mode, voxel=0.05, disp=None, tile=2.0, amp=0.02, noise_amp=0.015, seed=0, remesh=True, keep_src=False, bevel=0.0, **kw):
    """Make the HIGH twin of a piece: copy, voxel remesh, project 'tex' UVs,
    displace, smooth shade, assign the material."""
    src = low_or_src
    o = src.copy(); o.data = src.data.copy(); o.name = name
    coll('HIGH').objects.link(o)
    for c in list(o.users_collection):
        if c.name != 'HIGH': c.objects.unlink(o)
    if remesh:
        rm = o.modifiers.new('rem', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel * VOX; rm.adaptivity = 0
        apply_all(o)
    elif bevel:
        b = o.modifiers.new('bev', 'BEVEL'); b.width = bevel; b.segments = 2; b.limit_method = 'ANGLE'
        apply_all(o)
    uv, vi = project_uv(o, mode, **kw)
    if disp or noise_amp:
        displace(o, uv, vi, disp, tile, amp, noise_amp, seed)
    smooth(o)
    o.data.materials.clear(); o.data.materials.append(mat)
    if not keep_src and src.name.startswith('src_'):
        bpy.data.objects.remove(src)
    return o

# ------------------------------------------------------------------ materials
def _img(N, path, color=True):
    n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path, check_existing=True)
    if not color: n.image.colorspace_settings.name = 'Non-Color'
    return n

def pbr(name, folder, tile, tint=(1, 1, 1), sat=1.0, val=1.0, rough_add=0.0, metallic=0.0, bump=1.0, grime=0.0, moss=0.0, streak=0.0, macro=0.0):
    """PBR material sampled from the 'tex' UVs (metres / tile)."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    uvn = N.new('ShaderNodeUVMap'); uvn.uv_map = 'tex'
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / tile, 1 / tile, 1)
    L.new(uvn.outputs['UV'], mp.inputs['Vector'])
    p = os.path.join(A, folder)
    d = _img(N, os.path.join(p, 'Diffuse.jpg')); r = _img(N, os.path.join(p, 'Rough.jpg'), False); n = _img(N, os.path.join(p, 'nor_gl.jpg'), False)
    for x in (d, r, n): L.new(mp.outputs['Vector'], x.inputs['Vector'])
    hs = N.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = sat; hs.inputs['Value'].default_value = val
    L.new(d.outputs['Color'], hs.inputs['Color'])
    tn = N.new('ShaderNodeMix'); tn.data_type = 'RGBA'; tn.blend_type = 'MULTIPLY'; tn.inputs['Factor'].default_value = 1
    tn.inputs['B'].default_value = (*tint, 1)
    L.new(hs.outputs['Color'], tn.inputs['A'])
    col = tn.outputs['Result']
    tc = N.new('ShaderNodeTexCoord')
    if macro > 0:
        # broad patches: some courses warmer, some darker, as replaced stones weather differently
        nzm = N.new('ShaderNodeTexNoise'); nzm.inputs['Scale'].default_value = 0.35; nzm.inputs['Detail'].default_value = 3
        L.new(tc.outputs['Object'], nzm.inputs['Vector'])
        cr = N.new('ShaderNodeValToRGB'); L.new(nzm.outputs['Fac'], cr.inputs['Fac'])
        cr.color_ramp.elements[0].position = 0.3; cr.color_ramp.elements[0].color = (1 - macro, 1 - macro * 1.05, 1 - macro * 1.15, 1)
        cr.color_ramp.elements[1].position = 0.7; cr.color_ramp.elements[1].color = (1.0, 0.98, 0.94, 1)
        mmc = N.new('ShaderNodeMix'); mmc.data_type = 'RGBA'; mmc.blend_type = 'MULTIPLY'; mmc.inputs['Factor'].default_value = 1
        L.new(col, mmc.inputs['A']); L.new(cr.outputs['Color'], mmc.inputs['B']); col = mmc.outputs['Result']
    if streak > 0:
        # rain streaks: noise stretched vertically, darkening in bands
        mp2 = N.new('ShaderNodeMapping'); mp2.inputs['Scale'].default_value = (1.2, 1.2, 0.07)
        L.new(tc.outputs['Object'], mp2.inputs['Vector'])
        nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.0; nz.inputs['Detail'].default_value = 6
        L.new(mp2.outputs['Vector'], nz.inputs['Vector'])
        rr = N.new('ShaderNodeMapRange'); rr.inputs['From Min'].default_value = 0.45; rr.inputs['From Max'].default_value = 0.75
        rr.inputs['To Min'].default_value = 0.0; rr.inputs['To Max'].default_value = streak
        L.new(nz.outputs['Fac'], rr.inputs['Value'])
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
        mx.inputs['B'].default_value = (0.45, 0.45, 0.42, 1)
        L.new(rr.outputs['Result'], mx.inputs['Factor']); L.new(col, mx.inputs['A']); col = mx.outputs['Result']
    if moss > 0:
        # green-grey growth near the ground and on upward faces
        sep = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sep.inputs['Vector'])
        hz = N.new('ShaderNodeMapRange'); hz.inputs['From Min'].default_value = 2.2; hz.inputs['From Max'].default_value = 0.0
        L.new(sep.outputs['Z'], hz.inputs['Value'])
        geo = N.new('ShaderNodeNewGeometry'); sn = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sn.inputs['Vector'])
        up = N.new('ShaderNodeMapRange'); up.inputs['From Min'].default_value = 0.7; up.inputs['From Max'].default_value = 1.0; up.inputs['To Max'].default_value = 0.6
        L.new(sn.outputs['Z'], up.inputs['Value'])
        mxm = N.new('ShaderNodeMath'); mxm.operation = 'MAXIMUM'; L.new(hz.outputs['Result'], mxm.inputs[0]); L.new(up.outputs['Result'], mxm.inputs[1])
        nz2 = N.new('ShaderNodeTexNoise'); nz2.inputs['Scale'].default_value = 2.5; nz2.inputs['Detail'].default_value = 8
        L.new(tc.outputs['Object'], nz2.inputs['Vector'])
        ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz2.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = 0.9; L.new(mxm.outputs[0], ad.inputs[2])
        rp = N.new('ShaderNodeMapRange'); rp.inputs['From Min'].default_value = 0.85; rp.inputs['From Max'].default_value = 1.2
        rp.inputs['To Max'].default_value = moss
        L.new(ad.outputs[0], rp.inputs['Value'])
        mm = N.new('ShaderNodeMix'); mm.data_type = 'RGBA'
        mm.inputs['B'].default_value = (0.07, 0.1, 0.05, 1)
        L.new(rp.outputs['Result'], mm.inputs['Factor']); L.new(col, mm.inputs['A']); col = mm.outputs['Result']
    if grime > 0:
        # cavity dirt from pointiness
        geo2 = N.new('ShaderNodeNewGeometry'); cr = N.new('ShaderNodeValToRGB')
        g0 = 1.0 - grime
        cr.color_ramp.elements[0].position = 0.45; cr.color_ramp.elements[0].color = (g0, g0, g0 * 0.95, 1)
        cr.color_ramp.elements[1].position = 0.53; cr.color_ramp.elements[1].color = (1.05, 1.05, 1.04, 1)
        L.new(geo2.outputs['Pointiness'], cr.inputs['Fac'])
        mg = N.new('ShaderNodeMix'); mg.data_type = 'RGBA'; mg.blend_type = 'MULTIPLY'; mg.inputs['Factor'].default_value = 1
        L.new(col, mg.inputs['A']); L.new(cr.outputs['Color'], mg.inputs['B']); col = mg.outputs['Result']
    L.new(col, bs.inputs['Base Color'])
    if rough_add:
        ra = N.new('ShaderNodeMath'); ra.operation = 'ADD'; ra.use_clamp = True; ra.inputs[1].default_value = rough_add
        L.new(r.outputs['Color'], ra.inputs[0]); L.new(ra.outputs[0], bs.inputs['Roughness'])
    else:
        L.new(r.outputs['Color'], bs.inputs['Roughness'])
    nm = N.new('ShaderNodeNormalMap'); nm.uv_map = 'tex'; nm.inputs['Strength'].default_value = bump
    L.new(n.outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
    bs.inputs['Metallic'].default_value = metallic
    return m

def emissive(name, color, strength, tex=None, alpha=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links; bs = N['Principled BSDF']
    bs.inputs['Base Color'].default_value = (0.02, 0.015, 0.01, 1)
    bs.inputs['Emission Color'].default_value = (*color, 1); bs.inputs['Emission Strength'].default_value = strength
    bs.inputs['Roughness'].default_value = 0.4
    if tex:
        t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(tex, check_existing=True)
        mul = N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
        L.new(t.outputs['Color'], mul.inputs['A']); mul.inputs['B'].default_value = (*color, 1)
        L.new(mul.outputs['Result'], bs.inputs['Emission Color'])
        if alpha:
            L.new(t.outputs['Alpha'], bs.inputs['Alpha'])
            if hasattr(m, 'surface_render_method'): m.surface_render_method = 'BLENDED'
    return m

def simple(name, color, rough=0.8, metallic=0.0, tex=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*color, 1); bs.inputs['Roughness'].default_value = rough; bs.inputs['Metallic'].default_value = metallic
    if tex:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(tex, check_existing=True)
        m.node_tree.links.new(t.outputs['Color'], bs.inputs['Base Color'])
    return m

# ------------------------------------------------------------------ scene
def world(hdr, strength=0.5, rot=200):
    sc = bpy.context.scene
    w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True
    env = w.node_tree.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(hdr)
    mpw = w.node_tree.nodes.new('ShaderNodeMapping'); tcw = w.node_tree.nodes.new('ShaderNodeTexCoord')
    mpw.inputs['Rotation'].default_value = (0, 0, math.radians(rot))
    w.node_tree.links.new(tcw.outputs['Generated'], mpw.inputs['Vector']); w.node_tree.links.new(mpw.outputs['Vector'], env.inputs['Vector'])
    w.node_tree.links.new(env.outputs['Color'], w.node_tree.nodes['Background'].inputs['Color'])
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = strength

def light(name, kind, energy, color, loc, rot=(0, 0, 0), size=0.1, cname='ENV'):
    l = bpy.data.lights.new(name, kind); l.energy = energy; l.color = color
    if kind == 'SUN': l.angle = math.radians(size)
    else: l.shadow_soft_size = size
    o = bpy.data.objects.new(name, l); coll(cname).objects.link(o)
    o.location = loc; o.rotation_euler = rot
    return o

def cam(name, loc, look, lens):
    c = bpy.data.cameras.new(name); c.lens = lens; c.clip_end = 2000
    o = bpy.data.objects.new(name, c); coll('ENV').objects.link(o)
    o.location = loc
    d = Vector(look) - Vector(loc); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o

def render_setup(W=1600, H=900, spp=48):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = spp; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.render.resolution_x = W; sc.render.resolution_y = H

def load_glb(path, hide=True):
    # <name>.glb, or fetch_assets.py's <name>/<name>_1k.gltf; optional (hero dressing only)
    if not os.path.exists(path):
        d, n = os.path.split(os.path.splitext(path)[0])
        path = os.path.join(d, n, n + '_1k.gltf')
    if not os.path.exists(path): print('missing', path, '- skipped'); return []
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.selected_objects if o.type == 'MESH']
    for o in objs:
        link(o, 'ENV'); o.hide_render = hide; o.hide_viewport = hide
    for o in bpy.context.selected_objects:
        if o.type != 'MESH': bpy.data.objects.remove(o)
    return objs

def place_copy(src, loc, rotz, k):
    o = src.copy(); coll('ENV').objects.link(o)
    o.hide_render = False; o.hide_viewport = False; o.parent = None
    o.location = loc; o.rotation_euler = (0, 0, rotz); o.scale = (k, k, k)
    return o

def to_gl(p):
    """Blender Z-up point to glTF Y-up."""
    return [round(p[0], 3), round(p[2], 3), round(-p[1], 3)]

def bbox_of(prefixes, cname='LOW'):
    """World-space AABB [min, max] over objects whose names start with any prefix."""
    mn = [1e9] * 3; mx = [-1e9] * 3
    for o in coll(cname).objects:
        if o.type != 'MESH' or not o.name.startswith(tuple(prefixes)): continue
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            for i in range(3): mn[i] = min(mn[i], w[i]); mx[i] = max(mx[i], w[i])
    return [[round(x, 3) for x in mn], [round(x, 3) for x in mx]]
