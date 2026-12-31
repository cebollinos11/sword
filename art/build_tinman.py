"""
Generates the TinMan Body: a walking furnace, an old dented boiler that got up and joined the guard. A pot belly with a round door full of
coals, a crooked copper chimney over his right shoulder, one giant arm under an enamelled pauldron, and a sad kettle of a head.

    python art/build_tinman.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('tinman')  # nothing may rise above z 1.84
add = M.add

# ---- colours (sRGB)
IRON = 0x7a6f63
IRON_LIGHT = 0xa79c8d
IRON_DARK = 0x625950
STEEL = 0xcfc6b6
COPPER = 0xa66339
COPPER_LIGHT = 0xe0a270
VERDIGRIS = 0x6fa391
RUST = 0x7a4526
SOOT = 0x1d1916
LEATHER = 0x5f3d27
COAL = (0x3a120a, 0xe0500f, 0xff9a26, 0xffe08a)

# ================================================================ helpers


def unit(a):
    a = np.array(a, float)
    return a / np.linalg.norm(a)


def lathe(centre, axis, rows, ref=(0, 0, 1), squash=1.0, bend=None):
    """
    Turned metal: straight between `rows` of (radius, height along `axis`), which lie evenly along v. u 0 is across, 0.25 toward `ref`.
    `squash` scales it toward `ref`; `bend(ang, r, h)` moves the height.
    """
    c, a = np.array(centre, float), unit(axis)
    w = unit(np.array(ref, float) - a * (a @ np.array(ref, float)))
    s = np.cross(w, a)
    k = np.linspace(0, 1, len(rows))
    R, H = [np.array(q, float) for q in zip(*rows)]

    def fn(u, v, fine):
        ang = u * 2 * PI
        r, h = np.interp(v, k, R), np.interp(v, k, H)
        if bend:
            h = h + bend(ang, r, h)
        return c + a * h[..., None] + s * (r * np.cos(ang))[..., None] + w * (r * squash * np.sin(ang))[..., None]

    return fn


def rivet_row(s, off, r=0.0062):
    """Domes along a line: `s` in metres along it divided by their spacing times that spacing (see uses), `off` metres from it. 0..1."""
    return np.clip(1.25 * (1 - np.hypot(s, off) / r), 0, 1) ** 0.5


def every(s, step):
    """Distance along `s` from the nearest of the points `step` apart."""
    return (s / step - np.round(s / step)) * step


def copper(shape, P, N, green=0.35, shine=1.1, base=COPPER):
    """Old copper: bright where it is rubbed, dark in its grain, verdigris in blotches."""
    p = metal(Paint(shape, base), P, N, shine, 0.0)
    p.put(sm(0.2, 1.0, noise(P, 26) + 0.4 * noise(P, 90)), 0x7d3f22, 0.45)
    g = sm(0.78 - green, 1.15 - green, 0.75 * noise(P, 19) + 0.45 * noise(P, 80))
    return p.put(g, VERDIGRIS, 0.72).put(g * sm(0.2, 0.9, noise(P, 160)), 0xa8cdb9, 0.5)


def iron(shape, P, N, base=IRON, rust=0.18, shine=1.05):
    p = metal(Paint(shape, base), P, N, shine, rust)
    return p.put(sm(0.45, 1.2, noise(P, 13) + 0.4 * noise(P, 60)), 0x4c443d, 0.35)


def cogs(s, t):
    """The trim of all he wears: a rack of gear teeth over a rail. A mask."""
    x = s - np.floor(s)
    return ((t > 0.10) & (t < 0.30)) | ((t >= 0.30) & (t < 0.80) & (np.abs(x - 0.5) < 0.30 - 0.14 * (t - 0.3))) & ~((np.abs(x - 0.5) < 0.07) & (np.abs(t - 0.45) < 0.09))


def disc(centre, way, radius, dish=0.0):
    """A round plate squared off in u and v, so that small figures painted on it are not pulled about as they are on a fan."""
    c, a = np.array(centre, float), unit(way)
    up = unit(np.array([0, 0, 1]) - a * a[2])
    s = np.cross(a, up) * -1

    def fn(u, v, fine):
        X, Y = u * 2 - 1, v * 2 - 1
        x, y = X * np.sqrt(1 - Y * Y / 2) * radius, Y * np.sqrt(1 - X * X / 2) * radius
        return c + s * x[..., None] + up * y[..., None] + a * (dish * (1 - (x * x + y * y) / radius ** 2))[..., None]

    return fn


def hang(N, side):
    """The light on a piece of the arm as if it hung half down, as it does in play."""
    return np.stack([N[..., 0] * 0.2, N[..., 1], np.clip(0.80 * N[..., 2] - 0.60 * side * N[..., 0], -1, 1)], -1)


def on_right(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1, 1, 1])


def right_weights(weights):
    def out(p):
        return {(n[:-2] + '_R' if n.endswith('_L') else n): w for n, w in weights(Vector((-p.x, p.y, p.z))).items()}
    return out


# ================================================================ the boiler
BOILER = profile([  # z: half width, half depth, y of the middle
    (0.96, 0.120, 0.100, 0.012), (1.02, 0.205, 0.178, 0.018), (1.07, 0.272, 0.240, 0.030), (1.13, 0.306, 0.270, 0.038), (1.21, 0.318, 0.282, 0.042), (1.30, 0.303, 0.267, 0.040),
    (1.39, 0.256, 0.224, 0.032), (1.47, 0.192, 0.165, 0.022), (1.52, 0.150, 0.132, 0.012), (1.57, 0.118, 0.112, 0.004)])
BOIL_Z = np.array([0.96, 1.02, 1.07, 1.13, 1.21, 1.30, 1.39, 1.47, 1.52, 1.57])
GX, GZ, GR = -0.018, 1.232, 0.146  # the fire door: its middle and outer radius


def boiler_at(t, z, off=0.0):
    rx, ry, y0 = BOILER(z)
    # The blows he has taken: one low on his right, one behind his left side.
    d = -0.022 * gauss(t + 1.45, 0.42) * gauss(z - 1.23, 0.075) - 0.020 * gauss(t - 2.35, 0.40) * gauss(z - 1.33, 0.07)
    return ring(t, rx + off + d, ry + off + d, y0, z)


def boiler_weights(p):
    return bc.trunk_weights(p, waist=(1.02, 1.14), neck=(2, 3))


def boiler_rivets(t, z):
    rx, ry, _ = BOILER(z)
    r = 0.5 * (rx + ry)
    rows = [rivet_row(every(t, 2 * PI / n) * r, z - zz) for zz, n in ((1.362, 34), (1.338, 34))]
    cols = [rivet_row(every(z, 0.034), (t - a) * r + o) for a in (-1.72, 1.72, PI, -PI) for o in (-0.014, 0.014)]
    cols = [c * (z < 1.335) * (z > 1.10) for c in cols]
    return np.clip(sum(rows) + sum(cols), 0, 1)


def boiler(u, v, fine):
    t, z = turn(u), 0.96 + v * 0.61
    off = 0.0
    if fine:
        off = 0.004 * noise2(np.sin(t) * 4, np.cos(t) * 4 + z * 14, 3) + 0.0016 * noise2(np.sin(t) * 13, np.cos(t) * 13 + z * 46, 4)
        off = off + 0.0035 * sm(1.347, 1.353, z) - 0.003 * sum(gauss((t - a) * 0.3, 0.0035) for a in (-1.72, 1.72, PI, -PI)) * (z < 1.35)
        off = off + 0.0045 * boiler_rivets(t, z)
    return boiler_at(t, z, off)


def paint_boiler(u, v, P, N):
    t, z = turn(u), 0.96 + v * 0.61
    p = iron(u.shape, P, N, IRON, 0.16)
    p.put(sm(1.349, 1.353, z), IRON_LIGHT, 0.22)
    p.put(np.abs(z - 1.349) < 0.0022, SOOT, 0.75)
    for a in (-1.72, 1.72, PI, -PI):
        p.put((np.abs(t - a) * 0.3 < 0.0022) & (z < 1.35), SOOT, 0.7)
    # Rust wept from the seam, soot risen from the fire door.
    p.put(sm(0.35, 1.0, noise2(t * 13, z * 4, 9)) * sm(1.12, 1.33, z) * (z < 1.348), RUST, 0.45)
    x = P[..., 0] - GX
    d = np.hypot(x, z - GZ) * np.where(P[..., 1] < 0, 1, 9)
    front = P[..., 1] < 0
    lick = gauss(x + 0.012 * np.sin(z * 60), 0.105) * sm(1.33, 1.38, z) * sm(1.56, 1.42, z)
    p.put(front * lick * (0.75 + 0.35 * noise2(x * 30, z * 7, 4)), SOOT, 0.55)
    p.put(sm(1.10, 1.02, z), SOOT, 0.45)
    r = boiler_rivets(t, z)
    p.put(sm(0.0, 0.5, r), IRON_LIGHT, 0.75)
    # Firelight on the plate round the door.
    glow = sm(GR + 0.085, GR - 0.01, d + 0.010 * noise(P, 30))
    p.put(glow, Paint(u.shape, 0xffa04a).mul(0.72 + 0.35 * np.clip(-N[..., 1], 0, 1)).c, 0.62)
    return p.c


add('boiler', boiler, 20, (BOIL_Z - 0.96) / 0.61, (470, 250), paint_boiler, boiler_weights)


def hoop(z0, z1, off, name, us=20, paint=None, size=(330, 22)):
    k, zz, oo = [0, 0.22, 0.78, 1], [z0 - 0.002, z0 + 0.003, z1 - 0.003, z1 + 0.002], [-0.004, off, off, -0.004]
    add(name, lambda u, v, fine: boiler_at(turn(u), np.interp(v, k, zz), np.interp(v, k, oo)), us, k, size, paint, boiler_weights, axis=lambda P: P * np.array([0.5, 0.5, 1]))


def paint_hoop(n):
    def paint(u, v, P, N):
        p = copper(u.shape, P, N, 0.42)
        p.put(rivet_row(((u * n) % 1 - 0.5) * 1.6 / n, (v - 0.5) * 0.030, 0.0068) > 0.25, COPPER_LIGHT, 0.85)
        return p.put((v < 0.14) | (v > 0.88), SOOT, 0.5).c
    return paint


hoop(1.066, 1.098, 0.011, 'hoop', paint=paint_hoop(30))
hoop(1.505, 1.545, 0.014, 'collar', us=16, paint=paint_hoop(16), size=(200, 24))

# ---------------------------------------------------------------- the fire door


def on_belly(x, z, out):
    rx, ry, y0 = BOILER(z)
    P = boiler_at(np.arcsin(np.clip(x / rx, -1, 1)), z)
    P[..., 1] -= out
    return P


DOOR_K = [0, 0.18, 0.42, 0.78, 1]


def door(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, DOOR_K, [GR, GR - 0.004, GR - 0.012, GR - 0.038, GR - 0.046])
    out = np.interp(v, DOOR_K, [-0.012, 0.022, 0.032, 0.030, -0.004])
    return on_belly(GX + r * np.cos(a), GZ + r * np.sin(a), out)


def paint_door(u, v, P, N):
    p = copper(u.shape, P, N, 0.30)
    band = (v > 0.42) & (v < 0.78)
    p.put(band & ~cogs(u * 26, (v - 0.42) / 0.36), 0x5b2c18, 0.72)
    p.put(np.abs(v - 0.42) < 0.025, COPPER_LIGHT, 0.8)
    p.put(np.abs(v - 0.80) < 0.03, COPPER_LIGHT, 0.6)
    p.put(sm(0.72, 1.0, v), 0xff8a2c, 0.75)
    return p.c


BELLY_IN = lambda P: np.array([GX, 0.03, GZ])
add('door', door, 20, DOOR_K, (300, 40), paint_door, boiler_weights, axis=BELLY_IN, ao=0.4)


def coals(u, v, fine):
    X, Y = u * 2 - 1, v * 2 - 1
    r = GR - 0.036
    return on_belly(GX + X * np.sqrt(1 - Y * Y / 2) * r, GZ + Y * np.sqrt(1 - X * X / 2) * r, 0.002)


def paint_coals(u, v, P, N):
    x, z = P[..., 0] - GX, P[..., 2] - GZ
    # A heap of coals of every size, lit from within: dark crusts, red bellies, and fire in some of the gaps.
    rng = np.random.default_rng(11)
    wx, wz = x + 0.007 * noise2(x * 42, z * 42, 5), z + 0.007 * noise2(x * 42, z * 42, 15)
    pts, size = rng.uniform((-0.125, -0.125), (0.125, 0.045), (46, 2)), rng.uniform(0.0, 0.016, 46)
    away = np.stack([np.hypot(wx - a, (wz - b) * 1.25) - k for (a, b), k in zip(pts, size)])
    near = np.sort(away, axis=0)
    edge = near[1] - near[0]
    top = pts[away.argmin(0)]
    heap = 0.010 + 0.022 * np.cos(top[..., 0] * 24 + 0.5)
    hot = sm(-0.5, 0.7, noise2(x * 24, z * 24, 31))
    p = Paint(u.shape, COAL[1])
    lick = noise2(x * 30 + 1.5 * noise2(x * 9, z * 14, 3), z * 11, 8) + 9 * np.clip(0.06 - z, -0.05, 0.05)
    p.put(sm(-0.3, 0.45, lick), COAL[2], 0.95).put(sm(0.40, 0.95, lick), COAL[3], 0.95)
    p.put(sm(0.05, 0.11, z) * sm(0.4, -0.5, lick), 0x8a2408, 0.4)
    q = Paint(u.shape, 0xcc4a10)
    q.put(sm(-0.012, 0.010, z - top[..., 1] + 0.4 * (x - top[..., 0]) + 0.006 * noise2(x * 80, z * 80, 1)), 0x34130c, 0.88)
    q.put(noise2(x * 120, z * 120, 7) > 0.75, 0xe0500f, 0.5)
    q.put(sm(0.009, 0.001, edge), COAL[1]).put(sm(0.007, 0.001, edge) * hot, COAL[2]).put(sm(0.004, 0.0005, edge) * hot, COAL[3])
    p.put(sm(-0.003, 0.003, heap - top[..., 1]), q.c)
    return p.c


add('coals', coals, 5, 5, (130, 130), paint_coals, boiler_weights, closed=False, axis=BELLY_IN, ao=0.0, bump=0)


def grate_bar(x):
    h = math.sqrt((GR - 0.040) ** 2 - x * x) + 0.006

    def fn(u, v, fine):
        a = u * 2 * PI + PI / 4
        z = GZ + (v * 2 - 1) * h
        return on_belly(GX + x + 0.0100 * np.cos(a), z, 0.016 + 0.0095 * np.sin(a))
    return fn


def paint_bar(u, v, P, N):
    p = iron(u.shape, P, N, 0x4a4039, 0.1)
    return p.put(sm(0.35, 0.62, np.abs(((u + 0.375) % 1) - 0.5) * 2), 0xf0701c, 0.75).c


for i, x in enumerate((-0.054, 0.0, 0.054)):
    add(f'bar{i}', grate_bar(x), 4, 2, (16, 70), paint_bar, boiler_weights, axis=lambda P: P[:, :-1].mean(1, keepdims=True), ao=0)


def boss(x, z, half, out):
    """A small block on the belly: hinges and the latch."""
    c = np.reshape(on_belly(np.array(x), np.array(z), out), 3)
    return slab(c, half, 5.0, math.asin(x / 0.32))


for i, (x, z, half) in enumerate(((GX + GR + 0.002, GZ + 0.055, (0.026, 0.016, 0.014)), (GX + GR + 0.002, GZ - 0.055, (0.026, 0.016, 0.014)), (GX - GR + 0.002, GZ, (0.030, 0.018, 0.012)))):
    add(f'boss{i}', boss(x, z, half, 0.022), 8, SLAB_V, (34, 26), lambda u, v, P, N: iron(u.shape, P, N, IRON_LIGHT, 0.12).put(v > 0.93, STEEL, 0.6).c, boiler_weights, ao=0.5)

# ---------------------------------------------------------------- the leather strap that holds the great pauldron
STRAP = lambda t: 1.430 + 0.052 * np.sin(t) - 0.010 * np.cos(t)


def strap(u, v, fine):
    t = turn(u)
    z = STRAP(t) + (v - 0.5) * 0.052
    return boiler_at(t, z, np.interp(v, [0, 0.2, 0.8, 1], [0.000, 0.011, 0.012, 0.002]) + (0.0015 * noise2(t * 9, v * 2, 4) if fine else 0))


def paint_strap(u, v, P, N):
    p = leather(Paint(u.shape, LEATHER), P)
    p.put((v < 0.10) | (v > 0.90), 0x2d1a10, 0.7)
    p.put(stitches(u * 110, (v - 0.22) * 0.05, 0.0018) | stitches(u * 110, (v - 0.78) * 0.05, 0.0018), 0xcaa877, 0.85)
    return p.c


add('strap', strap, 18, [0, 0.2, 0.8, 1], (330, 30), paint_strap, boiler_weights, axis=lambda P: P * np.array([0.5, 0.5, 1]))
T_BUCKLE = 0.62
c = np.reshape(boiler_at(np.array(T_BUCKLE), np.array(float(STRAP(T_BUCKLE))), 0.014), 3)
add('strap_buckle', slab(c, (0.030, 0.010, 0.034), 5.0, T_BUCKLE), 8, SLAB_V, (44, 34),
    lambda u, v, P, N: copper(u.shape, P, N, 0.1).put((v > 0.86), 0x3a2315, 0.9).c, boiler_weights)

# ---------------------------------------------------------------- the pressure gauge, on his right breast
G_T, G_Z = -0.66, 1.452
g_c = np.reshape(boiler_at(np.array(G_T), np.array(G_Z)), 3)
G_WAY = unit((-0.50, -0.80, 0.38))
GAUGE = [(0.040, -0.030), (0.042, 0.018), (0.056, 0.022), (0.056, 0.038), (0.046, 0.044), (0.043, 0.034)]


def paint_dial(u, v, P, N):
    x, y = (u * 2 - 1) * np.sqrt(1 - (v * 2 - 1) ** 2 / 2) * 0.044, (v * 2 - 1) * np.sqrt(1 - (u * 2 - 1) ** 2 / 2) * 0.044
    r, a = np.hypot(x, y), np.degrees(np.arctan2(x, y))
    p = Paint(u.shape, 0xe9dfc4)
    p.put((r > 0.029) & (r < 0.038) & (np.abs(every(a, 30)) < 4) & (np.abs(a) < 130), 0x1d1916)
    p.put((r > 0.026) & (r < 0.038) & (a > 65) & (a < 125), 0xb0301a, 0.9)
    n = math.radians(52)
    along, off = x * math.sin(n) + y * math.cos(n), np.abs(x * math.cos(n) - y * math.sin(n))
    p.put((along > -0.010) & (along < 0.034) & (off < 0.0044 - 0.08 * along), 0x1d1916).put(r < 0.006, 0x1d1916)
    p.put(r > 0.0395, 0x3a2a1a, 0.7)
    return p.put(sm(0.0, 0.03, y - 0.5 * x) * 0.5, 0xffffff, 0.35).c


add('gauge', lathe(g_c, G_WAY, GAUGE), 12, len(GAUGE) - 1, (110, 60), lambda u, v, P, N: copper(u.shape, P, N, 0.12, base=0xc08a45), boiler_weights, axis=lambda P: g_c - G_WAY * 0.02, ao=0.4)
add('dial', disc(g_c + G_WAY * 0.036, G_WAY, 0.044), 3, 3, (64, 64), paint_dial, boiler_weights, closed=False, axis=lambda P: g_c, ao=0.0, bump=0)

# ---------------------------------------------------------------- pipes
UPR = (0.2, 0.1, 1)


def paint_pipe(joints):
    def paint(u, v, P, N):
        p = copper(u.shape, P, N, 0.40)
        for j in joints:
            p.put(np.abs(v - j) < 0.035, 0x6b3a22, 0.7).put(np.abs(v - j - 0.012) < 0.010, COPPER_LIGHT, 0.8)
        return p.c
    return paint


def pipe(name, path, r, joints, sides=6, segs=9, size=(26, 120), weights=boiler_weights, ref=UPR):
    add(name, tube(path, [(r, r)] * len(path), ref), sides, segs, size, paint_pipe(joints), weights, ao=0.8)


bp = lambda t, z, off: np.reshape(boiler_at(np.array(float(t)), np.array(float(z)), off), 3)
# From the gauge down his right side to the hoop; and behind, from the foot of the chimney round to his left.
pipe('pipe_side', [bp(-0.80, 1.455, -0.02), bp(-0.98, 1.44, 0.030), bp(-1.16, 1.36, 0.036), bp(-1.20, 1.24, 0.034), bp(-1.20, 1.13, 0.030), bp(-1.20, 1.09, -0.01)], 0.0150, (0.30, 0.86))
pipe('pipe_back', [bp(-2.75, 1.26, -0.02), bp(-2.85, 1.24, 0.034), bp(-3.35, 1.20, 0.040), bp(-3.85, 1.20, 0.038), bp(-4.12, 1.28, 0.038), bp(-4.22, 1.41, 0.034), bp(-4.22, 1.46, -0.01)], 0.0175, (0.14, 0.50, 0.88), segs=9, size=(26, 150))

# The valve wheel stands on the back pipe.
w_c = bp(-3.60, 1.235, 0.085)
W_WAY = unit((0.42, 1.0, 0.18))
add('wheel', lathe(w_c, W_WAY, [(0.047, 0), (0.056, 0.009), (0.066, 0), (0.056, -0.009), (0.047, 0)]), 11, 4, (110, 26),
    lambda u, v, P, N: iron(u.shape, P, N, 0xa23b2a, 0.35).put(sm(0.5, 1.0, noise(P, 70)), IRON_LIGHT, 0.6).c, boiler_weights, ao=0.5)
s0 = unit(np.cross(W_WAY, (0, 0, 1)))
s1 = np.cross(W_WAY, s0)
for i, d in enumerate((s0, s1)):
    add(f'spoke{i}', tube([w_c - d * 0.056, w_c, w_c + d * 0.056], [(0.008, 0.005)] * 3, W_WAY), 4, 1, (14, 40), lambda u, v, P, N: iron(u.shape, P, N, 0x8f3a2a, 0.3).c, boiler_weights, ao=0.4)
add('spindle', tube([w_c + W_WAY * 0.014, w_c, w_c - W_WAY * 0.075], [(0.013, 0.013), (0.013, 0.013), (0.013, 0.013)], (0, 0, 1)), 6, 2, (20, 30), paint_pipe((0.7,)), boiler_weights)

# ================================================================ the waist cloth (Team colour), before and behind
HIP = profile([(0.24, 0.352, 0.330, 0.020), (0.52, 0.308, 0.288, 0.014), (0.78, 0.268, 0.246, 0.016), (0.95, 0.238, 0.212, 0.018), (1.05, 0.216, 0.188, 0.018), (1.10, 0.210, 0.182, 0.020)])
CLOTH = [(0.395, 1.085, 1.12), (0.27, 1.085, 1.66)]  # front, back: hem, top, half its spread round him
RAG = np.array([0.050, 0.012, 0.066, 0.020, 0.0, 0.034, 0.076, 0.016, 0.004, 0.052, 0.020, 0.0, 0.060, 0.030, 0.010, 0.072, 0.034])
SAG = [np.array([0, 0.10, 0.24, 0.40, 0.58, 0.76, 0.90, 1.0])] * 2


def hips(t, z, off=0.0):
    rx, ry, y0 = HIP(z)
    return ring(t, rx + off, ry + off, y0, z)


def folds(a, z, side):
    return 0.5 + 0.5 * np.cos((4 if side == 0 else 6) * PI * a + (0.6 if side else 0.2) + 0.9 * np.sin(z * 4.5 + side))


def waistcloth(side):
    z0, z1, spread = CLOTH[side]

    def fn(u, v, fine):
        a, z = u * 2 - 1, z0 + v * (z1 - z0)
        skirt = sm(1.06, 0.55, z)
        t = a * spread * (0.86 + 0.14 * skirt)
        d = 0.004 + skirt * (0.010 + 0.034 * folds(a, z, side))
        if fine:
            d = d + 0.007 * gauss(z - 0.99, 0.09) * np.cos(34 * t + 3 * np.sin(5 * t))
            d = d + 0.009 * (0.35 + skirt) * noise2(a * 6, z * 2.6, 5 + side * 9) + 0.004 * noise2(a * 18 + z * 6, z * 7, 7)
        rag = np.interp(u, np.linspace(0, 1, 17), RAG if side else 0.7 * RAG[::-1])
        up = sm(z0 + 0.20, z0, z) * (rag * 1.2 + 0.085 * np.abs(a) ** 2.5)
        return hips(t + PI * side, z + up, d)
    return fn


def paint_waistcloth(side):
    z0, z1, spread = CLOTH[side]
    mid, big = (0.735, 0.100) if side == 0 else (0.680, 0.128)

    def paint(u, v, P, N):
        a, z = u * 2 - 1, z0 + v * (z1 - z0)
        rx, ry, _ = HIP(z)
        t = a * spread
        x = a * spread * 0.5 * (rx + ry)
        p = Paint(u.shape, 0xdedede)
        edge = (1 - np.abs(a)) * spread * 0.5 * (rx + ry)
        band = (z > z0 + 0.115) & (z < z0 + 0.185)
        p.put(band, TEAM_DARK).put(band & cogs(x / 0.050, (z - z0 - 0.115) / 0.070), TEAM_LIGHT, 0.95)
        p.put((edge > 0.008) & (edge < 0.020), TEAM_DARK, 0.8)
        # His mark: a spoked cog wheel.
        r, w = np.hypot(x, z - mid) / big, np.arctan2(x, z - mid)
        teeth = 0.80 + 0.17 * sm(-0.25, 0.25, np.cos(10 * w))
        p.put((r < teeth) & (r > 0.60), 0x585858, 0.95)
        p.put((r < 0.34) & (r > 0.13), 0x585858, 0.95).put((r < 0.65) & (r > 0.30) & (np.abs(np.sin(1.5 * w + 0.4)) * r < 0.11), 0x585858, 0.95)
        p.put(sm(0.55, 1.0, noise(P, 55) + 0.4 * noise(P, 170)), 0xdedede, 0.55)
        # A patch sewn on, one corner of each sheet.
        px, pz = x - (0.150 if side else -0.135), z - (0.565 if side else 0.80)
        q = np.maximum(np.abs(px + 0.15 * pz) / 0.042, np.abs(pz - 0.1 * px) / 0.050)
        p.put(q < 1, 0xb0b0b0).put((q < 1) & (q > 0.93), 0x606060, 0.8)
        p.put((q > 0.95) & (q < 1.16) & (((px + pz * 1.7) * 75) % 1 < 0.4), 0xffffff, 0.9)
        cloth(p, P, 0.07)
        p.mul(1 - 0.36 * sm(1.0, 0.6, z) * sm(0.55, 0.0, folds(a, z, side)))
        # Scorches, and soot from the hem up.
        p.put(sm(0.95, 1.5, noise(P, 11) + 0.5 * noise(P, 40)), 0x4c4640, 0.45)
        sooty = sm(z0 + 0.27, z0 + 0.02, z + 0.10 * noise2(u * 9, z * 5, 2) + 0.06 * noise2(u * 44, z * 16, 8))
        return p.put(sooty, 0x3a342e, 0.62).c
    return paint


UPRIGHT = lambda P: P * np.array([0, 0, 1])
add('cloth_front', waistcloth(0), 14, SAG[0], (290, 330), paint_waistcloth(0), robe_weights, closed=False, team=True, axis=UPRIGHT)
add('cloth_back', waistcloth(1), 17, SAG[1], (400, 380), paint_waistcloth(1), robe_weights, closed=False, team=True, axis=UPRIGHT)


def belt(u, v, fine):
    t = turn(u)
    return hips(t, 1.018 + 0.056 * v - 0.012 * np.cos(t), np.interp(v, [0, 0.2, 0.8, 1], [0.004, 0.022, 0.022, 0.004]) + (0.002 * noise2(t * 8, v * 2, 1) if fine else 0))


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, 0x6e462c), P)
    p.put(~cogs(u * 40, (v - 0.12) / 0.76) & (v > 0.12) & (v < 0.88), 0x2f1b10, 0.7)
    return p.put((v < 0.10) | (v > 0.90), 0x2b190f, 0.6).c


add('belt', belt, 18, [0, 0.2, 0.8, 1], (330, 32), paint_belt, robe_weights, axis=lambda P: P * np.array([0.5, 0.5, 1]))


def paint_buckle(u, v, P, N):
    p = copper(u.shape, P, N, 0.08)
    r = np.hypot(P[..., 0], P[..., 2] - 1.032)
    return p.put((r > 0.018) & (r < 0.024), SOOT, 0.7).put(r < 0.010, COPPER_LIGHT, 0.9).c


add('buckle', lathe((0, -0.196, 1.032), (0, -1, 0), [(0.044, -0.01), (0.046, 0.010), (0.038, 0.018), (0.001, 0.016)]), 9, 3, (60, 40), paint_buckle, lambda p: robe_weights(Vector((0, -0.19, 1.03))), axis=lambda P: np.array([0, -0.15, 1.032]))

# The oil can he feeds himself from, at his right hip.
CAN = np.array([-0.262, -0.070, 0.0])
w_can = lambda p: robe_weights(Vector((-0.22, -0.06, 0.92)))


def paint_can(u, v, P, N):
    p = copper(u.shape, P, N, 0.25)
    p.put(np.abs(v - 0.62) < 0.02, SOOT, 0.7)
    return p.put((v > 0.18) & (v < 0.52) & (noise2(u * 9, v * 6, 2) < 0.5), 0xd9c9a0, 0.45).c


add('can', lathe(CAN + (0, 0, 0.885), (-0.10, -0.05, 1), [(0.001, 0.0), (0.050, 0.0), (0.054, 0.012), (0.050, 0.065), (0.014, 0.105), (0.011, 0.150), (0.001, 0.152)], ref=(0, 1, 0)), 9, 6, (90, 70), paint_can, w_can)

# ================================================================ legs


def leg_rivets(P):
    return rivet_row(every(P[..., 2], 0.040), P[..., 1] - 0.006, 0.0065)


LEG = tube([(0.10, 0.004, 0.92), (0.108, 0.002, 0.74), (0.105, 0.0, 0.58), (0.104, 0.002, 0.46), (0.105, 0.010, 0.30), (0.103, 0.006, 0.16), (0.102, 0.006, 0.07)],
           [(0.078, 0.082), (0.094, 0.098), (0.078, 0.082), (0.086, 0.090), (0.104, 0.108), (0.088, 0.092), (0.070, 0.076)], (0, 1, 0))


def paint_leg(u, v, P, N):
    z = P[..., 2]
    p = iron(u.shape, P, N, 0x776d62, 0.26)
    for q in (0.215, 0.400):
        p.put(np.abs(z - q) < 0.0035, SOOT, 0.8).put(np.abs(z - q - 0.008) < 0.005, STEEL, 0.45)
    for q in (0.236, 0.380):
        p.put(rivet_row(every(u * 0.62, 0.62 / 14), z - q, 0.0068), STEEL, 0.75)
    p.put(np.abs(z - 0.31) < 0.062, IRON_LIGHT, 0.18)
    p.put(z > 0.60, 0x3d3631, 0.55)
    return dirt(p, P, 0.36, 0x463a2f, 0.7).c


add('leg', LEG, 10, [0, 0.22, 0.42, 0.55, 0.74, 0.90, 1], (170, 190), paint_leg, bc.leg_weights, mirror=True)

KNEE = [(0.074, -0.012), (0.080, 0.014), (0.068, 0.034), (0.036, 0.048), (0.001, 0.052)]


def paint_knee(u, v, P, N):
    p = copper(u.shape, P, N, 0.30)
    p.put(v < 0.25, 0x6b3a22, 0.6).put(np.abs(v - 0.27) < 0.03, COPPER_LIGHT, 0.7)
    return p.put(rivet_row(((u * 8) % 1 - 0.5) * 0.055, (v - 0.44) * 0.10, 0.0075), COPPER_LIGHT, 0.85).put(v > 0.86, 0x6b3a22, 0.5).c


add('knee', lathe((0.106, -0.058, 0.520), (0.05, -1, 0.16), KNEE, squash=1.12), 10, len(KNEE) - 1, (90, 66), paint_knee, bc.leg_weights, mirror=True, axis=lambda P: np.array([0.106, 0, 0.52]))


def paint_boot(u, v, P, N):
    p = iron(u.shape, P, N, 0x574e46, 0.22)
    y, z = P[..., 1], P[..., 2]
    p.put(y < -0.115, IRON_LIGHT, 0.65)
    p.put(np.abs(y + 0.115) < 0.003, SOOT, 0.8).put(np.abs(y + 0.123) < 0.004, STEEL, 0.6)
    p.put(rivet_row(every(np.arctan2(P[..., 0] - 0.104, z - 0.02) * 0.07, 0.024), y + 0.100, 0.0072), STEEL, 0.8)
    p.put(z < 0.018, SOOT, 0.8).put(np.abs(z - 0.022) < 0.004, STEEL, 0.4)
    return dirt(p, P, 0.12, 0x463a2f, 0.7).c


M.feet(paint_boot, width=2.0, length=1.17, height=1.62, size=(150, 110))
M.pieces[-1].weights = lambda p: bc.blend({'foot_L': 1}, {'shin_L': 1}, 0.35 * bc.smooth(0.12, 0.19, p.z))

# ================================================================ his left arm: the giant one


def paint_upper(u, v, P, N):
    p = leather(Paint(u.shape, 0x4e3b2d), P)
    return p.mul(0.62 + 0.50 * np.abs(np.sin(P[..., 0] * PI / 0.026))).c


add('upper_big', tube([(0.15, 0, 1.51), (0.30, 0, 1.52), (0.44, 0, 1.52), (0.52, 0, 1.52)], [(0.075, 0.075), (0.074, 0.074), (0.078, 0.078), (0.080, 0.080)], (0, 0, 1)), 10, 4, (110, 90), paint_upper, arm_weights)

# From the elbow to the wrist: a belled mouth, a barrel, a copper cuff.
GAUNT = [(0.040, 0.452), (0.100, 0.456), (0.118, 0.470), (0.114, 0.492), (0.104, 0.500), (0.126, 0.545), (0.136, 0.600), (0.128, 0.655), (0.110, 0.694), (0.118, 0.698), (0.114, 0.738), (0.094, 0.750), (0.030, 0.748)]
gk = 1 / (len(GAUNT) - 1)


def gaunt_rivets(u, x):
    ang = u * 2 * PI
    return np.clip(rivet_row(every(u, 1 / 16) * 0.78, x - 0.520, 0.0078) + rivet_row(every(u, 1 / 16) * 0.74, x - 0.677, 0.0078)
                   + sum(rivet_row(every(x, 0.030), np.arcsin(np.sin(ang - q)) * 0.13 + 9 * (np.cos(ang - q) < 0), 0.0065) * (x > 0.53) * (x < 0.665) for q in (0.9, 2.6, 4.7)), 0, 1)


gauntlet_base = lathe((0, 0, 1.520), (1, 0, 0), GAUNT)


def paint_gauntlet(u, v, P, N):
    x = P[..., 0]
    p = iron(u.shape, P, hang(N, 1) * 0.4 + 0.6 * N, IRON_LIGHT, 0.14, 1.15)
    ang = u * 2 * PI
    for q in (0.9, 2.6, 4.7):
        p.put((np.abs(np.arcsin(np.sin(ang - q + 0.10))) < 0.02) & (np.cos(ang - q) > 0) & (x > 0.50), SOOT, 0.65)
    p.put(sm(0.4, 1.0, noise2(ang * 5, x * 9, 3)) * (x > 0.5), RUST, 0.4)
    # A long gouge with bright lips.
    cut = np.abs(x - 0.60 - 0.05 * (ang - 1.6)) / (0.005 * sm(0.75, 0.1, np.abs(ang - 1.6)) + 1e-6)
    p.put((cut < 1) & (x > 0.52), STEEL, 0.9).put((cut < 0.45) & (x > 0.52), SOOT, 0.9)
    p.put(sm(0, 0.5, gaunt_rivets(u, x)), STEEL, 0.75)
    cop = (v < 4 * gk) | (v > 8 * gk)
    q = copper(u.shape, P, N, 0.30)
    b0, b1 = 9 * gk, 10 * gk
    q.put((v > b0) & (v < b1) & ~cogs(u * 22, (v - b0) / gk), 0x5b2c18, 0.75)
    q.put((np.abs(v - b1) < 0.008) | (np.abs(v - 2 * gk) < 0.010), COPPER_LIGHT, 0.8)
    p.put(cop, q.c)
    p.put((np.abs(v - 4 * gk) < 0.012) | (np.abs(v - 8 * gk) < 0.012), SOOT, 0.75)
    return p.put((v < 0.9 * gk) | (v > 11.3 * gk), SOOT, 0.8).c


def gauntlet(u, v, fine):
    P = gauntlet_base(u, v, fine)
    ang, x = u * 2 * PI, P[..., 0]
    k = 1 - 0.10 * gauss(ang - 3.6, 0.6) * gauss(x - 0.61, 0.05)
    if fine:
        k = k + 0.030 * gaunt_rivets(u, x) + 0.016 * noise2(np.sin(ang) * 3, np.cos(ang) * 3 + x * 26, 6)
    P[..., 1] *= k
    P[..., 2] = 1.520 + (P[..., 2] - 1.520) * k
    return P


add('gauntlet', gauntlet, 14, len(GAUNT) - 1, (300, 210), paint_gauntlet, lambda p: {'forearm_L': 1.0}, axis=lambda P: np.stack([np.clip(P[..., 0], 0.48, 0.72), 0 * P[..., 0], 0 * P[..., 0] + 1.52], -1))

# ---------------------------------------------------------------- the pauldron: enamelled plate in the Team colour, over a second one
PAULD = [(0.001, 0.090), (0.092, 0.098), (0.160, 0.135), (0.204, 0.195), (0.222, 0.262), (0.220, 0.322), (0.212, 0.350), (0.196, 0.348)]
LAME = [(0.180, 0.322), (0.204, 0.362), (0.202, 0.415), (0.188, 0.452), (0.176, 0.450), (0.120, 0.400)]


def shoulder(rows):
    k = np.linspace(0, 1, len(rows))
    f = [PchipInterpolator(k, np.array(q, float)) for q in zip(*rows)]

    def fn(u, v, fine):
        a = u * 2 * PI
        r, x = f[0](v), f[1](v)
        s = np.sin(a)
        if fine:
            r = r + (r > 0.03) * (0.004 * noise2(np.sin(a) * 3, np.cos(a) * 3 + x * 18, 7) + 0.0015 * noise2(np.sin(a) * 10, np.cos(a) * 10 + x * 60, 8))
        r = r * (1 - 0.06 * gauss(a - 0.9, 0.45) * gauss(x - 0.24, 0.05))
        # Full on top, flat against the ribs, and dipping lower at the outside.
        return xyz(x + 0.05 * r * np.maximum(s, 0), 0.010 + r * 0.98 * np.cos(a), 1.515 + r * s * np.where(s < 0, 0.72, 1.0))
    return fn


def pauldron_weights(p):
    return bc.blend({'spine': 1}, {'upperArm_L': 1}, 0.55 + 0.35 * bc.smooth(0.10, 0.20, p.x))


def paint_enamel(rows, lip):
    def paint(u, v, P, N):
        L = hang(N, 1)
        k = v * (len(rows) - 1)
        p = Paint(u.shape, 0xd2d2d2)
        p.mul(0.86 + 0.20 * sm(-0.6, 0.7, L[..., 2]) + 0.20 * gauss(L[..., 2] - 0.62, 0.16))
        p.mul(1 + 0.05 * noise(P, 18))
        if lip:  # A pale ring and his mark, worn
            p.put(np.abs(k - 3.55) < 0.05, 0xffffff, 0.75)
        # Chips: bare metal with a bright lip, thickest at the edges.
        edge = 0.42 * sm(0.70, 0.95, v) + 0.18 * sm(0.30, 0.10, v) + 0.10
        n = 0.75 * noise(P, 21) + 0.55 * noise(P, 75) + edge
        p.put(sm(0.62, 0.68, n), 0xffffff, 0.8).put(sm(0.70, 0.75, n), 0x4c4843, 0.95)
        p.put(sm(0.95, 1.3, n), 0x7d756c, 0.7)
        # Long scrapes and soot run down.
        p.put(noise(P * np.array([0.12, 1, 1]), 95) > 1.0, 0xffffff, 0.45)
        return p.put(sm(0.3, 1.1, noise2(u * 22, v * 3, 11)) * sm(0.2, 0.9, v), 0x4c4640, 0.38).c
    return paint


SHOULDER = lambda P: np.array([0.27, 0, 1.47])
add('pauldron', shoulder(PAULD), 16, len(PAULD) - 1, (330, 210), paint_enamel(PAULD, True), pauldron_weights, team=True, axis=SHOULDER)
add('lame', shoulder(LAME), 16, len(LAME) - 1, (300, 90), paint_enamel(LAME, False), pauldron_weights, team=True, axis=SHOULDER)


def rim(name, rows, n):
    def paint(u, v, P, N):
        p = iron(u.shape, P, hang(N, 1), IRON_LIGHT, 0.14, 1.1)
        p.put(rivet_row(((u * n) % 1 - 0.5) * 1.3 / n, (v - 0.5) * 0.036, 0.0095), STEEL, 0.9)
        p.put(np.abs(rivet_row(((u * n) % 1 - 0.5) * 1.3 / n, (v - 0.5) * 0.036, 0.0110) - 0.18) < 0.16, SOOT, 0.5)
        return p.put((v < 0.12) | (v > 0.92), SOOT, 0.6).c
    add(name, shoulder(rows), 16, len(rows) - 1, (300, 26), paint, pauldron_weights, axis=SHOULDER, ao=0.7)


rim('rim', [(0.221, 0.314), (0.231, 0.319), (0.225, 0.352), (0.205, 0.356)], 18)
rim('rim_lame', [(0.198, 0.424), (0.209, 0.428), (0.199, 0.460), (0.178, 0.460)], 16)

# ================================================================ his right arm: pipes and a bellows
R = lambda name, fn, us, vs, size, paint, weights, **k: add(name, on_right(fn), us, vs, size, paint, right_weights(weights), **k)
ALONG = lambda P: np.stack([P[..., 0], 0 * P[..., 0], 0 * P[..., 0] + 1.52], -1)
JOINT = [(0.001, 0.105), (0.066, 0.118), (0.092, 0.160), (0.096, 0.205), (0.080, 0.250), (0.060, 0.262), (0.055, 0.262)]


def paint_joint(u, v, P, N):
    p = copper(u.shape, P, hang(N, -1), 0.40)
    p.put(np.abs(v - 0.62) < 0.02, SOOT, 0.7).put(np.abs(v - 0.60) < 0.012, COPPER_LIGHT, 0.7)
    return p.put(rivet_row(((u * 12) % 1 - 0.5) * 0.045, (v - 0.50) * 0.20, 0.0075), COPPER_LIGHT, 0.85).c


R('joint', lathe((0, 0, 1.515), (1, 0, 0), JOINT), 12, len(JOINT) - 1, (150, 90), paint_joint, lambda p: bc.blend({'spine': 1}, {'upperArm_L': 1}, 0.55 + 0.35 * bc.smooth(0.10, 0.20, p.x)),
  axis=lambda P: np.array([-0.18, 0, 1.51]))


def paint_rod(u, v, P, N):
    p = iron(u.shape, P, hang(N, -1), IRON, 0.22)
    x = np.abs(P[..., 0])
    for q in (0.275, 0.665):
        p.put(np.abs(x - q) < 0.012, STEEL, 0.4).put(np.abs(np.abs(x - q) - 0.014) < 0.002, SOOT, 0.8)
    return p.c


R('rod', tube([(0.24, 0, 1.52), (0.32, 0, 1.52), (0.40, 0, 1.52), (0.425, 0, 1.52)], [(0.044, 0.044), (0.039, 0.039), (0.040, 0.040), (0.040, 0.040)], (0, 0, 1)), 8, 2, (70, 70), paint_rod, arm_weights, axis=ALONG)
R('rod_fore', tube([(0.59, 0, 1.52), (0.65, 0, 1.52), (0.72, 0, 1.52)], [(0.038, 0.038), (0.034, 0.034), (0.036, 0.036)], (0, 0, 1)), 8, 1, (70, 50), paint_rod, arm_weights, axis=ALONG)

PLEATS = 4
BELLOWS = [(0.040, 0.392), (0.062, 0.396), (0.062, 0.412)] + [q for i in range(PLEATS) for q in ((0.046, 0.418 + 0.042 * i), (0.072 + 0.004 * math.sin(PI * i / (PLEATS - 1)), 0.439 + 0.042 * i))] + [(0.046, 0.588), (0.060, 0.594), (0.060, 0.610), (0.036, 0.614)]
bk = 1 / (len(BELLOWS) - 1)


def paint_bellows(u, v, P, N):
    r = np.interp(v, np.linspace(0, 1, len(BELLOWS)), [b[0] for b in BELLOWS])
    p = leather(Paint(u.shape, 0x8d5f3c), P)
    p.mul(0.50 + 0.62 * sm(0.046, 0.070, r)).put(sm(0.066, 0.072, r), 0xcf9f6e, 0.65)
    p.put((v < 2.6 * bk) | (v > 1 - 3.4 * bk), copper(u.shape, P, N, 0.2).c)
    return p.c


R('bellows', lathe((0, 0, 1.52), (1, 0, 0), BELLOWS), 9, len(BELLOWS) - 1, (130, 140), paint_bellows, arm_weights, axis=ALONG)

CUFF = [(0.034, 0.690), (0.050, 0.692), (0.056, 0.700), (0.058, 0.726), (0.050, 0.732), (0.046, 0.764), (0.034, 0.774)]


def paint_cuff(u, v, P, N):
    p = copper(u.shape, P, N, 0.25)
    p.put((v > 0.36) & (v < 0.50) & ~cogs(u * 13, (v - 0.34) / 0.16), 0x5b2c18, 0.7)
    return p.put(np.abs(v - 0.66) < 0.03, SOOT, 0.7).put(np.abs(v - 0.34) < 0.02, COPPER_LIGHT, 0.7).c


R('cuff', lathe((0, 0, 1.52), (1, 0, 0), CUFF), 9, len(CUFF) - 1, (110, 60), paint_cuff, lambda p: bc.blend({'forearm_L': 1}, {'hand_L': 1}, bc.smooth(0.745, 0.785, p.x)), axis=ALONG)
R('pipe_arm', tube([(0.215, -0.050, 1.56), (0.27, -0.062, 1.572), (0.36, -0.052, 1.565), (0.40, -0.030, 1.545)], [(0.012, 0.012)] * 4, (0, 0, 1)), 5, 4, (20, 70), paint_pipe((0.45,)), arm_weights)
R('pipe_fore', tube([(0.605, -0.030, 1.545), (0.635, -0.050, 1.556), (0.685, -0.052, 1.556), (0.712, -0.036, 1.545)], [(0.0105, 0.0105)] * 4, (0, 0, 1)), 5, 4, (20, 50), paint_pipe((0.5,)), arm_weights)

# ================================================================ hands: one great, one small


def paint_hand(u, v, P, N):
    p = iron(u.shape, P, N, 0x8d8377, 0.12)
    lame = (v * 5.0) % 1.0
    p.put(sm(0.16, 0.04, lame), SOOT, 0.85)
    return p.put(gauss(lame - 0.28, 0.08), STEEL, 0.5).c


for name, size, wrap, bone in (('big_', 1.62, lambda f: f, 'hand_L'), ('small_', 1.16, on_right, 'hand_R')):
    H = Model(name)
    H.hands(paint_hand, size=size, segs=4)
    for q in H.pieces:
        add(name + q.name, wrap(q.fn), q.us, q.vs, q.size, q.paint, bc.rigid(bone))

# ================================================================ the chimney
# A straight, stiff stovepipe behind the shoulder, flaring to its mouth like a locomotive's: bent or ribbed, it looked like a third arm.
CH = [(-0.196, 0.180, 1.200), (-0.222, 0.215, 1.330), (-0.250, 0.236, 1.470), (-0.275, 0.246, 1.600), (-0.298, 0.250, 1.722)]
CH_R = [(0.078, 0.078), (0.080, 0.080), (0.084, 0.084), (0.091, 0.091), (0.101, 0.101)]
chimney_base = tube(CH, CH_R, (0, 1, 0))
BANDS = (0.46, 0.76)  # where its lengths of pipe are clamped together


def chimney(u, v, fine):
    if not fine:
        return chimney_base(u, v, fine)
    return displaced(chimney_base, lambda u, v, P, fine: 0.0035 * noise2(np.sin(u * 2 * PI) * 3, np.cos(u * 2 * PI) * 3 + v * 9, 2))(u, v, fine)


def paint_chimney(u, v, P, N):
    p = copper(u.shape, P, N, 0.48)
    seam = np.abs(((u + 0.25) % 1) - 0.5)
    p.put(seam < 0.012, 0x4a2414, 0.8).put(rivet_row((seam - 0.035) * 0.55, ((v * 16) % 1 - 0.5) * 0.033, 0.0055), COPPER_LIGHT, 0.8)
    for b in BANDS:
        p.put(gauss(v - b, 0.045), SOOT, 0.45)
    return p.put(sm(0.72, 1.0, v + 0.10 * noise(P, 24)), SOOT, 0.72).c


def paint_band(u, v, P, N):
    p = iron(u.shape, P, N, 0x5a5048, 0.3)
    return p.put(rivet_row(((u * 10) % 1 - 0.5) * 0.06, (v - 0.5) * 0.09, 0.0075), STEEL, 0.8).c


SPINE = bc.rigid('spine')
add('chimney', chimney, 12, 3, (230, 190), paint_chimney, SPINE)
for i, b in enumerate(BANDS):
    near = [chimney_base(np.linspace(0, 1, 13)[:-1], np.full(12, x), False) for x in (b - 0.02, b, b + 0.02)]
    at, way = near[1].mean(0), unit(near[2].mean(0) - near[0].mean(0))
    r = float(np.linalg.norm(near[1] - at, axis=-1).mean())
    add(f'band{i}', lathe(at, way, [(r - 0.004, -0.024), (r + 0.013, -0.018), (r + 0.013, 0.018), (r - 0.004, 0.024)]), 12, 3, (150, 24), paint_band, SPINE, axis=lambda P, at=at: at)
MOUTH, M_WAY = np.array(CH[-1]), unit((-0.16, 0.0, 1))


def paint_mouth(u, v, P, N):
    p = iron(u.shape, P, N, 0x4a423b, 0.3)
    p.put(np.abs(v - 0.5) < 0.05, STEEL, 0.35)
    return p.put(sm(0.70, 1.0, v), 0xb2430f, 0.75).c


add('mouth', lathe(MOUTH, M_WAY, [(0.101, -0.054), (0.120, -0.046), (0.127, 0.004), (0.101, 0.004), (0.076, -0.030), (0.001, -0.040)]), 12, 5, (150, 50), paint_mouth, SPINE, axis=lambda P: MOUTH - M_WAY * 0.05, ao=0.3)
# Its cap, knocked crooked.
C_WAY = unit((-0.46, -0.16, 1))
C_AT = MOUTH + (0.006, 0, 0.058)


def paint_cap(u, v, P, N):
    p = iron(u.shape, P, N, 0x5a5048, 0.34)
    p.put(v > 0.60, SOOT, 0.88).put(np.abs(v - 0.50) < 0.06, STEEL, 0.5)
    seam = np.abs(((u * 8) % 1) - 0.5)
    return p.put((seam < 0.03) & (v < 0.5), 0x4a2414, 0.7).c


add('cap', lathe(C_AT, C_WAY, [(0.001, 0.030), (0.060, 0.018), (0.120, -0.004), (0.118, -0.012), (0.001, 0.006)], bend=lambda a, r, h: 0.10 * (r - 0.06) * (r > 0.07) * np.cos(3 * a)), 12, 4, (150, 70), paint_cap, SPINE,
    axis=lambda P: C_AT + C_WAY * 0.005)
for i, deg in enumerate((20, 140, 260)):
    a = math.radians(deg)
    d = np.array([math.cos(a), math.sin(a), 0]) * 0.104
    add(f'strut{i}', tube([MOUTH + d - (0, 0, 0.01), MOUTH + d * 0.95 + (0, 0, 0.02), C_AT + d * 0.8 + (0, 0, 0.012)], [(0.007, 0.007)] * 3, d), 3, 1, (10, 20), lambda u, v, P, N: Paint(u.shape, IRON_DARK).c, SPINE, ao=0)

# ================================================================ the head: a kettle with two round eyes
HEAD = profile([(1.530, 0.094, 0.090, 0.094), (1.570, 0.112, 0.112, 0.112), (1.615, 0.128, 0.126, 0.130), (1.665, 0.133, 0.130, 0.138), (1.715, 0.128, 0.124, 0.134), (1.745, 0.104, 0.108, 0.098), (1.785, 0.080, 0.080, 0.084)])
EYE = (0.0500, 1.6850)
head_w = bc.rigid('head')


def head_at(t, z, off=0.0):
    w, f, b = HEAD(z)
    r = np.where(np.cos(t) > 0, f, b)
    # A heavy lower jaw that juts, as if always about to sigh.
    jaw = 0.030 * gauss(z - 1.588, 0.026) * sm(0.25, 0.95, np.cos(t))
    return xyz((w + off) * np.sin(t), 0.002 - (r + off + jaw) * np.cos(t), z)


def jaw_slots(t, z):
    x = t * 0.125
    return (np.abs(every(x, 0.0175)) < 0.0046) & (np.abs(x) < 0.058) & (np.abs(z - 1.596 + 0.12 * np.abs(x)) < 0.0170 - 0.10 * np.abs(x))


def head(u, v, fine):
    t, z = turn(u), 1.530 + v * 0.212
    off = 0.0
    if fine:
        off = 0.0032 * noise2(np.sin(t) * 3, np.cos(t) * 3 + z * 22, 3) + 0.003 * sm(1.624, 1.628, z) - 0.0025 * gauss(np.abs(t) - 1.35, 0.022)
        off = off + 0.0035 * head_rivets(t, z)
    return head_at(t, z, off)


def head_rivets(t, z):
    return np.clip(rivet_row(every(t, 2 * PI / 26) * 0.128, z - 1.638, 0.0052) * (np.abs(t) > 0.62) + rivet_row(every(z - 1.65, 0.028), (np.abs(t) - 1.46) * 0.13, 0.0052) * (z > 1.64), 0, 1)


def paint_head(u, v, P, N):
    t, z = turn(u), 1.530 + v * 0.212
    p = iron(u.shape, P, N, 0xb3a898, 0.12, 0.9)
    p.put(z < 1.626, IRON, 0.40)
    p.put((np.abs(z - 1.6255) < 0.0018) | ((np.abs(np.abs(t) - 1.35) * 0.13 < 0.0018) & (z > 1.626)), SOOT, 0.75)
    p.put(sm(0, 0.5, head_rivets(t, z)), STEEL, 0.85)
    slot = jaw_slots(t, z)
    p.put(sm(0.030, 0.0, np.abs(z - 1.594)) * sm(0.62, 0.35, np.abs(t)), 0xff9a4a, 0.22)
    p.put(slot, 0x2a0e07).put(slot * sm(1.606, 1.582, z), 0xff8420, 0.95)
    # Tears of rust from under the eyes, soot over them.
    x = np.abs(t) * 0.125
    tear = gauss(x - 0.056 - 0.004 * np.sin(z * 90), 0.0085) * sm(1.575, 1.60, z) * sm(1.675, 1.655, z) * (np.cos(t) > 0)
    p.put(tear, RUST, 0.62).put(gauss(x - 0.055, 0.0035) * tear, 0x4a2414, 0.4)
    p.put(sm(1.715, 1.755, z + 0.012 * noise(P, 40)), SOOT, 0.45)
    p.put(sm(0.5, 1.1, noise2(t * 7, z * 9, 14)), RUST, 0.30)
    return p.c


add('head', head, 18, [0, 0.12, 0.23, 0.35, 0.52, 0.72, 0.90, 1.0], (400, 180), paint_head, head_w, ao=0.35, bump=0.7)

eye_c = np.reshape(head_at(np.array(0.40), np.array(EYE[1])), 3)
E_WAY = unit((0.20, -1, -0.02))
EYE_ROWS = [(0.036, -0.020), (0.0385, 0.010), (0.0370, 0.018), (0.0285, 0.019), (0.0262, 0.004)]


def paint_eye(u, v, P, N):
    p = copper(u.shape, P, N, 0.14)
    p.put(rivet_row(((u * 8) % 1 - 0.5) * 0.026, (v - 0.62) * 0.036, 0.0042), COPPER_LIGHT, 0.9)
    return p.put(v > 0.80, SOOT, 0.6).c


def paint_glass(u, v, P, N):
    d = P - eye_c
    x, z = d[..., 0], d[..., 2]
    p = Paint(u.shape, 0x5a1c08)
    glow = np.hypot(x, z + 0.005)
    p.put(sm(0.027, 0.012, glow), 0xf07a18).put(sm(0.018, 0.007, glow), 0xffc24a).put(sm(0.0095, 0.004, glow), 0xfff0b4)
    p.put(np.hypot(x, z) > 0.0235, 0x2a0e07, 0.7)
    # An iron shutter, let down at the outer corner: he is sad about something.
    lid = z - 0.0050 + 0.42 * x + 6.0 * x * x
    p.put(lid > 0, iron(u.shape, P, N, 0x9a8f81, 0.1).mul(0.75 + 9 * np.clip(lid, 0, 0.02)).c)
    return p.put(np.abs(lid) < 0.0018, 0x1d1210).put(np.abs(lid - 0.0036) < 0.0012, STEEL, 0.8).c


FACE_IN = lambda P: eye_c - E_WAY * 0.02
add('eye', lathe(eye_c, E_WAY, EYE_ROWS), 12, len(EYE_ROWS) - 1, (120, 60), paint_eye, head_w, mirror=True, axis=FACE_IN, ao=0.0, bump=0.6)
add('glass', disc(eye_c + E_WAY * 0.007, E_WAY, 0.0275, 0.003), 3, 3, (84, 84), paint_glass, head_w, closed=False, mirror=True, axis=FACE_IN, ao=0.0, bump=0)

# Bolts for ears.
add('ear', lathe((0.128, 0.004, 1.668), (1, 0, 0.05), [(0.030, -0.012), (0.031, 0.012), (0.020, 0.020), (0.018, 0.034), (0.001, 0.036)]), 6, 4, (50, 36), lambda u, v, P, N: copper(u.shape, P, N, 0.35).put(np.abs(v - 0.5) < 0.05, SOOT, 0.6).c, head_w, mirror=True,
    axis=lambda P: np.array([0.12, 0, 1.668]))

# ---------------------------------------------------------------- the funnel he wears for a hat, trodden on
H_WAY = unit((0.10, 0.20, 1))
H_AT = np.array([0.0, 0.014, 1.746])
HAT = [(0.118, -0.018), (0.142, -0.024), (0.147, -0.018), (0.140, 0.010), (0.100, 0.026), (0.056, 0.046), (0.036, 0.062), (0.030, 0.088), (0.034, 0.094), (0.024, 0.094), (0.001, 0.074)]


def hat(u, v, fine):
    # Its spout is knocked over to one side.
    P = hat_base(u, v, fine)
    h = (P - H_AT) @ H_WAY
    k = np.clip(h - 0.045, 0, 1)
    return P + np.stack([0.75 * k, 0.35 * k, -5.0 * k * k * 0.5], -1)


def hat_bend(a, r, h):
    return (r > 0.09) * (r - 0.09) * (0.16 * np.cos(2 * a + 0.6) + 0.12 * np.sin(3 * a)) - 0.006 * gauss(r - 0.085, 0.035) * gauss(np.arcsin(np.sin((a - 4.2) / 2)) * 2, 0.55)


def paint_hat(u, v, P, N):
    k = v * (len(HAT) - 1)
    p = copper(u.shape, P, N, 0.42, 1.2)
    p.put(k < 1.0, SOOT, 0.55)
    p.put(np.abs(k - 1.6) < 0.35, COPPER_LIGHT, 0.55).put(np.abs(k - 3.05) < 0.07, SOOT, 0.6)
    p.put(rivet_row(((u * 20) % 1 - 0.5) * 0.045, (k - 2.55) * 0.030, 0.0062), COPPER_LIGHT, 0.9)
    p.put(np.abs(k - 6.0) < 0.10, SOOT, 0.7)
    p.put((np.abs(u - 0.30) < 0.006) & (k > 3) & (k < 6), SOOT, 0.7)
    return p.put(k > 9.1, SOOT, 0.9).c


hat_base = lathe(H_AT, H_WAY, HAT, ref=(0, 1, 0), bend=hat_bend)
add('hat', hat, 15, len(HAT) - 1, (260, 100), paint_hat, head_w, axis=lambda P: H_AT + H_WAY * 0.012, ao=0.6)

# The ring it used to hang by.
RING_AT = H_AT + (0.139, 0.030, -0.018)
add('hat_ring', lathe(RING_AT + (0.016, 0.004, -0.004), (0.15, 1, 0.2), [(0.013, 0), (0.018, 0.005), (0.023, 0), (0.018, -0.005), (0.013, 0)]), 7, 4, (40, 16), lambda u, v, P, N: copper(u.shape, P, N, 0.3).c, head_w, ao=0.3)

result = M.finish()
