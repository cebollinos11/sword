"""
Generates the Sultan's Guard Body (`guard`): the huge man at the throne room door, who has not said a word in twenty years. An enormous
wound turban with a ruby and a plume, a great black moustache curling past his cheeks, a bare chest under an open embroidered vest, and
balloon trousers (Team colour) held by the widest sash in the palace.

    python art/build_guard.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('guard')
add = M.add

# ---- colours (sRGB)
SKIN, SKIN_DARK, SKIN_LIGHT = 0x9a6544, 0x54301f, 0xc99468
LINEN, LINEN_DARK, LINEN_LIGHT = 0xdccfb2, 0x84705a, 0xf8f0dc
NIGHT, NIGHT_DARK, NIGHT_LIGHT = 0x263c40, 0x101c20, 0x5a8280
SAFFRON, SAFFRON_DARK, SAFFRON_LIGHT = 0xc48a34, 0x663c16, 0xf0c878
GOLD, GOLD_DARK, GOLD_LIGHT = 0xd0a044, 0x5e4018, 0xffe9a6
RUBY, RUBY_LIGHT = 0xb01c30, 0xff9a98
BLACK = (0x231a1a, 0x0b0808, 0x5a4642)
HEAD = bc.rigid('head')
INSIDE = lambda P: P * np.array([0, 0, 1.0])


def gold(p, P, N):
    return metal(p, P, N, 1.0, dents=0.7).put(sm(0.4, 1.1, noise(P, 45)), GOLD_DARK, 0.30)


def folds(p, P, N, dark, light, amount=0.45):
    return p.put(sm(0.05, 0.9, N[..., 2]), light, amount).put(sm(-0.05, -0.8, N[..., 2]), dark, amount)


def trim(p, mask, s, t, ground=NIGHT_DARK, line=GOLD):
    """The cast's trim as the palace wears it: a scrolling gold vine between two cords."""
    t = np.clip(t, 0, 1)
    p.put(mask, ground).put(mask & vine(s, np.clip((t - 0.18) / 0.64, 0, 1)) & (t > 0.18) & (t < 0.82), line, 0.95)
    return p.put(mask & ((t < 0.12) | (t > 0.88)), line, 0.95)


def hide(shape, P):
    p = skin(Paint(shape, SKIN), P, 0.7, 0x9a4c34)
    return p.put(sm(0.2, 1.1, fbm(P, 14)), SKIN_LIGHT, 0.18)


def scar(p, off, along, length, width=0.0035):
    w = width * np.clip(1 - (along / length) ** 2, 0, 1) ** 0.5 + 1e-6
    on = np.abs(along) < length
    return p.put(on * sm(2.4, 1.2, np.abs(off) / w), SKIN_DARK, 0.6).put(on * sm(1.1, 0.7, np.abs(off) / w), 0xd8a688, 0.9)


# ================================================================ trunk: a barrel of a chest over a solid belly
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.98, 0.184, 0.150, -0.004), (1.06, 0.180, 0.152, -0.008), (1.14, 0.178, 0.150, -0.008), (1.24, 0.186, 0.146, -0.002), (1.34, 0.206, 0.152, 0.004), (1.43, 0.212, 0.146, 0.010),
    (1.50, 0.190, 0.120, 0.014), (1.55, 0.135, 0.098, 0.014), (1.60, 0.092, 0.086, 0.010), (1.645, 0.080, 0.078, 0.006)])
Z0, Z1 = 1.00, 1.64


def trunk_at(t, z, off=0.0):
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx + off, ry + off, y0, z)
    x = np.abs(P[..., 0])
    front = sm(0.0, 0.45, np.cos(t))
    P[..., 1] -= front * (0.030 * gauss(x - 0.090, 0.068) * gauss(z - 1.400, 0.055) + 0.016 * gauss(x, 0.11) * gauss(z - 1.13, 0.085))
    P[..., 1] += 0.012 * sm(0.0, 0.45, -np.cos(t)) * gauss(x - 0.095, 0.05) * gauss(z - 1.46, 0.06)
    return P


def trunk(u, v, fine):
    t, z = turn(u), Z0 + v * (Z1 - Z0)
    d = 0.0
    if fine:
        x, front = 0.205 * np.abs(np.sin(t)), sm(0.0, 0.4, np.cos(t))
        d = -0.010 * gauss(x, 0.009) * front * sm(1.18, 1.26, z) * sm(1.50, 1.46, z) - 0.010 * gauss(z - 1.340 - 0.30 * np.maximum(x - 0.10, 0) - 0.02 * gauss(x, 0.02), 0.010) * front * sm(0.185, 0.16, x)
        d = d - 0.0060 * gauss(z - 1.255 - 0.05 * x, 0.009) * front * sm(0.12, 0.08, x) - 0.012 * gauss(np.hypot(x, (z - 1.158) * 0.8), 0.006) * front
        d = d + 0.004 * gauss(z - 1.522 - 0.12 * x, 0.008) * front * sm(0.02, 0.05, x) * sm(0.17, 0.12, x)
        d = d + 0.002 * noise2(t * 8, z * 30, 3)
    return trunk_at(t, z, d)


