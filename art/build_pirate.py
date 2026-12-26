"""
Generates the Pirate Queen Body (`pirate`): she took the ship, then the fleet, and she is smiling because you are next. A great mane of dark
red hair blown out to her left, a golden scallop shell for a pauldron, and a Team-coloured captain's coat flying open over a laced corset,
cream breeches and tall black boots. The little crown was somebody else's.

    python art/build_pirate.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('pirate')
add = M.add

# ---- colours (sRGB)
INK, INK_LIGHT, INK_DARK = 0x35384a, 0x727a92, 0x191a26
CREAM, CREAM_DARK, CREAM_LIGHT = 0xe6d8bb, 0x96805e, 0xfbf3df
GOLD, GOLD_DARK, GOLD_LIGHT = 0xd0a044, 0x64441a, 0xffe9a6
HIDE, HIDE_DARK, HIDE_LIGHT = 0x5a3c2e, 0x2b1a14, 0x9a6c4c
SKIN, SKIN_DARK = 0xeec3a2, 0xb67a62
EMERALD, EMERALD_LIGHT = 0x1f8a62, 0xa4f2cc
HAIRS = (0x8a2620, 0x3c0d12, 0xd4583a)
HEAD = bc.rigid('head')
round_v = lambda P: np.broadcast_to(P[:-1].mean(0, keepdims=True), P.shape)


def gold(p, P, N):
    return metal(p, P, N, 1.0, dents=0.6).put(sm(0.4, 1.1, noise(P, 45)), GOLD_DARK, 0.30)


def folds(p, P, N, dark, light, amount=0.45):
    return p.put(sm(0.05, 0.9, N[..., 2]), light, amount).put(sm(-0.05, -0.8, N[..., 2]), dark, amount)


def braid(p, mask, s, t, ground=INK_DARK, line=GOLD):
    """The cast's trim as she wears it: gold rope twisted between two cords."""
    t = np.clip(t, 0, 1)
    p.put(mask, ground).put(mask & knot(s, np.clip((t - 0.16) / 0.68, 0, 1)) & (t > 0.16) & (t < 0.84), line, 0.95)
    return p.put(mask & ((t < 0.11) | (t > 0.89)), line, 0.95)


# ================================================================ shirt and corset, its skirts cut in tabs over the hips
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.86, 0.214, 0.178, 0.004), (0.93, 0.196, 0.160, 0.004), (1.00, 0.166, 0.132, 0.002), (1.06, 0.128, 0.102, 0.0), (1.12, 0.106, 0.086, 0.0), (1.19, 0.110, 0.090, 0.0),
    (1.28, 0.130, 0.100, 0.0), (1.38, 0.150, 0.106, 0.0), (1.46, 0.156, 0.092, 0.004), (1.520, 0.130, 0.068, 0.008), (1.560, 0.058, 0.050, 0.010), (1.600, 0.040, 0.042, 0.006)])
TABS = 9
Z0, Z1 = 0.865, 1.600


def trunk_at(t, z, fine, tabs=1.0):
    rx, ry, y0 = TRUNK(z)
    front = sm(0.0, 0.5, np.cos(t))
    low = sm(1.00, 0.90, z) * tabs
    tab = np.abs(np.sin(TABS / 2 * t))
    d = 0.010 * low * (tab - 0.4)
    if fine:
        d = d - 0.010 * low * sm(0.22, 0.0, tab)
        d = d + 0.0030 * noise2(t * 5 + z * 22, z * 16, 3) * gauss(z - 1.10, 0.05)
        d = d - 0.0032 * gauss((t * 3.2) % 1 - 0.5, 0.07) * sm(1.365, 1.345, z) * sm(1.05, 1.07, z)  # the bones of the corset
        d = d + 0.0040 * np.cos(t * 26 + 2 * np.sin(z * 30)) * sm(1.375, 1.40, z) * sm(1.53, 1.49, z)  # the gathers of the shirt
    P = ring(t, rx + d, ry + d, y0, z)
    x = P[..., 0]
    P[..., 1] -= front * (0.042 * gauss(np.abs(x) - 0.062, 0.048) * gauss(z - 1.380, 0.060) + 0.016 * gauss(x, 0.05) * gauss(z - 1.385, 0.055))
    return P


def trunk(u, v, fine):
    t, z = turn(u), Z0 + v * (Z1 - Z0)
    z = z + sm(0.96, 0.86, z) * (0.028 * (1 - np.abs(np.sin(TABS / 2 * t)) ** 0.6) + 0.030 * np.sin(t) ** 2)
    return trunk_at(t, z, fine)


def top_edge(x):
    """Where the corset ends and the shirt begins."""
    return 1.392 + 0.012 * np.cos(np.clip(np.abs(x) - 0.062, -0.06, 0.06) * 52) - 0.012 * gauss(x, 0.02)


def paint_trunk(u, v, P, N):
    t, z, x = turn(u), P[..., 2], np.abs(P[..., 0])
    front = P[..., 1] < 0
    p = Paint(u.shape, HIDE)
    p.put(vine(u * 18 + 0.5 * (np.floor(z / 0.052) % 2), (z / 0.052) % 1), HIDE_LIGHT, 0.28)
    p.put(sm(0.0, 0.8, N[..., 2]), HIDE_LIGHT, 0.5).put(sm(-0.1, -0.7, N[..., 2]) * (z > 1.03), HIDE_DARK, 0.5)
    leather(p, P, 0.8)
    p.put(gauss((t * 3.2) % 1 - 0.5, 0.05) * (z > 1.05), HIDE_DARK, 0.7).put(np.abs((t * 3.2) % 1 - 0.62) < 0.016 * (z > 1.05), GOLD, 0.6)
    # The lacing down its front.
    p.put(front & (x < 0.017) & (z > 1.05), HIDE_DARK, 0.9)
    q = (z / 0.030) % 1
    p.put(front & (x < 0.020) & (z > 1.05) & (np.abs(np.abs(q - 0.5) * 2 - x / 0.020) < 0.16), CREAM_LIGHT)
    p.put(front & (z > 1.05) & (np.hypot(x - 0.023, (np.abs(q - 0.5) - 0.5) * 0.030) < 0.0045), GOLD_LIGHT)
    # The tabs, bound in gold.
    tab = np.abs(np.sin(TABS / 2 * t))
    e = v * (Z1 - Z0)
    p.put(sm(0.16, 0.02, tab) * (z < 0.97), HIDE_DARK, 0.9)
    braid(p, e < 0.026, u * 44, e / 0.026, HIDE_DARK)
    k = top_edge(x) - z
    p.put((k > 0) & (k < 0.012) & front, GOLD_DARK).put((k > 0.002) & (k < 0.010) & front & ((u * 170) % 1 < 0.75), GOLD_LIGHT)
    c = Paint(u.shape, CREAM)
    f = np.cos(t * 26 + 2 * np.sin(z * 30))
    c.put(sm(0.1, -1.0, f), CREAM_DARK, 0.50).put(sm(0.2, 1.0, f), CREAM_LIGHT, 0.6).put(sm(0.030, 0.0, z - top_edge(x)), CREAM_DARK, 0.5)
    p.put(np.where(front, k <= 0, z > 1.40), c.c)
    s = skin(Paint(u.shape, SKIN), P, 0.4, 0xcc8468).put(sm(1.560, 1.60, z), SKIN_DARK, 0.35)
    return p.put(z > 1.552, s.c).c


