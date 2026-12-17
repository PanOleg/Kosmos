"""Предмети Чарівного лісу для build_props.py (виконується в його просторі імен)."""

G = np.random.default_rng(73)
BARK = (0x1E1620, 0x3A2A34, 0x5E4650)
MOSS = (0x14382A, 0x2A6A44, 0x58A050)


def bark(p, n, seed=0, moss=0.38):
    """Кора: темні борозни, світлі гребені, мох на верхніх схилах."""
    k = fbm(p * (6, 6, 1.6), 4, seed)
    c = ramp(0.5 + 0.55 * k, *BARK)
    m = step(0.1, 0.45, n[:, 2] + 0.5 * fbm(p * 2.3, 3, seed + 9) + moss - 0.5)
    return mix(c, ramp(0.5 + 0.5 * fbm(p * 9, 3, seed + 3), *MOSS), m)


def bark_disp(seed, k=0.05):
    return lambda p, n: k * fbm(p * (7, 7, 1.5), 4, seed) + 0.4 * k * fbm(p * 13, 2, seed + 1)


def veins(color, z0, z1, seed, wide=13):
    """Світні жилки в борознах кори."""
    def f(p, n):
        v = np.clip(1 - np.abs(noise(p * (2.6, 2.6, 0.9), seed) + 0.25 * noise(p * 6, seed + 2)) * wide, 0, 1)
        v = v * step(z0, z0 + 0.25, p[:, 2]) * (1 - step(z1 - 0.4, z1, p[:, 2]))
        return lin(color) * v[:, None]
    return f


def tree(name, seed, leaf, vein, h, spread, crowns, tr, n_trunk, n_crown, n_leaf, lamps):
    g = np.random.default_rng(seed)
    it = item(name, 0.8)
    lean = np.array([g.uniform(-0.2, 0.2), g.uniform(-0.2, 0.2)]) * h * 0.4
    mid = np.array([lean[0] * 0.2 - 0.08, lean[1] * 0.2 + 0.1, h * 0.45])
    top = np.array([lean[0], lean[1], h * 0.78])
    shapes = [tube([(0, 0, -0.15), (0.03, 0, h * 0.18), mid, top], [tr * 1.5, tr * 1.05, tr * 0.85, tr * 0.6], 14)]
    for k in range(6):  # корені розповзаються по землі
        a = k / 6 * TAU + g.uniform(-0.3, 0.3)
        d = np.array([math.cos(a), math.sin(a), 0])
        e = np.array([math.cos(a + g.uniform(-0.5, 0.5)), math.sin(a + g.uniform(-0.5, 0.5)), 0])
        r = spread * g.uniform(0.62, 0.8)
        shapes.append(tube([d * tr * 0.3 + (0, 0, h * 0.2), d * tr * 1.5 + (0, 0, 0.16), d * r * 0.6 + e * r * 0.15 + (0, 0, 0.1), e * r + (0, 0, -0.1)], [tr * 0.5, tr * 0.5, tr * 0.34, tr * 0.14], 9))
    blobs = []
    for k in range(crowns):
        a = k / crowns * TAU + g.uniform(-0.3, 0.3)
        far = spread * 0.72 * g.uniform(0.85, 1.1)
        c = np.array([lean[0] + math.cos(a) * far, lean[1] + math.sin(a) * far, h * g.uniform(0.8, 0.93)])
        r = spread * g.uniform(0.44, 0.56)
        blobs.append((c, r))
        shapes.append(tube([mid + (0, 0, 0.1), (mid + c) / 2 + (0, 0, -0.06), c + (0, 0, -0.05)], [tr * 0.55, tr * 0.4, tr * 0.22], 8))
    blobs.append((np.array([lean[0], lean[1], h * 1.02]), spread * 0.5))
    piece(shapes, 0.035, n_trunk, lambda p, n: bark(p, n, seed), bark_disp(seed), veins(vein, 0.25, h * 0.75, seed), smooth=2)
    crown = [ball(c, (r, r, r * 0.62), 4, 0.3, seed + i) for i, (c, r) in enumerate(blobs)]
    lo, hi = h * 0.62, h * 1.2

    def tone(p, k):
        t = step(lo, hi, p[:, 2]) * 0.75 + 0.2 * fbm(p * 1.6, 2, seed) + 0.3 * (k - 0.5)
        return ramp(t, *leaf)

    dense = lambda p, n: leaves(p, n, 26000, 0.15, tone, seed + 1, aspect=0.6, lift=0.5, droop=0.3)
    p, n = piece(crown, 0.05, n_crown, lambda p, n: tone(p, 0.15), lambda p, n: 0.10 * fbm(p * 3.2, 3, seed), high_cards=dense, floor=-9)
    cards(leaves(p + n * 0.03, n, n_leaf, 0.25, tone, seed + 4, aspect=0.6, lift=0.55, droop=0.35, pick=np.clip(1.15 - n[:, 2], 0.25, 2)))
    for i, cell in enumerate(lamps):  # ліхтарики-плоди під краєм крони
        pts = []
        for k in range(4):
            c, r = blobs[(k + i * 2) % crowns]
            a = g.uniform(0, TAU)
            pts.append(c + (math.cos(a) * r * 0.95, math.sin(a) * r * 0.95, -r * g.uniform(0.3, 0.55)))
        bulbs(pts, 0.1, cell, 1.5)


