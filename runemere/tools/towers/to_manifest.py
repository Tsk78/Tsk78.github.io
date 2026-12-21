"""Write chronicle.json and beacon.json (the world's manifest format, see
runemere/README.md) from the towers' own manifests. The models are authored in
plan orientation, so yaw cancels the slot's facing: -(facing + 90) degrees."""
import json, os
mdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'models')
for src, dst, facing in (('chronicle_tower', 'chronicle', 235), ('beacon_keep', 'beacon', 180)):
    d = json.load(open(os.path.join(mdir, src + '.json')))
    a = d['anchors']
    box = lambda b: {'type': 'box', 'center': [round((b['min'][i] + b['max'][i]) / 2, 3) for i in range(3)], 'size': [round(b['max'][i] - b['min'][i], 3) for i in range(3)]}
    names = a.get('lightNames', [])
    lights = [{'id': names[i] if i < len(names) else f'light{i}', 'pos': l[:3], 'color': l[3], 'range': 24 if i == 0 else 8,
               'intensity': round(6 * l[4], 2), 'role': 'lantern' if i == 0 else 'fill'} for i, l in enumerate(a.get('lights', []))]
    extra = {k: v for k, v in a.items() if k not in ('interact', 'lights', 'lightNames')}
    out = {'id': dst, 'name': d['name'], 'file': os.path.basename(d['file']), 'version': 1, 'source': 'tools/towers',
           'scale': d.get('scale', 1), 'yaw': round(-(facing + 90) % 360, 2), 'offset': [0, 0, 0], 'snap': 'table',
           'footprint': {'w': d['footprint'][0], 'd': d['footprint'][1]} if isinstance(d['footprint'], list) else d['footprint'],
           'colliders': [box(b) for b in d['colliders']], 'walk': [],
           'anchors': {'interact': [{'id': 'door', 'pos': a['interact'], 'radius': 14, 'label': d['name']}], 'light': lights, 'camera': [], 'guide': []}, 'extra': extra,
           'nodes': d.get('nodes'), 'glyph': {'cell': 0.035, 'density': 0.7, 'emissive': 3, 'raw': [], 'skip': False}, 'tris': d['tris']}
    json.dump(out, open(os.path.join(mdir, dst + '.json'), 'w'), indent=2)
    print('wrote', dst, out['yaw'])
