"""Предмети Пустелі для build_props.py (виконується в його просторі імен)."""

SANDY = (0xB88450, 0xE0B478, 0xF4D8A4)


def strata(seed, sand=0.5):
    """Піщаник: шари різного тону, тріщини, засохла поволока, пісок на полицях."""
    def f(p, n):
        z = p[:, 2] + 0.10 * fbm(p * 1.1, 3, seed)
        t = 0.5 + 0.32 * noise(np.stack([z * 0 + seed, z * 0, z * 3.1], 1), seed) + 0.22 * noise(np.stack([z * 0, z * 0 + seed, z * 9], 1), seed + 1) + 0.28 * fbm(p * 3, 4, seed + 2)
        c = ramp(t, 0x5A3020, 0x9A5A38, 0xC88450, 0xE8B078)
        c = c * (1 - 0.6 * cracks(p * (1.1, 1.1, 0.7), seed))[:, None]
        k = step(0.45, 0.8, n[:, 2] + 0.35 * fbm(p * 2.4, 3, seed + 7) + sand - 0.5) * 0.85
        low = step(0.35, 0.0, p[:, 2] + 0.15 * noise(p * 2, seed))
        return mix(c, ramp(0.55 + 0.5 * fbm(p * 6, 3, seed + 4), *SANDY), np.maximum(k, low * 0.7))
    return f


def ledges(seed, k=1.0):
    """М'якші шари вивітрюються глибше: на боках видно полиці."""
    def f(p, n):
        z = p[:, 2] + 0.10 * fbm(p * 1.1, 3, seed)
        side = 1 - step(0.5, 0.85, np.abs(n[:, 2]))
        lay = np.tanh(3 * noise(np.stack([z * 0 + seed, z * 0, z * 3.1], 1), seed))
        return k * (0.06 * lay * side + 0.05 * fbm(p * 2.4, 5, seed + 3) - 0.05 * cracks(p * (1.1, 1.1, 0.7), seed))
    return f


for name, seed in (("RockA", 5), ("RockB", 14)):
    item(name, 0.9)
    piece([crag((0, 0, 0.95), (0.95, 0.88, 1.45), seed, 14), crag((0.5, -0.4, 0.5), (0.62, 0.6, 0.85), seed + 1, 12), crag((-0.5, 0.42, 0.35), (0.6, 0.55, 0.6), seed + 2, 12), crag((-0.3, -0.7, 0.1), (0.4, 0.34, 0.34), seed + 3, 12)],
          0.028, 560, strata(seed), ledges(seed), smooth=1)

item("Ridge", 0.75)
g = np.random.default_rng(21)
sh = []
for k in range(7):
    u = (k / 6 - 0.5) * 6.7
    h = 1.2 + 0.42 * math.sin(k * 1.9 + 0.6)
    sh.append(crag((u, g.uniform(-0.06, 0.06), h * 0.72), (0.92, 0.66, h), 60 + k, 13, 5))
for k in range(8):
    sh.append(crag((g.uniform(-3.5, 3.5), 0.5 if k % 2 else -0.5, 0.2), (0.45, 0.32, g.uniform(0.35, 0.75)), 80 + k, 12, 4))
piece(sh, 0.045, 1600, strata(30), ledges(30, 1.3), smooth=1)

item("Pebble", 0.7)
piece([crag((0, 0, 0.05), (0.5, 0.42, 0.3), 5, 12, 4)], 0.03, 34, strata(5, 0.2), ledges(5, 0.3))

