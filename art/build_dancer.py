"""
Generates the Palace Dancer Body (`dancer`): the best dancer in the sultan's palace, and she knows it. A black braid as thick as her arm,
ringed in gold, swings past her hips, huge silk trousers (Team colour) are gathered at gold anklets, and over a thin face veil her eyes are
laughing at you. A gold headpiece shaped like a palace dome, a plum bodice, puffed silk sleeves, a hip scarf heavy with coins.

    python art/build_dancer.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('dancer')
add = M.add

# ---- colours (sRGB)
SKIN, SKIN_DARK, SKIN_LIGHT = 0xc98f68, 0x8a5440, 0xe9bd94
IVORY, IVORY_DARK, IVORY_LIGHT = 0xe4d8c0, 0x9a8470, 0xfbf5e6
PLUM, PLUM_DARK, PLUM_LIGHT = 0x6a2f58, 0x34142e, 0xa8608c
GOLD, GOLD_DARK, GOLD_LIGHT = 0xd6a646, 0x6a481c, 0xffeaa8
RUBY, RUBY_LIGHT = 0xb01c3c, 0xff9aa8
HAIRS = (0x2a1d20, 0x0e090c, 0x6a4a48)
HEAD = bc.rigid('head')
INSIDE = lambda P: P * np.array([0, 0, 1.0])


def gold(p, P, N):
    return metal(p, P, N, 1.0, dents=0.6).put(sm(0.4, 1.1, noise(P, 45)), GOLD_DARK, 0.30)


def folds(p, P, N, dark, light, amount=0.45):
    return p.put(sm(0.05, 0.9, N[..., 2]), light, amount).put(sm(-0.05, -0.8, N[..., 2]), dark, amount)


def trim(p, mask, s, t, ground=PLUM_DARK, line=GOLD):
    """The cast's trim as she wears it: a scrolling gold vine between two cords."""
    t = np.clip(t, 0, 1)
    p.put(mask, ground).put(mask & vine(s, np.clip((t - 0.18) / 0.64, 0, 1)) & (t > 0.18) & (t < 0.82), line, 0.95)
    return p.put(mask & ((t < 0.12) | (t > 0.88)), line, 0.95)


def coins(p, s, off, r, pitch):
    """A row of gold coins: `s` metres along it, `off` metres from its middle."""
    a = ((s / pitch) % 1 - 0.5) * pitch
    q = np.hypot(a, off)
    p.put(q < r * 1.25, GOLD_DARK, 0.85).put(q < r, GOLD).put(np.abs(q - r * 0.62) < r * 0.12, GOLD_DARK, 0.7)
    return p.put(np.hypot(a + r * 0.3, off - r * 0.3) < r * 0.32, GOLD_LIGHT)


# ================================================================ trunk: bare waist and shoulders, a plum bodice
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.96, 0.160, 0.122, 0.002), (1.02, 0.144, 0.110, 0.001), (1.08, 0.121, 0.095, 0.0), (1.14, 0.106, 0.085, 0.0), (1.20, 0.109, 0.087, 0.0), (1.28, 0.127, 0.096, 0.0), (1.38, 0.148, 0.102, 0.0),
    (1.46, 0.156, 0.090, 0.004), (1.520, 0.134, 0.068, 0.008), (1.555, 0.070, 0.050, 0.010), (1.585, 0.038, 0.041, 0.008), (1.615, 0.034, 0.036, 0.006)])
Z0, Z1 = 0.97, 1.615


def bodice(P):
    """How far inside the bodice's edge a point is (m, about; negative on bare skin)."""
    x, z = np.abs(P[..., 0]), P[..., 2]
    back = P[..., 1] > 0
    top = np.where(back, 1.415, 1.424 + 0.012 * np.cos(np.clip(x - 0.066, -0.066, 0.066) * 47)) + 0.020 * sm(0.09, 0.13, x)
    low = np.where(back, 1.300, 1.300 - 0.020 * gauss(x, 0.035))
    strap = np.where((z < 1.60) & (z > 1.40), 0.012 - np.abs(x - 0.104), -1.0)
    return np.maximum(np.minimum(top - z, z - low), strap)


def trunk(u, v, fine):
    t, z = turn(u), Z0 + v * (Z1 - Z0)
    rx, ry, y0 = TRUNK(z)
    front, back = sm(0.0, 0.5, np.cos(t)), sm(0.0, 0.7, -np.cos(t))
    P = ring(t, rx, ry, y0, z)
    x = np.abs(P[..., 0])
    d = 0.0
    if fine:
        k = bodice(P)
        bare = sm(0.002, -0.003, k)
        d = 0.0055 * sm(-0.001, 0.003, k) + 0.003 * gauss(k - 0.006, 0.004)
        d = d + bare * front * (0.0040 * gauss(z - 1.538 - 0.10 * (x - 0.03), 0.006) * sm(0.012, 0.03, x) * sm(0.13, 0.09, x))  # collar bones
        d = d - bare * front * (0.0035 * gauss(x, 0.007) * sm(1.27, 1.22, z) * sm(1.08, 1.12, z) + 0.006 * gauss(np.hypot(x, (z - 1.080) * 0.7), 0.0045))
        d = d - bare * back * 0.0050 * gauss(x, 0.007)
        d = d + (1 - bare) * 0.0030 * noise2(t * 9, z * 20, 3)
    P = ring(t, rx + d, ry + d, y0, z)
    P[..., 1] -= front * (0.036 * gauss(x - 0.062, 0.046) * gauss(z - 1.378, 0.054) + 0.018 * gauss(x, 0.05) * gauss(z - 1.380, 0.050))
    return P


