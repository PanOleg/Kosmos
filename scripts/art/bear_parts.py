"""Ведмідь, головний бос Лісу: дух-ведмідь зі світним серцем, зліплений кодом.

Тіло — поле відстаней: еліпсоїди й конуси, злиті плавно, з них будується суцільна поверхня.
Хутро — окремі пасма, що ростуть із цієї поверхні за напрямком, заданим для кожної частини тіла.
POSE: "sit" — фази 1–2, сидить на кам'яному колі; "stand" — фаза 3, стоїть із занесеною лапою.
Метри гри, вгору Z, морда дивиться в −Y.
"""
import math

import bpy
import numpy as np
import openvdb
from mathutils import Matrix, Vector as V
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

POSE = globals().get("POSE", "sit")
VOX = globals().get("VOX", 0.035)
TUFTS = globals().get("TUFTS", 170000)
LOW = globals().get("LOW", False)  # прості тверді частини для легкої моделі (build_beast.py)
SIT = POSE == "sit"
RNG = np.random.default_rng(7)


def lin(h):
    return np.array([(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)])


FUR, DARK, LIGHT = lin(0x2C3266), lin(0x15183A), lin(0x5566A6)
TIP = lin(0x6FA0D8)
MOSS = lin(0x2F6A48)
CYAN, PINK, LIME, VIOLET = lin(0x30F0FF), lin(0xFF40D0), lin(0x90FF40), lin(0xA060FF)
Z0 = np.zeros(3)

root = bpy.data.objects.new(f"Ведмідь_{POSE}", None)
bpy.context.scene.collection.objects.link(root)

# ---------------------------------------------------------------- поза
if SIT:
    J = dict(pelvis=(0, .55, 2.15), belly=(0, -.05, 2.95), chest=(0, .2, 4.45), hump=(0, .75, 5.3), neck=(0, -.05, 5.75),
             head=(0, -.75, 6.45), head_rot=10, jaw=-7, heart=(0, -1.42, 4.15))
    SH = {s: (1.5 * s, .2, 5.0) for s in (-1, 1)}
    EL = {-1: (-2.55, -.05, 3.75), 1: (2.55, -.05, 3.75)}
    WR = {-1: (-2.42, -1.35, 3.45), 1: (2.42, -1.35, 3.45)}
    PALM = {s: ((-.10 * s, -1, -.55), (0, .5, -1)) for s in (-1, 1)}  # куди тягнуться пальці; куди дивиться долоня
    HP = {s: (1.05 * s, .3, 2.05) for s in (-1, 1)}
    KN = {s: (2.0 * s, -1.0, 2.25) for s in (-1, 1)}
    AN = {s: (1.45 * s, -2.0, 1.5) for s in (-1, 1)}
    FOOT = {s: ((.42 * s, -.62, .8), (0, -1, -.6)) for s in (-1, 1)}
else:
    J = dict(pelvis=(0, .15, 3.15), belly=(0, -.12, 4.0), chest=(0, .0, 5.55), hump=(0, .55, 6.45), neck=(0, -.2, 6.85),
             head=(0, -.85, 7.6), head_rot=2, jaw=36, heart=(0, -1.36, 5.05))
    SH = {s: (1.5 * s, .0, 6.15) for s in (-1, 1)}
    EL = {-1: (-2.85, .05, 6.75), 1: (2.75, -.35, 5.15)}
    WR = {-1: (-3.15, -.75, 8.0), 1: (2.95, -1.8, 4.85)}
    PALM = {-1: ((.0, -.8, .75), (.1, -.75, -.8)), 1: ((-.1, -1, .25), (-.15, -.2, -1))}
    HP = {s: (.95 * s, .15, 3.05) for s in (-1, 1)}
    KN = {s: (1.4 * s, -.35, 1.75) for s in (-1, 1)}
    AN = {s: (1.45 * s, .1, .6) for s in (-1, 1)}
    FOOT = {s: ((.15 * s, -1, 0), (0, 0, -1)) for s in (-1, 1)}

HM = Matrix.Translation(J["head"]) @ Matrix.Rotation(math.radians(J["head_rot"]), 4, "X") @ Matrix.Scale(1.06 if SIT else 1.0, 4)
JM = HM @ Matrix.Translation((0, -.1, -.45)) @ Matrix.Rotation(math.radians(J["jaw"]), 4, "X") @ Matrix.Translation((0, .1, .45))

# ---------------------------------------------------------------- тіло як поле відстаней
PR = []  # (вид, дані, k, властивості)


def ell(c, r, k=.25, rot=None, m=None, **p):
    mt = Matrix.Translation(c) @ (Matrix.Rotation(math.radians(rot[0]), 4, rot[1]) if rot else Matrix())
    mt = (m or Matrix()) @ mt
    s = mt.to_scale()[0]
    PR.append(("e", (np.array(mt.translation), np.array(mt.to_3x3().normalized()), np.array(r) * s), k * s, p))


def cap(a, b, ra, rb, k=.25, m=None, **p):
    m = m or Matrix()
    s = m.to_scale()[0]
    PR.append(("c", (np.array(m @ V(a)), np.array(m @ V(b)), ra * s, rb * s), k * s, p))


def dist(pr, P):
    kind, d, _, _ = pr
    if kind == "e":
        c, R, r = d
        q = (P - c) @ R
        k0 = np.sqrt(((q / r) ** 2).sum(-1))
        k1 = np.sqrt(((q / r ** 2) ** 2).sum(-1)) + 1e-9
        return k0 * (k0 - 1) / k1
    a, b, ra, rb = d
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.sqrt(((P - a - t[..., None] * ab) ** 2).sum(-1)) - (ra + (rb - ra) * t)


