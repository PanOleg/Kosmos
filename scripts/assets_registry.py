#!/usr/bin/env python3
"""Реєстр асетів (пункт 1.1-21; список асетів, розділ 8): docs/документи/дані/асети.json.

Запуск із кореня репозиторію:
    python3 -I scripts/assets_registry.py

Додає записи для нових файлів у packages/*/public, прибирає записи зниклих файлів, оновлює
розмір, трикутники й сторону текстури. Уже наявні записи (ліцензія, автор, примітки) не
переписує: їх правлять руками. Лише стандартна бібліотека Python.
"""
import json
import struct
import subprocess
from datetime import date
from pathlib import Path

КОРІНЬ = Path(__file__).resolve().parents[1]
РЕЄСТР = КОРІНЬ / "docs" / "документи" / "дані" / "асети.json"
ТЕКИ = [КОРІНЬ / "packages" / "screen" / "public", КОРІНЬ / "packages" / "controller" / "public"]
# Без записів: маніфести й тексти ліцензій шрифтів (вони — частина запису шрифту).
ПОЗА = {"manifest.json", "manifest.webmanifest"}
КОД = [
    ("packages/screen/src/audio/music.ts", "music", "Музика: чотири теми, по три рівні напруги", "музика матчу й лобі"),
    ("packages/screen/src/audio/sfx.ts", "sound", "Звукові ефекти", "постріли, влучання, інтерфейс"),
]
ГЕНЕРАТОР = "зовнішній генератор картинок (docs/chatgpt-pack)"
TRELLIS = "TRELLIS (trellis-community/TRELLIS, Hugging Face)"
КЛАСИ = {"assault": "Штурмовик", "engineer": "Інженер", "medic": "Медик", "tech": "Технік", "kid": "Малюк"}
КАРТИ = {"desert": "Пустеля", "ice": "Крига", "forest": "Ліс"}
ФРАЗИ = json.loads((КОРІНЬ / "scripts" / "voice" / "lines.json").read_text(encoding="utf-8"))
ВОРОГИ = {
    "scout": "Скаут", "gunner": "Стрілець", "wasp": "Оса", "kamikaze": "Камікадзе", "sniper": "Снайпер",
    "swarm": "Рій", "shell": "Панцир", "spider": "Павук", "repairer": "Ремонтник", "turret": "Турель",
    "foreman": "Прораб", "core": "Ядро", "wreck": "Уламки", "tent": "Намет", "sled": "Сани", "crate": "Ящик", "module": "Модуль станції",
}


def дата_появи(шлях: Path) -> str:
    """Дата чинної версії файла — останній коміт, що його змінив; незакомічений — сьогодні."""
    try:
        вихід = subprocess.run(
            ["git", "log", "-1", "--format=%as", "--", str(шлях)],
            cwd=КОРІНЬ, capture_output=True, text=True, check=True,
        ).stdout.split()
    except (OSError, subprocess.CalledProcessError):
        вихід = []
    return вихід[-1] if вихід else date.today().isoformat()


def розмір_картинки(b: bytes):
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return struct.unpack(">II", b[16:24])
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        вид = b[12:16]
        if вид == b"VP8 ":
            w, h = struct.unpack("<HH", b[26:30])
            return w & 0x3FFF, h & 0x3FFF
        if вид == b"VP8L":
            n = int.from_bytes(b[21:25], "little")
            return (n & 0x3FFF) + 1, ((n >> 14) & 0x3FFF) + 1
        if вид == b"VP8X":
            return int.from_bytes(b[24:27], "little") + 1, int.from_bytes(b[27:30], "little") + 1
    if b[:2] == b"\xff\xd8":
        i = 2
        while i < len(b) - 9:
            if b[i] != 0xFF:
                i += 1
                continue
            мітка = b[i + 1]
            if мітка in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", b[i + 5:i + 9])
                return w, h
            i += 2 + struct.unpack(">H", b[i + 2:i + 4])[0]
    return None


def модель(шлях: Path):
    """Трикутники й найбільша сторона вбудованої текстури з GLB (JSON-частина й картинки)."""
    b = шлях.read_bytes()
    довжина = struct.unpack("<I", b[12:16])[0]
    gltf = json.loads(b[20:20 + довжина])
    бін = 20 + довжина + 8
    трикутники = 0
    for меш in gltf.get("meshes", []):
        for p in меш.get("primitives", []):
            if "indices" in p:
                трикутники += gltf["accessors"][p["indices"]]["count"] // 3
            else:
                трикутники += gltf["accessors"][p["attributes"]["POSITION"]]["count"] // 3
    сторона = 0
    for img in gltf.get("images", []):
        if "bufferView" not in img:
            continue
        bv = gltf["bufferViews"][img["bufferView"]]
        початок = бін + bv.get("byteOffset", 0)
        р = розмір_картинки(b[початок:початок + 64 * 1024])
        if р:
            сторона = max(сторона, *р)
    return трикутники, сторона


