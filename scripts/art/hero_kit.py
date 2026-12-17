"""Спільні інструменти героїв, зібраних кодом: матеріали, гранені форми, кисть, позначки.

Не запускається сам: його виконує на початку кожен *_parts.py у власному просторі імен
(LOW — легка оболонка для гри, HERO — назва героя для матеріалів). Герой дивиться на −Y, Z вгору,
права рука — на −X; метри гри. Кожен об'єкт дістає "bone" — кістку, за якою рухається,
і "skip" — дрібницю, якої нема в легкій оболонці: вона потрапляє в текстуру.
"""
import math
import re

import bmesh
import bpy
from mathutils import Matrix, Vector

LOW = globals().get("LOW", False)
HERO = globals().get("HERO", "Герой")
sc = bpy.context.scene
root = bpy.data.objects.new("Легка" if LOW else "Докладна", None)
sc.collection.objects.link(root)
V = Vector


# ---------------------------------------------------------------- матеріали
def lin(h):
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(f(((h >> s) & 255) / 255) for s in (16, 8, 0)) + (1,)


def material(name, color, rough, metal, kind="armor", wear=0.5, emit=0.0, bare=0xA9ADB2, dust=0.55):
    """armor: фарба з подряпинами й брудом у щілинах; fabric: плетіння; rubber: дрібне зерно."""
    m = bpy.data.materials.get(HERO + ": " + name) or bpy.data.materials.new(HERO + ": " + name)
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
        film = math_("MULTIPLY", ramp(noise(9, 9, 0.75), 0.38, 0.72), math_("ADD", 0.07, math_("MULTIPLY", low, dust)))
        col = mix(film, col, (0.30, 0.25, 0.19, 1))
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


M = {}
# Чим світиться в грі: ключ матеріалу → лінійний колір (гра множить на 2,2)
LAMPS = {}
# Граней у м'яких форм легкої оболонки: круглий герой бере більше
LOW_N = [10]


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
        if name.startswith(("Стегно", "Щит", "Борт", "Контейнер", "Підсумок", "Клапан", "Застібка", "Стропа")):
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
        n = LOW_N[0]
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


def ik(a, b, l1, l2, pole):
    v = b - a
    D = min(v.length, (l1 + l2) * .999)
    u = v.normalized()
    x = (l1 * l1 - l2 * l2 + D * D) / (2 * D)
    h = math.sqrt(max(0, l1 * l1 - x * x))
    p = V(pole)
    p = (p - u * p.dot(u)).normalized()
    return a + u * x + p * h


def hand(s, wrist, center, axis, rad, back, spans=(2.9, 3.1, 3.0, 2.6), start=-.25, thumb=None, z=1.0, mats=("black", "dark2", "dark")):
    """Кисть охоплює циліндр: кожен палець — три гранені фаланги поверх гумової основи.

    z — розмір кисті, thumb — кути великого пальця (тоді він теж у пластинах), mats — гума, фаланги, плита.
    """
    BONE[:] = ["weapon", s]  # кисть тримає автомат і рухається разом із ним
    axis, back = V(axis).normalized(), V(back)
    back = (back - axis * back.dot(axis)).normalized()
    t = axis.cross(back)
    if (wrist - center).dot(t) > 0:
        t = -t
    P = lambda ang, k, r: center + axis * k + (back * math.cos(ang) + t * math.sin(ang)) * r
    for i in range(4):
        k = (i - 1.5) * .0255 * z
        L = spans[i]
        chain(f"Палець{s}{i}", [P(start + L * j / 9, k, rad + .012 * z) for j in range(10)], (.019 if LOW else .0115) * z, mats[0])
        cuts = [start + .02, start + L * .36, start + L * .68, start + L * .97]
        for j in range(3):
            a0, a1 = cuts[j] + .06, cuts[j + 1] - .06
            w = (.0118 - .0008 * j) * z
            pts = []
            for a in (a0, (a0 + a1) / 2, a1):
                e = 1 if a == (a0 + a1) / 2 else .9
                for kk, h in ((-w, .010), (-w * .7, .0265 * e), (w * .7, .0265 * e), (w, .010)):
                    pts.append(P(a, k + kk, rad + h * z))
            hull(f"Фаланга{s}{i}{j}", pts, mats[1], RAW, .0025 * z)
    # Великий палець назустріч
    tip = axis * (.052 if V(axis).dot(gz) > -.2 or abs(axis.dot(gx)) > .7 else -.052)
    if thumb is None:
        chain(f"Великий{s}", [wrist * .45 + center * .55 + back * .012 + tip * .5, P(-.95, 0, rad + .018) + tip * .85, P(-1.6, 0, rad + .015) + tip, P(-2.3, 0, rad + .013) + tip], .0155, "dark2")
    else:
        tip = tip * z
        th = [wrist * .45 + center * .55 + back * .012 + tip * .5] + [P(a, 0, rad + (.018 - .0025 * j) * z) + tip * (.85 + .1 * j) for j, a in enumerate(thumb)]
        chain(f"Великий{s}", th, .0150 * z, mats[0])
        for j, (a, b) in enumerate(zip(th[1:], th[2:])):
            d = (b - a).normalized()
            o_ = (a + b) / 2 - center
            o_ = (o_ - d * o_.dot(d)).normalized()
            w_ = d.cross(o_)
            hull(f"Фаланга_в{s}{j}", [p + (w_ * x + o_ * h) * z for p in (a + d * .004, b - d * .002) for x, h in ((-.0165, .004), (-.011, .0185), (.011, .0185), (.0165, .004))], mats[1], RAW, .0025 * z)
    kn = P(start, 0, rad + .020 * z)
    ln = kn - (wrist + back * .022 * z)
    pts = []
    for k in (-.053 * z, .053 * z):
        pts += [P(start, k, rad + .027 * z), P(start, k, rad + .002), P(-1.1, k * .9, rad + .020 * z), P(-1.0, k * .9, rad)]
    for a in (-.036 * z, .036 * z):
        for b in (-.026 * z, .026 * z):
            pts.append(wrist + axis * a + back * b)
    hull(f"Долоня{s}", pts, mats[0], RAW, .008 * z, seg=3)
    l = ln.normalized()
    n = axis.cross(l)
    n = n if n.dot(back) > 0 else -n
    c = (P(start, 0, rad + .027 * z) + wrist + back * .026 * z) / 2
    g = lambda x, y, h: c + axis * x * z + l * y + n * h * z
    H = ln.length * .46
    o = hull(f"Кисть_плита{s}", [(a * .046, b * H * .8, -.004) for a in (-1, 1) for b in (-1, 1)] + [(a * .038, b * H, -.004) for a in (-1, 1) for b in (-1, 1)] + [(a * .038, b * H * .74, .011) for a in (-1, 1) for b in (-1, 1)], mats[2], g, .003 * z)
    rivets(o, n, .80, .0030 * z)