TEAL = (0x06262C, 0x0E5A5C, 0x1F9A88, 0x7CE0B0)
VIOLET = (0x1A0E34, 0x44268A, 0x7C4CC8, 0xD09CF0)
BLUE = (0x081E3C, 0x14508A, 0x2E8CC8, 0x9AE0F0)
tree("TreeA", 11, TEAL, 0x2FE0D0, 2.75, 1.5, 5, 0.34, 900, 620, 420, (1, 5))
tree("TreeB", 23, VIOLET, 0xE04CC0, 2.6, 1.5, 4, 0.36, 900, 560, 420, (2, 1))
tree("TreeC", 37, BLUE, 0x6CE060, 2.85, 1.5, 5, 0.32, 900, 620, 420, (3, 4))
tree("TreeS", 41, TEAL, 0xE0A040, 2.4, 0.95, 3, 0.2, 520, 360, 200, (5, 2))

# ---------- Узлісся: висока темна ялина ----------
item("Pine", 0.45)
H = 7.0
TIERS, RAYS = 5, 8
def skirt(seg):
    """Яруси гілок: зірчасті конуси, промені сусідніх ярусів не збігаються."""
    out = []
    for k in range(TIERS):
        z0, R = 0.75 + k * 1.15, 2.25 * (1 - k / (TIERS + 0.7))
        wob = lambda a, z, k=k: (0.2 * math.cos((a + k * 0.37) * RAYS) + 0.07 * math.sin(a * 4 + k * 2)) if z < 0.3 else 0
        out.append(lathe([(0.05, 0.35), (R, -0.3), (R * 0.97, -0.16), (R * 0.48, 0.7), (0.05, 1.9)], (0, 0, z0), seg, wob))
    return out
def pine_tone(*c):
    def f(p, k):
        r = np.hypot(p[:, 0], p[:, 1])
        return ramp(0.25 + 0.3 * r / (0.3 + 2.1 * (1 - p[:, 2] / H)).clip(0.3) + 0.5 * (k - 0.5) + 0.2 * noise(p * 2, 4), *c)
    return f
f_tone = pine_tone(0x04181A, 0x0E4A40, 0x23806A, 0x5CC090)
piece([tube([(0, 0, -0.1), (0, 0, 2.5)], [0.34, 0.2], 10)], 0.06, 40, lambda p, n: bark(p, n, 5), bark_disp(5))
p, n = piece(skirt(90), 0.06, 0, lambda p, n: f_tone(p, 0.1), lambda p, n: 0.08 * fbm(p * 3, 2, 8), floor=-9,
             high_cards=lambda p, n: leaves(p, n, 30000, 0.26, f_tone, 6, aspect=0.22, lift=0.25, droop=0.9), low_shapes=skirt(RAYS * 2))