def paint_trunk(u, v, P, N):
    x, z, back = np.abs(P[..., 0]), P[..., 2], P[..., 1] > 0
    front = ~back
    p = skin(Paint(u.shape, SKIN), P, 0.35, 0xb4694c)
    p.put(front * gauss(x, 0.007) * sm(1.27, 1.22, z) * sm(1.08, 1.12, z), SKIN_DARK, 0.35)
    p.put(front * gauss(x - 0.034, 0.018) * gauss(z - 1.17, 0.07), SKIN_LIGHT, 0.35)
    p.put(front & (np.hypot(x, (z - 1.080) * 0.7) < 0.0050), SKIN_DARK, 0.85)
    p.put(front * gauss(z - 1.522 - 0.10 * x, 0.007) * sm(0.02, 0.05, x) * sm(0.13, 0.10, x), SKIN_DARK, 0.40)
    p.put(front * gauss(z - 1.540 - 0.10 * x, 0.005) * sm(0.012, 0.03, x) * sm(0.13, 0.10, x), SKIN_LIGHT, 0.6)
    p.put(back * gauss(x, 0.006), SKIN_DARK, 0.45)
    p.put(sm(1.565, 1.605, z), SKIN_DARK, 0.35)
    # The necklace: a gold collar with drops, painted with its shade.
    n = z - np.where(front, 1.492 + 0.60 * x, 1.552)
    s = turn(u) * 0.12
    p.put(gauss(n + 0.024, 0.008) * front, SKIN_DARK, 0.45)
    drop = np.abs((s / 0.020) % 1 - 0.5) * 2
    p.put(front & (n < 0.0) & (n > -0.028 + 0.022 * drop) & (x < 0.10), GOLD_DARK).put(front & (n < -0.002) & (n > -0.024 + 0.024 * drop) & (x < 0.10), GOLD)
    p.put(front & (np.hypot(((s / 0.020) % 1 - 0.5) * 0.020, n + 0.014) < 0.0036) & (x < 0.09), RUBY)
    p.put(np.abs(n - 0.003) < 0.0065, GOLD_DARK).put(np.abs(n - 0.003) < 0.0045, GOLD_LIGHT, 0.85)
    k = bodice(P)
    p.put(gauss(k, 0.008) * (k < 0), SKIN_DARK, 0.65)
    b = Paint(u.shape, PLUM)
    row = z / 0.042
    b.put(vine(u * 22 + 0.5 * (np.floor(row) % 2), row % 1), PLUM_LIGHT, 0.35)
    b.put(front * gauss(x - 0.062, 0.030) * gauss(z - 1.402, 0.020), PLUM_LIGHT, 0.45).put(sm(1.345, 1.300, z), PLUM_DARK, 0.45)
    cloth(b, P, 0.06)
    on = k < 0.020
    b.put(on, PLUM_DARK).put(on & vine(u * 40, np.clip(k / 0.020, 0, 1)), GOLD, 0.95).put((k < 0.004) | (np.abs(k - 0.020) < 0.0018), GOLD_LIGHT, 0.9)
    r = np.hypot(x, (z - 1.386) * 0.85)
    b.put(front & (r < 0.0150), GOLD_DARK).put(front & (r < 0.0130), GOLD).put(front & (r < 0.0085), RUBY).put(front & (np.hypot(P[..., 0] + 0.003, z - 1.389) < 0.0028), RUBY_LIGHT)
    return p.put(k > 0, b.c).c


def trunk_w(p):
    return bc.drape_weights(p) if p.z < 1.05 else bc.trunk_weights(p, neck=(1.57, 1.64))


TV = (np.array([0.97, 1.03, 1.09, 1.15, 1.21, 1.27, 1.315, 1.36, 1.40, 1.44, 1.49, 1.53, 1.556, 1.585, 1.615]) - Z0) / (Z1 - Z0)
add('trunk', trunk, 24, TV, (390, 300), paint_trunk, trunk_w)

# ================================================================ silk trousers (Team colour), widest low on the leg, gathered at the ankle
SEAT = profile([(0.74, 0.015, 0.040, 0.008), (0.80, 0.070, 0.085, 0.008), (0.87, 0.150, 0.114, 0.006), (0.94, 0.176, 0.128, 0.004), (1.00, 0.160, 0.122, 0.002), (1.05, 0.138, 0.106, 0.0)])


def seat(u, v, fine):
    z = 1.04 - 0.30 * v
    rx, ry, y0 = SEAT(z)
    return ring(turn(u), rx, ry, y0, z)


LEG = profile([  # z: x, y of the middle, half width, half depth
    (0.095, 0.100, 0.008, 0.044, 0.050), (0.120, 0.100, 0.008, 0.060, 0.066), (0.150, 0.106, 0.008, 0.118, 0.122), (0.200, 0.118, 0.010, 0.166, 0.162), (0.300, 0.134, 0.010, 0.198, 0.188),
    (0.430, 0.142, 0.006, 0.194, 0.184), (0.580, 0.138, 0.002, 0.168, 0.164), (0.740, 0.128, 0.002, 0.138, 0.144), (0.880, 0.114, 0.004, 0.110, 0.130), (0.980, 0.102, 0.004, 0.082, 0.112)])
LEG_V = np.array([0.0, 0.11, 0.23, 0.36, 0.50, 0.63, 0.74, 0.83, 0.895, 0.95, 1.0])
LEG_Z = np.array([0.98, 0.88, 0.75, 0.61, 0.47, 0.35, 0.255, 0.190, 0.150, 0.120, 0.095])


def pleats(a, z):
    """Fine silk gathers from the hip and the anklet, long slack folds between: -1 (deep) to 1 (crest)."""
    low, high = sm(0.42, 0.16, z), sm(0.56, 0.92, z)
    f = np.cos(15 * a + 0.9 * np.sin(2 * a) + 5 * z)
    g = np.cos(12 * a + 0.8 * np.sin(3 * a + 1) + 4 * z)
    s = np.cos(6 * a + 6 * z + 1.3 * np.sin(a + 6 * z))
    return f * low + g * high + 0.9 * s * (1 - low) * (1 - high)