def doublet_weights(p):
    return bc.drape_weights(p, top=1.06, bottom=0.85, amount=0.88) if p.z < 1.10 else bc.trunk_weights(p)


TV = (np.array([0.865, 0.92, 0.99, 1.05, 1.11, 1.19, 1.27, 1.325, 1.375, 1.425, 1.48, 1.525, 1.56, 1.60]) - Z0) / (Z1 - Z0)
add('trunk', trunk, 24, TV, (370, 290), paint_trunk, doublet_weights)

# ---------------------------------------------------------------- the cravat, and the emerald that holds it


def jabot(u, v, fine):
    s = (u - 0.5) * 2
    w = np.interp(v, [0, 0.12, 0.55, 1.0], [0.022, 0.030, 0.050, 0.062])
    z = 1.545 - 0.165 * v - 0.012 * v * np.abs(np.cos(1.5 * PI * s)) + 0.020 * v * s ** 2
    y = np.interp(v, [0, 0.12, 0.55, 1.0], [-0.066, -0.090, -0.142, -0.176]) + 0.026 * s ** 2
    d = 0.013 * np.cos(3 * PI * s) * sm(0.05, 0.6, v)
    if fine:
        d = d + 0.006 * np.cos(2 * PI * v * 3 + 0.8 * np.cos(3 * PI * s)) * v
    return xyz(w * s, y - d, z)


def paint_jabot(u, v, P, N):
    s = (u - 0.5) * 2
    p = Paint(u.shape, CREAM_LIGHT)
    p.put(sm(0.2, -1.0, np.cos(3 * PI * s)), CREAM_DARK, 0.55).put(sm(0.75, 1.0, (v * 3) % 1) * (v < 0.9), CREAM_DARK, 0.45)
    e = np.minimum(1 - v, 1 - np.abs(s))
    return p.put((e < 0.13) & (np.sin(v * 95) * np.sin(u * 95) > 0.25), CREAM_DARK, 0.6).put(sm(0.2, 0.0, v), CREAM_DARK, 0.4).c


add('jabot', jabot, 8, [0, 0.12, 0.4, 0.7, 1.0], (110, 130), paint_jabot, bc.trunk_weights, closed=False, axis=lambda P: P + np.array([0, 0.3, 0]), ao=0.5)


