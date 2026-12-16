"""Штурмовик із окремих пластин за аркушем sheet-assault.png: геометрія й матеріали.

Не запускається сам: його двічі виконує build_assault.py — раз для докладної моделі (фаски,
болти, написи), раз зі змінною LOW для легкої оболонки, на яку докладну запікають.
Герой дивиться на −Y, Z вгору, права рука — на −X; метри гри. Поза — бойова стійка: корпус
правим плечем назад, автомат дулом уперед, голова прямо.
Кожен об'єкт дістає властивість "bone" — кістку, за якою він рухається.
"""
import math
import re

import bmesh
import bpy
from mathutils import Matrix, Vector

LOW = globals().get("LOW", False)
sc = bpy.context.scene
root = bpy.data.objects.new("Легка" if LOW else "Докладна", None)
sc.collection.objects.link(root)
V = Vector


# ---------------------------------------------------------------- матеріали
def lin(h):
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(f(((h >> s) & 255) / 255) for s in (16, 8, 0)) + (1,)


def material(name, color, rough, metal, kind="armor", wear=0.5, emit=0.0, bare=0xA9ADB2):
    """armor: фарба з подряпинами й брудом у щілинах; fabric: плетіння; rubber: дрібне зерно."""
    m = bpy.data.materials.get("Штурмовик: " + name) or bpy.data.materials.new("Штурмовик: " + name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, b = N("ShaderNodeOutputMaterial"), N("ShaderNodeBsdfPrincipled")
    L(b.outputs[0], out.inputs[0])
    m.diffuse_color = lin(color)
    if emit:
        b.inputs["Base Color"].default_value = lin(color)
        b.inputs["Roughness"].default_value = rough
        b.inputs["Emission Color"].default_value = lin(color)
        b.inputs["Emission Strength"].default_value = emit
        return m
    tc = N("ShaderNodeTexCoord")

    def noise(scale, detail=6, rough_=0.6, stretch=None):
        n = N("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough_
        if stretch:
            mp = N("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = stretch
            L(tc.outputs["Object"], mp.inputs[0])
            L(mp.outputs[0], n.inputs["Vector"])
        else:
            L(tc.outputs["Object"], n.inputs["Vector"])
        return n.outputs[0]

    def ramp(src, a, b_, ca=(0, 0, 0, 1), cb=(1, 1, 1, 1)):
        r = N("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = a, b_
        r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = ca, cb
        L(src, r.inputs[0])
        return r.outputs[0]

    def mix(f, a, b_):
        x = N("ShaderNodeMix")
        x.data_type = "RGBA"
        col = [i for i in x.inputs if i.type == "RGBA"]
        if isinstance(f, float):
            x.inputs[0].default_value = f
        else:
            L(f, x.inputs[0])
        for s, v in zip(col, (a, b_)):
            if isinstance(v, tuple):
                s.default_value = v
            else:
                L(v, s)
        return next(o for o in x.outputs if o.type == "RGBA")

    def math_(op, a, b_):
        x = N("ShaderNodeMath")
        x.operation = op
        x.use_clamp = True
        for s, v in zip(x.inputs, (a, b_)):
            if isinstance(v, float):
                s.default_value = v
            else:
                L(v, s)
        return x.outputs[0]

    bump = N("ShaderNodeBump")
    L(bump.outputs[0], b.inputs["Normal"])
    c = lin(color)
    dk = tuple(x * 0.55 for x in c[:3]) + (1,)
    lt = tuple(min(1, x * 1.25) for x in c[:3]) + (1,)
    base = mix(ramp(noise(5), 0.35, 0.68), dk if kind != "armor" else tuple(x * 0.8 for x in c[:3]) + (1,), lt)
    if kind == "armor":
        # Край: нормаль із заокругленням проти справжньої — де різняться, там ребро.
        bv, geo, dot = N("ShaderNodeBevel"), N("ShaderNodeNewGeometry"), N("ShaderNodeVectorMath")
        bv.samples = 4
        bv.inputs["Radius"].default_value = 0.0055
        dot.operation = "DOT_PRODUCT"
        L(bv.outputs[0], dot.inputs[0])
        L(geo.outputs["True Normal"], dot.inputs[1])
        edge = ramp(math_("SUBTRACT", 1.0, dot.outputs["Value"]), 0.003, 0.03)
        chips = ramp(noise(26, 10, 0.8), 0.43, 0.52)
        edge = math_("MULTIPLY", edge, chips)
        # Подряпини: витягнутий шум, лишаємо тонкі піки.
        scr = math_("MULTIPLY", ramp(noise(16, 3, 0.5, (1, 1, 14)), 0.685, 0.70), ramp(noise(4), 0.5, 0.62))
        worn = math_("MULTIPLY", math_("MAXIMUM", edge, math_("MULTIPLY", scr, 0.6)), float(wear))
        ao = N("ShaderNodeAmbientOcclusion")
        ao.inputs["Distance"].default_value = 0.05
        ao.samples = 4
        dirt = math_("MULTIPLY", ramp(ao.outputs["AO"], 0.35, 0.85, (1, 1, 1, 1), (0, 0, 0, 1)), ramp(noise(14), 0.25, 0.6))
        col = mix(math_("MULTIPLY", dirt, 0.8), base, (0.018, 0.015, 0.012, 1))
        sep = N("ShaderNodeSeparateXYZ")
        L(tc.outputs["Object"], sep.inputs[0])
        low = ramp(sep.outputs[2], 0.03, 0.55, (1, 1, 1, 1), (0, 0, 0, 1))
        streak = math_("MULTIPLY", ramp(noise(22, 5, 0.6, (1, 1, 0.12)), 0.52, 0.75), 0.35)
        col = mix(streak, col, tuple(x * 0.45 for x in c[:3]) + (1,))
        dust = math_("MULTIPLY", ramp(noise(9, 9, 0.75), 0.38, 0.72), math_("ADD", 0.07, math_("MULTIPLY", low, 0.55)))
        col = mix(dust, col, (0.30, 0.25, 0.19, 1))
        col = mix(worn, col, lin(bare))
        L(col, b.inputs["Base Color"])
        L(math_("MAXIMUM", worn, float(metal)), b.inputs["Metallic"])
        ro = math_("ADD", float(rough) - 0.12, math_("MULTIPLY", noise(24, 8, 0.7), 0.26))
        L(math_("SUBTRACT", ro, math_("MULTIPLY", worn, 0.18)), b.inputs["Roughness"])
        h = math_("SUBTRACT", math_("MULTIPLY", noise(160, 4), 0.12), math_("MULTIPLY", worn, 0.5))
        L(h, bump.inputs["Height"])
        bump.inputs["Strength"].default_value = 0.25
        bump.inputs["Distance"].default_value = 0.002
        if "Coat Weight" in b.inputs and metal < 0.5:
            b.inputs["Coat Weight"].default_value = 0.12
            b.inputs["Coat Roughness"].default_value = 0.3
    else:
        L(base, b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = rough
        if kind == "fabric":
            w1, w2 = N("ShaderNodeTexWave"), N("ShaderNodeTexWave")
            w1.bands_direction, w2.bands_direction = "Z", "X"
            for w in (w1, w2):
                w.inputs["Scale"].default_value = 170
                L(tc.outputs["Object"], w.inputs["Vector"])
            weave = math_("MULTIPLY", math_("ADD", w1.outputs[1], w2.outputs[1]), 0.14)
            folds = noise(11, 3, 0.45, (1, 1, 2.6))
            L(math_("ADD", weave, math_("MULTIPLY", folds, 0.85)), bump.inputs["Height"])
            bump.inputs["Strength"].default_value = 0.75
            bump.inputs["Distance"].default_value = 0.02
            if "Sheen Weight" in b.inputs:
                b.inputs["Sheen Weight"].default_value = 0.25
        else:
            L(noise(120, 4), bump.inputs["Height"])
            bump.inputs["Strength"].default_value = 0.35
            bump.inputs["Distance"].default_value = 0.002
    return m


M = {
    "red": material("червона фарба", 0xA51C1A, 0.44, 0.0, wear=1.0, bare=0xB9BABB),
    "dark": material("темна броня", 0x3E4043, 0.5, 0.2, wear=1.0, bare=0xC6C8CA),
    "dark2": material("темна броня 2", 0x2A2C2E, 0.55, 0.2, wear=0.9, bare=0xA8ABAE),
    "steel": material("сталь", 0xA6A9AC, 0.46, 0.55, wear=1.0, bare=0xECEDEE),
    "gun": material("воронована сталь", 0x2A2C2F, 0.4, 0.8, wear=0.75, bare=0x94979B),
    "black": material("гума", 0x121314, 0.7, 0.0, "rubber"),
    "fabric": material("тканина", 0x1C1D1F, 0.9, 0.0, "fabric"),
    "pouch": material("кордура", 0x2C2D2F, 0.88, 0.0, "fabric"),
    "white": material("біла фарба", 0xE6E5E0, 0.5, 0.0, wear=0.1, bare=0x8E1414),
    "visor": material("візор", 0xC00300, 0.06, 0, emit=0.55),
    "light": material("вогонь", 0xE00400, 0.25, 0, emit=0.9),
}


# ---------------------------------------------------------------- побудова
BONE = ["chest", 1]  # розділ і бік, які зараз будуємо
# Дрібне, чого немає в легкій оболонці: воно потрапляє в текстуру.
SKIP = re.compile(
    r"болт|гніздо|_гн|Гвинт|гвинт|_шов|накладка|Напис|Шеврон|Шланг|Кабель|щілина|отвір|паз|ніша|мітка"
    r"|астібка|Стропа|стропа|Облямівка|Гачок|Решітка|Фаланга|Дульник_к|Потиличник_р|Приціл_р|Приціл_с"
    r"|Планка_зуб|Заряд|Вікно|Затвор|Накладка|Вогонь|Вухо[0-3]|зуб|Гума|Візор_рамка|_люк|Сопло_дно"
    r"|Пряжка-?1|Пряжка_|Вісь|вісь|тінь|вставка|Шия|Рама_|Щока_сталь|Лямка_червона|Прес-?1|замок|Борт_"
)


def bone_of(name):
    """Кістка частини: "a" — уся на одній, "a|b" — навпіл (суглобові щитки), "~" — м'яка форма."""
    sec, side = BONE
    tag = "L" if side > 0 else "R"
    if sec == "leg":
        if name.startswith(("Стегно-", "Стегно1", "Литка_тк", "Халява")):
            return "~leg." + tag
        if name.startswith(("Стегно", "Щит", "Борт", "Контейнер")):
            return "thigh." + tag
        if name.startswith("Коліно"):
            return f"thigh.{tag}|shin.{tag}"
        if name.startswith(("Гомілка", "Литка", "Щиколотка")):
            return "shin." + tag
        return "foot." + tag
    if sec == "arm":
        if name.startswith(("Плече-", "Плече1", "Передпліччя", "Лікоть_г", "Кабель")):
            return "~arm." + tag
        if name.startswith("Налокітник"):
            return f"upper_arm.{tag}|forearm.{tag}"
        return ("upper_arm." if name.startswith(("Біцепс", "Плече")) else "forearm.") + tag
    if name.startswith("Костюм"):
        return "~torso"
    if name.startswith(("Прес", "Бік")):
        return "spine"
    return sec


def obj(name, bm, mat, bevel=0.0, seg=3, sub=0, smooth=True, solid=0.0, angle=7):
    if LOW:
        bevel = sub = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.materials.append(M[mat])
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    o.parent = root
    o["bone"], o["skip"] = bone_of(name), bool(SKIP.search(name))
    if solid:
        s = o.modifiers.new("товщина", "SOLIDIFY")
        s.thickness, s.offset = solid, 0
    if bevel:
        bv = o.modifiers.new("фаска", "BEVEL")
        bv.width, bv.segments, bv.limit_method, bv.angle_limit = bevel, seg, "ANGLE", math.radians(angle)
        bv.harden_normals = True
    if sub:
        ss = o.modifiers.new("гладкість", "SUBSURF")
        ss.levels = ss.render_levels = sub
    return o


class F:
    """Система координат кістки: z — уздовж (від p1 до p0, «вгору»), −y — вперед, x — назовні."""

    def __init__(s, p0, p1, fwd=(0, -1, 0), side=1, k=(1, 1)):
        s.k = k
        s.o = V(p1)
        s.z = (V(p0) - V(p1)).normalized()
        s.len = (V(p0) - V(p1)).length
        f = V(fwd)
        s.y = -(f - s.z * f.dot(s.z)).normalized()
        s.x = s.y.cross(s.z) * side
        s.side = side

    def __call__(s, x, y, z):
        return s.o + s.x * x * s.k[0] + s.y * y * s.k[1] + s.z * z


CUR = [Matrix()]  # поза частини тіла, яку зараз будуємо
W = lambda x, y, z: CUR[0] @ V((x, y, z))
MIR = lambda x, y, z: CUR[0] @ V((-x, y, z))
DIR = lambda x, y, z: CUR[0].to_3x3() @ V((x, y, z))


def hull(name, pts, mat, fr=W, bevel=0.0035, **k):
    bm = bmesh.new()
    for p in pts:
        bm.verts.new(fr(*p))
    r = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[e for e in r["geom_interior"] if isinstance(e, bmesh.types.BMVert)], context="VERTS")
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(3), verts=bm.verts, edges=bm.edges)
    return obj(name, bm, mat, bevel, **k)


def rect(z, hw, hd, cx=0.0, cy=0.0, ch=0.02):
    """Восьмикутний переріз (прямокутник зі зрізаними кутами) на висоті z."""
    ch = min(ch, hw * 0.9, hd * 0.9)
    return [(cx + sx * a, cy + sy * b, z) for sx in (-1, 1) for sy in (-1, 1) for a, b in ((hw, hd - ch), (hw - ch, hd))]


def slab(name, levels, mat, fr=W, bevel=0.0035, **k):
    return hull(name, [p for l in levels for p in rect(*l)], mat, fr, bevel, **k)


def box(name, c, s, mat, fr=W, bevel=0.003, **k):
    return hull(name, [(c[0] + a * s[0] / 2, c[1] + b * s[1] / 2, c[2] + d * s[2] / 2) for a in (-1, 1) for b in (-1, 1) for d in (-1, 1)], mat, fr, bevel, **k)


def tube(name, rings, mat, fr=W, n=24, p=2.3, sub=1, caps=True):
    """М'яка форма: кільця (z, rx, ry, cx, cy), супереліпс із показником p."""
    if LOW:
        n = 10
    bm = bmesh.new()
    rows = []
    for r in rings:
        z, rx, ry, cx, cy = (list(r) + [0, 0])[:5]
        row = []
        for i in range(n):
            a = i / n * math.tau
            c, s = math.cos(a), math.sin(a)
            row.append(bm.verts.new(fr(cx + rx * math.copysign(abs(c) ** (2 / p), c), cy + ry * math.copysign(abs(s) ** (2 / p), s), z)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if caps:
        bm.faces.new(rows[0])
        bm.faces.new(rows[-1])
    return obj(name, bm, mat, sub=sub)


def cyl(name, p0, p1, r, mat, r2=None, n=24, bevel=0.002, fr=W):
    if LOW:
        n = min(n, 8)
    p0, p1 = fr(*p0), fr(*p1)
    d = p1 - p0
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=d.length)
    bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Translation((p0 + p1) / 2) @ V((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4())
    return obj(name, bm, mat, bevel, 2, angle=40)


def chain(name, pts, r, mat, n=12):
    """Палець: гладка трубка вздовж ламаної зі звуженням до кінця."""
    pts = [V(p) for p in pts]
    if LOW:
        n = 4
        pts = [pts[0], pts[len(pts) // 3], pts[len(pts) * 2 // 3], pts[-1]] if len(pts) > 4 else pts
    bm = bmesh.new()
    rows = []
    prev = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        u = (prev - t * prev.dot(t)).normalized() if prev else t.orthogonal().normalized()
        prev = u
        w = t.cross(u)
        k = r * (1 - 0.22 * i / (len(pts) - 1)) * (1.1 if i % 2 == 0 else 0.97)
        rows.append([bm.verts.new(p + (u * math.cos(a) + w * math.sin(a)) * k) for a in (j / n * math.tau for j in range(n))])
    for a, b in zip(rows, rows[1:]):
        for j in range(n):
            bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    for row, p, s in ((rows[0], pts[0], -1), (rows[-1], pts[-1], 1)):
        t = (pts[-1] - pts[-2]).normalized() if s > 0 else (pts[0] - pts[1]).normalized()
        c = bm.verts.new(p + t * r * 0.7)
        for j in range(n):
            bm.faces.new((row[j], row[(j + 1) % n], c))
    return obj(name, bm, mat, sub=1)


def ribbon(name, path, across, w, th, mat, bevel=0.002):
    """Ремінь: стрічка шириною w уздовж точок path, across — напрям ширини."""
    bm = bmesh.new()
    a = V(across).normalized() * w / 2
    rows = [(bm.verts.new(V(p) - a), bm.verts.new(V(p) + a)) for p in path]
    for p, q in zip(rows, rows[1:]):
        bm.faces.new((p[0], p[1], q[1], q[0]))
    return obj(name, bm, mat, bevel, 2, solid=th, angle=60)


def prism(name, poly, y0, y1, mat, fr=W, bevel=0.003, **k):
    """Профіль (x, z), видавлений по y."""
    bm = bmesh.new()
    a = [bm.verts.new(fr(x, y0, z)) for x, z in poly]
    b = [bm.verts.new(fr(x, y1, z)) for x, z in poly]
    bm.faces.new(a)
    bm.faces.new(b)
    n = len(poly)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    return obj(name, bm, mat, bevel, **k)


def face_frame(o, d):
    """Найбільша грань, повернута в бік d: її центр і осі (u — горизонтально, v — вгору)."""
    d = V(d).normalized()
    f = max(o.data.polygons, key=lambda f: f.area * max(0, f.normal.dot(d)) ** 4)
    n = f.normal.copy()
    up = V((0, 0, 1))
    v = (up - n * up.dot(n)).normalized()
    return f.center.copy(), v.cross(n), v, n, [o.data.vertices[i].co.copy() for i in f.vertices]


def mesh(name, verts, faces, mat, th=0.012, fr=W, bevel=0.0025, off=0):
    """Гранована оболонка: задані грані з товщиною."""
    bm = bmesh.new()
    vs = [bm.verts.new(fr(*v)) for v in verts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.connect_verts_nonplanar(bm, angle_limit=math.radians(1), faces=bm.faces)
    o = obj(name, bm, mat, bevel, 2, solid=th)
    o.modifiers["товщина"].offset = off
    return o


def solid(name, low, high, mat, bevel=0.0015):
    """Призма між двома однаковими контурами у світових точках."""
    bm = bmesh.new()
    a, b = [bm.verts.new(p) for p in low], [bm.verts.new(p) for p in high]
    bm.faces.new(a)
    bm.faces.new(b)
    for i in range(len(a)):
        j = (i + 1) % len(a)
        bm.faces.new((a[i], a[j], b[j], b[i]))
    return obj(name, bm, mat, bevel, 2)


def overlay(o, d, k=0.74, h=0.004, mat=None, shift=(0, 0), kv=None):
    """Накладка на грань, повернуту в бік d, зі щілиною довкола — читається як шов панелі."""
    c, u, v, n, vs = face_frame(o, d)
    kv = k if kv is None else kv
    c2 = c + u * shift[0] + v * shift[1]
    P = lambda ku, kw, z: [c2 + u * (p - c).dot(u) * ku + v * (p - c).dot(v) * kw + n * z for p in vs]
    solid(o.name + "_шов", P(k + .045, kv + .045, -.001), P(k + .045, kv + .045, .0008), "black", 0)
    return solid(o.name + "_накладка", P(k, kv, -.001), P(k * .97, kv * .97, h), mat or o.data.materials[0].name and KEY(o), .0015)


def KEY(o):
    return next(k for k, m in M.items() if m == o.data.materials[0])


def rivets(o, d, k=0.82, r=0.0042, count=4, mat="steel"):
    c, u, v, n, vs = face_frame(o, d)
    for i, p in enumerate(sorted(vs, key=lambda p: -(p - c).length)[:count]):
        q = c + (p - c) * k
        cyl(f"{o.name}_гніздо{i}", q - n * .001, q + n * .0007, r * 1.55, "black", n=14, bevel=0, fr=RAW)
        cyl(f"{o.name}_болт{i}", q - n * .001, q + n * .0022, r, mat, n=6, bevel=.0006, fr=RAW)


RAW = lambda x, y, z: V((x, y, z))


def label(txt, size, c, u, v, n, mat="white", lift=.0012):
    cu = bpy.data.curves.new("напис", "FONT")
    cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y = txt, size, .0004, "CENTER", "CENTER"
    t = bpy.data.objects.new("напис", cu)
    sc.collection.objects.link(t)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(t)
    bpy.data.curves.remove(cu)
    mx = Matrix((u, v, n)).transposed().to_4x4()
    mx.translation = c + n * lift
    me.transform(mx)
    me.materials.clear()
    me.materials.append(M[mat])
    o = bpy.data.objects.new("Напис_" + txt, me)
    sc.collection.objects.link(o)
    o.parent = root
    o["bone"], o["skip"] = BONE[0], True


def spline(pts, m=8):
    pts = [V(p) for p in pts]
    P = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for j in range(m):
            t = j / m
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [pts[-1]]


def hose(name, pts, r, mat="black", rib=True, m=10, n=10):
    """Шланг: гофрований (rib) або гладкий кабель."""
    pts = spline(pts, m)
    bm = bmesh.new()
    rows, prev = [], None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        u = (prev - t * prev.dot(t)).normalized() if prev else t.orthogonal().normalized()
        prev = u
        w = t.cross(u)
        k = r * ((1.12 if i % 2 else .86) if rib else 1)
        rows.append([bm.verts.new(p + (u * math.cos(a) + w * math.sin(a)) * k) for a in (j / n * math.tau for j in range(n))])
    for a, b in zip(rows, rows[1:]):
        for j in range(n):
            bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    bm.faces.new(rows[0]), bm.faces.new(rows[-1])
    return obj(name, bm, mat, sub=1)


S2 = lambda pts: [(a * x, y, z) for a in (-1, 1) for x, y, z in pts]
rot = lambda deg, ax: Matrix.Rotation(math.radians(deg), 4, ax)
about = lambda p, m: Matrix.Translation(p) @ m @ Matrix.Translation(-V(p))
SIDES = ((1, W), (-1, MIR))

# Поза: корпус правим плечем назад, голова дивиться туди ж, куди дуло
PELVIS = about((0, 0, 1.1), rot(-10, "Z"))
TORSO = about((0, 0, 1.15), rot(-36, "Z") @ rot(3, "X"))
HEAD = Matrix.Translation(TORSO @ V((0, 0, 1.70)) - V((0, 0, 1.70))) @ about((0, 0, 1.70), rot(-4, "Z") @ rot(3, "X"))

# ================================================================ ШОЛОМ
BONE[:] = ["head", 1]
CUR[0] = HEAD
tube("Голова", [(1.70, .07, .08), (1.74, .085, .11), (1.80, .10, .128), (1.87, .108, .128), (1.93, .098, .118), (1.975, .06, .07)], "black", sub=1)
hull("Купол", S2([(.048, -.04, 1.998), (.044, .06, 1.999), (.084, -.07, 1.974), (.100, .045, 1.970), (.078, .115, 1.955), (.112, -.092, 1.910), (.122, .0, 1.912), (.112, .10, 1.912), (.066, .146, 1.908), (.112, -.085, 1.868), (.122, 0, 1.85), (.11, .105, 1.84), (.066, .144, 1.84), (.05, -.125, 1.935)]), "dark2", bevel=.005)
for s, fr in SIDES:
    mesh(f"Шолом_червона{s}", [(.050, -.012, 2.005), (.046, .062, 2.006), (.108, -.004, 1.975), (.108, .050, 1.974), (.082, .122, 1.959), (.129, .012, 1.922), (.119, .104, 1.922), (.07, .152, 1.915), (.030, .100, 1.985)], [(0, 1, 3, 2), (2, 3, 6, 5), (1, 4, 3), (3, 4, 6), (4, 7, 6), (1, 8, 4)], "red", .010, fr)
    mesh(f"Шолом_перед{s}", [(.046, -.024, 2.005), (.104, -.016, 1.977), (.126, .000, 1.922), (.104, -.118, 1.912), (.079, -.090, 1.965), (.056, -.064, 1.998), (.127, -.03, 1.892), (.106, -.118, 1.888)], [(0, 1, 4, 5), (1, 2, 3, 4), (2, 6, 7, 3)], "dark", .010, fr)
    # Чоло: бічні ребра сталевої плити
    hull(f"Чоло_ребро{s}", [(.044, -.062, 1.992), (.060, -.066, 1.985), (.076, -.092, 1.958), (.074, -.152, 1.886), (.054, -.169, 1.876), (.050, -.12, 1.955), (.06, -.06, 1.96), (.06, -.12, 1.89)], "dark", fr, .003)
    hull(f"Чоло_бік{s}", [(.058, -.070, 1.982), (.080, -.092, 1.958), (.102, -.112, 1.915), (.102, -.112, 1.885), (.070, -.146, 1.885), (.070, -.118, 1.935), (.06, -.05, 1.95), (.09, -.05, 1.89)], "dark2", fr, .003)
    hull(f"Брова{s}", [(0, -.172, 1.876), (0, -.168, 1.857), (.062, -.162, 1.881), (.060, -.156, 1.856), (.126, -.082, 1.892), (.129, -.070, 1.852), (.100, -.045, 1.87), (0, -.12, 1.87), (.118, -.05, 1.895)], "dark", fr, .004)
    # Щока: верхня пластина, виріз, щелепа
    hull(f"Вилиця{s}", [(.121, -.030, 1.848), (.127, -.052, 1.808), (.108, -.096, 1.815), (.072, -.142, 1.803), (.056, -.154, 1.792), (.062, -.148, 1.772), (.104, -.078, 1.766), (.118, -.018, 1.775), (.07, -.06, 1.80), (.113, -.07, 1.826)], "dark", fr, .003)
    hull(f"Щелепа{s}", [(.108, -.060, 1.764), (.062, -.150, 1.768), (.054, -.158, 1.735), (.046, -.130, 1.712), (.086, -.040, 1.728), (.110, -.020, 1.756), (.05, -.05, 1.75), (.098, -.088, 1.742)], "dark", fr, .003)
    box(f"Щока_отвір{s}", (.1005, -.1045, 1.793), (.020, .016, .010), "black", lambda x, y, z, fr=fr: fr(x, y, z), .001)
    hull(f"Щока_сталь{s}", [(.098, -.092, 1.756), (.074, -.134, 1.760), (.070, -.142, 1.738), (.090, -.098, 1.730), (.07, -.10, 1.75)], "steel", fr, .002)
    # Навушник: восьмикутний корпус і концентричні кільця
    cyl(f"Вухо_корпус{s}", (.095, .018, 1.845), (.135, .018, 1.845), .060, "dark", .054, n=8, fr=fr, bevel=.004)
    for k, (r, x, mt) in enumerate(((.046, .1405, "dark2"), (.0385, .1412, "black"), (.0345, .1445, "dark"), (.0225, .1452, "black"), (.019, .149, "steel"), (.006, .1505, "gun"))):
        cyl(f"Вухо{k}{s}", (.12, .018, 1.845), (x, .018, 1.845), r, mt, n=40, fr=fr, bevel=.0012)
    for a in (45, 135, 225, 315):
        q = (math.cos(math.radians(a)) * .0515, math.sin(math.radians(a)) * .0515)
        cyl(f"Вухо_гвинт{a}{s}", (.13, .018 + q[0], 1.845 + q[1]), (.1375, .018 + q[0], 1.845 + q[1]), .0032, "steel", n=6, fr=fr, bevel=.0005)
    hull(f"Потилиця{s}", [(.126, .062, 1.905), (.126, .062, 1.832), (.114, .118, 1.905), (.108, .112, 1.826), (.060, .163, 1.902), (.058, .152, 1.822), (0, .166, 1.902), (0, .156, 1.822), (.09, .04, 1.87), (0, .09, 1.87)], "dark", fr, .004)
    box(f"Потилиця_люк{s}", (.035, .163, 1.865), (.034, .008, .03), "dark2", fr, .002)
    hose(f"Шланг_маски{s}", [fr(.060, -.150, 1.742), fr(.088, -.118, 1.712), fr(.105, -.055, 1.695), fr(.098, .02, 1.69)], .0085)
hull("Чоло", S2([(.042, -.080, 1.986), (.052, -.084, 1.980), (.066, -.112, 1.944), (.064, -.158, 1.886), (.050, -.175, 1.876), (.05, -.12, 1.90), (.04, -.08, 1.96)]), "steel", bevel=.003)
box("Чоло_мітка", (0, -.1475, 1.917), (.034, .010, .0028), "black", bevel=.0005)
for a in (-1, 1):
    box(f"Чоло_мітка{a}", (a * .0185, -.1455, 1.9195), (.0035, .010, .007), "black", bevel=.0005)
VA = [math.radians(x * 5.5) for x in range(-12, 13)]
VL = lambda a: 1.822 - .020 * max(0, 1 - abs(abs(a) - .36) / .30)
VR = lambda a, k: (.112 * k * math.sin(a), .012 - .166 * k * math.cos(a))
mesh("Візор", [p for a in VA for p in ((*VR(a, .985), 1.868), (*VR(a, 1.0), 1.845), (*VR(a, .965), VL(a)))], [f for i in range(24) for f in ((i * 3, i * 3 + 1, i * 3 + 4, i * 3 + 3), (i * 3 + 1, i * 3 + 2, i * 3 + 5, i * 3 + 4))], "visor", .005, bevel=0)
mesh("Візор_рамка", [p for a in VA for p in ((*VR(a, .975), VL(a) + .004), (*VR(a, .985), VL(a) - .009))], [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(24)], "black", .010, bevel=.0015)
hull("Перенісся", S2([(.020, -.166, 1.830), (.034, -.162, 1.806), (.016, -.178, 1.808), (.030, -.12, 1.80), (.012, -.170, 1.834)]), "dark", bevel=.003)
o = hull("Маска", S2([(.030, -.166, 1.806), (.046, -.160, 1.782), (.034, -.187, 1.786), (.036, -.188, 1.740), (.050, -.158, 1.728), (.030, -.172, 1.710), (.030, -.12, 1.715), (.03, -.12, 1.80)]), "steel", bevel=.003)
for i in range(3):
    box(f"Маска_щілина{i}", (0, -.1885, 1.776 - i * .0115), (.034 - i * .004, .006, .0045), "black", bevel=.0008)
cyl("Антена_основа", (-.10, .06, 1.955), (-.108, .065, 1.985), .009, "gun", .006, n=10)
cyl("Антена", (-.108, .065, 1.985), (-.125, .085, 2.12), .0026, "black", .0014, n=8, bevel=0)

# ================================================================ ТУЛУБ
BONE[:] = ["chest", 1]
CUR[0] = TORSO
tube("Костюм", [(1.02, .165, .125), (1.10, .188, .135), (1.2, .188, .13), (1.30, .20, .137), (1.42, .232, .15), (1.54, .25, .145), (1.62, .20, .12), (1.665, .12, .10), (1.70, .085, .09), (1.77, .076, .084)], "fabric", sub=2)
for i in range(5):
    z = 1.672 + i * .015
    tube(f"Шия{i}", [(z, .088, .092), (z + .006, .093, .097), (z + .012, .088, .092)], "black", n=28, caps=False)
# Комір: гранований, спереду нижчий
A = [math.radians(a) for a in (-128, -96, -64, -32, 0, 32, 64, 96, 128)]
ring = lambda r, z, dip, ry=1.0: [(r * math.sin(a), -r * ry * math.cos(a) + .005, z - dip * max(0, math.cos(a))) for a in A]
low, mid, hi = ring(.172, 1.655, .030, .95), ring(.140, 1.705, .030), ring(.118, 1.722, .034)
for i in range(8):
    vs = [V(p) for p in (low[i], low[i + 1], mid[i], mid[i + 1], hi[i], hi[i + 1])]
    ce = sum(vs, V()) / 6
    vs = [ce + (p - ce) * .975 for p in vs]
    mesh(f"Комір{i}", [tuple(p) for p in vs], [(0, 1, 3, 2), (2, 3, 5, 4)], "steel" if i in (3, 4) else "dark", .018, bevel=.003)

cu = hull("Кіраса", S2([(.085, -.128, 1.650), (.185, -.085, 1.635), (.246, -.050, 1.565), (.250, -.075, 1.500), (.205, -.165, 1.500), (.125, -.224, 1.496), (.055, -.238, 1.496), (.050, -.214, 1.405), (.105, -.205, 1.390), (.190, -.145, 1.400), (.232, -.06, 1.425), (.20, .0, 1.60), (.20, .0, 1.43)]), "dark", bevel=.005)
overlay(cu, DIR(0, -1, .8), .40, .004, "dark", (0, -.022), .46)
st = hull("Грудна_сталь", S2([(.030, -.170, 1.618), (.046, -.176, 1.606), (.056, -.214, 1.553), (.052, -.224, 1.545), (.022, -.190, 1.606), (.026, -.226, 1.562), (.04, -.14, 1.58)]), "steel", bevel=.003)
for a in (-1, 1):
    cyl(f"Грудна_сталь_болт{a}", (a * .041, -.205, 1.561), (a * .0415, -.2235, 1.566), .0036, "gun", n=6, bevel=.0005)
for s, fr in SIDES:
    # Вогні в скошеній нижній смузі
    c, u, v, n, vs = face_frame(cu, DIR(.55 * s, -1, -.25))
    c = c + u * (-.006 * s)
    frx = lambda x, y, z, c=c, u=u, v=v, n=n: c + u * x + v * z + n * y
    hull(f"Вогонь_короб{s}", [(x, y, z) for x, z in ((-.040, .021), (.040, .021), (.044, .012), (.044, -.015), (.036, -.022), (-.036, -.022), (-.044, -.015), (-.044, .012)) for y in (-.002, .004)], "dark2", frx, .0015)
    for j in (-1, 1):
        box(f"Вогонь_гніздо{s}{j}", (0, .0042, j * .0082), (.066, .002, .0125), "black", frx, .0008)
        box(f"Вогонь{s}{j}", (0, .0050, j * .0082), (.060, .003, .0078), "light", frx, .001)
    # Тонка червона облямівка вздовж ребра
    ribbon(f"Облямівка{s}", [fr(.108, -.2325, 1.5065), fr(.130, -.2225, 1.5060), fr(.205, -.1665, 1.5105)], DIR(0, -.35, 1), .0055, .0022, "red", .0005)
    # Боки й прес
    o = hull(f"Бік{s}", [(.150, -.160, 1.392), (.232, -.060, 1.418), (.236, .040, 1.43), (.205, .035, 1.30), (.205, -.050, 1.285), (.130, -.145, 1.300), (.16, -.02, 1.36)], "dark2", fr, .004)
    overlay(o, DIR(s, -.9, 0), .62, .004)
    for j in range(3):
        z = 1.382 - j * .043
        hull(f"Прес{s}{j}", [(.048, -.185 + j * .006, z), (.046, -.183 + j * .006, z - .037), (.118, -.160 + j * .006, z - .003), (.110, -.156 + j * .006, z - .035), (.05, -.12, z), (.11, -.10, z), (.05, -.12, z - .037), (.11, -.10, z - .037), (.085, -.181 + j * .006, z - .018)], "dark2", fr, .003)
    # Наплічні лямки: товсті ланки з червоною вставкою, далі пряжки-драбинка
    L_ = [(-.178, 1.618), (-.128, 1.672), (-.060, 1.708), (.020, 1.712), (.095, 1.690), (.150, 1.640)]
    for j, (a, b) in enumerate(zip(L_, L_[1:])):
        d = (V((0, *b)) - V((0, *a))).normalized()
        nn = V((0, -d.z, d.y))
        nn = nn if nn.z > 0 else -nn
        e = .0025
        A0, B0 = V((0, *a)) + d * e, V((0, *b)) - d * e
        pts = [(x, *(p + nn * h).yz) for p in (A0, B0) for x, h in ((.112, -.004), (.112, .013), (.122, .021), (.176, .021), (.187, .012), (.187, -.004))]
        hull(f"Лямка{s}{j}", pts, "dark" if j in (0, 3) else "dark2", fr, .003)
        if j in (1, 2, 4):
            hull(f"Лямка_червона{s}{j}", [(x, *(p + nn * h).yz) for p in (A0 + d * .006, B0 - d * .006) for x, h in ((.126, .019), (.128, .0245), (.172, .0245), (.174, .019))], "red", fr, .002)
    ribbon(f"Ремінь{s}", [fr(.150, -.170, 1.617), fr(.152, -.200, 1.565), fr(.152, -.212, 1.515)], DIR(1, 0, 0), .036, .006, "pouch")
    for j, t in enumerate((.12, .46, .80)):
        p = V((.151, -.172, 1.612)).lerp(V((.152, -.216, 1.512)), t)
        dn = V((0, -.044, -.100)).normalized()
        nn = V((0, dn.z, -dn.y))
        nn = nn if nn.y < 0 else -nn
        g = lambda x, y, z, p=p, dn=dn, nn=nn, fr=fr: fr(*(p + V((x, 0, 0)) + nn * y - dn * z))
        h = .024 if j == 0 else .020
        for z in (-h / 2, h / 2):
            box(f"Пряжка{s}{j}{z:.2f}", (0, .010, z), (.050, .010, .006), "steel" if j == 0 else "gun", g, .0015)
        for x in (-.022, .022):
            box(f"Пряжка_б{s}{j}{x}", (x, .010, 0), (.006, .010, h), "steel" if j == 0 else "gun", g, .0015)
hull("Прес_центр", S2([(.040, -.196, 1.392), (.030, -.200, 1.372), (.036, -.190, 1.318), (.028, -.180, 1.262), (.034, -.13, 1.39), (.034, -.12, 1.26)]), "dark", bevel=.003)

# Спина й ранець
hull("Спина", S2([(.13, .13, 1.66), (.22, .10, 1.60), (.235, .08, 1.45), (.19, .10, 1.32), (.15, .175, 1.62), (.17, .18, 1.45), (.14, .16, 1.32), (.1, .05, 1.5)]), "dark2", bevel=.005)
slab("Ранець", [(1.300, .150, .060, 0, .245, .03), (1.335, .178, .085, 0, .250, .035), (1.625, .182, .090, 0, .250, .04), (1.675, .150, .070, 0, .245, .035)], "dark2", bevel=.005)
for s, fr in SIDES:
    o = slab(f"Ранець_відсік{s}", [(1.325, .030, .060, .185, .245, .014), (1.350, .042, .078, .188, .245, .018), (1.470, .042, .078, .188, .245, .018), (1.487, .034, .066, .186, .245, .014)], "pouch", fr, .005)
    o = slab(f"Ранець_короб{s}", [(1.497, .034, .062, .186, .245, .014), (1.512, .040, .074, .188, .245, .018), (1.618, .040, .074, .188, .245, .018), (1.640, .030, .058, .184, .245, .014)], "dark", fr, .004)
    overlay(o, DIR(s, 0, 0), .66, .005, "dark2")
    rivets(o, DIR(s, 0, 0), .86, .0032)
    box(f"Ранець_застібка{s}", (.231, .245, 1.452), (.008, .040, .022), "gun", fr, .002)
    # Червоні «вуха» над плечима
    o = hull(f"Ранець_верх{s}", [(.085, .165, 1.690), (.085, .165, 1.775), (.120, .155, 1.795), (.180, .160, 1.785), (.205, .170, 1.745), (.205, .175, 1.690), (.085, .310, 1.690), (.085, .305, 1.770), (.175, .305, 1.765), (.200, .300, 1.735), (.200, .310, 1.690)], "dark", fr, .004)
    mesh(f"Ранець_червона{s}", [(.095, .158, 1.800), (.122, .150, 1.801), (.183, .155, 1.790), (.211, .165, 1.748), (.095, .300, 1.780), (.118, .308, 1.780), (.178, .310, 1.771), (.206, .306, 1.738)], [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6)], "red", .010, fr)
    overlay(o, DIR(0, 1, 0), .62, .005, "dark2")
    cyl(f"Сопло{s}", (.085, .265, 1.315), (.085, .275, 1.262), .034, "gun", .040, n=20, fr=fr, bevel=.003)
    cyl(f"Сопло_дно{s}", (.085, .275, 1.264), (.085, .2755, 1.2605), .032, "black", n=20, fr=fr, bevel=0)
    hull(f"Ранець_рейка{s}", [(.118, y, z) for y in (.33, .350) for z in (1.35, 1.60)] + [(.140, y, z) for y in (.33, .348) for z in (1.36, 1.59)], "dark", fr, .003)
    hose(f"Шланг_спина{s}", [fr(.150, .335, 1.40), fr(.205, .345, 1.36), fr(.225, .28, 1.29), fr(.205, .16, 1.27), fr(.195, .09, 1.31)], .010)
fm = slab("Рама", [(1.455, .060, .030, 0, .352, .02), (1.485, .098, .040, 0, .355, .03), (1.600, .098, .040, 0, .355, .03), (1.632, .062, .030, 0, .352, .02)], "steel", bevel=.004)
box("Рама_ніша", (0, .396, 1.545), (.106, .006, .072), "black", bevel=.002)
o = box("Рама_червона", (0, .398, 1.545), (.092, .012, .054), "red", bevel=.003)
rivets(o, DIR(0, 1, 0), .84, .003)
for j in range(3):
    box(f"Рама_ребро{j}", (0, .392, 1.600 + j * .011), (.080, .010, .006), "gun", bevel=.0015)
hull("Ранець_ручка", S2([(.062, .20, 1.690), (.062, .20, 1.760), (.055, .31, 1.690), (.055, .30, 1.745), (.062, .25, 1.770)]), "steel", bevel=.004)
box("Ранець_низ", (0, .345, 1.425), (.070, .022, .046), "steel", bevel=.003)
for j in range(5):
    box(f"Решітка{j}", (0, .338, 1.392 - j * .0125), (.150, .012, .006), "gun", bevel=.0015)

# ================================================================ ПОЯС І ТАЗ
BONE[:] = ["hips", 1]
CUR[0] = PELVIS
tube("Таз", [(.93, .10, .09), (.98, .155, .12), (1.06, .185, .135), (1.14, .190, .138)], "fabric", sub=2)
tube("Пояс", [(1.140, .203, .150), (1.146, .212, .158), (1.200, .212, .158), (1.206, .203, .150)], "dark2", n=10, p=2.6, sub=0, caps=False)
slab("Пряжка", [(1.130, .046, .014, 0, -.166, .005), (1.146, .056, .019, 0, -.168, .006), (1.200, .056, .019, 0, -.168, .006), (1.216, .046, .014, 0, -.166, .005)], "steel", bevel=.003)
box("Пряжка_вставка", (0, -.1885, 1.173), (.062, .006, .040), "dark", bevel=.002)
box("Пряжка_язичок", (0, -.1925, 1.150), (.020, .006, .016), "steel", bevel=.0015)
for a in (-1, 1):
    cyl(f"Пряжка_болт{a}", (a * .046, -.18, 1.204), (a * .046, -.1895, 1.204), .003, "gun", n=6, bevel=.0004)
for s, fr in SIDES:
    for j, (x, y, a, w, h) in enumerate(((.108, -.172, 14, .036, .126), (.186, -.125, 46, .034, .118), (.222, -.03, 82, .034, .112), (.205, .075, 120, .036, .120), (.10, .165, 168, .038, .112))):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        g = lambda u, d, z, x=x, y=y, ca=ca, sa=sa, fr=fr: fr(x + u * ca + d * sa, y + u * sa - d * ca, z)
        z1 = 1.222
        z0 = z1 - h
        o = slab(f"Підсумок{s}{j}", [(z0, w - .006, .022, 0, .020, .008), (z0 + .016, w, .028, 0, .022, .010), (z1 - .02, w, .028, 0, .022, .010), (z1 - .006, w - .005, .022, 0, .020, .008)], "pouch", g, .004)
        hull(f"Клапан{s}{j}", [(b * (w + .002), d, z) for b in (-1, 1) for d, z in ((.048, z1 - .046), (.054, z1 - .042), (.054, z1 - .014), (.040, z1 + .002), (.000, z1 + .002), (.0, z1 - .02))], "dark2", g, .003)
        box(f"Застібка{s}{j}", (0, .0565, z1 - .046), (.018, .006, .022), "gun", g, .0015)
        ribbon(f"Стропа{s}{j}", [g(0, .0515, z0 + .012), g(0, .0525, z1 - .05)], g(1, 0, 0) - g(0, 0, 0), .012, .003, "black", .0005)
hull("Пах", S2([(.105, -.150, 1.135), (.060, -.178, 1.125), (.050, -.185, 1.045), (.086, -.160, 1.060), (.036, -.168, .965), (.026, -.12, .945), (.04, -.09, 1.1)]), "dark", bevel=.004)
hull("Крижі", S2([(.14, .145, 1.135), (.12, .172, 1.08), (.05, .155, .985), (.05, .09, 1.1)]), "dark2", bevel=.004)

# ================================================================ НОГИ
#            коліно             щиколотка        розворот стопи
LEGS = {1: ((.160, -.035, .600), (.200, .030, .150), .22), -1: ((-.160, -.035, .605), (-.200, .030, .150), .22)}
for s in (1, -1):
    BONE[:] = ["leg", s]
    CUR[0] = Matrix()
    knee, ank, yaw = V(LEGS[s][0]), V(LEGS[s][1]), LEGS[s][2]
    hip = PELVIS @ V((.122 * s, 0, 1.045))
    out = (yaw * .45 * s, -1, 0)
    T, S = F(hip, knee, fwd=out, side=s), F(knee, ank, fwd=(yaw * .7 * s, -1, 0), side=s)
    tl, sl = T.len, S.len
    tube(f"Стегно{s}", [(-.02, .080, .085), (.06, .092, .098), (.18, .112, .118), (.30, .128, .132), (.40, .126, .134), (tl + .03, .095, .11)], "fabric", T, sub=2)
    tube(f"Литка_тк{s}", [(-.02, .066, .07), (.06, .07, .078), (.2, .086, .096, 0, .014), (.31, .092, .104, 0, .016), (.40, .082, .09), (sl + .02, .08, .085)], "fabric", S, sub=2)
    dT = lambda x, y, z: T(x, y, z) - T(0, 0, 0)
    dS = lambda x, y, z: S(x, y, z) - S(0, 0, 0)
    # Нижнє стегно: широкий гранований щит із вирізом під коліно
    tube(f"Стегно_пасок{s}", [(.196, .118, .126), (.201, .126, .134), (.222, .127, .135), (.227, .119, .127)], "dark2", T, n=12, p=2.2, sub=0, caps=False)
    for a in (-1, 1):
        o = hull(f"Щит_стегна{s}{a}", [(a * .030, -.128, .185), (a * .100, -.092, .190), (a * .132, -.010, .190), (a * .112, .080, .185), (a * .050, -.132, .120), (a * .112, -.085, .060), (a * .128, -.005, .060), (a * .106, .075, .075), (a * .078, -.112, .055), (a * .06, 0, .12)], "dark", T, .004)
    hull(f"Щит_стегна_верх{s}", S2([(.046, -.130, .186), (.044, -.136, .150), (.030, -.130, .128), (.04, -.06, .16)]), "dark2", T, .003)
    # Сталева плита з вирізами
    P = [(-.058, .175), (.030, .168), (.048, .195), (.048, .235), (.060, .250), (.060, .318), (.048, .330), (.048, .385), (.022, .412), (-.030, .412), (-.062, .372)]
    o = prism(f"Стегно_сталь{s}", P, -.152, -.126, "steel", T, .003)
    prism(f"Стегно_сталь_тінь{s}", [(x * 1.06, (z - .29) * 1.04 + .29) for x, z in P], -.134, -.118, "dark2", T, .003)
    for i, (x, z) in enumerate(((-.040, .365), (.034, .375), (-.040, .200), (.030, .200), (.036, .285))):
        cyl(f"Стегно_гніздо{s}{i}", (x, -.15, z), (x, -.1528, z), .0075, "black", n=16, fr=T, bevel=0)
        cyl(f"Стегно_болт{s}{i}", (x, -.15, z), (x, -.1545, z), .0048, "gun", n=6, fr=T, bevel=.0006)
    # Червоний борт: три ланки
    o = hull(f"Борт1{s}", [(.070, -.130, .455), (.112, -.095, .475), (.130, -.045, .470), (.126, -.040, .405), (.098, -.115, .398), (.068, -.132, .415), (.08, -.04, .44)], "red", T, .003)
    rivets(o, dT(.6, -1, 0), .74, .0034)
    hull(f"Борт2{s}", [(.074, -.126, .392), (.110, -.095, .398), (.136, -.035, .398), (.136, -.035, .285), (.112, -.092, .280), (.080, -.124, .290), (.09, -.03, .34)], "red", T, .003)
    hull(f"Борт3{s}", [(.078, -.122, .275), (.114, -.088, .272), (.140, -.030, .276), (.138, -.028, .165), (.108, -.092, .150), (.082, -.118, .185), (.09, -.03, .22)], "red", T, .003)
    # Кобура-контейнер
    o = slab(f"Контейнер{s}", [(.190, .020, .046, .158, .025, .012), (.215, .028, .058, .160, .025, .014), (.400, .028, .060, .162, .025, .014), (.425, .020, .046, .160, .025, .012)], "dark2", T, .004)
    overlay(o, dT(1, 0, 0), .70, .005, "pouch")
    box(f"Контейнер_кришка{s}", (.164, .025, .388), (.062, .124, .030), "dark", T, .004)
    box(f"Контейнер_замок{s}", (.197, .025, .372), (.008, .026, .026), "gun", T, .002)
    for z in (.255, .335):
        tube(f"Стегно_стропа{s}{z}", [(z - .011, .131, .128), (z, .134, .131), (z + .011, .131, .128)], "black", T, n=32, caps=False)
    # Коліно
    K = F(knee + V((0, 0, .1)), knee - V((0, 0, .1)), fwd=(yaw * .6 * s, -1, 0), side=s)
    dK = lambda x, y, z: K(x, y, z) - K(0, 0, 0)
    for j in range(5):
        tube(f"Коліно_гармошка{s}{j}", [(.01 + j * .03, .080, .086), (.024 + j * .03, .087, .094), (.038 + j * .03, .080, .086)], "black", K, n=28, caps=False)
    hull(f"Коліно_основа{s}", S2([(.066, -.110, .200), (.098, -.070, .175), (.104, -.060, .075), (.068, -.085, -.015), (.045, -.120, -.015), (.07, -.02, .16), (.07, -.02, .02)]), "dark2", K, .004)
    o = hull(f"Коліно{s}", S2([(.050, -.128, .188), (.080, -.095, .172), (.040, -.172, .098), (.094, -.092, .100), (.044, -.142, -.004), (.070, -.092, .004), (.05, -.06, .1)]), "red", K, .004)
    rivets(o, dK(0, -1, -.4), .80, .0036)
    hull(f"Коліно_сталь{s}", S2([(.044, -.118, .206), (.072, -.092, .190), (.076, -.100, .172), (.047, -.139, .176), (.04, -.07, .18)]), "steel", K, .003)
    hull(f"Коліно_вставка{s}", S2([(.026, -.141, .178), (.020, -.154, .156), (.026, -.118, .17), (.018, -.12, .15)]), "dark", K, .002)
    for a in (-1, 1):
        o = hull(f"Коліно_вузол{s}{a}", [(a * .084, y, z) for y in (-.040, .045) for z in (.045, .150)] + [(a * .116, y, z) for y in (-.022, .028) for z in (.062, .133)], "dark", K, .004)
        cyl(f"Коліно_вісь{s}{a}", (a * .11, .003, .098), (a * .121, .003, .098), .020, "gun", n=20, fr=K, bevel=.002)
        cyl(f"Коліно_вісь_болт{s}{a}", (a * .11, .003, .098), (a * .124, .003, .098), .009, "steel", n=6, fr=K, bevel=.001)
    # Гомілка
    o = hull(f"Гомілка_плита{s}", S2([(.050, -.128, .285), (.084, -.080, .285), (.040, -.108, .060), (.064, -.066, .060), (.06, -.0, .28), (.05, -.0, .07)]), "dark", S, .004)
    overlay(o, dS(0, -1, 0), .66, .0035, None, (0, 0), .78)
    o = hull(f"Гомілка_пояс{s}", S2([(.056, -.146, .365), (.066, -.136, .378), (.060, -.148, .300), (.068, -.136, .286), (.092, -.098, .370), (.092, -.098, .292), (.05, -.04, .33)]), "dark", S, .004)
    rivets(o, dS(0, -1, 0), .84, .0034)
    for a in (-1, 1):
        o = hull(f"Литка_щит{s}{a}", [(a * .076, -.112, .345), (a * .084, -.100, .400), (a * .108, -.040, .428), (a * .118, .030, .405), (a * .112, .070, .330), (a * .110, .020, .235), (a * .096, -.050, .205), (a * .078, -.104, .250), (a * .140, -.040, .350), (a * .141, -.004, .345), (a * .134, -.030, .285), (a * .06, 0, .32)], "dark2" if a < 0 else "dark", S, .004)
        rivets(o, dS(a, -.4, 0), .72, .0034, 3)
    o = hull(f"Гомілка_червона{s}", [(.120, .020, .415), (.146, .012, .395), (.154, .020, .330), (.142, .045, .260), (.112, .085, .300), (.112, .085, .390), (.09, .04, .34)], "red", S, .003)
    hull(f"Гомілка_червона_низ{s}", [(.080, -.030, .215), (.098, .010, .220), (.092, .060, .205), (.074, .050, .070), (.082, .005, .065), (.070, -.036, .075), (.05, .01, .14)], "red", S, .003)
    hull(f"Гомілка_червона_вн{s}", [(-.078, -.020, .200), (-.092, .020, .205), (-.080, .060, .190), (-.066, .050, .070), (-.074, .005, .065), (-.05, .01, .14)], "red", S, .003)
    hull(f"Литка_зад{s}", S2([(.052, .118, .40), (.090, .075, .39), (.092, .070, .22), (.054, .132, .27), (.044, .098, .10), (.062, .05, .10)]), "dark2", S, .004)
    o = hull(f"Литка_зад_червона{s}", S2([(.036, .134, .375), (.040, .142, .29), (.030, .116, .13), (.026, .09, .13), (.034, .10, .37)]), "red", S, .003)
    overlay(o, dS(0, 1, 0), .55, .004, "dark")
    # Щиколотка
    B = F(V((ank.x, ank.y, 1)), V((ank.x, ank.y, 0)), fwd=(yaw * s, -1, 0), side=s)
    dB = lambda x, y, z: B(x, y, z) - B(0, 0, 0)
    tube(f"Халява{s}", [(.07, .072, .095), (.13, .074, .088), (.20, .078, .086), (.26, .078, .084)], "black", B, sub=1)
    o = hull(f"Щиколотка{s}", S2([(.046, -.112, .272), (.084, -.070, .262), (.050, -.142, .205), (.098, -.082, .190), (.052, -.130, .178), (.102, -.060, .165), (.07, -.01, .25), (.08, -.0, .18)]), "steel", B, .004)
    rivets(o, dB(0, -1, .5), .80, .0034)
    for a in (-1, 1):
        hull(f"Щиколотка_вузол{s}{a}", [(a * .076, y, z) for y in (-.030, .060) for z in (.120, .235)] + [(a * .104, y, z) for y in (-.012, .045) for z in (.140, .215)], "dark2", B, .004)
    # Черевик: носак, дві червоні ланки підйому, п'ята, рубана підошва
    hull(f"Черевик{s}", S2([(.072, .115, .050), (.064, .112, .150), (.080, .020, .165), (.080, -.080, .150), (.088, -.130, .050), (.086, .040, .050), (.05, -.12, .13)]), "dark2", B, .005)
    o = hull(f"Носак{s}", S2([(.060, -.165, .112), (.088, -.135, .092), (.096, -.140, .048), (.088, -.235, .048), (.058, -.272, .048), (.054, -.262, .078), (.082, -.228, .074), (.046, -.222, .104)]), "dark", B, .004)
    o = hull(f"Підйом1{s}", S2([(.044, -.098, .182), (.078, -.072, .165), (.088, -.105, .110), (.056, -.150, .143), (.04, -.06, .12)]), "red", B, .003)
    o = hull(f"Підйом2{s}", S2([(.052, -.153, .139), (.084, -.112, .106), (.086, -.150, .090), (.050, -.205, .114), (.04, -.12, .09)]), "red", B, .003)
    hull(f"П'ята{s}", S2([(.070, .128, .060), (.056, .134, .135), (.084, .062, .140), (.092, .055, .060), (.05, .05, .09)]), "red", B, .003)
    for j, (y0, y1, w) in enumerate(((.150, .062, .088), (.056, -.030, .092), (-.036, -.130, .100), (-.136, -.225, .102), (-.231, -.292, .084))):
        tap = .78 if j == 4 else .97
        hull(f"Підошва{s}{j}", [(b * w * k, y, z) for b in (-1, 1) for y, k in ((y0, 1), (y1, tap)) for z in (.004, .046)] + [(b * (w + .006) * k, y, .026) for b in (-1, 1) for y, k in ((y0, 1), (y1, tap))], "black", B, .003)
        for b in (-1, 1):
            box(f"Підошва_зуб{s}{j}{b}", (b * (w * (tap + 1) / 2 - .002), (y0 + y1) / 2, .018), (.018, .026, .034), "dark2", B, .003)
    hull(f"Підошва_основа{s}", S2([(.080, .14, .016), (.080, .14, .050), (.094, -.18, .016), (.094, -.18, .050), (.062, -.275, .016), (.062, -.275, .050)]), "black", B, .002)

# ================================================================ АВТОМАТ
BONE[:] = ["weapon", 1]
CUR[0] = Matrix()
gx = V((0, -1, 0))
GRIP = V((-.225, -.150, 1.235))
gy = gx.cross(V((0, 0, 1))).normalized()
gz = gy.cross(gx).normalized()
if gz.z < 0:
    gy, gz = -gy, -gz
PX = .0018
G = lambda x, y, z: GRIP + gx * (x + .024) + gy * y + gz * (z + .125)
q = lambda *pts: [((x - 700) * PX, (800 - y) * PX) for x, y in pts]
qx, qz = lambda x: (x - 700) * PX, lambda y: (800 - y) * PX
Q = lambda n, y, mat, *pts, b=.003: prism(n, q(*pts), -y, y, mat, G, b)
# Приклад: корпус, потиличник, щока, виріз
Q("Приклад", .024, "steel", (560, 772), (612, 772), (640, 786), (694, 788), (694, 812), (560, 812), b=.004)
Q("Приклад_низ", .021, "dark", (560, 808), (694, 808), (694, 828), (660, 832), (634, 846), (606, 866), (560, 866), b=.004)
Q("Приклад_потиличник", .029, "dark2", (541, 766), (562, 766), (562, 872), (548, 872), (541, 858), b=.005)
for j in range(5):
    Q(f"Потиличник_ребро{j}", .030, "black", (539, 780 + j * 17), (544, 780 + j * 17), (544, 788 + j * 17), (539, 788 + j * 17), b=.001)
Q("Приклад_щока", .0265, "dark", (572, 766), (628, 766), (640, 780), (640, 790), (572, 790), b=.004)
# Ствольна: верх, корпус, шахта магазина
Q("Ствольна", .030, "steel", (686, 786), (706, 770), (868, 770), (868, 826), (704, 826), (686, 812), b=.004)
Q("Ствольна_верх", .022, "dark", (704, 762), (776, 762), (790, 772), (700, 772), b=.003)
Q("Ствольна_низ", .026, "dark", (700, 822), (868, 822), (868, 834), (846, 846), (752, 846), (736, 838), (700, 836), b=.004)
Q("Шахта", .028, "dark", (752, 832), (846, 832), (846, 858), (838, 866), (758, 866), (752, 858), b=.004)
# Цівка: корпус, верхня рейка, нижній кожух
Q("Цівка", .031, "dark", (862, 776), (1046, 778), (1062, 792), (1062, 820), (1040, 832), (862, 832), b=.004)
Q("Цівка_верх", .024, "steel", (862, 766), (1036, 768), (1048, 780), (862, 780), b=.003)
Q("Цівка_низ", .022, "dark2", (850, 828), (1052, 830), (1046, 846), (1004, 850), (990, 858), (930, 858), (915, 850), (850, 850), b=.004)
Q("Планка", .012, "gun", (738, 760), (1040, 762), (1040, 770), (738, 770), b=.001)
for i in range(17):
    box(f"Планка_зуб{i}", (qx(870 + i * 10), 0, qz(758.5)), (.0105, .025, .007), "gun", G, .001)
# Приціл
Q("Приціл_основа", .017, "gun", (742, 754), (862, 754), (858, 763), (746, 763), b=.002)
Q("Приціл", .021, "dark2", (736, 742), (750, 734), (792, 734), (800, 740), (852, 742), (868, 750), (868, 756), (736, 756), b=.003)
for i in range(4):
    Q(f"Приціл_ребро{i}", .0225, "gun", (804 + i * 11, 738), (810 + i * 11, 738), (810 + i * 11, 752), (804 + i * 11, 752), b=.001)
cyl("Приціл_лінза", (qx(864), 0, qz(748)), (qx(874), 0, qz(748)), .0135, "gun", fr=G)
cyl("Приціл_скло", (qx(873), 0, qz(748)), (qx(874.6), 0, qz(748)), .0105, "visor", fr=G, bevel=0)
cyl("Приціл_барабан", (qx(772), 0, qz(736)), (qx(772), 0, qz(727)), .011, "gun", fr=G, n=12)
# Ствол
cyl("Ствол", (qx(1050), 0, qz(803)), (qx(1096), 0, qz(803)), .0135, "gun", fr=G)
cyl("Ствол_гайка", (qx(1060), 0, qz(803)), (qx(1072), 0, qz(803)), .020, "dark2", fr=G, n=8, bevel=.002)
cyl("Дульник", (qx(1086), 0, qz(803)), (qx(1124), 0, qz(803)), .0215, "gun", fr=G, bevel=.003)
cyl("Дульник_кільце", (qx(1118), 0, qz(803)), (qx(1125), 0, qz(803)), .0195, "dark", fr=G, bevel=.002)
cyl("Дульник_отвір", (qx(1124), 0, qz(803)), (qx(1125.6), 0, qz(803)), .0115, "black", fr=G, bevel=0)
for i in range(3):
    box(f"Дульник_щілина{i}", (qx(1094 + i * 8), 0, qz(803)), (.007, .0445, .010), "black", G, .001)
cyl("Нижній_ствол", (qx(1040), 0, qz(838)), (qx(1100), 0, qz(838)), .0095, "gun", fr=G)
cyl("Нижній_ствол_отвір", (qx(1099), 0, qz(838)), (qx(1100.6), 0, qz(838)), .005, "black", fr=G, bevel=0)
Q("Мушка", .009, "gun", (1018, 764), (1024, 750), (1036, 746), (1042, 750), (1044, 764), b=.002)
# Магазин, руків'я, скоба
Q("Магазин", .019, "dark2", (764, 860), (834, 860), (829, 918), (760, 918), b=.003)
Q("Магазин_п'ята", .022, "dark", (757, 912), (832, 912), (831, 924), (757, 924), b=.003)
for y in (-1, 1):
    for i in range(2):
        prism(f"Магазин_паз{i}{y}", q((782 + i * 22, 872), (786 + i * 22, 872), (784 + i * 22, 908), (780 + i * 22, 908)), y * .0185, y * .0196, "black", G, 0)
Q("Руків'я", .017, "black", (688, 832), (724, 834), (710, 892), (700, 910), (664, 898), (670, 876), b=.006)
ribbon("Скоба", [G(qx(x), 0, qz(y)) for x, y in ((722, 838), (724, 862), (736, 872), (752, 868), (760, 850))], gy, .014, .0045, "dark", .001)
ribbon("Гачок", [G(qx(x), 0, qz(y)) for x, y in ((737, 838), (734, 849), (739, 860))], gy, .008, .005, "steel", .001)
for y in (-1, 1):
    n = gy * y
    u = gx if gx.cross(gz).dot(n) < 0 else -gx
    fr = lambda a, b, x, yy, y=y: lambda X, Y, Z: G(qx(x) + X, y * (a + Y), qz(yy) + Z)
    # Накладка з вогнем на ствольній і прикладі
    oct_ = lambda L, H, c: [(-L, H - c), (-L + c, H), (L - c, H), (L, H - c), (L, -H + c), (L - c, -H), (-L + c, -H), (-L, -H + c)]
    for nm, x, yy, a, L, H in (("ствольна", 735, 800, .030, .062, .022), ("приклад", 622, 800, .0235, .050, .016)):
        f = fr(a, 0, x, yy)
        hull(f"Накладка_{nm}{y}", [(X, Y, Z) for X, Z in oct_(L, H, .008) for Y in (-.002, .0035)], "dark", f, .0015)
        hull(f"Накладка_{nm}_ніша{y}", [(X, Y, Z) for X, Z in oct_(L * .78, H * .50, .003) for Y in (.0, .0042)], "black", f, .0005)
        hull(f"Накладка_{nm}_вогонь{y}", [(X, Y, Z) for X, Z in oct_(L * .70, H * .32, .001) for Y in (.0, .0056)], "light", f, .001)
    # Вікно викидача
    f = fr(.030, 0, 812, 796)
    hull(f"Вікно{y}", [(X, Y, Z) for X, Z in oct_(.056, .020, .006) for Y in (-.002, .001)], "black", f, 0)
    hull(f"Затвор{y}", [(X, Y, Z) for X, Z in oct_(.040, .010, .003) for Y in (-.002, .0025)], "gun", f, .001)
    hull(f"Вікно_борт{y}", [(X, Y, Z) for X, Z in ((-.060, -.018), (.060, -.018), (.060, -.028), (-.050, -.028)) for Y in (-.002, .006)], "steel", f, .0015)
    # П'ять зарядів у спільній рамці
    f = fr(.031, 0, 958, 812)
    hull(f"Заряди_рамка{y}", [(X, Y, Z) for X, Z in oct_(.166, .019, .006) for Y in (-.002, .003)], "dark2", f, .0015)
    for i in range(5):
        f2 = fr(.031, 0, 895 + i * 31.5, 812)
        hull(f"Заряд_ніша{i}{y}", [(X, Y, Z) for X, Z in oct_(.0265, .0135, .002) for Y in (.0, .0036)], "black", f2, 0)
        hull(f"Заряд{i}{y}", [(X, Y, Z) for X, Z in oct_(.0225, .0100, .0015) for Y in (.0, .0052)], "light", f2, .001)
    for i in range(6):
        f2 = fr(.031, 0, 884 + i * 27, 787)
        hull(f"Цівка_отвір{i}{y}", [(X, Y, Z) for X, Z in oct_(.020, .0055, .005) for Y in (-.002, .0008)], "black", f2, 0)
    for i in range(5):
        f2 = fr(.024, 0, 892 + i * 30, 773)
        hull(f"Рейка_отвір{i}{y}", [(X, Y, Z) for X, Z in oct_(.015, .0042, .003) for Y in (-.002, .0008)], "black", f2, 0)
    for i, (x, yy, a) in enumerate(((697, 818, .030), (858, 778, .030), (858, 818, .030), (760, 777, .030), (872, 826, .031), (1050, 800, .031), (575, 800, .024), (760, 852, .028), (838, 852, .028), (575, 852, .021))):
        cyl(f"Гвинт_гн{i}{y}", (qx(x), y * a, qz(yy)), (qx(x), y * (a + .0008), qz(yy)), .0054, "black", fr=G, n=14, bevel=0)
        cyl(f"Гвинт{i}{y}", (qx(x), y * a, qz(yy)), (qx(x), y * (a + .0022), qz(yy)), .0034, "steel", fr=G, n=6, bevel=.0004)
    uu = gx if gx.x > 0 and y * gy.y < 0 else -gx
    label("ГРЗ-01", .017, G(qx(800), y * .0281, qz(849)), uu, gz, uu.cross(gz), lift=.0006)


# ================================================================ РУКИ
def ik(a, b, l1, l2, pole):
    v = b - a
    D = min(v.length, (l1 + l2) * .999)
    u = v.normalized()
    x = (l1 * l1 - l2 * l2 + D * D) / (2 * D)
    h = math.sqrt(max(0, l1 * l1 - x * x))
    p = V(pole)
    p = (p - u * p.dot(u)).normalized()
    return a + u * x + p * h


def hand(s, wrist, center, axis, rad, back, spans=(2.9, 3.1, 3.0, 2.6), start=-.25):
    """Кисть охоплює циліндр: кожен палець — три гранені фаланги поверх гумової основи."""
    BONE[:] = ["weapon", s]  # кисть тримає автомат і рухається разом із ним
    axis, back = V(axis).normalized(), V(back)
    back = (back - axis * back.dot(axis)).normalized()
    t = axis.cross(back)
    if (wrist - center).dot(t) > 0:
        t = -t
    P = lambda ang, k, r: center + axis * k + (back * math.cos(ang) + t * math.sin(ang)) * r
    for i in range(4):
        k = (i - 1.5) * .0255
        L = spans[i]
        chain(f"Палець{s}{i}", [P(start + L * j / 9, k, rad + .012) for j in range(10)], .019 if LOW else .0115, "black")
        cuts = [start + .02, start + L * .36, start + L * .68, start + L * .97]
        for j in range(3):
            a0, a1 = cuts[j] + .06, cuts[j + 1] - .06
            w = .0118 - .0008 * j
            pts = []
            for a in (a0, (a0 + a1) / 2, a1):
                e = 1 if a == (a0 + a1) / 2 else .9
                for kk, h in ((-w, .010), (-w * .7, .0265 * e), (w * .7, .0265 * e), (w, .010)):
                    pts.append(P(a, k + kk, rad + h))
            hull(f"Фаланга{s}{i}{j}", pts, "dark2", RAW, .0025)
    # Великий палець назустріч
    tip = axis * (.052 if V(axis).dot(gz) > -.2 or abs(axis.dot(gx)) > .7 else -.052)
    chain(f"Великий{s}", [wrist * .45 + center * .55 + back * .012 + tip * .5, P(-.95, 0, rad + .018) + tip * .85, P(-1.6, 0, rad + .015) + tip, P(-2.3, 0, rad + .013) + tip], .0155, "dark2")
    kn = P(start, 0, rad + .020)
    ln = kn - (wrist + back * .022)
    pts = []
    for k in (-.053, .053):
        pts += [P(start, k, rad + .027), P(start, k, rad + .002), P(-1.1, k * .9, rad + .020), P(-1.0, k * .9, rad)]
    for a in (-.036, .036):
        for b in (-.026, .026):
            pts.append(wrist + axis * a + back * b)
    hull(f"Долоня{s}", pts, "black", RAW, .008, seg=3)
    l = ln.normalized()
    n = axis.cross(l)
    n = n if n.dot(back) > 0 else -n
    c = (P(start, 0, rad + .027) + wrist + back * .026) / 2
    g = lambda x, y, z: c + axis * x + l * y + n * z
    H = ln.length * .46
    o = hull(f"Кисть_плита{s}", [(a * .046, b * H * .8, -.004) for a in (-1, 1) for b in (-1, 1)] + [(a * .038, b * H, -.004) for a in (-1, 1) for b in (-1, 1)] + [(a * .038, b * H * .74, .011) for a in (-1, 1) for b in (-1, 1)], "dark", g, .003)
    rivets(o, n, .80, .0030)


ELBOW, WRIST = {}, {}


def arm(s, sh, wrist, pole):
    BONE[:] = ["arm", s]
    el = ik(sh, wrist, .330, .310, pole)
    ELBOW[s], WRIST[s] = el, wrist
    U = F(sh, el, side=s)
    out = (el - (sh + wrist) / 2).normalized()
    A = F(el, wrist, fwd=out, side=s)
    ul, ll = U.len, A.len
    dU = lambda x, y, z: U(x, y, z) - U(0, 0, 0)
    dA = lambda x, y, z: A(x, y, z) - A(0, 0, 0)
    tube(f"Плече{s}", [(-.01, .064, .066), (.05, .072, .075), (.14, .084, .088), (.22, .092, .096), (ul, .088, .092), (ul + .06, .055, .06)], "fabric", U, sub=2)
    tube(f"Передпліччя{s}", [(-.01, .045, .042), (.05, .052, .050), (.15, .072, .070), (.22, .074, .072), (ll + .01, .064, .064)], "fabric", A, sub=2)
    for j in range(4):
        tube(f"Лікоть_гармошка{s}{j}", [(-.004 + j * .022, .071, .074), (.007 + j * .022, .078, .081), (.018 + j * .022, .071, .074)], "black", U, n=26, caps=False)
    # Біцепс: темний гранований щиток; на ньому червона пластина
    o = slab(f"Біцепс{s}", [(.090, .084, .088, 0, 0, .034), (.105, .092, .096, 0, 0, .038), (.175, .096, .100, 0, 0, .040), (.190, .088, .092, 0, 0, .036)], "dark2", U, .004)
    o = hull(f"Плече_червона{s}", [(.045, -.104, .262), (.092, -.078, .268), (.112, -.015, .268), (.112, .050, .262), (.070, .098, .250), (.050, -.102, .118), (.094, -.074, .100), (.116, -.012, .092), (.114, .045, .096), (.070, .090, .115), (.05, -.04, .18), (.05, .04, .18), (.121, .010, .180)], "red", U, .004)
    rivets(o, dU(.4, -1, 0), .78, .0034)
    hull(f"Плече_вставка{s}", [(.100, -.052, .112), (.1225, -.008, .122), (.1215, .036, .122), (.1195, -.008, .090), (.118, .036, .092), (.098, -.050, .092), (.09, 0, .10)], "dark", U, .002)
    hose(f"Кабель_руки{s}", [U(-.060, .060, .24), U(-.082, .072, .14), U(-.075, .080, .04), A(.04, .075, ll - .05), A(.045, .072, ll - .12)], .0065, rib=False)
    # Наруч
    o = slab(f"Наруч{s}", [(.045, .058, .056, 0, 0, .022), (.060, .066, .064, 0, 0, .025), (.180, .084, .080, 0, 0, .032), (.225, .076, .074, 0, 0, .030)], "dark", A, .004)
    P = [(-.036, .066), (.030, .066), (.044, .084), (.044, .150), (.054, .166), (.054, .196), (.038, .214), (-.034, .214), (-.052, .190), (-.052, .120), (-.036, .100)]
    tilt = lambda x, y, z: A(x, y - .10 * (z - .06), z)
    prism(f"Наруч_сталь{s}", P, -.082, -.060, "steel", tilt, .003)
    for i, (x, z) in enumerate(((-.026, .078), (.024, .078), (-.040, .192), (.040, .192))):
        cyl(f"Наруч_гн{s}{i}", (x, -.081, z), (x, -.0828, z), .0058, "black", n=14, fr=tilt, bevel=0)
        cyl(f"Наруч_болт{s}{i}", (x, -.081, z), (x, -.0842, z), .0036, "gun", n=6, fr=tilt, bevel=.0005)
    hull(f"Наруч_червона{s}", [(.062, -.060, .080), (.078, -.024, .070), (.078, .034, .075), (.096, .036, .185), (.097, -.036, .200), (.072, -.076, .188), (.05, 0, .13)], "red", A, .003)
    o = hull(f"Налокітник{s}", S2([(.040, -.090, .225), (.070, -.052, .215), (.034, -.116, .270), (.078, -.056, .280), (.036, -.104, .326), (.058, -.050, .345), (.03, -.02, .27)]), "red", A, .004)
    rivets(o, dA(0, -1, -.3), .74, .0034)
    o = slab(f"Манжет{s}", [(.004, .056, .052, 0, 0, .020), (.010, .062, .058, 0, 0, .022), (.036, .064, .060, 0, 0, .023), (.042, .058, .054, 0, 0, .021)], "red", A, .003)


SH = {1: TORSO @ V((.285, .0, 1.555)), -1: TORSO @ V((-.285, .0, 1.555))}
gc = G(qx(692), 0, qz(866))
ga = (G(qx(706), 0, qz(834)) - G(qx(680), 0, qz(900))).normalized()
wr = gc - gx * .088 + V((-.010, .030, .006))
arm(-1, SH[-1], wr, (-.8, .5, -.6))
hand(-1, wr, gc, ga, .020, V((-1, .25, 0)))
fc = G(qx(890), 0, qz(846))
wl = fc + V((.080, .045, -.045))
arm(1, SH[1], wl, (.7, -.1, -1))
hand(1, wl, fc, gx, .030, V((.35, 0, -1)), spans=(1.95, 2.1, 2.05, 1.85), start=-.1)

# ================================================================ НАПЛІЧНИКИ
BONE[:] = ["chest", 1]
CUR[0] = TORSO
for s, fr in SIDES:
    half = [(.195, .050, 1.712), (.300, .066, 1.730), (.212, .118, 1.668), (.312, .140, 1.662), (.400, .098, 1.672), (.452, .092, 1.580), (.456, .088, 1.540), (.415, .128, 1.534), (.318, .152, 1.585), (.232, .130, 1.612)]
    pts = [(x, b * y, z) for x, y, z in half for b in (-1, 1)]
    o = hull(f"Наплічник{s}", pts, "red", fr, .005)
    c0 = V((.325, 0, 1.63))
    hull(f"Наплічник_обід{s}", [tuple(c0 + (V(p) - c0) * .985 + V((.002, 0, -.022))) for p in pts], "dark2", fr, .004)
    rivets(o, DIR(.1 * s, -1, .05), .80, .0046)
    rivets(o, DIR(s, 0, .4), .86, .0040)
    if s == 1:
        c, u, v, n, _ = face_frame(o, DIR(1, 0, .45))
        for j in range(3):
            g = lambda x, y, z, j=j: c + u * x + v * (z + .030 - j * .031) + n * y
            for a in (-1, 1):
                solid(f"Шеврон{j}{a}", [g(x * a, -.0006, z) for x, z in ((0, -.014), (.046, .016), (.046, .031), (0, .001))], [g(x * a, .0010, z) for x, z in ((0, -.014), (.046, .016), (.046, .031), (0, .001))], "white", 0)
    else:
        c, u, v, n, _ = face_frame(o, DIR(-1, 0, .45))
        label("01", .078, c, u, v, n)

CUR[0] = TORSO
c, u, v, n, _ = face_frame(bpy.data.objects[[o.name for o in root.children if o.name.startswith("Кіраса") and "_" not in o.name][0]], DIR(0, -1, -.25))
label("ГОРИЗОНТ", .017, c + v * .012, u, v, n)
label("ЗАГІН 01", .010, c - v * .006, u, v, n)

# Опорні точки для скелета й маніфесту
POINTS = {
    "muzzle": G(qx(1126), 0, qz(803)),
    "grip": GRIP,
    "shoulder": SH, "elbow": ELBOW, "wrist": WRIST,
    "hip": {a: PELVIS @ V((.122 * a, 0, 1.045)) for a in (1, -1)},
    "knee": {a: V(LEGS[a][0]) for a in (1, -1)},
    "ankle": {a: V(LEGS[a][1]) for a in (1, -1)},
}
