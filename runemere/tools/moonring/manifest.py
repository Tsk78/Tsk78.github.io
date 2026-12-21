# Write the runemere/models/<name>.json manifests (contract: runemere/README.md §2).
#   bpyenv/bin/python manifest.py <moonring|isle|inkhold> <high.blend> <bake_dir> <models_dir>
# Opens the high-detail build (for object transforms and ray casts onto the
# real surfaces) and reads <bake_dir>/<out>_bake.json written by bake.py.
# All positions are model space: metres, Y up. The models are built aligned to
# the plan (local -Z = north, +X = east); the manifest yaw cancels the slot's
# registry facing so they land the way they were designed.
import bpy, sys, os, json, math
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
KIND, BLEND, BAKE, MODELS = argv[:4]
HERE = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(BLEND))
sc = bpy.context.scene; dg = bpy.context.evaluated_depsgraph_get()

def g(v):            # Blender (x, y, z) -> glTF (x, z, -y), rounded
    return [round(v[0], 3), round(v[2], 3), round(-v[1], 3)]
def r3(v): return [round(x, 3) for x in v]
def cast(o, d, names=None):
    o = Vector(o); d = Vector(d).normalized()
    for _ in range(6):
        hit, loc, n, i, ob, m = sc.ray_cast(dg, o, d)
        if not hit: return None
        if names is None or ob.name in names: return loc
        o = loc + d * 0.01
    return None
def box_from_bbox(bb, name, pad=0.0, ymin=None):
    lo = Vector(g(bb[0])); hi = Vector(g(bb[1]))
    mn = Vector([min(lo[k], hi[k]) for k in range(3)]); mx = Vector([max(lo[k], hi[k]) for k in range(3)])
    if ymin is not None: mn.y = max(mn.y, ymin)
    return {'type': 'box', 'id': name, 'center': r3((mn + mx) / 2), 'size': r3([mx[k] - mn[k] + 2 * pad for k in range(3)])}
def cam(name, fov_lens=None):
    c = bpy.data.objects[name]; f = c.matrix_world.to_3x3() @ Vector((0, 0, -1))
    lens = c.data.lens; fov = math.degrees(2 * math.atan(10.125 / lens))   # vertical fov for a 16:9 frame
    return {'id': name.replace('cam_', ''), 'pos': g(c.location), 'target': g(c.location + f * 20), 'fov': round(fov, 1)}
def write(name, m, alias=None):
    os.makedirs(MODELS, exist_ok=True)
    for n in [name] + ([alias] if alias else []):
        p = os.path.join(MODELS, n + '.json')
        json.dump(m, open(p, 'w'), indent=2, ensure_ascii=False); print('wrote', p)

RUNE = {'f': 'ᚠ', 'u': 'ᚢ', 'th': 'ᚦ', 'a': 'ᚨ', 'r': 'ᚱ', 'k': 'ᚲ', 'g': 'ᚷ', 'w': 'ᚹ', 'h': 'ᚺ', 'n': 'ᚾ', 'i': 'ᛁ', 'j': 'ᛃ',
        'p': 'ᛈ', 'z': 'ᛉ', 's': 'ᛊ', 't': 'ᛏ', 'b': 'ᛒ', 'e': 'ᛖ', 'm': 'ᛗ', 'l': 'ᛚ', 'o': 'ᛟ', 'd': 'ᛞ'}
EMISSIVE_SPLIT = ('The emissive map holds two kinds of strokes, told apart by colour: teal (idle night glow: skill names, '
                  'rune bands, altar ring) and gold (each stone\'s own rune, for hover/click). To drive them separately, '
                  'replace <emissivemap_fragment> in onBeforeCompile with: vec3 eM = texture2D(emissiveMap, vEmissiveMapUv).rgb; '
                  'float gold = clamp((eM.r - eM.b) / max(eM.r, 1e-3) * 1.4, 0.0, 1.0); '
                  'totalEmissiveRadiance *= eM * mix(uIdle, uHover, gold);  (uIdle ~1-2 at night, ~0.15 by day; uHover 0 -> 4 on hover). '
                  'Clone the material per stone node to light one stone at a time.')