cards(leaves(p, n, 70, 0.5, f_tone, 9, aspect=0.28, lift=0.2, droop=0.9, pick=np.clip(0.8 - np.abs(n[:, 2]), 0.02, 1)))

# ---------- Кущ узлісся ----------
item("Bush", 0.4)
b_tone = lambda p, k: ramp(0.15 + 0.5 * p[:, 2] + 0.5 * (k - 0.5), 0x06241E, 0x145444, 0x2E8A62, 0x78C888)
p, n = piece([ball((math.cos(a) * 0.5, math.sin(a) * 0.5, 0.25), (0.65, 0.65, 0.55), 4, 0.3, i) for i, a in enumerate((0, 2.1, 4.2))], 0.04, 190,
             lambda p, n: b_tone(p, 0.1), lambda p, n: 0.07 * fbm(p * 4, 3, 3), high_cards=lambda p, n: leaves(p, n, 9000, 0.13, b_tone, 2, lift=0.5))
cards(leaves(p, n, 90, 0.28, b_tone, 5, aspect=0.6, lift=0.6, pick=np.clip(n[:, 2] + 0.3, 0.02, 2)))

# ---------- Брили з мохом і кристалами (r = 1, висота 2,4) ----------
def stone_color(seed, moss=0.55):
    def f(p, n):
        c = ramp(0.45 + 0.5 * fbm(p * 2.2, 5, seed) + 0.12 * n[:, 2], 0x1E2A32, 0x46565E, 0x7A8A8C)
        c = c * (1 - 0.65 * cracks(p * 1.3, seed))[:, None]
        c = mix(c, lin(0x6A9A8A), 0.6 * step(0.35, 0.6, noise(p * 7, seed + 3)) * step(-0.2, 0.3, fbm(p * 1.5, 2, seed + 2)))
        m = step(0.35, 0.75, n[:, 2] + 0.45 * fbm(p * 2.4, 3, seed + 7) + moss - 0.5)
        return mix(c, ramp(0.5 + 0.6 * fbm(p * 10, 3, seed + 1), *MOSS), m)
    return f
def stone_disp(seed, k=1.0):
    return lambda p, n: k * (0.06 * fbm(p * 2.6, 5, seed + 4) - 0.05 * cracks(p * 1.3, seed) + 0.05 * step(0.5, 0.9, n[:, 2]) * (0.5 + fbm(p * 6, 2, seed)))

for name, seed, gem in (("RockA", 3, 0x49D8E8), ("RockB", 8, 0xE05CC8)):
    g = np.random.default_rng(seed)
    item(name, 0.9)
    piece([crag((0, 0, 1.0), (0.98, 0.9, 1.4), seed, 15), crag((0.5, -0.45, 0.45), (0.62, 0.6, 0.8), seed + 1, 13), crag((-0.55, 0.35, 0.35), (0.58, 0.6, 0.62), seed + 2, 13)],
          0.03, 620, stone_color(seed), stone_disp(seed), smooth=1)
    gems = []
    for a0, k0 in ((-1.9, 4), (0.6, 3)):
        for k in range(k0):
            a = a0 + (k - k0 / 2) * 0.24
            b = np.array([math.cos(a) * 0.82, math.sin(a) * 0.82, -0.05])
            L = g.uniform(0.4, 0.95)
            gems.append(crystal(b, b + (math.cos(a) * 0.35 * L + g.uniform(-0.1, 0.1), math.sin(a) * 0.35 * L, L), 0.11 * (0.7 + 0.5 * L), 6, k))
    lo = lin(gem)
    piece(gems, 0.02, 220, lambda p, n: mix(np.broadcast_to(lo * 0.25, p.shape), lo, step(0, 0.8, p[:, 2])), None,
          lambda p, n: lo * (0.12 + 0.55 * step(0.1, 0.9, p[:, 2]) + 0.25 * noise(p * 9, 2).clip(0))[:, None], sharp=30)

