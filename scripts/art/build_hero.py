"""Ігрова модель героя: легка оболонка, запечені деталі, скелет і п'ять кліпів.

Запуск:
  blender --background --python scripts/art/build_hero.py -- <assault|engineer|medic|tech|kid> <вихід.glb> [тека_для_знімків]

Геометрію дає <герой>_parts.py, двічі: докладну (понад 250 тис. трикутників) і легку з тих самих
пластин. З докладної на легку запікаються колір із тінню в щілинах, рельєф і світіння. Пластини
жорстко ходять за своєю кісткою, гнуться лише тканина й гума. Кисті прив'язані до зброї.
Наприкінці друкує рядок MANIFEST — запис для public/models/manifest.json.
"""

import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Quaternion, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
args = sys.argv[sys.argv.index("--") + 1 :]
HERO_ID = args[0]
OUT = Path(args[1]).resolve()
PREVIEW = args[2] if len(args) > 2 else None
TEX, BAKE = 1024, 2048  # запікаємо вдвічі більше й зменшуємо: рівні краї
FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = FPS


def activate(o, *more):
    bpy.ops.object.select_all(action="DESELECT")
    for x in (o, *more):
        x.select_set(True)
    bpy.context.view_layer.objects.active = o


def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def parts(low):
    path = HERE / f"{HERO_ID}_parts.py"
    g = {"LOW": low, "__name__": path.stem, "__file__": str(path)}
    exec(compile(path.read_text(encoding="utf-8"), str(path), "exec"), g)
    return g, list(g["root"].children)


def merge(objs, name):
    """Застосовує модифікатори й зливає об'єкти в один меш."""
    activate(objs[0], *objs[1:])
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    o.name = o.data.name = name
    return o


# ---------------------------------------------------------------- дві моделі
g, objs = parts(False)
MATS, P, LAMPS = g["M"], g["POINTS"], g["LAMPS"]
Z_HIPS, Z_SPINE, Z_CHEST, Z_NECK, H = P["levels"]  # H — маківка шолома, без антени
K = H / 2.0  # рухи кліпів міряні на двометровому герої
high = merge(objs, "High")
bpy.data.objects.remove(g["root"])

g, objs = parts(True)
for o in [o for o in objs if o["skip"]]:
    bpy.data.objects.remove(o)
objs = list(g["root"].children)
for o in objs:  # кістку несе група вершин: вона переживає злиття
    o.vertex_groups.new(name=o["bone"]).add(range(len(o.data.vertices)), 1.0, "REPLACE")
body = merge(objs, "Body")
bpy.data.objects.remove(g["root"])


# ---------------------------------------------------------------- зайві грані
def cull_hidden(o, reach=0.12, rays=160):
    """Прибирає грані, які впритул закриті іншими пластинами з усіх боків."""
    me = o.data
    tree = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])
    dirs = []
    for i in range(rays):
        z = (i + 0.5) / rays
        a = i * 2.399963
        dirs.append(Vector((math.cos(a) * math.sqrt(1 - z * z), math.sin(a) * math.sqrt(1 - z * z), z)))
    # Тіло під бронею лишаємо: у русі щілини між пластинами розходяться, і діра стає видною
    torso = {vg.index for vg in o.vertex_groups if vg.name == "~torso"}
    dead = []
    for p in me.polygons:
        if all(g.group in torso for i in p.vertices for g in me.vertices[i].groups):
            continue
        q = p.normal.to_track_quat("Z", "Y")
        vs = [me.vertices[i].co for i in p.vertices]
        spots = [p.center] + [p.center.lerp(v, 0.8) for v in vs]
        if all(tree.ray_cast(s + p.normal * 5e-4, q @ d, reach)[0] is not None for s in spots for d in dirs):
            dead.append(p.index)
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in dead], context="FACES")
    bm.to_mesh(me)
    bm.free()
    print(f"CULL прихованих граней {len(dead)}")


