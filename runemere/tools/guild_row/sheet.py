# Contact sheet: python sheet.py out.png cols cellW "label=path" ...
import sys
from PIL import Image, ImageDraw, ImageFont
out, cols, cw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
items = [a.split('=', 1) for a in sys.argv[4:]]
ch = cw * 9 // 16; pad = 8; lab = 30
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 17)
rows = (len(items) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (cw + pad) + pad, rows * (ch + lab + pad) + pad), (14, 14, 18))
d = ImageDraw.Draw(sheet)
for i, (label, path) in enumerate(items):
    x = pad + (i % cols) * (cw + pad); y = pad + (i // cols) * (ch + lab + pad)
    im = Image.open(path).convert('RGB'); im = im.resize((cw, cw * im.height // im.width))
    if im.height > ch: im = im.crop((0, (im.height - ch) // 2, cw, (im.height - ch) // 2 + ch))
    sheet.paste(im, (x, y + lab))
    d.text((x + 2, y + 5), '%d  %s' % (i + 1, label), fill=(230, 226, 214), font=font)
sheet.save(out); print('wrote', out, sheet.size)
