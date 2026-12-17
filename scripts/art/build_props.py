"""Набір предметів карти (дерева, каміння, перешкоди, вежа): одна модель, одна текстура.

Запуск:
  blender --background --python-exit-code 1 --python scripts/art/build_props.py -- <forest|ice|desert> <вихід.glb> [тека_для_текстур]

Що саме стоїть на карті, описує <карта>_props.py: він викликає item() і piece() з цього файла.
Кожна частина спершу ліпиться густою сіткою (кольори й світіння — у вершинах), потім спрощується,
а колір, рельєф, тінь і світіння запікаються в спільну текстуру. Дрібне листя — окремі грані з
кольорами вершин: їхні uv дивляться в білу клітинку палітри. Розміри — метри гри, низ — у нулі.
"""

import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
args = sys.argv[sys.argv.index("--") + 1 :]
MAP, OUT = args[0], Path(args[1]).resolve()
PREVIEW = args[2] if len(args) > 2 else None
TEX = 1024 if MAP == "station" else 2048  # на Станції в наборі лише клумби
DRAFT = bool(os.environ.get("DRAFT"))  # чорнова проба: без згладжування текстури
BAKE = TEX if DRAFT else TEX * 2
STRIP = 0.012  # смужка палітри внизу текстури
TAU = math.tau

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


# ---------------------------------------------------------------- шум і кольори
def lin(h):
    """sRGB 0xRRGGBB → лінійний колір."""
    c = np.array([(h >> k) & 255 for k in (16, 8, 0)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def noise(p, seed=0):
    """Плавний шум −1…1 у точках p (N×3)."""
    i = np.floor(p).astype(np.int64)
    f = p - i
    u = f * f * f * (f * (f * 6 - 15) + 10)
    out = np.zeros(len(p))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = (i[:, 0] + dx) * 374761393 + (i[:, 1] + dy) * 668265263 + (i[:, 2] + dz) * 2147483647 + seed * 974711
                h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
                h = ((h ^ (h >> 16)) & 0xFFFF) / 32767.5 - 1
                out += h * np.abs(1 - dx - u[:, 0]) * np.abs(1 - dy - u[:, 1]) * np.abs(1 - dz - u[:, 2])
    return out


def fbm(p, octaves=4, seed=0):
    out, a = 0, 0.5
    for k in range(octaves):
        out = out + a * noise(p * 2**k + k * 17.3, seed + k)
        a /= 2
    return out * 1.6


def cracks(p, seed=0):
    """1 у вузьких тріщинах, 0 деінде."""
    return np.clip(1 - np.abs(noise(p, seed) + 0.4 * noise(p * 2.1, seed + 5)) * 9, 0, 1)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, k):
    return a + (b - a) * np.asarray(k)[..., None]


def ramp(k, *colors):
    """Кольори sRGB уздовж k = 0…1."""
    c = np.array([lin(x) for x in colors])
    t = np.clip(k, 0, 1) * (len(c) - 1)
    i = np.minimum(t.astype(int), len(c) - 2)
    return mix(c[i], c[i + 1], t - i)


# ---------------------------------------------------------------- форми (замкнені сітки)
def mesh_obj(v, f, name="m"):
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.asarray(v, float).tolist(), [], [list(map(int, q)) for q in f])
    me.update()
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    return o


def sphere(sub=4):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    v = np.array([x.co[:] for x in bm.verts])
    f = [[x.index for x in q.verts] for q in bm.faces]
    bm.free()
    return v, f


def ball(c, r, sub=4, warp=0.0, seed=0):
    v, f = sphere(sub)
    if warp:
        v = v * (1 + warp * fbm(v * 1.7 + seed * 3.1, 3, seed))[:, None]
    return mesh_obj(v * np.broadcast_to(r, 3) + c, f)


def rot(rx=0, ry=0, rz=0):
    from mathutils import Euler

    return np.array(Euler((rx, ry, rz)).to_matrix())