def paint_trunk(u, v, P, N):
    X, z, t = P[..., 0], P[..., 2], turn(u)
    x, front = np.abs(X), P[..., 1] < 0
    p = hide(u.shape, P)
    pec = z - 1.340 - 0.30 * np.maximum(x - 0.10, 0) - 0.02 * gauss(x, 0.02)
    p.put(front * gauss(pec, 0.011) * sm(0.185, 0.16, x), SKIN_DARK, 0.65).put(front * gauss(x, 0.007) * sm(1.18, 1.26, z) * sm(1.50, 1.46, z), SKIN_DARK, 0.55)
    p.put(front * gauss(x - 0.085, 0.045) * gauss(z - 1.400, 0.030), SKIN_LIGHT, 0.45).put(front * gauss(x, 0.08) * gauss(z - 1.200, 0.030), SKIN_LIGHT, 0.30)
    p.put(front * gauss(z - 1.252 - 0.05 * x, 0.007) * sm(0.12, 0.08, x), SKIN_DARK, 0.45)
    p.put(front * sm(0.0075, 0.005, np.hypot(x, (z - 1.158) * 0.8)), SKIN_DARK, 0.9)
    p.put(front * sm(0.0085, 0.0065, np.hypot(x - 0.108, z - 1.372)), 0x6a3a2a, 0.8)
    # The black hair of his chest, and a line of it down his belly.
    curl = noise2(X * 210 + 2 * np.sin(z * 160), z * 130, 4)
    thick = 1.05 * gauss(x, 0.062) * gauss(z - 1.415, 0.045) + 0.80 * gauss(x, 0.012 + 0.02 * sm(1.20, 1.08, z)) * sm(1.40, 1.30, z)
    p.put(front * sm(0.95, 1.35, thick + 0.55 * curl), BLACK[0], 0.65)
    p.put(front * gauss(z - 1.522 - 0.12 * x, 0.006) * sm(0.02, 0.05, x) * sm(0.17, 0.12, x), SKIN_LIGHT, 0.5)
    a, b = X + 0.035, z - 1.285
    scar(p, np.where(front, 0.80 * a - 0.60 * b, 9), 0.60 * a + 0.80 * b, 0.075)
    p.put(sm(1.560, 1.625, z), SKIN_DARK, 0.45)
    # A gold chain, and the sultan's key on it.
    c = z - np.where(front, 1.440 + 1.05 * x ** 1.0 - 0.03 * gauss(x, 0.03), 9)
    p.put(gauss(c + 0.006, 0.006) * (x < 0.115), SKIN_DARK, 0.5).put((np.abs(c) < 0.0055) & (x < 0.115), GOLD_DARK).put((np.abs(c) < 0.0042) & (x < 0.115) & ((x * 95) % 1 < 0.72), GOLD_LIGHT)
    return p.c


TV = (np.array([1.00, 1.08, 1.15, 1.22, 1.29, 1.34, 1.385, 1.43, 1.48, 1.52, 1.56, 1.60, 1.64]) - Z0) / (Z1 - Z0)
add('trunk', trunk, 20, TV, (340, 260), paint_trunk, lambda p: bc.trunk_weights(p, neck=(1.555, 1.64)))