def trouser_at(a, z, out=0.0, fine=False):
    x0, y0, rx, ry = LEG(z)
    d = 0.015 * np.cos(6 * a + 6 * z + 1.3 * np.sin(a + 6 * z)) * sm(0.15, 0.30, z) * sm(0.95, 0.70, z) + out
    if fine:
        q = pleats(a, z)
        d = d + 0.0095 * np.sign(q) * np.abs(q) ** 0.8 * sm(0.11, 0.16, z) + 0.002 * noise2(np.cos(a) * 5, z * 30 + np.sin(a) * 5, 4)
    return xyz(x0 + (rx + d) * np.sin(a), y0 - (ry + d) * np.cos(a), z)


def trouser(u, v, fine):
    return trouser_at(turn(u), np.interp(v, LEG_V, LEG_Z), 0.0, fine)


def paint_silk(p, P, q):
    p.put(sm(0.1, -1.0, q), 0x787878, 0.65).put(sm(0.35, 1.0, q), 0xffffff, 0.80)
    p.mul(1 + 0.05 * noise(P * np.array([1, 1, 0.15]), 200) + 0.06 * noise(P, 9))
    return p


def paint_trouser(u, v, P, N):
    a, z = turn(u), P[..., 2]
    q = pleats(a, z)
    p = paint_silk(Paint(u.shape, 0xd4d4d4), P, q)
    # Sprigs woven into the silk, and one broad band above the ankle.
    row = z / 0.085
    s, t = (a * 0.17 / 0.085 + 0.5 * (np.floor(row) % 2)) % 1 - 0.5, row % 1 - 0.5
    r, th = np.hypot(s, t), np.arctan2(s, t)
    p.put((r < 0.13 + 0.07 * np.cos(4 * th)) & (z > 0.40), 0x8c8c8c, 0.55)
    w = (z - 0.285 - 0.010 * np.sin(2 * a)) / 0.070
    on = (w > 0) & (w < 1)
    b = Paint(u.shape, 0x707070).put(vine(np.round(2 * PI * 0.19 / 0.10) * u, np.clip((w - 0.18) / 0.64, 0, 1)) & (w > 0.18) & (w < 0.82), 0xffffff, 0.95)
    b.put((w < 0.12) | (w > 0.88), 0xf6f6f6, 0.95).mul(1 + 0.18 * q)
    p.put(gauss(w - 0.5, 0.60), 0x8a8a8a, 0.30).put(on, b.c)
    p.put(sm(0.98, 0.82, z) * 0, 0x808080)
    return p.put(sm(0.24, 0.10, z + 0.04 * noise(P, 14)), 0x80766c, 0.40).c


def leg_w(p):
    """The leg's own, but the scarf's near the hips, so that a lifted thigh does not push through it."""
    return bc.blend(bc.leg_weights(p), bc.drape_weights(p), bc.smooth(0.80, 0.94, p.z))


add('seat', seat, 14, [0, 0.33, 0.66, 1.0], (150, 50), lambda u, v, P, N: paint_silk(Paint(u.shape, 0xb8b8b8), P, np.cos(17 * turn(u))).c, bc.drape_weights, team=True, ao=0.5)
add('trouser', trouser, 16, LEG_V, (420, 330), paint_trouser, leg_w, mirror=True, team=True)


def anklet(u, v, fine):
    a = turn(u)
    z = 0.148 - 0.062 * v
    r = np.interp(v, [0, 0.12, 0.5, 0.88, 1.0], [0.052, 0.066, 0.070, 0.066, 0.040])
    return xyz(0.1 + r * np.sin(a), 0.008 - (r + 0.006) * np.cos(a), z + 0.006 * np.cos(a))


