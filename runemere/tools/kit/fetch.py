# fetch Poly Haven CC0 texture sets: python fetch.py outdir id[:res] ...
import json, os, sys, urllib.request
op = urllib.request.build_opener(); op.addheaders = [('User-Agent', 'asset-fetch/1.0')]; urllib.request.install_opener(op)
out = sys.argv[1]
for a in sys.argv[2:]:
    aid, res = (a.split(':') + ['2k'])[:2]
    d = os.path.join(out, aid); os.makedirs(d, exist_ok=True)
    j = json.load(urllib.request.urlopen('https://api.polyhaven.com/files/' + aid))
    for key, name in (('Diffuse', 'Diffuse'), ('nor_gl', 'nor_gl'), ('Rough', 'Rough'), ('AO', 'AO'), ('Displacement', 'Displacement'), ('arm', 'arm')):
        if key not in j or res not in j[key] or 'jpg' not in j[key][res]: continue
        p = os.path.join(d, name + '.jpg')
        if os.path.exists(p): continue
        urllib.request.urlretrieve(j[key][res]['jpg']['url'].replace('cdn.polyhaven.com', 'dl.polyhaven.org'), p)
        print(aid, name, os.path.getsize(p) // 1024, 'KB')
