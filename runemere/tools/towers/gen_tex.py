# Small generated textures for the tall landmarks.
# python gen_tex.py <assets dir>
#   heraldry.jpg  two banners side by side (S | K): heraldic-red field, the
#                 initial in blackletter in bone, rune-gold border, woven cloth
#   glass.png     a lancet light of leaded amber quarries (diamond lattice)
#   flame.png     a flame card (RGBA) for the beacon fire
import sys, os, random, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
out = sys.argv[1]
FONT = os.path.join(out, 'font', 'UnifrakturMaguntia-Book.ttf')
RED = (200, 38, 44); BONE = (233, 227, 214); GOLD = (242, 178, 58)
rnd = random.Random(3)

def noise_img(w, h, scale, seed):
    r = random.Random(seed)
    small = Image.new('L', (max(2, w // scale), max(2, h // scale)))
    small.putdata([r.randint(0, 255) for _ in range(small.size[0] * small.size[1])])
    return small.resize((w, h), Image.BICUBIC)

def banner(letter, W=512, H=1920):
    im = Image.new('RGB', (W, H), RED)
    d = ImageDraw.Draw(im)
    b = int(W * 0.07)
    # gold border band and an inner bone hairline
    d.rectangle([b * 0.35, b * 0.35, W - b * 0.35, H - b * 0.35], outline=GOLD, width=int(b * 0.55))
    d.rectangle([b * 1.15, b * 1.15, W - b * 1.15, H - b * 1.15], outline=BONE, width=max(2, int(b * 0.12)))
    # the swallowtail cut: the bottom 12% is shaped by the mesh, keep the border following it
    f = ImageFont.truetype(FONT, int(W * 0.9))
    bb = d.textbbox((0, 0), letter, font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    d.text(((W - tw) / 2 - bb[0], H * 0.36 - th / 2 - bb[1]), letter, font=f, fill=BONE)
    # a small gold rune-star above and a lozenge chain below
    cx = W / 2
    for k in range(5):
        y = H * 0.62 + k * W * 0.14
        s = W * 0.05
        d.polygon([(cx, y - s), (cx + s * 0.7, y), (cx, y + s), (cx - s * 0.7, y)], fill=GOLD)
    y = H * 0.1; s = W * 0.06
    for a in range(4):
        t = a * math.pi / 4
        d.line([(cx - s * math.cos(t), y - s * math.sin(t)), (cx + s * math.cos(t), y + s * math.sin(t))], fill=GOLD, width=6)
    # woven cloth: fine warp/weft lines and blotchy fading
    weave = Image.new('L', (W, H), 128); wd = ImageDraw.Draw(weave)
    for x in range(0, W, 3): wd.line([(x, 0), (x, H)], fill=110)
    for y in range(0, H, 3): wd.line([(0, y), (W, y)], fill=150)
    blot = noise_img(W, H, 40, ord(letter))
    im = Image.composite(im, Image.blend(im, Image.new('RGB', (W, H), (60, 20, 18)), 0.35), blot.point(lambda v: 255 if v > 50 else int(150 + v * 2)))
    im = ImageChops.multiply(im, Image.merge('RGB', [weave.point(lambda v: 200 + v // 4)] * 3))
    return im

hr = Image.new('RGB', (1024, 1920))
hr.paste(banner('S'), (0, 0)); hr.paste(banner('K'), (512, 0))
hr.save(os.path.join(out, 'heraldry.jpg'), quality=88)

# leaded glass: amber diamond quarries of varied warmth, dark lead cames
import numpy as np
W, H = 256, 640
y, x = np.mgrid[0:H, 0:W].astype(np.float64)
s = 40.0
u = (x + y * 0.62) / s; v = (x - y * 0.62) / s
cu, cv = np.floor(u), np.floor(v)
h = np.modf(np.sin(cu * 12.9898 + cv * 78.233) * 43758.5453)[0] * 0.5 + 0.5
k = 0.55 + 0.45 * h
lead = np.minimum(np.minimum(u - cu, 1 - (u - cu)), np.minimum(v - cv, 1 - (v - cv))) * s
m = np.clip((lead - 1.6) / 1.4, 0, 1)
# a lamp behind the glass: brighter low centre
gl = np.exp(-(((x - W / 2) / (W * 0.45)) ** 2 + ((y - H * 0.62) / (H * 0.4)) ** 2))
k = k * (0.45 + 0.55 * gl)
rgb = np.stack([255 * k, 165 * k * (0.9 + 0.15 * h), 70 * k * (0.5 + 0.6 * (1 - h))], -1) * m[..., None]
Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(os.path.join(out, 'glass.png'))

# flame card
W, H = 256, 512
fl = Image.new('RGBA', (W, H), (0, 0, 0, 0))
a = Image.new('L', (W, H), 0); ad = ImageDraw.Draw(a)
for k in range(140):
    y = H - rnd.uniform(0, 1) ** 0.7 * H * 0.95
    t = (H - y) / H
    x = W / 2 + rnd.gauss(0, W * 0.16 * (1 - t) ** 0.6)
    r = W * 0.2 * (1 - t) ** 1.2 + 6
    ad.ellipse([x - r, y - r * 1.6, x + r, y + r * 1.6], fill=int(255 * (1 - t * 0.6)))
a = a.filter(ImageFilter.GaussianBlur(10))
col = Image.new('RGB', (W, H))
cp = col.load(); ap = a.load()
for y in range(H):
    for x in range(W):
        v = ap[x, y] / 255
        cp[x, y] = (255, int(80 + 175 * v ** 1.5), int(20 + 200 * v ** 4))
fl = Image.merge('RGBA', (*col.split(), a))
fl.save(os.path.join(out, 'flame.png'))
print('ok')
