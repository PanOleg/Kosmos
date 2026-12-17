"""Ігрова модель головного боса-звіра: легка оболонка із запеченим хутром.

Запуск:
  blender --background --python-exit-code 1 --python scripts/art/build_beast.py -- <bear> <sit|stand> <вихід.glb> [тека_для_текстур]

Форму дає <звір>_parts.py. Тіло — спрощена поверхня, піднята до середини хутра; на неї
запікаються колір пасом, рельєф, тінь і світіння. Окремі великі пасма стирчать над нею, щоб
обрис лишався кошлатим. Кігті, ікла, кристали, гриби й каміння — ті самі форми з меншим числом
граней. Модель статична, у метрах гри; рухає її packages/screen/src/render/boss.ts.
"""

import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
args = sys.argv[sys.argv.index("--") + 1 :]
BEAST, POSE, OUT = args[0], args[1], Path(args[2]).resolve()
PREVIEW = args[3] if len(args) > 3 else None
TEX, BAKE = 1024, 2048
BUDGET, BODY = 7900, 3300 if POSE == "sit" else 4300  # трикутників усього й на тіло
SPLIT = 0.24  # нижня смуга текстури — тверді частини, решта — тіло
RNG = np.random.default_rng(5)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def parts(**kw):
    path = HERE / f"{BEAST}_parts.py"
    g = {"__name__": path.stem, "__file__": str(path), "POSE": POSE, **kw}
    exec(compile(path.read_text(encoding="utf-8"), str(path), "exec"), g)
    bpy.context.view_layer.update()
    return g, list(g["root"].children)


def activate(o, *more):
    bpy.ops.object.select_all(action="DESELECT")
    for x in (o, *more):
        x.select_set(True)
    bpy.context.view_layer.objects.active = o


def join(objs, name):
    activate(objs[0], *objs[1:])
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    o.name = o.data.name = name
    return o


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


# ---------------------------------------------------------------- дві моделі
SKIN = ("Тіло", "Хутро", "Подушечка")  # решта — тверді частини
name_of = lambda o: o.name.split(".")[0]
g, objs = parts(LOW=True, TUFTS=10)
for o in [o for o in objs if name_of(o).startswith((*SKIN, "Руна", "Зіниця", "Ніздря", "Ніс_низ"))]:
    bpy.data.objects.remove(o)  # дрібне потрапляє в текстуру
low_hard = join(list(g["root"].children), "LowHard")
g, objs = parts()
pts, NR, FURL, FLOW = g["pts"], g["NR"], g["FURL"], g["FLOW"]
high_body = join([o for o in objs if name_of(o).startswith(SKIN)], "HighBody")
high_hard = join(list(g["root"].children), "HighHard")

# тіло: поверхня, піднята до середини хутра, потім спрощена
me = bpy.data.meshes.new("LowBody")
me.from_pydata((pts + NR * (FURL * 0.20)[:, None]).tolist(), [], g["quads"][:, ::-1].tolist())
me.update()
if (np.array([p.normal[:] for p in me.polygons[:400]]) * NR[g["quads"][:400, 0]]).sum() < 0:
    me.flip_normals()
low_body = bpy.data.objects.new("LowBody", me)
sc.collection.objects.link(low_body)
activate(low_body)
smooth = low_body.modifiers.new("s", "SMOOTH")
smooth.factor, smooth.iterations = 0.5, 4
dec = low_body.modifiers.new("d", "DECIMATE")
dec.ratio = BODY / tris(low_body)
bpy.ops.object.convert(target="MESH")
me = low_body.data
me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))

# тверді частини: без вироджених, схованих у тілі й нижніх граней
bm = bmesh.new()
bm.from_mesh(low_hard.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges)
bm.verts.ensure_lookup_table()
inside = g["field"](np.array([v.co[:] for v in bm.verts])) < -0.01
dead = []
for f in bm.faces:
    c, n = f.calc_center_median(), f.normal
    r = math.hypot(c.x, c.y)
    inner = POSE == "sit" and c.z < 1.15 and r < 2.0 and n.z < 0.5  # внутрішні стінки кам'яного кола
    if all(inside[v.index] for v in f.verts) or inner or (n.z < -0.8 and c.z < 0.7 and POSE == "sit"):
        dead.append(f)
bmesh.ops.delete(bm, geom=dead, context="FACES")
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(low_hard.data)
bm.free()
activate(low_hard)
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(42))
print(f"LOW тіло {tris(low_body)}, тверді {tris(low_hard)} трикутників")