def paint_brooch(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - 1.532
    r = np.hypot(x / 0.021, z / 0.025)
    p = gold(Paint(u.shape, GOLD), P, N)
    p.put(r < 0.72, 0x0c3a2a).put(r < 0.64, EMERALD).put((r < 0.60) & (np.abs(x) > np.abs(z) * 0.8), 0x146a4a, 0.8)
    return p.put(np.hypot(x + 0.005, z - 0.006) < 0.0042, EMERALD_LIGHT).c


add('brooch', slab((0, -0.098, 1.532), (0.021, 0.013, 0.025), 2.2), 9, SLAB_V, (56, 56), paint_brooch, bc.trunk_weights, ao=0.2)


def stock(u, v, fine):
    t = turn(u)
    r = 0.060 - 0.011 * v + 0.006 * np.sin(PI * v)
    d = 0.003 * np.cos(2 * PI * (2 * v + 0.2 * np.sin(2 * t))) if fine else 0.0
    return ring(t, r + d, r + 0.003 + d, 0.008, 1.542 + 0.040 * v - 0.006 * np.cos(t))


add('stock', stock, 12, [0, 0.5, 1.0], (120, 26), lambda u, v, P, N: Paint(u.shape, CREAM_LIGHT).put(sm(0.0, -1.0, np.cos(2 * PI * (2 * v + 0.2 * np.sin(2 * turn(u))))), CREAM_DARK, 0.6).c, bc.trunk_weights, ao=0.5)

# ================================================================ the sash and the belt over it
belt_w = lambda p: doublet_weights(Vector((p.x, p.y, 1.05)))


def sash(u, v, fine):
    t = turn(u)
    z = 1.052 + 0.082 * (v - 0.5) - 0.024 * np.sin(t)
    P = trunk_at(t, z, False, 0)
    d = 0.018 * (1 - np.abs(v * 2 - 1) ** 4) + 0.003 + 0.010 * sm(0.6, 1.0, np.abs(t))
    if fine:
        d = d + 0.005 * noise2(t * 2.2 + v, v * 9, 4)
    return P + xyz(np.sin(t), -np.cos(t), 0) * d[..., None]


def paint_sash(u, v, P, N):
    f = noise2(turn(u) * 2.2 + v, v * 9, 4)
    p = Paint(u.shape, 0xc08a34).put((v * 7) % 1 < 0.35, 0x2f6a66).put(sm(0, -0.8, f), 0x4a2c10, 0.6).put(sm(0.1, 0.9, f), 0xf0cc80, 0.4)
    b = (v - 0.32) / 0.36
    on = (b > 0) & (b < 1)
    q = leather(Paint(u.shape, INK_DARK), P, 0.6)
    p.put(on, q.c).put(on & (np.abs(np.abs(b - 0.5) - 0.40) < 0.05), GOLD, 0.8)
    return cloth(p, P, 0.06).put(np.hypot(((u * 30) % 1 - 0.5) * 0.028, (b - 0.5) * 0.030) < 0.0045, GOLD_LIGHT).c


add('sash', sash, 20, [0, 0.12, 0.5, 0.88, 1.0], (380, 74), paint_sash, belt_w, axis=lambda P: P * np.array([0, 0, 1]))
BUCK = np.array([0.0, -0.132, 1.049])


def paint_buckle(u, v, P, N):
    x, z = np.abs(P[..., 0]) / 0.048, (P[..., 2] - BUCK[2]) / 0.046
    p = gold(Paint(u.shape, GOLD), P, N)
    p.put(np.hypot(x, z) < 0.80, INK_DARK)
    # A skull, crowned.
    s = (np.hypot(x, (z - 0.06) * 1.1) < 0.44) | ((x < 0.24) & (np.abs(z + 0.38) < 0.18))
    p.put(s, CREAM_LIGHT).put(np.hypot(x - 0.18, (z + 0.02)) < 0.125, INK_DARK).put((x < 0.05) & (np.abs(z + 0.20) < 0.06), INK_DARK)
    p.put((x < 0.22) & (np.abs(z + 0.46) < 0.08) & ((x * 12) % 1 < 0.3), INK_DARK)
    p.put((x < 0.36) & (z > 0.40) & (z < 0.50 + 0.18 * np.abs(np.cos(x * 13))), GOLD_LIGHT)
    return p.put(np.abs(np.hypot(x, z) - 0.84) < 0.035, GOLD_DARK).c


add('buckle', slab(BUCK, (0.048, 0.018, 0.046), 2.4), 12, SLAB_V, (100, 92), paint_buckle, belt_w, ao=0.3)


def sash_end(rows, seed):
    fn = patch(rows)
    return lambda u, v, fine: fn(u, v, fine) + np.array([0.4, -0.8, 0]) * np.asarray((0.012 * np.cos(2 * PI * u + seed) * v) + (0.004 * noise2(u * 5, v * 6, seed) if fine else 0))[..., None]


def paint_end(u, v, P, N):
    p = Paint(u.shape, 0xc08a34).put((u * 5) % 1 < 0.35, 0x2f6a66)
    p.put(sm(0.15, 0.0, v), 0x4a2c10, 0.6).put((v > 0.86) & ((u * 16) % 1 < 0.4), 0x4a2c10, 0.9).put((v > 0.82) & (v < 0.86), GOLD_LIGHT)
    return cloth(p, P, 0.08).c


add('sash_end', sash_end([[(-0.108, -0.118, 1.080), (-0.130, -0.104, 1.080), (-0.146, -0.082, 1.078)], [(-0.118, -0.172, 0.980), (-0.162, -0.152, 0.975), (-0.196, -0.112, 0.975)],
                          [(-0.120, -0.202, 0.850), (-0.176, -0.176, 0.840), (-0.224, -0.128, 0.850)], [(-0.128, -0.214, 0.730), (-0.186, -0.186, 0.690), (-0.236, -0.136, 0.710)]], 1.0), 4, 5, (90, 200), paint_end, doublet_weights,
    closed=False, axis=lambda P: np.array([0, 0.05, 0.9]))
add('sash_knot', slab((-0.128, -0.112, 1.072), (0.030, 0.026, 0.032), 2.3, -0.8), 7, SLAB_V, (44, 40), lambda u, v, P, N: folds(Paint(u.shape, 0xc08a34), P, N, 0x4a2c10, 0xf0cc80, 0.6).c, belt_w)

# ================================================================ breeches, and boots above the knee
THIGH = profile([(0.56, 0.062, 0.068, 0.100, -0.002), (0.66, 0.068, 0.076, 0.101, -0.004), (0.76, 0.083, 0.094, 0.101, -0.003), (0.86, 0.085, 0.096, 0.096, 0.002), (0.94, 0.074, 0.082, 0.088, 0.006), (1.00, 0.050, 0.056, 0.072, 0.008)])


def breeches(u, v, fine):
    z = 0.655 + v * 0.345
    rx, ry, cx, cy = THIGH(z)
    t = turn(u)
    d = 0.004 * noise2(np.sin(t) * 2 + z * 22, z * 12, 13) if fine else 0.0
    return ring(t, rx + d, ry + d, 0.0, z) + xyz(cx, cy, 0)


def paint_breeches(u, v, P, N):
    t, z = turn(u), P[..., 2]
    p = Paint(u.shape, CREAM)
    p.put((u * 24) % 1 < 0.22, 0x8c7a66, 0.65)
    a = np.abs(t - PI / 2) * 0.09
    p.put(a < 0.014, INK).put(np.abs(a - 0.014) < 0.002, GOLD).put(np.hypot(a, ((z / 0.045) % 1 - 0.5) * 0.045) < 0.0062, GOLD_LIGHT)
    p.mul(1 - 0.28 * sm(0.0, 0.07, 0.1 - P[..., 0]))
    return cloth(p, P, 0.07).c


add('breeches', breeches, 11, [0, 0.25, 0.5, 0.75, 1.0], (170, 130), paint_breeches, bc.leg_weights, mirror=True)
BOOT = profile([(0.050, 0.037, 0.047, 0.004), (0.10, 0.036, 0.044, 0.006), (0.20, 0.044, 0.050, 0.012), (0.32, 0.057, 0.064, 0.016), (0.42, 0.054, 0.060, 0.010), (0.52, 0.056, 0.062, -0.002), (0.60, 0.070, 0.078, -0.002), (0.665, 0.088, 0.098, -0.003), (0.72, 0.102, 0.112, -0.004)])


def boot(u, v, fine):
    t = turn(u)
    top = 0.708 + 0.026 * np.cos(t)  # higher in front, over the knee
    z = 0.050 + (top - 0.050) * v
    rx, ry, y0 = BOOT(z)
    d = 0.0
    if fine:
        d = 0.0060 * np.cos(z * 125 + 2.2 * np.sin(t + 0.5) + 3 * noise2(t * 0.8, z * 9, 4)) * (gauss(z - 0.13, 0.040) + 0.7 * gauss(z - 0.50, 0.035) * (np.cos(t) < 0.3))
        d = d + 0.003 * noise2(t * 2, z * 14, 8)
    return ring(t, rx + d, ry + d, y0, z) + xyz(0.1, 0, 0)


def paint_leather(p, P, N):
    p.put(sm(0.0, 0.7, N[..., 2]), INK_LIGHT, 0.55).put(sm(-0.05, -0.7, N[..., 2]), INK_DARK, 0.4)
    return p.mul(1 + 0.10 * noise(P, 60) + 0.06 * noise(P, 200)).put(sm(0.8, 1.15, noise(P, 34) + 0.5 * noise(P, 140)), 0xa0a2b0, 0.30)


def paint_boot(u, v, P, N):
    t = turn(u)
    p = paint_leather(Paint(u.shape, INK), P, N)
    p.put(sm(0.55, 0.95, np.cos(t - 0.5)) * (v > 0.10), INK_LIGHT, 0.35)  # the polish on the shin
    e = (1 - v) * 0.64
    braid(p, (e > 0.006) & (e < 0.056), u * 16, (e - 0.006) / 0.050).put(e < 0.006, GOLD_LIGHT)
    for z0 in (0.155, 0.445):
        b = np.abs(P[..., 2] - z0 - 0.010 * np.sin(t))
        p.put(b < 0.013, INK_DARK).put((b < 0.013) & (b > 0.0095), GOLD, 0.7)
        p.put((b < 0.016) & (np.abs(t - 1.0) < 0.26), GOLD).put((b < 0.008) & (np.abs(t - 1.0) < 0.16), INK_DARK)
    p.put(P[..., 2] < 0.016, 0x120e10)
    return dirt(p, P, 0.16, 0x4d4034, 0.5).c


add('boot', boot, 11, [0, 0.10, 0.25, 0.42, 0.58, 0.73, 0.87, 1.0], (240, 270), paint_boot, bc.leg_weights, mirror=True)
M.feet(paint_boot, width=0.84, length=1.04, height=0.95, curl=0.010, size=(100, 90))

# ================================================================ the captain's coat (Team colour), open in front and flying behind
COAT = profile([(0.30, 0.392, 0.400, 0.050), (0.50, 0.336, 0.330, 0.034), (0.70, 0.282, 0.258, 0.020), (0.86, 0.236, 0.204, 0.010), (0.96, 0.200, 0.166, 0.004), (1.06, 0.152, 0.126, 0.0)])
OPEN = lambda z: np.interp(z, [0.28, 0.60, 0.90, 1.06, 1.20, 1.40, 1.50, 1.56], [1.42, 1.22, 1.00, 0.86, 0.84, 0.86, 0.80, 0.62])


def coat_at(t, z, out, fine):
    A = trunk_at(t, np.clip(z, 1.0, 1.6), False, 0)
    A = A + xyz(np.sin(t), -np.cos(t), 0) * (0.016 + np.asarray(out))[..., None]
    rx, ry, y0 = COAT(z)
    f = np.cos(9 * t + 0.6 * np.sin(2 * t))
    d = 0.026 * f * sm(0.98, 0.45, z) + out
    if fine:
        d = d + 0.006 * noise2(t * 6, z * 4, 5) * sm(1.0, 0.7, z)
    B = ring(t, rx + d, ry + d, y0, z)
    k = sm(1.10, 0.98, z)[..., None]
    return A * (1 - k) + B * k


def coat_z(u, v):
    hem = 0.330 - 0.055 * np.cos(4 * PI * u) + 0.10 * (np.abs(u - 0.5) * 2) ** 6  # u 0.5 is behind
    return 1.560 + (hem - 1.560) * v


def coat(u, v, fine):
    z = coat_z(u, v)
    o = OPEN(z)
    t = o + u * (2 * PI - 2 * o)
    return coat_at(t, z, 0.0, fine)


def paint_coat(u, v, P, N):
    z = coat_z(u, v)
    t = np.arctan2(P[..., 0], -P[..., 1]) % (2 * PI)
    p = Paint(u.shape, 0xe2e2e2)
    f = np.cos(9 * t + 0.6 * np.sin(2 * t)) * sm(1.0, 0.6, z)
    p.put(sm(0.0, -1.0, f), 0x707070, 0.70).put(sm(0.3, 1.0, f), TEAM_LIGHT, 0.5)
    folds(p, P, N, 0x868686, TEAM_LIGHT, 0.25)
    # A large faint figure in the weave, the vent behind.
    row = z / 0.150
    p.put(vine(u * 13 + 0.5 * (np.floor(row) % 2), row % 1), 0x9a9a9a, 0.40)
    p.put((np.abs(t - PI) < 0.012) & (z < 0.98), 0x4a4a4a, 0.85)
    # The seams of the back, and a broad worked hem.
    for c in (PI - 0.62, PI, PI + 0.62):
        w = np.abs(t - c - (0.10 * np.sign(c - PI)) * np.sin((z - 1.1) * 5) * 0) * 0.13
        p.put((w < 0.0045) & (z > 1.06), 0x585858, 0.8).put((np.abs(w - 0.008) < 0.0014) & (z > 1.06) & ((z * 70) % 1 < 0.6), TEAM_LIGHT, 0.8)
    e = (1 - v) * 1.22
    b = (e > 0.030) & (e < 0.130)
    p.put(b, 0x565656).put(b & vine(u * 17, np.clip((e - 0.030) / 0.100, 0, 1)), TEAM_LIGHT, 0.95)
    for q in (0.020, 0.140):
        p.put(np.abs(e - q) < 0.006, TEAM_LIGHT, 0.95)
    p.put(e < 0.010, 0x565656)
    cloth(p, P, 0.08)
    return dirt(p, P, 0.52, 0x7a7068, 0.35).c


CV = [0, 0.06, 0.13, 0.22, 0.32, 0.40, 0.48, 0.58, 0.70, 0.84, 1.0]
add('coat', coat, 26, CV, (560, 430), paint_coat, robe_weights, closed=False, team=True, axis=lambda P: P * np.array([0, 0, 1]))


def lapel(u, v, fine):
    """The coat's edge turned back, from the collar to the hem: `u` across it."""
    z = coat_z(0.0 * u, v * 0.995)
    wide = np.interp(v, [0, 0.10, 0.28, 0.40, 0.55, 1.0], [0.34, 0.46, 0.34, 0.20, 0.17, 0.16])
    t = OPEN(z) - 0.02 + u * wide
    return coat_at(t, z, 0.007 + 0.010 * np.sin(PI * u) * sm(0.45, 0.2, v), False)


def paint_lapel(u, v, P, N):
    p = Paint(u.shape, INK)
    folds(p, P, N, INK_DARK, INK_LIGHT, 0.35)
    cloth(p, P, 0.08)
    braid(p, u < 0.30, v * 40, u / 0.30)
    p.put(u > 0.93, GOLD, 0.9)
    s = ((v / 0.050) % 1 - 0.5) * 0.061
    r = np.hypot(s, (u - 0.64) * 0.045)
    on = (v > 0.05) & (v < 0.52)
    return p.put(on & (np.abs(s) < 0.0025) & (u > 0.36) & (u < 0.90), GOLD, 0.8).put(on & (r < 0.0105), GOLD_DARK).put(on & (r < 0.0090), GOLD).put(on & (np.hypot(s - 0.003, (u - 0.58) * 0.045) < 0.0034), GOLD_LIGHT).c


add('lapel', lapel, [0, 0.5, 1.0], CV, (70, 420), paint_lapel, robe_weights, closed=False, mirror=True, axis=lambda P: P * np.array([0, 0, 1]), ao=0.6)

# ================================================================ sleeves (Team colour), great turned-back cuffs, lace, gloves
SLEEVE = profile([(0.105, 0.052, 0.054, 1.496), (0.16, 0.066, 0.066, 1.506), (0.22, 0.070, 0.068, 1.512), (0.30, 0.060, 0.060, 1.517), (0.40, 0.052, 0.052, 1.520), (0.50, 0.050, 0.050, 1.52), (0.58, 0.056, 0.056, 1.52), (0.62, 0.056, 0.056, 1.52)])


def sleeve(u, v, fine):
    x = 0.105 + 0.505 * v
    hy, hz, cz = SLEEVE(x)
    a = u * 2 * PI
    d = 0.0
    if fine:
        d = 0.005 * noise2(np.cos(a) * 2 + x * 34, np.sin(a) * 2 + 9, 6) + 0.004 * np.cos(x * 210 + 2 * np.sin(a)) * gauss(x - 0.50, 0.04)
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    p = Paint(u.shape, 0xe4e4e4)
    folds(p, P, N, 0x808080, TEAM_LIGHT, 0.35)
    f = noise2(np.cos(u * 2 * PI) * 2 + P[..., 0] * 34, np.sin(u * 2 * PI) * 2 + 9, 6)
    p.put(sm(0.0, -0.9, f), 0x868686, 0.45)
    b = np.abs(P[..., 0] - 0.345) < 0.024
    p.put(b, 0x565656).put(b & vine(u * 7, np.clip((P[..., 0] - 0.321) / 0.048, 0, 1)), TEAM_LIGHT, 0.95)
    return cloth(p, P, 0.08).c


add('sleeve', sleeve, 11, [0, 0.12, 0.24, 0.40, 0.58, 0.78, 1.0], (190, 190), paint_sleeve, arm_weights, mirror=True, ao=0.6, team=True)


def cuff(u, v, fine):
    a = u * 2 * PI
    x = np.interp(v, [0, 0.10, 0.9, 1.0], [0.700, 0.704, 0.560, 0.566])
    r = np.interp(v, [0, 0.10, 0.9, 1.0], [0.046, 0.064, 0.096, 0.056])
    r = r + 0.004 * np.cos(3 * a + 1)
    return xyz(x - 0.018 * np.sin(a) * v, r * np.cos(a), 1.52 + r * np.sin(a))


def paint_cuff(u, v, P, N):
    p = Paint(u.shape, INK)
    folds(p, P, N, INK_DARK, INK_LIGHT, 0.45)
    cloth(p, P, 0.08)
    braid(p, (v > 0.66) & (v < 0.90), u * 15, (v - 0.66) / 0.24)
    c = np.hypot(((u * 6) % 1 - 0.5) * 0.085, (v - 0.40) * 0.16)
    p.put(c < 0.0125, GOLD_DARK).put(c < 0.0110, GOLD).put(np.hypot(((u * 6) % 1 - 0.46) * 0.085, (v - 0.43) * 0.16) < 0.004, GOLD_LIGHT)
    return p.put(v < 0.10, GOLD, 0.8).put(v > 0.93, INK_DARK, 0.6).c


add('cuff', cuff, 12, [0, 0.10, 0.5, 0.9, 1.0], (200, 110), paint_cuff, bc.rigid('forearm_L'), mirror=True, ao=0.7)


def lace(u, v, fine):
    a = u * 2 * PI
    k = np.cos(8 * a)
    r = 0.034 + 0.026 * v + 0.007 * v * k
    return xyz(0.690 + 0.052 * v, r * np.cos(a), 1.52 + r * np.sin(a))


add('lace', lace, 16, [0, 1.0], (150, 34), lambda u, v, P, N: Paint(u.shape, CREAM_LIGHT).put(sm(0.0, -1.0, np.cos(16 * PI * u)), CREAM_DARK, 0.6).put((v > 0.55) & (np.sin(u * 300) * np.sin(v * 22) > 0.2), CREAM_DARK, 0.7).c, wrist_weights, mirror=True,
    axis=lambda P: P * np.array([1, 0, 0]) + np.array([0.0, 0, 1.52]), ao=0.5)


def paint_glove(u, v, P, N):
    p = leather(Paint(u.shape, 0x6a4634), P, 0.7)
    folds(p, P, N, HIDE_DARK, 0xb08058, 0.45)
    return p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.05, HIDE_DARK, 0.5).c