def paint_anklet(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    p.put(np.abs(np.abs(v - 0.5) - 0.32) < 0.04, GOLD_DARK, 0.9)
    q = np.hypot(((u * 8) % 1 - 0.5) * 0.052, (v - 0.5) * 0.055)
    return p.put(q < 0.0115, GOLD_DARK).put(q < 0.0085, 0x7a2d64).put(q < 0.0035, 0xe8a0cc).c


add('anklet', anklet, 12, [0, 0.12, 0.5, 0.88, 1.0], (150, 38), paint_anklet, bc.leg_weights, mirror=True, ao=0.5)


def paint_slipper(u, v, P, N):
    p = Paint(u.shape, 0x4c2140)
    folds(p, P, N, PLUM_DARK, PLUM, 0.45)
    x, y, z = P[..., 0] - 0.105, P[..., 1], P[..., 2]
    top = (z > 0.030) & (y < -0.02)
    p.put(top & vine((y + 0.2) / 0.05, np.clip((x + 0.022) / 0.044, 0, 1)), GOLD, 0.9)
    p.put(z < 0.014, GOLD_DARK).put(np.abs(z - 0.017) < 0.003, GOLD)
    return dirt(p, P, 0.05, alpha=0.3).c


M.feet(paint_slipper, width=0.80, length=1.02, height=0.85, curl=0.035, size=(90, 80))

# ================================================================ the hip scarf, heavy with coins
SCARF = profile([(0.80, 0.258, 0.202, 0.004), (0.88, 0.240, 0.188, 0.004), (0.94, 0.214, 0.168, 0.003), (1.00, 0.172, 0.135, 0.002), (1.045, 0.150, 0.116, 0.001), (1.07, 0.136, 0.105, 0.0)])
SCALLOPS = 14


def scarf_z(u, v):
    t = turn(u)
    top = 1.050 - 0.030 * np.cos(t) * (np.cos(t) > 0) + 0.012 * np.sin(t)
    hem = 0.870 + 0.035 * np.sin(t) ** 2 - 0.035 * np.exp(-((t + 0.45) / 0.5) ** 2) - 0.022 * np.abs(np.cos(SCALLOPS / 2 * t))
    return top + (hem - top) * v


def scarf(u, v, fine):
    t, z = turn(u), scarf_z(u, v)
    rx, ry, y0 = SCARF(z)
    d = np.interp(v, [0, 0.08, 1], [-0.008, 0.005, 0.006]) + 0.006 * np.cos(SCALLOPS * t) * v
    if fine:
        d = d + 0.007 * np.sin(v * 13 + 1.5 * np.sin(t + 0.5) + 0.8 * np.sin(3 * t)) * sm(0.85, 0.5, v)
    return ring(t, rx + d, ry + d, y0, z)


def paint_scarf(u, v, P, N):
    t = turn(u)
    p = Paint(u.shape, PLUM)
    f = np.sin(v * 13 + 1.5 * np.sin(t + 0.5) + 0.8 * np.sin(3 * t))
    p.put(sm(0.1, -1.0, f), PLUM_DARK, 0.70).put(sm(0.2, 1.0, f), PLUM_LIGHT, 0.50)
    cloth(p, P, 0.06)
    s, h = t * 0.220, (1 - v) * 0.165
    p.put(h < 0.074, PLUM_DARK, 0.55)
    coins(p, s, h - 0.060, 0.0085, 2 * PI * 0.220 / (SCALLOPS * 3))
    p.put(np.abs(h - 0.078) < 0.0035, GOLD, 0.95).put(np.abs(h - 0.042) < 0.0030, GOLD, 0.95)
    coins(p, s, h - 0.020, 0.0150, 2 * PI * 0.220 / (SCALLOPS * 2))
    return p.put(v < 0.09, GOLD, 0.9).c


add('scarf', scarf, 28, [0, 0.08, 0.40, 0.75, 1.0], (460, 110), paint_scarf, lambda p: bc.drape_weights(p, top=1.06, bottom=0.82), axis=INSIDE)


def sash_end(rows, seed):
    fn = patch(rows)
    return lambda u, v, fine: fn(u, v, fine) + np.array([-0.4, -0.8, 0]) * np.asarray((0.010 * np.cos(2 * PI * u + seed) * v) + (0.004 * noise2(u * 5, v * 6, seed) if fine else 0))[..., None]


def paint_end(u, v, P, N):
    p = Paint(u.shape, PLUM).put(sm(0.0, -0.8, noise2(u * 6, v * 5, 2)), PLUM_DARK, 0.6).put(sm(0.1, 0.8, noise2(u * 6, v * 5, 2)), PLUM_LIGHT, 0.45)
    cloth(p, P, 0.07)
    p.put(np.abs(np.abs(u - 0.5) - 0.42) < 0.05, GOLD, 0.9)
    trim(p, (v > 0.74) & (v < 0.90), u * 2, (v - 0.74) / 0.16)
    return p.put((v > 0.90), GOLD_DARK).put((v > 0.90) & ((u * 9) % 1 < 0.6), GOLD_LIGHT).c


add('sash_end', sash_end([[(-0.060, -0.128, 1.010), (-0.082, -0.124, 1.008), (-0.104, -0.114, 1.006)], [(-0.052, -0.196, 0.880), (-0.094, -0.190, 0.875), (-0.134, -0.172, 0.880)],
                          [(-0.050, -0.216, 0.720), (-0.104, -0.210, 0.705), (-0.156, -0.188, 0.720)], [(-0.058, -0.232, 0.560), (-0.120, -0.226, 0.515), (-0.180, -0.198, 0.550)]], 1.0), 4, 6, (100, 230), paint_end,
    lambda p: bc.drape_weights(p, top=1.06, bottom=0.82), closed=False, axis=lambda P: np.array([0, 0.05, 0.9]))
add('sash_knot', slab((-0.082, -0.140, 1.008), (0.030, 0.022, 0.030), 2.2, -0.5), 8, SLAB_V, (56, 48), lambda u, v, P, N: gold(Paint(u.shape, GOLD), P, N).put(np.hypot(P[..., 0] + 0.088, P[..., 2] - 1.008) < 0.0165, GOLD_DARK)
    .put(np.hypot(P[..., 0] + 0.088, P[..., 2] - 1.008) < 0.0140, RUBY).put(np.hypot(P[..., 0] + 0.093, P[..., 2] - 1.013) < 0.0045, RUBY_LIGHT).c, lambda p: bc.drape_weights(Vector((-0.08, -0.13, 1.00))), ao=0.3)

# ================================================================ arms: bare shoulders, gold armlets, puffed silk sleeves
ARM = profile([(0.065, 0.026, 0.026, 0.008, 1.494), (0.10, 0.042, 0.043, 0.007, 1.500), (0.14, 0.050, 0.052, 0.006, 1.506), (0.20, 0.053, 0.055, 0.003, 1.514), (0.27, 0.045, 0.047, 0.0, 1.519), (0.36, 0.040, 0.040, 0.0, 1.520)])


def arm(u, v, fine):
    x, a = 0.065 + 0.295 * v, u * 2 * PI
    hy, hz, y0, z0 = ARM(x)
    return xyz(x, y0 + hy * np.cos(a), z0 + hz * np.sin(a))


def paint_arm(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.35, 0xb4694c)
    p.put(gauss(u - 0.25, 0.11) * gauss(P[..., 0] - 0.20, 0.05), SKIN_LIGHT, 0.45)
    p.put(gauss(((u - 0.75 + 0.5) % 1) - 0.5, 0.12), SKIN_DARK, 0.25)
    return p.put(sm(0.285, 0.315, P[..., 0]), SKIN_DARK, 0.5).c


add('arm', arm, 11, [0, 0.13, 0.27, 0.42, 0.58, 0.78, 1.0], (130, 110), paint_arm, lambda p: bc.blend({'upperArm_L': 1}, {'spine': 1}, bc.smooth(0.25, 0.07, p.x) * 0.85), mirror=True)


def armlet(u, v, fine):
    a = u * 2 * PI
    x = 0.322 + 0.036 * (v - 0.5)
    r = np.interp(v, [0, 0.12, 0.88, 1.0], [0.036, 0.050, 0.050, 0.036])
    return xyz(x + 0.016 * gauss(((u - 0.45 + 0.5) % 1) - 0.5, 0.10) * (0.5 - v) * -2, r * np.cos(a), 1.520 + r * np.sin(a))


add('armlet', armlet, 11, [0, 0.12, 0.88, 1.0], (130, 34), lambda u, v, P, N: gold(Paint(u.shape, GOLD), P, N).put(np.abs(np.abs(v - 0.5) - 0.30) < 0.05, GOLD_DARK, 0.9)
    .put(np.hypot(((u * 7) % 1 - 0.5) * 0.045, (v - 0.5) * 0.036) < 0.007, RUBY).c, arm_weights, mirror=True, ao=0.4)

SLEEVE = profile([(0, 0.330, 0.036), (0.06, 0.336, 0.056), (0.20, 0.385, 0.084), (0.42, 0.480, 0.100), (0.64, 0.585, 0.112), (0.80, 0.665, 0.108), (0.91, 0.715, 0.074), (1.0, 0.738, 0.034)])


def sleeve_q(a, v):
    return np.cos(13 * a + 1.0 * np.sin(2 * a) + 4 * v) * (sm(0.40, 0.05, v) + sm(0.55, 0.92, v)) + 0.8 * np.cos(5 * a + 8 * v) * gauss(v - 0.48, 0.18)


def sleeve(u, v, fine):
    a = u * 2 * PI
    x, r = SLEEVE(v)
    d = 0.009 * np.cos(5 * a + 8 * v) * sm(0.06, 0.25, v) * sm(0.98, 0.8, v)
    if fine:
        d = d + 0.0070 * sleeve_q(a, v) * sm(0.0, 0.1, v)
    return xyz(x, (r + d) * np.cos(a), 1.520 + (r * 0.95 + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    q = sleeve_q(u * 2 * PI, v)
    p = Paint(u.shape, IVORY)
    p.put(sm(0.1, -1.0, q), IVORY_DARK, 0.65).put(sm(0.2, 1.0, q), IVORY_LIGHT, 0.8)
    p.put(sm(-0.2, -0.9, N[..., 2]), 0xb08a90, 0.30)
    # Dots woven in gold.
    row = v * 7
    s = (u * 9 + 0.5 * (np.floor(row) % 2)) % 1 - 0.5
    p.put((np.hypot(s, (row % 1) - 0.5) < 0.12) & (v > 0.1) & (v < 0.92), GOLD, 0.8)
    return cloth(p, P, 0.04).c


add('sleeve', sleeve, 12, [0, 0.06, 0.20, 0.42, 0.64, 0.80, 0.91, 1.0], (240, 200), paint_sleeve, lambda p: bc.blend(arm_weights(p), wrist_weights(p), bc.smooth(0.70, 0.74, p.x)), mirror=True, ao=0.7)


def bangle(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, [0, 0.10, 0.90, 1.0], [0.028, 0.044, 0.042, 0.024])
    return xyz(0.722 + 0.050 * v, r * np.cos(a), 1.521 + r * np.sin(a))


add('bangle', bangle, 11, [0, 0.10, 0.90, 1.0], (120, 40), lambda u, v, P, N: gold(Paint(u.shape, GOLD), P, N).put(np.abs((v * 4) % 1 - 0.5) > 0.42, GOLD_DARK, 0.95).put((np.abs((v * 4) % 1 - 0.5) < 0.12) & ((u * 24) % 1 < 0.5), GOLD_LIGHT, 0.8).c,
    wrist_weights, mirror=True, ao=0.4)


def paint_hand(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.4, 0xb4694c)
    folds(p, P, N, SKIN_DARK, SKIN_LIGHT, 0.30)
    p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.04, SKIN_DARK, 0.4)
    return p.c


add('wrist', tube([(0.755, 0, 1.522), (0.772, 0, 1.524), (0.79, 0, 1.527)], [(0.027, 0.025), (0.027, 0.023), (0.030, 0.020)], (0, 0, 1)), 8, 2, (50, 26), paint_hand, wrist_weights, mirror=True)
M.hands(paint_hand, size=0.96, segs=4)

# ================================================================ the head
BIG = 1.045
HEAD_ROWS = [
    (1.54, 0.034, 0.034, 0.044), (1.590, 0.034, 0.036, 0.044), (1.604, 0.034, 0.046, 0.050), (1.613, 0.027, 0.073, 0.053), (1.622, 0.030, 0.082, 0.058), (1.638, 0.044, 0.0845, 0.070),
    (1.658, 0.0560, 0.085, 0.082), (1.685, 0.0660, 0.086, 0.092), (1.710, 0.0710, 0.087, 0.099), (1.740, 0.0725, 0.089, 0.102), (1.775, 0.068, 0.082, 0.096), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0330, 1.7060)
EYE_SIZE = (0.0190, 0.0126)
TILT, OPEN_ = 0.17, 0.62


def relief(ax, z, front, fine):
    k = np.clip((1.720 - z) / (1.720 - 1.6765), 0, 1)
    d = 0.0185 * np.where(z > 1.6765, k ** 1.15, sm(1.6590, 1.6780, z)) * gauss(ax, 0.0060 + 0.0026 * k)
    d = d - 0.0076 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7060, 0.0135) + 0.0010 * gauss(z - 1.7330, 0.0100) * sm(0.066, 0.03, ax)
    d = d + 0.0064 * gauss(ax - 0.0450, 0.0155) * gauss(z - 1.6850, 0.0120) + 0.0040 * gauss(ax, 0.0115) * gauss(z - 1.6230, 0.0072)
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0200) ** 2 + ((z - EYE[1]) / 0.0134) ** 2)
        d = d + 0.0045 * sm(1.05, 0.2, e) - 0.0012 * gauss(e - 1.18, 0.12)
    return d


