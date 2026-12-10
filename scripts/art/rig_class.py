"""Робить зі згенерованої моделі класу готового героя: скелет, зброя в руках, анімації.

Запуск:
  blender --background --python scripts/art/rig_class.py -- <клас> [тека_для_знімків]

Вхід:  docs/art-in/models/<клас>-mv.glb   — тіло в A-позі (scripts/art/generate_3d.py, три вигляди)
       docs/art-in/views/<клас>-weapon.png — зброя збоку (scripts/art/cut_sheets.py)
Вихід: packages/screen/public/models/<клас>.glb — скінована модель у метрах гри, ступні в нулі,
       дивиться на +Z, з кліпами idle / run / shoot / dash / down (їх вмикає render/players.ts).
Наприкінці друкує рядок MANIFEST — запис для public/models/manifest.json (висота й точка дула).

Зброя — не окрема генерація: силует із картинки видавлюється в товщину, картинка лягає на
обидва боки. Руки тягнуться до руків'я й цівки через IK, тож «тримають» зброю в кожному кліпі.
"""

import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from glow_mask import weapon_glow  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
NAME = args[0]
PREVIEW = args[1] if len(args) > 1 else None

# Частки висоти тіла (від ступень до маківки шолома, без антени). Blender: Z вгору, герой
# дивиться на −Y, його права рука — на −X.
ADULT = dict(hips=0.50, chest=0.66, neck=0.84, knee=0.27, ankle=0.07, shoulder_x=0.19, hip_x=None)
CLASSES = {
    # height — висота тіла в грі, м; body_top — частка висоти моделі, де маківка (нижче антени);
    # weapon: довжина в метрах, точки руків'я й цівки в частках картинки (x зліва, y згори);
    # hold — де руків'я відносно тіла: [праворуч, вперед, частка висоти].
    "assault": dict(height=2.0, body_top=1.0, wlen=1.15, grip=(0.27, 0.70), fore=(0.66, 0.56),
                    hold=(0.16, 0.30, 0.56), two=True, thick=0.075),
    "engineer": dict(height=1.95, body_top=0.93, wlen=1.0, grip=(0.20, 0.72), fore=(0.70, 0.62),
                     hold=(0.18, 0.32, 0.54), two=True, thick=0.09,
                     # Рюкзак у згенерованому тілі вийшов пласким — ставимо окрему коробку з
                     # каністрами. Числа — пікселі видів engineer-back/side.png: ступні на рядку
                     # feet, маківка на top; у виді збоку груди спереду на chest_front.
                     pack=dict(feet=635, top=65, mid=212.5, chest_front=40,
                               core_x=(135, 290), core_y=(65, 300), core_d=(140, 245),
                               can_x=(95, 135), can_y=(105, 290), can_d=(165, 245))),
    "medic": dict(height=1.95, body_top=1.0, wlen=0.56, cross=True, grip=(0.20, 0.70), fore=None,
                  hold=(0.30, 0.52, 0.70), two=False, thick=0.05, shoulder_x=0.13),
    "tech": dict(height=1.95, body_top=0.92, wlen=1.4, grip=(0.19, 0.72), fore=(0.50, 0.50),
                 hold=(0.15, 0.26, 0.56), two=True, thick=0.07, shoulder_x=0.15),
    "kid": dict(height=1.45, body_top=0.93, wlen=0.46, grip=(0.21, 0.74), fore=None,
                hold=(0.32, 0.56, 0.45), two=False, thick=0.07,
                hips=0.27, chest=0.42, neck=0.58, knee=0.17, ankle=0.09, shoulder_x=0.20,
                turn=90, stride=0.8),
}
# Світіння: hue — відтінок вогнів на зброї (градуси), glow — колір візора (лінійний RGB).
GLOW = {
    "assault": dict(hue=0, glow=(1.0, 0.12, 0.08)),
    "engineer": dict(hue=30, glow=(1.0, 0.45, 0.05), visor=None),  # на концепті візор темний
    "medic": dict(hue=95, glow=(0.35, 1.0, 0.1)),
    "tech": dict(hue=190, glow=(0.1, 0.55, 1.0), visor=(0.25, 0.72)),
    "kid": dict(hue=300, glow=(1.0, 0.3, 0.9)),
}
CFG = {**ADULT, "visor": (0.4, 0.68), **CLASSES[NAME], **GLOW[NAME]}
TRIS = 8000
TEX = 1024
FPS = 30


def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


# ---------------------------------------------------------------- тіло
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = FPS
bpy.ops.import_scene.gltf(filepath=str(ROOT / "docs/art-in/models" / f"{NAME}-mv.glb"))
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
activate(meshes[0])
for o in meshes:
    o.select_set(True)
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
for o in list(bpy.context.scene.objects):
    if o != body:
        bpy.data.objects.remove(o)