add('wrist', tube([(0.67, 0, 1.52), (0.72, 0, 1.521), (0.755, 0, 1.522), (0.79, 0, 1.526)], [(0.033, 0.033), (0.031, 0.030), (0.027, 0.025), (0.031, 0.022)], (0, 0, 1)), 8, 3, (70, 50), paint_glove, wrist_weights, mirror=True)
M.hands(paint_glove, size=1.0, segs=4)

# ================================================================ the golden shell on her right shoulder
RIBS = 9


def shell(u, v, fine):
    """A scallop laid over the shoulder: its hinge by the neck, its ribs fanning down the arm."""
    a = (u - 0.5) * 2 * 1.75  # round the arm, 0 on top
    k = np.abs(np.cos((u - 0.0) * RIBS * PI))
    x = 0.105 + (0.262 + 0.020 * k) * v * (1 - 0.30 * (np.abs(u - 0.5) * 2) ** 2.2)
    r = 0.040 + 0.092 * np.sin(np.clip(v * 1.15, 0, 1) * PI / 2) ** 0.8 + 0.018 * v ** 3
    d = 0.010 * (k - 0.5) * sm(0.05, 0.5, v)
    if fine:
        d = d + 0.0025 * np.cos(v * 60) * sm(0.2, 0.5, v)
    return xyz(-x, (r + d) * np.sin(a) * 1.05, 1.508 + (r + d) * np.cos(a))


