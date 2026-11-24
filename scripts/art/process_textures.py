"""Готує текстури з docs/art-in для гри: прибирає шов, зменшує, зберігає WebP.

Запуск: python3 scripts/art/process_textures.py
Потрібен Pillow і numpy. Вихід — packages/screen/public/textures/<назва>.webp.

Два способи зробити плитку безшовною:
- mirror: дзеркальна плитка 2×2 — для регулярних малюнків (плити, гофр, решітка): шва немає
  за побудовою, а симетрія панелям лише пасує;
- blend: зсув на пів плитки й плавне змішування країв — для безладних поверхонь (пісок, сніг),
  де дзеркало дало б помітні «ялинки».
"""

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "art-in"
OUT = ROOT / "packages" / "screen" / "public" / "textures"

# назва → (спосіб, розмір виходу, сіра під тонування матеріалом)
JOBS = {
    "floor-metal": ("mirror", 1024, False),
    "floor-wet": ("mirror", 1024, False),
    "floor-lab": ("mirror", 1024, False),
    "floor-greenhouse": ("mirror", 1024, False),
    "floor-deck": ("mirror", 1024, False),
    "floor-reactor": ("mirror", 1024, False),
    "wall-panel": ("mirror", 1024, False),
    "container-side": ("mirror", 512, True),
    "container-top": ("mirror", 512, True),
    "crate": ("mirror", 512, False),
    "sand": ("blend", 512, False),
    "rock": ("blend", 512, False),
    "snow": ("blend", 512, False),
    "ice": ("blend", 512, False),
    "forest-floor": ("blend", 512, False),
}


def mirror(a: np.ndarray) -> np.ndarray:
    top = np.concatenate([a, a[:, ::-1]], axis=1)
    return np.concatenate([top, top[::-1]], axis=0)


def blend(a: np.ndarray, feather: float = 0.22) -> np.ndarray:
    """Краї плавно переходять у копію, зсунуту на пів плитки: шов зникає, середина лишається."""
    h, w = a.shape[:2]
    shifted = np.roll(a, (h // 2, w // 2), axis=(0, 1))
    y = np.minimum(np.arange(h), np.arange(h)[::-1]) / (h * feather)
    x = np.minimum(np.arange(w), np.arange(w)[::-1]) / (w * feather)
    m = np.clip(np.minimum(y[:, None], x[None, :]), 0, 1)
    m = (m * m * (3 - 2 * m))[..., None]  # smoothstep
    return a * m + shifted * (1 - m)


def gray(a: np.ndarray, mean: float = 170.0) -> np.ndarray:
    """Сіра з яскравістю, вирівняною до mean: колір дасть матеріал (як у процедурних текстур)."""
    lum = a @ np.array([0.2126, 0.7152, 0.0722])
    lum = lum * (mean / max(lum.mean(), 1e-6))
    return np.repeat(np.clip(lum, 0, 255)[..., None], 3, axis=2)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (how, size, to_gray) in JOBS.items():
        src = SRC / f"tex-{name}.png"
        if not src.exists():
            print(f"немає {src.name} — пропущено")
            continue
        a = np.asarray(Image.open(src).convert("RGB")).astype(np.float64)
        if to_gray:
            a = gray(a)
        a = mirror(a) if how == "mirror" else blend(a)
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        im = im.resize((size, size), Image.LANCZOS)
        dst = OUT / f"{name}.webp"
        im.save(dst, "WEBP", quality=82, method=6)
        print(f"{name:18s} {how:6s} {size}px  {dst.stat().st_size / 1024:5.0f} кБ")


if __name__ == "__main__":
    main()