def plain(name, color, rough, metal, coat=0.0):
    m = material(name, color, rough, metal, emit=1.0)
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Emission Strength"].default_value = 0
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    return m


def patches(key, color, scale=3.4, at=.60, seed=0.0):
    """Великі клапті, де фарба злізла до іншого кольору, — як на аркуші."""
    nt = M[key].node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    src = b.inputs["Base Color"].links[0].from_socket
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Location"].default_value = (seed, seed * .7, seed * 1.3)
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value, n.inputs["Roughness"].default_value = scale, 9, .66
    rp = nt.nodes.new("ShaderNodeValToRGB")
    rp.color_ramp.elements[0].position, rp.color_ramp.elements[1].position = at, at + .012
    x = nt.nodes.new("ShaderNodeMix")
    x.data_type = "RGBA"
    a_, b_ = [i for i in x.inputs if i.type == "RGBA"]
    L = nt.links.new
    L(tc.outputs["Object"], mp.inputs[0])
    L(mp.outputs[0], n.inputs["Vector"])
    L(n.outputs[0], rp.inputs[0])
    L(rp.outputs[0], x.inputs[0])
    L(src, a_)
    b_.default_value = lin(color)
    L(next(o for o in x.outputs if o.type == "RGBA"), b.inputs["Base Color"])


def gear(name, c, u, v, n, R, mat, teeth=8, r0=.50, h=.0012):
    """Шестірня-знак: плаский вінець із зубцями на площині (c, u, v)."""
    out_ = []
    for i in range(teeth):
        a = i / teeth * math.tau
        st = math.tau / teeth
        for da, r in ((-.30, .78), (-.20, 1.0), (.0, 1.0), (.20, 1.0), (.30, .78), (.5, .78)):
            out_.append((a + da * st, r * R))
    bm = bmesh.new()
    lv = []
    for z in (-.002, h):
        lv.append([[bm.verts.new(c + (u * math.sin(a) + v * math.cos(a)) * r + n * z) for a, r in out_],
                   [bm.verts.new(c + (u * math.sin(a) + v * math.cos(a)) * R * r0 + n * z) for a, r in out_]])
    k = len(out_)
    for i in range(k):
        j = (i + 1) % k
        (o0, i0), (o1, i1) = lv
        bm.faces.new((o1[i], o1[j], i1[j], i1[i]))
        bm.faces.new((o0[i], o0[j], o1[j], o1[i]))
        bm.faces.new((i0[i], i0[j], i1[j], i1[i]))
    return obj(name, bm, mat, 0, smooth=False)


def plane(c, n, up=(0, 0, 1)):
    n = V(n).normalized()
    v = V(up)
    v = (v - n * v.dot(n)).normalized()
    u = v.cross(n)
    return lambda x, y, z: V(c) + u * x + v * z + n * y