def smin(a, b, k):
    h = np.clip(k - np.abs(a - b), 0, None) / k
    return np.minimum(a, b) - h * h * k / 4


down, back = (0, .25, -1), (0, 1, -.2)
T = dict(fur=.40, col=FUR)
ell(J["pelvis"], (1.75, 1.5, 1.35) if SIT else (1.5, 1.2, 1.15), flow=down, **T)
ell(J["belly"], (1.95, 1.65, 1.6) if SIT else (1.72, 1.4, 1.5), .5, flow=down, fur=.36, col=FUR)
ell(J["chest"], (1.95, 1.5, 1.6) if SIT else (1.95, 1.4, 1.55), .5, flow=down, fur=.46, col=FUR)
ell(J["hump"], (1.35, .95, 1.0), .6, flow=(0, .5, -1), fur=.55, col=FUR)
cap(J["neck"], V(J["head"]) + V((0, .3, 0)), 1.2, 1.0, .5, flow=(0, .35, -1), fur=.55, col=FUR)
for s in (-1, 1):
    sh, el, wr = V(SH[s]), V(EL[s]), V(WR[s])
    ell(sh, (.95, .95, .95), .5, flow=(.5 * s, .1, -1), fur=.5, col=FUR)
    cap(sh, el, .86, .68, .35, flow=el - sh, fur=.42, col=FUR, part="arm", s=s)
    cap(el, wr, .70, .50, .22, flow=wr - el, fur=.34, col=DARK * .5 + FUR * .5, part="fore", s=s)
    hp, kn, an = V(HP[s]), V(KN[s]), V(AN[s])
    cap(hp, kn, 1.12, .84, .4, flow=kn - hp + V((0, .2, -.6)), fur=.40, col=FUR, part="leg", s=s)
    cap(kn, an, .80, .58, .3, flow=an - kn, fur=.32, col=DARK * .5 + FUR * .5, part="shin", s=s)

# голова
H = dict(m=HM)
ell((0, .12, .1), (1.14, 1.1, 1.0), **H, flow=(0, 1, .1), fur=.26, col=FUR)
for s in (-1, 1):
    ell((.66 * s, -.12, -.34), (.62, .72, .62), .3, **H, flow=(.75 * s, .8, -.45), fur=.44, col=FUR * .6 + LIGHT * .4)
    ell((.42 * s, -.80, .40), (.36, .26, .15), .16, rot=(-24 * s, "Y"), **H, flow=(.3 * s, .6, .5), fur=.12, col=DARK)
    ell((.25 * s, -1.40, -.36), (.29, .36, .25), .14, **H, flow=(.5 * s, .8, -.3), fur=.07, col=LIGHT)
    ell((.93 * s, .22, .92), (.45, .20, .46), .12, rot=(18 * s, "Y"), **H, flow=(.4 * s, .3, 1), fur=.17, col=DARK)
cap((0, -.55, .10), (0, -1.48, -.12), .46, .30, .25, **H, flow=(0, 1, .15), fur=.08, col=LIGHT)
cap((0, -.2, -.62), (0, -1.30, -.68), .48, .30, .16, m=JM, flow=(0, 1, -.5), fur=.11, col=LIGHT)
CUT = []
for s in (-1, 1):
    CUT.append((("e", (np.array(HM @ V((.46 * s, -1.0, .17))), np.array(HM.to_3x3().normalized()), np.array((.19, .20, .13))), 0, 0), .07))
    CUT.append((("e", (np.array(HM @ V((.96 * s, -.04, .95))), np.array(HM.to_3x3().normalized()), np.array((.27, .17, .29))), 0, 0), .06))
if not SIT:  # роззявлена паща
    mm = HM @ Matrix.Translation((0, -.98, -.60)) @ Matrix.Rotation(math.radians(J["jaw"] * .5), 4, "X")
    CUT.append((("e", (np.array(mm.translation), np.array(mm.to_3x3().normalized()), np.array((.36, .90, .24))), 0, 0), .06))
    mj = JM @ Matrix.Translation((0, -1.0, -.44))
    CUT.append((("e", (np.array(mj.translation), np.array(mj.to_3x3().normalized()), np.array((.23, .52, .15))), 0, 0), .05))
else:
    mm = HM @ Matrix.Translation((0, -1.15, -.60))
    CUT.append((("e", (np.array(mm.translation), np.array(mm.to_3x3().normalized()), np.array((.50, .62, .022))), 0, 0), .05))
HEART = V(J["heart"])
CUT.append((("e", (np.array(HEART + V((0, -.12, 0))), np.eye(3), np.array((.72, .62, .80))), 0, 0), .10))

# лапи: долоня, п'ять пальців, кігті
CLAWS, PADS = [], []


def paw(at, fingers, palm, k, s, hind):
    f = V(fingers).normalized()
    n = (V(palm) - f * V(palm).dot(f)).normalized()  # бік подушечок
    x = f.cross(n).normalized()
    fr = Matrix.Translation(at) @ Matrix((x, -f, -n)).transposed().to_4x4() @ Matrix.Scale(k, 4)
    L = .52 if hind else .34
    ell((0, -L * .7, 0), (.56, .42 + L * .6, .32), .2, m=fr, flow=f, fur=.16, col=DARK)
    for i in range(5):
        u = (i - 2) * .235
        y = -(L * 1.25 + .40 - .28 * u * u)
        ell((u, y, .02), (.155, .25, .19), .07, m=fr, flow=f, fur=.07, col=DARK)
        CLAWS.append((fr, u, y - .16, k))
        PADS.append((fr, (u, y + .0, -.15), (.085, .12, .06)))
    PADS.append((fr, (0, -L * .75, -.29), (.38, .27 if not hind else .46, .09)))


