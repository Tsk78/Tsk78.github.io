#!/usr/bin/env python3
"""atlas_2k.png -> <out>/tinker_2k.webp (desktop) and tinker_1k.webp (phones)"""
import sys
from PIL import Image
src, out = sys.argv[1:3]
im = Image.open(src).convert('RGB')
im.save(f'{out}/tinker_2k.webp', quality=90, method=6)
im.resize((1024, 1024), Image.LANCZOS).save(f'{out}/tinker_1k.webp', quality=90, method=6)