if KIND == 'moonring':
    B = json.load(open(os.path.join(BAKE, 'moonring_bake.json')))
    cfg = json.load(open(os.path.join(HERE, 'skills.json')))
    stones = []; cols = []; inter = [{'id': 'moonring', 'pos': [0, 0, 0], 'radius': 17, 'label': 'The Moonring'}]
    for i, s in enumerate(cfg['stones']):
        o = bpy.data.objects['stone_%d_hi' % i] if 'stone_%d_hi' % i in bpy.data.objects else bpy.data.objects['stone_%d' % i]
        w, d, h = s['size']; M = o.matrix_world
        hb = min(0.62, w * 0.5); zr = h - 0.35 - hb / 2
        inward = (M.to_3x3() @ Vector((0, -1, 0))).normalized()
        start = M @ Vector((0, -d / 2 - 1.0, zr)); hit = cast(start, -inward, {o.name}) or (M @ Vector((0, -d / 2, zr)))
        name_mid = M @ Vector((0, -d / 2, max(0.7, (zr - hb / 2 - 0.3) / 2 + 0.3)))
        flat = Vector((inward.x, inward.y, 0)).normalized()
        foot = Vector((o.location.x, o.location.y, o.location.z + 0.1)) + flat * (d / 2 + 1.5)   # on the ground in front of the face
        a = math.radians(s['angle'])
        notch = Vector((math.cos(a) * 0.62, math.sin(a) * 0.62, bpy.data.objects.get('altar_hi', bpy.data.objects.get('altar')).location.z + 0.8))
        nb = B['nodes'].get('stone_%d' % i)
        stones.append({'index': i, 'node': 'stone_%d' % i, 'group': s['group'], 'rune': RUNE[s['rune']], 'runeLatin': s['rune'], 'carved': s['carve'],
                       'angle': s['angle'], 'size': s['size'], 'base': g(o.location), 'top': g((M @ Vector((0, 0, h))) ),
                       'runePos': g(hit), 'namePos': g(name_mid), 'facing': g(flat), 'lightLineTo': g(notch), 'tris': nb['tris'] if nb else None})
        if nb: cols.append(box_from_bbox(nb['bbox_blender'], 'stone_%d' % i, ymin=-0.2))
        inter.append({'id': 'stone_%d' % i, 'pos': g(foot), 'radius': 2.2, 'label': s['group'], 'node': 'stone_%d' % i, 'group': i})
    nb = B['nodes']['altar']; cols.append(box_from_bbox(nb['bbox_blender'], 'altar', ymin=-0.2))
    alt = bpy.data.objects.get('altar_hi', bpy.data.objects.get('altar'))
    m = {
        'id': 'moonring', 'name': 'The Moonring', 'file': 'moonring.glb', 'version': 1,
        'source': 'baked from a 0.84M-tri sculpt; 10 nodes (stone_0-8, altar) share one material: colour, normal, AO and emission (2048 px)',
        'scale': 1, 'yaw': -20, 'offset': [0, 0, 0], 'snap': 'table',
        'space': 'model space, metres, Y up; built plan-aligned (local -Z = north, +X = east). yaw -20 cancels the slot facing 290 (+90) so stone angles match the plan.',
        'footprint': {'w': 34, 'd': 34},
        'colliders': cols, 'walk': [],
        'anchors': {
            'interact': inter,
            'light': [{'id': 'altar', 'pos': g(alt.location + Vector((0, 0, 1.8))), 'color': '#ff9a3c', 'range': 22, 'intensity': 6, 'role': 'ember'}],
            'camera': [cam('cam_k6'), cam('cam_hero'), cam('cam_stone'), cam('cam_altar')],
            'guide': [{'id': 'altar_side', 'pos': g(alt.location + Vector((1.9, -1.1, 0.0)))}],
        },
        'glyph': {'cell': 0.035, 'density': 0.7, 'emissive': 2.0, 'raw': [], 'skip': False},
        'tris': B['tris'],
        'stones': stones,
        'altar': {'node': 'altar', 'top': g(alt.location + Vector((0, 0, 0.8))), 'size': [3.0, 0.8, 1.5], 'ringRadius': 0.62},
        'ground': 'stones are sunk 0.45 m below a dome y = -0.0035 r^2 (about -0.7 m at the ring). Each stone is its own node with its origin at its base, so it can be dropped onto the terrain: node.position.y += terrainHeight(base) - worldY(base).',
        'emissiveSplit': EMISSIVE_SPLIT,
        'night': 'At night set uIdle ~1.5 so the names, bands and altar ring glow teal and bloom; gold runes stay dark until hovered (uHover 4) or all are lit after the panel is read.',
    }
    write('moonring', m)