def paint_key(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - 1.390
    p = gold(Paint(u.shape, GOLD), P, N)
    q = np.hypot(x, z)
    return p.put(np.abs(q - 0.021) < 0.0025, GOLD_DARK).put(q < 0.0125, GOLD_DARK).put(q < 0.0105, RUBY).put(np.hypot(x + 0.004, z - 0.004) < 0.0035, RUBY_LIGHT).c


add('medal', slab((0, -0.156, 1.390), (0.027, 0.010, 0.027), 2.0), 10, SLAB_V, (60, 56), paint_key, bc.rigid('spine'), ao=0.4)

# ================================================================ the vest: night blue-green, short, open wide, its shoulders flared
OPEN = lambda z: np.interp(z, [1.12, 1.20, 1.34, 1.46, 1.54, 1.58], [1.16, 1.00, 0.86, 0.78, 0.62, 0.55])


def vest(u, v, fine):
    hem = 1.182 - 0.035 * np.cos(4 * PI * u) * 0.5 - 0.045 * gauss(np.minimum(u, 1 - u), 0.10)
    z = 1.580 + (hem - 1.580) * v
    o = OPEN(z)
    t = o + u * (2 * PI - 2 * o)
    d = 0.020 + 0.028 * sm(0.70, 1.0, v) + 0.006 * np.cos(9 * t) * sm(0.6, 1.0, v)
    if fine:
        d = d + 0.005 * noise2(t * 4, z * 12, 5)
    return trunk_at(t, z, d)


def paint_vest(u, v, P, N):
    z = P[..., 2]
    p = Paint(u.shape, NIGHT)
    folds(p, P, N, NIGHT_DARK, NIGHT_LIGHT, 0.35)
    f = noise2((u - 0.5) * 22, z * 12, 5)
    p.put(sm(0.0, -0.9, f), NIGHT_DARK, 0.45).put(sm(0.2, 1.0, f), NIGHT_LIGHT, 0.25)
    cloth(p, P, 0.07)
    # On the back: a great star of the palace tiles in gold.
    x, y = P[..., 0], z - 1.385
    r, th = np.hypot(x, y), np.arctan2(x, y)
    back = P[..., 1] > 0
    star = 0.096 / np.maximum(np.maximum(np.abs(np.cos(((th + PI / 4) % (PI / 2)) - PI / 4)), 1e-3), 1e-3)
    star = np.minimum(star, 0.096 / np.abs(np.cos(((th) % (PI / 2)) - PI / 4)))
    square = np.minimum(np.maximum(np.abs(x), np.abs(y)), (np.abs(x) + np.abs(y)) / math.sqrt(2))
    p.put(back & (square < 0.088), NIGHT_DARK, 0.6).put(back & (np.abs(square - 0.088) < 0.0055), GOLD, 0.95).put(back & (np.abs(square - 0.070) < 0.0022), GOLD, 0.8)
    p.put(back & (r < 0.052 + 0.012 * np.cos(8 * th)) & (r > 0.020), GOLD, 0.85).put(back & (r < 0.014), RUBY)
    e = np.minimum(u, 1 - u) * 0.95
    trim(p, e < 0.034, v * 12, e / 0.034)
    h = (1 - v) * 0.43
    trim(p, h < 0.036, u * 26, h / 0.036)
    return p.put(np.minimum(e, h) < 0.004, GOLD_LIGHT).c


add('vest', vest, 24, [0, 0.12, 0.26, 0.42, 0.58, 0.76, 0.90, 1.0], (420, 210), paint_vest, lambda p: bc.trunk_weights(p, waist=(0.98, 1.20)), closed=False, axis=INSIDE)


def in_shoulder(x):
    """How much of the chest the arm and the cap over it still have at `x`: the same for both, or the arm comes through."""
    return bc.smooth(0.25, 0.09, x) * 0.80


def shoulder(u, v, fine):
    """The vest's cap over the top of the arm, standing out past it."""
    a = (u - 0.5) * 2 * 1.70
    x = 0.082 + (0.222 - 0.055 * (np.abs(u - 0.5) * 2) ** 2) * v
    r = np.interp(v, [0, 0.25, 0.6, 1.0], [0.052, 0.116, 0.130, 0.152]) + 0.005 * np.cos(7 * a) * v
    if fine:
        r = r + 0.004 * noise2(a * 3, v * 5, 8)
    return xyz(x, 0.004 - r * np.sin(a) * 1.04, 1.506 + 0.014 * v + r * np.cos(a) * 0.92)


def paint_shoulder(u, v, P, N):
    p = Paint(u.shape, NIGHT)
    folds(p, P, N, NIGHT_DARK, NIGHT_LIGHT, 0.45)
    cloth(p, P, 0.07)
    e = (1 - v) * 0.24
    trim(p, e < 0.046, u * 9, e / 0.046)
    s = (u * 9) % 1 - 0.5
    p.put((np.abs(s) * 0.055 + np.abs(e - 0.072) < 0.014), GOLD, 0.85).put((np.abs(s) * 0.055 + np.abs(e - 0.072) < 0.007), RUBY)
    return p.put(e < 0.005, GOLD_LIGHT).c


add('shoulder', shoulder, 14, [0, 0.18, 0.36, 0.55, 0.76, 1.0], (230, 130), paint_shoulder, lambda p: bc.blend({'upperArm_L': 1}, {'spine': 1}, in_shoulder(p.x)), closed=False, mirror=True,
    axis=lambda P: P * np.array([1, 0, 0]) + np.array([0, 0, 1.49]), ao=0.7)

# ================================================================ balloon trousers (Team colour)
SEAT = profile([(0.72, 0.015, 0.050, 0.006), (0.79, 0.085, 0.100, 0.006), (0.87, 0.180, 0.145, 0.004), (0.94, 0.212, 0.164, 0.0), (1.02, 0.200, 0.160, -0.004), (1.08, 0.178, 0.146, -0.006)])


def seat(u, v, fine):
    z = 1.07 - 0.35 * v
    rx, ry, y0 = SEAT(z)
    return ring(turn(u), rx, ry, y0, z)


LEG = profile([  # z: x, y of the middle, half width, half depth
    (0.185, 0.100, 0.012, 0.050, 0.056), (0.215, 0.101, 0.012, 0.074, 0.080), (0.245, 0.108, 0.010, 0.136, 0.138), (0.300, 0.126, 0.008, 0.182, 0.178), (0.400, 0.148, 0.004, 0.210, 0.200),
    (0.540, 0.160, 0.0, 0.214, 0.204), (0.690, 0.158, 0.0, 0.196, 0.192), (0.830, 0.146, 0.002, 0.164, 0.176), (0.950, 0.124, 0.0, 0.122, 0.156), (1.02, 0.110, 0.0, 0.086, 0.126)])
LEG_V = np.array([0.0, 0.12, 0.24, 0.37, 0.51, 0.64, 0.76, 0.85, 0.915, 0.96, 1.0])
LEG_Z = np.array([1.02, 0.93, 0.82, 0.69, 0.55, 0.42, 0.325, 0.270, 0.235, 0.208, 0.185])


def pleats(a, z):
    low, high = sm(0.50, 0.24, z), sm(0.66, 0.98, z)
    f = np.cos(12 * a + 0.9 * np.sin(2 * a) + 5 * z)
    g = np.cos(10 * a + 0.8 * np.sin(3 * a + 1) + 4 * z)
    s = np.cos(5 * a + 9 * z + 1.2 * np.sin(a + 7 * z))
    return f * low + g * high + 0.9 * s * (1 - low) * (1 - high)


def trouser_at(a, z, out=0.0, fine=False):
    x0, y0, rx, ry = LEG(z)
    d = 0.015 * np.cos(5 * a + 9 * z + 1.2 * np.sin(a + 7 * z)) * sm(0.23, 0.38, z) * sm(1.0, 0.8, z) + out
    if fine:
        q = pleats(a, z)
        d = d + 0.0105 * np.sign(q) * np.abs(q) ** 0.8 * sm(0.19, 0.25, z) + 0.002 * noise2(np.cos(a) * 5, z * 30 + np.sin(a) * 5, 4)
    return xyz(x0 + (rx + d) * np.sin(a), y0 - (ry + d) * np.cos(a), z)


def trouser(u, v, fine):
    return trouser_at(turn(u), np.interp(v, LEG_V, LEG_Z), 0.0, fine)


def paint_team(p, P, q):
    p.put(sm(0.1, -1.0, q), 0x767676, 0.65).put(sm(0.25, 1.0, q), 0xffffff, 0.65)
    cloth(p, P, 0.07)
    return p.put(sm(0.5, 1.1, noise(P, 12) + 0.4 * noise(P, 60)), 0xa0a0a0, 0.30)


def paint_trouser(u, v, P, N):
    a, z = turn(u), P[..., 2]
    q = pleats(a, z)
    p = paint_team(Paint(u.shape, 0xd6d6d6), P, q)
    # A broad worked band down the outside of each leg, and one round it above the cuff.
    w = (np.abs(a - PI / 2) * 0.20) / 0.050
    on = w < 1
    t = (a - PI / 2) * 0.20 / 0.100 + 0.5
    b = Paint(u.shape, 0x666666).put(vine(z / 0.115, np.clip((t - 0.16) / 0.68, 0, 1)) & (np.abs(t - 0.5) < 0.34), 0xffffff, 0.95).put(np.abs(np.abs(t - 0.5) - 0.44) < 0.05, 0xf6f6f6, 0.95).mul(1 + 0.14 * q)
    p.put(gauss(w, 1.25), 0x8a8a8a, 0.30).put(on, b.c)
    w = (z - 0.330) / 0.036
    p.put((w > 0) & (w < 1), 0x666666, 0.9).put(((np.abs(w - 0.08) < 0.09) | (np.abs(w - 0.92) < 0.09)), 0xf6f6f6, 0.9)
    return p.put(sm(0.36, 0.20, z + 0.05 * noise(P, 14)), 0x75695c, 0.40).c


def leg_w(p):
    return bc.blend(bc.leg_weights(p), bc.drape_weights(p), bc.smooth(0.82, 0.96, p.z))


add('seat', seat, 14, [0, 0.33, 0.66, 1.0], (150, 50), lambda u, v, P, N: paint_team(Paint(u.shape, 0xb8b8b8), P, np.cos(17 * turn(u))).c, bc.drape_weights, team=True, ao=0.5)
add('trouser', trouser, 16, LEG_V, (420, 310), paint_trouser, leg_w, mirror=True, team=True)


def cuff(u, v, fine):
    a = turn(u)
    z = 0.240 - 0.075 * v
    r = np.interp(v, [0, 0.10, 0.5, 0.9, 1.0], [0.058, 0.075, 0.078, 0.070, 0.044])
    return xyz(0.1 + r * np.sin(a), 0.012 - (r + 0.006) * np.cos(a), z + 0.006 * np.cos(a))


def paint_cuff(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    p.put(np.abs(np.abs(v - 0.5) - 0.32) < 0.035, GOLD_DARK, 0.9)
    s = (u * 9) % 1 - 0.5
    d = np.abs(s) * 0.054 + np.abs(v - 0.5) * 0.075
    return p.put(d < 0.017, GOLD_DARK).put(d < 0.013, NIGHT_LIGHT).put(d < 0.005, GOLD_LIGHT).c


add('cuff', cuff, 12, [0, 0.10, 0.5, 0.9, 1.0], (150, 42), paint_cuff, bc.leg_weights, mirror=True, ao=0.5)
add('shin', tube([(0.1, 0.012, 0.185), (0.1, 0.008, 0.12), (0.1, 0.004, 0.055)], [(0.046, 0.052), (0.042, 0.048), (0.040, 0.046)], (0, 1, 0)), 9, 2, (70, 40), lambda u, v, P, N: hide(u.shape, P).put(v < 0.3, SKIN_DARK, 0.5).c, bc.leg_weights, mirror=True)


def paint_slipper(u, v, P, N):
    p = Paint(u.shape, NIGHT)
    folds(p, P, N, NIGHT_DARK, NIGHT_LIGHT, 0.45)
    leather(p, P, 0.5)
    x, y, z = P[..., 0] - 0.105, P[..., 1], P[..., 2]
    p.put((z > 0.032) & vine((y + 0.2) / 0.06, np.clip((x + 0.027) / 0.054, 0, 1)), GOLD, 0.9)
    p.put(z < 0.014, 0x20120c).put(np.abs(z - 0.018) < 0.004, GOLD, 0.9)
    return dirt(p, P, 0.06, alpha=0.35).c


M.feet(paint_slipper, width=1.08, length=1.20, height=1.0, curl=0.115, size=(110, 90))

# ================================================================ the sash: the widest in the palace, its knot and its ends
SASH = profile([(0, 1.176, 0.172, 0.150), (0.10, 1.172, 0.200, 0.180), (0.45, 1.100, 0.216, 0.194), (0.80, 1.015, 0.234, 0.202), (0.94, 0.970, 0.236, 0.198), (1.0, 0.962, 0.208, 0.168)])


def sash_folds(u, v):
    t = turn(u)
    return np.sin(v * 24 + 1.8 * np.sin(t + 0.6) + 0.7 * np.sin(3 * t) + 1.5 * noise2(t * 1.5, v * 3, 2))


def sash(u, v, fine):
    t = turn(u)
    z, rx, ry = SASH(v)
    d = 0.0075 * sash_folds(u, v) * sm(0, 0.12, v) if fine else 0.0
    return ring(t, rx + d, ry + d, -0.006, z + 0.016 * np.sin(t - 0.3))


def paint_saffron(p, P, q):
    p.put(sm(0.1, -0.9, q), SAFFRON_DARK, 0.75).put(sm(0.2, 0.9, q), SAFFRON_LIGHT, 0.55)
    return cloth(p, P, 0.07)


def paint_sash(u, v, P, N):
    p = paint_saffron(Paint(u.shape, SAFFRON), P, sash_folds(u, v))
    f = (v * 24 + 1.8 * np.sin(turn(u) + 0.6) + 0.7 * np.sin(3 * turn(u))) / (2 * PI)
    return p.put(np.abs((f % 1) - 0.25) < 0.035, 0x7c2430, 0.75).c


sash_w = lambda p: bc.drape_weights(p, top=1.04, bottom=0.80)
add('sash', sash, 20, [0, 0.10, 0.30, 0.55, 0.80, 0.94, 1.0], (430, 130), paint_sash, sash_w)


def sash_end(rows, seed):
    fn = patch(rows)
    return lambda u, v, fine: fn(u, v, fine) + np.array([0.3, -0.8, 0]) * np.asarray((0.012 * np.cos(2 * PI * u + seed) * v) + (0.004 * noise2(u * 5, v * 6, seed) if fine else 0))[..., None]


def paint_end(u, v, P, N):
    p = paint_saffron(Paint(u.shape, SAFFRON), P, 1.4 * noise2(u * 7, v * 4, 2))
    p.put(np.abs(np.abs(u - 0.5) - 0.41) < 0.035, 0x7c2430, 0.85)
    trim(p, (v > 0.72) & (v < 0.89), u * 2.5, (v - 0.72) / 0.17, 0x5a1a24)
    return p.put(v > 0.90, SAFFRON_DARK).put((v > 0.90) & ((u * 10) % 1 < 0.6), SAFFRON_LIGHT).c


add('end_a', sash_end([[(0.050, -0.196, 1.070), (0.085, -0.190, 1.068), (0.118, -0.176, 1.066)], [(0.036, -0.234, 0.920), (0.094, -0.228, 0.910), (0.148, -0.204, 0.915)],
                       [(0.034, -0.250, 0.740), (0.106, -0.244, 0.715), (0.174, -0.216, 0.735)], [(0.046, -0.262, 0.560), (0.126, -0.256, 0.500), (0.204, -0.222, 0.540)]], 1.0), 4, 6, (120, 230), paint_end, sash_w,
    closed=False, axis=lambda P: np.array([0, 0.05, 0.9]))
add('end_b', sash_end([[(0.090, -0.190, 1.062), (0.118, -0.178, 1.060), (0.144, -0.158, 1.060)], [(0.128, -0.218, 0.930), (0.172, -0.194, 0.920), (0.212, -0.154, 0.930)],
                       [(0.150, -0.226, 0.800), (0.204, -0.196, 0.780), (0.254, -0.146, 0.800)], [(0.166, -0.234, 0.690), (0.230, -0.198, 0.650), (0.290, -0.144, 0.685)]], 3.0), 4, 5, (100, 180), paint_end, sash_w,
    closed=False, axis=lambda P: np.array([0, 0.05, 0.9]))
KNOT_W = sash_w(Vector((0.09, -0.19, 1.06)))
add('knot', slab((0.092, -0.205, 1.075), (0.046, 0.034, 0.046), 2.3, 0.45), 9, SLAB_V, (70, 60), lambda u, v, P, N: paint_saffron(Paint(u.shape, SAFFRON), P, np.cos(u * 2 * PI * 4 + 6 * v)).c, lambda p: KNOT_W)

# ================================================================ arms like tree trunks, gold on them
ARM = profile([  # x: half depth, half height, y, z of the middle
    (0.09, 0.062, 0.058, 0.008, 1.494), (0.15, 0.086, 0.086, 0.006, 1.504), (0.21, 0.094, 0.096, 0.003, 1.512), (0.28, 0.086, 0.086, 0.001, 1.518), (0.35, 0.080, 0.080, 0.0, 1.520),
    (0.42, 0.074, 0.074, 0.0, 1.520), (0.49, 0.060, 0.060, 0.0, 1.520), (0.56, 0.072, 0.072, 0.0, 1.520), (0.62, 0.069, 0.067, 0.0, 1.520), (0.70, 0.050, 0.047, 0.0, 1.521), (0.77, 0.038, 0.032, 0.0, 1.523)])


def arm(u, v, fine):
    x, a = 0.09 + 0.68 * v, u * 2 * PI
    hy, hz, y0, z0 = ARM(x)
    front = gauss(((a - PI * 1.02 + PI) % (2 * PI)) - PI, 0.75)
    d = 0.010 * front * gauss(x - 0.385, 0.050)
    if fine:
        d = d + 0.0025 * noise2(a * 2, x * 30, 3)
    return xyz(x, y0 + (hy + d) * np.cos(a), z0 + (hz + d) * np.sin(a))


def paint_arm(u, v, P, N):
    x, a = P[..., 0], u * 2 * PI
    p = hide(u.shape, P)
    front = ((a - PI + PI) % (2 * PI)) - PI
    p.put(gauss(front - 0.05, 0.40) * gauss(x - 0.385, 0.045), SKIN_LIGHT, 0.45)
    p.put(gauss(front - 0.85, 0.17) * sm(0.28, 0.34, x) * sm(0.48, 0.43, x), SKIN_DARK, 0.55).put(gauss(front + 0.66, 0.15) * sm(0.32, 0.37, x) * sm(0.48, 0.43, x), SKIN_DARK, 0.50)
    p.put(gauss(x - 0.490, 0.018), SKIN_DARK, 0.35).put(gauss(front - 0.3, 0.5) * gauss(x - 0.575, 0.04), SKIN_LIGHT, 0.35)
    curl = noise2(a * 14 + 2 * np.sin(x * 90), x * 120, 4)
    return p.put(sm(0.45, 0.95, curl) * sm(0.50, 0.56, x), BLACK[0], 0.35).c


def elbow_weights(p):
    fore = bc.smooth(0.41, 0.58, p.x)
    w = bc.blend({'upperArm_L': 1 - fore, 'forearm_L': fore}, {'spine': 1}, in_shoulder(p.x))
    return bc.blend(w, {'hand_L': 1}, bc.smooth(0.73, 0.79, p.x))


add('arm', arm, 12, (np.array([0.09, 0.125, 0.16, 0.195, 0.235, 0.30, 0.37, 0.43, 0.49, 0.55, 0.61, 0.69, 0.77]) - 0.09) / 0.68, (210, 260), paint_arm, elbow_weights, mirror=True)


def armlet(u, v, fine):
    a = u * 2 * PI
    x = 0.335 + 0.040 * (v - 0.5)
    r = np.interp(v, [0, 0.12, 0.88, 1.0], [0.074, 0.093, 0.093, 0.074])
    return xyz(x, r * np.cos(a), 1.520 + r * np.sin(a))


add('armlet', armlet, 12, [0, 0.12, 0.88, 1.0], (170, 36), lambda u, v, P, N: gold(Paint(u.shape, GOLD), P, N).put(np.abs(np.abs(v - 0.5) - 0.30) < 0.05, GOLD_DARK, 0.9).put(np.hypot(((u * 9) % 1 - 0.5) * 0.065, (v - 0.5) * 0.040) < 0.0085, NIGHT_LIGHT).c,
    elbow_weights, mirror=True, ao=0.4)


def bracer(u, v, fine):
    a = u * 2 * PI
    x = 0.622 + 0.125 * v
    r = np.interp(v, [0, 0.05, 0.16, 0.24, 0.80, 0.90, 0.96, 1.0], [0.062, 0.086, 0.086, 0.076, 0.052, 0.062, 0.062, 0.036])
    return xyz(x - 0.016 * np.sin(a) * (1 - v), r * np.cos(a), 1.521 + 0.96 * r * np.sin(a))


def paint_bracer(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    m = (v > 0.24) & (v < 0.82)
    p.put(m, NIGHT).put(m & vine(u * 7, np.clip((v - 0.30) / 0.46, 0, 1)) & (v > 0.30) & (v < 0.76), GOLD, 0.95)
    p.put(np.abs(v - 0.24) < 0.015, GOLD_DARK).put(np.abs(v - 0.82) < 0.015, GOLD_DARK)
    return p.put((v < 0.18) & ((u * 14) % 1 < 0.22) & (v > 0.05), GOLD_DARK, 0.7).c


add('bracer', bracer, 12, [0, 0.05, 0.16, 0.24, 0.80, 0.90, 0.96, 1.0], (200, 100), paint_bracer, lambda p: bc.blend({'forearm_L': 1}, {'hand_L': 1}, bc.smooth(0.735, 0.80, p.x)), mirror=True, ao=0.5)


def paint_hand(u, v, P, N):
    p = hide(u.shape, P)
    folds(p, P, N, SKIN_DARK, SKIN_LIGHT, 0.35)
    return p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.05, SKIN_DARK, 0.45).c


M.hands(paint_hand, size=1.32, segs=4)

# ================================================================ the head
BIG = 1.06
HEAD_ROWS = [
    (1.54, 0.076, 0.070, 0.078), (1.590, 0.074, 0.070, 0.078), (1.604, 0.070, 0.074, 0.078), (1.613, 0.060, 0.086, 0.078), (1.622, 0.060, 0.092, 0.078), (1.638, 0.0680, 0.0930, 0.082),
    (1.658, 0.0730, 0.091, 0.088), (1.685, 0.0755, 0.090, 0.094), (1.710, 0.0765, 0.090, 0.099), (1.740, 0.0750, 0.092, 0.101), (1.775, 0.068, 0.082, 0.095), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0335, 1.7020)
EYE_SIZE = (0.0160, 0.0098)
TILT, OPEN_ = 0.04, 0.34
MOUTH = 1.6410


def relief(ax, z, front, fine):
    k = np.clip((1.722 - z) / (1.722 - 1.6740), 0, 1)
    d = (0.0270 * np.where(z > 1.6740, k ** 1.05, sm(1.6550, 1.6760, z)) + 0.004 * gauss(z - 1.705, 0.007)) * gauss(ax, 0.0085 + 0.0045 * k)
    d = d + 0.0060 * gauss(ax - 0.0140, 0.0065) * gauss(z - 1.6710, 0.0065)
    d = d - 0.0090 * gauss(ax - 0.0330, 0.0190) * gauss(z - 1.7030, 0.0115)
    d = d + 0.0080 * gauss(z - 1.7250, 0.0085) * sm(0.070, 0.045, ax)
    d = d + 0.0060 * gauss(ax - 0.0520, 0.0150) * gauss(z - 1.6830, 0.0110) - 0.0030 * gauss(ax - 0.0450, 0.0120) * gauss(z - 1.6560, 0.0120)
    d = d + 0.0040 * gauss(ax, 0.0190) * gauss(z - MOUTH + 0.0060, 0.0050) + 0.0090 * gauss(ax, 0.0220) * gauss(z - 1.6200, 0.0090)
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0175) ** 2 + ((z - EYE[1]) / 0.0110) ** 2)
        d = d + 0.0045 * sm(1.05, 0.2, e) - 0.0018 * gauss(e - 1.2, 0.13)
        d = d - 0.0022 * gauss(z - (1.6680 - 0.55 * (ax - 0.020)), 0.0022) * sm(0.018, 0.024, ax) * sm(0.046, 0.036, ax)
        d = d - 0.0024 * gauss(ax - 0.0075, 0.0018) * gauss(z - 1.7290, 0.008) - 0.0025 * gauss(ax, 0.0022) * gauss(z - 1.6180, 0.006)
    return d


