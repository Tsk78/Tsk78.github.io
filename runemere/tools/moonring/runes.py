# Carved-inscription maps for the Moonring and the Drowned Bell (system python3 + Pillow).
#   python3 runes.py <outdir>
# For every carving writes <name>_h.png (height: white = cut deepest, V-groove
# falloff) and <name>_g.png (RGB glow colour, letters only, for the emission).
# Runes are straight strokes in a 0..1 box (x right, y up), Elder Futhark,
# the same alphabet as the Waystone lintel.
import sys, os, json, math, random
from PIL import Image, ImageDraw, ImageFilter

R = {
 'f': [((0,0),(0,1)), ((0,.75),(.6,1)), ((0,.45),(.6,.75))],
 'u': [((0,0),(0,1)), ((0,1),(.6,.65)), ((.6,.65),(.6,0))],
 'th':[((0,0),(0,1)), ((0,.75),(.5,.5)), ((.5,.5),(0,.25))],
 'a': [((0,0),(0,1)), ((0,1),(.55,.75)), ((0,.7),(.55,.45))],
 'r': [((0,0),(0,1)), ((0,1),(.55,.78)), ((.55,.78),(0,.55)), ((0,.55),(.55,0))],
 'k': [((.55,1),(0,.5)), ((0,.5),(.55,0))],
 'g': [((0,1),(.7,0)), ((0,0),(.7,1))],
 'w': [((0,0),(0,1)), ((0,1),(.5,.8)), ((.5,.8),(0,.6))],
 'h': [((0,0),(0,1)), ((.6,0),(.6,1)), ((0,.65),(.6,.35))],
 'n': [((.3,0),(.3,1)), ((0,.65),(.6,.4))],
 'i': [((.3,0),(.3,1))],
 'j': [((.3,1),(0,.65)), ((0,.65),(.3,.5)), ((.4,.5),(.7,.35)), ((.7,.35),(.4,0))],
 'p': [((0,0),(0,1)), ((0,1),(.45,.8)), ((0,0),(.45,.2))],
 'z': [((.35,0),(.35,1)), ((.35,.6),(0,1)), ((.35,.6),(.7,1))],
 's': [((0,1),(0,.55)), ((0,.55),(.6,.45)), ((.6,.45),(.6,0))],
 't': [((.35,0),(.35,1)), ((.35,1),(0,.7)), ((.35,1),(.7,.7))],
 'b': [((0,0),(0,1)), ((0,1),(.5,.75)), ((.5,.75),(0,.5)), ((0,.5),(.5,.25)), ((.5,.25),(0,0))],
 'e': [((0,0),(0,1)), ((.65,0),(.65,1)), ((0,1),(.33,.7)), ((.33,.7),(.65,1))],
 'm': [((0,0),(0,1)), ((.7,0),(.7,1)), ((0,1),(.7,.55)), ((.7,1),(0,.55))],
 'l': [((0,0),(0,1)), ((0,1),(.5,.7))],
 'o': [((0,0),(.55,.45)), ((.7,0),(.15,.45)), ((.15,.45),(.35,.8)), ((.55,.45),(.35,.8))],
 'd': [((0,0),(0,1)), ((.8,0),(.8,1)), ((0,1),(.8,0)), ((0,0),(.8,1))],
 '|': [((.15,.6),(.15,.68)), ((.15,.32),(.15,.40))],          # word divider
}
GOLD = (242, 178, 58)     # rune-gold: the stone's own rune, lit on hover / click
TEAL = (95, 224, 208)     # mere-teal glow: idle night magic (names, bands)

def translit(text):
    """Latin -> rune tokens: one rune per sound, as on the Waystone."""
    t = text.lower().replace('ck', 'k').replace('ph', 'f').replace('th', '\0')
    out = []
    for ch in t:
        if ch == '\0': out.append('th')
        elif ch in R: out.append(ch)
        elif ch == 'c' or ch == 'q': out.append('k')
        elif ch == 'x': out += ['k', 's']
        elif ch == 'v': out.append('w')
        elif ch == 'y': out.append('j')
        elif ch in ' -/&': out.append('|')
    while out and out[-1] == '|': out.pop()
    return out

def glyph(d, tok, x, y, h, width, rnd, jitter=0.015, fill=255):
    """Draw one rune with its 0..1 box's lower-left corner at image (x, y)."""
    for a, b in R[tok]:
        j = lambda: rnd.uniform(-jitter, jitter)
        d.line([(x + (a[0] + j()) * h, y - (a[1] + j()) * h), (x + (b[0] + j()) * h, y - (b[1] + j()) * h)], fill=fill, width=width)

def rune_w(tok): return max(max(p[0], q[0]) for p, q in R[tok])

def save(name, out, hgt, glow_layers, ppm, groove=0.008):
    blur = ImageFilter.GaussianBlur(max(1, int(groove * ppm)))
    hgt.filter(blur).save(os.path.join(out, name + '_h.png'))
    W, H = hgt.size
    g = Image.new('RGB', (W, H), 0)
    spill = ImageFilter.MaxFilter(2 * max(1, int(0.012 * ppm)) + 1)   # light spills a little past the cut
    for mask, col in glow_layers:
        g.paste(Image.new('RGB', (W, H), col), (0, 0), mask.filter(spill).filter(blur))
    g.save(os.path.join(out, name + '_g.png'))

