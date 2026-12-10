"""Маска світних пікселів текстури згенерованого ворога (очі, світні плями).

Правило залежить від карти:
- forest — біолюмінесценція: світиться будь-яка неонова пляма (насичена і яскрава);
- desert, ice — лише очі: невеликі червоні (у кризі ще й яскраво-блакитні) плямки.
  Великі червоні чи блакитні ділянки — це фарба корпусу, вони не світяться.

Використовує лише numpy: скрипт запікання (bake_enemy.py) імпортує його всередині Blender.
Перегляд масок усіх моделей: python3 scripts/art/glow_mask.py <тека з текстурами> <вихід.jpg>
"""

from collections import deque

import numpy as np


def _hsv(a):
    mx = a.max(2)
    mn = a.min(2)
    d = mx - mn
    s = d / np.maximum(mx, 1e-4)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.zeros_like(mx)
    dd = np.maximum(d, 1e-6)
    h = np.where(mx == r, ((g - b) / dd) % 6, h)
    h = np.where(mx == g, (b - r) / dd + 2, h)
    h = np.where(mx == b, (r - g) / dd + 4, h)
    return h * 60.0, s, mx


def _small_blobs(m, max_px):
    """Лишає тільки зв'язні плями не більші за max_px пікселів (очі, а не фарба)."""
    h, w = m.shape
    seen = np.zeros_like(m)
    out = np.zeros_like(m)
    ys, xs = np.nonzero(m)
    for y0, x0 in zip(ys.tolist(), xs.tolist()):
        if seen[y0, x0]:
            continue
        comp = []
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= yy < h and 0 <= xx < w and m[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True
                    q.append((yy, xx))
        if len(comp) <= max_px:
            for y, x in comp:
                out[y, x] = True
    return out


def glow_mask(rgb, kind):
    """rgb: масив h×w×3 у 0..1 (sRGB). kind: 'forest' | 'desert' | 'ice'. Повертає bool h×w."""
    h, s, v = _hsv(rgb)
    if kind == "forest":
        return (s > 0.55) & (v > 0.6)
    # Червоне око — найяскравіше з червоного на текстурі: фарба корпусу темніша.
    red = ((h < 15) | (h > 340)) & (s > 0.6)
    floor, q = (0.55, 97) if kind == "desert" else (0.3, 90)
    if red.any():
        red &= v > max(floor, float(np.percentile(v[red], q)))
    m = red
    if kind == "ice":
        m = m | ((h > 170) & (h < 205) & (s > 0.5) & (v > 0.85))
    # Око — до 0,12 % площі текстури на одну пляму.
    return _small_blobs(m, max(16, int(rgb.shape[0] * rgb.shape[1] * 0.0012)))



def weapon_glow(rgba, hue):
    """Вогні на зброї героя: насичені яскраві пікселі кольору класу (hue — градуси).

    Якщо такого кольору на зброї багато (фарбовані пластини, а не лише лампи), лишаємо
    тільки найсвітліші 40 %. Великі плями відкидаємо — світяться смуги й індикатори."""
    h, s, v = _hsv(rgba[..., :3])
    dh = np.minimum(np.abs(h - hue), 360 - np.abs(h - hue))
    m = (dh < 30) & (s > 0.45) & (v > 0.55) & (rgba[..., 3] > 0.5)
    if m.mean() > 0.03:
        m &= v >= np.percentile(v[m], 60)
    return _small_blobs(m, int(m.size * 0.012))

if __name__ == "__main__":
    import glob
    import os
    import sys

    from PIL import Image, ImageDraw

    src, dst = sys.argv[1], sys.argv[2]
    tiles = []
    for f in sorted(glob.glob(os.path.join(src, "*.png"))):
        kind = os.path.basename(f).split("_")[0]
        im = Image.open(f).convert("RGB").resize((512, 512))
        a = np.asarray(im, dtype=np.float32) / 255
        m = glow_mask(a, kind)
        o = (a * 0.2 * 255).astype(np.uint8)
        o[m] = (a[m] * 255).astype(np.uint8)
        print(f"{os.path.basename(f)}: {m.mean() * 100:.2f}%")
        t = Image.new("RGB", (512, 270))
        t.paste(im.resize((256, 256)), (0, 0))
        t.paste(Image.fromarray(o).resize((256, 256)), (256, 0))
        ImageDraw.Draw(t).text((4, 256), os.path.basename(f), fill=(255, 255, 0))
        tiles.append(t)
    rows = (len(tiles) + 2) // 3
    sheet = Image.new("RGB", (1536, 270 * rows))
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % 3) * 512, (i // 3) * 270))
    sheet.save(dst, quality=82)
