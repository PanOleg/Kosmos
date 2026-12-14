"""Ріже аркуші персонажів (docs/art-in/sheet-*.png) на окремі вигляди з прозорим тлом.

Запуск: python3 scripts/art/cut_sheets.py
Вихід: docs/art-in/views/<назва>-<front|side|back|quarter>.png — по одній фігурі на файл.
Такі картинки приймають сервіси «зображення → 3D-модель».
Портрети класів (docs/art-in/portrait-*.png) → packages/*/public/classes/<клас>.webp.
"""

from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "art-in"
OUT = SRC / "views"
NAMES = ["front", "side", "back", "quarter"]
TOL = 20  # наскільки піксель може відрізнятися від тла, щоб лишатися тлом


def background_mask(a: np.ndarray) -> np.ndarray:
    """Тло — те, що з'єднане з краєм картинки й близьке за кольором до сусіднього пікселя тла."""
    h, w = a.shape[:2]
    bg = np.zeros((h, w), bool)
    ref = np.median(a[[0, -1]].reshape(-1, 3), axis=0)
    near = np.abs(a - ref).max(axis=2) < TOL
    q = deque()
    for x in range(w):
        q.append((0, x))
        q.append((h - 1, x))
    for y in range(h):
        q.append((y, 0))
        q.append((y, w - 1))
    while q:
        y, x = q.popleft()
        if y < 0 or x < 0 or y >= h or x >= w or bg[y, x] or not near[y, x]:
            continue
        bg[y, x] = True
        q.extend(((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)))
    return bg


def runs(on: np.ndarray, min_len: int, min_gap: int) -> list[tuple[int, int]]:
    """Суцільні відрізки, де on істинне; короткі розриви зливаються."""
    out: list[tuple[int, int]] = []
    start = None
    for i, v in enumerate(list(on) + [False]):
        if v and start is None:
            start = i
        elif not v and start is not None:
            if out and start - out[-1][1] < min_gap:
                out[-1] = (out[-1][0], i)
            else:
                out.append((start, i))
            start = None
    return [r for r in out if r[1] - r[0] >= min_len]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for src in sorted(SRC.glob("sheet-*.png")):
        name = src.stem[6:]
        a = np.asarray(Image.open(src).convert("RGB")).astype(np.int16)
        fg = ~background_mask(a)
        rows = runs(fg.sum(axis=1) > 3, 40, 12)
        if not rows:
            print(f"{name}: порожньо")
            continue
        top = max(rows, key=lambda r: r[1] - r[0])  # ряд фігур — найвищий блок
        cols = runs(fg[top[0] : top[1]].sum(axis=0) > 2, 30, 14)
        if len(cols) != 4:
            print(f"{name}: знайдено {len(cols)} фігур замість 4 — пропущено")
            continue
        alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
        rgba = Image.fromarray(a.astype(np.uint8)).convert("RGBA")
        rgba.putalpha(alpha)
        for view, (x0, x1) in zip(NAMES, cols):
            pad = 8
            box = (max(0, x0 - pad), max(0, top[0] - pad), min(a.shape[1], x1 + pad), min(a.shape[0], top[1] + pad))
            rgba.crop(box).save(OUT / f"{name}-{view}.png")
        print(f"{name}: 4 вигляди, висота {top[1] - top[0]} px")



def portraits() -> None:
    """Портрети класів (docs/art-in/portrait-*.png) → прозоре тло, 512×512, для пульта й лобі."""
    for src in sorted(SRC.glob("portrait-*.png")):
        name = src.stem[9:]
        a = np.asarray(Image.open(src).convert("RGB")).astype(np.int16)
        fg = ~background_mask(a)
        ys, xs = np.where(fg)
        alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
        rgba = Image.fromarray(a.astype(np.uint8)).convert("RGBA")
        rgba.putalpha(alpha)
        fig = rgba.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
        k = 480 / max(fig.size)
        fig = fig.resize((round(fig.width * k), round(fig.height * k)), Image.LANCZOS)
        out = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        out.paste(fig, ((512 - fig.width) // 2, (512 - fig.height) // 2), fig)
        # WebP з прозорістю (пункт 1.1-18): удесятеро менше за PNG, пульт відкривається швидше.
        for pkg in ("screen", "controller"):
            out.save(ROOT / "packages" / pkg / "public" / "classes" / f"{name}.webp", quality=85, method=6)
        print(f"портрет {name}: {fig.size}")



def weapons() -> None:
    """Зброя класу — перший предмет у нижньому ряду аркуша → views/<клас>-weapon.png (вид збоку)."""
    for name in ("assault", "engineer", "medic", "tech", "kid"):
        a = np.asarray(Image.open(SRC / f"sheet-{name}.png").convert("RGB")).astype(np.int16)
        fg = ~background_mask(a)
        rows = runs(fg.sum(axis=1) > 3, 40, 12)
        top = max(rows, key=lambda r: r[1] - r[0])
        low = [r for r in rows if r[0] >= top[1]]
        if not low:
            print(f"зброя {name}: нижнього ряду немає")
            continue
        y0, y1 = low[0]
        x0, x1 = runs(fg[y0:y1].sum(axis=0) > 2, 30, 14)[0]
        ys = np.where(fg[y0:y1, x0:x1].any(axis=1))[0]
        y0, y1 = y0 + ys.min(), y0 + ys.max() + 1
        alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))
        rgba = Image.fromarray(a.astype(np.uint8)).convert("RGBA")
        rgba.putalpha(alpha)
        pad = 6
        rgba.crop((x0 - pad, y0 - pad, x1 + pad, y1 + pad)).save(OUT / f"{name}-weapon.png")
        print(f"зброя {name}: {x1 - x0}×{y1 - y0} px")


if __name__ == "__main__":
    main()
    portraits()
    weapons()
