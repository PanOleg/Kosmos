"""Черга моделей для карт без картинок від ChatGPT: FLUX.1-schnell малює картинку з опису,
TRELLIS робить із неї 3D (обидва — безплатні демо на Hugging Face, спільний ліміт ZeroGPU).

Запуск: <python з gradio_client> scripts/art/queue_maps.py [ключ ...]
Вихід: docs/art-in/views/<карта>/<тип>.png і docs/art-in/models/<карта>/<тип>.glb; готові пропускаються.
Ліміт вичерпано — чекає 15 хв і пробує знову. Далі — scripts/art/bake_enemy.py -- <карта>/<тип>.
"""

import shutil
import subprocess
import sys
import time
from pathlib import Path

from gradio_client import Client
from huggingface_hub import get_token

ROOT = Path(__file__).resolve().parents[2]
TAIL = (
    ", full body, three-quarter front view, plain light grey studio background, no shadow, "
    "centered, single object, 3D game asset render, stylized, highly detailed"
)
DESERT = "robotic mechanical {}, sand-beige and rust-orange armor plates, dark grey joints, glowing red eyes"
ICE = "arctic {}, cold dark slate-blue and navy colors with white and icy-blue accents, glowing red eyes"
# Реквізит арен (DECISIONS п. 103): предмет, а не істота — свій хвіст опису.
PROP_TAIL = (
    ", three-quarter top-down view, plain light grey studio background, no shadow, centered, "
    "single object, isolated, no ground, no base, 3D game prop render, stylized, chunky shapes, clean colors"
)
FOREST = "magical night forest spirit {}, dark indigo and teal body, glowing cyan, magenta and lime patterns, glowing eyes"
Q = {
    "desert/scout": DESERT.format("jackal enemy on four legs"),
    "desert/gunner": DESERT.format("cobra snake coiled with its hood spread and head raised, a short gun barrel built into its jaw, no arms"),
    "desert/wasp": DESERT.format("vulture drone flying with spread wings"),
    "desert/kamikaze": DESERT.format("scarab beetle drone flying, wing cases open"),
    "desert/sniper": DESERT.format("mosquito drone with a long rifle-barrel proboscis, flying"),
    "desert/swarm": DESERT.format("small locust drone flying"),
    "desert/shell": DESERT.format("heavy armored camel with rocket launcher packs on its back"),
    "desert/spider": DESERT.format("camel spider (solifuge) with eight legs, low body"),
    "desert/repairer": DESERT.format("meerkat standing upright holding a repair tool"),
    "desert/turret": DESERT.format("tortoise with a large cannon mounted on its shell"),
    "desert/foreman": DESERT.format("giant king scorpion boss with huge claws and raised stinger tail"),
    "ice/scout": ICE.format("fox with a fluffy tail on four short legs, enemy creature"),
    "ice/gunner": ICE.format("penguin standing upright holding an ice blaster under its flipper"),
    "ice/wasp": ICE.format("snowy owl flying with wide rounded wings"),
    "ice/kamikaze": ICE.format("ice bat flying with a glowing frozen crystal on its back"),
    "ice/sniper": ICE.format("albatross gliding with very long narrow wings"),
    "ice/swarm": ICE.format("tiny ice crystal midge insect with transparent wings"),
    "ice/shell": ICE.format("woolly mammoth with tusks, armored, heavy"),
    "ice/spider": ICE.format("ice crab with crystals on its shell and eyes on stalks"),
    "ice/repairer": ICE.format("arctic hare standing upright with a small backpack"),
    "ice/turret": ICE.format("walrus with a cannon mounted on its back, lying on its belly, isolated, no ice floe, no ground, no base"),
    "ice/foreman": ICE.format("giant sabre-toothed tiger boss with ice spikes along its spine"),
    "forest/scout": FOREST.format("fox with big ears and a bushy tail with a glowing tip"),
    "forest/gunner": FOREST.format("porcupine sitting upright with a fan of glowing quills"),
    "forest/wasp": FOREST.format("owl flying with wide wings and big glowing eyes"),
    "forest/kamikaze": FOREST.format("firefly beetle flying with a huge glowing abdomen"),
    "forest/sniper": FOREST.format("hummingbird flying with a very long needle beak"),
    "forest/swarm": FOREST.format("small night moth with glowing spots on its wings"),
    "forest/shell": FOREST.format("giant stag deer standing on four sturdy legs, thick chunky branching glowing antlers close to its head, compact silhouette"),
    "forest/spider": FOREST.format("forest spider standing on eight legs, a round abdomen with a glowing diamond pattern, isolated, floating, no ground, no base, no platform"),
    "forest/repairer": FOREST.format("squirrel healer standing upright holding a glowing green orb above its head"),
    "forest/turret": FOREST.format("mushroom turret with a thick stem, roots and a wide glowing spotted cap"),
    "forest/foreman": FOREST.format("great wolf boss on four legs with a glowing crest along its spine"),
    "prop-ice/sled": "abandoned arctic snowcat vehicle with wide caterpillar tracks, bright orange cab and body, small windows, roof rack, snow on top",
    "prop-ice/module": "small arctic research station module, a prefab insulated cabin on short skids, white panels with orange stripes, round window, door, antenna, snow on the roof",
    "prop-desert/wreck": "abandoned rusty desert jeep without doors, rust-orange and sand-beige paint, big off-road tires, spare wheel on the back, half buried in sand",
    "prop-ice/crate": "steel cargo crate, dark slate-blue painted metal with reinforced corners, yellow-black hazard stripes, frost and a little snow on the lid",
    "prop-desert/crate": "wooden supply crate with metal reinforced corners, sand-beige planks, rust-orange stencil marks, ropes",
    "prop-desert/tent": "desert expedition tent, sand-beige canvas ridge tent with poles, ropes and pegs, a crate beside it",
}