def paint_shell(u, v, P, N):
    k = np.abs(np.cos(u * RIBS * PI))
    p = gold(Paint(u.shape, 0xd8a84a), P, N)
    p.put(sm(0.40, 0.0, k) * sm(0.03, 0.2, v), GOLD_DARK, 0.75).put(sm(0.75, 1.0, k) * sm(0.1, 0.4, v), GOLD_LIGHT, 0.50)
    p.put(sm(0.4, 1.0, np.cos(v * 60)) * sm(0.2, 0.5, v), GOLD_DARK, 0.28).put(v > 0.955, GOLD_LIGHT, 0.9).put(np.abs(v - 0.94) < 0.010, GOLD_DARK, 0.9)
    return p.put(sm(0.7, 1.2, fbm(P, 22)), 0x5a7a62, 0.35).c


SHELL_W = lambda p: bc.blend({'spine': 1}, {'upperArm_R': 1}, 0.25 + 0.63 * bc.smooth(0.11, 0.22, -p.x))
add('shell', shell, 2 * RIBS, [0, 0.12, 0.3, 0.55, 0.8, 1.0], (300, 200), paint_shell, SHELL_W, closed=False, axis=lambda P: P * np.array([1, 0, 0]) + np.array([0, 0, 1.49]), ao=0.5)


