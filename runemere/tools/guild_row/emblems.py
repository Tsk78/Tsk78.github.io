# Guild Row painted/carved artwork, drawn as greyscale masks (white = paint/cut).
# Run: python emblems.py <outdir>
# Writes, per project, sign_<id>.png (1200 x 800, the hanging board's face:
# a double border plus the emblem) and the shop dressing: clock face, map sheet,
# printed sheets, woven cloth, the To-let board and the guild seal ring.
import sys, os, math, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else 'tex'
os.makedirs(OUT, exist_ok=True)
SERIF = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'

def font(px):
    try: return ImageFont.truetype(SERIF, px)
    except OSError: return ImageFont.load_default()

def board(draw_emblem, name, W=1200, H=800):
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    d.rounded_rectangle([34, 34, W - 34, H - 34], 30, outline=255, width=16)
    d.rounded_rectangle([70, 70, W - 70, H - 70], 18, outline=255, width=6)
    draw_emblem(d, W / 2, H / 2 + 6)
    im.filter(ImageFilter.GaussianBlur(2.2)).save(os.path.join(OUT, name))

def keycap(d, cx, cy):            # Keyglance: a keycap with a K and a home-row bump
    s = 250
    d.rounded_rectangle([cx - s, cy - s * 0.92, cx + s, cy + s * 0.92], 60, outline=255, width=24)
    d.rounded_rectangle([cx - s * 0.72, cy - s * 0.78, cx + s * 0.72, cy + s * 0.55], 40, outline=255, width=14)
    d.text((cx, cy - 40), 'K', fill=255, font=font(300), anchor='mm')
    d.line([cx - 50, cy + s * 0.70, cx + 50, cy + s * 0.70], fill=255, width=22)

def wifi(d, cx, cy):              # Wi-Fi fall detection: signal arcs over a pulse line
    for i, r in enumerate((90, 175, 260)):
        d.arc([cx - r, cy + 60 - r, cx + r, cy + 60 + r], 225, 315, fill=255, width=34)
    d.ellipse([cx - 34, cy + 26, cx + 34, cy + 94], fill=255)
    pts = [(cx - 330, cy + 200), (cx - 110, cy + 200), (cx - 60, cy + 140), (cx, cy + 270), (cx + 60, cy + 170), (cx + 100, cy + 200), (cx + 330, cy + 200)]
    d.line(pts, fill=255, width=20, joint='curve')

def paw(d, cx, cy):               # Mandai WildDex: a paw print
    d.ellipse([cx - 150, cy - 10, cx + 150, cy + 230], fill=255)
    d.ellipse([cx - 70, cy + 210, cx + 70, cy + 260], fill=255)
    for (x, y, rx, ry) in ((-200, -80, 62, 85), (-80, -200, 62, 88), (80, -200, 62, 88), (200, -80, 62, 85)):
        d.ellipse([cx + x - rx, cy + y - ry, cx + x + rx, cy + y + ry], fill=255)

def plane(d, cx, cy):             # TELEBOT: a paper plane with its message trail
    P = lambda x, y: (cx + x, cy + y)
    d.polygon([P(280, -200), P(-300, 20), P(-90, 80)], fill=255)
    d.polygon([P(280, -200), P(-60, 110), P(0, 250)], fill=255)
    d.line([P(280, -200), P(-90, 80), P(-40, 210)], fill=0, width=14)
    for i in range(6):
        x = -330 + i * 52; y = 250 - i * 6
        d.line([P(x, y), P(x + 26, y - 4)], fill=255, width=12)

def sun(d, cx, cy):               # MyLifeOS: a day rising over the horizon, a tick in it
    d.line([cx - 330, cy + 150, cx + 330, cy + 150], fill=255, width=20)
    d.pieslice([cx - 170, cy - 20, cx + 170, cy + 320], 180, 360, fill=255)
    for a in range(200, 341, 20):
        r = math.radians(a)
        d.line([cx + math.cos(r) * 215, cy + 150 + math.sin(r) * 215, cx + math.cos(r) * 300, cy + 150 + math.sin(r) * 300], fill=255, width=20)
    d.line([(cx - 70, cy + 70), (cx - 15, cy + 125), (cx + 85, cy + 10)], fill=0, width=30)

for fn, nm in ((keycap, 'keyglance'), (wifi, 'mvp'), (paw, '4fingers'), (plane, 'telebot'), (sun, 'mylifeos')):
    board(fn, 'sign_%s.png' % nm)
board(lambda d, cx, cy: None, 'sign_blank.png')

# the To-let board: painted letters, slightly uneven
im = Image.new('L', (1200, 500), 0); d = ImageDraw.Draw(im)
d.rectangle([24, 24, 1176, 476], outline=255, width=14)
x = 140
for ch in 'TO LET':
    d.text((x, 250 + random.Random(ord(ch)).randint(-10, 10)), ch, fill=255, font=font(230), anchor='lm')
    x += 170 if ch != ' ' else 90