for s in (-1, 1):
    paw(V(WR[s]), *PALM[s], 1.12, s, False)
    paw(V(AN[s]) + (V((0, -.1, -.05)) if SIT else V((0, -.15, -.2))), *FOOT[s], 1.15, s, True)


def field(P):
    d = None
    for pr in PR:
        e = dist(pr, P)
        d = e if d is None else smin(d, e, pr[2])
    for pr, k in CUT:
        d = -smin(-d, dist(pr, P), k)
    return d


lo = np.array((-4.4, -3.9, -.2 if not SIT else .8))
hi = np.array((4.4, 2.4, 9.8 if not SIT else 8.4))
n = np.ceil((hi - lo) / VOX).astype(int)
D = np.empty(n, "f4")
yy, zz = np.meshgrid(lo[1] + np.arange(n[1]) * VOX, lo[2] + np.arange(n[2]) * VOX, indexing="ij")
for i in range(0, n[0], 24):
    xs = lo[0] + np.arange(i, min(i + 24, n[0])) * VOX
    P = np.empty((len(xs),) + yy.shape + (3,), "f4")
    P[..., 0], P[..., 1], P[..., 2] = xs[:, None, None], yy, zz
    D[i:i + 24] = field(P)
g = openvdb.FloatGrid(1.0)
g.copyFromArray(np.clip(D / VOX, -4, 4))
pts, _, quads = g.convertToPolygons(0.0, 0.0)
pts = pts * VOX + lo
me = bpy.data.meshes.new("Тіло")
me.from_pydata(pts.tolist(), [], quads[:, ::-1].tolist())
me.update()
# нормалі — з поля: вони гладкі й дивляться назовні
E_ = np.eye(3) * .02
NR = np.stack([field(pts + e) - field(pts - e) for e in E_], -1)
NR /= np.linalg.norm(NR, axis=1, keepdims=True) + 1e-9
if (np.array([p.normal[:] for p in me.polygons[:400]]) * NR[quads[:400, 0]]).sum() < 0:
    me.flip_normals()


# ---------------------------------------------------------------- колір, світіння, напрямок і довжина хутра
def noise(P, f, seed=0.0):
    """Плавний шум із кількох синусоїд — досить для плям."""
    r = np.random.default_rng(int(seed * 10) + 1)
    o = 0
    for a in range(5):
        k = r.normal(size=3)
        k *= f * (1 + a * .55) / np.linalg.norm(k)
        o = o + np.sin(P @ k + r.uniform(0, 6.28)) / (1 + a * .5)
    return o / 2.2


step = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))


