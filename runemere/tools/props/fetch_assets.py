# Download the Poly Haven CC0 sources the props use (1k), into <dest>.
# python3 fetch_assets.py <dest>
import json, os, sys, urllib.request
UA = {'User-Agent': 'Mozilla/5.0 (asset-fetch)'}
def urlopen(u): return urllib.request.urlopen(urllib.request.Request(u, headers=UA))
dest = os.path.abspath(sys.argv[1]); os.makedirs(dest, exist_ok=True)
TEX = {'weathered_planks': 'planks', 'pine_bark': 'bark', 'rusty_metal_02': 'iron',
       'thatch_roof_angled': 'thatch', 'rock_face': 'rock_face', 'lichen_rock': 'lichen_rock',
       'brown_planks_05': 'planks2'}
MOD = ['wine_barrel_01', 'wooden_crate_01', 'rock_moss_set_01', 'rock_moss_set_02',
       'stone_fire_pit', 'wooden_lantern_01', 'wooden_bucket_01']
def get(url, path):
    if os.path.exists(path): return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(urlopen(url).read()); print('got', path)
def files(i):
    return json.load(urlopen('https://api.polyhaven.com/files/' + i))
for i, d in TEX.items():
    f = files(i)
    for k, out in (('Diffuse', 'Diffuse.jpg'), ('nor_gl', 'nor_gl.jpg'), ('Rough', 'Rough.jpg'), ('AO', 'AO.jpg')):
        if k in f: get(f[k]['1k']['jpg']['url'], os.path.join(dest, d, out))
for i in MOD:
    try: f = files(i)
    except Exception as e: print('no', i, e); continue
    g = f['gltf']['1k']['gltf']
    get(g['url'], os.path.join(dest, i, i + '_1k.gltf'))
    for rel, v in g['include'].items(): get(v['url'], os.path.join(dest, i, rel))
# the dusk HDRI used by render_sheet.py (2k)
f = files('aarfontein_dusk')
get(f['hdri']['2k']['hdr']['url'], os.path.join(dest, 'dusk.hdr'))