before = tri_count(body)
cull_hidden(body)
activate(body)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0)
bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=0.0022)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
print(f"BODY {before} → {tri_count(body)} трикутників")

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
world.light_settings.distance = 0.16

game = bpy.data.materials.new("HeroMat")
game.use_nodes = True
nt = game.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Metallic"].default_value = 0.25
bsdf.inputs["Roughness"].default_value = 0.55
body.data.materials.clear()
body.data.materials.append(game)
for p in body.data.polygons:
    p.material_index = 0
target = nt.nodes.new("ShaderNodeTexImage")
nt.nodes.active = target

# Кожен матеріал докладної моделі показує як світіння те, що зараз запікаємо.
taps = []
for key, m in MATS.items():
    t = m.node_tree
    b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    for l in list(b.inputs["Normal"].links):
        t.links.remove(l)  # дрібне зерно на такій текстурі дає лише шум
    em = t.nodes.new("ShaderNodeEmission")
    taps.append((key, t, b, em, next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")))


def show(what):
    for key, t, b, em, out in taps:
        for l in list(em.inputs["Color"].links):
            t.links.remove(l)
        src = b.inputs["Base Color"]
        if what == "normal":
            t.links.new(b.outputs[0], out.inputs[0])
            continue
        if what == "glow":
            em.inputs["Color"].default_value = (*LAMPS.get(key, (0, 0, 0)), 1)
        elif src.links:
            t.links.new(src.links[0].from_socket, em.inputs["Color"])
        else:
            em.inputs["Color"].default_value = src.default_value
        t.links.new(em.outputs[0], out.inputs[0])


def bake(kind, samples, srgb):
    img = bpy.data.images.new("bake", BAKE, BAKE, float_buffer=False)
    img.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
    target.image = img
    sc.cycles.samples = samples
    activate(body, high)
    bpy.ops.object.bake(
        type=kind, use_selected_to_active=True, cage_extrusion=0.014, max_ray_distance=0.045,
        margin=16, margin_type="EXTEND", use_clear=True,
    )
    a = np.array(img.pixels[:], dtype=np.float32).reshape(BAKE, BAKE, 4)
    k = BAKE // TEX
    a = a.reshape(TEX, k, TEX, k, 4).mean(axis=(1, 3))
    a[..., 3] = 1
    return a


show("color")
color = bake("EMIT", 24, True)
show("glow")
glow = bake("EMIT", 8, True)
show("normal")
normal = bake("NORMAL", 16, False)
ao = bake("AO", 96, False)
# Тінь у щілинах: м'яко, бо згори її додає ще й світло арени; лампи не темніють.
shade = 0.42 + 0.58 * np.clip(ao[..., :3] * 1.15, 0, 1)
lamp = glow[..., :3].max(axis=2, keepdims=True) > 0.2
color[..., :3] = np.where(lamp, color[..., :3], np.clip(color[..., :3] * shade * 1.12, 0, 1))
v = normal[..., :3] * 2 - 1
v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-4)
normal[..., :3] = v * 0.5 + 0.5


def texture(name, a, srgb):
    img = bpy.data.images.new(name, TEX, TEX)
    img.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
    img.pixels.foreach_set(a.ravel())
    img.pack()
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = img
    return n.outputs["Color"]


nt.nodes.remove(target)
nt.links.new(texture("HeroColor", color, True), bsdf.inputs["Base Color"])
nt.links.new(texture("HeroGlow", glow, True), bsdf.inputs["Emission Color"])
bsdf.inputs["Emission Strength"].default_value = 1.0
nm = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(texture("HeroNormal", normal, False), nm.inputs["Color"])
nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])
bpy.data.objects.remove(high)

# ---------------------------------------------------------------- скелет
arm_data = bpy.data.armatures.new("Rig")
rig = bpy.data.objects.new("Rig", arm_data)
sc.collection.objects.link(rig)
activate(rig)
bpy.ops.object.mode_set(mode="EDIT")


