#!/usr/bin/env python3
"""Перевірка даних і документів «Горизонту». Лише стандартна бібліотека Python.

Запуск із кореня репозиторію:
    python3 -I docs/документи/дані/перевірка.py            # перевірити
    python3 -I docs/документи/дані/перевірка.py --оновити  # переписати автотаблиці в документах
    python3 -I docs/документи/дані/перевірка.py --дані <тека>  # перевірити іншу теку даних

Що перевіряється:
  1. канон не змінено: відбиток авторської частини docs/PROMPT.md і числа правил канону;
  2. кожен блок даних має `_source`;
  3. інваріанти прогресії чинної гри й пропозицій;
  4. автотаблиці документів збігаються з даними (числа в документах — лише з дані/*.json);
  5. ідентифікатори (R, TC, RISK, D, Q, P, K, S, голосові фрази) визначені й не дублюються;
  6. посилання на файли ведуть на наявні файли;
  7. немає слів, змішаних із латиниці й кирилиці, і застарілих формулювань;
  8. реєстр асетів (асети.json) збігається з файлами packages/*/public (пункт 1.1-21).
"""
import argparse
import hashlib
import json
import math
import re
import sys
from pathlib import Path

ТУТ = Path(__file__).resolve().parent
КОРІНЬ = ТУТ.parents[2]
ДОКУМЕНТИ = ТУТ.parent
ПОМИЛКИ = []
ПОПЕРЕДЖЕННЯ = []


def помилка(розділ, текст):
    ПОМИЛКИ.append(f"[{розділ}] {текст}")


def попередження(розділ, текст):
    ПОПЕРЕДЖЕННЯ.append(f"[{розділ}] {текст}")


def js_round(x):
    """Math.round з JavaScript: половина — вгору."""
    return math.floor(x + 0.5)


def ч(x):
    """Число для таблиці: без зайвих нулів, кома — як у коді (крапка)."""
    if isinstance(x, bool):
        return "так" if x else "ні"
    if isinstance(x, float):
        if x == int(x):
            return str(int(x))
        return f"{x:.3f}".rstrip("0").rstrip(".")
    return str(x)


# ---------------------------------------------------------------- дані


