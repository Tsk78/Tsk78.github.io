# Write a landmark manifest (runemere/models/<id>.json) from the build's
# .meta.json and the bake's _bake.json.
# python manifest.py tower|keep <meta.json> <bake.json> <out.json>
# All positions are in the glb's own space: glTF Y up, metres, origin at the
# centre of the base at ground level, +X east and -Z north when yaw is 0.
import sys, json
kind, meta_p, bake_p, out = sys.argv[1:5]
meta = json.load(open(meta_p)); bake = json.load(open(bake_p))

def gl(p):                       # Blender Z up -> glTF Y up
    return [round(p[0], 3), round(p[2], 3), round(-p[1], 3)]
def gl_box(b):
    (x0, y0, z0), (x1, y1, z1) = b
    return {'min': [round(x0, 3), round(z0, 3), round(-y1, 3)], 'max': [round(x1, 3), round(z1, 3), round(-y0, 3)]}
def add(p, n, k):
    return [p[i] + n[i] * k for i in range(3)]

AMBER, BLOOM, GOLD = '#ff9a3c', '#ffb050', '#f2b23a'
if kind == 'tower':
    win = meta['windows']
    lights = [gl(meta['gallery_lamp']) + [AMBER, 1.0]]
    names = ['gallery_lamp']
    for w in win:
        lights.append(gl(add(w['centre'], w['normal'], 0.6)) + [BLOOM, 0.3]); names.append('window_%d' % w['index'])
    lights.append(gl(add(meta['quill'], [0, 0, 1], 0.25)) + [GOLD, 0.25]); names.append('quill')
    m = {
        'name': 'Chronicle Tower', 'id': 'chronicle_tower', 'stop': 'D', 'section': 'chronicle',
        'file': 'models/chronicle_tower.glb',
        'origin': [330, 291, 13], 'scale': 1, 'yaw': 0,
        'yawNote': 'authored in plan orientation (+X east, glTF -Z north): door faces SW toward Koi Bridge, gallery faces WNW toward Silverstair Falls',
        'footprint': [9.3, 9.3], 'height': meta['height'],
        'colliders': [gl_box(b) for b in meta['colliders']],
        'anchors': {
            'interact': gl(meta['door']),
            'lights': lights, 'lightNames': names,
            'windows': [{'node': 'window_%d' % w['index'], 'entry': w['index'], 'centre': gl(w['centre']), 'normal': gl([w['normal'][0], w['normal'][1], w['normal'][2]]),
                         'width': round(w['width'], 2), 'height': round(w['height'], 2)} for w in win],
            'gallery': gl(meta['gallery']), 'quill': gl(meta['quill']),
            'cameraHelix': {'centre': [0, 0, 0], 'radius': 14, 'yFrom': 4.0, 'yTo': 29.0, 'note': 'plan 4.5: scroll drives camera height past each window'},
        },
        'nodes': {
            'chronicle_tower': 'body: pale stone, slate, oak, iron (one baked atlas)',
            'window_0..window_7': 'lancet panes, emissive leaded glass; window_0 = oldest entry (lowest), window_7 = newest (top). Clone the material per pane to brighten one at a time.',
            'gallery_lamp': 'emissive lantern core on the gallery (hearth-amber, the landmark light)',
            'quill': 'the self-writing quill over the open book: animate (bob, nib traces small arcs)',
        },
        'glyph': {'cell': 0.25, 'density': 0.7, 'material': 'dressed stone', 'testCell': 0.03},
        'tris': bake['total_tris'], 'trisBudget': 11000, 'bodyTris': bake['body_tris'],
        'textures': {'baseColor': bake['tex'], 'normal': bake['tex'], 'occlusion': bake['tex'] // 2, 'glass': [256, 640]},
        'bytes': bake['glb_bytes'],
    }
else:
    lights = [gl(meta['beacon']) + [AMBER, 1.0]]
    names = ['beacon']
    for i, w in enumerate(meta['windows']):
        lights.append(gl(add(w['centre'], w['normal'], 0.6)) + [BLOOM, 0.25]); names.append('keep_window_%d' % i)
    lights.append(gl(meta['rookery_window']) + [BLOOM, 0.2]); names.append('rookery_window')
    m = {
        'name': 'Beacon Keep', 'id': 'beacon_keep', 'stop': 'F', 'section': 'contact',
        'file': 'models/beacon_keep.glb',
        'origin': [428, 124, 33], 'scale': 1, 'yaw': 0,
        'yawNote': 'authored in plan orientation (+X east, glTF -Z north): banners and door on the west face toward the Mere, rookery east, stair turret NE',
        'footprint': [17.0, 13.0], 'height': round(meta['height'], 2),
        'colliders': [gl_box(b) for b in meta['colliders']],
        'anchors': {
            'interact': gl(meta['door']),
            'lights': lights, 'lightNames': names,
            'beacon': gl(meta['beacon']),
            'banners': [{'node': b['name'], 'top': gl(b['top']), 'width': b['width'], 'length': b['length']} for b in meta['banners']],
            'ravenPerches': [gl(p) for p in meta['perches'] + meta['nests']] + [gl([p[0], p[1], p[2] + 0.02]) for p in meta['merlons'][::2]],
            'stairBottom': gl(meta['stair_bottom']), 'stairTop': gl(meta['stair_top']),
        },
        'nodes': {
            'beacon_keep': 'body: keep stone, slate, oak, planks, iron (one baked atlas)',
            'beacon_coals': 'emissive ember bed in the brazier: ember red (#5a1a10, low) until lit, then hearth-amber',
            'beacon_flame': 'three crossed flame cards (alpha blend, emissive): hide until the beacon is lit, or replace with a particle fire',
            'banner_S / banner_K': 'heraldic banners (red field, blackletter initial in bone, rune-gold border), double sided; sway them in wind',
            'keep_window_*': 'lit lancet panes of the watch room',
            'rookery_window': 'lit window in the rookery',
        },
        'glyph': {'cell': 0.25, 'density': 0.7, 'material': 'dressed stone', 'testCell': 0.03},
        'tris': bake['total_tris'], 'trisBudget': 10000, 'bodyTris': bake['body_tris'],
        'ravens': {'count': 24, 'trisEach': 120, 'note': 'instanced at runtime (not in this glb); perches in anchors.ravenPerches'},
        'textures': {'baseColor': bake['tex'], 'normal': bake['tex'], 'occlusion': bake['tex'] // 2, 'heraldry': [1024, 1920], 'glass': [256, 640], 'flame': [256, 512]},
        'bytes': bake['glb_bytes'],
    }
json.dump(m, open(out, 'w'), indent=1)
print('wrote', out, m['tris'], 'tris', m['bytes'] // 1024, 'KB')