# ---------------------------------------------------------------- розгортка
def unwrap(o, squeeze, box):
    activate(o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.0, area_weight=0.3)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2, "f4")
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2) * (squeeze, 1)
    uv.foreach_set("uv", a.ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=False, margin_method="FRACTION", margin=0.003)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = o.data.uv_layers.active.data
    uv.foreach_get("uv", (b := np.empty(len(uv) * 2, "f4")))
    b = b.reshape(-1, 2)
    x0, y0, x1, y1 = box
    b = (b - b.min(0)) / np.ptp(b, axis=0) * (x1 - x0, y1 - y0) + (x0, y0)
    uv.foreach_set("uv", b.astype("f4").ravel())


E = 0.004
unwrap(low_body, 1 - SPLIT, (E, SPLIT + E, 1 - E, 1 - E))
unwrap(low_hard, SPLIT, (E, E, 1 - E, SPLIT - E))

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
world.light_settings.distance = 0.9

taps = []
for m in bpy.data.materials:
    if m.name.startswith("Ведмідь"):
        t = m.node_tree
        b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
        taps.append((t, b, t.nodes.new("ShaderNodeEmission"), next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")))

game = bpy.data.materials.new("BeastMat")
game.use_nodes = True
nt = game.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Metallic"].default_value, bsdf.inputs["Roughness"].default_value = 0.0, 0.8
target = nt.nodes.new("ShaderNodeTexImage")
nt.nodes.active = target
for o in (low_body, low_hard):
    o.data.materials.clear()
    o.data.materials.append(game)
    o.data.polygons.foreach_set("material_index", np.zeros(len(o.data.polygons), "i4"))


def show(what):
    for t, b, em, out in taps:
        for l in list(em.inputs["Color"].links):
            t.links.remove(l)
        if what == "shape":
            t.links.new(b.outputs[0], out.inputs[0])
            continue
        src = b.inputs["Base Color" if what == "color" else "Emission Color"]
        if src.links:
            t.links.new(src.links[0].from_socket, em.inputs["Color"])
        else:
            em.inputs["Color"].default_value = src.default_value
        em.inputs["Strength"].default_value = 1 if what == "color" else min(1, b.inputs["Emission Strength"].default_value)
        t.links.new(em.outputs[0], out.inputs[0])


def bake(kind, samples, srgb):
    """Тіло бере лише хутро, тверді частини — лише тверді; кожне у своїй смузі текстури."""
    out = np.zeros((BAKE, BAKE, 4), "f4")
    cut = round(BAKE * SPLIT)
    for low, high, cage, reach, rows in ((low_body, high_body, 0.16, 0.42, slice(cut, None)), (low_hard, high_hard, 0.07, 0.16, slice(0, cut))):
        for o in (low_body, low_hard):
            o.hide_render = o is not low
        # тінь від сусідів потрібна лише для AO; в інших проходах чужі частини заважали б променям
        for o in (high_body, high_hard):
            o.hide_render = o is not high and kind != "AO"
        img = bpy.data.images.new("bake", BAKE, BAKE)
        img.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
        target.image = img
        sc.cycles.samples = samples
        activate(low, high)
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=cage, max_ray_distance=reach, margin=24, margin_type="EXTEND", use_clear=True)
        a = np.array(img.pixels[:], "f4").reshape(BAKE, BAKE, 4)
        out[rows] = a[rows]
    k = BAKE // TEX
    out = out.reshape(TEX, k, TEX, k, 4).mean(axis=(1, 3))
    out[..., 3] = 1
    return out


show("color")
color = bake("EMIT", 16, True)
show("glow")
glow = bake("EMIT", 16, True)
show("shape")
normal = bake("NORMAL", 8, False)
ao = bake("AO", 64, False)[..., :3]
row = round(TEX * SPLIT)
# На тілі тінь між пасмами — головне, що малює хутро; світіння вона не гасить.
shade = np.clip(ao * 1.25, 0, 1)
shade[row:] = (0.62 + 0.55 * shade[row:]) * 2.5  # текстуру гра освітлює слабше, ніж Cycles пасма
shade[:row] = 0.55 + 0.6 * shade[:row]
color[..., :3] = np.clip(color[..., :3] * shade ** (1 / 2.2), 0, 1)  # пікселі в sRGB, тінь лінійна
v = normal[..., :3] * 2 - 1
v[row:, :, :2] *= 0.75
v[..., 2] = np.maximum(v[..., 2], 0.25)
v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-4)
normal[..., :3] = v * 0.5 + 0.5


def texture(name, a, srgb):
    img = bpy.data.images.new(name, TEX, TEX)
    img.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
    img.pixels.foreach_set(a.astype("f4").ravel())
    img.pack()
    if PREVIEW:
        img.filepath_raw, img.file_format = f"{PREVIEW}/{BEAST}_{POSE}_{name}.png", "PNG"
        img.save()
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = img
    return n.outputs["Color"]