def stone_face(out, name, w, h, rune, text, seed, ppm=256):
    """Inner face of a Moonring sarsen, w x h metres (the face from the ground
    line up). The stone's rune large near the top (gold), the skill group's
    name as a vertical column of small runes under it (teal), framed by two
    cut rails like a runestone band."""
    W, H = int(w * ppm), int(h * ppm)
    rnd = random.Random(seed)
    big = Image.new('L', (W, H), 0); small = Image.new('L', (W, H), 0); rail = Image.new('L', (W, H), 0)
    hb = min(0.62, w * 0.5) * ppm                     # big rune height
    top = H - (h - 0.35) * ppm                        # 0.35 m below the crown
    glyph(ImageDraw.Draw(big), rune, W / 2 - rune_w(rune) * hb / 2, top + hb, hb, int(0.05 * ppm), rnd)
    toks = translit(text)
    hs = 0.13 * ppm; pitch = 0.175 * ppm
    y = top + hb + 0.28 * ppm + hs
    ds = ImageDraw.Draw(small)
    for t in toks:
        if y > H - 0.55 * ppm: break                  # keep clear of the ground line
        glyph(ds, t, W / 2 - rune_w(t) * hs / 2, y, hs, int(0.022 * ppm), rnd)
        y += pitch
    # two rails either side of the name column, open at the ends
    dr = ImageDraw.Draw(rail); x0 = W / 2 - 0.16 * ppm; x1 = W / 2 + 0.16 * ppm
    y0 = top + hb + 0.16 * ppm
    for x in (x0, x1): dr.line([(x, y0), (x, y - pitch + 0.06 * ppm)], fill=255, width=int(0.016 * ppm))
    hgt = Image.new('L', (W, H), 0)
    for m in (big, small, rail): hgt.paste(255, (0, 0), m)
    save(name, out, hgt, [(small, TEAL), (big, GOLD)], ppm)

def band(out, name, length, height, text, seed, ppm=256, color=TEAL, rails=True):
    """A horizontal band of runes between two cut rails (altar sides, bell lip)."""
    W, H = int(length * ppm), int(height * ppm)
    rnd = random.Random(seed)
    let = Image.new('L', (W, H), 0); d = ImageDraw.Draw(let)
    hs = height * 0.5 * ppm
    toks = translit(text)
    adv = [rune_w(t) * hs + 0.42 * hs for t in toks]
    while sum(adv) < W * 0.9 and len(toks) < 400:          # repeat the text to fill the band
        toks = toks + ['|'] + translit(text); adv = [rune_w(t) * hs + 0.42 * hs for t in toks]
    while sum(adv) > W * 0.94: toks.pop(); adv.pop()
    x = (W - sum(adv) + 0.42 * hs) / 2
    for t, a in zip(toks, adv):
        glyph(d, t, x, H / 2 + hs / 2, hs, max(2, int(hs * 0.12)), rnd); x += a
    hgt = Image.new('L', (W, H), 0); hgt.paste(255, (0, 0), let)
    if rails:
        r = ImageDraw.Draw(hgt); m = int(H * 0.1)
        for y in (m, H - m): r.line([(0.02 * W, y), (0.98 * W, y)], fill=255, width=max(2, int(0.012 * ppm)))
    save(name, out, hgt, [(let, color)], ppm)

def altar_top(out, name, w, d, angles, ppm=256):
    """Altar top: a cut ring with one notch per stone and a crescent moon at
    the centre. The ring and notches glow teal; the gold light lines start here."""
    W, H = int(w * ppm), int(d * ppm)
    m = Image.new('L', (W, H), 0); dr = ImageDraw.Draw(m)
    cx, cy = W / 2, H / 2; r = 0.55 * ppm; lw = int(0.03 * ppm)
    dr.ellipse([cx - r, cy - r, cx + r, cy + r], outline=255, width=lw)
    for deg in angles:            # one notch towards each stone (altar long axis = +x)
        a = math.radians(deg)
        dr.line([(cx + math.cos(a) * r, cy - math.sin(a) * r), (cx + math.cos(a) * (r + 0.13 * ppm), cy - math.sin(a) * (r + 0.13 * ppm))], fill=255, width=lw)
    rc = 0.26 * ppm
    moon = Image.new('L', (W, H), 0); dm = ImageDraw.Draw(moon)
    dm.ellipse([cx - rc, cy - rc, cx + rc, cy + rc], fill=255)
    dm.ellipse([cx - rc + 0.12 * ppm, cy - rc - 0.03 * ppm, cx + rc + 0.12 * ppm, cy + rc - 0.03 * ppm], fill=0)
    # a cut crescent, not a filled one: keep only its outline
    edge = moon.filter(ImageFilter.FIND_EDGES).filter(ImageFilter.MaxFilter(max(3, (lw // 2) * 2 + 1)))
    m.paste(255, (0, 0), edge)
    save(name, out, m.copy(), [(m, TEAL)], ppm)

if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    here = os.path.dirname(os.path.abspath(__file__))
    cfg = json.load(open(os.path.join(here, 'skills.json')))
    for i, s in enumerate(cfg['stones']):
        stone_face(out, 'stone%d' % i, s['size'][0], s['size'][2], s['rune'], s['carve'], 100 + i)
    band(out, 'altar_long', 3.0, 0.36, cfg['altar_band'], 7)
    band(out, 'altar_short', 1.5, 0.36, cfg['altar_band'], 8)
    altar_top(out, 'altar_top', 3.0, 1.5, [s['angle'] for s in cfg['stones']])
    band(out, 'bell_band', 3.4, 0.16, 'the bell remembers what the lake forgot', 9, ppm=512, color=TEAL, rails=True)
    print('wrote carvings to', out)