HEAD_ZS = np.array([1.56, 1.592, 1.606, 1.6135, 1.622, 1.631, 1.641, 1.652, 1.662, 1.671, 1.679, 1.692, 1.703, 1.714, 1.725, 1.740, 1.785])
PIVOT = np.array([0, 0, 1.73])
face = skull(HEAD_ROWS, relief)


def head(u, v, fine):
    return (face(u, v, fine) - PIVOT) * BIG + PIVOT


def paint_head(u, v, P, N):
    P = (P - PIVOT) / BIG + PIVOT
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = hide(u.shape, P)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.050, 1.6880, 0.014, 0.006, 0xd8a478, 0.50)
    shade(0.0, 1.698, 0.0040, 0.016, 0xd8a478, 0.55)
    shade(0.0, 1.6760, 0.012, 0.008, 0xa85a40, 0.35)
    shade(0.045, 1.655, 0.014, 0.012, SKIN_DARK, 0.30)
    # A blue shadow of shaving on his jaw; the bald sides of his head.
    jaw = front * sm(1.662, 1.645, z) * sm(1.600, 1.615, z) + (~front) * 0
    p.put(jaw, 0x5a4a48, 0.42).put(jaw * sm(0.35, 0.7, noise(P, 600)), 0x2a2224, 0.45)
    p.put(front * sm(0.0035, 0.0018, np.hypot(x - 0.0085, (z - 1.6655) * 1.4)), 0x2c140e, 0.75)
    p.put(front * gauss(z - (1.6680 - 0.55 * (x - 0.020)), 0.0025) * sm(0.018, 0.024, x) * sm(0.050, 0.038, x), SKIN_DARK, 0.6)
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    shade(0.034, 1.7030, 0.021, 0.013, SKIN_DARK, 0.55)
    p.put(front & (ez > 0) & (ez < 1.20 * lid) & (np.abs(ex) < 1.08), 0x8a5638, 0.90).put(front * gauss(ez - 0.80 * lid, 0.16) * (np.abs(ex) < 0.8), 0xc08a60, 0.55)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x5a3a1c, rim=0x24140a, white=0xeae2d2, lid=0x120a08, tilt=TILT, open_=OPEN_)
    edge = OPEN_ * lid
    p.put(front & (np.abs(ex) < 1.15) & (ez > edge - 0.05) & (ez < edge + 0.20), 0x120a08, 0.95)
    shade(0.034, 1.6885, 0.013, 0.0022, SKIN_DARK, 0.55)
    # Thick black brows, low and level; one is lifted by a hair: he has heard this one before.
    lift = np.where(X < 0, 0.0040, 0.0) * sm(0.018, 0.045, x)
    bz = np.interp(x, [0.008, 0.020, 0.034, 0.050, 0.066], [1.7205, 1.7225, 1.7265, 1.7275, 1.7195]) + lift
    bw = np.interp(x, [0.007, 0.012, 0.030, 0.050, 0.069], [0.0, 0.0056, 0.0060, 0.0042, 0.0])
    p.put(front & (np.abs(z - bz) < bw * (1 + 0.30 * noise2(X * 500, z * 200, 3))), BLACK[1], 0.95)
    p.put(front * gauss(x - 0.0065, 0.0012) * gauss(z - 1.7290, 0.007), SKIN_DARK, 0.7)
    # Lips, what the moustache leaves of them.
    m = MOUTH - 4.0 * np.clip(x - 0.006, 0, 1) ** 2
    lo = 0.0090 * np.clip(1 - (x / 0.022) ** 2.4, 0, 1)
    p.put(front & (z < m + 0.003) & (z > m - lo), 0x8a4a3c).put(front & (np.abs(z - m) < 0.0012) & (x < 0.027), 0x2a100c, 0.95)
    # An old cut through the lifted brow and the cheek under it.
    a, b = -X - 0.0470, z - 1.7050
    return scar(p, np.where(front & (np.abs(z - 1.7020) > 0.009), a + 0.22 * b, 9), b, 0.040, 0.0022).c


