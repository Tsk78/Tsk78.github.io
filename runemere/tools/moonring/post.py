# Cheap bloom for Cycles stills (system python3 + Pillow + numpy):
#   python3 post.py in.png out.png [threshold] [strength]
# Bright pixels (the rune glow, the moon, the lamp) are blurred at three radii
# and added back, like the site's bloom pass (threshold ~0.8, strength ~0.9).
import sys, numpy as np
from PIL import Image, ImageFilter
src, dst = sys.argv[1], sys.argv[2]
th = float(sys.argv[3]) if len(sys.argv) > 3 else 0.62
k = float(sys.argv[4]) if len(sys.argv) > 4 else 0.9
im = Image.open(src).convert('RGB'); a = np.asarray(im).astype(np.float32) / 255
lum = a.max(axis=2, keepdims=True)
hi = np.clip((lum - th) / (1 - th), 0, 1) * a
hiim = Image.fromarray((hi * 255).astype(np.uint8))
acc = np.zeros_like(a)
for r, w in ((im.width / 300, 0.5), (im.width / 90, 0.35), (im.width / 30, 0.25)):
    acc += np.asarray(hiim.filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255 * w
o = 1 - (1 - a) * (1 - np.clip(acc * k, 0, 1))      # screen blend
Image.fromarray((np.clip(o, 0, 1) * 255).astype(np.uint8)).save(dst)
