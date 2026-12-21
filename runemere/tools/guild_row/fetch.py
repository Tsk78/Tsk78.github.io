# fetch Poly Haven texture sets (1k jpg diffuse/rough/nor_gl/disp) into ./<id>/
import json, sys, os, urllib.request
op = urllib.request.build_opener(); op.addheaders = [('User-Agent', 'asset-fetch/1.0')]; urllib.request.install_opener(op)
out = sys.argv[1]; ids = sys.argv[2:]
for i in ids:
    os.makedirs(os.path.join(out, i), exist_ok=True)
    f = json.load(urllib.request.urlopen('https://api.polyhaven.com/files/' + i))
    for key, name in (('Diffuse', 'Diffuse'), ('Rough', 'Rough'), ('nor_gl', 'nor_gl'), ('Displacement', 'Displacement'), ('AO', 'AO')):
        if key not in f: continue
        res = '2k' if '2k' in f[key] else '1k'
        url = f[key][res]['jpg']['url'] if 'jpg' in f[key][res] else f[key][res]['png']['url']
        dst = os.path.join(out, i, name + '.jpg')
        if not os.path.exists(dst): urllib.request.urlretrieve(url, dst)
    print(i, sorted(os.listdir(os.path.join(out, i))))