if CFG.get("turn"):  # сервіс іноді повертає модель боком: довертаємо обличчям на −Y
    body.matrix_world = Matrix.Rotation(math.radians(CFG["turn"]), 4, "Z") @ body.matrix_world
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
body.name = body.data.name = "Body"

if tri_count(body) > TRIS:
    mod = body.modifiers.new("dec", "DECIMATE")
    mod.ratio = TRIS / tri_count(body)
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.object.shade_smooth()

co = np.array([v.co[:] for v in body.data.vertices])
full = co[:, 2].max() - co[:, 2].min()
k = CFG["height"] / (full * CFG["body_top"])
feet = co[co[:, 2] < co[:, 2].min() + 0.06 * full]
shift = np.array([(co[:, 0].min() + co[:, 0].max()) / 2, feet[:, 1].mean(), co[:, 2].min()])
for v in body.data.vertices:
    v.co = (Vector(v.co) - Vector(shift)) * k
co = (co - shift) * k
H = CFG["height"]

for img in bpy.data.images:
    if img.size[0] > TEX:
        img.scale(TEX, TEX)
    # Порожні місця текстури заливаємо кольором сусідніх острівців: після спрощення сітки
    # шви розгортки інакше світяться світлими рисками.
    a = np.array(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], 4)
    if (a[..., 3] < 0.5).any():
        empty = a[..., 3] < 0.5
    else:
        q = (a[..., :3] * 255).astype(np.int32)
        code = q[..., 0] * 65536 + q[..., 1] * 256 + q[..., 2]
        vals, counts = np.unique(code, return_counts=True)
        empty = code == vals[counts.argmax()]
    print(f"TEXTURE порожніх пікселів {empty.mean():.0%}")
    for _ in range(8):
        acc = np.zeros_like(a[..., :3])
        cnt = np.zeros(empty.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            src = np.roll(~empty, (dy, dx), axis=(0, 1))
            acc += np.roll(a[..., :3], (dy, dx), axis=(0, 1)) * src[..., None]
            cnt += src
        fill = empty & (cnt > 0)
        a[fill, :3] = acc[fill] / cnt[fill][:, None]
        empty = empty & ~fill
    a[..., 3] = 1
    img.pixels.foreach_set(a.ravel())
for mat in bpy.data.materials:
    if mat.use_nodes:
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Metallic"].default_value = 0.25
                n.inputs["Roughness"].default_value = 0.6


# ---------------------------------------------------------------- світний візор
def visor_glow():
    """Грані шолома, що дивляться вперед на висоті візора, → маска в розгортці тіла.

    Колір класу запікається в саму картинку; гра бере її як emissiveMap (як очі ворогів)."""
    me = body.data
    top = co[:, 2].max()
    head = co[co[:, 2] > neck_z]
    span = top - neck_z
    lo, hi = neck_z + CFG["visor"][0] * span, neck_z + CFG["visor"][1] * span
    band = co[(co[:, 2] > lo) & (co[:, 2] < hi) & (np.abs(co[:, 0]) < 0.12 * H)]
    front = band[:, 1].min()
    uvl = me.uv_layers.active.data
    tris = []
    for p in me.polygons:
        c = p.center
        if lo < c.z < hi and p.normal.y < -0.5 and c.y < front + 0.025 * H and abs(c.x) < 0.1 * H:
            uv = [uvl[li].uv[:] for li in p.loop_indices]
            for k in range(1, len(uv) - 1):
                tris.append((uv[0], uv[k], uv[k + 1]))
    img = next((n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE"), None)
    w, h = img.size
    m = np.zeros((h, w), bool)
    yy, xx = np.mgrid[0:h, 0:w]
    for a, b, c in tris:
        P = np.array([a, b, c]) * [w, h]
        x0, y0 = np.floor(P.min(axis=0)).astype(int) - 1
        x1, y1 = np.ceil(P.max(axis=0)).astype(int) + 2
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, w), min(y1, h)
        if x0 >= x1 or y0 >= y1:
            continue
        px, py = xx[y0:y1, x0:x1] + 0.5, yy[y0:y1, x0:x1] + 0.5
        d = (P[1, 1] - P[2, 1]) * (P[0, 0] - P[2, 0]) + (P[2, 0] - P[1, 0]) * (P[0, 1] - P[2, 1])
        if abs(d) < 1e-9:
            continue
        l1 = ((P[1, 1] - P[2, 1]) * (px - P[2, 0]) + (P[2, 0] - P[1, 0]) * (py - P[2, 1])) / d
        l2 = ((P[2, 1] - P[0, 1]) * (px - P[2, 0]) + (P[0, 0] - P[2, 0]) * (py - P[2, 1])) / d
        e = -0.06  # трохи ширше за трикутник: без щілин на швах розгортки
        m[y0:y1, x0:x1] |= (l1 >= e) & (l2 >= e) & (1 - l1 - l2 >= e)
    g = np.zeros((h, w, 4), np.float32)
    g[m, :3] = CFG["glow"]
    g[..., 3] = 1
    gi = bpy.data.images.new(f"{NAME}GlowMap", w, h)
    gi.pixels.foreach_set(g.ravel())
    gi.pack()
    bs = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    t = mat.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = gi
    mat.node_tree.links.new(t.outputs["Color"], bs.inputs["Emission Color"])
    bs.inputs["Emission Strength"].default_value = 1.0
    print(f"VISOR граней {len(tris)}, пікселів {m.sum()} ({m.mean():.2%}), z {lo:.2f}..{hi:.2f}")


# ---------------------------------------------------------------- орієнтири скелета
hips_z, chest_z, neck_z = CFG["hips"] * H, CFG["chest"] * H, CFG["neck"] * H
knee_z, ankle_z = CFG["knee"] * H, CFG["ankle"] * H
sh_x, sh_z = CFG["shoulder_x"] * H, neck_z - 0.03 * H
mat = body.data.materials[0]
if CFG["visor"]:
    visor_glow()


def side(sign):
    """Кисть — найдальші вбік вершини; ступня — низ ноги з цього боку."""
    s = co[co[:, 0] * sign > 0]
    reach = np.abs(s[:, 0]).max()
    hand = s[(np.abs(s[:, 0]) > reach * 0.88) & (s[:, 2] < sh_z)].mean(axis=0)
    foot = s[s[:, 2] < ankle_z].mean(axis=0)
    return Vector(hand), Vector(foot)


J = {}
for tag, sign in (("L", 1), ("R", -1)):
    hand, foot = side(sign)
    hip_x = CFG["hip_x"] * H * sign if CFG["hip_x"] else foot.x * 0.9
    sh = Vector((sh_x * sign, 0, sh_z))
    # Лікоть трохи позаду лінії плече–кисть: IK згинає руку ліктем назад, а не всередину.
    elbow = (sh + hand) / 2 + Vector((0.02 * H * sign, 0.04 * H, 0))
    J[tag] = dict(sh=sh, elbow=elbow, hand=hand, hip=Vector((hip_x, 0, hips_z)),
                  knee=Vector((foot.x * 0.95, -0.02 * H, knee_z)), ankle=Vector((foot.x, 0, ankle_z)))

# ---------------------------------------------------------------- зброя з картинки
w_img = bpy.data.images.load(str(ROOT / "docs/art-in/views" / f"{NAME}-weapon.png"))
iw, ih = w_img.size
px = np.array(w_img.pixels[:], dtype=np.float32).reshape(ih, iw, 4)  # рядок 0 — низ картинки
CELL = max(2, iw // 120)
gw, gh = iw // CELL, ih // CELL
solid = px[: gh * CELL, : gw * CELL, 3].reshape(gh, CELL, gw, CELL).mean(axis=(1, 3)) > 0.5
m_per_px = CFG["wlen"] / iw
gx, gy = CFG["grip"][0] * iw, (1 - CFG["grip"][1]) * ih  # руків'я в пікселях, від низу
T = CFG["thick"] / 2

bm = bmesh.new()
uv_layer = bm.loops.layers.uv.new("UVMap")
vcache = {}


def wv(i, j, s):
    """Вузол сітки (i вправо, j вгору), s — бік ±1. Локально: X — товщина, −Y — до дула, Z — вгору."""
    key = (i, j, s)
    if key not in vcache:
        vcache[key] = bm.verts.new((s * T, -(i * CELL - gx) * m_per_px, (j * CELL - gy) * m_per_px))
    return vcache[key]


def face(keys, uvs):
    try:
        f = bm.faces.new([wv(*q) for q in keys])
    except ValueError:
        return
    for loop, uv in zip(f.loops, uvs):
        loop[uv_layer].uv = uv


def uv(i, j):
    return (i * CELL / iw, j * CELL / ih)


for j in range(gh):
    for i in range(gw):
        if not solid[j, i]:
            continue
        q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
        face([(a, b, 1) for a, b in q], [uv(a, b) for a, b in q])
        face([(a, b, -1) for a, b in reversed(q)], [uv(a, b) for a, b in reversed(q)])
        # Торці беруть колір крайніх пікселів картинки, тож край має відтінок зброї.
        for di, dj, a, b in ((-1, 0, (i, j + 1), (i, j)), (1, 0, (i + 1, j), (i + 1, j + 1)),
                             (0, -1, (i, j), (i + 1, j)), (0, 1, (i + 1, j + 1), (i, j + 1))):
            ni, nj = i + di, j + dj
            if 0 <= ni < gw and 0 <= nj < gh and solid[nj, ni]:
                continue
            face([(*a, 1), (*a, -1), (*b, -1), (*b, 1)], [uv(*a), uv(*a), uv(*b), uv(*b)])
bm.normal_update()
bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=bm.verts, edges=bm.edges)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.normal_update()
w_mesh = bpy.data.meshes.new("Weapon")
bm.to_mesh(w_mesh)
bm.free()
weapon = bpy.data.objects.new("Weapon", w_mesh)
bpy.context.scene.collection.objects.link(weapon)
w_mat = bpy.data.materials.new("WeaponMat")
w_mat.use_nodes = True
bsdf = next(n for n in w_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
tex = w_mat.node_tree.nodes.new("ShaderNodeTexImage")
tex.image = w_img
w_mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Metallic"].default_value = 0.45
bsdf.inputs["Roughness"].default_value = 0.5
# Вогні зброї: пікселі кольору класу з тієї ж картинки → emissiveMap.
wm = weapon_glow(px, CFG["hue"])
gw_px = np.zeros_like(px)
gw_px[wm, :3] = px[wm, :3]
gw_px[..., 3] = 1
gw_img = bpy.data.images.new(f"{NAME}WeaponGlow", iw, ih)
gw_img.pixels.foreach_set(gw_px.ravel())
gw_img.pack()
gtex = w_mat.node_tree.nodes.new("ShaderNodeTexImage")
gtex.image = gw_img
w_mat.node_tree.links.new(gtex.outputs["Color"], bsdf.inputs["Emission Color"])
bsdf.inputs["Emission Strength"].default_value = 1.0
print(f"WEAPON вогнів {wm.mean():.2%}")
w_mesh.materials.append(w_mat)

side_x, fwd, up = CFG["hold"]
GRIP = Vector((-side_x * H / 2, -fwd * H / 2, up * H))  # H/2: частки задано для «метрового» торса
weapon.location = GRIP
activate(weapon)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
muzzle = Vector((GRIP.x, GRIP.y - (iw - gx) * m_per_px, GRIP.z + (ih * 0.62 - gy) * m_per_px))
fore = None
if CFG["fore"]:
    fore = GRIP + Vector((0, -(CFG["fore"][0] * iw - gx) * m_per_px, ((1 - CFG["fore"][1]) * ih - gy) * m_per_px))

# ---------------------------------------------------------------- скелет
arm_data = bpy.data.armatures.new("Rig")
rig = bpy.data.objects.new("Rig", arm_data)
bpy.context.scene.collection.objects.link(rig)
activate(rig)
bpy.ops.object.mode_set(mode="EDIT")


def bone(name, head, tail, parent=None, deform=True, connect=False):
    b = arm_data.edit_bones.new(name)
    b.head, b.tail = head, tail
    b.use_deform = deform
    if parent:
        b.parent = arm_data.edit_bones[parent]
        b.use_connect = connect
    return b


bone("hips", (0, 0, hips_z), (0, 0, (hips_z + chest_z) / 2))
bone("spine", (0, 0, (hips_z + chest_z) / 2), (0, 0, chest_z), "hips", connect=True)
bone("chest", (0, 0, chest_z), (0, 0, neck_z), "spine", connect=True)
bone("head", (0, 0, neck_z), (0, 0, CFG["height"] * 1.0), "chest", connect=True)
for tag in ("L", "R"):
    j = J[tag]
    bone(f"upper_arm.{tag}", j["sh"], j["elbow"], "chest")
    bone(f"forearm.{tag}", j["elbow"], j["hand"], f"upper_arm.{tag}", connect=True)
    bone(f"thigh.{tag}", j["hip"], j["knee"], "hips")
    bone(f"shin.{tag}", j["knee"], j["ankle"], f"thigh.{tag}", connect=True)
    bone(f"foot.{tag}", j["ankle"], j["ankle"] + Vector((0, -0.09 * H, -ankle_z * 0.8)), f"shin.{tag}", connect=True)
bone("weapon", GRIP, GRIP + Vector((0, -0.2, 0)), "chest")
bone("ik.R", GRIP, GRIP + Vector((0, 0, 0.08)), "weapon", deform=False)
if fore:
    bone("ik.L", fore, fore + Vector((0, 0, 0.08)), "weapon", deform=False)
bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- ваги
# Згенерована сітка дірява й самоперетинна — «теплові» ваги Blender на ній не рахуються
# (і на воксельній копії теж). Тому власний простий спосіб: вершина належить найближчій
# кістці (відстань ділимо на товщину частини тіла), далі ваги згладжуються вздовж ребер сітки.
RADIUS = {"hips": 0.17, "spine": 0.17, "chest": 0.19, "head": 0.13, "upper_arm": 0.075,
          "forearm": 0.06, "thigh": 0.095, "shin": 0.075, "foot": 0.06}
names = [b.name for b in arm_data.bones if b.use_deform and b.name != "weapon"]
P = np.array([v.co[:] for v in body.data.vertices])
score = np.zeros((len(P), len(names)))
for bi, bn in enumerate(names):
    b = arm_data.bones[bn]
    a0, a1 = np.array(b.head_local), np.array(b.tail_local)
    ab = a1 - a0
    t = np.clip(((P - a0) @ ab) / (ab @ ab), 0, 1)
    score[:, bi] = np.linalg.norm(P - (a0 + t[:, None] * ab), axis=1) / (RADIUS[bn.split(".")[0]] * H)
W = np.zeros_like(score)
W[np.arange(len(P)), score.argmin(axis=1)] = 1
# Збіг позицій = одна точка (шви розгортки ріжуть сітку на острови, згладжувати треба крізь них).
_, weld = np.unique(np.round(P / (H * 1e-4)).astype(np.int64), axis=0, return_inverse=True)
weld = weld.ravel()
E = np.unique(np.sort(weld[np.array([e.vertices[:] for e in body.data.edges])], axis=1), axis=0)
Ww = np.zeros((weld.max() + 1, len(names)))
np.add.at(Ww, weld, W)
Ww /= Ww.sum(axis=1, keepdims=True)
deg = np.zeros(len(Ww))
np.add.at(deg, E[:, 0], 1)
np.add.at(deg, E[:, 1], 1)
for _ in range(5):
    acc = np.zeros_like(Ww)
    np.add.at(acc, E[:, 0], Ww[E[:, 1]])
    np.add.at(acc, E[:, 1], Ww[E[:, 0]])
    Ww = 0.5 * Ww + 0.5 * np.where(deg[:, None] > 0, acc / np.maximum(deg, 1)[:, None], Ww)
W = Ww[weld]
W[W < 0.03] = 0
keep = np.argsort(-W, axis=1)[:, :4]
mask = np.zeros_like(W, bool)
np.put_along_axis(mask, keep, True, axis=1)
W = np.where(mask, W, 0)
W /= W.sum(axis=1, keepdims=True)
for bi, bn in enumerate(names):
    g = body.vertex_groups.new(name=bn)
    for vi in np.nonzero(W[:, bi])[0]:
        g.add([int(vi)], float(W[vi, bi]), "REPLACE")

weapon.vertex_groups.new(name="weapon").add(range(len(weapon.data.vertices)), 1.0, "REPLACE")


# ---------------------------------------------------------------- рюкзак із видів аркуша
def build_pack(pk):
    """Коробка й дві бічні каністри; задні грані — з виду ззаду, бічні — з виду збоку."""
    kp = H / (pk["feet"] - pk["top"])  # метрів на піксель аркуша

    def load(view):
        im = bpy.data.images.load(str(ROOT / "docs/art-in/views" / f"{NAME}-{view}.png"))
        a = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)[::-1]
        a[..., :3] = a[..., :3] * a[..., 3:] + 0.12 * (1 - a[..., 3:])  # прозоре → темно-сіре
        return a

    back, side_im = load("back"), load("side")
    # Атлас: шматок виду ззаду (з каністрами) і шматок виду збоку поруч.
    bx0, bx1, y0, y1 = pk["can_x"][0] - 5, 2 * pk["mid"] - pk["can_x"][0] + 5, pk["top"] - 5, pk["core_y"][1] + 5
    sx0, sx1 = pk["core_d"][0] - 5, pk["core_d"][1] + 5
    crop_b, crop_s = back[y0:y1, int(bx0):int(bx1)], side_im[y0:y1, sx0:sx1]
    strip = np.concatenate([crop_b, crop_s], axis=1)
    A = 512
    s = A / strip.shape[1]
    rows = (np.arange(A) / s).astype(int)
    cols = (np.arange(A) / s).astype(int)
    atlas = np.full((A, A, 4), 0.12, np.float32)
    hh = min(A, int(strip.shape[0] * s))
    atlas[:hh] = strip[np.clip(rows[:hh], 0, strip.shape[0] - 1)][:, np.clip(cols, 0, strip.shape[1] - 1)]
    atlas[..., 3] = 1
    img = bpy.data.images.new(f"{NAME}_pack", A, A)
    img.pixels.foreach_set(atlas[::-1].ravel())
    img.pack()

    def uv_b(px, py):
        return ((px - bx0) * s / A, 1 - (py - y0) * s / A)

    def uv_s(px, py):
        return ((crop_b.shape[1] + px - sx0) * s / A, 1 - (py - y0) * s / A)

    # Груди спереду в моделі → прив'язка глибини виду збоку до осі Y.
    band = co[(co[:, 2] > 0.62 * H) & (co[:, 2] < 0.74 * H) & (np.abs(co[:, 0]) < 0.06 * H)]
    front_y = band[:, 1].min()

    def X(px):  # вид ззаду: праворуч на картинці — права рука героя (−X)
        return -(px - pk["mid"]) * kp

    def Y(px):  # вид збоку: праворуч на картинці — спина (+Y)
        return front_y + (px - pk["chest_front"]) * kp

    def Z(py):
        return (pk["feet"] - py) * kp

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")

    def quad(pts, uvs):
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        for lp, u in zip(f.loops, uvs):
            lp[uvl].uv = u

    def box(xa, xb, d, yz, back_uv, side_uv, side_sign):
        """xa..xb — пікселі виду ззаду; d — пікселі глибини виду збоку; yz — рядки (верх, низ)."""
        x0, x1 = sorted((X(xa), X(xb)))
        ya, yb = Y(d[0]), Y(d[1])
        zt, zb = Z(yz[0]), Z(yz[1])
        pxl, pxr = (xb, xa) if X(xa) < X(xb) else (xa, xb)  # пікселі для x0 і x1
        # задня (+Y): дивимось ззаду, x1 ліворуч на картинці
        quad([(x0, yb, zb), (x1, yb, zb), (x1, yb, zt), (x0, yb, zt)],
             [back_uv(pxl, yz[1]), back_uv(pxr, yz[1]), back_uv(pxr, yz[0]), back_uv(pxl, yz[0])])
        for sx, sgn in ((x1, 1), (x0, -1)):  # бічні: обидві з виду збоку
            if side_sign and sgn != side_sign:
                cols_ = (d[0], d[0] + 2)  # внутрішня грань каністри — темна смужка
            else:
                cols_ = d
            pts = [(sx, ya, zb), (sx, yb, zb), (sx, yb, zt), (sx, ya, zt)]
            uvs = [side_uv(cols_[0], yz[1]), side_uv(cols_[1], yz[1]), side_uv(cols_[1], yz[0]), side_uv(cols_[0], yz[0])]
            if sgn < 0:
                pts, uvs = pts[::-1], uvs[::-1]
            quad(pts, uvs)
        top = back_uv(pxl, yz[0] + 3), back_uv(pxr, yz[0] + 3), back_uv(pxr, yz[0] + 12), back_uv(pxl, yz[0] + 12)
        quad([(x0, ya, zt), (x0, yb, zt), (x1, yb, zt), (x1, ya, zt)], [top[0], top[3], top[2], top[1]])
        bot = back_uv(pxl, yz[1] - 12), back_uv(pxr, yz[1] - 12), back_uv(pxr, yz[1] - 3), back_uv(pxl, yz[1] - 3)
        quad([(x0, ya, zb), (x1, ya, zb), (x1, yb, zb), (x0, yb, zb)], list(bot))
        quad([(x0, ya, zt), (x1, ya, zt), (x1, ya, zb), (x0, ya, zb)], list(bot))

    box(pk["core_x"][0], pk["core_x"][1], pk["core_d"], pk["core_y"], uv_b, uv_s, 0)
    cx0, cx1 = pk["can_x"]
    box(cx0, cx1, pk["can_d"], pk["can_y"], uv_b, uv_s, 1)  # +X (ліва рука героя)
    m0, m1 = 2 * pk["mid"] - cx1, 2 * pk["mid"] - cx0
    box(m0, m1, pk["can_d"], pk["can_y"], uv_b, uv_s, -1)  # −X
    # Грані будувались окремими вершинами: зшиваємо (UV лишаються на гранях) і розвертаємо
    # нормалі назовні — у грі матеріал односторонній.
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    me = bpy.data.meshes.new("Pack")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("Pack", me)
    bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new("PackMat")
    mat.use_nodes = True
    bs = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    tx = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tx.image = img
    mat.node_tree.links.new(tx.outputs["Color"], bs.inputs["Base Color"])
    bs.inputs["Metallic"].default_value = 0.3
    bs.inputs["Roughness"].default_value = 0.6
    me.materials.append(mat)
    activate(ob)
    bev = ob.modifiers.new("bev", "BEVEL")
    bev.width, bev.segments, bev.limit_method = 0.012, 1, "ANGLE"
    bpy.ops.object.modifier_apply(modifier=bev.name)
    ob.vertex_groups.new(name="chest").add(range(len(me.vertices)), 1.0, "REPLACE")
    print(f"PACK груди спереду y={front_y:.3f}, рюкзак y {Y(pk['core_d'][0]):.3f}..{Y(pk['core_d'][1]):.3f}, "
          f"z {Z(pk['core_y'][1]):.2f}..{Z(pk['core_y'][0]):.2f}, ширина {2 * abs(X(pk['core_x'][0])):.2f}")
    return ob


# ---------------------------------------------------------------- хрести Медика
def build_cross():
    """Світний хрест кольору класу на грудях (праворуч) і на лівому плечі — як на концепті."""
    bm = bmesh.new()
    groups = []

    def cross(center, normal, size, group):
        n = Vector(normal).normalized()
        u = Vector((0, 0, 1)).cross(n).normalized()
        v = n.cross(u)
        a, b, t = size / 2, size / 6, 0.012
        for du, dv in ((a, b), (b, a)):  # дві планки
            pts = []
            for k in (0, 1):
                for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    pts.append(bm.verts.new(center + u * su * du + v * sv * dv + n * t * k))
            for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
                bm.faces.new([pts[i] for i in f])
            groups.extend([group] * 8)

    # Груди: найпередніша точка тіла біля (x, z).
    def surface(x, z, axis, sign, r):
        near = co[(np.abs(co[:, 0] - x) < r) & (np.abs(co[:, 2] - z) < r)] if axis == 1 else \
            co[(np.abs(co[:, 1]) < 0.1 * H) & (np.abs(co[:, 2] - z) < r) & (co[:, 0] * sign > 0)]
        return near[np.argmin(near[:, axis] * (1 if axis == 1 else -sign))]

    cz = 0.70 * H
    p = surface(-0.055 * H, cz, 1, 0, 0.02 * H)
    cross(Vector((p[0], p[1] - 0.004, p[2])), (0, -1, 0), 0.11, "chest")
    az = sh_z - 0.07 * H
    p = surface(0, az, 0, 1, 0.025 * H)
    cross(Vector((p[0] + 0.004, p[1], p[2])), (1, 0, 0), 0.085, "upper_arm.L")
    me = bpy.data.meshes.new("Cross")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("Cross", me)
    bpy.context.scene.collection.objects.link(ob)
    cm = bpy.data.materials.new("CrossMat")
    cm.use_nodes = True
    bs = next(n for n in cm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (*CFG["glow"], 1)
    bs.inputs["Emission Color"].default_value = (*CFG["glow"], 1)
    bs.inputs["Emission Strength"].default_value = 1.0
    bs.inputs["Roughness"].default_value = 0.5
    me.materials.append(cm)
    for gname in set(groups):
        idx = [i for i, g in enumerate(groups) if g == gname]
        ob.vertex_groups.new(name=gname).add(idx, 1.0, "REPLACE")
    return ob


extra = [build_pack(CFG["pack"])] if CFG.get("pack") else []
if CFG.get("cross"):
    extra.append(build_cross())
for o in (body, weapon, *extra):
    o.parent = rig
    o.modifiers.new("Armature", "ARMATURE").object = rig

# ---------------------------------------------------------------- IK рук
activate(rig)
bpy.ops.object.mode_set(mode="POSE")
PB = rig.pose.bones
for pb in PB:
    pb.rotation_mode = "QUATERNION"
for tag in ("R", "L"):
    if f"ik.{tag}" in PB:
        c = PB[f"forearm.{tag}"].constraints.new("IK")
        c.target, c.subtarget, c.chain_count = rig, f"ik.{tag}", 2

# ---------------------------------------------------------------- кліпи
X = Vector((1, 0, 0))
Z = Vector((0, 0, 1))


def rot(name, axis, deg):
    """Поворот кістки навколо осі скелета (не власної осі кістки)."""
    rest = arm_data.bones[name].matrix_local.to_quaternion()
    PB[name].rotation_quaternion = rest.inverted() @ Quaternion(axis, math.radians(deg)) @ rest


def move(name, offset):
    rest = arm_data.bones[name].matrix_local.to_quaternion()
    PB[name].location = rest.inverted() @ Vector(offset)


def reset():
    for pb in PB:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()


def key(frame):
    for pb in PB:
        pb.keyframe_insert("rotation_quaternion", frame=frame)
        pb.keyframe_insert("location", frame=frame)


STRIDE = CFG.get("stride", 1.0)  # коротконогому Малюку — менший крок


def legs(phase, swing=38 * STRIDE, lift=55 * STRIDE):
    """Крок: стегна в протифазі; гомілка згинається, коли нога йде назад і вгору."""
    for tag, ph in (("L", phase), ("R", phase + math.pi)):
        rot(f"thigh.{tag}", X, -math.sin(ph) * swing)
        rot(f"shin.{tag}", X, max(0.0, math.cos(ph)) * lift + 6)


def pose_idle(t):
    reset()
    rot("chest", X, 3 + math.sin(t * math.tau) * 1.2)
    move("weapon", (0, 0, math.sin(t * math.tau) * 0.012))


def pose_run(t):
    reset()
    ph = t * math.tau
    legs(ph)
    move("hips", (0, 0, -0.03 + abs(math.sin(ph)) * 0.05))
    rot("spine", X, 9)
    rot("chest", Z, math.sin(ph) * 6)
    move("weapon", (0, 0, math.sin(ph * 2) * 0.02))


def pose_shoot(t):
    reset()
    kick = math.exp(-t * 5) * math.sin(min(1.0, t * 6) * math.pi / 2)
    rot("chest", X, 3 - kick * 4)
    move("weapon", (0, 0.07 * kick, 0.015 * kick))


def pose_dash(t):
    reset()
    rot("spine", X, 24)
    rot("thigh.L", X, -48 * STRIDE)
    rot("shin.L", X, 50 * STRIDE)
    rot("thigh.R", X, 30 * STRIDE)
    rot("shin.R", X, 25 * STRIDE)
    move("hips", (0, 0, -0.08))


def pose_down(t):
    reset()
    rot("thigh.L", X, -18)
    rot("shin.L", X, 35)
    rot("thigh.R", X, -6)
    rot("shin.R", X, 14)
    rot("head", X, -12)
    move("weapon", (0.05, 0.05, -0.12))


CLIPS = {"idle": (pose_idle, 2.0), "run": (pose_run, 0.56), "shoot": (pose_shoot, 0.26),
         "dash": (pose_dash, 0.3), "down": (pose_down, 0.5)}
rig.animation_data_create()
actions = {}
for cname, (fn, dur) in CLIPS.items():
    act = bpy.data.actions.new(cname)
    rig.animation_data.action = act
    n = max(2, round(dur * FPS))
    for f in range(n + 1):
        fn(f / n)
        key(f + 1)
    actions[cname] = (act, n)
    act.use_fake_user = True
slot_of = {}
for cname, (act, n) in actions.items():
    rig.animation_data.action = act
    slot_of[cname] = getattr(rig.animation_data, "action_slot", None)
rig.animation_data.action = None
for cname, (act, n) in actions.items():
    track = rig.animation_data.nla_tracks.new()
    track.name = cname
    strip = track.strips.new(cname, 1, act)
    strip.name = cname
    if slot_of[cname] is not None and hasattr(strip, "action_slot"):
        strip.action_slot = slot_of[cname]
    track.mute = True
reset()
bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- знімки для перевірки
if PREVIEW:
    sc = bpy.context.scene
    engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 630, 780
    world = bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.25, 0.26, 0.3, 1)
    for nm, en, eu in (("sun", 4, (50, 0, 30)), ("fill", 2, (60, 0, -140))):
        l = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        l.data.energy = en
        l.rotation_euler = tuple(math.radians(a) for a in eu)
        sc.collection.objects.link(l)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 60
    ctr = Vector((0, -0.15, H * 0.5))

    def shot(tag, az, el):
        a, e = math.radians(az), math.radians(el)
        cam.location = ctr + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * H * 2.6
        cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = f"{PREVIEW}/{NAME}_{tag}.png"
        bpy.ops.render.render(write_still=True)

    for cname, frac in (("idle", 0), ("run", 0.25), ("run", 0.75), ("dash", 0), ("shoot", 0.3)):
        act, n = actions[cname]
        rig.animation_data.action = act
        if slot_of[cname] is not None:
            rig.animation_data.action_slot = slot_of[cname]
        sc.frame_set(1 + round(frac * n))
        for tag, az, el in (("front", 25, 8), ("side", 90, 5), ("back", 200, 10), ("top", 20, 55)):
            if cname != "idle" and tag in ("back", "front"):
                continue
            shot(f"{cname}{int(frac * 100)}_{tag}", az, el)
    rig.animation_data.action = None
    sc.frame_set(1)

# ---------------------------------------------------------------- експорт
bpy.ops.object.select_all(action="SELECT")
out = ROOT / "packages/screen/public/models" / f"{NAME}.glb"
bpy.ops.export_scene.gltf(
    filepath=str(out),
    export_format="GLB",
    export_image_format="JPEG",
    export_jpeg_quality=85,
    export_animations=True,
    export_animation_mode="NLA_TRACKS",
    export_force_sampling=True,
    export_def_bones=True,
    export_skins=True,
    export_yup=True,
)
# У грі (three.js): X той самий, Y вгору, Z = −Y Blender. Дуло — у просторі тіла гравця.
mz = [round(muzzle.x, 3), round(muzzle.z, 3), round(-muzzle.y, 3)]
print(f'MANIFEST "{NAME}": {{"height": {CFG["height"]}, "scale": 1, "muzzle": {mz}}}')
print(f"DONE {NAME}: тіло {tri_count(body)} трикутників, зброя {tri_count(weapon)}, {out.stat().st_size // 1024} кБ")