# ---------- Камінець ----------
item("Pebble", 0.7)
piece([crag((0, 0, 0.05), (0.5, 0.42, 0.3), 5, 12, 4)], 0.03, 34, stone_color(5, 0.4), stone_disp(5, 0.4))

# ---------- Повалений стовбур 7 × 1,4, висота 1,4 ----------
it = item("Log", 0.85)
o = tube([(-3.45, 0, 0.66), (-1.2, 0.05, 0.64), (1.2, -0.04, 0.64), (3.45, 0, 0.62)], [0.66, 0.62, 0.6, 0.64], 28)
bark_v = 0.06
def log_color(p, n):
    r = np.hypot(p[:, 1], p[:, 2] - 0.64)
    end = step(3.18, 3.3, np.abs(p[:, 0])) * (r < 0.57)
    q = p[:, [1, 2, 0]]
    c = bark(q, np.stack([n[:, 0], n[:, 1], n[:, 2]], 1), 31, 0.35)
    rings = ramp(0.55 + 0.3 * np.sin(r * 62 + 2 * noise(p * 3, 4)) + 0.25 * noise(p * 11, 5), 0x3A261C, 0x7A563A, 0xB08A5C)
    rings = mix(rings, lin(0x0C0806), 1 - step(0.26, 0.36, r + 0.05 * noise(p * 5, 6)))
    return mix(c, rings, end)
def log_disp(p, n):
    r = np.hypot(p[:, 1], p[:, 2] - 0.64)
    side = 1 - step(0.5, 0.8, np.abs(n[:, 0]))
    d = side * (0.07 * fbm(p[:, [1, 2, 0]] * (6, 6, 1.1), 4, 31))
    hole = (1 - step(0.25, 0.36, r)) * (np.abs(p[:, 0]) > 3.2)
    return d - 0.45 * hole + 0.06 * step(0.5, 0.9, n[:, 2]) * side * (fbm(p * 4, 3, 2) + 0.4)
stubs = [tube([(-1.7, 0.2, 0.9), (-1.9, 0.75, 1.25), (-1.95, 0.95, 1.6)], [0.2, 0.14, 0.09], 10), tube([(1.9, -0.2, 0.9), (2.2, -0.75, 1.1)], [0.19, 0.12], 10),
         tube([(0.3, 0.1, 1.05), (0.42, 0.05, 1.5), (0.7, 0.0, 1.75)], [0.15, 0.1, 0.06], 9)]
piece([o, *stubs], 0.035, 900, log_color, log_disp)
def shelf(c, r, d):
    """Гриб-трутовик: півдиск, що росте з кори в напрямку d (кут)."""
    v, f = sphere(3)
    v = v * (r, r, r * 0.32)
    v[:, 2] += 0.1 * r
    return mesh_obj(v + c, f)
def glow_cap(col):
    c = lin(col)
    return lambda p, n: c * (0.18 + 0.75 * (1 - step(-0.2, 0.5, n[:, 2])))[:, None]
def cap_col(a, b):
    return lambda p, n: ramp(0.5 + 0.35 * n[:, 2] + 0.25 * fbm(p * 8, 2, 3), a, b)