def paint(P, N):
    dd = np.stack([dist(pr, P) for pr in PR], 1)
    w = np.exp(-np.clip(dd - dd.min(1, keepdims=True), 0, 2) / .07)
    w /= w.sum(1, keepdims=True)
    col, fl, ln = np.zeros((len(P), 3)), np.zeros((len(P), 3)), np.zeros(len(P))
    for i, pr in enumerate(PR):
        p = pr[3]
        f = np.array(V(p["flow"]).normalized())
        if pr[0] == "e" and pr[2] < .5 and "m" in p:
            pass
        col += w[:, i:i + 1] * p["col"]
        fl += w[:, i:i + 1] * f
        ln += w[:, i] * p["fur"]
    hd = (P - np.array(J["head"]))
    # світле черево
    b = np.array(J["belly"])
    q = (P - b) / np.array((1.35, 3, 1.75))
    bel = step(1.0, .6, np.sqrt(q[:, 0] ** 2 + q[:, 2] ** 2)) * step(.0, -.5, N[:, 1])
    col = col * (1 - bel[:, None]) + LIGHT * .9 * bel[:, None]
    col *= (1 + .28 * noise(P, 2.2, 1))[:, None]
    # мох на плечах і загривку
    up = step(.45, .85, N[:, 2]) * step(J["chest"][2] + .25, J["chest"][2] + .7, P[:, 2]) * step(1.5, 1.8, np.linalg.norm(hd, axis=1)) * step(2.3, 2.0, np.abs(P[:, 0]))
    ms = up * step(-.15, .25, noise(P, 3.2, 2))
    col = col * (1 - ms[:, None]) + MOSS * (1 + .3 * noise(P, 9, 3))[:, None] * ms[:, None]
    ln = ln * (1 - .55 * ms)
    glow = np.zeros((len(P), 3))

    def light(mask, c):
        nonlocal glow
        glow = glow * (1 - mask[:, None]) + c * mask[:, None]

    for pr_i, pr in enumerate(PR):
        p = pr[3]
        if "part" not in p:
            continue
        a, bb, _, _ = pr[1]
        ab = bb - a
        t = (P - a) @ ab / (ab @ ab)
        r = P - a - t[:, None] * ab
        r /= np.linalg.norm(r, axis=1, keepdims=True) + 1e-9
        out = np.array((p["s"], -.35, .25)) if p["part"] in ("arm", "fore") else np.array((p["s"] * .9, -.6, .5))
        out = out - ab * (out @ ab) / (ab @ ab)
        out /= np.linalg.norm(out)
        ang = np.arccos(np.clip(r @ out, -1, 1))
        own = w[:, pr_i] > .34
        marks = {"arm": (LIME, (.30, .52, .74), .052, 1.05), "fore": (CYAN, (.30, .56), .045, .8),
                 "leg": (VIOLET, (.42, .62, .82), .05, 1.0), "shin": (LIME, (.35, .62), .045, .7)}[p["part"]]
        for j, t0 in enumerate(marks[1]):
            A = marks[3] * (1 - .16 * j)
            wid = marks[2] * np.clip(1 - (ang / A) ** 2, 0, 1) ** .6
            light(own * step(1.15, .8, np.abs(t - t0 - .10 * ang ** 2) / (wid + 1e-4)) * (ang < A), marks[0])
    # хребет: шеврони, що меншають донизу
    top = J["hump"][2] - .1
    for j in range(6):
        z = top - j * .56
        wd = .62 - j * .07
        light((N[:, 1] > .35) * (np.abs(P[:, 0]) < wd) * step(.10, .065, np.abs(P[:, 2] - z + .55 * np.abs(P[:, 0]) - .1)), CYAN)
    # плями обабіч хребта й на стегнах
    r = np.random.default_rng(4)
    for c in P[r.choice(np.flatnonzero((N[:, 1] > .25) & (P[:, 2] > (2.6 if SIT else 3.3)) & (np.abs(P[:, 0]) > .85) & (np.abs(P[:, 0]) < 2.0) & (P[:, 2] < J["hump"][2]) & (np.linalg.norm(hd, axis=1) > 1.9)), 34)]:
        light(step(1.2, .8, np.linalg.norm(P - c, axis=1) / r.uniform(.07, .15)), [CYAN, LIME, VIOLET][r.integers(3)])
    # морда: руна на чолі, смуги на щоках, вуха зсередини
    Q = np.array([tuple(x) for x in np.c_[P, np.ones(len(P))] @ np.array(HM.inverted()).T])[:, :3]
    onhead = np.linalg.norm(Q, axis=1) < 2.2
    fr = onhead * (Q[:, 1] < -.1)
    light(fr * step(1.12, .9, np.abs(Q[:, 0]) / .12 + np.abs(Q[:, 2] - .80) / .30) * (Q[:, 1] < -.3), VIOLET)
    for s in (-1, 1):
        for j in range(3):
            u = Q[:, 0] * s - .98 + .05 * j
            light(fr * (np.abs(u) < .27) * step(1.1, .8, np.abs(Q[:, 2] + .16 + j * .21 + .35 * u) / (.052 * np.clip(1 - (u / .30) ** 2, 0, 1) + 1e-4)), LIME)
        ear = onhead * step(1.05, .85, np.sqrt(((Q[:, 0] - .96 * s) / .27) ** 2 + ((Q[:, 2] - .95) / .29) ** 2)) * (Q[:, 1] < .2) * (Q[:, 1] > -.2) * (Q[:, 2] > .68) * (N[:, 1] < .3)
        light(ear, PINK * .8)
        ln = np.where(ear > .3, .05, ln)
        eye = onhead * step(1.5, 1.1, np.sqrt(((Q[:, 0] - .46 * s) / .20) ** 2 + ((Q[:, 2] - .17) / .15) ** 2)) * (Q[:, 1] < -.6)
        col = col * (1 - eye[:, None]) + DARK * .25 * eye[:, None]
        ln = np.where(eye > .2, .03, ln)
    # паща, ніша серця
    md = np.stack([dist(c[0], P) for c in CUT], 1)
    mouth = step(.05, .0, md[:, 4:-1].min(1))
    if not SIT:  # усе, що дивиться в пащу, голе
        for c, _ in CUT[4:-1]:
            mouth = np.maximum(mouth, (dist(c, P) < .20) * (((c[1][0] - P) * N).sum(1) > .06))
    col = col * (1 - mouth[:, None]) + lin(0x4A1030) * mouth[:, None]
    hole = step(.07, .0, md[:, -1])
    col = col * (1 - hole[:, None]) + lin(0x1A0C22) * hole[:, None]
    glow = glow * (1 - np.maximum(mouth, hole))[:, None]
    ln = np.where((mouth > .3) | (hole > .2), 0, ln)
    # світні тріщини від серця
    rel = P - np.array(HEART)
    rr, an = np.sqrt(rel[:, 0] ** 2 + rel[:, 2] ** 2), np.arctan2(rel[:, 2], rel[:, 0])
    for j in range(9):
        a0 = j / 9 * 6.283 + .3
        da = np.abs((an - a0 - .13 * np.sin(rr * 6 + j) + np.pi) % (2 * np.pi) - np.pi) * rr
        end = 1.15 + .35 * ((j * 7) % 3)
        light((N[:, 1] < -.1) * (rr > .62) * (rr < end) * (np.linalg.norm(hd, axis=1) > 1.75) * (P[:, 2] < HEART.z + (.95 if SIT else .85)) * (np.abs(P[:, 0]) < 1.5) * step(1.1, .7, da / (.085 * np.clip((end - rr) / .5, 0, 1) + 1e-4)), PINK)
    ln = ln * np.where((N[:, 1] < 0) & (np.linalg.norm(hd, axis=1) > 1.5), step(.62, 1.05, rr), 1)  # довкола серця шерсть коротка
    for fr_, c, rad in PADS:  # на подушечках хутра немає
        ln = np.where(np.linalg.norm(P - np.array(fr_ @ V(c)), axis=1) < rad[1] * fr_.to_scale()[0] * .8, 0, ln)
    fl /= np.linalg.norm(fl, axis=1, keepdims=True) + 1e-9
    return np.clip(col, 0, 1), glow, fl, ln


