"""Convert guild_row.json (per-hall, interim format) into guildrow.json, the
world's manifest format (runemere/README.md). Coordinates become row-local:
the row node sits at the slot origin (the crescent centre), unrotated."""
import json, math, os, sys
here = os.path.dirname(os.path.abspath(__file__))
mdir = os.path.join(here, '..', '..', 'models')
src = json.load(open(os.path.join(mdir, 'guild_row.json')))
ro = src['row_origin_three']
# the halls were built under the projects' first ids (still the sign textures'
# names in build.py); the world knows them by content.json's slugs
SLUG = {'mvp': 'wifi-fall-detection', '4fingers': 'mandai-wilddex'}
for h in src['halls']:
    if h.get('project') in SLUG: h['project'] = SLUG[h['project']]

def xf(h, p):
    c, s = math.cos(h['yaw']), math.sin(h['yaw'])
    x, y, z = p
    o = h['origin_three']
    return [round(x * c + z * s + o[0] - ro[0], 3), round(y + o[1] - ro[1], 3), round(-x * s + z * c + o[2] - ro[2], 3)]

cols, inter, lights, cams = [], [], [], []
# the row's own trigger first: the world uses the first interact anchor as the stop trigger
inter.append({'id': 'row', 'pos': [175 - 178, 0, -(262 - 230)], 'radius': 20, 'label': 'Guild Row'})
for h in src['halls']:
    yd = math.degrees(h['yaw'])
    for b in h['colliders']:
        mn, mx = b['min'], b['max']
        cen = [(mn[i] + mx[i]) / 2 for i in range(3)]
        cols.append({'type': 'box', 'center': xf(h, cen), 'size': [round(mx[i] - mn[i], 3) for i in range(3)], 'yaw': round(yd, 2), 'hall': h['plot']})
    a = h['anchors']
    inter.append({'id': h['plot'], 'project': h.get('project'), 'pos': xf(h, a['interact']), 'radius': 3.5, 'label': h.get('project') or 'To let', 'node': h['node']})
    for l in a.get('lights', []):
        lights.append({'id': h['plot'] + '_door', 'pos': xf(h, l[:3]), 'color': l[3], 'range': 10, 'intensity': 6 * l[4], 'role': 'lantern', 'hall': h['plot']})
    if 'camera' in a:
        cams.append({'id': h['plot'], 'pos': xf(h, a['camera']), 'target': xf(h, a['camera_target']), 'fov': 37})
out = {
    'id': 'guildrow', 'name': 'Guild Row', 'file': 'guild_row.glb', 'file_mobile': 'guild_row.mobile.glb', 'version': 1,
    'source': 'eight workshop halls from a shared kit, one 2K atlas (see tools/guild_row)',
    'scale': 1, 'yaw': 0, 'offset': [0, 0, 0], 'snap': 'table',
    'footprint': {'w': 80, 'd': 80}, 'colliders': cols, 'walk': [],
    'anchors': {'interact': inter, 'light': lights, 'camera': cams, 'guide': []},
    'glyph': {'cell': 0.035, 'density': 0.7, 'emissive': 3, 'raw': [], 'skip': False},
    'halls': [{k: h[k] for k in ('plot', 'project', 'theme', 'node', 'body', 'moving_parts')} for h in src['halls']],
    'tris': src['tris_halls'] + src['tris_street_bunting'],
}
json.dump(out, open(os.path.join(mdir, 'guildrow.json'), 'w'), indent=2)
print('wrote guildrow.json', len(cols), 'colliders', len(inter), 'interact')
