#!/usr/bin/env python3
"""<build>/atlas_2k.png -> <out>/tinker_2k.webp (desktop) and tinker_1k.webp (phones);
<build>/skin_2k.png (the head's slopes and roughness) -> <out>/tinker_skin_2k.webp and tinker_skin_1k.webp"""
import sys
from PIL import Image
src, out = sys.argv[1:3]
im = Image.open(f'{src}/atlas_2k.png').convert('RGB')
im.save(f'{out}/tinker_2k.webp', quality=88, method=6)
im.resize((1024, 1024), Image.LANCZOS).save(f'{out}/tinker_1k.webp', quality=88, method=6)
sk = Image.open(f'{src}/skin_2k.png').convert('RGB')
sk.save(f'{out}/tinker_skin_2k.webp', quality=80, method=6)
sk.resize((sk.width // 2, sk.height // 2), Image.LANCZOS).save(f'{out}/tinker_skin_1k.webp', quality=80, method=6)