COL, GLOW, FLOW, FURL = paint(pts, NR)


def attr(m, name, data):
    a = m.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    a.data.foreach_set("color", np.c_[data, np.ones(len(data))].astype("f4").ravel())


def mat(name, rough=.8, emit=0.0, color=None, spec=.3, sheen=0.0, coat=0.0, metal=0.0, bump=0.0):
    """Колір і світіння беруться з вершин, якщо color не задано."""
    m = bpy.data.materials.get("Ведмідь: " + name)
    if m:
        return m
    m = bpy.data.materials.new("Ведмідь: " + name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value, b.inputs["Specular IOR Level"].default_value = rough, spec
    b.inputs["Sheen Weight"].default_value, b.inputs["Coat Weight"].default_value, b.inputs["Metallic"].default_value = sheen, coat, metal
    if color is None:
        for at, sock in (("col", "Base Color"), ("glow", "Emission Color")):
            a = nt.nodes.new("ShaderNodeVertexColor")
            a.layer_name = at
            nt.links.new(a.outputs[0], b.inputs[sock])
        b.inputs["Emission Strength"].default_value = emit
    else:
        c = tuple(color) + (1,)
        b.inputs["Base Color"].default_value = tuple(x * (.35 if emit > .3 else 1) for x in color) + (1,)
        b.inputs["Emission Color"].default_value, b.inputs["Emission Strength"].default_value = c, emit
    if bump:
        nz, bp, tc = nt.nodes.new("ShaderNodeTexNoise"), nt.nodes.new("ShaderNodeBump"), nt.nodes.new("ShaderNodeTexCoord")
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        nz.inputs["Scale"].default_value, nz.inputs["Detail"].default_value = 5, 8
        bp.inputs["Strength"].default_value, bp.inputs["Distance"].default_value = bump, .05
        nt.links.new(nz.outputs[0], bp.inputs["Height"])
        nt.links.new(bp.outputs[0], b.inputs["Normal"])
    return m


def add(name, m, material):
    m.materials.append(material)
    m.polygons.foreach_set("use_smooth", np.ones(len(m.polygons), bool))
    o = bpy.data.objects.new(name, m)
    o.parent = root
    bpy.context.scene.collection.objects.link(o)
    return o


SKIN = mat("шкіра", .85, .85)
attr(me, "col", COL * .55 * (1 - .7 * GLOW.max(1, keepdims=True)))
attr(me, "glow", GLOW * .6)
add("Тіло", me, SKIN)

# ---------------------------------------------------------------- хутро
me.calc_loop_triangles()
tri = np.empty(len(me.loop_triangles) * 3, "i4")
me.loop_triangles.foreach_get("vertices", tri)
tri = tri.reshape(-1, 3)
A, B, C = pts[tri[:, 0]], pts[tri[:, 1]], pts[tri[:, 2]]
area = np.linalg.norm(np.cross(B - A, C - A), axis=1) * .5
tl = FURL[tri].mean(1)
pw = area * np.where(tl > .02, 1 / np.clip(tl, .07, .6) ** 1.15, 0)
pick = RNG.choice(len(tri), TUFTS, p=pw / pw.sum())
u = RNG.random((TUFTS, 2))
u = np.where(u.sum(1, keepdims=True) > 1, 1 - u, u)
bar = np.c_[1 - u.sum(1), u]
mixv = lambda X: (X[tri[pick]] * bar.reshape(TUFTS, 3, *([1] * (X.ndim - 1)))).sum(1)
P, N, F, L, CC, GG = (mixv(x) for x in (pts, NR, FLOW, FURL, COL, GLOW))
N /= np.linalg.norm(N, axis=1, keepdims=True)
F = F - N * (F * N).sum(1, keepdims=True) + RNG.normal(size=F.shape) * .16
# пасма збираються в кошлаті жмути: сусіди відхиляються разом
F += .45 * np.stack([noise(P, 5, 10 + i) for i in range(3)], 1)
F -= N * (F * N).sum(1, keepdims=True)
F /= np.linalg.norm(F, axis=1, keepdims=True) + 1e-9
S_ = np.cross(N, F)
L = L * RNG.uniform(.7, 1.25, TUFTS) * (1 + .25 * noise(P, 4, 20))
W_ = np.clip(L * .115, .011, .042)
lift = .30
# світиться те пасмо, чий видимий кінець лежить на візерунку: так лінії чіткі
kd = KDTree(len(pts))
for i, p in enumerate(pts):
    kd.insert(p, i)
kd.balance()
GG = GLOW[[kd.find(p)[1] for p in P + F * (L * .62)[:, None]]]
v = []
for t_, wk, hk in ((0, 1, -.03), (.45, .85, lift * .75), (1, 0, lift * .9)):
    c = P + F * (L * t_ * (1 - .12 * t_))[:, None] + N * (L * hk)[:, None]
    if wk:
        v += [c - S_ * (W_ * wk)[:, None], c + N * (W_ * wk * .55)[:, None], c + S_ * (W_ * wk)[:, None]]
    else:
        v.append(c)
vv = np.stack(v, 1).reshape(-1, 3)
base = np.arange(TUFTS)[:, None] * 7
fq = np.concatenate([base + np.array(f) for f in ((0, 1, 4, 3), (1, 2, 5, 4))])
ft = np.concatenate([base + np.array(f) for f in ((3, 4, 6), (4, 5, 6))])
fur = bpy.data.meshes.new("Хутро")
fur.vertices.add(len(vv))
fur.vertices.foreach_set("co", vv.ravel())
fur.loops.add(fq.size + ft.size)
fur.loops.foreach_set("vertex_index", np.r_[fq.ravel(), ft.ravel()])
fur.polygons.add(len(fq) + len(ft))
fur.polygons.foreach_set("loop_start", np.r_[np.arange(len(fq)) * 4, fq.size + np.arange(len(ft)) * 3])
fur.update(calc_edges=True)
var = RNG.uniform(.72, 1.3, (TUFTS, 1))
tone = np.stack([CC * .30] * 3 + [CC * .85] * 3 + [CC * 1.25 + (TIP * .10) * (CC.sum(1, keepdims=True) / LIGHT.sum())], 1) * var[:, None]
gl = np.stack([GG * .6] * 3 + [GG] * 4, 1)
tone *= 1 - .8 * np.repeat(GG.max(1), 7).reshape(TUFTS, 7, 1)
attr(fur, "col", np.clip(tone, 0, 1).reshape(-1, 3))
attr(fur, "glow", gl.reshape(-1, 3))
add("Хутро", fur, mat("хутро", .62, .85, sheen=.25, spec=.35))


# ---------------------------------------------------------------- тверді частини
def poly(name, verts, faces, material, smooth=False, bevel=0.0):
    m = bpy.data.meshes.new(name)
    m.from_pydata([tuple(x) for x in verts], [], faces)
    m.update()
    o = add(name, m, material)
    if not smooth:
        m.polygons.foreach_set("use_smooth", np.zeros(len(m.polygons), bool))
    if bevel and not LOW:
        b = o.modifiers.new("b", "BEVEL")
        b.width, b.segments = bevel, 2
    return o


def ball(name, m, r, material, nu=28, nv=16):
    if LOW:
        nu, nv = (14, 4) if max(r) > 1 else (8, 5) if max(r) > .12 else (6, 4)
    vs = [m @ V((r[0] * math.cos(a) * math.cos(e), r[1] * math.sin(a) * math.cos(e), r[2] * math.sin(e)))
          for e in (-math.pi / 2 + math.pi * j / nv for j in range(nv + 1)) for a in (2 * math.pi * i / nu for i in range(nu))]
    return poly(name, vs, [(j * nu + i, j * nu + (i + 1) % nu, (j + 1) * nu + (i + 1) % nu, (j + 1) * nu + i) for j in range(nv) for i in range(nu)], material, True)


def horn(name, path, r, material, n=10, flat=.75):
    """Вигнутий конус за шляхом: кігті, ікла."""
    path = [V(p) for p in path]
    if LOW:
        n = 4 if len(path) > 4 else 3
        path = path[::2] + ([] if len(path) % 2 else path[-1:])
    vs, up = [], None
    for i, p in enumerate(path[:-1]):
        t = (path[i + 1] - path[max(0, i - 1)]).normalized()
        a = t.cross(V((0, 0, 1)) if abs(t.z) < .9 else V((1, 0, 0))).normalized()
        if up is not None:
            a = (up - t * up.dot(t)).normalized()
        up = a
        b = t.cross(a)
        k = r * (1 - (i / (len(path) - 1)) ** 1.4)
        vs += [p + (a * math.cos(x) * flat + b * math.sin(x)) * k for x in (2 * math.pi * j / n for j in range(n))]
    vs.append(path[-1])
    m = len(path) - 1
    fs = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(m - 1) for j in range(n)]
    fs += [((m - 1) * n + j, (m - 1) * n + (j + 1) % n, m * n) for j in range(n)] + [tuple(range(n))[::-1]]
    return poly(name, vs, fs, material, True)


