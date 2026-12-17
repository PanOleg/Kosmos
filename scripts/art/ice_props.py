"""Предмети Крижаної бази для build_props.py (виконується в його просторі імен)."""

SNOW = (0xA8BCD4, 0xDCE8F4, 0xF8FBFF)


def snow_on(p, n, c, seed, lo=0.35, hi=0.62):
    """Сніг лежить на верхніх схилах нерівним краєм."""
    k = step(lo, hi, n[:, 2] + 0.35 * fbm(p * 2.6, 3, seed))
    return mix(c, ramp(0.7 + 0.4 * fbm(p * 5, 3, seed + 1), *SNOW), k)


# ---------- Крижані брили (r = 1, висота 2,4) і хребет 8 × 1,2 × 3 ----------
def ice_color(seed):
    def f(p, n):
        deep = 0.5 + 0.5 * fbm(p * (1.6, 1.6, 0.9), 4, seed) + 0.16 * n[:, 2]
        c = ramp(deep, 0x1E5A8C, 0x4E9CCC, 0x9AD4EE, 0xDCF4FC)
        band = step(0.35, 0.6, noise(p * (0.6, 0.6, 5.5) + fbm(p, 2, seed)[:, None] * 0.6, seed + 3))
        c = mix(c, lin(0xC4E8F6), 0.45 * band)
        c = mix(c, lin(0xF0FBFF), 0.85 * cracks(p * 1.1, seed + 6))  # білі тріщини в товщі льоду
        return snow_on(p, n, c, seed)
    return f


def ice_glow(seed):
    """Холодне світіння з глибини біля підніжжя — ледь помітне вдень, видно полярної ночі."""
    return lambda p, n: lin(0x3AB0F0) * (0.10 * step(1.2, 0.0, p[:, 2]) * step(0.0, 0.5, fbm(p * 1.4, 2, seed)))[:, None]


def ice_disp(seed):
    return lambda p, n: 0.025 * fbm(p * 3, 4, seed) + 0.09 * step(0.45, 0.85, n[:, 2]) * (0.7 + fbm(p * 3, 3, seed + 1))


def shard(c, size, seed, tilt=(0, 0)):
    """Уламок льоду: брила з прямовисними гранями й косою верхівкою."""
    g = np.random.default_rng(seed)
    k = 7
    v, f = [], []
    R = rot(tilt[0], tilt[1], g.uniform(0, TAU))
    a = np.sort(np.arange(k) / k * TAU + g.uniform(-0.25, 0.25, k))
    r = g.uniform(0.8, 1.05, k)
    for h, s in ((-0.15, 1.0), (0.55, 0.93), (0.86, 0.7), (1.0, 0.36)):
        for i in range(k):
            x, y = math.cos(a[i]) * r[i] * s, math.sin(a[i]) * r[i] * s
            v.append((x, y, h + (0.16 * x - 0.1 * y) * (h > 0.5)))
    for q in range(3):
        for i in range(k):
            j = (i + 1) % k
            f.append((q * k + i, q * k + j, q * k + k + j, q * k + k + i))
    f += [tuple(reversed(range(k))), tuple(range(3 * k, 4 * k))]
    return mesh_obj((np.array(v) * size) @ R.T + c, f)


for name, seed in (("RockA", 4), ("RockB", 9)):
    item(name, 0.9)
    piece([shard((0, 0, 0), (0.78, 0.72, 2.2), seed, (0.08, 0.1)), shard((0.48, -0.42, 0), (0.46, 0.44, 1.4), seed + 1, (0.2, 0.22)), shard((-0.52, 0.3, 0), (0.46, 0.5, 1.1), seed + 2, (-0.16, -0.25)),
           shard((-0.15, -0.66, 0), (0.36, 0.34, 0.75), seed + 3, (0.35, 0)), shard((0.3, 0.6, 0), (0.36, 0.36, 0.9), seed + 4, (-0.3, 0.1))],
          0.028, 560, ice_color(seed), ice_disp(seed), ice_glow(seed), smooth=1, sharp=50)