def bone(name, head, tail, parent=None, deform=True, connect=False):
    b = arm_data.edit_bones.new(name)
    b.head, b.tail, b.use_deform = head, tail, deform
    if parent:
        b.parent = arm_data.edit_bones[parent]
        b.use_connect = connect


TAGS = {"L": 1, "R": -1}
bone("hips", (0, 0, Z_HIPS), (0, 0, Z_SPINE))
bone("spine", (0, 0, Z_SPINE), (0, 0, Z_CHEST), "hips", connect=True)
bone("chest", (0, 0, Z_CHEST), (0, 0, Z_NECK), "spine", connect=True)
bone("head", (0, 0, Z_NECK), (0, 0, H), "chest", connect=True)
for tag, a in TAGS.items():
    bone(f"upper_arm.{tag}", P["shoulder"][a], P["elbow"][a], "chest")
    bone(f"forearm.{tag}", P["elbow"][a], P["wrist"][a], f"upper_arm.{tag}", connect=True)
    bone(f"thigh.{tag}", P["hip"][a], P["knee"][a], "hips")
    bone(f"shin.{tag}", P["knee"][a], P["ankle"][a], f"thigh.{tag}", connect=True)
    bone(f"foot.{tag}", P["ankle"][a], P["ankle"][a] + Vector((0, -0.18, -0.12)) * K, f"shin.{tag}", connect=True)
bone("weapon", P["grip"], P["grip"] + Vector((0, -0.2, 0)), "chest")
for tag, a in TAGS.items():
    # Вільна рука (Малюк тримає пістолет однією) рухається з грудьми, а не зі зброєю
    bone(f"ik.{tag}", P["wrist"][a], P["wrist"][a] + Vector((0, 0, 0.08)), "chest" if a in P.get("free", ()) else "weapon", deform=False)
bpy.ops.object.mode_set(mode="OBJECT")


# ---------------------------------------------------------------- ваги
def step(x, half):
    t = min(1.0, max(0.0, (x + half) / (2 * half)))
    return t * t * (3 - 2 * t)


def chain_weights(p, links):
    """links: кістки ланцюга й між ними (точка суглоба, напрям далі по ланцюгу, півширина згину)."""
    w, rest = {}, 1.0
    for (name, joint) in links:
        if joint is None:
            w[name] = rest
            break
        point, way, half = joint
        k = step((p - point).dot(way), half)
        w[name] = rest * (1 - k)
        rest *= k
    return w


UP = Vector((0, 0, 1))


def soft(kind, p):
    if kind == "~torso":
        return chain_weights(p, [("hips", (UP * Z_SPINE, UP, 0.05 * K)), ("spine", (UP * Z_CHEST, UP, 0.06 * K)),
                                 ("chest", (UP * Z_NECK, UP, 0.03 * K)), ("head", None)])
    name, tag = kind[1:].split(".")
    a = TAGS[tag]
    if name == "leg":
        hip, knee, ankle = P["hip"][a], P["knee"][a], P["ankle"][a]
        way = ((knee - hip).normalized() + (ankle - knee).normalized()).normalized()
        return chain_weights(p, [(f"thigh.{tag}", (knee, way, 0.07 * K)), (f"shin.{tag}", (ankle, -UP, 0.04 * K)), (f"foot.{tag}", None)])
    sh, el, wr = P["shoulder"][a], P["elbow"][a], P["wrist"][a]
    way = ((el - sh).normalized() + (wr - el).normalized()).normalized()
    return chain_weights(p, [(f"upper_arm.{tag}", (el, way, 0.05 * K)), (f"forearm.{tag}", None)])