piece([shelf((-0.9 + k * 0.28, 0.58 + 0.05 * (k % 2), 0.72 + 0.17 * (k % 3)), 0.22 - 0.02 * k, 0) for k in range(4)], 0.025, 130, cap_col(0x1A6A70, 0xA0F0E0), glow=glow_cap(0x35D8D0))
piece([shelf((1.0 + k * 0.26, -0.57, 0.62 + 0.2 * (k % 2)), 0.2, 0) for k in range(3)], 0.025, 100, cap_col(0x7A2A70, 0xF8B0E0), glow=glow_cap(0xE050B8))
l_tone = lambda p, k: ramp(k, 0x1E5A34, 0x4A9A4A, 0x9AD068)
g = np.random.default_rng(4)
x = g.uniform(-2.9, 2.9, 400)
a = g.normal(0, 0.5, 400)
pt = np.stack([x, np.sin(a) * 0.66, 0.64 + np.cos(a) * 0.66], 1)
cards(leaves(pt, np.stack([x * 0, np.sin(a), np.cos(a)], 1), 90, 0.2, l_tone, 6, aspect=0.4, lift=1.0))

# ---------- Пеньок 1,3 × 1,3, висота 1 ----------
item("Stump", 0.9)
roots = []
for k in range(7):
    a = k / 7 * TAU + 0.2 * math.sin(k * 5)
    d = np.array([math.cos(a), math.sin(a), 0])
    roots.append(tube([d * 0.3 + (0, 0, 0.5), d * 0.55 + (0, 0, 0.2), d * (0.82 + 0.1 * (k % 3)) + (0, 0, -0.08)], [0.2, 0.17, 0.08], 9))
def stump_color(p, n):
    r = np.hypot(p[:, 0], p[:, 1])
    cut = step(0.6, 0.85, n[:, 2]) * step(0.8, 0.86, p[:, 2])
    rings = ramp(0.6 + 0.28 * np.sin(r * 70 + 2.5 * noise(p * 3, 4)) + 0.25 * noise(p * 12, 5), 0x4A3020, 0xA07848, 0xD8B880)
    rings = rings * (1 - 0.7 * cracks(p * (2.2, 2.2, 0.1), 9))[:, None]
    return mix(bark(p, n, 17, 0.55), rings, cut)
def stump_disp(p, n):
    return np.where(n[:, 2] > 0.7, 0.015 * noise(p * 9, 1), 0.07 * fbm(p * (6, 6, 1.4), 4, 17))
piece([lathe([(0.52, -0.1), (0.5, 0.4), (0.52, 0.82), (0.5, 0.9), (0.3, 0.93), (0.05, 0.94)], seg=40, wob=lambda a, z: 0.06 * math.sin(a * 3 + 1) + 0.04 * math.sin(a * 7)), *roots], 0.025, 420, stump_color, stump_disp)
caps = [((0.3, 0.2, 1.0), 0.15), ((0.12, 0.34, 0.97), 0.1), ((-0.46, -0.4, 0.5), 0.16), ((-0.6, -0.2, 0.36), 0.11), ((0.5, -0.46, 0.42), 0.13)]
piece([lathe([(r * 0.2, -r), (r * 0.18, -0.2 * r), (r, 0.0), (r * 0.92, r * 0.4), (r * 0.5, r * 0.8), (0.01, r * 0.95)], c, 18) for c, r in caps], 0.018, 190, cap_col(0x3A7A18, 0xE8F890), glow=glow_cap(0x9AE040))

# ---------- Велетенські гриби: місце 3,2 × 2,4, висота 2 ----------
item("Mushroom", 0.9)
spec = [((0.1, 0.0), 2.0, 1.22, 0x8A3AB8, 0xE090F0, 0xE05CC8), ((-1.02, 0.5), 1.25, 0.68, 0x4A2A98, 0xA890F8, 0x6C8CF0), ((1.06, -0.46), 1.45, 0.74, 0x9A2A80, 0xF8A0D0, 0xF070A0), ((-0.75, -0.75), 0.7, 0.38, 0x1A6A80, 0x9AF0E8, 0x49D8E0), ((0.95, 0.72), 0.6, 0.34, 0x4A2A98, 0xB8A0F8, 0x8C7CF0)]
stems, seedn = [], 0
for (x, y), h, r, *_ in spec:
    stems.append(tube([(x, y, -0.1), (x + 0.04, y, h * 0.4), (x, y, h * 0.82)], [r * 0.3, r * 0.2, r * 0.19], 16))
