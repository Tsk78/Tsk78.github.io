"""Write hearthstead.json and koibridge.json (the world's manifest format, see
runemere/README.md) from the kit's own manifests (renamed *_src.json).
World yaw = slot facing + 90 + manifest yaw, so manifest yaw = wanted - (facing + 90)."""
import json, os
mdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'models')
SLOTS = {'hearthstead': (300, 4), 'koibridge': (242, 4)}
for src, dst in (('hearthstead_src', 'hearthstead'), ('koi_bridge_src', 'koibridge')):
    d = json.load(open(os.path.join(mdir, src + '.json')))
    facing, table_z = SLOTS[dst]
    a = d['anchors']
    box = lambda b: {'type': 'box', 'center': [round((b['min'][i] + b['max'][i]) / 2, 3) for i in range(3)], 'size': [round(b['max'][i] - b['min'][i], 3) for i in range(3)]}
    lights = [{'id': f'light{i}', 'pos': l[:3], 'color': l[3], 'range': 14, 'intensity': l[4], 'role': 'lantern', 'note': l[5] if len(l) > 5 else ''}
              for i, l in enumerate(a.get('lights', []))]
    cams = []
    if 'camera_K4' in a: cams.append({'id': 'K4', 'pos': a['camera_K4'], 'target': a['camera_K4_target'], 'fov': 40})
    guide = [{'id': 'seat', 'pos': a['folio_seat']}] if 'folio_seat' in a else []
    extra = {k: v for k, v in a.items() if k not in ('interact', 'lights', 'camera_K4', 'camera_K4_target', 'folio_seat')}
    fp = d['footprint']
    out = {'id': dst, 'name': d['name'], 'file': os.path.basename(d['file']), 'version': 1, 'source': 'tools/kit',
           'scale': d.get('scale', 1), 'yaw': round((d.get('yaw', 0) - (facing + 90)) % 360, 2),
           'offset': [0, round(d['origin'][2] - table_z, 3), 0], 'snap': 'table',
           'footprint': {'w': fp[0], 'd': fp[1]} if isinstance(fp, list) else fp,
           'colliders': [box(b) for b in d['colliders']], 'walk': [],
           'anchors': {'interact': [{'id': 'main', 'pos': a['interact'], 'radius': 10, 'label': d['name']}], 'light': lights, 'camera': cams, 'guide': guide},
           'extra': extra, 'nodes': d.get('nodes'), 'glyph': {'cell': 0.035, 'density': 0.7, 'emissive': 3, 'raw': [], 'skip': False}, 'tris': d['tris']}
    json.dump(out, open(os.path.join(mdir, dst + '.json'), 'w'), indent=2)
    print('wrote', dst, 'yaw', out['yaw'], 'offset', out['offset'])