elif KIND == 'isle':
    B = json.load(open(os.path.join(BAKE, 'drowned_bell_isle_bake.json')))
    rocks = {'rocks_hi', 'rocks', 'blocks', 'blocks_hi', 'tower', 'tower_hi'}
    tw = bpy.data.objects.get('tower_hi', bpy.data.objects.get('tower'))
    bell = bpy.data.objects.get('bell_hi', bpy.data.objects.get('bell'))
    TM = tw.matrix_world
    piv = Vector(bell['pivot'])
    def ground(x, y):
        p = cast((x, y, 40), (0, 0, -1), {'rocks_hi', 'rocks', 'blocks', 'blocks_hi'}); return p
    land = ground(-8.4, -0.9) or Vector((-8.4, -0.9, 0.3))
    west_open = TM @ Vector((-1.95 - 1.6, 0, 0)); wg = ground(west_open.x, west_open.y) or Vector((west_open.x, west_open.y, 1.5))
    plateau = [ground(x, y) for x in (-5, -3.5, -2, -0.5) for y in (-2.5, -1, 0.5, 2)]
    plateau = [p for p in plateau if p is not None]
    ptop = sorted(p.z for p in plateau)[len(plateau) // 2] if plateau else 1.5
    head = (TM.to_3x3() @ Vector((1, 0, 0))).normalized()    # the headstock axis: the bell swings about it
    tower_yaw = math.degrees(TM.to_euler().z)
    m = {
        'id': 'bellisle', 'name': 'Isle of the Drowned Bell', 'file': 'drowned_bell_isle.glb', 'version': 1,
        'source': 'baked from a sculpted islet and tower; nodes: isle (rocks, tower, timbers, fallen blocks; one 2048 px material) and bell (its own 512 px material, origin at the headstock so it can swing)',
        'scale': 1, 'yaw': -90, 'offset': [0, -2, 0], 'snap': 'table',
        'space': 'model space, metres, Y up, plan-aligned (local -Z = north). The origin is at the lake surface (water y 0): offset -2 puts it on the slot ground z 2 (islet top). yaw -90 cancels the slot facing 0 (+90). The ferry lands on the west (-X) side.',
        'footprint': {'w': 18, 'd': 14},
        'colliders': [{'type': 'box', 'id': 'tower', 'center': g(TM @ Vector((0, 0, 0.6))), 'size': [4.0, 9.2, 4.0], 'yaw': round(tower_yaw, 1)}],
        'walk': [{'type': 'box', 'id': 'landing', 'center': g(land - Vector((0, 0, 0.5))), 'size': [2.6, 1.0, 2.4]},
                 {'type': 'box', 'id': 'plateau', 'center': g(Vector((-2.8, -0.2, ptop - 0.5))), 'size': [6.0, 1.0, 5.0]}],
        'anchors': {
            'interact': [{'id': 'bell', 'pos': g(wg), 'radius': 4.5, 'label': 'The Drowned Bell', 'node': 'bell'},
                         {'id': 'landing', 'pos': g(land), 'radius': 3, 'label': 'Ferry landing'}],
            'light': [{'id': 'bell', 'pos': g(piv - Vector((0, 0, 0.8))), 'color': '#5fe0d0', 'range': 14, 'intensity': 4, 'role': 'ember'}],
            'camera': [cam('cam_hero'), cam('cam_bell'), cam('cam_top')],
            'guide': [{'id': 'landing', 'pos': g(land + Vector((0.6, 0.6, 0)))}],
        },
        'glyph': {'cell': 0.035, 'density': 0.7, 'emissive': 2.0, 'raw': [], 'skip': False},
        'tris': B['tris'],
        'bell': {'node': 'bell', 'pivot': g(piv), 'swingAxis': g(head), 'mouthDiameter': 1.2, 'height': 1.24,
                 'note': 'Ring: swing the bell node about swingAxis through its origin (about +/-25 deg, damped over ~4 s). Its emissive map is a teal rune band round the waist: emissiveIntensity 0 at rest, pulse to ~4 on a ring.'},
        'landing': {'pos': g(land), 'facing': [-1, 0, 0], 'note': 'the ferry from the Hearth jetty (west) noses in here, by the post'},
        'water': {'y': 0, 'note': 'model y 0 is the lake surface; rocks continue to y -2.6. The tower shaft is open to the lake inside.'},
    }
    write('drowned_bell_isle', m, alias='bellisle')

elif KIND == 'inkhold':
    B = json.load(open(os.path.join(BAKE, 'inkhold_ruin_bake.json')))
    m = {
        'id': 'inkhold', 'name': 'Inkhold Ruin', 'file': 'inkhold_ruin.glb', 'version': 1,
        'source': 'a clean low-poly silhouette (one node, flat-shaded) with colour, normal and AO baked from a weathered remesh (1024 px). inkhold_ruin_card.glb is a 2-triangle impostor of the same ruin (alpha card) for the far tier.',
        'scale': 1, 'yaw': 0, 'offset': [0, 0, 0], 'snap': 'table',
        'space': 'model space, metres, Y up; the front (the valley side) faces +Z, as the slot facing 270 expects. The origin is the ruin base on the ridge; a rough rock skirt reaches 6 m below and 1-2 m above it to sit into the ridge.',
        'footprint': {'w': 56, 'd': 18},
        'colliders': [], 'walk': [],
        'anchors': {'interact': [], 'light': [], 'camera': [cam('cam_hero'), cam('cam_front')], 'guide': []},
        'glyph': {'cell': 0.08, 'density': 0.7, 'emissive': 0, 'raw': [], 'skip': False},
        'tris': B['tris'],
        'visitable': False,
        'impostor': {'file': 'inkhold_ruin_card.glb', 'tris': 2, 'note': 'alpha-tested card, 64 x 32 m, front view, origin at the ruin base; use it instead of the mesh on the low tier or past ~250 m.'},
        'silhouette': 'west round tower (15 m), curtain wall with a breach and a gate arch the sky shows through, thin gate turret (17.5 m), the hollow keep (22.5 m) with lancet windows, a lost wall, a gable fragment and the east stub.',
    }
    write('inkhold_ruin', m, alias='inkhold')
