# Download the CC0 sources the tall-landmark builds use (Poly Haven) and the
# OFL blackletter font, then generate the small textures.
# python fetch_assets.py [assets dir]   (default: assets/ next to this file)
import json, os, sys, subprocess, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__))
A = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'assets')
os.makedirs(A, exist_ok=True)
def get(url, path):
    if os.path.exists(path): return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    print('get', url); urllib.request.urlretrieve(url, path)
def files(asset):
    with urllib.request.urlopen('https://api.polyhaven.com/files/' + asset) as r: return json.load(r)
# textures: name -> maps (2k jpg)
TEX = {'white_sandstone_blocks_02': 'Diffuse nor_gl Rough Displacement', 'castle_wall_varriation': 'Diffuse nor_gl Rough Displacement',
       'roof_slates_02': 'Diffuse nor_gl Rough Displacement', 'roof_slates_03': 'Diffuse nor_gl Rough Displacement',
       'weathered_planks': 'Diffuse nor_gl Rough', 'medieval_wood': 'Diffuse nor_gl Rough', 'rust_coarse_01': 'Diffuse nor_gl Rough',
       'rock_face': 'Diffuse nor_gl', 'rocky_trail': 'Diffuse nor_gl'}
for t, maps in TEX.items():
    f = files(t)
    for k in maps.split():
        get(f[k]['2k']['jpg']['url'], os.path.join(A, t, k + '.jpg'))
get(files('aarfontein_dusk')['hdri']['2k']['hdr']['url'], os.path.join(A, 'dusk.hdr'))
# optional ground cover for the hero renders (glTF + textures)
for m in ('grass_medium_01', 'fern_02', 'rock_moss_set_01', 'boulder_01'):
    g = files(m)['gltf']['1k']['gltf']
    get(g['url'], os.path.join(A, 'scans', m, m + '_1k.gltf'))
    for rel, inc in g.get('include', {}).items():
        get(inc['url'], os.path.join(A, 'scans', m, rel))
fnt = 'https://raw.githubusercontent.com/google/fonts/main/ofl/unifrakturmaguntia/'
get(fnt + 'UnifrakturMaguntia-Book.ttf', os.path.join(A, 'font', 'UnifrakturMaguntia-Book.ttf'))
get(fnt + 'OFL.txt', os.path.join(A, 'font', 'OFL.txt'))
subprocess.check_call([sys.executable, os.path.join(HERE, 'gen_tex.py'), A])