add('head', head, 24, (HEAD_ZS - 1.56) / 0.225, (400, 270), paint_head, HEAD, ao=0.15, bump=0.6)


def paint_ear(u, v, P, N):
    return hide(u.shape, P).put(gauss(u - 0.75, 0.10) * sm(0.15, 0.3, v) * sm(0.9, 0.75, v), SKIN_DARK, 0.7).c


add('ear', tube([(0.079, 0.000, 1.655), (0.087, 0.004, 1.670), (0.095, 0.012, 1.696), (0.093, 0.018, 1.718), (0.084, 0.012, 1.728)], [(0.002, 0.002), (0.011, 0.007), (0.017, 0.008), (0.014, 0.007), (0.002, 0.002)], (1, 0, 0)), 6, 4, (40, 46), paint_ear, HEAD, mirror=True, ao=0.3)
HOOP = np.array([0.0935, 0.002, 1.634])


def hoop(u, v, fine):
    a, b = v * 2 * PI, u * 2 * PI
    r = 0.024 + 0.0046 * np.cos(b)
    return (HOOP + xyz(0.0046 * np.sin(b), r * np.sin(a), r * np.cos(a)))


def hoop_axis(P):
    d = (P - HOOP) * np.array([0, 1, 1])
    return HOOP + 0.024 * d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 1e-6)