def quota(err: Exception) -> bool:
    s = str(err).lower()
    return "quota" in s or "try again" in s or "zerogpu" in s


def image(key: str, out: Path) -> None:
    c = Client("black-forest-labs/FLUX.1-schnell", verbose=False, token=get_token())
    r = c.predict(
        prompt=Q[key] + (PROP_TAIL if key.startswith("prop-") else TAIL), seed=7, randomize_seed=False, width=1024, height=1024,
        num_inference_steps=4, api_name="/infer",
    )
    p = r[0] if isinstance(r, (list, tuple)) else r
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".webp")
    shutil.copy(p if isinstance(p, str) else p["path"], tmp)
    subprocess.run(["sips", "-s", "format", "png", str(tmp), "--out", str(out)], check=True, capture_output=True)
    tmp.unlink()


def main() -> None:
    keys = sys.argv[1:] or list(Q)
    for key in keys:
        view = ROOT / "docs/art-in/views" / f"{key}.png"
        model = ROOT / "docs/art-in/models" / f"{key}.glb"
        model.parent.mkdir(parents=True, exist_ok=True)
        while not model.exists():
            try:
                if not view.exists():
                    image(key, view)
                    print("IMG", key, flush=True)
                r = subprocess.run(
                    [sys.executable, str(ROOT / "scripts/art/generate_3d.py"), key, str(view)],
                    capture_output=True, text=True,
                )
                if r.returncode != 0:
                    raise RuntimeError((r.stdout + r.stderr)[-600:])
                print("3D", key, r.stdout.strip()[-80:], flush=True)
            except Exception as e:  # noqa: BLE001
                if quota(e):
                    print(time.strftime("%H:%M"), "ліміт:", str(e)[-160:].replace("\n", " "), flush=True)
                    time.sleep(900)
                else:
                    print("ПОМИЛКА", key, str(e)[-300:].replace("\n", " "), flush=True)
                    break
    print("ГОТОВО", flush=True)


main()