label = {vg.index: vg.name for vg in body.vertex_groups}
of_vertex = [label[v.groups[0].group] for v in body.data.vertices]
body.vertex_groups.clear()
groups = {}
for v, kind in zip(body.data.vertices, of_vertex):
    if kind.startswith("~"):
        w = soft(kind, v.co)
    else:
        names = kind.split("|")
        w = {n: 1 / len(names) for n in names}
    for n, k in w.items():
        if k > 0.01:
            if n not in groups:
                groups[n] = body.vertex_groups.new(name=n)
            groups[n].add([v.index], k, "REPLACE")
missing = [n for n in groups if n not in arm_data.bones]
assert not missing, missing
body.parent = rig
body.modifiers.new("Armature", "ARMATURE").object = rig

# ---------------------------------------------------------------- кліпи
activate(rig)
bpy.ops.object.mode_set(mode="POSE")
PB = rig.pose.bones
for pb in PB:
    pb.rotation_mode = "QUATERNION"
for tag in TAGS:
    c = PB[f"forearm.{tag}"].constraints.new("IK")
    c.target, c.subtarget, c.chain_count = rig, f"ik.{tag}", 2
X, Y = Vector((1, 0, 0)), Vector((0, 1, 0))


def rot(name, *turns):
    """Поворот кістки навколо осей скелета (не власних осей кістки): пари (вісь, градуси)."""
    rest = arm_data.bones[name].matrix_local.to_quaternion()
    q = Quaternion()
    for axis, deg in turns:
        q = Quaternion(axis, math.radians(deg)) @ q
    PB[name].rotation_quaternion = rest.inverted() @ q @ rest


def move(name, offset):
    rest = arm_data.bones[name].matrix_local.to_quaternion()
    PB[name].location = rest.inverted() @ (Vector(offset) * K)


def reset():
    for pb in PB:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()


def pose_idle(t):
    s = math.sin(t * math.tau)
    rot("chest", (X, 2 + s * 1.2))
    rot("head", (X, -1 - s * 0.8))
    move("weapon", (0, 0, s * 0.008))


def pose_run(t):
    """Стегна в протифазі; гомілка згинається, поки нога йде вперед, ступня тримає кут.

    bend < 1 — для коротких товстих ніг: за повного згину вони мнуться в коліні.
    """
    soft_knee = P.get("bend", 1.0)
    ph = t * math.tau
    for tag, a in (("L", ph), ("R", ph + math.pi)):
        swing, bend = -math.sin(a) * 36, max(0.0, math.cos(a)) * 58 * soft_knee + 8 * soft_knee
        rot(f"thigh.{tag}", (X, swing - 4))
        rot(f"shin.{tag}", (X, bend))
        rot(f"foot.{tag}", (X, -max(0.0, math.sin(a)) * 14 + max(0.0, -math.sin(a)) * 10))
    move("hips", (0, 0, -0.035 + abs(math.sin(ph)) * 0.05))
    rot("hips", (UP, math.sin(ph) * 5))
    rot("spine", (X, 9))
    rot("chest", (UP, -math.sin(ph) * 8))
    rot("head", (X, -7), (UP, math.sin(ph) * 3))
    move("weapon", (0, 0, math.sin(ph * 2) * 0.015))
    rot("weapon", (X, -7))  # корпус нахилений, а дуло дивиться рівно


def pose_shoot(t):
    kick = math.exp(-t * 5) * math.sin(min(1.0, t * 6) * math.pi / 2)
    rot("chest", (X, 3 - kick * 4))
    move("weapon", (0, 0.06 * kick, 0.012 * kick))


def pose_dash(_):
    rot("spine", (X, 24))
    rot("head", (X, -18))
    rot("weapon", (X, -20))
    rot("thigh.L", (X, -48))
    rot("shin.L", (X, 50 * P.get("bend", 1.0)))
    rot("thigh.R", (X, 30))
    rot("shin.R", (X, 25))
    move("hips", (0, 0, -0.08))


def pose_down(_):
    rot("thigh.L", (X, -18))
    rot("shin.L", (X, 35))
    rot("thigh.R", (X, -6))
    rot("shin.R", (X, 14))
    rot("head", (X, -12))
    move("weapon", (0.02, 0.0, -0.05))


