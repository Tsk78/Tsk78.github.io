# Download the CC0 Poly Haven sources the Waystone build uses into ./assets
# (or $WAYSTONE_ASSETS). Plain Python 3, no dependencies. About 60 MB.
#   python3 tools/waystone/fetch_assets.py
import json, os, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.environ.get('WAYSTONE_ASSETS', os.path.join(HERE, 'assets'))
API = 'https://api.polyhaven.com/files/'

# texture sets: Poly Haven map name -> file name build.py expects
TEXTURES = {'rock_face': 'rock_face', 'lichen_rock': 'lichen_rock', 'rocky_trail': 'rocky_trail'}
MAPS = {'Diffuse': 'Diffuse.jpg', 'Rough': 'Rough.jpg', 'nor_gl': 'nor_gl.jpg'}
HDRI = 'aarfontein_dusk'                                  # -> dusk.hdr
LANTERN = 'Lantern_01'                                    # -> lantern/Lantern_01_1k.gltf (+ bin, textures)
SCANS = ['grass_medium_01', 'fern_02', 'nettle_plant', 'rock_moss_set_01']   # -> scans/<id>/<id>_1k.gltf

UA = {'User-Agent': 'waystone-fetch/1.0'}   # the API refuses urllib's default agent

def files(asset):
    with urllib.request.urlopen(urllib.request.Request(API + asset, headers=UA)) as r: return json.load(r)

def get(url, path):
    if os.path.exists(path): return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    print('  ', url)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(path + '.part', 'wb') as f:
        while True:
            b = r.read(1 << 20)
            if not b: break
            f.write(b)
    os.replace(path + '.part', path)

def gltf(asset, folder, res='1k'):
    g = files(asset)['gltf'][res]['gltf']
    get(g['url'], os.path.join(folder, os.path.basename(g['url'])))
    for rel, inc in g.get('include', {}).items(): get(inc['url'], os.path.join(folder, rel))

def main():
    print('assets ->', A)
    for asset, folder in TEXTURES.items():
        print(asset); f = files(asset)
        for k, name in MAPS.items(): get(f[k]['2k']['jpg']['url'], os.path.join(A, folder, name))
    print(HDRI); get(files(HDRI)['hdri']['2k']['hdr']['url'], os.path.join(A, 'dusk.hdr'))
    print(LANTERN); gltf(LANTERN, os.path.join(A, 'lantern'))
    if '--no-scans' not in sys.argv:
        for s in SCANS: print(s); gltf(s, os.path.join(A, 'scans', s))
    print('done')

if __name__ == '__main__':
    main()