def crag(c, size, seed, planes=16, sub=5, turn=None, soft=0.0):
    """Гранчаста брила: куля, обрізана випадковими площинами."""
    g = np.random.default_rng(seed)
    n = g.normal(size=(planes, 3))
    n /= np.linalg.norm(n, axis=1)[:, None]
    d = g.uniform(0.74, 1.0, planes)
    v, f = sphere(sub)
    dots = np.maximum(v @ n.T, 1e-3)
    cut = d / dots
    r = np.minimum(cut.min(1), 1.12)
    if soft:
        r = -np.log(np.exp(-np.minimum(cut, 4) / soft).sum(1) + np.exp(-1.12 / soft)) * soft
    v = v * r[:, None]
    if turn is not None:
        v = v @ turn.T
    return mesh_obj(v * np.broadcast_to(size, 3) + c, f)


def crystal(base, tip, r, n=6, seed=0):
    """Шестигранний кристал із загостреним кінцем."""
    base, tip = np.array(base, float), np.array(tip, float)
    d = tip - base
    L = np.linalg.norm(d)
    d /= L
    s = np.cross(d, (0.3, 0.9, 0.2))
    s /= np.linalg.norm(s)
    t = np.cross(d, s)
    g = np.random.default_rng(seed)
    v, f = [], []
    for h, k in ((0, 0.75), (0.72, 1.0)):
        for i in range(n):
            a = i / n * TAU
            v.append(base + d * L * (h + (g.uniform(-0.05, 0.05) if h else 0)) + (s * math.cos(a) + t * math.sin(a)) * r * k)
    v.append(tip)
    for i in range(n):
        j = (i + 1) % n
        f += [(i, j, n + j, n + i), (n + i, n + j, 2 * n)]
    f.append(tuple(reversed(range(n))))
    return mesh_obj(v, f)