# What the veil covers (below the nose) needs few rows.
HEAD_ZS = np.array([1.56, 1.596, 1.613, 1.631, 1.648, 1.666, 1.679, 1.692, 1.706, 1.719, 1.735, 1.785])
PIVOT = np.array([0, 0, 1.73])
face = skull(HEAD_ROWS, relief)


def head(u, v, fine):
    return (face(u, v, fine) - PIVOT) * BIG + PIVOT


def paint_head(u, v, P, N):
    P = (P - PIVOT) / BIG + PIVOT
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.25, 0xb4694c)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.048, 1.6840, 0.015, 0.009, 0xd07858, 0.45)
    shade(0.047, 1.6920, 0.012, 0.006, 0xf4cfa8, 0.55)
    shade(0.0, 1.702, 0.0030, 0.014, 0xf4cfa8, 0.55)
    shade(0.0, 1.750, 0.028, 0.012, 0xe9bd94, 0.40)
    p.put(sm(1.632, 1.605, z), SKIN_DARK, 0.45)
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    # Plum on the lids with a breath of gold, kohl drawn out to a long wing.
    shade(0.038, 1.7170, 0.020, 0.0075, 0x7c3a5c, 0.70)
    p.put(front & (ez > 0) & (ez < 1.12 * lid) & (np.abs(ex) < 1.08), 0x8c4468, 0.85)
    p.put(front * gauss(ez - 0.88 * lid, 0.10) * (np.abs(ex) < 0.8), 0xf0c070, 0.55)
    p.put(front * gauss(ez - 1.18 * lid - 0.03, 0.06) * (np.abs(ex) < 1.0), 0x4a2030, 0.75)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x9a6428, rim=0x38200e, white=0xfaf4ea, lid=0x140a0c, tilt=TILT, open_=OPEN_)
    shade(0.031, 1.6885, 0.014, 0.0018, 0x9a5a44, 0.55)  # the lower lids pushed up by a smile
    low = -(1 - 0.85 * ex ** 2)
    p.put(front & (np.abs(ez - low + 0.06) < 0.13) & (np.abs(ex) < 1.05), 0x140a0c, 0.90)
    edge = np.where(ex < 0.80, OPEN_ * lid, OPEN_ * (1 - 0.85 * 0.64) + 0.70 * (ex - 0.80))
    thick = np.interp(ex, [-1.15, -0.6, 0.3, 0.95, 1.75], [0.05, 0.14, 0.26, 0.40, 0.0])
    p.put(front & (ex > -1.15) & (ex < 1.75) & (ez > edge - 0.10) & (ez < edge + thick), 0x140a0c, 0.97)
    comb = np.abs(((ex * 5.5 - (ez - edge) * 1.3) % 1) - 0.5) * 2
    reach = np.interp(ex, [-0.4, 0.4, 1.0, 1.40], [0.0, 0.22, 0.38, 0.0])
    p.put(front & (ex > -0.4) & (ex < 1.40) & (ez > edge) & (ez < edge + thick + reach * (1 - comb)), 0x140a0c, 0.9)
    # Long arched brows, her left one raised.
    lift = np.where(X > 0, 0.0040, 0.0) * sm(0.018, 0.045, x)
    bz = np.interp(x, [0.010, 0.022, 0.034, 0.046, 0.057, 0.069], [1.7345, 1.7385, 1.7418, 1.7425, 1.7385, 1.7295]) + lift
    bw = np.interp(x, [0.0095, 0.016, 0.030, 0.046, 0.069], [0.0, 0.0031, 0.0033, 0.0023, 0.0])
    p.put(front & (np.abs(z - bz) < bw), 0x1c1012, 0.95)
    return p.c