add('hoop', hoop, 5, 11, (22, 74), lambda u, v, P, N: Paint(u.shape, 0xe0b45c).put(sm(0.2, 0.8, N[..., 2]), 0xfff0b8, 0.8).put(sm(0.0, -0.8, N[..., 2]), 0x7a5522, 0.7).c, HEAD, mirror=True, ao=0, axis=hoop_axis)

# ---------------------------------------------------------------- the moustache


def paint_tache(u, v, P, N):
    p = hair(u.shape, u, v, *BLACK, 22, 2.0)
    return p.put(sm(0.3, 0.95, N[..., 2]) * sm(-0.4, 0.6, strand_noise(u, v, 22, 6)), 0x8a706a, 0.45).put(sm(0.10, 0.0, v), BLACK[1], 0.6).c


add('tache', tube([(-0.004, -0.112, 1.6565), (0.022, -0.120, 1.6520), (0.056, -0.112, 1.6330), (0.098, -0.092, 1.6180), (0.142, -0.080, 1.6300), (0.166, -0.080, 1.6640), (0.154, -0.086, 1.6920), (0.134, -0.090, 1.6900)],
                  [(0.010, 0.008), (0.0165, 0.014), (0.0200, 0.017), (0.0170, 0.015), (0.0130, 0.012), (0.0090, 0.0085), (0.0055, 0.0055), (0.001, 0.001)], (0, -1, 0.1), ridges=0.10, n_ridges=4, seed=1.0), 8, 13, (80, 230), paint_tache, HEAD,
    mirror=True, ao=0.4)