def tube(path, radii, seg=10):
    """Трубка вздовж ламаної (згладженої) з півсферними кінцями."""
    P = np.array(path, float)
    R = np.broadcast_to(radii, len(P)).astype(float)
    t = np.linspace(0, len(P) - 1, (len(P) - 1) * 6 + 1)
    i = np.clip(t.astype(int), 0, len(P) - 2)
    u = (t - i)[:, None]
    at = lambda k: P[np.clip(k, 0, len(P) - 1)]
    a, b, c, d = at(i - 1), at(i), at(i + 1), at(i + 2)
    C = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u**2 + (3 * b - a - 3 * c + d) * u**3)
    r = np.interp(t, np.arange(len(P)), R)
    T = np.gradient(C, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    s = np.cross(T[0], (0.21, 0.37, 0.9) if abs(T[0][2]) < 0.8 else (1, 0.2, 0.1))
    v, f = [C[0] - T[0] * r[0] * 0.5], []
    for k in range(len(C)):
        s = s - T[k] * (s @ T[k])
        s /= np.linalg.norm(s)
        q = np.cross(T[k], s)
        for j in range(seg):
            x = j / seg * TAU
            v.append(C[k] + (s * math.cos(x) + q * math.sin(x)) * r[k])
    v.append(C[-1] + T[-1] * r[-1] * 0.5)
    for j in range(seg):
        n = (j + 1) % seg
        f.append((0, 1 + n, 1 + j))
        for k in range(len(C) - 1):
            A = 1 + k * seg
            f.append((A + j, A + n, A + seg + n, A + seg + j))
        A = 1 + (len(C) - 1) * seg
        f.append((A + j, A + n, len(v) - 1))
    return mesh_obj(v, f)


def lathe(profile, c=(0, 0, 0), seg=48, wob=None):
    """Тіло обертання: profile — (радіус, висота) знизу вгору; кінці мають радіус 0."""
    v, f = [], []
    for k, (r, z) in enumerate(profile):
        for j in range(seg):
            a = j / seg * TAU
            rr = r * (1 + (wob(a, z) if wob else 0))
            v.append((c[0] + math.cos(a) * rr, c[1] + math.sin(a) * rr, c[2] + z))
    for k in range(len(profile) - 1):
        for j in range(seg):
            n = (j + 1) % seg
            f.append((k * seg + j, k * seg + n, (k + 1) * seg + n, (k + 1) * seg + j))
    f.append([j for j in reversed(range(seg))])
    f.append([(len(profile) - 1) * seg + j for j in range(seg)])
    return mesh_obj(v, f)


# ---------------------------------------------------------------- частини й предмети
def activate(o, *more):
    bpy.ops.object.select_all(action="DESELECT")
    for x in (o, *more):
        x.select_set(True)
    bpy.context.view_layer.objects.active = o


def join(objs, name):
    activate(objs[0], *objs[1:])
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def arr(me):
    v = np.empty(len(me.vertices) * 3, "f4")
    me.vertices.foreach_get("co", v)
    n = np.empty(len(me.vertices) * 3, "f4")
    me.vertices.foreach_get("normal", n)
    return v.reshape(-1, 3).astype(float), n.reshape(-1, 3).astype(float)


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def paint(o, col, glow):
    for name, c in (("Col", col), ("Glow", glow)):
        a = o.data.color_attributes.new(name, "FLOAT_COLOR", "POINT")
        k = np.ones((len(o.data.vertices), 4), "f4")
        k[:, :3] = np.clip(c, 0, 1)
        a.data.foreach_set("color", k.ravel())


ITEMS = []


def item(name, density=1.0):
    """Новий предмет набору; density — скільки текстури на метр порівняно з іншими."""
    ITEMS.append({"name": name, "density": density, "low": [], "high": [], "cards": [], "reach": 0.1})
    return ITEMS[-1]


def piece(shapes, voxel, n, color, disp=None, glow=None, floor=-0.06, high_cards=None, smooth=0, sharp=None, low_shapes=None):
    """Ліпить із замкнених форм одну частину останнього предмета. Повертає точки й нормалі."""
    it = ITEMS[-1]
    o = join(shapes, "high")
    m = o.modifiers.new("r", "REMESH")
    m.mode, m.voxel_size, m.adaptivity = "VOXEL", voxel, 0
    if smooth:
        s = o.modifiers.new("s", "SMOOTH")
        s.factor, s.iterations = 0.5, smooth
    activate(o)
    bpy.ops.object.convert(target="MESH")
    v, nr = arr(o.data)
    if disp is not None:
        v = v + nr * np.asarray(disp(v, nr))[:, None]
        o.data.vertices.foreach_set("co", v.astype("f4").ravel())
        o.data.update()
    bm = bmesh.new()
    bm.from_mesh(o.data)
    # під землею граней не треба
    dead = [f for f in bm.faces if all(x.co.z < floor for x in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    v, nr = arr(o.data)
    col = color(v, nr)
    paint(o, np.broadcast_to(col, v.shape), glow(v, nr) if glow else np.zeros_like(v))
    o.data.materials.clear()
    o.data.materials.append(SCULPT)
    o.data.polygons.foreach_set("use_smooth", np.ones(len(o.data.polygons), bool))
    if low_shapes:  # тонке (яруси ялини) спрощувач рве — легку форму дає сам предмет
        low = join(low_shapes, "low")
        low.data.polygons.foreach_set("use_smooth", np.ones(len(low.data.polygons), bool))
    else:
        low = o.copy()
        low.data = o.data.copy()
        sc.collection.objects.link(low)
        low.name = "low"
        d = low.modifiers.new("d", "DECIMATE")
        d.ratio = min(1, n / tris(low))
        activate(low)
        bpy.ops.object.convert(target="MESH")
    if sharp:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(sharp))
    it["low"].append(low)
    it["high"].append(o)
    if high_cards:
        h = card_mesh([high_cards(v, nr)])
        h.data.materials.append(SCULPT)
        it["high"].append(h)
    return v, nr


def hard(bm, colors, glow, name="hard"):
    """Тверда частина з граней: колір на грань; потертості, сніг і фаски додає матеріал PAINTED."""
    it = ITEMS[-1]
    me = bpy.data.meshes.new(name)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    C, G = bm.loops.layers.float_color.new("Col"), bm.loops.layers.float_color.new("Glow")
    for f in bm.faces:
        k = f.material_index
        for lp in f.loops:
            lp[C] = (*colors[k], 1)
            lp[G] = (*(colors[k] if glow[k] else (0, 0, 0)), 1)
        f.material_index = 0
    bm.to_mesh(me)
    high = bpy.data.objects.new("high", me)
    sc.collection.objects.link(high)
    low = high.copy()
    low.data = me.copy()
    sc.collection.objects.link(low)
    high.data.materials.append(PAINTED)
    it["low"].append(low)
    it["high"].append(high)
    it["reach"] = 0.03


def leaves(p, nr, count, size, color, seed, aspect=0.55, lift=0.35, droop=0.0, pick=None, jitter=0.5):
    """Листки: ромби з двох трикутників, розсипані по точках p. color(p, k) — лінійний колір."""
    g = np.random.default_rng(seed)
    w = None if pick is None else pick / pick.sum()
    i = g.choice(len(p), count, p=w)
    q, n = p[i], nr[i]
    f = g.normal(size=(count, 3)) * jitter + np.cross(n, g.normal(size=(count, 3)))
    f[:, 2] -= droop
    f -= n * (f * n).sum(1)[:, None]
    f /= np.linalg.norm(f, axis=1)[:, None] + 1e-9
    s = np.cross(n, f)
    L = (size * g.uniform(0.7, 1.35, count))[:, None]
    W = L * aspect * 0.5
    mid = q + f * L * 0.45 + n * L * lift * 0.5
    v = np.stack([q - f * L * 0.1, mid - s * W, q + f * L + n * L * lift * (0.4 if droop else 1), mid + s * W], 1)
    c = color(q, g.random(count))
    tone = np.stack([c * 0.62, c, c * 1.25, c], 1)
    return v, tone, np.repeat(n[:, None], 4, 1)


def cards(data, cell=0):
    """Додає легкі грані (листя) до останнього предмета; cell — клітинка палітри."""
    ITEMS[-1]["cards"].append((*data, cell))


def card_mesh(list_):
    v = np.concatenate([d[0].reshape(-1, 3) for d in list_])
    c = np.concatenate([d[1].reshape(-1, 3) for d in list_])
    k = len(v) // 4
    b = np.arange(k) * 4
    f = np.concatenate([np.stack([b, b + 1, b + 2], 1), np.stack([b, b + 2, b + 3], 1)])
    me = bpy.data.meshes.new("cards")
    me.from_pydata(v.tolist(), [], f.tolist())
    me.update()
    o = bpy.data.objects.new("cards", me)
    sc.collection.objects.link(o)
    paint(o, c, np.zeros_like(c))
    return o


PALETTE = [0x1FA8B8, 0xB02A90, 0x62B02A, 0x7040C8, 0xB87A20]  # світні клітинки 1…5, як LUM у грі


def bulbs(points, r, cell, squash=1.2):
    """Світні краплі: восьмигранники в клітинці палітри."""
    o = np.array([(1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0), (0, 0, squash), (0, 0, -squash)], float)
    v, n = [], []
    for p in points:
        for a in range(4):
            q = np.array([o[a], o[5], o[(a + 1) % 4], o[4]])
            v.append(q * r + p)
            n.append(q)
    v = np.array(v)
    cards((v, np.ones_like(v), np.array(n)), cell)


# ---------------------------------------------------------------- матеріали докладних форм
def material(name, painted):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    new = t.nodes.new

    def attr(a):
        n = new("ShaderNodeAttribute")
        n.attribute_name = a
        return n.outputs["Color"]

    col = attr("Col")
    if painted:
        geo = new("ShaderNodeNewGeometry")
        bev = new("ShaderNodeBevel")
        bev.samples = 8
        bev.inputs["Radius"].default_value = 0.035
        t.links.new(bev.outputs[0], b.inputs["Normal"])

        def math_(op, x, y=None, z=None):
            n = new("ShaderNodeMath")
            n.operation = op
            n.use_clamp = op != "SUBTRACT"
            for i, q in enumerate((x, y, z)):
                if q is None:
                    continue
                if isinstance(q, (int, float)):
                    n.inputs[i].default_value = q
                else:
                    t.links.new(q, n.inputs[i])
            return n.outputs[0]

        def tex(scale, detail=6):
            n = new("ShaderNodeTexNoise")
            n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
            co = new("ShaderNodeTexCoord")
            t.links.new(co.outputs["Object"], n.inputs["Vector"])
            return n.outputs[0]

        def blend(a, rgb, k, kind="MIX"):
            n = new("ShaderNodeMixRGB")
            n.blend_type = kind
            t.links.new(k, n.inputs[0])
            t.links.new(a, n.inputs[1])
            n.inputs[2].default_value = (*rgb, 1)
            return n.outputs[0]

        dot = new("ShaderNodeVectorMath")
        dot.operation = "DOT_PRODUCT"
        t.links.new(bev.outputs[0], dot.inputs[0])
        t.links.new(geo.outputs["Normal"], dot.inputs[1])
        edge = math_("MULTIPLY", math_("SUBTRACT", 1.0, dot.outputs["Value"]), 9)
        chips = math_("MULTIPLY", edge, math_("MULTIPLY", math_("SUBTRACT", tex(9), 0.42), 8))
        dirt = math_("MULTIPLY", math_("SUBTRACT", tex(2.6), 0.44), 2.6)
        spots = math_("MULTIPLY", math_("SUBTRACT", tex(14, 3), 0.62), 7)
        base = blend(col, WEAR["dirt"], math_("MULTIPLY", dirt, 0.65))
        base = blend(base, WEAR["spot"], math_("MULTIPLY", spots, 0.7))
        base = blend(base, WEAR["edge"], math_("MULTIPLY", chips, 0.85))
        if WEAR.get("top") is not None:
            sep = new("ShaderNodeSeparateXYZ")
            t.links.new(bev.outputs[0], sep.inputs[0])
            up = math_("MULTIPLY", math_("SUBTRACT", sep.outputs[2], 0.55), 5)
            lay = math_("MULTIPLY", math_("SUBTRACT", tex(1.7, 4), WEAR["bare"]), 14)
            base = blend(base, WEAR["top"], math_("MULTIPLY", up, lay))
        col = base
    t.links.new(col, b.inputs["Base Color"])
    em = new("ShaderNodeEmission")
    out = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")
    TAPS.append((t, b, em, out, col, attr("Glow")))
    return m


TAPS = []
WEAR = {"dirt": lin(0x3A2C20), "spot": lin(0x6A3A20), "edge": lin(0xB8B4AA), "top": None, "bare": 0.4}
SCULPT = material("Sculpt", False)
PAINTED = None


def painted(**wear):
    global PAINTED
    WEAR.update(wear)
    PAINTED = material("Painted", True)


path = HERE / f"{MAP}_props.py"
exec(compile(path.read_text(encoding="utf-8"), str(path), "exec"), globals())
bpy.context.view_layer.update()

# ---------------------------------------------------------------- розгортка: усі предмети в одній текстурі
for it in ITEMS:
    it["low"] = join(it["low"], "low_" + it["name"]) if it["low"] else None
baked = [it for it in ITEMS if it["low"]]
for it in baked:
    o = it["low"]
    for a in list(o.data.color_attributes):
        o.data.color_attributes.remove(a)
    activate(o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.3)
    bpy.ops.object.mode_set(mode="OBJECT")


def uv_of(o):
    d = o.data.uv_layers.active.data
    a = np.empty(len(d) * 2, "f4")
    d.foreach_get("uv", a)
    return d, a.reshape(-1, 2)


for it in baked:
    o = it["low"]
    d, a = uv_of(o)
    real = sum(p.area for p in o.data.polygons)
    flat = 0.0
    for p in o.data.polygons:
        q = a[list(p.loop_indices)]
        x, y = q[1:] - q[0], None
        flat += sum(abs(x[k][0] * x[k + 1][1] - x[k][1] * x[k + 1][0]) / 2 for k in range(len(x) - 1))
    a *= math.sqrt(real / max(flat, 1e-9)) * it["density"]
    d.foreach_set("uv", a.ravel())
activate(*[it["low"] for it in baked])
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=0.002)
bpy.ops.object.mode_set(mode="OBJECT")
lo = np.min([uv_of(it["low"])[1].min(0) for it in baked], 0)
hi = np.max([uv_of(it["low"])[1].max(0) for it in baked], 0)
for it in baked:
    d, a = uv_of(it["low"])
    a = (a - lo) / (hi - lo).max() * (1 - STRIP - 0.004) + (0.002, STRIP + 0.002)
    d.foreach_set("uv", a.astype("f4").ravel())

# ---------------------------------------------------------------- запікання
sc.render.engine = "CYCLES"
try:
    pr = bpy.context.preferences.addons["cycles"].preferences
    pr.compute_device_type = "METAL"
    pr.get_devices()
    for d in pr.devices:
        d.use = True
    sc.cycles.device = "GPU"
except Exception as e:  # noqa: BLE001 — без відеокарти просто довше
    print("CPU", e)
world = bpy.data.worlds.new("w")
sc.world = world
world.light_settings.distance = 0.8
ground = mesh_obj([(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [(0, 1, 2, 3)], "ground")

game = bpy.data.materials.new("PropsMat")
game.use_nodes = True
nt = game.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Metallic"].default_value, bsdf.inputs["Roughness"].default_value = 0.0, 0.85
target = nt.nodes.new("ShaderNodeTexImage")
nt.nodes.active = target
for it in baked:
    me = it["low"].data
    me.materials.clear()
    me.materials.append(game)
    me.polygons.foreach_set("material_index", np.zeros(len(me.polygons), "i4"))


def show(what):
    for t, b, em, out, col, glow in TAPS:
        if what == "shape":
            t.links.new(b.outputs[0], out.inputs[0])
        else:
            t.links.new(col if what == "color" else glow, em.inputs["Color"])
            t.links.new(em.outputs[0], out.inputs[0])


def bake(kind, samples, srgb, empty):
    out = np.zeros((BAKE, BAKE, 4), "f4")
    for it in baked:
        for other in baked:
            on = other is it
            other["low"].hide_render = not on
            for h in other["high"]:
                h.hide_render = not on
        ground.hide_render = kind != "AO"
        img = bpy.data.images.new("bake", BAKE, BAKE, alpha=True, float_buffer=not srgb)
        img.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
        img.generated_color = (0, 0, 0, 0)
        target.image = img
        sc.cycles.samples = samples
        activate(it["low"], *it["high"])
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=it["reach"], max_ray_distance=it["reach"] * 2.4, margin=0, use_clear=True)
        a = np.empty(BAKE * BAKE * 4, "f4")
        img.pixels.foreach_get(a)
        a = a.reshape(BAKE, BAKE, 4)
        # Прозорість чесна лише в байтовому зображенні (перший прохід — колір): місце предмета в
        # текстурі те саме в усіх проходах, тож далі беремо його маску.
        hit = it.setdefault("mask", a[..., 3] > 0.5)
        a[..., 3] = 1
        out[hit] = a[hit]
        bpy.data.images.remove(img)
    # середнє лише по запечених пікселях, далі краї розтікаються назовні
    k = BAKE // TEX
    w = out[..., 3:].reshape(TEX, k, TEX, k, 1).sum((1, 3))
    rgb = (out[..., :3] * out[..., 3:]).reshape(TEX, k, TEX, k, 3).sum((1, 3)) / np.maximum(w, 1e-6)
    ok = w[..., 0] > 0
    assert 0.2 < ok.mean() < 0.99, f"{kind}: запечено {ok.mean():.0%} текстури"
    for _ in range(10):
        acc, cnt = np.zeros_like(rgb), np.zeros(ok.shape)
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            m = np.roll(ok, sh, ax)
            acc += np.roll(rgb, sh, ax) * m[..., None]
            cnt += m
        grow = ~ok & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        ok = ok | grow
    rgb[~ok] = empty
    return rgb


show("color")
color = bake("EMIT", 8, True, (0.3, 0.3, 0.3))
show("glow")
glow = bake("EMIT", 8, True, (0, 0, 0))
show("shape")
normal = bake("NORMAL", 8, False, (0.5, 0.5, 1))
ao = bake("AO", 12 if DRAFT else 48, False, (1, 1, 1))
color = np.clip(color * np.clip(0.42 + 0.72 * ao, 0, 1.08) ** (1 / 1.4), 0, 1)
v = normal * 2 - 1
v[..., 2] = np.maximum(v[..., 2], 0.2)
normal = v / np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-4) * 0.5 + 0.5

# палітра: клітинка 0 — біла без світіння, 1…5 — світні кольори
rows = int(TEX * STRIP)
cw = TEX // 8
srgb = lambda h: np.array([(h >> k) & 255 for k in (16, 8, 0)]) / 255
normal[:rows] = (0.5, 0.5, 1)
glow[:rows] = 0
color[:rows] = 1
for i, h in enumerate(PALETTE):
    color[:rows, (i + 1) * cw : (i + 2) * cw] = srgb(h)
    glow[:rows, (i + 1) * cw : (i + 2) * cw] = srgb(h)


def texture(name, a, is_srgb, size):
    k = TEX // size
    a = a.reshape(size, k, size, k, 3).mean(axis=(1, 3))
    a = np.concatenate([a, np.ones((size, size, 1))], 2)
    img = bpy.data.images.new(name, size, size)
    img.colorspace_settings.name = "sRGB" if is_srgb else "Non-Color"
    img.pixels.foreach_set(a.astype("f4").ravel())
    img.pack()
    if PREVIEW:
        img.filepath_raw, img.file_format = f"{PREVIEW}/{MAP}_{name}.png", "PNG"
        img.save()
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = img
    return n.outputs["Color"]


nt.nodes.remove(target)
nt.links.new(texture("PropsColor", color, True, TEX), bsdf.inputs["Base Color"])
nt.links.new(texture("PropsGlow", glow, True, TEX // 4), bsdf.inputs["Emission Color"])
bsdf.inputs["Emission Strength"].default_value = 1.0
nm = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(texture("PropsNormal", normal, False, TEX // 2), nm.inputs["Color"])
nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])

# ---------------------------------------------------------------- листя й вихідні меші
result = []
for it in ITEMS:
    objs = []
    if it["low"]:
        o = it["low"]
        cn = np.empty(len(o.data.loops) * 3, "f4")
        o.data.corner_normals.foreach_get("vector", cn)
        objs.append((o, np.ones((len(o.data.loops), 3)), cn.reshape(-1, 3)))
    for vv, cc, nn, cell in it["cards"]:
        o = card_mesh([(vv, cc)])
        for a in list(o.data.color_attributes):
            o.data.color_attributes.remove(a)
        o.data.materials.append(game)
        idx = np.empty(len(o.data.loops), "i4")
        o.data.loops.foreach_get("vertex_index", idx)
        uv = o.data.uv_layers.new(name="UVMap")
        uv.data.foreach_set("uv", np.tile(((cell + 0.5) / 8, STRIP * 0.45), (len(idx), 1)).astype("f4").ravel())
        c = cc.reshape(-1, 3)[idx]
        if cell == 0:
            c = np.minimum(c, 1)
        nn = nn.reshape(-1, 3)
        nn = nn / (np.linalg.norm(nn, axis=1)[:, None] + 1e-9)
        # грань дивиться туди ж, куди її нормаль
        fn = np.array([p.normal[:] for p in o.data.polygons])
        want = nn[np.array([p.vertices[0] for p in o.data.polygons])]
        assert (fn * want).sum(1).mean() > 0, it["name"] + ": листя дивиться всередину"
        objs.append((o, c, nn[idx]))
    for o, c, n in objs:
        o.data.uv_layers.active.name = "UVMap"
        a = o.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        k = np.ones((len(c), 4), "f4")
        k[:, :3] = c
        a.data.foreach_set("color", k.ravel())
        o.data.normals_split_custom_set(n.tolist())
    o = join([x[0] for x in objs], it["name"])
    o.data.color_attributes.active_color_index = 0
    o.data.color_attributes.render_color_index = 0
    result.append(o)
    z = arr(o.data)[0]
    print(f"ITEM {it['name']}: {tris(o)} трикутників, {np.round(z.min(0), 2)} … {np.round(z.max(0), 2)}")
activate(*result)
bpy.ops.export_scene.gltf(
    filepath=str(OUT), export_format="GLB", use_selection=True, export_image_format="WEBP", export_image_quality=70,
    export_meshopt_compression_enable=True, export_meshopt_extension="EXT_meshopt_compression",
    export_vertex_color="ACTIVE", export_normals=True, export_texcoords=True,
)
print(f"BUILT {MAP} {sum(tris(o) for o in result)} трикутників, {OUT.stat().st_size} байтів")