item("Ridge", 0.75)
g = np.random.default_rng(12)
sh = []
for k in range(9):
    u = (k / 8 - 0.5) * 7.0
    h = 2.0 + 0.75 * math.sin(k * 2.2 + 1) * (1 - abs(u) / 6)
    sh.append(shard((u, g.uniform(-0.08, 0.08), 0), (0.68, 0.62, h), 30 + k, (g.uniform(-0.06, 0.06), g.uniform(-0.12, 0.12))))
for k in range(8):
    sh.append(shard((g.uniform(-3.5, 3.5), (0.42 if k % 2 else -0.42), 0), (0.36, 0.28, g.uniform(0.5, 1.2)), 50 + k, (-0.2 if k % 2 else 0.2, 0)))
piece(sh, 0.045, 1700, ice_color(20), ice_disp(20), ice_glow(20), smooth=1, sharp=50)

item("Pebble", 0.7)
piece([shard((0, 0, 0), (0.34, 0.3, 0.5), 3, (0.5, 0.2)), shard((0.26, 0.12, 0), (0.2, 0.2, 0.3), 4, (0.2, 0.6))], 0.03, 38, ice_color(3), ice_disp(3), sharp=50)

# ---------- Ялина під снігом ----------
def fir(name, seed, H, R0, tiers, rays):
    g = np.random.default_rng(seed)
    item(name, 0.95)
    piece([tube([(0, 0, -0.1), (0, 0, H * 0.4)], [0.15, 0.09], 9)], 0.03, 36, lambda p, n: ramp(0.5 + 0.6 * fbm(p * (9, 9, 2), 3, 3), 0x2A1C14, 0x5A4030, 0x8A6A50), None)
    turn = g.uniform(0, 1, tiers)
    def skirt(seg):
        out = []
        for k in range(tiers):
            t = k / tiers
            z0, R = H * (0.16 + 0.78 * t), R0 * (1 - 0.86 * t)
            d = H / tiers
            wob = lambda a, z, k=k: (0.2 * math.cos((a + turn[k]) * rays) + 0.07 * math.sin(a * 3 + k)) if z < 0.12 * d else 0
            out.append(lathe([(0.03, 0.25 * d), (R, -0.28 * d), (R * 0.97, -0.14 * d), (R * 0.5, 0.5 * d), (0.03, 1.35 * d)], (0, 0, z0), seg, wob))
        return out
    def needle(p, k):
        r = np.hypot(p[:, 0], p[:, 1])
        edge = r / (0.08 + R0 * (1 - 0.86 * np.clip(p[:, 2] / H - 0.1, 0, 1)))
        c = ramp(0.1 + 0.55 * edge + 0.5 * (k - 0.5), 0x0A2018, 0x1C4E38, 0x3C7C58, 0x7CB490)
        return c
    def snowy(p, n):
        c = needle(p, 0.2)
        k = step(0.1, 0.4, n[:, 2] + 0.55 * fbm(p * 4.5, 3, seed) - 0.12)
        return mix(c, ramp(0.75 + 0.4 * fbm(p * 8, 2, seed + 1), *SNOW), k)
    def dense(p, n):
        v, c, m = leaves(p, n, 22000, 0.12, needle, seed, aspect=0.2, lift=0.2, droop=0.9)
        q = v[:, 0]
        k = step(0.1, 0.45, m[:, 0, 2] + 0.55 * fbm(q * 4.5, 3, seed) - 0.12)[:, None]
        return v, mix(c, np.broadcast_to(lin(0xF4F9FF), c.shape), np.broadcast_to(k * 0.92, c.shape[:2])), m
    p, n = piece(skirt(72), 0.035, 0, snowy, lambda p, n: 0.035 * step(0.2, 0.6, n[:, 2]) + 0.03 * fbm(p * 5, 2, seed), high_cards=dense, low_shapes=skirt(rays * 2))
    cards(leaves(p, n, 60, 0.26, needle, seed + 2, aspect=0.3, lift=0.15, droop=1.0, pick=np.clip(0.5 - np.abs(n[:, 2]), 0.01, 1)))


fir("TreeA", 3, 3.1, 1.0, 5, 7)
fir("TreeB", 7, 2.6, 0.9, 4, 7)

