# Contact sheet: python3 sheet.py out.png cols "label|path" ...
import sys
from PIL import Image, ImageDraw, ImageFont
out, cols = sys.argv[1], int(sys.argv[2])
items = [a.split('|', 1) for a in sys.argv[3:]]
W, H, PAD, LAB = 600, 338, 8, 30
rows = (len(items) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (W + PAD) + PAD, rows * (H + LAB + PAD) + PAD), (14, 14, 17))
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 17)
except Exception: font = ImageFont.load_default()
d = ImageDraw.Draw(sheet)
for i, (lab, p) in enumerate(items):
    r, c = divmod(i, cols)
    x, y = PAD + c * (W + PAD), PAD + r * (H + LAB + PAD)
    im = Image.open(p).convert('RGB')
    s = max(W / im.width, H / im.height)
    im = im.resize((int(im.width * s + 0.5), int(im.height * s + 0.5)))
    l, t = (im.width - W) // 2, (im.height - H) // 2
    sheet.paste(im.crop((l, t, l + W, t + H)), (x, y + LAB))
    d.text((x + 2, y + 5), lab, fill=(235, 230, 220), font=font)
sheet.save(out)
print('wrote', out)