def читати_дані(тека):
    дані = {}
    for шлях in sorted(тека.glob("*.json")):
        try:
            дані[шлях.name] = json.loads(шлях.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            помилка("дані", f"{шлях.name}: не JSON ({e})")
    for назва in ("гра.json", "мета.json", "канон.json"):
        if назва not in дані:
            помилка("дані", f"немає файла {назва}")
    return дані


def взяти(обʼєкт, шлях):
    """Значення за шляхом 'a.b.0.c'. Немає — KeyError."""
    for крок in шлях.split("."):
        if isinstance(обʼєкт, list):
            обʼєкт = обʼєкт[int(крок)]
        elif isinstance(обʼєкт, dict):
            обʼєкт = обʼєкт[крок]
        else:
            raise KeyError(шлях)
    return обʼєкт


def ключі(d):
    return [k for k in d if not k.startswith("_")]


def перевірити_джерела(дані):
    for файл, вміст in дані.items():
        if not isinstance(вміст, dict):
            помилка("джерела", f"{файл}: верхній рівень має бути обʼєктом")
            continue
        if "_about" not in вміст:
            помилка("джерела", f"{файл}: немає поля _about")
        for імʼя, блок in вміст.items():
            if імʼя.startswith("_") or not isinstance(блок, dict):
                continue
            if "_source" not in блок and "_source" not in вміст:
                помилка("джерела", f"{файл}: блок «{імʼя}» без _source")


# ---------------------------------------------------------------- реєстр асетів

АСЕТИ_ТЕКИ = ("packages/screen/public", "packages/controller/public")
АСЕТИ_ПОЗА = {"manifest.json", "manifest.webmanifest"}
АСЕТИ_ПОЛЯ = ("path", "kind", "title", "usedIn", "version", "source", "license", "commercial", "rawInRepo", "date", "by", "checked", "bytes")
АСЕТИ_ЛІЦЕНЗІЇ = re.compile(r"^(CC0-1\.0|CC-BY-[0-9.]+|OFL-1\.1|MIT|ISC|own|unclear)$")
АСЕТИ_ВИДИ = {"model", "texture", "portrait", "voice", "font", "icon", "sound", "music", "image"}
АСЕТИ_ДЖЕРЕЛА = {"pipeline", "library", "own-recording", "own-code", "own-drawing", "external-generator"}


def перевірити_асети(дані):
    """Список асетів, розділ 8.3: кожен файл public — рівно один запис; без commercial = no."""
    Р = "асети"
    реєстр = дані.get("асети.json")
    if реєстр is None:
        помилка(Р, "немає реєстру асети.json (python3 -I scripts/assets_registry.py)")
        return
    записи = реєстр.get("assets", [])
    шляхи = [з.get("path") for з in записи]
    for шлях in {ш for ш in шляхи if шляхи.count(ш) > 1}:
        помилка(Р, f"{шлях}: більше одного запису")
    за_шляхом = {з.get("path"): з for з in записи}
    файли = set()
    for тека in АСЕТИ_ТЕКИ:
        for ш in (КОРІНЬ / тека).rglob("*"):
            if ш.is_file() and ш.name not in АСЕТИ_ПОЗА and not ш.name.startswith(("OFL-", ".")):
                файли.add(ш.relative_to(КОРІНЬ).as_posix())
    for шлях in sorted(файли - set(за_шляхом)):
        помилка(Р, f"{шлях}: файла немає в реєстрі (python3 -I scripts/assets_registry.py)")
    for з in записи:
        шлях = з.get("path", "?")
        ф = КОРІНЬ / шлях
        if not ф.is_file():
            помилка(Р, f"{шлях}: запис є, файла немає")
            continue
        for поле in АСЕТИ_ПОЛЯ:
            if поле not in з:
                помилка(Р, f"{шлях}: немає поля {поле}")
        if з.get("kind") not in АСЕТИ_ВИДИ:
            помилка(Р, f"{шлях}: невідомий kind {з.get('kind')}")
        if з.get("source") not in АСЕТИ_ДЖЕРЕЛА:
            помилка(Р, f"{шлях}: невідоме source {з.get('source')}")
        if not АСЕТИ_ЛІЦЕНЗІЇ.match(str(з.get("license", ""))):
            помилка(Р, f"{шлях}: ліцензія {з.get('license')} не з дозволених (список асетів, розділ 6)")
        if з.get("commercial") == "no":
            помилка(Р, f"{шлях}: commercial = no — у грі заборонено")
        if з.get("source") == "library" and not (з.get("sourceUrl") and з.get("licenseUrl")):
            помилка(Р, f"{шлях}: асет із бібліотеки без sourceUrl чи licenseUrl")
        if з.get("kind") == "model" and not (з.get("triangles") and з.get("texturePx") is not None):
            помилка(Р, f"{шлях}: модель без triangles чи texturePx")
        if з.get("bytes") != ф.stat().st_size:
            помилка(Р, f"{шлях}: розмір у реєстрі {з.get('bytes')}, у файла {ф.stat().st_size} (python3 -I scripts/assets_registry.py)")


# ---------------------------------------------------------------- канон


def відбиток_канону():
    текст = (КОРІНЬ / "docs" / "PROMPT.md").read_text(encoding="utf-8")
    канон = текст.split("\n# Пропозиції команди")[0].rstrip()
    if канон.endswith("---"):
        канон = канон[:-3].rstrip()
    return hashlib.sha256(канон.encode("utf-8")).hexdigest()


def одна_перевірка(дані, п):
    файл = дані.get(п["file"])
    if файл is None:
        return f"немає файла {п['file']}"
    try:
        v = взяти(файл, п["path"])
    except (KeyError, IndexError, ValueError):
        return f"немає шляху {п['file']}#{п['path']}"
    оп, очік = п["op"], п["value"]
    try:
        if оп == "eq":
            гаразд = v == очік
        elif оп == "gt":
            гаразд = v > очік
        elif оп == "lt":
            гаразд = v < очік
        elif оп == "between":
            гаразд = очік[0] <= v <= очік[1]
        elif оп == "len":
            гаразд = len(v) == очік
        elif оп == "keys":
            гаразд = sorted(ключі(v)) == sorted(очік)
        elif оп == "has_keys":
            гаразд = all(k in v for k in очік)
        elif оп == "no_keys":
            гаразд = not any(k in v for k in очік)
        elif оп == "all_gt":
            гаразд = all(x > очік for x in v)
        elif оп == "gt_path":
            гаразд = v > взяти(файл, очік)
        elif оп == "lt_path":
            гаразд = v < взяти(файл, очік)
        elif оп == "max_of":
            голова, хвіст = очік.split(".*.")
            решта = [взяти(x, хвіст) for k, x in взяти(файл, голова).items() if not k.startswith("_")]
            гаразд = v == max(решта)
        else:
            return f"невідома операція {оп}"
    except (KeyError, IndexError, TypeError) as e:
        return f"не вдалося порівняти {п['path']} ({e})"
    return None if гаразд else f"{п['file']}#{п['path']} = {v!r}, очікується {оп} {очік!r}"


def перевірити_канон(дані, звіряти_відбиток=True):
    канон = дані.get("канон.json")
    if not канон:
        return
    if звіряти_відбиток and канон.get("sha256") != відбиток_канону():
        помилка("канон", "авторську частину docs/PROMPT.md змінено: відбиток не збігається з канон.json")
    ids = set()
    for правило in канон["rules"]:
        if правило["id"] in ids:
            помилка("канон", f"{правило['id']} повторюється")
        ids.add(правило["id"])
        for п in правило.get("checks", []):
            вада = одна_перевірка(дані, п)
            if вада:
                помилка("канон", f"{правило['id']}: {вада}")


# ---------------------------------------------------------------- розрахунки


def кількість_у_групі(гра, тип, база, бійців, пресет="normal"):
    """packages/sim/src/systems/waves.ts: кількість ворогів у групі."""
    if тип in ("foreman", "core"):
        return база
    mods = гра["difficulty"][пресет]
    мн = гра["scaling"]["playerCountMul"][min(бійців, 4)] * mods["enemyCount"]
    if тип in гра["enemies"]["airTypes"]:
        мн *= mods["droneRate"]
    return max(1, js_round(база * мн))


def розмір_рою(гра, пресет="normal"):
    return max(1, js_round(гра["enemies"]["swarm"]["count"] * гра["difficulty"][пресет]["swarmSize"]))


def дохід_хвилі(гра, хвиля, бійців, пресет="normal"):
    """Деталі, що випадають за хвилю (без викликаних босами підкріплень)."""
    разом = 0.0
    for група in хвиля["groups"]:
        тип = група["type"]
        n = кількість_у_групі(гра, тип, група["count"], бійців, пресет)
        if тип == "swarm":
            n *= розмір_рою(гра, пресет)
        разом += n * гра["enemies"][тип]["parts"]
    return разом * хвиля["partsMul"]


def хвилі_матчу(гра):
    """Хвилі матчу за замовчуванням у порядку гри (без нескінченного режиму)."""
    звичайні = iter(гра["waves"]["balance"])
    out = []
    for вид in гра["waves"]["order"]:
        out.append(гра["waves"][вид] if вид in ("foreman", "core") else next(звичайні))
    return out


def ціна_дерева(гра):
    u = гра["upgrades"]
    return sum(u["weapon"]["prices"]) + sum(u["armor"]["prices"]) + sum(u["ability"]["prices"])


def мінімум_підйому(гра, хвиля):
    r = гра["revive"]
    return min(r["minCap"], r["minBase"] + r["minPerWave"] * хвиля)


def досвід_на_рівень(проп, рівень):
    """Досвід, потрібний для переходу з рівня `рівень` на наступний (пропозиція P-03)."""
    x = проп["crew"]["xpPerLevel"]
    return min(x["cap"], x["base"] + x["step"] * (рівень - 1))


def загроза(проп, рівень):
    """Множники рівня загрози (пропозиція P-02): таблиця до останнього рядка, далі — формула."""
    t = проп["threat"]
    рядки = t["levels"]
    if рівень <= len(рядки):
        return рядки[рівень - 1]
    останній = dict(рядки[-1])
    зайві = рівень - len(рядки)
    стелі = t["beyond"].get("caps", {})
    for поле, крок in t["beyond"]["perLevel"].items():
        значення = останній[поле] + крок * зайві
        if поле in стелі:
            значення = min(стелі[поле], значення)
        останній[поле] = round(значення, 4)
    останній["level"] = рівень
    останній["adds"] = t["beyond"]["adds"]
    return останній


# ---------------------------------------------------------------- інваріанти


def строго_зростає(xs):
    return all(a < b for a, b in zip(xs, xs[1:]))


def не_спадає(xs):
    return all(a <= b for a, b in zip(xs, xs[1:]))


def інваріанти_гри(дані):
    гра = дані.get("гра.json")
    if not гра:
        return
    Р = "інваріанти"
    u = гра["upgrades"]
    for гілка in ("weapon", "armor", "ability"):
        if not строго_зростає(u[гілка]["prices"]):
            помилка(Р, f"ціни гілки {гілка} мають строго зростати")
        if len(u[гілка]["prices"]) != u["maxLevel"]:
            помилка(Р, f"у гілці {гілка} цін не стільки, скільки рівнів")
    if u["overflow"]["basePrice"] <= max(u["weapon"]["prices"]):
        помилка(Р, "перший додатковий рівень «Без кінця» має коштувати більше за третій рівень")
    if u["overflow"]["priceStep"] <= 0:
        помилка(Р, "ціна додаткових рівнів має зростати")
    if u["overflow"]["damagePerLevel"] >= u["weapon"]["damagePerLevel"]:
        помилка(Р, "додатковий рівень зброї має давати менше за звичайний")
    r = гра["revive"]
    if not (0 < r["minBase"] <= r["minCap"] <= r["maxCost"]):
        помилка(Р, "ціна підйому: minBase ≤ minCap ≤ maxCost")
    if u["medkit"]["price"] >= u["weapon"]["prices"][0]:
        помилка(Р, "лікування має бути дешевшим за перше покращення")
    s = гра["scaling"]
    for поле in ("playerCountMul", "bossHpMul", "enemyHpMul"):
        if not не_спадає(s[поле]):
            помилка(Р, f"{поле} не має спадати з числом бійців")
    d = гра["difficulty"]
    for поле in ключі(d["normal"]):
        if not (d["easy"][поле] <= d["normal"][поле] <= d["hard"][поле]):
            помилка(Р, f"пресети: {поле} має йти легко ≤ нормально ≤ важко")
    if any(v != 1 for k, v in d["normal"].items() if k != "swarmSize"):
        помилка(Р, "«Нормально» — множники 1 (крім розміру рою)")
    хвилі = хвилі_матчу(гра)
    if хвилі[-1].get("boss") != "core":
        помилка(Р, "матч має закінчуватися Ядром")
    # Економіка: повне дерево не купується до боса навіть у теорії (запас 5 %).
    дохід = sum(дохід_хвилі(гра, w, 1) for w in хвилі[:-1])
    дерево = ціна_дерева(гра)
    if дохід > дерево * 1.05:
        помилка(Р, f"одинак збирає до Ядра {ч(дохід)} деталей — більше за дерево {дерево} + 5 %")
    if дохід < дерево * 0.6:
        помилка(Р, f"одинак збирає до Ядра лише {ч(дохід)} деталей — менше 60 % дерева {дерево}")
    # Перша покупка можлива не раніше паузи після другої хвилі й не пізніше третьої.
    перша = min(u["weapon"]["prices"][0], u["armor"]["prices"][0])
    if дохід_хвилі(гра, хвилі[0], 1) >= перша:
        помилка(Р, "після першої хвилі одинак уже може купити покращення (навчальна хвиля)")
    if sum(дохід_хвилі(гра, w, 1) for w in хвилі[:3]) < перша:
        помилка(Р, "після третьої хвилі одинак ще не може нічого купити")
    for клас, c in гра["classes"].items():
        if клас.startswith("_"):
            continue
        if c["weapon"]["range"] <= 0 or c["weapon"]["rate"] <= 0:
            помилка(Р, f"клас {клас}: дальність і темп стрільби мають бути додатними")
    for карта, m in гра["maps"].items():
        if карта.startswith("_"):
            continue
        if m["airlocks"] != 4 or m["playerSpawns"] != 4:
            помилка(Р, f"карта {карта}: спільний скелет — 4 ворота й 4 старти")
        for зона in m["slowZones"]:
            if not (0 < зона["mul"] < 1):
                помилка(Р, f"карта {карта}: зона сповільнення має множник у (0, 1)")


def інваріанти_пропозицій(дані):
    проп = дані.get("пропозиції.json")
    гра = дані.get("гра.json")
    if not проп or not гра:
        return
    Р = "пропозиції"
    # P-01 Модулі
    модулі = проп["modules"]["list"]
    ids = [m["id"] for m in модулі]
    if len(ids) != len(set(ids)):
        помилка(Р, "модулі: повтор ID")
    if len(модулі) < проп["modules"]["minCount"]:
        помилка(Р, f"модулів {len(модулі)}, потрібно не менше {проп['modules']['minCount']}")
    класи = set(ключі(гра["classes"])) - {"kid"}
    for m in модулі:
        if m["class"] not in класи | {"any"}:
            помилка(Р, f"модуль {m['id']}: невідомий клас {m['class']}")
        if m["rarity"] not in проп["modules"]["rarityWeights"]:
            помилка(Р, f"модуль {m['id']}: невідома рідкість {m['rarity']}")
        if m.get("power", 0) > проп["modules"]["maxPower"]:
            помилка(Р, f"модуль {m['id']}: сила {m['power']} понад стелю {проп['modules']['maxPower']}")
        for інший in m.get("excludes", []):
            if інший not in ids:
                помилка(Р, f"модуль {m['id']}: виключає невідомий {інший}")
    for клас in класи:
        свої = [m for m in модулі if m["class"] == клас]
        if len(свої) < проп["modules"]["minPerClass"]:
            помилка(Р, f"клас {клас}: класових модулів {len(свої)}, потрібно ≥ {проп['modules']['minPerClass']}")
    за_ід = {m["id"]: m for m in модулі}
    for m in модулі:
        for інший in m.get("excludes", []):
            if інший in за_ід and m["id"] not in за_ід[інший].get("excludes", []):
                помилка(Р, f"модулі {m['id']} і {інший}: несумісність має бути взаємною")
    скільки = проп["modules"]["perMatch"]
    for клас in класи:
        доступні = sorted((m.get("power", 0) for m in модулі if m["class"] in (клас, "any") and клас not in m.get("notFor", [])), reverse=True)
        if round(sum(доступні[:скільки]), 4) > проп["modules"]["maxTotalPower"]:
            помилка(Р, f"клас {клас}: {скільки} найсильніші модулі разом дають {ч(sum(доступні[:скільки]))} понад стелю {проп['modules']['maxTotalPower']}")
        if len(доступні) < скільки * проп["modules"]["cardsPerOffer"]:
            помилка(Р, f"клас {клас}: модулів {len(доступні)} — замало на {скільки} вибори по {проп['modules']['cardsPerOffer']} картки")
    # P-02 Рівень загрози
    рівні = проп["threat"]["levels"]
    if [r["level"] for r in рівні] != list(range(1, len(рівні) + 1)):
        помилка(Р, "рівні загрози мають іти 1, 2, 3… без пропусків")
    for поле in проп["threat"]["beyond"]["perLevel"]:
        ряд = [загроза(проп, n)[поле] for n in range(1, len(рівні) + 21)]
        if not не_спадає(ряд):
            помилка(Р, f"рівень загрози: {поле} не має спадати")
        if проп["threat"]["beyond"]["perLevel"][поле] <= 0:
            помилка(Р, f"рівень загрози: після таблиці {поле} має зростати (прогресія без стелі)")
    попередній = dict(проп["threat"]["base"])
    for r in рівні:
        змінено = [k for k in попередній if r[k] != попередній[k]]
        if not змінено or (len(змінено) > 1 and set(змінено) != {"droneRate", "swarmSize"}):
            помилка(Р, f"рівень загрози {r['level']}: має змінювати рівно один крок, а змінює {змінено}")
        if any(r[k] < попередній[k] for k in попередній):
            помилка(Р, f"рівень загрози {r['level']}: множник спадає")
        попередній = {k: r[k] for k in попередній}
    найбільша_шкода = max(v for e in гра["enemies"].values() if isinstance(e, dict) for k, v in e.items() if k.lower().endswith("damage") and isinstance(v, (int, float)))
    найменше_здоровʼя = min(c["hp"] for k, c in гра["classes"].items() if isinstance(c, dict) and "hp" in c and k != "kid")
    for n in list(range(1, len(рівні) + 1)) + [50, 200]:
        r = загроза(проп, n)
        if найбільша_шкода * r["enemyDamage"] >= найменше_здоровʼя:
            помилка(Р, f"рівень загрози {n}: удар {ч(найбільша_шкода * r['enemyDamage'])} вбиває з повного здоровʼя ({найменше_здоровʼя})")
        if r["enemySpeed"] > 1.1 or r["enemyCount"] > 1.4:
            помилка(Р, f"рівень загрози {n}: швидкість або кількість понад стелю")
    for r in рівні:
        for режим in r.get("modifiers", []):
            if режим not in гра["session"]["modifiers"]:
                помилка(Р, f"рівень загрози {r['level']}: невідомий режим {режим}")
    # P-03 Рівень екіпажу
    xp = проп["crew"]["xpPerLevel"]
    ряд = [досвід_на_рівень(проп, n) for n in range(1, 200)]
    if not не_спадає(ряд) or xp["base"] <= 0 or xp["step"] < 0 or xp["cap"] < xp["base"]:
        помилка(Р, "досвід на рівень має бути додатним і не спадати")
    m = проп["crew"]["xpPerMatch"]
    поразка = m["base"] + m["perWave"] * 1
    перемога = m["base"] + m["perWave"] * len(гра["waves"]["order"]) + m["win"]
    if xp["base"] > m["base"] + m["perWave"] * 4:
        помилка(Р, "перший рівень має бути досяжним за один програний матч до пʼятої хвилі")
    if перемога > m["cap"]:
        помилка(Р, "звичайна перемога перевищує стелю досвіду за матч")
    if поразка <= 0:
        помилка(Р, "програний матч має давати досвід (програш не порожній)")
    if перемога > sum(досвід_на_рівень(проп, n) for n in (1, 2, 3)):
        помилка(Р, "одна перемога не має давати більше трьох перших рівнів")
    if xp["cap"] / перемога > проп["crew"]["maxMatchesPerLevel"]:
        помилка(Р, f"рівень після стелі потребує понад {проп['crew']['maxMatchesPerLevel']} перемог")
    нагороди = проп["crew"]["rewards"]
    if [x["level"] for x in нагороди] != sorted({x["level"] for x in нагороди}):
        помилка(Р, "нагороди рівня екіпажу: рівні мають зростати без повторів")
    for x in нагороди:
        if x["kind"] not in проп["crew"]["rewardKinds"]:
            помилка(Р, f"нагорода рівня {x['level']}: вид {x['kind']} не косметичний")
    # P-04 Бестіарій
    for група, пороги in проп["bestiary"]["tiers"].items():
        if група.startswith("_"):
            continue
        if not строго_зростає(пороги) or пороги[0] != 1:
            помилка(Р, f"бестіарій, {група}: пороги мають починатися з 1 і строго зростати")
    очік_карток = len(ключі(гра["maps"])) * len([k for k in ключі(гра["enemies"]) if isinstance(гра["enemies"][k], dict) and "hp" in гра["enemies"][k]])
    if проп["bestiary"]["cards"] != очік_карток:
        помилка(Р, f"бестіарій: карток {проп['bestiary']['cards']}, а ворогів на картах {очік_карток}")
    # P-05 Майстерність
    май = проп["mastery"]
    if май["total"] != len(май["classes"]) * len(май["maps"]) * len(май["stars"]):
        помилка(Р, "майстерність: загальна кількість зірок не збігається з таблицею")
    if sorted(май["maps"]) != sorted(ключі(гра["maps"])):
        помилка(Р, "майстерність: карти не збігаються з картами гри")
    if "kid" in май["classes"] or not set(май["classes"]) <= set(ключі(гра["classes"])):
        помилка(Р, "майстерність: лише бойові класи гри")
    # P-06, P-07 Стадії
    for місце, опис in проп["stages"]["places"].items():
        пороги = [x["need"] for x in опис["list"]]
        if пороги[0] != 0 or not строго_зростає(пороги):
            помилка(Р, f"стадії «{місце}»: пороги з нуля й строго зростають")
    # P-09 Контракти тижня
    тижневі = проп["weekly"]["list"]
    if len({c["id"] for c in тижневі}) != len(тижневі):
        помилка(Р, "контракти тижня: повтор ID")
    if len(тижневі) < проп["weekly"]["minCount"]:
        помилка(Р, f"контрактів тижня {len(тижневі)}, потрібно ≥ {проп['weekly']['minCount']}")
    if проп["weekly"]["perWeek"] > len(тижневі):
        помилка(Р, "контрактів на тиждень більше, ніж у переліку")
    # P-13, P-14
    слабкі = проп["coreWeakSpots"]["phases"]
    if [x["phase"] for x in слабкі] != [1, 2, 3]:
        помилка(Р, "слабкі місця Ядра: три фази")
    for x in слабкі:
        if not (1 < x["damageMul"] <= проп["coreWeakSpots"]["maxDamageMul"]):
            помилка(Р, f"слабке місце фази {x['phase']}: множник шкоди в (1, {проп['coreWeakSpots']['maxDamageMul']}]")
    кап = проп["capsules"]
    втрата = round(кап["share"] * (1 - кап["unclaimedMul"]), 4)
    if not (0.5 <= кап["share"] <= 1):
        помилка(Р, "капсули: через центр має проходити не менше половини деталей (K-041)")
    if втрата > кап["maxLossShare"]:
        помилка(Р, f"капсули: обережна команда втрачає {ч(втрата * 100)} % доходу — понад {ч(кап['maxLossShare'] * 100)} %")
    if not (0 < кап["unclaimedMul"] <= 1):
        помилка(Р, "капсули не додають деталей: множник залишку в межах (0, 1]")
    мапи = set(ключі(гра["maps"]))
    if set(ключі(кап["points"])) != мапи:
        помилка(Р, "капсули: місця падіння мають бути для кожної карти")
    for мапа, точки in кап["points"].items():
        if isinstance(точки, list):
            for x, y in точки:
                if not (3.5 <= (x * x + y * y) ** 0.5 <= 9):
                    помилка(Р, f"капсули, {мапа}: точка ({x}, {y}) поза кільцем 3.5–9 м від центру")
    сл = проп["coreWeakSpots"]
    if round(1 - сл["shieldPerTurret"] * гра["enemies"]["core"]["wallTurrets"], 4) < сл["minDamageMul"]:
        помилка(Р, "щит Ядра з усіма турелями опускає шкоду нижче за дозволений мінімум (Ядро не буває невразливим)")
    # Сезони без тиску
    for сезон in проп["seasons"]["list"]:
        if сезон.get("expires") is not False:
            помилка(Р, f"сезон {сезон['id']}: нагороди не мають згоряти (expires: false)")
    # Фрази: нові ID не перетинаються з записаними
    фрази = дані.get("фрази.json")
    if фрази:
        записані = set(json.loads((КОРІНЬ / "scripts/voice/lines.json").read_text(encoding="utf-8")))
        нові = [f["id"] for f in фрази["new"]["list"]]
        if len(нові) != len(set(нові)):
            помилка(Р, "нові фрази: повтор ID")
        for i in нові:
            if i in записані:
                помилка(Р, f"нова фраза {i} вже є в scripts/voice/lines.json")


# ---------------------------------------------------------------- автотаблиці


def таблиця(заголовки, рядки):
    out = ["| " + " | ".join(заголовки) + " |", "| " + " | ".join("---" for _ in заголовки) + " |"]
    for р in рядки:
        out.append("| " + " | ".join(ч(x) for x in р) + " |")
    return "\n".join(out)


def склад(гра, імена, total):
    return ", ".join(f"{ч(n)} × {імена['enemies'][t]}" for t, n in total.items())


def т_канон(д):
    return таблиця(
        ["ID", "Розділ сценарію", "Правило", "Стан", "Поправка"],
        [[r["id"], r["section"], r["text"], r["status"], r.get("amendment", "—")] for r in д["канон.json"]["rules"]],
    )


def т_класи(д):
    г, імена = д["гра.json"], д["мета.json"]["names"]
    рядки = []
    for k in ключі(г["classes"]):
        c = г["classes"][k]
        w = c["weapon"]
        hp = "не падає" if c.get("armored") else c["hp"]
        рядки.append([імена["classes"][k], f"`{k}`", hp, f"{ч(w['damage'])} × {w['pellets']}" if w["pellets"] > 1 else w["damage"],
                      w["rate"], w["range"], round(w["damage"] * w["pellets"] * w["rate"], 1),
                      c["abilityCooldown"] if c["abilityCooldown"] else "—"])
    return таблиця(["Клас", "ID", "Здоровʼя", "Шкода за постріл", "Пострілів/с", "Дальність, м", "Шкода/с по одній цілі", "Перезарядка здібності, с"], рядки)


def т_здібності(д):
    a, b = д["гра.json"]["abilities"], д["гра.json"]["upgrades"]["abilityBoost"]
    return таблиця(
        ["Клас", "Здібність", "Числа", "Посилення третього рівня"],
        [
            ["Штурмовик", "Перевантаження", f"×{ч(a['overload']['rateMul'])} скорострільність {ч(a['overload']['duration'])} с, потім {ч(a['overload']['overheat'])} с без стрільби", f"{ч(b['overloadDuration'])} с"],
            ["Інженер", "Щит-сфера", f"радіус {ч(a['shield']['radius'])} м, поглинає {ч(a['shield']['hp'])} шкоди, {ч(a['shield']['duration'])} с", f"{ч(b['shieldHp'])} шкоди, радіус {ч(b['shieldRadius'])} м"],
            ["Медик", "Лікувальне поле", f"радіус {ч(a['healField']['radius'])} м, +{ч(a['healField']['perSecond'])} здоровʼя/с, {ч(a['healField']['duration'])} с", f"+{ч(b['healPerSecond'])} здоровʼя/с"],
            ["Технік", "ЕМІ", f"радіус {ч(a['emp']['radius'])} м, глушить {ч(a['emp']['stun'])} с (Прораба — {ч(round(a['emp']['stun'] * a['emp']['bossStunMul'], 2))} с)", f"радіус {ч(b['empRadius'])} м"],
        ],
    )


def т_вороги(д):
    г, імена = д["гра.json"], д["мета.json"]["names"]
    порядок = ["scout", "gunner", "wasp", "shell", "kamikaze", "spider", "repairer", "sniper", "turret", "swarm", "foreman", "core"]
    рядки = []
    for k in порядок:
        e = г["enemies"][k]
        вид = "дрон" if k in г["enemies"]["airTypes"] else ("бос" if k in ("foreman", "core") else "наземний")
        рядки.append([імена["enemies"][k], f"`{k}`", вид, e["hp"], e["speed"], e["damage"], e["parts"], e["threat"]])
    return таблиця(["Ворог", "ID", "Вид", "Здоровʼя", "Швидкість, м/с", "Шкода", "Деталей", "Вага для автоприцілу"], рядки)


def т_назви_ворогів(д):
    імена = д["мета.json"]["names"]
    карти = ["desert", "ice", "forest"]
    return таблиця(
        ["ID", "Станція"] + [імена["maps"][m] for m in карти],
        [[f"`{k}`", v] + [імена["enemiesByMap"][m][k] for m in карти] for k, v in імена["enemies"].items()],
    )


def т_хвилі(д):
    г, імена = д["гра.json"], д["мета.json"]["names"]
    рядки, n = [], 0
    for w in хвилі_матчу(г):
        if w.get("boss") == "foreman":
            назва = "Міні-бос"
        elif w.get("boss") == "core":
            назва = "Бос"
        else:
            n += 1
            назва = str(n)
        рядки.append([назва, склад(г, імена, w["total"]), w["pause"], w["speedMul"], w["partsMul"],
                      дохід_хвилі(г, w, 1), дохід_хвилі(г, w, 2), дохід_хвилі(г, w, 4)])
    return таблиця(["Хвиля", "Склад для одного бійця", "Пауза перед, с", "Множник швидкості", "Множник деталей",
                    "Деталей, 1 боєць", "Деталей, 2 бійці", "Деталей, 4 бійці"], рядки)


def т_економіка(д):
    г = д["гра.json"]
    хвилі = хвилі_матчу(г)[:-1]
    дерево = ціна_дерева(г)
    рядки = []
    for бійців in (1, 2, 3, 4):
        разом = sum(дохід_хвилі(г, w, бійців) for w in хвилі)
        на_бійця = разом / бійців
        рядки.append([бійців, г["scaling"]["playerCountMul"][бійців], разом, round(на_бійця, 1), f"{js_round(на_бійця / дерево * 100)} %"])
    return таблиця(["Бійців", "Множник кількості ворогів", "Деталей до Ядра разом", "На одного бійця", f"Частка дерева ({дерево})"], рядки)


def т_покращення(д):
    u = д["гра.json"]["upgrades"]
    return таблиця(
        ["Покращення", "ID", "Рівень 1", "Рівень 2", "Рівень 3", "Разом", "Ефект за рівень"],
        [
            ["Зброя", "`weapon`", *u["weapon"]["prices"], sum(u["weapon"]["prices"]), f"+{ч(u['weapon']['damagePerLevel'] * 100)} % шкоди"],
            ["Броня", "`armor`", *u["armor"]["prices"], sum(u["armor"]["prices"]), f"+{ч(u['armor']['hpPerLevel'])} здоровʼя"],
            ["Здібність", "`ability`", *u["ability"]["prices"], sum(u["ability"]["prices"]), f"−{ч(u['ability']['cooldownPerLevel'] * 100)} % перезарядки"],
            ["Лікування (раз за паузу)", "`medkit`", u["medkit"]["price"], "—", "—", u["medkit"]["price"], f"+{ч(u['medkit']['heal'])} здоровʼя"],
            ["Усе дерево", "—", "—", "—", "—", ціна_дерева(д["гра.json"]), "—"],
        ],
    )


def т_підйом(д):
    г = д["гра.json"]
    r = г["revive"]
    рядки = [[w, мінімум_підйому(г, w), ч(мінімум_підйому(г, w) * r["medicMul"])] for w in range(1, 11)]
    return таблиця(["Номер хвилі", "Найменша ціна підйому", "Для Медика"], рядки)


def т_масштаб(д):
    s = д["гра.json"]["scaling"]
    return таблиця(["Бійців", "Кількість ворогів", "Здоровʼя звичайних ворогів", "Здоровʼя босів"],
                   [[n, f"×{ч(s['playerCountMul'][n])}", f"×{ч(s['enemyHpMul'][n])}", f"×{ч(s['bossHpMul'][n])}"] for n in (1, 2, 3, 4)])


def т_складність(д):
    d, імена = д["гра.json"]["difficulty"], д["мета.json"]["names"]
    поля = [("enemyCount", "Кількість"), ("enemyHp", "Здоровʼя"), ("enemySpeed", "Швидкість"), ("enemyDamage", "Шкода"),
            ("droneRate", "Частка дронів"), ("aggression", "Агресивність"), ("swarmSize", "Розмір рою")]
    return таблиця(["Пресет", "ID"] + [n for _, n in поля],
                   [[імена["presets"][p], f"`{p}`"] + [f"×{ч(d[p][k])}" for k, _ in поля] for p in ("easy", "normal", "hard")])


def т_карти(д):
    г, імена = д["гра.json"], д["мета.json"]["names"]
    рядки = []
    for k in ключі(г["maps"]):
        m = г["maps"][k]
        буря = f"раз на {ч(m['storm']['every'])} с, {ч(m['storm']['duration'])} с, приціл ×{ч(m['storm']['aimMul'])}" if m["storm"] else "—"
        повільно = f"{len(m['slowZones'])} (×{ч(m['slowZones'][0]['mul'])})" if m["slowZones"] else "—"
        лікує = f"{len(m['healZones'])} (+{ч(m['healZones'][0]['rate'])}/с)" if m["healZones"] else "—"
        рядки.append([імена["maps"][k], f"`{k}`", m["radius"], m["obstacles"], m["highCover"], повільно, лікує, буря,
                      "так" if m["scatterSpawns"] else "ні", "так" if m["beasts"] else "ні"])
    return таблиця(["Карта", "ID", "Радіус, м", "Перешкод", "З них високих", "Зони сповільнення", "Цілющі зони", "Буря",
                    "Розосереджена поява", "Власні атаки босів"], рядки)


def т_режими(д):
    імена = д["мета.json"]["names"]
    return таблиця(["Режим", "ID"], [[v, f"`{k}`"] for k, v in імена["modifiers"].items()])


def т_досягнення(д):
    a = д["мета.json"]["achievements"]["list"]
    return таблиця(["№", "ID", "Забарвлення (вибір вимкнено, п. 63)"], [[i + 1, f"`{x['id']}`", f"`{x['skin']}`" if x["skin"] else "—"] for i, x in enumerate(a)])


def т_контракти_дня(д):
    return таблиця(["ID", "Ціль"], [[f"`{c['id']}`", c["goal"]] for c in д["мета.json"]["contracts"]["list"]])


def т_модулі(д):
    п, імена = д["пропозиції.json"], д["мета.json"]["names"]
    рядки = []
    for m in п["modules"]["list"]:
        клас = "усі" if m["class"] == "any" else імена["classes"][m["class"]]
        рядки.append([f"`{m['id']}`", m["name"], клас, m["rarity"], m["effect"] + (" Не для одинака." if m.get("notSolo") else "") + (" Не для Техніка." if m.get("notFor") else ""), ", ".join(f"`{x}`" for x in m.get("excludes", [])) or "—"])
    return таблиця(["ID", "Назва", "Клас", "Рідкість", "Ефект", "Не поєднується з"], рядки)


def т_загроза(д):
    п, імена = д["пропозиції.json"], д["мета.json"]["names"]
    n = len(п["threat"]["levels"])
    рядки = []
    for рівень in list(range(1, n + 1)) + [n + 5, n + 10]:
        r = загроза(п, рівень)
        режими = ", ".join(імена["modifiers"][x] for x in r.get("modifiers", [])) or "—"
        тиск = r["enemyHp"] * r["enemyDamage"] * r["enemyCount"] * r["aggression"]
        рядки.append([рівень, r["adds"], f"×{ч(r['enemyHp'])}", f"×{ч(r['aggression'])}", f"×{ч(r['enemyCount'])}", f"×{ч(r['enemyDamage'])}", f"×{ч(r['droneRate'])} / {ч(r['swarmSize'])}", f"×{ч(r['enemySpeed'])}", f"{тиск:.2f}"])
    return таблиця(["Рівень", "Що додає рівень", "Здоровʼя", "Агресивність", "Кількість", "Шкода", "Дрони / Рій", "Швидкість", "Індекс тиску"], рядки)


def т_досвід(д):
    п = д["пропозиції.json"]
    нагороди = {x["level"]: x for x in п["crew"]["rewards"]}
    рядки, разом = [], 0
    for рівень in range(1, 31):
        треба = досвід_на_рівень(п, рівень)
        разом += треба
        x = нагороди.get(рівень + 1)
        рядки.append([рівень, треба, разом, x["name"] if x else "—"])
    return таблиця(["З рівня", "Досвіду до наступного", "Разом від початку", "Нагорода наступного рівня"], рядки)


def т_досвід_за_матч(д):
    п, г = д["пропозиції.json"], д["гра.json"]
    m = п["crew"]["xpPerMatch"]
    хвиль = len(г["waves"]["order"])
    повна = m["base"] + m["perWave"] * хвиль + m["miniBoss"] + m["boss"]
    return таблиця(
        ["Приклад матчу", "Розрахунок", "Досвід"],
        [
            ["Поразка на третій хвилі (пройдено дві)", f"{m['base']} + {m['perWave']} × 2", m["base"] + m["perWave"] * 2],
            ["Поразка на шостій хвилі після міні-боса (пройдено шість)", f"{m['base']} + {m['perWave']} × 6 + {m['miniBoss']}", m["base"] + m["perWave"] * 6 + m["miniBoss"]],
            ["Перемога", f"{m['base']} + {m['perWave']} × {хвиль} + {m['miniBoss']} + {m['boss']}", повна],
            ["Перемога з контрактом дня", f"{повна} + {m['dailyContract']}", повна + m["dailyContract"]],
            ["Перемога на рівні загрози 5", f"{повна} + {m['threatPerLevel']} × 5", повна + m["threatPerLevel"] * 5],
            ["Стеля за один матч", "—", m["cap"]],
        ],
    )


def т_капсули(д):
    к = д["пропозиції.json"]["capsules"]
    return таблиця(
        ["Параметр", "Значення"],
        [
            ["Частка деталей ворога, що йде у вантаж хвилі", f"{ч(к['share'] * 100)} %"],
            ["З якої хвилі", к["fromWave"]],
            ["Хвиля, у якій у вантаж іде все", к["fullShareWave"]],
            ["Перша капсула, с від початку бою хвилі", к["firstAt"]],
            ["Наступні капсули, кожні, с", к["every"]],
            ["Найменший вантаж для капсули, деталей", к["minCargo"]],
            ["Попередження перед падінням, с", к["warn"]],
            ["Життя деталей із капсули, с", к["partsLife"]],
            ["Множник залишку вантажу наприкінці хвилі", f"×{ч(к['unclaimedMul'])}"],
            ["Найбільша втрата доходу обережної команди", f"{ч(к['maxLossShare'] * 100)} %"],
            ["Ремонтна капсула в бою з головним босом, кожні, с", к["repair"]["every"]],
            ["Ремонтна капсула: здоровʼя тому, хто підібрав / усім поруч", f"{к['repair']['heal']} / {к['repair']['healNear']} у радіусі {к['repair']['radius']} м"],
        ],
    )


def т_бестіарій(д):
    t = д["пропозиції.json"]["bestiary"]["tiers"]
    назви = д["пропозиції.json"]["bestiary"]["tierNames"]
    return таблиця(["Група"] + назви, [[група] + пороги for група, пороги in t.items() if not група.startswith("_")])


def т_майстерність(д):
    m = д["пропозиції.json"]["mastery"]
    return таблиця(["Зірка", "Умова"], [[i + 1, s["name"]] for i, s in enumerate(m["stars"])])


def т_стадії(д):
    п = д["пропозиції.json"]["stages"]
    рядки = []
    for місце, опис in п["places"].items():
        for i, s in enumerate(опис["list"]):
            рядки.append([місце, i, f"{s['need']} ({опис['unit']})", s["name"]])
    return таблиця(["Місце", "Стадія", "Поріг", "Що зʼявляється"], рядки)


def т_контракти_тижня(д):
    return таблиця(["ID", "Категорія", "Завдання", "Ціль", "Одинакові"], [[f"`{c['id']}`", c["category"], c["name"], c["goal"], "так" if c["solo"] else "ні"] for c in д["пропозиції.json"]["weekly"]["list"]])


def т_сезони(д):
    return таблиця(["ID", "Сезон", "Коли", "Що змінює"], [[f"`{s['id']}`", s["name"], s["when"], s["look"]] for s in д["пропозиції.json"]["seasons"]["list"]])


def т_слабкі_місця(д):
    return таблиця(["Фаза", "Слабке місце", "Вікно, с", "Множник шкоди"],
                   [[x["phase"], x["name"], x["window"], f"×{ч(x['damageMul'])}"] for x in д["пропозиції.json"]["coreWeakSpots"]["phases"]])


def т_нові_фрази(д):
    return таблиця(["ID", "Текст", "Коли звучить", "Версія"], [[f"`vo.{f['id']}`", f["text"], f["when"], f["version"]] for f in д["фрази.json"]["new"]["list"]])


def т_записані_фрази(д):
    записані = json.loads((КОРІНЬ / "scripts/voice/lines.json").read_text(encoding="utf-8"))
    return таблиця(["ID", "Текст"], [[f"`vo.{k}`", v] for k, v in записані.items()])


АВТО = {
    "канон": т_канон, "класи": т_класи, "здібності": т_здібності, "вороги": т_вороги, "назви-ворогів": т_назви_ворогів,
    "хвилі": т_хвилі, "економіка": т_економіка, "покращення": т_покращення, "підйом": т_підйом, "масштаб": т_масштаб,
    "складність": т_складність, "карти": т_карти, "режими": т_режими, "досягнення": т_досягнення,
    "контракти-дня": т_контракти_дня, "модулі": т_модулі, "загроза": т_загроза, "досвід": т_досвід,
    "досвід-за-матч": т_досвід_за_матч, "бестіарій": т_бестіарій, "майстерність": т_майстерність, "стадії": т_стадії,
    "контракти-тижня": т_контракти_тижня, "сезони": т_сезони, "капсули": т_капсули, "слабкі-місця": т_слабкі_місця,
    "нові-фрази": т_нові_фрази, "записані-фрази": т_записані_фрази,
}
БЛОК = re.compile(r"<!-- АВТО:([а-яіїєґʼ'\-]+) -->\n(.*?)\n?<!-- /АВТО:\1 -->", re.S)


def файли_документів():
    out = sorted(ДОКУМЕНТИ.glob("*.md"))
    for додатковий in (КОРІНЬ / "docs" / "План реалізації.md", КОРІНЬ / "CLAUDE.md"):
        if додатковий.exists():
            out.append(додатковий)
    return out


def перевірити_автотаблиці(дані, оновити):
    знайдено = set()
    for шлях in файли_документів():
        текст = шлях.read_text(encoding="utf-8")

        def заміна(m):
            назва = m.group(1)
            знайдено.add(назва)
            if назва not in АВТО:
                помилка("автотаблиці", f"{шлях.name}: невідомий блок АВТО:{назва}")
                return m.group(0)
            try:
                свіже = АВТО[назва](дані)
            except KeyError as e:
                помилка("автотаблиці", f"{шлях.name}: блок {назва} — немає даних {e}")
                return m.group(0)
            if m.group(2).strip() != свіже.strip() and not оновити:
                помилка("автотаблиці", f"{шлях.name}: блок АВТО:{назва} не збігається з даними (запустіть із --оновити)")
            return f"<!-- АВТО:{назва} -->\n{свіже}\n<!-- /АВТО:{назва} -->"

        новий = БЛОК.sub(заміна, текст)
        if оновити and новий != текст:
            шлях.write_text(новий, encoding="utf-8")
        # Маркер без пари — помилка розмітки.
        if len(re.findall(r"<!-- АВТО:", новий)) != len(re.findall(r"<!-- /АВТО:", новий)) or \
                len(re.findall(r"<!-- АВТО:", новий)) != len(БЛОК.findall(новий)):
            помилка("автотаблиці", f"{шлях.name}: непарний або зіпсований маркер АВТО")
    gdd = ДОКУМЕНТИ / "02-GDD.md"
    if gdd.exists():
        текст = gdd.read_text(encoding="utf-8")
        обовʼязкові = ["канон", "класи", "здібності", "вороги", "хвилі", "економіка", "покращення", "підйом", "масштаб", "складність", "карти"]
        if "пропозиції.json" in дані:
            обовʼязкові += ["модулі", "загроза", "досвід", "бестіарій", "стадії", "контракти-тижня"]
        for назва in обовʼязкові:
            if f"<!-- АВТО:{назва} -->" not in текст:
                помилка("автотаблиці", f"02-GDD.md: немає обовʼязкового блоку АВТО:{назва}")


# ---------------------------------------------------------------- документи

КОД_БЛОК = re.compile(r"```.*?```", re.S)
КОД_РЯДОК = re.compile(r"`[^`\n]*`")
АДРЕСА = re.compile(r"https?://\S+")
ЛАТ = re.compile(r"[A-Za-z]")
КИР = re.compile(r"[А-Яа-яІіЇїЄєҐґ]")
СЛОВО = re.compile(r"[A-Za-zА-Яа-яІіЇїЄєҐґ0-9]+")
ВИЗНАЧЕННЯ = {
    # префікс: (файл-дім, зразок визначення на початку рядка таблиці або заголовка)
    "R": ("02-GDD.md", re.compile(r"^\|\s*\*{0,2}(R\d+)\*{0,2}\s*\|", re.M)),
    "TC-": ("10-план-тестування.md", re.compile(r"^\|\s*(TC-\d{3})\s*\|", re.M)),
    "RISK-": ("13-ризики.md", re.compile(r"^\|\s*(RISK-\d{3})\s*\|", re.M)),
    "D-": ("14-журнал-рішень.md", re.compile(r"^\|\s*(D-\d{3})\s*\|", re.M)),
    "Q-": ("14-журнал-рішень.md", re.compile(r"^\|\s*(Q-\d{3})\s*\|", re.M)),
}
ЗГАДКИ = {
    "R": re.compile(r"(?<![A-Za-z\-])R(\d{1,3})(?!\d)"),
    "TC-": re.compile(r"\bTC-(\d{3})\b"),
    "RISK-": re.compile(r"\bRISK-(\d{3})\b"),
    "D-": re.compile(r"(?<![A-Za-z])D-(\d{3})\b"),
    "Q-": re.compile(r"(?<![A-Za-z])Q-(\d{3})\b"),
}
ФРАЗА = re.compile(r"`vo\.([A-Za-z0-9]+)`")
ШЛЯХ = re.compile(r"`((?:docs|packages|scripts|api|test|\.github)/[^`\s]+|[A-Za-z][\w.\-]*\.(?:md|json|ts|js|mjs|py|yml|html))`")
ПОСИЛАННЯ = re.compile(r"\[[^\]]*\]\((<[^>]+>|[^)\s#]+)(?:#[^)]*)?\)")
ЗАСТАРІЛЕ = [
    # (зразок, пояснення)
    (re.compile(r"\bTBD\b|\bTODO\b|буде дописано|заглушк[аи] тексту"), "заглушка замість тексту"),
    (re.compile(r"[Сс]тіна-барʼєр|[Сс]тіна-бар'єр"), "стіну-бар'єр Інженера прибрано (п. 82, 85) — «щит-сфера»"),
    (re.compile(r"[Вв]ибір забарвлен\w+ на пульті"), "вибір забарвлень прибрано (п. 63)"),
    (re.compile(r"×1[.,]6\s*/\s*×2[.,]3\s*/\s*×3\b"), "старі множники кількості; чинні — у блоці АВТО:масштаб"),
    (re.compile(r"210 деталей|дерево .{0,20}\b210\b"), "стара ціна дерева; чинна — у блоці АВТО:покращення"),
    (re.compile(r"VITE_TURN_URL(?! — застарі|.{0,80}(застарі|видалити|запасн|колишн|прибран))"), "VITE_TURN_URL — колишній шлях, з коду прибрано (п. 91, 104)"),
]


def без_коду(текст):
    текст = КОД_БЛОК.sub(" ", текст)
    текст = КОД_РЯДОК.sub(" ", текст)
    return АДРЕСА.sub(" ", текст)


def перевірити_правопис(шлях, текст):
    чистий = без_коду(текст)
    for номер, рядок in enumerate(чистий.split("\n"), 1):
        for слово in СЛОВО.findall(рядок):
            if ЛАТ.search(слово) and КИР.search(слово):
                помилка("правопис", f"{шлях.name}:{номер}: слово «{слово}» змішане з латиниці й кирилиці")


# Теки, яких немає в репозиторії навмисно (.gitignore): збірка й сирі записи голосу. Документи на них
# посилаються, а на чистій копії (CI) їх немає — без цього списку перевірка проходить лише в автора.
ПОЗА_РЕПОЗИТОРІЄМ = ("packages/screen/dist", "packages/controller/dist", "scripts/voice/raw")


def поза_репозиторієм(ціль):
    return any(ціль.rstrip("/") == т or ціль.startswith(т + "/") for т in ПОЗА_РЕПОЗИТОРІЄМ)


def перевірити_посилання(шлях, текст):
    for m in ПОСИЛАННЯ.finditer(КОД_БЛОК.sub(" ", текст)):
        ціль = m.group(1).strip("<>").replace("%20", " ").split("#")[0]
        if re.match(r"[a-z]+:", ціль):
            continue
        if not (шлях.parent / ціль).exists() and not (КОРІНЬ / ціль).exists():
            помилка("посилання", f"{шлях.name}: посилання веде на відсутній файл {ціль}")
    for m in ШЛЯХ.finditer(КОД_БЛОК.sub(" ", текст)):
        ціль = m.group(1).rstrip(".,;:")
        if any(c in ціль for c in "<>*…{}$") or "://" in ціль:
            continue
        ціль = ціль.split("#")[0].split(":")[0]
        кандидати = [КОРІНЬ / ціль, шлях.parent / ціль, ДОКУМЕНТИ / ціль, ТУТ / ціль, КОРІНЬ / "docs" / ціль]
        if "/" not in ціль:
            if any(к.exists() for к in кандидати) or list(КОРІНЬ.glob(f"packages/*/{ціль}")) or list(КОРІНЬ.glob(f"packages/*/src/**/{ціль}")) or list(КОРІНЬ.glob(f"scripts/**/{ціль}")) or list(КОРІНЬ.glob(f"packages/*/test/**/{ціль}")) or list(КОРІНЬ.glob(f"test/**/{ціль}")) or list(КОРІНЬ.glob(f"api/**/{ціль}")):
                continue
            # Назва файла без теки: вважаємо назвою з коду, якщо такого файла немає — лише попередження.
            попередження("посилання", f"{шлях.name}: файл {ціль} не знайдено за назвою")
            continue
        if not any(к.exists() for к in кандидати) and not поза_репозиторієм(ціль):
            помилка("посилання", f"{шлях.name}: шлях {ціль} не існує")


def перевірити_документи(дані, заплановані_шляхи):
    файли = файли_документів()
    аналіз = sorted((КОРІНЬ / "docs" / "аналіз").glob("*.md"))
    тексти = {ш: ш.read_text(encoding="utf-8") for ш in файли + аналіз}
    for шлях, текст in тексти.items():
        перевірити_правопис(шлях, текст)
        if шлях in файли:
            перевірити_посилання_з_планом(шлях, текст, заплановані_шляхи)
            for зразок, пояснення in ЗАСТАРІЛЕ:
                for m in зразок.finditer(текст):
                    рядок = текст.count("\n", 0, m.start()) + 1
                    помилка("застаріле", f"{шлях.name}:{рядок}: «{m.group(0)}» — {пояснення}")
    # Ідентифікатори: визначення в документі-домі, згадки будь-де.
    for префікс, (дім, зразок) in ВИЗНАЧЕННЯ.items():
        шлях = ДОКУМЕНТИ / дім
        if not шлях.exists():
            continue
        визначені = зразок.findall(шлях.read_text(encoding="utf-8"))
        повтори = {x for x in визначені if визначені.count(x) > 1}
        for x in sorted(повтори):
            помилка("ідентифікатори", f"{дім}: {x} визначено кілька разів")
        множина = set(визначені)
        for інший in файли:
            for m in ЗГАДКИ[префікс].finditer(без_коду(тексти[інший])):
                повний = f"{префікс}{m.group(1)}"
                if повний not in множина:
                    помилка("ідентифікатори", f"{інший.name}: згадано {повний}, якого немає в {дім}")
    # Правила канону, суперечності, пропозиції.
    канон_ids = {r["id"] for r in дані.get("канон.json", {}).get("rules", [])}
    розбір = (КОРІНЬ / "docs/аналіз/00-розбір-сценарію.md").read_text(encoding="utf-8")
    сценарій = (КОРІНЬ / "docs/PROMPT.md").read_text(encoding="utf-8")
    s_ids = set(re.findall(r"\bS-\d{2}\b", розбір))
    p_ids = set(re.findall(r"\bP-\d{2}\b", сценарій))
    for шлях in файли:
        чистий = без_коду(тексти[шлях])
        for x in re.findall(r"\bK-\d{3}\b", чистий):
            if x not in канон_ids:
                помилка("ідентифікатори", f"{шлях.name}: правило канону {x} не існує")
        for x in re.findall(r"(?<![A-Za-z])S-\d{2}\b", чистий):
            if x not in s_ids:
                помилка("ідентифікатори", f"{шлях.name}: суперечність {x} не описана в розборі сценарію")
        for x in re.findall(r"(?<![A-Za-z])P-\d{2}\b", чистий):
            if x not in p_ids:
                помилка("ідентифікатори", f"{шлях.name}: пропозиція {x} не описана в docs/PROMPT.md")
    # Голосові фрази: кожна згадка `vo.<id>` — записана або нова; кожна нова — у документі про звук.
    записані = set(json.loads((КОРІНЬ / "scripts/voice/lines.json").read_text(encoding="utf-8")))
    нові = {f["id"] for f in дані.get("фрази.json", {}).get("new", {}).get("list", [])}
    for шлях in файли:
        for m in ФРАЗА.finditer(тексти[шлях]):
            if m.group(1) not in записані | нові:
                помилка("фрази", f"{шлях.name}: фраза vo.{m.group(1)} не записана й не описана в дані/фрази.json")
    звук = ДОКУМЕНТИ / "07-звук-і-озвучення.md"
    if звук.exists() and нові:
        у_звуку = set(ФРАЗА.findall(тексти[звук]))
        for i in sorted(нові - у_звуку):
            помилка("фрази", f"07-звук-і-озвучення.md: немає нової фрази vo.{i}")
    # Індекс перелічує всі документи.
    індекс = ДОКУМЕНТИ / "00-індекс.md"
    if індекс.exists():
        for шлях in sorted(ДОКУМЕНТИ.glob("*.md")):
            if шлях.name not in тексти[індекс]:
                помилка("індекс", f"00-індекс.md не згадує {шлях.name}")


def перевірити_посилання_з_планом(шлях, текст, заплановані):
    до = len(ПОМИЛКИ)
    перевірити_посилання(шлях, текст)
    # Шляхи, яких ще немає, бо їх створить робота з дорожньої карти, перелічені в дані/пропозиції.json.
    лишити = []
    for x in ПОМИЛКИ[до:]:
        m = re.search(r"шлях (\S+) не існує", x)
        if m and any(m.group(1).startswith(п) for п in заплановані):
            continue
        лишити.append(x)
    ПОМИЛКИ[до:] = лишити


# ---------------------------------------------------------------- запуск


def головна():
    розбір = argparse.ArgumentParser(description="Перевірка даних і документів «Горизонту»")
    розбір.add_argument("--дані", "--data", dest="дані", default=str(ТУТ), help="тека з *.json (типово — поруч зі скриптом)")
    розбір.add_argument("--оновити", "--update", dest="оновити", action="store_true", help="переписати автотаблиці в документах")
    розбір.add_argument("--лише-дані", "--data-only", dest="лише_дані", action="store_true", help="не перевіряти документи")
    арг = розбір.parse_args()
    тека = Path(арг.дані).resolve()
    дані = читати_дані(тека)
    if not ПОМИЛКИ:
        перевірити_джерела(дані)
        перевірити_канон(дані)
        інваріанти_гри(дані)
        інваріанти_пропозицій(дані)
        if тека == ТУТ:
            перевірити_асети(дані)
        if not арг.лише_дані and тека == ТУТ:
            перевірити_автотаблиці(дані, арг.оновити)
            заплановані = дані.get("пропозиції.json", {}).get("plannedPaths", {}).get("list", [])
            перевірити_документи(дані, заплановані)
    for рядок in ПОПЕРЕДЖЕННЯ:
        print("увага:", рядок)
    for рядок in ПОМИЛКИ:
        print("ПОМИЛКА:", рядок)
    print(f"Файлів даних: {len(дані)}. Помилок: {len(ПОМИЛКИ)}. Попереджень: {len(ПОПЕРЕДЖЕННЯ)}.")
    return 1 if ПОМИЛКИ else 0


if __name__ == "__main__":
    sys.exit(головна())
