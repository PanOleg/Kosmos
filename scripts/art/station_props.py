"""Клумби оранжереї Станції для build_props.py (виконується в його просторі імен)."""


def concrete(seed, rim):
    """Бетонне кільце з бірюзовою світною смужкою й землею всередині; rim — відстань до краю клумби."""
    def f(p, n):
        c = ramp(0.5 + 0.45 * fbm(p * 3, 4, seed) + 0.2 * noise(p * 26, seed), 0x4A5058, 0x7C848C, 0xA8B0B4)
        c = c * (1 - 0.5 * cracks(p * 0.9, seed))[:, None]
        c = mix(c, ramp(0.5 + 0.6 * fbm(p * 8, 3, seed + 2), 0x2A4A28, 0x5A8A3C), 0.7 * step(0.15, 0.5, fbm(p * 2, 3, seed + 5)) * step(0.5, 0.0, p[:, 2]))
        c = mix(c, ramp(0.5 + 0.6 * fbm(p * 9, 3, 4), 0x1C120C, 0x4A3220, 0x6E5034), step(0.12, 0.17, rim(p)) * step(0.4, 0.7, n[:, 2]))
        return mix(c, lin(0x49D8E8), led(p))
    return f


def led(p):
    return (1 - step(0.018, 0.03, np.abs(p[:, 2] - 0.40))) * 1.0


FLOWERS = (0xFF7AA8, 0xFFD060, 0xF4F0FF, 0xB48CFF)
LEAF = ((0x0C2A14, 0x2A6A2C, 0x5CA63C, 0xB4DC70), (0x0A2A22, 0x1E6A50, 0x46A878, 0xA8E8B8), (0x1E2A0C, 0x547A20, 0x94B83C, 0xE0E88C))


def foliage(blobs, seed, pal, n, n_leaf, size):
    """Густий кущ: темна основа з тисяч листків і окремі листки по краю."""
    def tone(p, k):
        return ramp(0.1 + 0.42 * (p[:, 2] - 0.5) + 0.25 * fbm(p * 2, 2, seed) + 0.55 * (k - 0.3), *pal)
    p, nr = piece([ball(c, (r, r, r * 0.8), 4, 0.35, seed + i) for i, (c, r) in enumerate(blobs)], 0.035, n, lambda p, n: tone(p, 0.1), lambda p, n: 0.09 * fbm(p * 4, 3, seed),
                  high_cards=lambda p, n: leaves(p, n, 15000, size * 0.55, tone, seed + 1, aspect=0.5, lift=0.6, droop=0.2))
    cards(leaves(p, nr, n_leaf, size, tone, seed + 3, aspect=0.45, lift=0.8, droop=0.15, pick=np.clip(nr[:, 2] + 0.5, 0.02, 2)))
    return p, nr


def blades(c, count, L, pal, seed, width=0.1):
    """Довгі вигнуті листки папороті чи агави з однієї точки."""
    g = np.random.default_rng(seed)
    V, C, N = [], [], []
    for k in range(count):
        a = k / count * TAU + g.uniform(-0.25, 0.25)
        d, s = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        l, up = L * g.uniform(0.75, 1.15), g.uniform(0.7, 1.15)
        t = np.linspace(0, 1, 5)
        q = [c + d * l * x * 0.85 + np.array([0, 0, l * (up * x - 0.95 * x * x)]) for x in t]
        w = width * np.array([0.5, 1, 0.95, 0.6, 0.0])
        for i in range(4):
            V.append([q[i] - s * w[i], q[i + 1] - s * w[i + 1], q[i + 1] + s * w[i + 1], q[i] + s * w[i]])
            V[-1] = [V[-1][0], V[-1][1], V[-1][2], V[-1][3]]
            c0, c1 = ramp(t[i : i + 2] * 0.8 + 0.15 + 0.1 * g.random(), *pal)
            C.append([c0, c1, c1, c0])
            N.append([d * 0.25 + (0, 0, 1)] * 4)
    V, C, N = np.array(V), np.clip(np.array(C), 0, 1), np.array(N)
    fn = np.cross(V[:, 2] - V[:, 0], V[:, 3] - V[:, 1])
    flip = (fn * N[:, 0]).sum(1) < 0
    V[flip], C[flip] = V[flip][:, [3, 2, 1, 0]], C[flip][:, [3, 2, 1, 0]]
    cards((V, C, N))