im.filter(ImageFilter.GaussianBlur(1.6)).save(os.path.join(OUT, 'tolet.png'))

# clock face (TELEBOT, clockmaker's gable): chapter ring, numerals, minute ticks
S = 1024; im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im); c = S / 2
d.ellipse([20, 20, S - 20, S - 20], outline=255, width=26)
d.ellipse([150, 150, S - 150, S - 150], outline=255, width=8)
ROM = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
for i in range(60):
    a = math.radians(i * 6 - 90); r0 = 455 if i % 5 else 420
    d.line([c + math.cos(a) * r0, c + math.sin(a) * r0, c + math.cos(a) * 475, c + math.sin(a) * 475], fill=255, width=10 if i % 5 else 18)
for i, t in enumerate(ROM):
    a = math.radians(i * 30 - 90)
    d.text((c + math.cos(a) * 300, c + math.sin(a) * 300), t, fill=255, font=font(78), anchor='mm')
d.ellipse([c - 40, c - 40, c + 40, c + 40], outline=255, width=10)
im.filter(ImageFilter.GaussianBlur(1.4)).save(os.path.join(OUT, 'clock.png'))

# cartographer's map: coastlines, a dotted route, a compass rose
rnd = random.Random(5)
W, H = 1400, 1000; im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
d.rectangle([20, 20, W - 20, H - 20], outline=255, width=10)
for k in range(4):
    cx, cy, R = rnd.uniform(200, 1200), rnd.uniform(200, 800), rnd.uniform(120, 260)
    pts = []
    for i in range(80):
        a = i / 80 * 6.283
        r = R * (1 + 0.25 * math.sin(a * 3 + k) + 0.12 * math.sin(a * 7 + k * 2) + rnd.uniform(-0.04, 0.04))
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r * 0.8))
    d.line(pts + [pts[0]], fill=255, width=7)
    for j in range(1, 3):
        d.line([(cx + (x - cx) * (1 + 0.12 * j), cy + (y - cy) * (1 + 0.12 * j)) for x, y in pts[::2]], fill=150, width=3)
x, y = 150, 850
for i in range(40):
    nx, ny = x + rnd.uniform(15, 40), y - rnd.uniform(-10, 25)
    if i % 2 == 0: d.line([x, y, nx, ny], fill=255, width=6)
    x, y = nx, ny
d.text((x, y), 'X', fill=255, font=font(70), anchor='mm')
cx, cy = 1180, 200
for a in range(0, 360, 45):
    r = math.radians(a); L = 120 if a % 90 == 0 else 70
    d.polygon([(cx + math.cos(r) * L, cy + math.sin(r) * L), (cx + math.cos(r + 0.25) * 22, cy + math.sin(r + 0.25) * 22), (cx + math.cos(r - 0.25) * 22, cy + math.sin(r - 0.25) * 22)], fill=255)
d.ellipse([cx - 80, cy - 80, cx + 80, cy + 80], outline=255, width=5)
im.filter(ImageFilter.GaussianBlur(1.2)).save(os.path.join(OUT, 'map.png'))

# printer's sheets: a page of type set in two columns with a heading
W, H = 600, 840; im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
d.rectangle([60, 60, W - 60, 150], fill=255)
for col in (0, 1):
    x0 = 60 + col * 250
    y = 190
    while y < H - 80:
        w = rnd.uniform(150, 220) if rnd.random() > 0.15 else rnd.uniform(60, 120)
        d.rectangle([x0, y, x0 + w, y + 12], fill=255); y += 26
im.filter(ImageFilter.GaussianBlur(1.0)).save(os.path.join(OUT, 'page.png'))

# woven cloth: diamond twill bands (red / bone in the material)
W = H = 512; im = Image.new('L', (W, H), 0); px = im.load()
for y in range(H):
    for x in range(W):
        band = (y // 64) % 2
        dx = abs((x % 64) - 32) + abs((y % 64) - 32)
        v = 255 if (band and 10 < dx < 22) or (not band and ((x + y) // 8) % 2) else 0
        px[x, y] = v
im.save(os.path.join(OUT, 'cloth.png'))

# guild seal over the door: a ring with a star (the role is lettered by the site)
S = 512; im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im); c = S / 2
d.ellipse([16, 16, S - 16, S - 16], outline=255, width=22)
d.ellipse([70, 70, S - 70, S - 70], outline=255, width=8)
pts = [(c + math.cos(math.radians(i * 36 - 90)) * (110 if i % 2 == 0 else 45), c + math.sin(math.radians(i * 36 - 90)) * (110 if i % 2 == 0 else 45)) for i in range(10)]
d.polygon(pts, fill=255)
im.filter(ImageFilter.GaussianBlur(1.5)).save(os.path.join(OUT, 'seal.png'))
print('wrote', sorted(os.listdir(OUT)))