def paint_pearl(u, v, P, N):
    return Paint(u.shape, 0xe8e2da).put(sm(0.1, -0.9, N[..., 2]), 0x8a7f92, 0.7).put(sm(0.75, 0.95, N[..., 2] * 0.7 - N[..., 1] * 0.7), 0xffffff).c


add('pearl', slab((-0.118, -0.060, 1.560), (0.022, 0.022, 0.022), 2.0), 8, SLAB_V, (44, 40), paint_pearl, lambda p: SHELL_W(Vector((-0.12, 0, 1.55))), ao=0.2)

# ================================================================ the head
BIG = 1.045
HEAD_ROWS = [
    (1.54, 0.036, 0.036, 0.046), (1.590, 0.035, 0.037, 0.046), (1.604, 0.034, 0.046, 0.050), (1.613, 0.027, 0.073, 0.053), (1.622, 0.030, 0.082, 0.058), (1.638, 0.044, 0.0845, 0.070),
    (1.658, 0.0560, 0.085, 0.082), (1.685, 0.0660, 0.086, 0.092), (1.710, 0.0710, 0.087, 0.099), (1.740, 0.0725, 0.089, 0.102), (1.775, 0.068, 0.082, 0.096), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0325, 1.7050)
EYE_SIZE = (0.0178, 0.0116)
TILT, OPEN_ = 0.15, 0.50
MOUTH = 1.6480


def relief(ax, z, front, fine):
    k = np.clip((1.720 - z) / (1.720 - 1.6765), 0, 1)
    d = (0.0195 * np.where(z > 1.6765, k ** 1.15, sm(1.6590, 1.6780, z)) + 0.0020 * gauss(z - 1.6790, 0.006)) * gauss(ax, 0.0060 + 0.0026 * k)
    d = d + 0.0022 * gauss(ax - 0.0084, 0.0040) * gauss(z - 1.6740, 0.005)
    d = d - 0.0078 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7060, 0.0135)
    d = d + 0.0010 * gauss(z - 1.7330, 0.0100) * sm(0.066, 0.03, ax)
    d = d + 0.0066 * gauss(ax - 0.0460, 0.0150) * gauss(z - 1.6830, 0.0120)
    d = d - 0.0018 * gauss(ax - 0.0395, 0.0125) * gauss(z - 1.6590, 0.0120)
    d = d + 0.0066 * gauss(ax, 0.0160) * gauss(z - MOUTH - 0.0042, 0.0042) + 0.0074 * gauss(ax, 0.0150) * gauss(z - MOUTH + 0.0054, 0.0054)
    d = d - 0.0016 * gauss(ax, 0.013) * gauss(z - 1.6360, 0.0042) + 0.0046 * gauss(ax, 0.0115) * gauss(z - 1.6230, 0.0072)
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0190) ** 2 + ((z - EYE[1]) / 0.0124) ** 2)
        d = d + 0.0045 * sm(1.05, 0.2, e) - 0.0014 * gauss(e - 1.18, 0.12)
        d = d - 0.0030 * gauss(z - MOUTH, 0.0011) * sm(0.021, 0.016, ax)
        d = d - 0.0011 * gauss(ax, 0.0020) * gauss(z - 1.6600, 0.0035)
    return d


HEAD_ZS = np.array([1.56, 1.592, 1.606, 1.6135, 1.622, 1.631, 1.6365, 1.6425, 1.6480, 1.652, 1.659, 1.6665, 1.673, 1.679, 1.692, 1.706, 1.719, 1.735, 1.785])
PIVOT = np.array([0, 0, 1.73])
face = skull(HEAD_ROWS, relief)


def head(u, v, fine):
    return (face(u, v, fine) - PIVOT) * BIG + PIVOT


def paint_head(u, v, P, N):
    P = (P - PIVOT) / BIG + PIVOT
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.25, 0xcc8468)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.047, 1.6760, 0.016, 0.010, 0xe08a72, 0.45)
    shade(0.050, 1.660, 0.010, 0.012, 0xc48468, 0.40)
    shade(0.047, 1.6900, 0.011, 0.006, 0xfde6d0, 0.55)
    shade(0.0, 1.700, 0.0028, 0.014, 0xfde6d0, 0.50)
    shade(0.0, 1.6790, 0.007, 0.005, 0xe39a80, 0.30)
    shade(0.0, 1.6355, 0.010, 0.0025, 0xc08a6c, 0.30)
    shade(0.0, 1.6680, 0.0110, 0.0060, 0xf4c8aa, 0.85)
    freckle = sm(0.62, 0.85, noise(P, 330)) * np.maximum(gauss(x - 0.030, 0.022) * gauss(z - 1.6850, 0.009), 0.8 * gauss(x, 0.012) * gauss(z - 1.690, 0.008))
    p.put(front * freckle, 0xb87048, 0.40)
    p.put(sm(1.616, 1.600, z), 0xb07c66, 0.60)
    p.put(front * sm(0.0026, 0.0012, np.hypot(x - 0.0056, (z - 1.6700) * 1.5)), 0x8a4c3a, 0.6)
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    # Smoke on the lids, drawn out at the corners.
    shade(0.037, 1.7150, 0.019, 0.0070, 0x6e3f48, 0.65)
    p.put(front & (ez > 0) & (ez < 1.10 * lid) & (np.abs(ex) < 1.08), 0x7c4650, 0.80)
    p.put(front * gauss(ez - 0.86 * lid, 0.12) * (np.abs(ex) < 0.8), 0xe0a890, 0.35)
    p.put(front * gauss(ez - 1.16 * lid - 0.03, 0.06) * (np.abs(ex) < 1.0), 0x5a2c30, 0.75)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x35b482, rim=0x0f4a38, white=0xf8f2e8, lid=0x1c0e10, look=0.0010, tilt=TILT, open_=OPEN_)
    shade(0.031, 1.6893, 0.013, 0.0016, 0xa8685a, 0.40)
    edge = np.where(ex < 0.80, OPEN_ * lid, OPEN_ * (1 - 0.85 * 0.64) + 0.75 * (ex - 0.80))
    thick = np.interp(ex, [-1.10, -0.6, 0.3, 0.95, 1.50], [0.04, 0.13, 0.24, 0.32, 0.0])
    p.put(front & (ex > -1.10) & (ex < 1.50) & (ez > edge - 0.08) & (ez < edge + thick), 0x170b0d, 0.97)
    comb = np.abs(((ex * 5.5 - (ez - edge) * 1.3) % 1) - 0.5) * 2
    reach = np.interp(ex, [-0.4, 0.4, 1.0, 1.35], [0.0, 0.20, 0.34, 0.0])
    p.put(front & (ex > -0.4) & (ex < 1.35) & (ez > edge) & (ez < edge + thick + reach * (1 - comb)), 0x170b0d, 0.9)
    p.put(front * sm(1.752, 1.785, z + 0.004 * noise2(X * 260, z * 20, 2)), HAIRS[0], 0.6)
    # High arched brows, her right one asking a question.
    lift = np.where(X < 0, 0.0050, 0.0) * sm(0.018, 0.045, x)
    bz = np.interp(x, [0.012, 0.022, 0.034, 0.046, 0.056, 0.067], [1.7285, 1.7330, 1.7375, 1.7395, 1.7365, 1.7290]) + lift
    bw = np.interp(x, [0.0115, 0.016, 0.030, 0.046, 0.067], [0.0, 0.0029, 0.0029, 0.0020, 0.0])
    p.put(front & (np.abs(z - bz) < bw), 0x5c1c18, 0.94)
    # Full dark lips in a smirk, up on her left.
    curl = np.clip(X - 0.002, 0, 1)
    m = MOUTH + 0.22 * curl + 8.0 * curl ** 2 + 2.0 * np.clip(-X - 0.010, 0, 1) ** 2 + 0.0007 * np.cos(X * 420) * (x < 0.015)
    half = np.where(X > 0, 0.0212, 0.0195)
    up = 0.0082 * np.clip(1 - (x / half) ** 1.7, 0, 1) * (1 - 0.26 * gauss(x, 0.0032))
    lo = 0.0104 * np.clip(1 - (x / (half * 0.97)) ** 2.6, 0, 1)
    lips = front & (z < m + up) & (z > m - lo) & (x < half)
    p.put(lips, 0xa82c38).put(lips * sm(m, m + 0.004, z), 0x7e1c2a, 0.7).put(lips * gauss(z - m + 0.0050, 0.0018) * gauss(x - 0.002, 0.0085), 0xf09a96, 0.8)
    p.put(front & (np.abs(z - m) < 0.0009) & (x < half + 0.0018), 0x340a12, 0.95)
    p.put(front * gauss(X - 0.0262, 0.0022) * gauss(z - m - 0.001, 0.0045), 0xa8644e, 0.75)
    p.put(front & (np.hypot(X + 0.0285, z - 1.6415) < 0.0016), 0x3a2220, 0.95)
    # A thin white scar through the asking brow.
    along, off = z - 1.7400, (-X - 0.0500) + 0.30 * (z - 1.7400)
    p.put(front * (np.abs(along) < 0.013) * gauss(off, 0.0011), 0xfae4d4, 0.95)
    return p.c