def crystal(name, at, d, h, r, material, n=6, twist=0.0):
    d = V(d).normalized()
    a = d.orthogonal().normalized()
    b = d.cross(a)
    ring = lambda z, k: [V(at) + d * z + (a * math.cos(x) + b * math.sin(x)) * k for x in (twist + 2 * math.pi * j / n for j in range(n))]
    vs = ring(-.12 * h, r * .75) + ring(h * .62, r) + [V(at) + d * h + a * r * .15]
    fs = [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(n)] + [(n + j, n + (j + 1) % n, 2 * n) for j in range(n)]
    return poly(name, vs, fs, material, bevel=r * .07)


GEM = {k: mat("кристал " + k, .12, e, c, coat=.6) for k, c, e in (("блакитний", CYAN, .55), ("рожевий", PINK, .6), ("салатовий", LIME, .45), ("фіолетовий", VIOLET, .7))}
CLAW = mat("кіготь", .18, .75, lin(0x58E6F4), coat=.5)
PAD = mat("подушечка", .55, 0, lin(0x3A2348), bump=.3)
for i, (fr, u0, y0, k) in enumerate(CLAWS):
    horn(f"Кіготь_{i}", [fr @ V((u0 * (1 + .25 * t), y0 - .44 * t, .10 + .10 * math.sin(t * 2.6) - .24 * t * t)) for t in (0, .2, .4, .6, .8, 1)], .085 * k, CLAW)