# ---------- Сніговий горбок (r = 1), вал 2,1 × 0,5 × 0,7, далека дюна ----------
def snow_color(seed, blue=0.5):
    return lambda p, n: ramp(0.42 + 0.35 * n[:, 2] + 0.45 * fbm(p * 1.6, 4, seed) + 0.1 * noise(p * 22, seed), 0x8FB0D0, 0xCFE0F0, 0xF4F9FE, 0xFFFFFF)


item("Mound", 0.6)
piece([lathe([(1.12, -0.12), (1.06, 0.02), (0.8, 0.16), (0.4, 0.26), (0.02, 0.28)], seg=48, wob=lambda a, z: 0.06 * math.sin(a * 3 + 1) + 0.04 * math.sin(a * 5))], 0.035, 110, snow_color(2), lambda p, n: 0.05 * fbm(p * 2.4, 3, 2), floor=-0.02)

item("Wall", 0.9)
lumps = [tube([(-1.12, 0, 0.16), (-0.5, 0.03, 0.18), (0.5, -0.03, 0.18), (1.12, 0, 0.16)], [0.27, 0.3, 0.3, 0.27], 18)]
lumps += [ball((x, y, z), (0.36, 0.25, 0.2), 4, 0.25, i) for i, (x, y, z) in enumerate(((-0.8, 0.02, 0.42), (-0.28, -0.04, 0.46), (0.3, 0.03, 0.43), (0.82, -0.02, 0.45)))]
piece(lumps, 0.025, 250, lambda p, n: snow_on(p, n, snow_color(5)(p, n) * 0.9, 5), lambda p, n: 0.04 * fbm(p * 4, 4, 5) - 0.02 * step(0.2, 0.5, noise(p * (2, 2, 9), 6)), smooth=2)
piece([shard((-0.55, -0.2, 0.05), (0.17, 0.15, 0.5), 61, (0.5, 0.2)), shard((0.12, 0.2, 0.05), (0.15, 0.14, 0.55), 62, (-0.45, 0.1)), shard((0.66, -0.18, 0.05), (0.14, 0.15, 0.48), 63, (0.4, -0.3))], 0.02, 90, ice_color(8), None, sharp=50)

item("Dune", 0.16)
piece([ball((0, 0, -0.35), (4.6, 2.8, 2.2), 5, 0.14, 3), ball((2.6, 0.8, -0.5), (3.0, 2.2, 1.8), 5, 0.14, 6)], 0.12, 190, snow_color(7), lambda p, n: 0.12 * fbm(p * 0.9, 4, 7) + 0.03 * np.sin(p[:, 0] * 5 + 3 * fbm(p * 0.5, 2, 3)), floor=-0.2)

# ---------- Суха трава з-під снігу ----------
item("Fern")
v, c, n = [], [], []
for k in range(6):
    a = k / 6 * TAU + 0.4 * math.sin(k * 3)
    d, s = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
    L = 0.16 + 0.05 * (k % 3)
    v.append([d * 0.02, d * L * 0.5 - s * 0.022 + (0, 0, 0.14), d * L + (0, 0, 0.26), d * L * 0.5 + s * 0.022 + (0, 0, 0.14)])
    c.append([lin(0x5A6A70), lin(0x7C8C90), lin(0xC8D4DC), lin(0x74848A)])
    n.append([d * 0.4 + (0, 0, 1)] * 4)
cards((np.array(v), np.array(c), np.array(n)))

# ---------- Бурова вежа: полярна фарба, сніг на площинах ----------
RIG_COLORS = {"hazard": 0xE0701E, "canvas": 0xD8DEE6, "rust": 0x3E5C78, "steel": 0x8C98A6, "dark": 0x3E4854, "core": 0x5CD0FF}
painted(dirt=lin(0x2C343E), spot=lin(0x7A4A30), edge=lin(0xC8D0D8), top=lin(0xF2F7FC), bare=0.47)
exec(compile((HERE / "rig_parts.py").read_text(encoding="utf-8"), "rig_parts.py", "exec"), globals())