piece(stems, 0.03, 260, lambda p, n: ramp(0.6 + 0.4 * fbm(p * (14, 14, 1.2), 3, 2) - 0.3 * step(0.5, 0, p[:, 2]), 0x6A5A78, 0xC8B8D0, 0xF4ECF4), lambda p, n: 0.025 * fbm(p * (12, 12, 1), 3, 2))
for k, ((x, y), h, r, dark, light, gl) in enumerate(spec):
    z = h * 0.78
    H1 = h * 0.28 + 0.1 * r
    prof = [(r * 0.2, 0.02), (r * 0.7, -0.02), (r * 0.97, -H1 * 0.15), (r, 0.0), (r * 0.93, H1 * 0.35), (r * 0.72, H1 * 0.7), (r * 0.4, H1 * 0.93), (0.02, H1)]
    wob = lambda a, zz, s=k: 0.05 * math.sin(a * 3 + s) + 0.03 * math.sin(a * 5 + 2 * s)
    c0 = np.array([x, y, z])
    def spots(p, s=k, c0=c0, r=r):
        q = (p - c0) / r
        g = np.random.default_rng(s)
        out = np.zeros(len(p))
        for i in range(13):
            a, d = i * 2.4, 0.16 + 0.75 * math.sqrt(i / 13)
            w = g.uniform(0.07, 0.14)
            out = np.maximum(out, 1 - step(w * 0.75, w, np.hypot(q[:, 0] - math.cos(a) * d, q[:, 1] - math.sin(a) * d)))
        return out * step(0.0, 0.25, p[:, 2] - c0[2])
    def capc(p, n, s=k, c0=c0, r=r, dark=dark, light=light):
        d = np.hypot(p[:, 0] - c0[0], p[:, 1] - c0[1]) / r
        c = ramp(1 - d + 0.25 * fbm(p * 4, 3, s), dark, light)
        a = np.arctan2(p[:, 1] - c0[1], p[:, 0] - c0[0])
        gill = ramp(0.5 + 0.5 * np.sin(a * 46), 0x6A3A78, 0xF0D0F0)
        c = mix(c, gill, step(0.1, 0.5, -n[:, 2]))
        return mix(c, lin(0xFFF4E0), spots(p) * 0.9)
    def capg(p, n, c0=c0, r=r, gl=gl):
        under = step(0.1, 0.6, -n[:, 2])
        rim = 1 - step(0.02, 0.1, np.abs(np.hypot(p[:, 0] - c0[0], p[:, 1] - c0[1]) / r - 0.98))
        return lin(gl) * (0.4 * under + 0.35 * spots(p) + 0.12 * rim)[:, None]
    piece([lathe(prof, c0, 44, wob)], 0.03 if r > 0.5 else 0.02, int(120 + 190 * r), capc, lambda p, n, f=spots: 0.03 * f(p) + 0.02 * fbm(p * 5, 2, 1), capg, floor=-9)

# ---------- Коріння-огорожа: відрізок 2,1 × 0,5 × 0,7, кінці стикуються ----------
item("Wall", 0.85)
strands = []
for k in range(5):
    ph = k / 5 * TAU
    pts = []
    for j in range(8):
        u = j / 7
        a = ph + u * TAU  # повний оберт: на обох кінцях ті самі точки
        pts.append(((u - 0.5) * 2.16, math.cos(a) * 0.15, 0.34 + math.sin(a) * 0.2 + 0.06 * math.sin(u * TAU * 2 + k) * math.sin(u * math.pi)))
    strands.append(tube(pts, 0.135 - 0.012 * (k % 3), 10))