# ================================================================ the turban: a great wheel of wound linen, broad and low
MID = np.array([0, 0.022, 1.768])


def winding(a, b):
    """The cloth's turns: broad bands crossing over the brow, wound round behind. 0..1 across each band, and which."""
    side = ((a + PI) % (2 * PI)) / PI - 1  # -1..1, 0 in front
    q = (b / PI) * 4.0 + 1.9 * np.sqrt(side ** 2 + 0.004) + 0.10 * np.sin(3 * a)
    return q % 1, np.floor(q)


def turban(u, v, fine):
    a = turn(u)  # 0 in front
    b = 0.30 + v * (PI - 0.42)  # from the crown (0) over the rim to the underside
    sb, cb = np.sin(b), np.cos(b)
    f, i = winding(a, b)
    rx, ry = 0.228, 0.216
    r = np.sign(sb) * np.abs(sb) ** 0.72
    brow = sm(0.35, 0.95, np.cos(a))  # tucked up over his eyes, heavy at the sides and behind
    h = np.where(cb > 0, 0.066, 0.098 - 0.060 * brow)
    d = 0.013 * np.sin(PI * f) ** 0.7 - 0.005
    if fine:
        d = d + 0.004 * np.cos(f * 2 * PI * 3 + 2 * np.sin(2 * a)) + 0.002 * noise2(a * 5, b * 12, 4)
    lift = 0.010 * np.cos(a) - 0.024 * sm(0.2, -1.0, np.cos(a)) * (cb < 0)  # higher over his brow, down on his neck behind
    return MID + xyz((rx + d) * r * np.sin(a), -(ry + d) * r * np.cos(a), h * np.sign(cb) * np.abs(cb) ** 0.85 + 0.5 * d * cb + lift * (1 - 0.7 * (cb > 0)))


