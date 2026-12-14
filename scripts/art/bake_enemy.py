"""Згенерована модель ворога → формат гри: мало трикутників, текстура 512 px, світні очі.

Запуск: blender --background --python scripts/art/bake_enemy.py -- <назва> [трикутників=1600] [center] [turn=<градуси>] [tex=<px>]
Вхід: docs/art-in/models/<назва>.glb (з scripts/art/generate_3d.py).
Вихід: packages/screen/public/models/<назва>.glb — два меші: <Name>Hull (uv + текстура) і
<Name>Glow (яскраво-червоні грані: очі, ядро, сопла — у грі вони світяться й блимають).
У manifest.json запис має бути {"static": true, "textured": true, ...}: тоді тип ворога
малюється одним InstancedMesh зі своєю текстурою (DECISIONS.md, п. 45 і 96).
«center» — для дронів: початок координат у центрі корпусу, а не під ногами.
«tex=1024» — більша текстура (боси й великі вороги; типово 512).
Карти desert/forest/ice: світне не виокремлюється в Glow-меш, а йде маскою в emissiveTexture
корпусу (scripts/art/glow_mask.py) — світяться точно пікселі очей і плям, гра множить її на
силу світіння ока (замах атаки, оглушення).
"""

import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glow_mask import glow_mask  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
name = args[0]
target = int(args[1]) if len(args) > 1 and args[1].isdigit() else 1600
center = "center" in args
tex_size = next((int(a[4:]) for a in args if a.startswith("tex=")), 512)
kind = name.split("/")[0] if "/" in name else ""
# Станція (без префікса) — за правилом пустелі: червоні очі й вогники; Ядро має окреме світне серце.
mask_mode = kind in ("desert", "forest", "ice") or (kind == "" and name != "core")
mask_kind = kind or "desert"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
src = os.path.join(ROOT, "docs", "art-in", "models", f"{name}.glb")
dst = os.path.join(ROOT, "packages", "screen", "public", "models", f"{name}.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

img = next(i for i in bpy.data.images if i.size[0] > 0 and i.name != "Render Result")
w, h = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]  # sRGB 0..1

tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
if tris > target:
    mod = obj.modifiers.new("dec", "DECIMATE")
    mod.ratio = target / tris
    bpy.ops.object.modifier_apply(modifier=mod.name)

me = obj.data
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.triangulate(bm, faces=bm.faces[:])
uv = bm.loops.layers.uv.active

# «floor=<частка висоти>» — TRELLIS інколи ліпить під предмет плиту-тінь; прибираємо грані, що цілком
# лежать у нижньому шарі такої товщини, і точки, що лишилися без граней.
floor = next((float(a[6:]) for a in args if a.startswith("floor=")), 0.0)
if floor:
    z0 = min(v.co.z for v in bm.verts)
    cut = z0 + floor * (max(v.co.z for v in bm.verts) - z0)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.z <= cut for v in f.verts)], context="FACES_ONLY")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")

# Початок координат: центр по горизонталі, ноги на підлозі (або центр корпусу для дронів).
xs = [v.co.x for v in bm.verts]
ys = [v.co.y for v in bm.verts]
zs = [v.co.z for v in bm.verts]
ox, oy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
oz = (min(zs) + max(zs)) / 2 if center else min(zs)
for v in bm.verts:
    v.co.x -= ox
    v.co.y -= oy
    v.co.z -= oz
# «turn=<градуси>» — генератор інколи повертає модель боком; доповертаємо навколо вертикалі.
turn = next((float(a[5:]) for a in args if a.startswith("turn=")), 0.0)
if turn:
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(np.radians(turn), 3, "Z"))


def sample(u, v):
    x = min(w - 1, max(0, int(u % 1.0 * w)))
    y = min(h - 1, max(0, int(v % 1.0 * h)))
    return px[y, x]


# Світне: у грані є чисто-червоні точки, і сама грань загалом червона (око, ядро, сопло).
BARY = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (0.5, 0.5, 0), (0, 0.5, 0.5), (0.5, 0, 0.5), (1 / 3, 1 / 3, 1 / 3)]
glow_faces = []
for f in [] if mask_mode else bm.faces:
    uvs = [l[uv].uv for l in f.loops]
    pts = [sample(a * uvs[0].x + b * uvs[1].x + c * uvs[2].x, a * uvs[0].y + b * uvs[1].y + c * uvs[2].y) for a, b, c in BARY]
    col = np.mean(pts, axis=0)
    hot = sum(1 for q in pts if q[0] > 0.8 and q[1] < 0.3 and q[2] < 0.3)
    if hot >= 2 and col[0] > 0.55 and col[1] < 0.35:
        glow_faces.append(f)
n_glow = len(glow_faces)

glow_bm = bmesh.new()
for f in glow_faces:
    glow_bm.faces.new([glow_bm.verts.new(v.co) for v in f.verts])
bmesh.ops.delete(bm, geom=glow_faces, context="FACES")
bm.to_mesh(me)
bm.free()
for p in me.polygons:
    p.use_smooth = True

title = name.capitalize()
obj.name = title + "Hull"
glow_img = None
if mask_mode:
    mask = glow_mask(px, mask_kind)
    gp = np.zeros((h, w, 4), dtype=np.float32)
    gp[..., :3] = px * mask[..., None]
    gp[..., 3] = 1.0
    glow_img = bpy.data.images.new(title + "GlowMap", w, h)
    glow_img.pixels.foreach_set(gp.ravel())
    if w > tex_size:
        glow_img.scale(tex_size, tex_size)
    n_mask = int(mask.sum())
if img.size[0] > tex_size:
    img.scale(tex_size, tex_size)
for mat in me.materials:
    if mat and mat.use_nodes:
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Metallic"].default_value = 0.3
                n.inputs["Roughness"].default_value = 0.55
                if glow_img is not None:
                    t = mat.node_tree.nodes.new("ShaderNodeTexImage")
                    t.image = glow_img
                    mat.node_tree.links.new(t.outputs["Color"], n.inputs["Emission Color"])
                    n.inputs["Emission Strength"].default_value = 1.0

objs = [obj]
if n_glow:
    gme = bpy.data.meshes.new(title + "Glow")
    glow_bm.to_mesh(gme)
    gob = bpy.data.objects.new(title + "Glow", gme)
    bpy.context.scene.collection.objects.link(gob)
    objs.append(gob)
glow_bm.free()

bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_normals=True,
    export_image_format="JPEG",
    export_jpeg_quality=85,
)
sx, sy, sz = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
print(f"BAKED {name} faces {len(me.polygons)} glow {n_mask if mask_mode else n_glow}{'px' if mask_mode else ''} tex {tex_size} size {sx:.3f} {sy:.3f} {sz:.3f} bytes {os.path.getsize(dst)}")
