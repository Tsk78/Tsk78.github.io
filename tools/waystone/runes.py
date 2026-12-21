# Elder Futhark runes as straight strokes in a 0..1 box (x right, y up), rendered
# to a carving height map for the Waystone lintel: white = cut deepest, with a
# V-groove falloff, plus a framing border and two text lines (0.5 m and 0.25 m).
# Run: python runes.py runes.png runes_glow.png
import sys, random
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
}
SEP = [((0,.6),(0,.68)), ((0,.32),(0,.40))]   # word divider (two dots)
# section divider for the middle dot in 'CS & DESIGN · SUTD': a four-dot diamond
DIV = [((.25,.78),(.25,.84)), ((0,.47),(0,.53)), ((.5,.47),(.5,.53)), ((.25,.16),(.25,.22))]
SPECIAL = {'|': (SEP, 0.35), '+': (DIV, 0.95)}
def adv(tok):
    if tok in SPECIAL: return SPECIAL[tok][1]
    return max(max(p[0], q[0]) for p, q in R[tok]) + 0.42
def line(d, word, x0, y0, h, w_stroke, jitter, rnd):
    x = x0
    for tok in word:
        strokes = SPECIAL[tok][0] if tok in SPECIAL else R[tok]
        for (a, b) in strokes:
            j = lambda: (rnd.uniform(-jitter, jitter))
            d.line([(x + (a[0] + j()) * h, y0 - (a[1] + j()) * h), (x + (b[0] + j()) * h, y0 - (b[1] + j()) * h)], fill=255, width=w_stroke)
        x += adv(tok) * h
    return x
# The inscription, transliterated to Elder Futhark (one rune per sound; there is
# no C, so C -> k; '&' is spelled out as 'and'; '|' = word divider, '+' = section break).
#   top:    SURAJ KUMAR             -> s u r a j | k u m a r
#   bottom: CS & DESIGN . SUTD      -> k s | a n d | d e s i g n + s u t d
TOP = ['s','u','r','a','j','|','k','u','m','a','r']
BOT = ['k','s','|','a','n','d','|','d','e','s','i','g','n','+','s','u','t','d']
def width(word, h):
    # drop the trailing letter gap so the line centres on its ink
    return (sum(adv(t) for t in word) - 0.42) * h
def main(out, glow_out=None, W=4096, H=820):
    """Writes the carving height map to `out` (letters + border band) and, if
    given, a glow mask to `glow_out` (letters only, so the border doesn't light up)."""
    ppm = W / 8.0                       # face is 8.0 x 1.6 m -> 512 px per metre
    h1 = 0.5 * ppm; h2 = 0.25 * ppm
    def letters(d):
        rnd = random.Random(7)
        line(d, TOP, (W - width(TOP, h1)) / 2, H * 0.52, h1, int(0.045 * ppm), 0.015, rnd)
        line(d, BOT, (W - width(BOT, h2)) / 2, H * 0.86, h2, int(0.03 * ppm), 0.02, rnd)
    img = Image.new('L', (W, H), 0); d = ImageDraw.Draw(img); letters(d)
    glow = img.copy()
    # a cut border band (carved, but not lit)
    m = int(0.09 * ppm); d.rectangle([m, int(0.07 * ppm), W - m, H - int(0.07 * ppm)], outline=255, width=int(0.025 * ppm))
    # V-groove: blur turns the flat cut into a sloped channel
    blur = ImageFilter.GaussianBlur(int(0.008 * ppm))
    img.filter(blur).save(out)
    if glow_out: glow.filter(blur).save(glow_out)
if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
