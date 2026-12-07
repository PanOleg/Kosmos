"""Мальована підлога арени: картинка згори (docs/art-in/<name>.png) → public/textures/<name>.webp.

python3 scripts/art/floor_art.py station-floor [--crop cx cy r] [--size 2048]
Квадрат, північ угорі, коло підлоги торкається країв (як знімок topShot у ?debug). За межами
кола — чорне. --crop вирізає коло з довільної картинки (центр і радіус у пікселях джерела).
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ap = argparse.ArgumentParser()
ap.add_argument("name")
ap.add_argument("--src")
ap.add_argument("--crop", nargs=3, type=float)
ap.add_argument("--size", type=int, default=2048)
a = ap.parse_args()
src = Path(a.src) if a.src else ROOT / "docs/art-in" / f"{a.name}.png"
im = Image.open(src).convert("RGB")
if a.crop:
    cx, cy, r = a.crop
    im = im.crop((int(cx - r), int(cy - r), int(cx + r), int(cy + r)))
else:
    s = min(im.size)
    im = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2))
im = im.resize((a.size, a.size), Image.LANCZOS)
mask = Image.new("L", im.size, 0)
ImageDraw.Draw(mask).ellipse((0, 0, a.size - 1, a.size - 1), fill=255)
out = Image.new("RGB", im.size, (0, 0, 0))
out.paste(im, mask=mask)
dst = ROOT / "packages/screen/public/textures" / f"{a.name}.webp"
out.save(dst, quality=88, method=6)
print(dst, dst.stat().st_size // 1024, "КБ")
