"""Генерує 3D-модель із картинок через відкрите демо TRELLIS на Hugging Face.

Запуск: python scripts/art/generate_3d.py <назва_виходу> <картинка> [ще картинки того ж персонажа...]
Потрібні gradio_client і вхід `hf auth login` (без токена — близько однієї моделі на добу).
Одна картинка — звичайна генерація; кілька (спереду, збоку, ззаду) — точніша спина й боки.
Вихід: docs/art-in/models/<назва>.glb. Далі — scripts/art/optimize_glb.py.
"""

import shutil
import sys
import time
from pathlib import Path

from gradio_client import Client, handle_file
from huggingface_hub import get_token

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "art-in" / "models"


def main() -> None:
    name, images = sys.argv[1], sys.argv[2:]
    OUT.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    try:
        c = Client("trellis-community/TRELLIS", verbose=False, token=get_token())
    except TypeError:
        c = Client("trellis-community/TRELLIS", verbose=False, hf_token=get_token())
    c.predict(api_name="/start_session")

    def path(x):
        return x if isinstance(x, str) else x["path"]

    first = path(c.predict(image=handle_file(images[0]), api_name="/preprocess_image"))
    multi = []
    if len(images) > 1:
        pre = c.predict(
            images=[{"image": handle_file(p), "caption": None} for p in images],
            api_name="/preprocess_images",
        )
        multi = [{"image": handle_file(path(g["image"])), "caption": None} for g in pre]
    r = c.predict(
        image=handle_file(first),
        multiimages=multi,
        seed=7,
        ss_guidance_strength=7.5,
        ss_sampling_steps=12,
        slat_guidance_strength=3.0,
        slat_sampling_steps=12,
        multiimage_algo="stochastic",
        mesh_simplify=0.95,
        texture_size=1024,
        api_name="/generate_and_extract_glb",
    )
    glb = next(x for x in (r[2], r[1]) if isinstance(x, str) and x.endswith(".glb"))
    dst = OUT / f"{name}.glb"
    shutil.copy(glb, dst)
    print(f"OK {name}: {dst.stat().st_size // 1024} кБ за {round(time.time() - t0)} с")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001 — показуємо причину відмови сервісу одним рядком
        print("FAIL", sys.argv[1], type(e).__name__, str(e)[:300])
        sys.exit(1)