strands += [tube([(-0.5, 0.1, 0.3), (-0.62, 0.4, 0.1), (-0.7, 0.52, -0.1)], [0.1, 0.08, 0.05], 8), tube([(0.45, -0.1, 0.35), (0.5, -0.42, 0.12), (0.62, -0.55, -0.1)], [0.1, 0.08, 0.05], 8)]
piece(strands, 0.022, 360, lambda p, n: bark(p[:, [1, 2, 0]], n, 51, 0.45), lambda p, n: 0.03 * fbm(p * (2, 7, 7), 3, 51))
cards(leaves(np.array([(x, 0.05 * math.sin(x * 9), 0.6) for x in np.linspace(-0.95, 0.95, 60)]), np.tile((0.0, 0.0, 1.0), (60, 1)), 18, 0.2, l_tone, 8, aspect=0.45, lift=1.1))
bulbs([(-0.35, 0.16, 0.66), (0.4, -0.1, 0.68)], 0.05, 3)

# ---------- Вівтар: кам'яне коло з рунами й кристал (r = 2,6) ----------
it = item("Altar", 0.95)
def ring_wob(a, z):
    return 0.02 * math.sin(a * 9) + 0.015 * math.sin(a * 4 + 1)
RUNE = 0x49E8D8
def base_color(p, n):
    r, a = np.hypot(p[:, 0], p[:, 1]), np.arctan2(p[:, 1], p[:, 0])
    c = stone_color(61, 0.25)(p, n)
    joint = np.maximum(1 - step(0.02, 0.05, np.abs((a * 18 / TAU + np.round(r * 1.1) * 0.5) % 1 - 0.5) * r * TAU / 18), 1 - step(0.02, 0.05, np.abs((r * 1.1 + 0.5) % 1 - 0.5) / 1.1))
    c = c * (1 - 0.7 * joint)[:, None]
    return mix(c, ramp(0.5 + 0.6 * fbm(p * 9, 3, 4), *MOSS), joint * 0.5 * step(0, 0.4, fbm(p * 1.7, 2, 8)))
def runes(p, n):
    """Руни: світні штрихи в 12 клітинках кола й тонкі обідки."""
    r, a = np.hypot(p[:, 0], p[:, 1]), np.arctan2(p[:, 1], p[:, 0])
    k = np.floor(a * 12 / TAU)
    u, v = ((a * 12 / TAU) % 1 - 0.5) * r * TAU / 12 / 0.28, (r - 1.5) / 0.28
    t = (k.astype(int) * 7) % 5
    line = lambda x, w=0.11: 1 - step(w, w + 0.07, np.abs(x))
    box = (np.abs(u) < 0.75) & (np.abs(v) < 0.85)
    s = np.maximum(line(u - 0.4 * (t % 2) * v), np.where(t < 2, line(v - 0.45 + 0.6 * np.abs(u)), np.where(t == 2, line(np.hypot(u, v) - 0.5), line(v + 0.35 - 0.8 * np.abs(u)))))
    o = np.maximum(line((r - 1.14) * 9), line((r - 1.86) * 9))
    return np.maximum(s * box, o) * step(0.6, 0.85, n[:, 2]) * (p[:, 2] < 0.75)
piece([lathe([(2.5, -0.1), (2.55, 0.12), (2.5, 0.26), (2.22, 0.3), (2.18, 0.5), (2.1, 0.56), (1.0, 0.58), (0.05, 0.58)], seg=72, wob=ring_wob)], 0.035, 700, base_color,
      lambda p, n: 0.03 * fbm(p * 3, 4, 6) - 0.03 * runes(p, n), lambda p, n: lin(RUNE) * runes(p, n)[:, None] * 0.9)
pil = []
for k in range(6):
    a = k / 6 * TAU
    c = np.array([math.cos(a) * 2.02, math.sin(a) * 2.02, 1.2 + 0.18 * (k % 3)])
    pil.append(crag(c, (0.36, 0.3, 0.98 + 0.16 * (k % 3)), 70 + k, 12, 5, rot(0.0, 0.1, 0) @ rot(0, 0, 0)))