def soft_shadows(p):
    """Light the hollows under the nose and the lower lip mostly as if the face were smooth there, or they turn into hard black shapes."""
    plain = skull(HEAD_ROWS, lambda ax, z, front, fine: 0 * z)
    smooth = Piece('smooth', lambda u, v, fine: (plain(u, v, False) - PIVOT) * BIG + PIVOT, 1, 1, (1, 1), None, None)
    own = p.normals

    def normals(u, v, fine):
        P = (head(u, v, False) - PIVOT) / BIG + PIVOT
        x, z = np.abs(P[..., 0]), P[..., 2]
        k = np.maximum(0.68 * sm(0.022, 0.012, x) * sm(1.6545, 1.6600, z) * sm(1.6800, 1.6735, z), 0.70 * sm(0.030, 0.015, x) * sm(1.6240, 1.6300, z) * sm(1.6450, 1.6395, z))
        k = np.maximum(k * (P[..., 1] < 0), 0.35 * sm(0.030, 0.040, x) * sm(1.640, 1.655, z) * sm(1.700, 1.690, z))[..., None]
        n = own(u, v, fine) * (1 - k) + smooth.normals(u, v, False) * k
        return n / np.linalg.norm(n, axis=-1, keepdims=True)
    p.normals = normals


add('head', head, 24, (HEAD_ZS - 1.56) / 0.225, (400, 270), paint_head, HEAD, ao=0.15, bump=0.6)
soft_shadows(M.pieces[-1])


def hoop(u, v, fine):
    a, b = v * 2 * PI, u * 2 * PI
    r = 0.024 + 0.0034 * np.cos(b)
    return HOOP + xyz(0.0034 * np.sin(b), r * np.sin(a), r * np.cos(a))


HOOP = np.array([0.086, 0.004, 1.640])


def hoop_axis(P):
    d = (P - HOOP) * np.array([0, 1, 1])
    return HOOP + 0.024 * d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 1e-6)


add('hoop', hoop, 4, 11, (18, 70), lambda u, v, P, N: Paint(u.shape, 0xe0b45c).put(sm(0.2, 0.8, N[..., 2]), 0xfff0b8, 0.8).put(sm(0.0, -0.8, N[..., 2]), 0x7a5522, 0.7).c, HEAD, mirror=True, ao=0, axis=hoop_axis)

# ================================================================ the mane: parted on her right, blown out to her left
MID = np.array([0, 0.014, 1.722])
ROOT = np.array([-0.030, 0.020, 1.822]) - MID


def scalp(D, more=0.0):
    """The point of the hair's surface in the direction `D` from the middle of the skull."""
    D = D / np.linalg.norm(D, axis=-1, keepdims=True)
    r = np.stack([np.full(D.shape[:-1], 0.0900), np.where(D[..., 1] < 0, 0.1130, 0.1180), np.where(D[..., 2] > 0, 0.1040, 0.1500)], -1)
    k = ((np.abs(D) / r) ** 2.2).sum(-1) ** (-1 / 2.2)
    return MID + D * (k + more)[..., None]


def hairline(t):
    z = np.interp(np.abs(t), [0, 0.30, 0.65, 0.95, 1.15, 1.40, 1.70, 1.95, 2.15, 2.5, PI], [1.782, 1.784, 1.776, 1.758, 1.728, 1.690, 1.660, 1.640, 1.625, 1.612, 1.605])
    return ring(t, 0.075, 0.093 + 0 * t, 0.0, z) - MID


def cap(u, v, fine):
    t = turn(u) - 0.45 * np.sin(turn(u))
    H = hairline(t)
    H = H / np.linalg.norm(H, axis=-1, keepdims=True)
    Q = ROOT / np.linalg.norm(ROOT)
    way = H * (1 - v)[..., None] + Q * v[..., None]
    d = -0.014 * sm(0.12, 0.0, v) + 0.002 * np.cos(9 * t + 1.0) * sm(0.05, 0.3, v)
    if fine:
        d = d + 0.004 * noise2(u * 46, v * 2.0, 2.0)
    P = scalp(way, d)
    P[..., 2] = np.where(P[..., 2] > 1.812, 1.812 + 0.3 * (P[..., 2] - 1.812), P[..., 2])
    return P