def новий_запис(відн: str, шлях: Path) -> dict:
    назва = шлях.stem
    частини = Path(відн).parts
    пакет = частини[1]
    тека = частини[3] if len(частини) > 4 else ""
    з = {"path": відн, "version": "1", "date": дата_появи(шлях), "by": "автор гри", "checked": date.today().isoformat(), "rawInRepo": True}
    if шлях.suffix == ".glb":
        ключ = "/".join(Path(*частини[4:]).with_suffix("").parts)
        з["kind"] = "model"
        if назва in КЛАСИ and "/" not in ключ:
            з.update(title=f"Герой: {КЛАСИ[назва]}", usedIn="герой гравця", source="pipeline",
                     tool=f"{ГЕНЕРАТОР} → {TRELLIS} → rig_class.py (Blender) → optimize_glb.py", prompt=f"sheet-{назва}")
        elif ключ.startswith("prop-"):
            карта = ключ.split("/")[0][5:]
            з.update(title=f"Предмет: {ВОРОГИ.get(назва, назва)} ({КАРТИ.get(карта, карта)})", usedIn=f"арена карти «{КАРТИ.get(карта, карта)}»",
                     source="pipeline", tool=f"FLUX.1-schnell → {TRELLIS} → bake_enemy.py", prompt=ключ)
        elif "/" in ключ:
            карта = ключ.split("/")[0]
            з.update(title=f"Ворог: {ВОРОГИ.get(назва, назва)} ({КАРТИ.get(карта, карта)})", usedIn=f"вороги карти «{КАРТИ.get(карта, карта)}»",
                     source="pipeline", tool=f"FLUX.1-schnell → {TRELLIS} → bake_enemy.py", prompt=ключ)
        else:
            з.update(title=f"{'Головний бос' if назва == 'core' else 'Ворог'}: {ВОРОГИ.get(назва, назва)} (Станція)",
                     usedIn="головний бос Станції" if назва == "core" else "вороги карти «Станція»",
                     source="pipeline", tool=f"{ГЕНЕРАТОР} → {TRELLIS} → bake_enemy.py", prompt=назва)
        з.update(license="unclear", commercial="unclear", notes="ліцензія не з'ясована, див. S-11 (список асетів, розділ 7)")
    elif тека == "textures":
        з.update(kind="texture", title=f"Текстура: {назва}", usedIn="арена", source="external-generator",
                 tool=f"{ГЕНЕРАТОР} → process_textures.py", license="unclear", commercial="unclear",
                 notes="умови генератора не перевірено, див. S-11")
    elif тека == "classes":
        з.update(kind="portrait", title=f"Портрет: {КЛАСИ.get(назва, назва)}",
                 usedIn="вибір класу на пульті" if пакет == "controller" else "слоти лобі", source="external-generator",
                 tool=f"{ГЕНЕРАТОР} → cut_sheets.py", prompt=f"portrait-{назва}", license="unclear", commercial="unclear",
                 notes="умови генератора не перевірено, див. S-11")
    elif тека == "voice":
        з.update(kind="voice", title=f"Фраза: {ФРАЗИ.get(назва, назва)}", usedIn="голос матчу", source="own-recording", author="автор гри",
                 tool="запис у браузері (record.html) → scripts/voice/process.sh", license="own", commercial="yes")
    elif тека == "fonts":
        сім = "Inter" if назва.startswith("inter") else "Exo 2"
        автор = "Rasmus Andersson" if сім == "Inter" else "Natanael Gama"
        з.update(kind="font", title=f"Шрифт {сім} ({назва.split('-')[1]})", usedIn="текст екрана", source="library",
                 sourceUrl="https://fonts.google.com/specimen/" + сім.replace(" ", "+"), author=автор,
                 license="OFL-1.1", licenseUrl="https://openfontlicense.org", attribution=f"Шрифт {сім} — {автор}, SIL Open Font License 1.1",
                 commercial="yes", version="1.1")
    elif шлях.suffix in (".png", ".svg") and назва.startswith("icon"):
        з.update(kind="icon", title=f"Значок застосунку ({назва})", usedIn="значок вебзастосунку" + (" пульта" if пакет == "controller" else " екрана"),
                 source="own-code", license="own", commercial="yes")
    else:
        з.update(kind="image", title=назва, usedIn="unused", source="own-code", license="own", commercial="yes")
    return з


def головна() -> None:
    стар = json.loads(РЕЄСТР.read_text(encoding="utf-8")) if РЕЄСТР.exists() else {}
    за_шляхом = {з["path"]: з for з in стар.get("assets", [])}
    нові = []
    for тека in ТЕКИ:
        for шлях in sorted(тека.rglob("*")):
            if not шлях.is_file() or шлях.name in ПОЗА or шлях.name.startswith("OFL-") or шлях.name.startswith("."):
                continue
            відн = шлях.relative_to(КОРІНЬ).as_posix()
            з = за_шляхом.get(відн) or новий_запис(відн, шлях)
            з["bytes"] = шлях.stat().st_size
            if шлях.suffix == ".glb":
                з["triangles"], з["texturePx"] = модель(шлях)
            нові.append(з)
    for відн, вид, назва, де in КОД:
        шлях = КОРІНЬ / відн
        з = за_шляхом.get(відн) or {
            "path": відн, "kind": вид, "title": назва, "usedIn": де, "version": "1", "source": "own-code",
            "license": "own", "commercial": "yes", "rawInRepo": True, "date": дата_появи(шлях), "by": "автор гри",
            "checked": date.today().isoformat(),
        }
        з["bytes"] = шлях.stat().st_size
        нові.append(з)
    вихід = {
        "_about": стар.get("_about", "Реєстр асетів гри (пункт 1.1-21; формат — список асетів, розділ 8). Оновлює scripts/assets_registry.py; перевіряє перевірка.py."),
        "_source": стар.get("_source", "файли packages/*/public і модулі синтезу звуку; дати — з історії git"),
        "assets": нові,
    }
    РЕЄСТР.write_text(json.dumps(вихід, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"записів: {len(нові)}")


if __name__ == "__main__":
    головна()