add('head', head, 24, (HEAD_ZS - 1.56) / 0.225, (400, 260), paint_head, HEAD, ao=0.15, bump=0.6)

# ---------------------------------------------------------------- the thin veil over her nose and mouth


def face_veil(u, v, fine):
    s = (u - 0.5) * 2
    t = s * 1.36
    top = 1.6870 + 0.0130 * np.abs(s) ** 1.5
    hem = 1.566 + 0.060 * np.abs(s) ** 1.6
    z = top + (hem - top) * v
    ry = 0.0975 + 0.0200 * gauss(s, 0.16) * np.interp(v, [0, 0.12, 0.35, 1.0], [0.85, 1.0, 0.55, 0.15]) + 0.010 * v
    rx = 0.0830 - 0.006 * v
    d = 0.0045 * np.cos(9 * s) * sm(0.25, 0.9, v)
    if fine:
        d = d + 0.0030 * np.cos(17 * s + 3 * np.sin(4 * v)) * sm(0.15, 0.7, v)
    return ring(t, rx + d * 0.3, ry + d, 0.0, z)


def paint_face_veil(u, v, P, N):
    s = (u - 0.5) * 2
    x, z = np.abs(P[..., 0]), P[..., 2]
    p = Paint(u.shape, IVORY_LIGHT)
    f = np.cos(9 * s) + 0.6 * np.cos(17 * s + 3 * np.sin(4 * v))
    p.put(sm(0.1, -1.3, f) * sm(0.2, 0.8, v), IVORY_DARK, 0.55)
    # Thin enough that her skin warms it and the smile shows through.
    p.put(gauss(v - 0.30, 0.30) * (np.abs(s) < 1.1), 0xd9a686, 0.55)
    p.put(gauss(x, 0.012) * gauss(z - 1.668, 0.0045), 0xa87458, 0.40)
    m = 1.6415 + 14.0 * x ** 2
    p.put(gauss(z - m - 0.003, 0.0060) * sm(0.031, 0.018, x), 0xb05a58, 0.62).put(gauss(z - m, 0.0014) * sm(0.032, 0.024, x), 0x7a3438, 0.60)
    p.put(gauss(z - 1.6260, 0.004) * gauss(x, 0.012), 0xa87458, 0.30)
    e = np.minimum(v * 0.115, 9)
    p.put(e < 0.0068, GOLD_DARK).put(e < 0.0052, GOLD_LIGHT, 0.9)
    h = (1 - v) * 0.115
    p.put(h < 0.0165, GOLD, 0.35)
    coins(p, s * 0.13, h - 0.0085, 0.0062, 0.0165)
    return p.c


