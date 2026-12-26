"""
Generates the Wizard Body, made as a PlayStation character (Metal Gear Solid's level of detail): an old wanderer in a grey robe, with one
great beard down to his belt, a wide sagging hat whose crown has folded over to his right, and a Team-coloured cloak.

    python art/build_wizard_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('wizard_psx', ps1=True)

GREY, CREAM, HAT = 0x7f8288, 0xbdb39c, 0x5c5f68
BEARD, HAIR, LEATHER, SKIN = 0xd8d4c8, 0xb3afa6, 0x573a27, 0xd3a588


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- the robe: closed all round, its pale front widening to the hem
ROBE = profile([  # z: half width, half depth, y of the middle
    (0.06, 0.272, 0.240, 0.010), (0.40, 0.232, 0.198, 0.008), (0.80, 0.196, 0.156, 0.004), (1.06, 0.166, 0.130, 0.002), (1.15, 0.146, 0.114, 0.002),
    (1.30, 0.172, 0.126, 0.004), (1.46, 0.176, 0.112, 0.008), (1.56, 0.070, 0.062, 0.010)])
ROBE_Z = np.array([0.06, 0.40, 0.80, 1.05, 1.15, 1.30, 1.46, 1.56])


def robe(u, v, fine):
    z = 0.06 + v * 1.50
    t = turn(u)
    rx, ry, y0 = ROBE(z)
    crest = np.cos(6 * t)
    fold = 0.020 * sm(1.0, 0.3, z) * crest
    return ring(t, rx + fold, ry + fold, y0, z + 0.035 * sm(0.4, 0.06, z) * (1 - crest))


def paint_robe(u, v, P, N):
    z = 0.06 + v * 1.50
    p = Paint(u.shape, GREY)
    p.put((np.abs(turn(u)) < 0.40) & (z < 1.13), CREAM)
    p.mul(0.95 + 0.07 * np.cos(6 * turn(u)) * sm(1.1, 0.6, z))
    return p.mul(1 - 0.25 * sm(0.55, 0.06, z))


M.add('robe', robe, 12, (ROBE_Z - 0.06) / 1.50, (92, 84), paint_robe, robe_weights)
M.add('belt', lambda u, v, fine: ring(turn(u), 0.162, 0.130, 0.002, 1.120 + 0.060 * v - 0.014 * np.cos(turn(u))), 12, 1, (30, 6), flat(LEATHER), bc.trunk_weights)
M.add('satchel', slab((0.158, -0.090, 1.045), (0.062, 0.042, 0.072), 5, 0.75), 6, [0.2, 0.62, 1.0], (18, 18),
      lambda u, v, P, N: Paint(u.shape, LEATHER).put(P[..., 2] > 1.050, 0x75523a), lambda p: {'hips': 0.75, 'thigh_L': 0.25})

# ---- boots, and the shins in them
M.add('shin', tube([(0.1, 0.006, 0.36), (0.1, 0.008, 0.22), (0.1, 0.006, 0.07)], [(0.052, 0.056), (0.050, 0.056), (0.036, 0.042)], (0, 1, 0)), 5, 2, (18, 26), flat(LEATHER), bc.leg_weights, mirror=True)
M.add('boot', tube([(0.1, 0.066, 0.052), (0.1, 0.030, 0.056), (0.1, -0.060, 0.046), (0.1, -0.135, 0.026), (0.1, -0.180, 0.016)],
                   [(0.022, 0.040), (0.036, 0.054), (0.044, 0.044), (0.042, 0.026), (0.018, 0.012)], (0, 0, 1), sup=3), 6, 3, (24, 22), flat(LEATHER), bc.foot_weights, mirror=True)

# ---- wide sleeves, closed round the wrist inside the cuff
SLEEVE = profile([  # v: x, half depth, top, bottom (z from the arm's middle)
    (0.0, 0.12, 0.046, 0.022, -0.070), (0.22, 0.28, 0.054, 0.044, -0.066), (0.45, 0.48, 0.054, 0.050, -0.062), (0.75, 0.745, 0.078, 0.056, -0.190),
    (0.88, 0.700, 0.028, 0.024, -0.030), (1.0, 0.775, 0.024, 0.022, -0.020)])


def sleeve(u, v, fine):
    x, hy, top, bot = SLEEVE(v)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    return xyz(x + 0.035 * s * gauss(v - 0.75, 0.05), hy * c * (1 - 0.35 * sm(0, -1, s) * gauss(v - 0.75, 0.2)), 1.52 + (top + bot) / 2 + (top - bot) / 2 * s)


def paint_sleeve(u, v, P, N):
    return Paint(u.shape, GREY).mul(1 - 0.12 * sm(0.3, 0.75, v))


M.add('sleeve', lambda u, v, fine: sleeve(u, v * 0.75, fine), 6, [0, 0.3, 0.6, 1.0], (40, 56), lambda u, v, P, N: paint_sleeve(u, v * 0.75, P, N), arm_weights, mirror=True)
M.add('cuff', lambda u, v, fine: sleeve(u, 0.75 + v * 0.25, fine), 6, 2, (20, 20), lambda u, v, P, N: Paint(u.shape, 0x3b3b42).put(v > 0.6, SKIN), arm_weights, mirror=True,
      axis=lambda P: np.array([0, 0, 1.52]))
M.mitts(flat(SKIN))

# ---- the cloak (Team colour): a mantle in points over the shoulders, and its back
MANTLE = [  # heading round the neck (0 in front, 180 behind): from the collar out to its hem
    (0, [(0, -0.070, 1.590), (0, -0.128, 1.520), (0, -0.150, 1.430)]),
    (30, [(0.040, -0.060, 1.592), (0.100, -0.134, 1.530), (0.130, -0.170, 1.320)]),
    (60, [(0.062, -0.030, 1.598), (0.180, -0.112, 1.585), (0.285, -0.140, 1.420)]),
    (90, [(0.070, 0.008, 1.602), (0.205, 0.006, 1.632), (0.380, 0.000, 1.612)]),
    (120, [(0.060, 0.044, 1.604), (0.180, 0.110, 1.580), (0.285, 0.145, 1.420)]),
    (150, [(0.040, 0.066, 1.606), (0.100, 0.134, 1.530), (0.140, 0.168, 1.380)]),
    (180, [(0, 0.076, 1.608), (0, 0.140, 1.530), (0, 0.176, 1.360)])]
_rows = np.array([p for _, p in MANTLE] + [[(-x, y, z) for x, y, z in p] for _, p in reversed(MANTLE[:-1])], float)  # heading, ring, xyz


def mantle(u, v, fine):
    k = (u % 1.0) * 12
    j = v * 2
    at = lambda ring_: np.stack([np.interp(k, np.arange(13), _rows[:, ring_, i]) for i in range(3)], -1)
    a, b, c, j = at(0), at(1), at(2), j[..., None]
    return np.where(j < 1, a + (b - a) * j, b + (c - b) * (j - 1))


def paint_mantle(u, v, P, N):
    return Paint(u.shape, TEAM_LIGHT).mul(1 - 0.20 * v)


def shoulder_weights(p):
    """Only the caps go with the arms: the points on the chest and back stay with the chest, clear of the robe."""
    return bc.blend(bc.trunk_weights(p, neck=(1.585, 1.68)), {'upperArm_L' if p.x > 0 else 'upperArm_R': 1}, (bc.smooth(0.115, 0.20, abs(p.x)) if p.y < -0.05 else bc.smooth(0.10, 0.24, abs(p.x))) * 0.92)


M.add('mantle', mantle, 12, 2, (96, 26), paint_mantle, shoulder_weights, team=True, axis=lambda P: np.array([0, 0, 1.40]))

CLOAK = profile([  # z: half width, y in the middle of the back, how far its edges come forward
    (0.08, 0.400, 0.350, 0.250), (0.45, 0.345, 0.300, 0.215), (0.90, 0.272, 0.228, 0.160), (1.20, 0.226, 0.170, 0.110), (1.54, 0.150, 0.112, 0.030)])


def cloak(u, v, fine):
    a = u * 2 - 1
    z = 0.08 + v * 1.46
    w, y, wrap = CLOAK(z)
    crest = np.cos(4 * PI * a)
    return xyz(a * w, y - wrap * np.abs(a) ** 2.2 + 0.026 * sm(1.4, 0.3, z) * crest, z + 0.045 * sm(0.4, 0.08, z) * (1 - crest))


def paint_cloak(u, v, P, N):
    return Paint(u.shape, TEAM).mul(0.95 + 0.08 * np.cos(4 * PI * (u * 2 - 1))).mul(1 - 0.28 * sm(0.45, 0.0, v))


M.add('cloak', cloak, 8, [0, 0.25, 0.5, 0.75, 1.0], (88, 80), paint_cloak, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, -0.2, 0.8]))

# ---- the head: a long nose under a heavy brow
HEAD = [  # z: half width, front, back
    (1.600, 0.040, 0.060, 0.050), (1.650, 0.060, 0.084, 0.080), (1.690, 0.069, 0.087, 0.092), (1.735, 0.071, 0.088, 0.096), (1.785, 0.064, 0.076, 0.084)]
HEAD_Z = np.array([1.600, 1.650, 1.670, 1.688, 1.708, 1.732, 1.785])


def relief(ax, z, front, fine):
    return (0.034 * gauss(ax, 0.013) * sm(1.734, 1.678, z) * sm(1.655, 1.672, z) - 0.007 * gauss(ax - 0.030, 0.018) * gauss(z - 1.708, 0.014)
            + 0.010 * gauss(z - 1.734, 0.010) * sm(0.070, 0.035, ax))


def paint_head(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    p.put(front * gauss(x - 0.031, 0.016) * gauss(z - 1.7105, 0.0085), 0x44302e, 0.9)
    return p.put(front * gauss(x - 0.031, 0.0065) * gauss(z - 1.7085, 0.0040), 0x86a6b8, 0.75)


M.add('head', skull(HEAD, relief, 1.600, 1.785), 12, (HEAD_Z - 1.600) / 0.185, (80, 60), paint_head, bc.rigid('head'), ao=0.08)
M.add('brow', tube([(0.006, -0.098, 1.7270), (0.036, -0.103, 1.7400), (0.082, -0.070, 1.7280)], [(0.008, 0.008), (0.0135, 0.012), (0.001, 0.001)], (0, -1, 0)), 4, 2, (16, 8), flat(BEARD), bc.rigid('head'), mirror=True, ao=0.2)

# ---- one great beard down to the belt, the moustache over it, and the hair behind
BEARD_ROWS = profile([  # v: x and y of the middle, z, half width, half depth
    (0.0, 0, -0.018, 1.692, 0.074, 0.056), (0.12, 0, -0.030, 1.650, 0.086, 0.066), (0.34, 0, -0.084, 1.560, 0.116, 0.066), (0.58, 0, -0.140, 1.420, 0.112, 0.052),
    (0.80, 0.006, -0.156, 1.290, 0.062, 0.036), (1.0, 0.018, -0.158, 1.135, 0.001, 0.001)])


def beard(u, v, fine):
    x, y, z, w, h = BEARD_ROWS(v)
    t = turn(u)
    k = 1 + 0.16 * np.cos(4 * t) * sm(0.1, 0.4, v)
    # Its upper edge runs down from the ears to under the nose.
    return xyz(x + w * np.sin(t), y - h * k * np.cos(t), z - 0.036 * sm(0.2, 0, v) * sm(0.2, 0.9, np.cos(t)))


M.add('beard', beard, 8, [0, 0.12, 0.34, 0.58, 0.80, 1.0], (56, 66), lambda u, v, P, N: Paint(u.shape, BEARD).mul(1.05 - 0.20 * v), falling(1.42, 1.64), ao=0.6)
M.add('moustache', tube([(0.000, -0.104, 1.662), (0.034, -0.110, 1.646), (0.070, -0.112, 1.590), (0.092, -0.128, 1.500)], [(0.018, 0.012), (0.027, 0.016), (0.026, 0.016), (0.001, 0.001)], (0, -1, 0.2)),
      4, 3, (14, 26), lambda u, v, P, N: Paint(u.shape, 0xe9e6dc), falling(1.42, 1.64), mirror=True, ao=0.3)


def hair(u, v, fine):
    a = u * 2 - 1
    t = a * math.radians(115)
    z = 1.770 - v * (0.36 - 0.12 * sm(0.45, 1.0, np.abs(a)) + 0.045 * np.cos(3 * PI * a))
    w, y = 0.078 + 0.055 * v, 0.104 + 0.100 * v
    return xyz(w * np.sin(t), 0.004 + y * np.cos(t), z)


M.add('hair', hair, 6, 3, (44, 30), lambda u, v, P, N: Paint(u.shape, HAIR), falling(1.44, 1.62), closed=False, axis=lambda P: np.array([0, 0, 1.6]))

# ---- the hat: a wide sagging brim, turned up a little in front, and a crown folded over to his right


def brim_at(t, k):
    """k 0 at the crown, 1 at the rim."""
    c = np.cos(t)
    rim = 1.735 + 0.050 * sm(0.2, 1.0, c) - 0.050 * np.sin(t) ** 2 - 0.030 * sm(0.0, 1.0, -c) + 0.014 * np.sin(t)
    r = 0.115 + k * (0.215 + 0.020 * np.cos(2 * t + 0.5))
    return ring(t, r, r * 1.05, 0.012, 1.762 + (rim - 1.762) * k ** 1.3)


M.add('brim', lambda u, v, fine: brim_at(turn(u), v) + xyz(0, 0, 0.012 * (1 - v)), 12, 2, (60, 26), lambda u, v, P, N: Paint(u.shape, HAT).mul(0.95 + 0.2 * v), bc.rigid('head'),
      axis=lambda P: np.array([0, 0, 0.5]))
M.add('lining', lambda u, v, fine: brim_at(turn(u), v * 0.95) - xyz(0, 0, 0.005 + 0.010 * (1 - v)), 12, 2, (60, 16), flat(0xffffff), bc.rigid('head'), team=True, axis=lambda P: np.array([0, 0, 3.0]), ao=0.3)
CROWN = profile([  # v: its middle, how far it is tipped to his right, half sizes
    (0.0, 0.000, 0.012, 1.762, 0.00, 0.135, 0.142), (0.20, 0.000, 0.014, 1.803, 0.14, 0.110, 0.120), (0.38, -0.070, 0.024, 1.795, 1.00, 0.046, 0.122),
    (0.55, -0.200, 0.055, 1.782, 1.50, 0.048, 0.100), (0.74, -0.345, 0.060, 1.752, 1.90, 0.046, 0.062), (0.88, -0.412, 0.030, 1.655, 2.60, 0.032, 0.036),
    (1.0, -0.375, 0.010, 1.545, 2.90, 0.001, 0.001)])


def crown(u, v, fine):
    x, y, z, tip, a, b = CROWN(v)
    t = turn(u)
    return xyz(x + a * np.sin(t) * np.cos(tip), y - b * np.cos(t), z + a * np.sin(t) * np.sin(tip))


M.add('crown', crown, 8, [0, 0.20, 0.38, 0.55, 0.74, 0.88, 1.0], (52, 56), lambda u, v, P, N: Paint(u.shape, HAT).mul(1.12), bc.rigid('head'))

result = M.finish()