CLIPS = {"idle": (pose_idle, 2.0), "run": (pose_run, 0.56), "shoot": (pose_shoot, 0.26),
         "dash": (pose_dash, 0.3), "down": (pose_down, 0.5)}
rig.animation_data_create()
actions = {}
for cname, (fn, dur) in CLIPS.items():
    act = bpy.data.actions.new(cname)
    act.use_fake_user = True
    rig.animation_data.action = act
    n = max(2, round(dur * FPS))
    for f in range(n + 1):
        reset()
        fn(f / n)
        for pb in PB:
            pb.keyframe_insert("rotation_quaternion", frame=f + 1)
            pb.keyframe_insert("location", frame=f + 1)
    actions[cname] = (act, n, rig.animation_data.action_slot)
rig.animation_data.action = None
for cname, (act, n, slot) in actions.items():
    track = rig.animation_data.nla_tracks.new()
    track.name = cname
    strip = track.strips.new(cname, 1, act)
    strip.name = cname
    strip.action_slot = slot
    track.mute = True
reset()
bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- знімки для перевірки
if PREVIEW:
    for name, a in (("color", color), ("normal", normal), ("glow", glow)):
        img = bpy.data.images.new(f"p_{name}", TEX, TEX)
        img.pixels.foreach_set(a.ravel())
        img.filepath_raw, img.file_format = f"{PREVIEW}/tex_{name}.png", "PNG"
        img.save()
    sc.cycles.samples = 24
    sc.render.resolution_x, sc.render.resolution_y = 560, 700
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.35, 0.37, 0.4, 1)
    for en, eu in ((4, (50, 0, 30)), (2, (60, 0, -140))):
        l = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        l.data.energy = en
        l.rotation_euler = tuple(math.radians(a) for a in eu)
        sc.collection.objects.link(l)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 70
    ctr = Vector((0, -0.2, 1.02)) * K
    shots = [("idle", 0, (-0.5, -1, 0.15)), ("idle", 0, (0.7, -0.8, 0.15)), ("idle", 0, (0.3, 1, 0.2)), ("idle", 0, (0.35, -0.5, 1.1)),
             ("run", 0.25, (1, -0.3, 0.1)), ("run", 0.5, (1, -0.3, 0.1)), ("run", 0.75, (-1, -0.4, 0.1)), ("dash", 0, (1, -0.4, 0.1))]
    for i, (cname, frac, d) in enumerate(shots):
        act, n, slot = actions[cname]
        rig.animation_data.action = act
        rig.animation_data.action_slot = slot
        sc.frame_set(1 + round(frac * n))
        d = Vector(d).normalized()
        cam.location = ctr + d * 5
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = f"{PREVIEW}/game_{i}.png"
        bpy.ops.render.render(write_still=True)
    rig.animation_data.action = None
    sc.frame_set(1)

# ---------------------------------------------------------------- експорт
activate(body, rig)
bpy.ops.export_scene.gltf(
    filepath=str(OUT), export_format="GLB", use_selection=True, export_image_format="WEBP", export_image_quality=70,
    export_meshopt_compression_enable=True, export_meshopt_extension="EXT_meshopt_compression",
    export_animations=True, export_animation_mode="NLA_TRACKS", export_force_sampling=True,
    export_def_bones=True, export_skins=True, export_yup=True,
)
# У грі (three.js): X той самий, Y вгору, Z = −Y Blender.
k = P.get("scale", 1)
m = P["muzzle"] * k
print(f'MANIFEST "{HERO_ID}": {{"height": {round(H * k, 2)}, "scale": {k}, "muzzle": {[round(m.x, 3), round(m.z, 3), round(-m.y, 3)]}}}')
print(f"DONE {tri_count(body)} трикутників, {OUT.stat().st_size // 1024} кБ")