for i, (fr, c, r) in enumerate(PADS):
    ball(f"Подушечка_{i}", fr @ Matrix.Translation(c), r, PAD)

# морда: ніс, очі, зуби, язик
NOSE = mat("ніс", .28, 0, lin(0x0B0A12), coat=.5, bump=.15)
ball("Ніс", HM @ Matrix.Translation((0, -1.74, .02)), (.25, .16, .17), NOSE)
ball("Ніс_низ", HM @ Matrix.Translation((0, -1.74, -.14)), (.09, .10, .13), NOSE)
DARKEYE = mat("ніздря", .6, 0, lin(0x020204))
for s in (-1, 1):
    ball(f"Ніздря{s}", HM @ Matrix.Translation((.115 * s, -1.845, -.01)) @ Matrix.Rotation(.5 * s, 4, "Y"), (.06, .05, .035), DARKEYE)
    ball(f"Око{s}", HM @ Matrix.Translation((.46 * s, -.895, .165)) @ Matrix.Rotation(-.36 * s, 4, "Y"), (.155, .11, .088), mat("око", .08, 1.5, CYAN, coat=1))
    ball(f"Зіниця{s}", HM @ Matrix.Translation((.45 * s, -.992, .165)), (.026, .018, .066), DARKEYE)
TOOTH = mat("зуб", .25, .05, lin(0xE8E4CF), coat=.4)
for s in (-1, 1):
    if not SIT:
        horn(f"Ікло_в{s}", [HM @ V((.25 * s, -1.42 - .02 * t, -.50 - .40 * t)) for t in (0, .3, .6, 1)], .085, TOOTH, flat=1)
        horn(f"Ікло_н{s}", [JM @ V((.21 * s, -1.34 - .02 * t, -.56 + .34 * t)) for t in (0, .3, .6, 1)], .075, TOOTH, flat=1)
        for j in range(4):
            horn(f"Зуб_в{s}{j}", [HM @ V(((.29 + .02 * j) * s, -1.22 + .17 * j, -.46 - .17 * t)) for t in (0, .4, 1)], .06, TOOTH, flat=1)
            horn(f"Зуб_н{s}{j}", [JM @ V(((.23 + .03 * j) * s, -1.14 + .17 * j, -.56 + .17 * t)) for t in (0, .4, 1)], .055, TOOTH, flat=1)
        for j in range(3):
            horn(f"Різець_в{s}{j}", [HM @ V(((.04 + .065 * j) * s, -1.56 + .03 * j, -.46 - .13 * t)) for t in (0, .4, 1)], .04, TOOTH, flat=1)
    else:
        horn(f"Ікло_н{s}", [HM @ V((.27 * s, -1.53 - .05 * t, -.60 + .20 * t)) for t in (0, .3, .6, 1)], .06, TOOTH, flat=1)
if not SIT:
    ball("Язик", JM @ Matrix.Translation((0, -.92, -.54)) @ Matrix.Rotation(-.08, 4, "X"), (.18, .46, .07), mat("язик", .35, .1, lin(0xB03A78), coat=.4))

# серце: ограновані кристали в ніші, навколо намистини
HM_ = mat("серце", .1, .62, PINK, coat=1)
for i, (x, z, h, r) in enumerate(((0, .05, .62, .34), (-.33, -.10, .44, .24), (.33, -.12, .46, .24), (-.20, .34, .40, .20), (.22, .36, .38, .19), (0, -.40, .42, .22), (-.45, .22, .28, .13), (.46, .20, .28, .13))):
    crystal(f"Серце_{i}", HEART + V((x * .95, .28, z * .95)), (x * .55, -1, z * .55), h + .16, r, HM_, twist=i * .7)
# кристали й гриби на плечах: ставимо на поверхню променем
bpy.context.view_layer.update()
tree = BVHTree.FromPolygons(pts.tolist(), quads.tolist())
CAPM = mat("шапка гриба", .4, .9, lin(0x40D8E8), coat=.4)
STEM = mat("ніжка гриба", .6, .25, lin(0xBFE8D8))


def on(o_, d_):
    h = tree.ray_cast(V(o_), V(d_).normalized())
    if h[0] is None:
        return None
    nn = h[1] if h[1].dot(V(d_)) < 0 else -h[1]
    return h[0], nn


def mushroom(i, p, nn, k):
    nu = 6 if LOW else 14
    rings = ((.16, .19), (.14, .29), (.02, .345)) if LOW else ((.02, .20), (.15, .19), (.17, .22), (.13, .30), (.05, .345))
    last = len(rings) - 1
    d = (nn * .5 + V((0, 0, 1))).normalized()
    q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    m = Matrix.Translation(p) @ q
    ball(f"Гриб_н{i}", m @ Matrix.Translation((0, 0, .10 * k)), (.035 * k, .035 * k, .16 * k), STEM, 12, 8)
    vs = [m @ V((math.cos(a) * r * k, math.sin(a) * r * k, z * k)) for r, z in rings for a in (math.tau * j / nu for j in range(nu))]
    poly(f"Гриб_ш{i}", vs, [(a * nu + j, a * nu + (j + 1) % nu, (a + 1) * nu + (j + 1) % nu, (a + 1) * nu + j) for a in range(last) for j in range(nu)] + [tuple(range(nu - 1, -1, -1)), tuple(range(last * nu, last * nu + nu))], CAPM, True)


