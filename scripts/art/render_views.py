"""Знімки моделі для перевірки: спереду, на три чверті, ззаду.

Запуск: blender --background --python scripts/art/render_views.py -- <модель.glb> <префікс>
Вихід: <префікс>_front.png, _q.png, _back.png (480×600).
"""

import math
import sys

import bpy
import mathutils

glb, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
mn = mathutils.Vector((1e9,) * 3)
mx = mathutils.Vector((-1e9,) * 3)
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ mathutils.Vector(c)
        mn = mathutils.Vector(map(min, mn, w))
        mx = mathutils.Vector(map(max, mx, w))
ctr = (mn + mx) / 2
size = max(mx - mn)
sc = bpy.context.scene
engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
sc.render.resolution_x, sc.render.resolution_y = 480, 600
w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (0.02, 0.022, 0.028, 1)
for name, energy, rot in (("sun", 4, (50, 0, 30)), ("fill", 1.5, (60, 0, -140))):
    l = bpy.data.objects.new(name, bpy.data.lights.new(name, "SUN"))
    l.data.energy = energy
    l.rotation_euler = tuple(math.radians(a) for a in rot)
    sc.collection.objects.link(l)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.lens = 60
# glTF: перед моделі — +Z гри, у Blender це −Y.
for tag, az in (("front", 0), ("q", 40), ("back", 180)):
    d = size * 2.6
    a = math.radians(az)
    cam.location = ctr + mathutils.Vector((math.sin(a) * d, -math.cos(a) * d, size * 0.6))
    cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = f"{out}_{tag}.png"
    bpy.ops.render.render(write_still=True)