# ---------- Пальми: вигнутий кільчастий стовбур, вигнуте листя з окремих листочків ----------
def palm(name, seed, h, lean, fronds):
    g = np.random.default_rng(seed)
    item(name, 1.0)
    path = [(0, 0, -0.1), (lean * 0.15, 0.02, h * 0.35), (lean * 0.5, 0, h * 0.7), (lean, 0, h)]
    def trunk(p, n):
        ring = 0.5 + 0.5 * np.sin(p[:, 2] * 34 + 1.2 * noise(p * 5, seed))
        return ramp(0.25 + 0.5 * ring + 0.3 * fbm(p * (14, 14, 3), 3, seed), 0x4A3018, 0x8A6238, 0xC8A068)
    piece([tube(path, [0.2, 0.125, 0.105, 0.12], 14), ball((lean, 0, h), (0.17, 0.17, 0.2), 3)], 0.016, 170, trunk, lambda p, n: 0.02 * np.sin(p[:, 2] * 34 + 1.2 * noise(p * 5, seed)), smooth=1)
    top = np.array([lean, 0, h + 0.08])
    piece([ball(top + (math.cos(a) * 0.17, math.sin(a) * 0.17, -0.14), 0.085, 3) for a in (0.4, 1.7, 3.0, 4.4)], 0.016, 60, lambda p, n: ramp(0.5 + 0.5 * n[:, 2], 0x3A2412, 0x8A5A2C), None, floor=-9)
    V, C, N = [], [], []
    for k in range(fronds):
        a = k / fronds * TAU + g.uniform(-0.16, 0.16)
        up = 0.55 if k % 2 else 0.2
        L = g.uniform(1.15, 1.4)
        d, s = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        at = lambda t: top + d * L * t + np.array([0, 0, up * 1.5 * t - (up * 1.5 + 0.62) * t * t]) * L * 0.8
        tone = ramp(np.array([0.2 + 0.4 * g.random()]), 0x2E5A20, 0x5E9A34, 0x9AC050)[0]
        M = 10
        for j in range(M):  # жилка й пари листочків, що звисають
            t0, t1 = j / M, (j + 1) / M
            p0, p1 = at(t0), at(t1)
            w = 0.018
            V.append([p0 - s * w, p1 - s * w * 0.6, p1 + s * w * 0.6, p0 + s * w])
            C.append([tone * 1.3 + 0.05] * 4)
            N.append([(0, 0, 1)] * 4)
            if j == 0:
                continue
            ll = 0.42 * math.sin(math.pi * (0.12 + 0.82 * t0)) ** 0.7
            f = (p1 - p0) / np.linalg.norm(p1 - p0)
            for sd in (-1, 1):
                e = p0 + f * ll * 0.55 + s * sd * ll * 0.85 - (0, 0, ll * 0.42)
                m = (p0 + e) / 2 + (0, 0, 0.03)
                q = [p0 - f * 0.012, m - f * 0.045, e, m + f * 0.05]
                V.append(q if sd < 0 else [q[0], q[3], q[2], q[1]])
                c = tone * g.uniform(0.8, 1.2)
                C.append([c * 0.75, c, c * 1.35 + (0.05, 0.04, 0), c])
                N.append([s * sd * 0.35 + (0, 0, 1)] * 4)
    V, C, N = np.array(V), np.clip(np.array(C), 0, 1), np.array(N, float)
    fn = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0])
    flip = (fn * N[:, 0]).sum(1) < 0
    V[flip], C[flip] = V[flip][:, [0, 3, 2, 1]], C[flip][:, [0, 3, 2, 1]]
    cards((V, C, N))


palm("TreeA", 2, 2.5, 0.34, 11)
palm("TreeB", 6, 2.05, 0.5, 10)

def sand_color(seed):
    return lambda p, n: ramp(0.45 + 0.25 * n[:, 2] + 0.4 * fbm(p * 1.4, 4, seed) + 0.12 * noise(p * 24, seed), 0xB88450, 0xDCAE70, 0xF0CE96)

# ---------- Острівець оази (r = 1): пісок, трава, камінці ----------
item("Mound", 0.6)
def turf(p, n):
    r = np.hypot(p[:, 0], p[:, 1]) + 0.18 * fbm(p * 3, 3, 4)
    return mix(sand_color(3)(p, n), ramp(0.5 + 0.6 * fbm(p * 9, 3, 6), 0x3A5A24, 0x6A8A38, 0xA0B458), 1 - step(0.62, 0.82, r))