for i in range(6):
    a = i / 6 * math.tau + math.tau / 12
    hit = on((HEART.x + math.cos(a) * .95, -6, HEART.z + math.sin(a) * 1.02), (0, 1, 0))
    if hit and i != 1:  # верхня ховалась би під підборіддям
        ball(f"Намистина_{i}", Matrix.Translation(hit[0] + hit[1] * .10), (.12, .12, .12), GEM["блакитний" if i % 2 else "салатовий"])
cz = J["chest"][2]
for s in (-1, 1):
    for i, (dx, dy, h, r, c) in enumerate(((1.35, .55, 1.25, .20, "блакитний"), (1.72, .62, .85, .15, "фіолетовий"), (1.10, .85, .80, .14, "рожевий"), (1.60, .95, .55, .11, "салатовий"))):
        hit = on((dx * s, dy, cz + 4), (0, 0, -1))
        if hit:
            crystal(f"Кристал_{s}{i}", hit[0], hit[1] + V((.25 * s, .45, .5)), h, r, GEM[c], twist=i)
r = np.random.default_rng(11)
for i in range(16):
    s = -1 if i % 2 else 1
    hit = on((s * r.uniform(.5, 1.8), r.uniform(.2, 1.3), cz + 4), (0, 0, -1))
    if hit and hit[1].z > .35 and (hit[0] - V(J["head"])).length > 1.45:
        mushroom(i, hit[0], hit[1], r.uniform(.8, 1.7))

# ---------------------------------------------------------------- кам'яне коло
if SIT:
    ROCK = mat("камінь", .9, 0, lin(0x45555C), bump=.9)
    ROCK2 = mat("камінь темний", .92, 0, lin(0x2B363D), bump=.9)
    MOS = mat("мох", .95, 0, MOSS * .9, sheen=.5, bump=1.0)
    RUNE = mat("руна", .4, 1.0, CYAN)
    r = np.random.default_rng(3)

    def ring(name, n_, r0, r1, z0, z1, m_, jit):
        for i in range(n_):
            a0, a1 = (i + .025) / n_ * math.tau, (i + .975) / n_ * math.tau
            R1, zt = r1 + r.uniform(-jit, jit), z1 + r.uniform(-jit, jit) * .5
            vs = []
            for z, k in ((z0, 1.03), (zt, 1.0)):
                for rr in (r0, R1 * k):
                    for a in (a0, (a0 + a1) / 2, a1):
                        vs.append(V((math.cos(a) * rr, math.sin(a) * rr, z + r.uniform(-.02, .02))))
            f = [(0, 1, 4, 3), (1, 2, 5, 4), (6, 9, 10, 7), (7, 10, 11, 8), (3, 4, 10, 9), (4, 5, 11, 10), (1, 0, 6, 7), (2, 1, 7, 8), (0, 3, 9, 6), (5, 2, 8, 11)]
            poly(f"{name}_{i}", vs, f, m_, bevel=.05)

    ring("Плита_низ", 12, 1.6, 3.0, 0, .62, ROCK2, .07)
    ring("Плита_верх", 10, 1.2, 2.78, .60, 1.12, ROCK, .08)
    ball("Мохова_подушка", Matrix.Translation((0, 0, 1.02)), (2.35, 2.35, .20), MOS, 48, 10)
    # руни на бічних гранях
    for i in range(12):
        a = (i + .5) / 12 * math.tau
        c, t_, o_ = V((math.cos(a) * 3.07, math.sin(a) * 3.07, .33)), V((-math.sin(a), math.cos(a), 0)), V((math.cos(a), math.sin(a), 0))
        for j, (x0, z0_, x1, z1_) in enumerate((((-.14, -.16, 0, .17), (0, .17, .14, -.16), (-.07, 0, .07, 0)), ((-.12, .16, .12, .0), (.12, .0, -.12, -.16)), ((0, -.17, 0, .17), (0, .17, .13, .05), (0, .02, -.13, -.1)))[i % 3]):
            p0, p1 = c + t_ * x0 + V((0, 0, z0_)), c + t_ * x1 + V((0, 0, z1_))
            d = (p1 - p0).normalized()
            q = d.cross(o_) * .022
            poly(f"Руна_{i}{j}", [p0 - q - o_ * .1, p0 + q - o_ * .1, p1 + q - o_ * .1, p1 - q - o_ * .1, p0 - q + o_ * .012, p0 + q + o_ * .012, p1 + q + o_ * .012, p1 - q + o_ * .012],
                 [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], RUNE)
    for i in range(8):
        a = (i + .5) / 8 * math.tau + .12
        c = V((math.cos(a) * 2.95, math.sin(a) * 2.95, .05))
        col_ = list(GEM)[i % 4]
        for j, (da, h, rr) in enumerate(((0, 1.05, .17), (.12, .66, .12), (-.13, .52, .10))):
            p = V((math.cos(a + da) * 3.08, math.sin(a + da) * 3.08, .0))
            crystal(f"Друза_{i}{j}", p, V((math.cos(a + da * 3) * .55, math.sin(a + da * 3) * .55, 1)), h, rr, GEM[col_], twist=j)
    for i in range(14):
        a = r.uniform(0, math.tau)
        if abs((a - 4.71 + math.pi) % math.tau - math.pi) > .75:
            mushroom(100 + i, V((math.cos(a) * 2.45, math.sin(a) * 2.45, 1.12)), V((math.cos(a), math.sin(a), 1)), r.uniform(.8, 1.8))
print("ВЕДМІДЬ", POSE, "вершин тіла", len(pts), "пасом", TUFTS)