OCT = lambda L, H, c: [(-L, H - c), (-L + c, H), (L - c, H), (L, H - c), (L, -H + c), (L - c, -H), (-L + c, -H), (-L, -H + c)]


def plate(name, fr, L, H, c, y0, y1, mat, k=.0035, inset=.010, **kw):
    """Плита зі скошеним краєм: восьмикутник L×H, верх вужчий на inset."""
    pts = [(x, y0, z) for x, z in OCT(L, H, c)]
    pts += [(x, y0 + (y1 - y0) * .45, z) for x, z in OCT(L, H, c)]
    pts += [(x, y1, z) for x, z in OCT(L - inset, H - inset, max(.002, c - inset * .4))]
    return hull(name, pts, mat, fr, k, **kw)


DOME = [V((0, 0, 1.85)), V((.13, .16, .15))]  # центр і півосі купола шолома


def dome(name, x0, x1, t0, t1, mat, k=1.0, th=.010, nx=5, nt=14):
    """Клапоть купола: x — упоперек, t — кут від чола (0°) через маківку до потилиці (180°)."""
    if LOW:
        nx, nt = 2, max(2, nt // 5)
    DC, DR = DOME
    P = []
    for i in range(nt + 1):
        t = math.radians(t0 + (t1 - t0) * i / nt)
        for j in range(nx + 1):
            x = (x0 + (x1 - x0) * j / nx) / DR.x
            r = math.sqrt(max(.02, 1 - abs(x) ** 2.3))
            P.append((DC.x + DR.x * x * k, DC.y - math.cos(t) * r * DR.y * k, DC.z + math.sin(t) * r * DR.z * k))
    w = nx + 1
    o = mesh(name, P, [(i * w + j, i * w + j + 1, (i + 1) * w + j + 1, (i + 1) * w + j) for i in range(nt) for j in range(nx)], mat, th, bevel=.002, off=-1)
    return o


def visor_gradient(key, dark, bright, lo=.12, hi=.95):
    """Візор: темний знизу, яскравий згори."""
    nt = M[key].node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc, ramp, sep = (nt.nodes.new(t) for t in ("ShaderNodeTexCoord", "ShaderNodeValToRGB", "ShaderNodeSeparateXYZ"))
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs[2], ramp.inputs[0])
    a, z = ramp.color_ramp.elements
    a.position, z.position, a.color, z.color = lo, hi, lin(dark), lin(bright)
    nt.links.new(ramp.outputs[0], b.inputs["Base Color"])


def decal(name, c, u, v, n, poly, mat, h=.0012):
    """Плаский знак: контур poly у площині (c, u, v), піднятий на h."""
    P = lambda x, z, d: c + u * x + v * z + n * d
    return solid("Напис_" + name, [P(x, z, -.002) for x, z in poly], [P(x, z, h) for x, z in poly], mat, 0)


def cross(R, k=.36):
    """Контур медичного хреста."""
    a = R * k
    return [(-a, R), (a, R), (a, a), (R, a), (R, -a), (a, -a), (a, -R), (-a, -R), (-a, -a), (-R, -a), (-R, a), (-a, a)]


def ball(name, c, r, mat, fr=W, p=2.0, n=24, m=14, t0=-90, t1=90, sub=1, th=0.0):
    """Куля чи її шматок за широтою: r — півосі, p — показник супереліпса."""
    if LOW:
        n, m = LOW_N[0], max(2, round(LOW_N[0] * .6 * (t1 - t0) / 180))
    rows = []
    for i in range(m + 1):
        t = math.radians(max(-88, min(88, t0 + (t1 - t0) * i / m)))
        k = math.cos(t) ** (2 / p)
        rows.append((c[2] + r[2] * math.copysign(abs(math.sin(t)) ** (2 / p), t), r[0] * k, r[1] * k, c[0], c[1]))
    o = tube(name, rows, mat, fr, n=n, p=p, sub=sub, caps=not th)
    if th:
        s = o.modifiers.new("товщина", "SOLIDIFY")
        s.thickness, s.offset = th, -1
    return o


def rifle(grip, x0, y0, px):
    """Система зброї: дуло на −Y, координати — пікселі аркуша; повертає G, qx, qz, Q."""
    G = lambda x, y, z: V(grip) + V((0, -x, 0)) + V((y, 0, 0)) + V((0, 0, z))
    qx, qz = lambda x: (x - x0) * px, lambda y: (y0 - y) * px
    Q = lambda n, y, mat, *pts, b=.003: prism(n, [(qx(a), qz(c)) for a, c in pts], -y, y, mat, G, b)
    return G, qx, qz, Q