def blooms(p, nr, count, r, color, seed):
    """Квіти: п'ять пелюсток довкола нормалі."""
    g = np.random.default_rng(seed)
    w = np.clip(nr[:, 2], 0.01, 1)
    V, C, N = [], [], []
    for i in g.choice(len(p), count, p=w / w.sum()):
        n = nr[i] * 0.5 + (0, 0, 0.5)
        n /= np.linalg.norm(n)
        s = np.cross(n, (1, 0.3, 0.1))
        s /= np.linalg.norm(s)
        t = np.cross(n, s)
        o = p[i] + nr[i] * 0.07
        for k in range(5):
            a = k / 5 * TAU
            d, e = s * math.cos(a) + t * math.sin(a), t * math.cos(a) - s * math.sin(a)
            V.append([o, o + d * r * 0.6 - e * r * 0.36, o + d * r + n * r * 0.25, o + d * r * 0.6 + e * r * 0.36])
            C.append([lin(0xFFE890), lin(color), np.minimum(lin(color) * 1.2, 1), lin(color)])
            N.append([n] * 4)
    cards((np.array(V), np.array(C), np.array(N)))


ring = lambda p: 1.0 - np.hypot(p[:, 0], p[:, 1])
for name, seed, pal, kind in (("PlanterA", 3, LEAF[0], 0), ("PlanterB", 17, LEAF[1], 1), ("PlanterC", 29, LEAF[2], 2)):
    g = np.random.default_rng(seed)
    item(name, 1.0)
    piece([lathe([(0.97, -0.05), (0.97, 0.1), (1.0, 0.12), (1.0, 0.36), (0.97, 0.38), (0.97, 0.42), (1.0, 0.44), (1.0, 0.6), (0.97, 0.64), (0.88, 0.64), (0.85, 0.56), (0.3, 0.6), (0.02, 0.62)], seg=96)],
          0.02, 420, concrete(seed, ring), lambda p, n: 0.012 * fbm(p * 5, 4, seed), lambda p, n: lin(0x49D8E8) * led(p)[:, None] * 0.6)
    blobs = []
    for k in range(5 if kind else 6):
        a = k / (5 if kind else 6) * TAU + g.uniform(-0.3, 0.3)
        blobs.append((np.array([math.cos(a) * 0.52, math.sin(a) * 0.52, g.uniform(0.72, 0.85)]), g.uniform(0.27, 0.36)))
    if kind != 1:
        blobs.append((np.array([0.05, 0, 1.02]), 0.42))
    p, n = foliage(blobs, seed, pal, 420, 330, 0.2)
    if kind == 1:  # велика агава посередині
        blades(np.array([0, 0, 0.8]), 22, 0.95, (0x0E3A30, 0x2E8A68, 0x8CD8A0, 0xD8F4C0), seed, 0.085)
        blooms(p, n, 10, 0.1, FLOWERS[0], seed)
    elif kind == 0:
        blades(np.array([0.1, 0.1, 1.2]), 14, 0.55, LEAF[2], seed, 0.06)
        blooms(p, n, 14, 0.095, FLOWERS[1], seed)
    else:
        blooms(p, n, 16, 0.1, FLOWERS[3], seed)
        blooms(p, n, 8, 0.09, FLOWERS[2], seed + 1)

item("PlanterBox", 0.9)
boxrim = lambda p: np.minimum(2.0 - np.abs(p[:, 0]), 0.5 - np.abs(p[:, 1]))
me = []
for x0, x1, y0, y1, z0, z1 in ((-2, 2, -0.5, 0.5, -0.05, 0.36), (-1.97, 1.97, -0.47, 0.47, 0.3, 0.46), (-2, 2, -0.5, -0.4, 0.42, 0.62), (-2, 2, 0.4, 0.5, 0.42, 0.62), (-2, -1.9, -0.5, 0.5, 0.42, 0.62), (1.9, 2, -0.5, 0.5, 0.42, 0.62), (-1.95, 1.95, -0.45, 0.45, 0.4, 0.55)):
    v = [(x, y, z) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    me.append(mesh_obj(v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]))
piece(me, 0.022, 300, concrete(41, boxrim), lambda p, n: 0.012 * fbm(p * 5, 4, 41), lambda p, n: lin(0x49D8E8) * led(p)[:, None] * 0.6)
g = np.random.default_rng(6)
p, n = foliage([(np.array([x, g.uniform(-0.06, 0.06), 0.68]), g.uniform(0.27, 0.34)) for x in np.linspace(-1.62, 1.62, 8)], 44, LEAF[0], 420, 260, 0.17)
blooms(p, n, 10, 0.085, FLOWERS[0], 1)
blooms(p, n, 8, 0.085, FLOWERS[1], 2)
blooms(p, n, 8, 0.085, FLOWERS[2], 3)