def paint_mane(n, seed, tip=0.0):
    def paint(u, v, P, N):
        p = hair(u.shape, u, v, *HAIRS, n, seed)
        p.mul(1 + 0.10 * noise(P, 20))
        p.put(sm(0.25, 1.0, N[..., 2] * 0.8 - N[..., 1] * 0.45) * sm(-0.6, 0.6, strand_noise(u, v, n, seed + 4)), 0xf08a52, 0.42)
        p.put(sm(-0.1, -0.9, N[..., 2]), HAIRS[1], 0.45)
        p.put(sm(0.18, 0.0, v), HAIRS[1], 0.45)
        return p.put(sm(0.6, 1.0, v) * tip, 0xe87a48, 0.45).c
    return paint


add('cap', cap, 22, [0, 0.10, 0.28, 0.55, 0.8, 1.0], (260, 130), paint_mane(70, 3.0), HEAD, ao=0.6, axis=lambda P: MID)


def lock(name, path, r, thin, seed, sides=7, segs=8, size=(70, 210), weights=HEAD):
    k = np.linspace(0, 1, len(path))
    w = np.interp(k, [0, 0.18, 0.45, 0.72, 0.9, 1.0], [0.55, 0.95, 1.0, 0.78, 0.42, 0.02])
    add(name, tube(path, [(max(r * q, 0.001), max(r * q * thin, 0.001)) for q in w], (0.15, -1, 0.15), ridges=0.13, n_ridges=3, seed=seed), sides, segs, size, paint_mane(16, seed, 1.0), weights, ao=0.55)


# Over the brow from the parting, and out along the wind.
lock('sweep', [(-0.034, -0.062, 1.796), (0.012, -0.098, 1.796), (0.060, -0.083, 1.772), (0.094, -0.040, 1.728), (0.136, -0.008, 1.682), (0.195, 0.002, 1.655), (0.262, -0.010, 1.662), (0.322, -0.032, 1.692)], 0.034, 0.62, 1.0, 7, 11, (80, 260))
lock('wind_a', [(-0.010, -0.030, 1.796), (0.060, -0.012, 1.790), (0.140, 0.020, 1.762), (0.232, 0.046, 1.740), (0.330, 0.046, 1.752), (0.425, 0.020, 1.792)], 0.046, 0.70, 2.0)
lock('wind_b', [(0.020, 0.030, 1.785), (0.090, 0.066, 1.752), (0.175, 0.100, 1.690), (0.270, 0.118, 1.650), (0.370, 0.108, 1.655), (0.462, 0.076, 1.700)], 0.056, 0.66, 3.0)
lock('wind_c', [(0.018, 0.070, 1.765), (0.070, 0.124, 1.700), (0.145, 0.170, 1.612), (0.235, 0.196, 1.548), (0.335, 0.190, 1.530), (0.430, 0.156, 1.566)], 0.060, 0.62, 4.0)
lock('wind_d', [(0.004, 0.090, 1.750), (0.034, 0.150, 1.655), (0.090, 0.206, 1.535), (0.170, 0.240, 1.440), (0.264, 0.246, 1.396), (0.352, 0.222, 1.412)], 0.060, 0.60, 5.0)
lock('wind_e', [(-0.022, 0.092, 1.745), (-0.010, 0.158, 1.630), (0.030, 0.214, 1.490), (0.090, 0.250, 1.365), (0.166, 0.266, 1.290), (0.250, 0.256, 1.280)], 0.056, 0.60, 6.0)
# Her right side, drawn back past the ear and round behind.
lock('back_a', [(-0.036, -0.052, 1.794), (-0.074, -0.034, 1.770), (-0.092, 0.010, 1.715), (-0.088, 0.066, 1.645), (-0.058, 0.128, 1.555), (-0.012, 0.178, 1.450), (0.036, 0.206, 1.350)], 0.036, 0.72, 7.0)
lock('back_b', [(-0.040, 0.020, 1.788), (-0.084, 0.052, 1.742), (-0.096, 0.104, 1.655), (-0.080, 0.164, 1.540), (-0.040, 0.214, 1.410), (0.020, 0.246, 1.290), (0.080, 0.254, 1.200)], 0.050, 0.66, 8.0)
lock('wisp', [(-0.050, -0.074, 1.770), (-0.073, -0.066, 1.738), (-0.082, -0.058, 1.692), (-0.078, -0.058, 1.645), (-0.090, -0.070, 1.604)], 0.0115, 0.70, 9.0, 5, 6, (30, 100))

# ================================================================ the crown: small, stolen, and not quite straight


def tiara(u, v, fine):
    t = (u - 0.5) * 2 * 1.02 - 0.05
    peak = np.interp(np.abs(u - 0.5) * 2, [0, 0.10, 0.20, 0.32, 0.42, 0.56, 1.0], [0.046, 0.024, 0.021, 0.036, 0.020, 0.024, 0.012])
    z = 1.770 + 0.004 * np.cos(t) + v * peak + 0.010 * np.sin(t)
    return ring(t, 0.112 + 0.008 * v, 0.1290 + 0.008 * v, 0.006, z)


def paint_tiara(u, v, P, N):
    a = np.abs(u - 0.5) * 2
    p = gold(Paint(u.shape, GOLD), P, N)
    p.put(v < 0.10, GOLD_DARK, 0.8).put(v > 0.90, GOLD_LIGHT, 0.9).put(np.abs(v - 0.30) < 0.05, GOLD_DARK, 0.5)
    r = np.hypot(a * 0.125, (v - 0.45) * 0.046)
    p.put(r < 0.0115, GOLD_DARK).put(r < 0.0095, EMERALD).put(np.hypot((u - 0.482) * 0.25, (v - 0.55) * 0.046) < 0.0032, EMERALD_LIGHT)
    r = np.hypot((a - 0.32) * 0.125, (v - 0.45) * 0.036)
    return p.put(r < 0.0080, GOLD_DARK).put(r < 0.0062, 0xe8e2da).c


add('tiara', tiara, [0, 0.12, 0.22, 0.29, 0.34, 0.40, 0.45, 0.5, 0.55, 0.60, 0.66, 0.71, 0.78, 0.88, 1.0], [0, 1.0], (250, 44), paint_tiara, HEAD, closed=False, axis=lambda P: P * np.array([0, 0, 1]), ao=0.2)

result = M.finish()