def pil_glow(p, n):
    a = np.arctan2(p[:, 1], p[:, 0])
    d = ((a * 6 / TAU + 0.5) % 1 - 0.5) * TAU / 6 * np.hypot(p[:, 0], p[:, 1])
    z = (p[:, 2] - 1.35) / 0.3
    s = np.maximum((np.abs(d) < 0.035) * (np.abs(z) < 1.2), (np.abs(np.abs(d) - 0.09 * (1 + z * 0.4)) < 0.03) * (np.abs(z) < 0.8))
    k = np.round(a * 6 / TAU).astype(int) % 6
    cols = np.array([lin(x) for x in (0x49D8E8, 0xE05CC8, 0x9AE040, 0xA07CF0, 0xF0B040, 0x49E8D8)])
    return cols[k] * (s * step(0.4, 0.8, np.abs(n @ (0, 0, 1)) * -1 + 1))[:, None]
piece(pil, 0.03, 620, stone_color(62, 0.5), lambda p, n: 0.04 * fbm(p * 4, 4, 9), pil_glow)
def gem_piece(list_, n, dark, light, top):
    d, l = lin(dark), lin(light)
    def f(p, nn):
        k = step(0.4, top, p[:, 2])
        return np.clip(mix(np.broadcast_to(d, p.shape), l, k) * (0.75 + 0.5 * noise(p * (2, 2, 5), 3))[:, None], 0, 1)
    piece(list_, 0.028, n, f, None, lambda p, nn: f(p, nn) * (0.10 + 0.14 * step(0.2, 0.9, np.abs(nn[:, 0])))[:, None], sharp=28, floor=0.4)
gem_piece([crystal((0, 0, 0.3), (0.12, 0.05, 4.6), 0.6, 6, 1), crystal((0.3, -0.35, 0.3), (0.75, -0.9, 2.5), 0.32, 6, 2), crystal((-0.35, -0.2, 0.3), (-1.0, -0.4, 2.1), 0.3, 6, 3)], 260, 0x0E5A80, 0x9AF4F8, 4.0)
gem_piece([crystal((0.1, 0.4, 0.3), (0.5, 1.15, 2.3), 0.3, 6, 4), crystal((-0.3, 0.35, 0.3), (-0.7, 0.95, 1.6), 0.22, 6, 5), crystal((0.5, 0.1, 0.3), (1.15, 0.35, 1.5), 0.22, 6, 6)], 220, 0x6A1A78, 0xF8A0F0, 2.2)

# ---------- Дрібниці: папороть, грибочки ----------
item("Fern")
v, c, n = [], [], []
for k in range(7):
    a = k / 7 * TAU + 0.3 * math.sin(k * 3)
    d, s = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
    L = 0.36 + 0.07 * (k % 3)
    v.append([d * 0.02, d * L * 0.5 - s * 0.055 + (0, 0, 0.16), d * L + (0, 0, 0.06), d * L * 0.5 + s * 0.055 + (0, 0, 0.16)])
    c.append([lin(0x0E3024), lin(0x226A48), lin(0x5CB070), lin(0x1E5E40)])
    n.append([(d * 0.3 + (0, 0, 1))] * 4)
cards((np.array(v), np.array(c), np.array(n)))
for cell in (1, 2, 3):
    item(f"Shroom{cell}", 0.8)
    piece([tube([(0, 0, -0.05), (0.01, 0, 0.2)], [0.035, 0.028], 8), lathe([(0.02, 0.17), (0.1, 0.17), (0.11, 0.2), (0.07, 0.27), (0.01, 0.3)], seg=16)], 0.012, 44,
          lambda p, n, c=PALETTE[cell - 1]: mix(np.broadcast_to(lin(0xD8CCE0), p.shape), lin(c) * 1.2, step(0.16, 0.19, p[:, 2])), None,
          lambda p, n, c=PALETTE[cell - 1]: lin(c) * (step(0.15, 0.2, p[:, 2]) * 0.8)[:, None])
