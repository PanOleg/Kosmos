"""Будує вежу-бур Пустелі кодом (без генератора) і пише GLB для гри.

Запуск: blender --background --python scripts/art/build_drill_rig.py -- packages/screen/public/models/prop-desert/core.glb
Розміри — метри гри: основа вписана в коло перешкоди core (r = 2,6). Меші: RigHull стоїть,
RigDrill крутить гра (desertArena.ts), RigGlow світиться. Колір — у вершинах, текстур немає.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

dst = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)

COLORS = {
    "steel": 0x8A9098,
    "dark": 0x4A4F56,
    "black": 0x25272B,
    "hazard": 0xE8A020,
    "rust": 0x9A5230,
    "canvas": 0xD0B07E,
    "red": 0xFF3A2A,
    "core": 0xFF6A2A,
    "amber": 0xFFA830,
}
KEYS = list(COLORS)
GLOW = {"red", "core", "amber"}


def lin(h):
    """sRGB → лінійний колір: таким його чекає glTF."""
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (((h >> k) & 255) / 255 for k in (16, 8, 0))]


class B:
    """Збирач деталей в одну сітку."""

    def __init__(s):
        s.bm = bmesh.new()

    def _add(s, geom_verts, mx, k):
        faces = {f for v in geom_verts for f in v.link_faces}
        for f in faces:
            f.material_index = KEYS.index(k)
        bmesh.ops.transform(s.bm, matrix=mx, verts=geom_verts)
        return faces

    def box(s, k, c, size, rz=0, bevel=0, rx=0, ry=0):
        v = bmesh.ops.create_cube(s.bm, size=1)["verts"]
        mx = Matrix.Translation(c) @ Euler((rx, ry, rz)).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        s._add(v, mx, k)
        if bevel:
            es = list({e for x in v for e in x.link_edges})
            bmesh.ops.bevel(s.bm, geom=es, offset=bevel, segments=1, affect="EDGES", material=-1)

    def cyl(s, k, p0, p1, r, r2=None, n=8, caps=True):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        v = bmesh.ops.create_cone(s.bm, cap_ends=caps, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=d.length)["verts"]
        mx = Matrix.Translation((p0 + p1) / 2) @ Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        if n in (4, 8):
            mx = mx @ Matrix.Rotation(math.pi / n, 4, "Z")
        s._add(v, mx, k)

    def beam(s, k, p0, p1, w):
        s.cyl(k, p0, p1, w * 0.707, n=4)

    def ball(s, k, c, r):
        v = bmesh.ops.create_icosphere(s.bm, subdivisions=1, radius=r)["verts"]
        s._add(v, Matrix.Translation(c), k)

    def auger(s, k, z0, z1, r0, r1, rin, turns, n=12, th=0.07):
        """Гвинтова стрічка бура: від r0 внизу до r1 вгорі."""
        N = int(turns * n)
        rows = []
        for i in range(N + 1):
            t = i / N
            a = t * turns * 2 * math.pi
            z = z0 + (z1 - z0) * t
            r = r0 + (r1 - r0) * min(1, t * 1.6)
            c, q = math.cos(a), math.sin(a)
            rows.append([s.bm.verts.new((x * c, x * q, h)) for x, h in ((rin, z + th), (r, z), (rin, z - th))])
        mi = KEYS.index(k)
        for a, b in zip(rows, rows[1:]):
            for i in (0, 1):
                f = s.bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])); f.material_index = mi


R, TAU = 2.6, math.tau
b = B()
# Платформа: восьмикутник з фаскою, настил, отвір свердловини
b.cyl("dark", (0, 0, 0), (0, 0, 0.34), R, R - 0.06, n=8)
b.cyl("steel", (0, 0, 0.34), (0, 0, 0.46), R - 0.06, R - 0.2, n=8)
b.cyl("dark", (0, 0, 0.46), (0, 0, 0.5), R - 0.42, n=8)
# Смуги небезпеки по краю: чергування жовтого й чорного
ap = (R - 0.13) * math.cos(math.pi / 8)
for k in range(8):
    a = k / 8 * TAU
    side = 2 * (R - 0.13) * math.sin(math.pi / 8)
    for j in range(6):
        u = (j - 2.5) * side / 6
        c = (math.cos(a) * (ap - 0.04) - math.sin(a) * u, math.sin(a) * (ap - 0.04) + math.cos(a) * u, 0.475)
        b.box("hazard" if j % 2 else "black", c, (0.2, side / 6, 0.05), a)

# Щогла: чотири ноги з двох ланок, розпірки хрестом
LOW, MID, TOP = 0.5, 2.75, 4.95
def leg(k, z):
    f = 1.42 + (0.78 - 1.42) * (z - LOW) / (MID - LOW) if z <= MID else 0.78 + (0.46 - 0.78) * (z - MID) / (TOP - MID)
    sx, sy = ((1, 1), (-1, 1), (-1, -1), (1, -1))[k % 4]
    return Vector((sx * f, sy * f, z))
for k in range(4):
    b.beam("hazard", leg(k, LOW), leg(k, MID), 0.24)
    b.beam("hazard", leg(k, MID), leg(k, TOP), 0.19)
    p = leg(k, LOW)
    b.box("black", (p.x, p.y, 0.58), (0.5, 0.5, 0.18), bevel=0.04)
    zs = [LOW + 0.15, 1.7, MID, 3.85, TOP]
    for i, (z0, z1) in enumerate(zip(zs, zs[1:])):
        w = 0.09 if i < 2 else 0.07
        b.beam("steel", leg(k, z1), leg(k + 1, z1), w + 0.03)
        if i < 2 and k == 2:
            continue  # спереду відкрито: видно бур
        b.beam("steel", leg(k, z0), leg(k + 1, z1), w)
        b.beam("steel", leg(k + 1, z0), leg(k, z1), w)

# Майданчик верхового з поруччям
for k in range(4):
    a = k * math.pi / 2
    c, q = math.cos(a), math.sin(a)
    b.box("dark", (c * 1.0, q * 1.0, MID + 0.02), (0.42, 2.42, 0.07), a)
    e = lambda u, z, r=1.19: (c * r - q * u, q * r + c * u, z)
    b.beam("hazard", e(-1.19, MID + 0.42), e(1.19, MID + 0.42), 0.055)
    for u in (-1.19, 0):
        b.beam("steel", e(u, MID), e(u, MID + 0.42), 0.05)

# Верхівка: кронблок із двома шківами, дашок, маяк
b.box("black", (0, 0, TOP + 0.06), (1.22, 1.22, 0.16), bevel=0.04)
b.box("hazard", (0.42, 0, TOP + 0.28), (0.14, 0.9, 0.34), bevel=0.03)
b.box("hazard", (-0.42, 0, TOP + 0.28), (0.14, 0.9, 0.34), bevel=0.03)
for x in (-0.17, 0.17):
    b.cyl("steel", (x - 0.07, 0, TOP + 0.3), (x + 0.07, 0, TOP + 0.3), 0.34, n=12)
b.cyl("dark", (-0.5, 0, TOP + 0.3), (0.5, 0, TOP + 0.3), 0.07, n=6)
b.cyl("black", (0, 0.46, TOP + 0.1), (0, 0.46, TOP + 0.5), 0.07, n=6)
b.ball("red", (0, 0.46, TOP + 0.62), 0.17)
for k in range(4):
    p = leg(k, MID); b.ball("amber", (p.x * 1.5, p.y * 1.5, MID + 0.48), 0.08)

# Верхній привід на тросах
DZ = 3.3
b.box("rust", (0, 0, DZ), (0.62, 0.5, 0.62), bevel=0.07)
b.cyl("steel", (0, 0, DZ + 0.31), (0, 0, DZ + 0.5), 0.2, 0.12, n=8)
b.cyl("black", (0.31, 0, DZ), (0.45, 0, DZ), 0.17, n=8)
b.cyl("black", (-0.45, 0, DZ), (-0.31, 0, DZ), 0.17, n=8)
for x in (-0.17, 0.17):
    b.beam("black", (x, 0.1, DZ + 0.4), (x, 0.3, TOP), 0.035)
    b.beam("black", (x, -0.1, DZ + 0.4), (x, -0.3, TOP), 0.035)
# Бур: штанга й гвинт — окремий меш, його крутить гра
d = B()
d.cyl("dark", (0, 0, 0.5), (0, 0, DZ - 0.3), 0.15, n=8)
d.auger("steel", 0.62, 2.55, 0.66, 0.66, 0.14, 3.5, th=0.09)
# Розжарена свердловина
b.cyl("black", (0, 0, 0.48), (0, 0, 0.66), 0.86, 0.78, n=12)
b.cyl("core", (0, 0, 0.6), (0, 0, 0.68), 0.64, n=12)

# Кабіна бурильника (ліворуч)
b.box("canvas", (-1.95, 0.0, 1.0), (0.72, 1.15, 1.0), bevel=0.06)
b.box("dark", (-1.95, 0.0, 1.55), (0.86, 1.3, 0.12), bevel=0.03)
b.box("amber", (-1.95, -0.585, 1.14), (0.46, 0.03, 0.36))
b.box("amber", (-2.315, 0.0, 1.14), (0.03, 0.7, 0.36))
b.box("black", (-1.95, 0.3, 1.68), (0.36, 0.36, 0.16), bevel=0.03)
# Дизель-генератор із вихлопом (праворуч)
b.box("rust", (1.95, 0.0, 0.88), (0.66, 1.2, 0.72), bevel=0.07)
for j in range(4):
    b.box("black", (2.285, -0.36 + j * 0.24, 0.9), (0.03, 0.12, 0.42))
b.cyl("dark", (1.85, 0.34, 1.2), (1.85, 0.34, 1.85), 0.09, n=8)
b.cyl("black", (1.85, 0.34, 1.8), (1.85, 0.34, 1.95), 0.13, n=8)
b.box("hazard", (1.95, -0.25, 1.27), (0.4, 0.4, 0.08))
# Бак бурового розчину (позаду) і труби до свердловини
b.cyl("steel", (-0.75, 1.95, 0.92), (0.75, 1.95, 0.92), 0.4, n=12)
for x in (-0.5, 0.5):
    b.cyl("hazard", (x - 0.06, 1.95, 0.92), (x + 0.06, 1.95, 0.92), 0.43, n=12)
    b.box("black", (x, 1.95, 0.56), (0.16, 0.6, 0.16))
b.cyl("rust", (0, 1.6, 0.8), (0, 0.8, 0.6), 0.09, n=6)
b.cyl("rust", (1.65, 0.0, 0.62), (0.8, 0, 0.6), 0.08, n=6)
# Бочки й сходинки
for x, y, k in ((0.62, -1.92, "rust"), (0.98, -1.72, "hazard")):
    b.cyl(k, (x, y, 0.5), (x, y, 1.02), 0.18, n=8)
    b.cyl("black", (x, y, 0.72), (x, y, 0.8), 0.19, n=8)
b.box("dark", (-0.2, -2.32, 0.28), (0.8, 0.3, 0.12)); b.box("steel", (-0.2, -2.45, 0.12), (0.8, 0.26, 0.12))


def save(b, name, glow):
    """Грані зі світними (glow) чи звичайними кольорами збирача b — меш із кольорами вершин."""
    bm = b.bm.copy()
    skip = [f for f in bm.faces if (KEYS[f.material_index] in GLOW) != glow]
    bmesh.ops.delete(bm, geom=skip, context="FACES")
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    layer = bm.loops.layers.float_color.new("Color")
    for f in bm.faces:
        c = (*lin(COLORS[KEYS[f.material_index]]), 1.0)
        for lp in f.loops:
            lp[layer] = c
        f.material_index = 0
    bm.to_mesh(me)
    bm.free()
    me.color_attributes.active_color = me.color_attributes["Color"]
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return len(me.polygons)


for part in (b, d):
    bmesh.ops.recalc_face_normals(part.bm, faces=part.bm.faces)
n = [save(b, "RigHull", False), save(d, "RigDrill", False), save(b, "RigGlow", True)]
bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format="GLB",
    export_yup=True,
    export_normals=False,
    export_texcoords=False,
    export_materials="NONE",
    export_vertex_color="ACTIVE",
)
print(f"BUILT rig {n[0]} drill {n[1]} glow {n[2]} bytes {os.path.getsize(dst)}")