add('face_veil', face_veil, 16, [0, 0.12, 0.32, 0.55, 0.78, 1.0], (250, 180), paint_face_veil, HEAD, closed=False, axis=INSIDE, ao=0.2, bump=0.5)

# ================================================================ hair: black, parted in the middle, a long wave before each shoulder
MID = np.array([0, 0.014, 1.722])


def scalp(D, more=0.0):
    D = D / np.linalg.norm(D, axis=-1, keepdims=True)
    r = np.stack([np.full(D.shape[:-1], 0.0920), np.where(D[..., 1] < 0, 0.1110, 0.1120), np.where(D[..., 2] > 0, 0.0980, 0.1500)], -1)
    k = ((np.abs(D) / r) ** 2.7).sum(-1) ** (-1 / 2.7)
    return MID + D * (k + more)[..., None]


def hairline(t):
    z = np.interp(np.abs(t), [0, 0.30, 0.65, 0.95, 1.15, 1.40, 1.70, 1.95, 2.15, 2.5, PI], [1.788, 1.782, 1.768, 1.748, 1.718, 1.690, 1.660, 1.640, 1.625, 1.612, 1.605])
    return ring(t, 0.075, 0.093 + 0 * t, 0.0, z) - MID


def cap(u, v, fine):
    t = turn(u) - 0.45 * np.sin(turn(u))
    H = hairline(t)
    H = H / np.linalg.norm(H, axis=-1, keepdims=True)
    way = H * (1 - v)[..., None] + np.array([0, 0.10, 1.0]) / 1.005 * v[..., None]
    d = -0.014 * sm(0.12, 0.0, v) + 0.0018 * np.cos(9 * t + 1.0) * sm(0.05, 0.3, v)
    if fine:
        d = d + 0.004 * noise2(u * 46, v * 2.0, 2.0)
    return scalp(way, d)


def paint_mane(n, seed):
    def paint(u, v, P, N):
        p = hair(u.shape, u, v, *HAIRS, n, seed)
        p.put(sm(0.25, 1.0, N[..., 2] * 0.6 - N[..., 1] * 0.55) * sm(-0.5, 0.6, strand_noise(u, v, n, seed + 4)), 0x8a6468, 0.45)
        return p.put(sm(0.16, 0.0, v), HAIRS[1], 0.5).c
    return paint


add('cap', cap, 20, [0, 0.10, 0.30, 0.60, 1.0], (210, 100), paint_mane(70, 3.0), HEAD, ao=0.6, axis=lambda P: MID)


def lock(name, path, r, thin, seed, sides=6, segs=9, size=(70, 230)):
    k = np.linspace(0, 1, len(path))
    w = np.interp(k, [0, 0.15, 0.40, 0.72, 0.9, 1.0], [0.45, 0.80, 1.0, 0.85, 0.45, 0.02])
    add(name, tube(path, [(max(r * q, 0.001), max(r * q * thin, 0.001)) for q in w], (0.15, -1, 0.15), ridges=0.13, n_ridges=3, seed=seed), sides, segs, size, paint_mane(16, seed), falling(1.50, 1.67), ao=0.55, mirror=True)


lock('wave_a', [(0.050, -0.052, 1.788), (0.083, -0.050, 1.748), (0.096, -0.024, 1.690), (0.104, -0.024, 1.620), (0.128, -0.082, 1.545), (0.124, -0.142, 1.460), (0.106, -0.168, 1.370), (0.122, -0.158, 1.280), (0.108, -0.140, 1.190)], 0.030, 0.66, 1.0)
lock('wave_b', [(0.080, 0.000, 1.755), (0.100, 0.012, 1.690), (0.116, 0.002, 1.620), (0.150, -0.050, 1.565), (0.156, -0.104, 1.480), (0.142, -0.130, 1.390), (0.156, -0.122, 1.310)], 0.026, 0.66, 5.0, 6, 7, (56, 180))

# ================================================================ the headpiece: a palace dome in gold over her brow


def crown(u, v, fine):
    s = np.abs(u - 0.5) * 2
    t = (u - 0.5) * 2 * 2.10
    # An onion dome in front between two smaller ones.
    peak = np.interp(s, [0, 0.035, 0.09, 0.16, 0.21, 0.27, 0.34, 0.40, 0.55, 1.0], [0.062, 0.050, 0.040, 0.034, 0.020, 0.034, 0.034, 0.016, 0.014, 0.012])
    z = 1.768 + 0.004 * np.cos(t) + v * peak - 0.012 * s ** 2
    k = 1 - 0.24 * sm(0.62, 1.0, s)  # its ends go in under her hair
    return ring(t, (0.097 + 0.010 * v) * k, 0.1060 + 0.010 * v, 0.004, z)


def paint_crown(u, v, P, N):
    s = np.abs(u - 0.5) * 2
    p = gold(Paint(u.shape, GOLD), P, N)
    p.put(v < 0.14, GOLD_DARK, 0.7).put((v < 0.12) & ((u * 60) % 1 < 0.6), GOLD_LIGHT, 0.9).put(v > 0.90, GOLD_LIGHT, 0.9).put(np.abs(v - 0.80) < 0.05, GOLD_DARK, 0.7)
    r = np.hypot(s * 0.19, (v - 0.42) * 0.060)
    p.put(r < 0.0150, GOLD_DARK).put(r < 0.0125, RUBY).put(np.hypot((u - 0.488) * 0.38, (v - 0.50) * 0.060) < 0.0040, RUBY_LIGHT)
    r = np.hypot((s - 0.30) * 0.19, (v - 0.45) * 0.036)
    return p.put(r < 0.0085, GOLD_DARK).put(r < 0.0066, 0x8a3a74).c