nt.nodes.remove(target)
nt.links.new(texture("BeastColor", color, True), bsdf.inputs["Base Color"])
nt.links.new(texture("BeastGlow", glow, True), bsdf.inputs["Emission Color"])
bsdf.inputs["Emission Strength"].default_value = 1.0
nm = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(texture("BeastNormal", normal, False), nm.inputs["Color"])
nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])

# ---------------------------------------------------------------- пасма над поверхнею
n_tufts = (BUDGET - tris(low_body) - tris(low_hard)) // 2
lm = low_body.data
tree = BVHTree.FromPolygons([v.co for v in lm.vertices], [p.vertices[:] for p in lm.polygons])
uvs = lm.uv_layers.active.data
w = np.where(FURL > 0.2, FURL, 0)
order = RNG.choice(len(pts), 60000, p=w / w.sum())
gap = math.sqrt(90 / n_tufts) * 0.8  # рідке рівномірне засівання: сусіди не ближче цього
cells, verts, faces, corner_uv, normals, tint = {}, [], [], [], [], []
for i in order:
    if len(faces) >= n_tufts * 2:
        break
    p = pts[i]
    key = tuple(np.floor(p / gap).astype(int))
    near = [q for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1) for q in cells.get((key[0] + dx, key[1] + dy, key[2] + dz), ())]
    if any(((p - q) ** 2).sum() < gap * gap for q in near):
        continue
    hit, hn, face, _ = tree.find_nearest(p.tolist())
    if hit is None or hn.dot(NR[i].tolist()) < 0.6:
        continue
    cells.setdefault(key, []).append(p)
    nn = np.array(NR[i])
    f = FLOW[i] + RNG.normal(size=3) * 0.18
    f -= nn * (f @ nn)
    f /= np.linalg.norm(f) + 1e-9
    s = np.cross(nn, f)
    L, W = FURL[i] * RNG.uniform(1.0, 1.5), FURL[i] * RNG.uniform(0.26, 0.36)
    h = np.array(hit)
    b = len(verts)
    verts += [h - s * W - nn * 0.04, h + nn * 0.07 - f * W * 0.5, h + s * W - nn * 0.04, h + f * L + nn * L * 0.30]
    faces += [(b, b + 3, b + 1), (b + 1, b + 3, b + 2)]
    # кольори пасмо бере з тієї самої грані тіла, на якій росте
    tri = np.array([uvs[k].uv[:] for k in lm.polygons[face].loop_indices])
    c = tri.mean(0)
    u = [c + (t - c) * 0.6 for t in tri]
    corner_uv += [u[0], u[2], u[1], u[1], u[2], u[0]]
    normals += [nn] * 6
    tint += [0.8, 1.1, 0.95, 0.95, 1.1, 0.8]
tm = bpy.data.meshes.new("Tufts")
tm.from_pydata([tuple(v) for v in verts], [], faces)
tm.materials.append(game)
tm.update()
q = np.array([p.normal[:] for p in tm.polygons])
assert (q * np.array(normals)[::3]).sum() > 0, "пасма дивляться всередину"
layer = tm.uv_layers.new(name=lm.uv_layers.active.name)
layer.data.foreach_set("uv", np.array(corner_uv, "f4").ravel())
tufts = bpy.data.objects.new("Tufts", tm)
sc.collection.objects.link(tufts)

low_hard.data.uv_layers.active.name = lm.uv_layers.active.name
for o, shade_of in ((low_body, None), (low_hard, None), (tufts, tint)):
    a = o.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    k = np.ones((len(o.data.loops), 4), "f4")
    if shade_of:
        k[:, :3] = np.array(shade_of)[:, None]
    a.data.foreach_set("color", k.ravel())
    cn = np.empty(len(o.data.loops) * 3, "f4")
    o.data.corner_normals.foreach_get("vector", cn)
    cn = np.array(normals) if o is tufts else cn.reshape(-1, 3)
    o.data.normals_split_custom_set(cn.tolist())
for o in (high_body, high_hard):
    bpy.data.objects.remove(o)
for o in (low_body, low_hard):
    o.hide_render = False
beast = join([low_body, low_hard, tufts], "BeastHull")
beast.data.color_attributes.active_color_index = 0
beast.data.color_attributes.render_color_index = 0

activate(beast)
bpy.ops.export_scene.gltf(
    filepath=str(OUT), export_format="GLB", use_selection=True, export_image_format="WEBP", export_image_quality=72,
    export_meshopt_compression_enable=True, export_meshopt_extension="EXT_meshopt_compression",
    export_animations=False, export_skins=False, export_yup=True, export_vertex_color="ACTIVE",
)
top = max(v.co.z for v in beast.data.vertices)
print(f'MANIFEST "forest/{BEAST}-{POSE}": height {top:.2f}, дно {min(v.co.z for v in beast.data.vertices):.3f}')
print(f"DONE {tris(beast)} трикутників, пасом {len(faces) // 2}, {OUT.stat().st_size // 1024} кБ")