def paint_turban(u, v, P, N):
    a, b = turn(u), 0.30 + v * (PI - 0.42)
    f, i = winding(a, b)
    p = Paint(u.shape, LINEN)
    p.mul(1 + 0.05 * np.sin(i * 2.7))
    q = np.cos(f * 2 * PI * 3 + 2 * np.sin(2 * a))
    p.put(sm(0.2, -1.0, q), LINEN_DARK, 0.35).put(sm(0.3, 1.0, q), LINEN_LIGHT, 0.55)
    p.put(sm(0.16, 0.0, f), LINEN_DARK, 0.85).put(sm(0.80, 0.90, f), LINEN_LIGHT, 0.7)
    p.put(np.abs(f - 0.93) < 0.030, GOLD, 0.9)
    p.put(f > 0.975, 0x4e3c2c, 0.7)
    cloth(p, P, 0.06)
    p.put(sm(-0.2, -0.9, N[..., 2]), 0x8a6a5c, 0.35)
    return p.put(sm(0.4, 1.2, noise(P, 13)), 0xb09670, 0.35).c


add('turban', turban, 28, [0, 0.10, 0.20, 0.31, 0.42, 0.53, 0.64, 0.75, 0.86, 1.0], (480, 220), paint_turban, HEAD, axis=lambda P: MID, ao=0.7)


def crown(u, v, fine):
    """The dark cap the linen is wound on, showing in the middle."""
    r = 0.120 * (1 - v)
    return MID + xyz(r * np.sin(turn(u)), -r * np.cos(turn(u)), 0.056 + 0.013 * np.sin(v * PI / 2))


add('crown', crown, 12, [0, 0.5, 1.0], (80, 30), lambda u, v, P, N: cloth(Paint(u.shape, NIGHT), P, 0.1).put(np.abs((u * 12) % 1 - 0.5) > 0.44, GOLD, 0.7).c, HEAD, axis=lambda P: MID, ao=0.4)

BROOCH = np.array([0, -0.198, 1.786])


def paint_brooch(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - BROOCH[2]
    r, th = np.hypot(x / 0.032, z / 0.038), np.arctan2(x, z)
    p = gold(Paint(u.shape, GOLD), P, N)
    p.put((r > 0.70) & (np.cos(12 * th) < -0.2), GOLD_DARK, 0.85).put(np.abs(r - 0.67) < 0.05, GOLD_DARK)
    p.put(r < 0.60, 0x5a0c18).put(r < 0.54, RUBY).put((r < 0.50) & (z < -0.004), 0x8a1224, 0.8)
    return p.put(np.hypot(x + 0.007, z - 0.009) < 0.0065, RUBY_LIGHT).c


add('brooch', slab(BROOCH, (0.034, 0.028, 0.040), 2.2), 12, SLAB_V, (90, 96), paint_brooch, HEAD, ao=0.2)


def plume(u, v, fine):
    """An egret's plume from the ruby, blown back over his right."""
    s = (u - 0.5) * 2
    c = _plume(v)
    w = np.interp(v, [0, 0.12, 0.40, 0.75, 0.93, 1.0], [0.006, 0.020, 0.040, 0.048, 0.034, 0.004])
    side = np.array([0.35, -0.35, 0.86])
    P = c + side * (w * s)[..., None]
    P[..., 0] -= 0.018 * s ** 2 * v
    P[..., 2] -= 0.004 * np.abs(s)
    return P


_plume = CubicSpline(np.linspace(0, 1, 6), np.array([(-0.006, -0.220, 1.794), (-0.075, -0.228, 1.796), (-0.160, -0.190, 1.798), (-0.242, -0.105, 1.792), (-0.312, 0.010, 1.766), (-0.352, 0.115, 1.700)]))


def paint_plume(u, v, P, N):
    s = (u - 0.5) * 2
    barb = np.sin((v * 34 - np.abs(s) * 5) * 2 * PI * 0.5)
    p = Paint(u.shape, 0xe6e6e6).put(sm(0.0, -1.0, barb), 0x7a7a7a, 0.6).put(sm(0.3, 1.0, barb), 0xffffff, 0.6)
    return p.put(np.abs(s) < 0.09, 0xffffff).put((np.abs(s) > 0.09) & (np.abs(s) < 0.17), 0x6c6c6c, 0.7).put(sm(0.10, 0.0, v), 0x5a5a5a, 0.6).c


add('plume', plume, 4, 10, (70, 240), paint_plume, HEAD, closed=False, team=True, axis=lambda P: np.array([0, 0.02, 1.72]), ao=0.3)

result = M.finish()