def visor(name, ring, rows, span, mat="visor", th=.004, n=26):
    """Вигнуте скло: ring(кут, k) → (x, y), rows — (k, z або z(кут)) згори вниз, span — півкут у градусах."""
    if LOW:
        n, rows = 8, [rows[0], rows[len(rows) // 2], rows[-1]]
    az = [math.radians(span * (2 * i / n - 1)) for i in range(n + 1)]
    w = len(rows)
    return mesh(name, [(*ring(a, k), z(a) if callable(z) else z) for a in az for k, z in rows],
                [(i * w + j, i * w + j + 1, (i + 1) * w + j + 1, (i + 1) * w + j) for i in range(n) for j in range(w - 1)], mat, th, bevel=0)


def boot(s, ank, yaw, k, toe, instep, body, heel="dark2"):
    """Черевик: гранений корпус, носак, язик підйому, п'ята, рубана підошва. Повертає систему стопи."""
    B = F(V((ank.x, ank.y, 1)), V((ank.x, ank.y, 0)), fwd=(yaw * s, -1, 0), side=s, k=k)
    up = B(0, -.6, 1) - B(0, 0, 0)
    tube(f"Халява{s}", [(.07, .072, .095), (.13, .076, .090), (.20, .080, .088), (.26, .080, .086)], "black", B, sub=1)
    hull(f"Черевик{s}", S2([(.074, .115, .050), (.066, .112, .150), (.082, .020, .165), (.084, -.080, .150), (.092, -.130, .050), (.090, .040, .050), (.05, -.12, .13)]), body, B, .005)
    o = hull(f"Носак{s}", S2([(.050, -.196, .112), (.084, -.160, .096), (.096, -.140, .048), (.090, -.235, .048), (.058, -.276, .048), (.052, -.264, .084), (.084, -.228, .080), (.046, -.240, .100)]), toe, B, .005)
    rivets(o, up, .74, .0036)
    o = hull(f"Підйом{s}", S2([(.044, -.104, .178), (.080, -.080, .158), (.086, -.130, .112), (.052, -.196, .120), (.04, -.06, .12), (.046, -.150, .152)]), instep, B, .004)
    rivets(o, up, .78, .0034)
    hull(f"П'ята{s}", S2([(.070, .132, .060), (.056, .138, .140), (.086, .062, .146), (.096, .055, .060), (.05, .05, .09)]), heel, B, .004)
    for j, (y0, y1, w) in enumerate(((.154, .062, .092), (.056, -.030, .098), (-.036, -.130, .106), (-.136, -.225, .108), (-.231, -.296, .090))):
        tap = .78 if j == 4 else .97
        hull(f"Підошва{s}{j}", [(b * w * q, y, z) for b in (-1, 1) for y, q in ((y0, 1), (y1, tap)) for z in (.004, .050)] + [(b * (w + .006) * q, y, .028) for b in (-1, 1) for y, q in ((y0, 1), (y1, tap))], "black", B, .003)
        for b in (-1, 1):
            box(f"Підошва_зуб{s}{j}{b}", (b * (w * (tap + 1) / 2 - .002), (y0 + y1) / 2, .018), (.018, .026, .034), "dark2", B, .003)
    hull(f"Підошва_основа{s}", S2([(.084, .145, .016), (.084, .145, .054), (.100, -.18, .016), (.100, -.18, .054), (.066, -.280, .016), (.066, -.280, .054)]), "black", B, .002)
    return B


def pouch(tag, fr, z1, h, w, d, mat, flap, clip, strap="black"):
    """Підсумок із клапаном, застібкою й стропою у своїй системі (u, назовні, z)."""
    z0 = z1 - h
    slab(f"Підсумок{tag}", [(z0, w - .006, d * .8, 0, d * .75, .008), (z0 + .014, w, d, 0, d * .8, .010), (z1 - .02, w, d, 0, d * .8, .010), (z1 - .006, w - .005, d * .85, 0, d * .75, .008)], mat, fr, .004)
    y = d * 1.8
    hull(f"Клапан{tag}", [(b * (w + .002), e, z) for b in (-1, 1) for e, z in ((y - .004, z1 - h * .38), (y + .003, z1 - h * .34), (y + .003, z1 - .014), (y - .012, z1 + .003), (0, z1 + .003), (0, z1 - .02))], flap, fr, .003)
    box(f"Застібка{tag}", (0, y + .005, z1 - h * .38), (.018, .007, .024), clip, fr, .0015)
    ribbon(f"Стропа{tag}", [fr(0, y - .001, z0 + .012), fr(0, y, z1 - h * .42)], fr(1, 0, 0) - fr(0, 0, 0), .012, .003, strap, .0005)


def around(x, y, deg, fr=W):
    """Система предмета на поясі: deg — куди повернута його зовнішня грань."""
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return lambda u, d, z: fr(x + u * c + d * s, y + u * s - d * c, z)