add('crown', crown, [0, 0.12, 0.225, 0.30, 0.345, 0.39, 0.42, 0.455, 0.4825, 0.5, 0.5175, 0.545, 0.58, 0.61, 0.655, 0.70, 0.775, 0.88, 1.0], [0, 1.0], (300, 60), paint_crown, HEAD, closed=False, axis=INSIDE, ao=0.2)


def paint_drop(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - 1.7590
    r = np.hypot(x / 0.0085, z / 0.0125)
    return gold(Paint(u.shape, GOLD_LIGHT), P, N).put(r < 0.74, GOLD_DARK).put(r < 0.64, RUBY).put(np.hypot(x + 0.002, z - 0.003) < 0.0020, RUBY_LIGHT).c


add('drop', slab((0, -0.0955, 1.7590), (0.0085, 0.006, 0.0125), 2.0), 8, SLAB_V, (40, 44), paint_drop, HEAD, ao=0.1)

# ================================================================ the braid: black, as thick as her arm, ringed in gold, down past her hips
RINGS = (0.055, 0.30, 0.55, 0.80, 0.915)
KNOTS = 11.0
BT = [0, 0.07, 0.17, 0.30, 0.44, 0.58, 0.72, 0.86, 1.0]
BRAID = CubicSpline(BT, np.array([(0.0, 0.088, 1.760), (0.0, 0.158, 1.748), (0.004, 0.186, 1.655), (0.014, 0.182, 1.515), (0.030, 0.172, 1.355), (0.052, 0.178, 1.195), (0.082, 0.216, 1.040), (0.116, 0.256, 0.890), (0.146, 0.268, 0.735)]))


def ringed(v):
    return sum(sm(0.0125, 0.0095, np.abs(v - x)) for x in RINGS)


def plait(u, v):
    """The chevrons of a plait: how far up its strand's swell each point is, and which strand."""
    s = np.cos(u * 2 * PI)
    k = v * KNOTS + 0.5 * (s > 0) + 0.55 * np.abs(s)
    return np.abs(np.sin(k * PI)), k


def braid(u, v, fine):
    a = u * 2 * PI
    s = np.cos(a)
    T = BRAID(v, 1)
    T = T / np.linalg.norm(T, axis=-1, keepdims=True)
    O = np.array([0.10, 1.0, 0.25])
    O = O - T * (T @ O)[..., None]
    O = O / np.linalg.norm(O, axis=-1, keepdims=True)
    W = np.cross(T, O)
    r = np.interp(v, [0, 0.05, 0.12, 0.35, 0.70, 0.90, 0.925, 0.96, 1.0], [0.034, 0.040, 0.054, 0.058, 0.050, 0.034, 0.030, 0.038, 0.001])
    on = (v > 0.07) & (v < 0.90)
    w = 1 + on * 0.22 * (np.abs(np.sin((v * KNOTS + 0.5 * (s > 0) + 0.55) * PI)) - 0.55) * sm(0.2, 0.9, np.abs(s))
    q = ringed(v)
    if fine:
        w = w + on * (1 - q) * 0.12 * (plait(u, v)[0] ** 0.6 - 0.6) + 0.03 * strand_noise(u, v * 2, 20, 6)
    r = r * (w * (1 - q) + 0.98 * q)
    return BRAID(v) + W * (r * s)[..., None] + O * (0.78 * r * np.sin(a))[..., None]


def paint_braid(u, v, P, N):
    swell, k = plait(u, v)
    s = np.abs(np.cos(u * 2 * PI))
    on = (v > 0.07) & (v < 0.90)
    q = 0.6 * noise2(np.where(on, k * 11, u * 40), np.where(on, s * 2 + np.floor(k) * 7, v * 9), 5) + 0.5 * noise2(np.where(on, k * 28, u * 90), np.where(on, s * 3, v * 9), 8)
    p = Paint(u.shape, HAIRS[0]).put(sm(0.0, -0.7, q), HAIRS[1], 0.65).put(sm(0.0, 0.7, q), HAIRS[2], 0.80)
    p.put(on * sm(0.55, 0.05, swell), HAIRS[1], 0.90).put(on * sm(0.65, 1.0, swell) * sm(-0.3, 0.6, q), 0x8a6468, 0.55)
    g = gold(Paint(u.shape, GOLD), P, N)
    e = np.minimum.reduce([np.abs(v - x) for x in RINGS])
    g.put(np.abs(e - 0.0075) < 0.0016, GOLD_DARK, 0.9).put((e < 0.0045) & ((u * 9) % 1 < 0.35), RUBY, 0.9)
    p.put(gauss(e - 0.012, 0.006), HAIRS[1], 0.7)
    return p.put(e < 0.0110, g.c).c


def braid_weights(p):
    """With the head at its root, then lying down her back; its end hangs from the hips."""
    return bc.blend(bc.trunk_weights(p, waist=(0.80, 1.45), neck=(2.0, 2.1)), {'head': 1}, bc.smooth(1.50, 1.69, p.z))


BV = np.sort(np.concatenate([[0, 0.043, 0.067], np.linspace(0.11, 0.27, 4), [0.288, 0.312], np.linspace(0.35, 0.51, 4), [0.538, 0.562], np.linspace(0.60, 0.76, 4), [0.788, 0.812, 0.86, 0.903, 0.927, 0.96, 1.0]]))
add('braid', braid, 9, BV, (150, 480), paint_braid, braid_weights, ao=0.5)

result = M.finish()