p, n = piece([lathe([(1.12, -0.12), (1.06, 0.02), (0.82, 0.15), (0.4, 0.22), (0.02, 0.24)], seg=48, wob=lambda a, z: 0.05 * math.sin(a * 3 + 1) + 0.04 * math.sin(a * 5))], 0.035, 110, turf, lambda p, n: 0.05 * fbm(p * 2.6, 3, 2), floor=-0.02)
r = np.hypot(p[:, 0], p[:, 1])
cards(leaves(p, np.tile((0, 0, 1.0), (len(p), 1)), 90, 0.2, lambda p, k: ramp(k, 0x4A6E28, 0x7FA03C, 0xC0CC68), 5, aspect=0.22, lift=2.2, pick=np.where(r < 0.75, 1.0, 0.02)))

# ---------- Мішки з піском: відрізок 2,1 × 0,5 × 0,7 ----------
item("Wall", 1.0)
g = np.random.default_rng(8)
bags = []
for layer, (cnt, off) in enumerate(((4, 0.0), (4, 0.5), (4, 0.0))):
    for k in range(cnt + (1 if off else 0)):
        u = (k + 0.5 - off) / cnt * 2.1 - 1.05
        if off and k in (0, cnt):
            u *= 0.93
        v, f = sphere(4)
        v = np.sign(v) * np.abs(v) ** 0.72  # подушка з заокругленими кутами
        sz = np.array([0.30 * (0.62 if off and k in (0, cnt) else 1), 0.27 - 0.02 * layer, 0.135])
        R = rot(g.uniform(-0.06, 0.06), g.uniform(-0.05, 0.05), g.uniform(-0.12, 0.12))
        v = v * (1 + 0.05 * fbm(v * 1.8 + layer * 9 + k * 5, 3, 1))[:, None] * sz
        bags.append(mesh_obj(v @ R.T + (u, g.uniform(-0.025, 0.025), 0.12 + layer * 0.225), f))
def burlap(p, n):
    k = np.floor(p[:, 2] / 0.225) * 7.7 + np.floor(p[:, 0] / 0.52 + (np.floor(p[:, 2] / 0.225) % 2) * 0.5)
    tone = noise(np.stack([k * 1.37, k * 0.71, k * 0], 1), 3)
    weave = 0.5 * np.sin(p[:, 0] * 150) * np.sin((p[:, 2] + p[:, 1]) * 150)
    return ramp(0.5 + 0.28 * tone + 0.25 * fbm(p * 5, 4, 3) + 0.14 * weave + 0.15 * n[:, 2], 0x6E5230, 0xA88654, 0xD4B682, 0xECD8AC)
piece(bags, 0.016, 430, burlap, lambda p, n: 0.012 * fbm(p * 12, 3, 5))

# ---------- Дюна на обрії ----------
item("Dune", 0.16)
piece([ball((0, 0, -0.35), (4.6, 2.8, 2.2), 5, 0.14, 3), ball((2.6, 0.8, -0.5), (3.0, 2.2, 1.8), 5, 0.14, 6)], 0.12, 190, sand_color(7),
      lambda p, n: 0.12 * fbm(p * 0.9, 4, 7) + 0.05 * np.sin(p[:, 0] * 5 + 3 * fbm(p * 0.5, 2, 3)), floor=-0.2)

# ---------- Сухий кущик ----------
item("Fern")
v, c, n = [], [], []
for k in range(8):
    a = k / 8 * TAU + 0.4 * math.sin(k * 3)
    d, s = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
    L = 0.2 + 0.06 * (k % 3)
    v.append([d * 0.02, d * L * 0.5 - s * 0.025 + (0, 0, 0.14), d * L + (0, 0, 0.24 + 0.04 * (k % 2)), d * L * 0.5 + s * 0.025 + (0, 0, 0.14)])
    c.append([lin(0x5A4A24), lin(0x8A8040), lin(0xC8B468), lin(0x7C7638)])
    n.append([d * 0.4 + (0, 0, 1)] * 4)
cards((np.array(v), np.array(c), np.array(n)))

# ---------- Бурова вежа: потерта фарба, іржа, пісок на настилі ----------
painted(dirt=lin(0x4A3420), spot=lin(0x7A3E1C), edge=lin(0xB4AEA0), top=lin(0xD8B07A), bare=0.56)
exec(compile((HERE / "rig_parts.py").read_text(encoding="utf-8"), "rig_parts.py", "exec"), globals())
