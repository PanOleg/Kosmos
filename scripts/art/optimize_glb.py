"""Готує згенеровану 3D-модель для гри: менше трикутників, текстура 512 px JPEG, ноги на підлозі.

Запуск: blender --background --python scripts/art/optimize_glb.py -- <вхід.glb> <вихід.glb> [трикутників=3000]
Вхід — модель із сервісу «зображення → 3D» (docs/art-in/models). Вихід кладеться в
packages/screen/public/models; у manifest.json запис без "static" — тоді гра малює модель
з її власною текстурою.
"""

import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1 :]
src, dst = args[0], args[1]
target = int(args[2]) if len(args) > 2 else 3000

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

tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
if tris > target:
    mod = obj.modifiers.new("dec", "DECIMATE")
    mod.ratio = target / tris
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.object.shade_smooth()

# Ноги на підлогу, центр у початку координат (у Blender вгору — Z).
zs = [v.co.z for v in obj.data.vertices]
xs = [v.co.x for v in obj.data.vertices]
ys = [v.co.y for v in obj.data.vertices]
for v in obj.data.vertices:
    v.co.x -= (min(xs) + max(xs)) / 2
    v.co.y -= (min(ys) + max(ys)) / 2
    v.co.z -= min(zs)

for img in bpy.data.images:
    if img.size[0] > 512:
        img.scale(512, 512)

for mat in bpy.data.materials:
    if mat.use_nodes:
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Metallic"].default_value = 0.25
                n.inputs["Roughness"].default_value = 0.6

bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format="GLB",
    export_image_format="JPEG",
    export_jpeg_quality=85,
    export_apply=True,
)
print("DONE tris", sum(len(p.vertices) - 2 for p in obj.data.polygons))
