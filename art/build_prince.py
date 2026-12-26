"""
Generates the Prince Body: a boy crowned too early, sulking down his nose over a millstone ruff as wide as his shoulders, a crown too
big for him slid down over one brow; a padded Team-coloured doublet, puffed sleeves, paned pumpkin breeches and a short gold-bordered
cape over legs like sticks.

    python art/build_prince.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('prince')
add = M.add

# ---- colours (sRGB)
GOLD, GOLD_DARK, GOLD_LIGHT = 0xc8983e, 0x5e3f1a, 0xf7df96
SATIN, SATIN_DARK, SATIN_LIGHT = 0xc29a52, 0x7a5526, 0xeccf8c
LINEN, LINEN_DARK, LINEN_LIGHT = 0xefebe0, 0x918d92, 0xfffdf6
HOSE, HOSE_DARK, HOSE_LIGHT = 0xd6c8ab, 0x8c785e, 0xf1e8d2
DARK, DARKER, DARK_LIGHT = 0x3b2a2a, 0x1f1517, 0x7c5c50
SKIN = 0xf0d3c2
HAIRS = (0x93602f, 0x4f2e18, 0xd29c58)
GEM, GEM_LIGHT = 0x2f7f78, 0xa9ecdc  # one cool jewel, whatever the Team


def gold(p, P, N):
    return metal(p, P, N, 0.9, dents=0.6).put(sm(0.4, 1.2, noise(P, 45)), GOLD_DARK, 0.30)


def paint_gold(u, v, P, N):
    return gold(Paint(u.shape, GOLD), P, N).c


def braid(p, mask, s, t, ground=DARK, line=GOLD, alpha=0.95):
    """The cast's trim as he wears it: a scrolling vine in gold thread between two cords."""
    p.put(mask, ground)
    p.put(mask & vine(s, np.clip((t - 0.18) / 0.64, 0, 1)) & (t > 0.18) & (t < 0.82), line, alpha)
    p.put(mask & ((t < 0.13) | (t > 0.87)), line, alpha)
    return p.put(mask & (((t < 0.13) | (t > 0.87)) & ((s * 9 + t * 6) % 1 < 0.3)), GOLD_DARK, 0.5)


# ================================================================ the doublet (Team colour): narrow shoulders, padded out to a soft little belly
TRUNK = profile([  # z: half width, half depth, y of the middle
    (1.02, 0.126, 0.096, 0.0), (1.08, 0.116, 0.096, -0.004), (1.15, 0.122, 0.112, -0.014), (1.24, 0.125, 0.112, -0.012), (1.33, 0.133, 0.104, -0.004), (1.42, 0.146, 0.100, 0.0),
    (1.49, 0.150, 0.084, 0.004), (1.535, 0.116, 0.066, 0.008), (1.575, 0.056, 0.050, 0.008), (1.600, 0.044, 0.044, 0.008)])
Z0, Z1 = 1.02, 1.575


def trunk_at(t, z, off=0.0):
    rx, ry, y0 = TRUNK(z)
    return ring(t, rx + off, ry + off, y0, z)


def quilt(t, z):
    """Diamonds of padding: 0 on the stitching, 1 on the cushion."""
    a, b = t * 2.2 + z * 13, t * 2.2 - z * 13
    return np.minimum(np.abs((a % 1) - 0.5), np.abs((b % 1) - 0.5)) * -2 + 1, a, b


def cushion(t, z):
    _, a, b = quilt(t, z)
    return np.minimum(np.minimum(a % 1, 1 - a % 1), np.minimum(b % 1, 1 - b % 1)) * 2


def trunk(u, v, fine):
    t, z = turn(u), Z0 + v * (Z1 - Z0)
    d = 0.0
    if fine:
        d = 0.0055 * np.sqrt(np.clip(cushion(t, z), 0, 1)) + 0.0025 * noise2(t * 5 + z * 20, z * 14, 3)
    return trunk_at(t, z, d)


def paint_trunk(u, v, P, N):
    t, z = turn(u), P[..., 2]
    c = cushion(t, z)
    p = Paint(u.shape, 0xd2d2d2)
    p.put(sm(0.45, 0.95, c), TEAM_LIGHT, 0.45).put(sm(0.20, 0.02, c), 0x5c5c5c, 0.75)
    _, a, b = quilt(t, z)
    knot_ = np.hypot(np.minimum(a % 1, 1 - a % 1), np.minimum(b % 1, 1 - b % 1))
    p.put(knot_ < 0.13, 0x505050).put(knot_ < 0.085, TEAM_LIGHT)  # a tuft where the stitching crosses
    p.put(sm(1.13, 1.09, z), 0x707070, 0.6)
    return cloth(p, P, 0.06).c


TV = (np.array([1.02, 1.08, 1.15, 1.24, 1.33, 1.42, 1.49, 1.535, 1.575]) - Z0) / (Z1 - Z0)
add('doublet', trunk, 18, TV, (330, 220), paint_trunk, bc.trunk_weights, team=True)


def strip(at, half):
    """A band of braid down the doublet: `at(z)` its angle, `half` metres to either side."""
    def fn(u, v, fine):
        z = 1.09 + v * 0.47
        k = (u - 0.5) * 2
        rx, ry, _ = TRUNK(z)
        t0 = at(z)
        r = np.hypot(rx * np.cos(t0), ry * np.sin(t0))
        off = 0.004 + 0.006 * (1 - k ** 2)
        if fine:
            off = off + 0.002 * gauss(np.abs(k) - 0.78, 0.12)
        return trunk_at(t0 + k * half(z) / r, z, off)
    return fn


STEP = 0.052


def placket(u, v, fine):
    P = strip(lambda z: 0 * z, lambda z: 0.021 + 0 * z)(u, v, fine)
    if fine:
        r = np.hypot(P[..., 0], ((P[..., 2] / STEP) % 1 - 0.5) * STEP)
        P[..., 1] -= 0.007 * np.sqrt(np.clip(1 - (r / 0.0135) ** 2, 0, 1))
    return P


def paint_placket(u, v, P, N):
    p = Paint(u.shape, DARK)
    braid(p, u > -1, P[..., 2] / STEP * 1.0, u, DARK, GOLD)
    p.put((u > 0.15) & (u < 0.85), DARK)
    r = np.hypot(P[..., 0], ((P[..., 2] / STEP) % 1 - 0.5) * STEP)
    b = gold(Paint(u.shape, GOLD), P, N)
    p.put(r < 0.0150, DARKER).put(r < 0.0135, b.c).put(np.abs(r - 0.0090) < 0.0010, GOLD_DARK, 0.7)
    return p.put(np.hypot(P[..., 0] + 0.003, ((P[..., 2] / STEP) % 1 - 0.58) * STEP) < 0.0042, GOLD_LIGHT).c


def paint_guard(u, v, P, N):
    p = Paint(u.shape, DARK)
    return cloth(braid(p, u > -1, P[..., 2] / 0.050, u, DARK), P, 0.05).c


down = lambda P: P * np.array([0, 0, 1])
add('placket', placket, 2, 6, (50, 330), paint_placket, bc.trunk_weights, closed=False, axis=down)
guard_at = lambda z: 0.40 + 0.62 * sm(1.08, 1.50, z)
add('guard', strip(guard_at, lambda z: 0.0125 + 0 * z), 2, 6, (26, 250), paint_guard, bc.trunk_weights, closed=False, mirror=True, axis=down)
add('guard_back', strip(lambda z: PI - 0.30 - 0.62 * sm(1.08, 1.50, z), lambda z: 0.0125 + 0 * z), 1, 6, (20, 200), paint_guard, bc.trunk_weights, closed=False, mirror=True, axis=down)

# ---------------------------------------------------------------- the belt: the one dark thing at his middle


def belt(u, v, fine):
    t = turn(u)
    k = (v - 0.5) * 2
    d = 0.018 + 0.010 * (1 - k ** 4)
    if fine:
        d = d + 0.0015 * noise2(t * 6, v * 3, 8)
    return ring(t, 0.120 + d, 0.098 + d, -0.004, 1.068 + 0.026 * k - 0.010 * np.cos(t))


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, DARK), P, 0.6)
    p.put(sm(0.0, 0.8, N[..., 2]), DARK_LIGHT, 0.4)
    p.put(np.abs(np.abs(v - 0.5) - 0.38) < 0.05, GOLD, 0.95)
    s = np.hypot(((u * 22) % 1 - 0.5) * 0.040, (v - 0.5) * 0.052)
    return p.put(s < 0.0085, GOLD_DARK).put(s < 0.0070, GOLD).put(np.hypot(((u * 22) % 1 - 0.45) * 0.040, (v - 0.57) * 0.052) < 0.0025, GOLD_LIGHT).c


add('belt', belt, 18, [0, 0.14, 0.86, 1.0], (330, 44), paint_belt, bc.trunk_weights, axis=down)


def paint_buckle(u, v, P, N):
    x, z = P[..., 0] / 0.040, (P[..., 2] - 1.060) / 0.036
    p = gold(Paint(u.shape, GOLD), P, N)
    q = (np.abs(x) ** 3 + np.abs(z) ** 3) ** (1 / 3)
    p.put(np.abs(q - 0.66) < 0.06, DARKER, 0.9).put(q < 0.46, 0x173f40).put(q < 0.40, GEM)
    return p.put(np.hypot(x + 0.13, z - 0.15) < 0.13, GEM_LIGHT).put((np.hypot(x - 0.12, z + 0.14) < 0.12), 0x4fa79c, 0.7).c


add('buckle', slab((0, -0.128, 1.060), (0.040, 0.016, 0.036), 4.0), 10, SLAB_V, (70, 64), paint_buckle, bc.trunk_weights)

# ================================================================ pumpkin breeches, ending above mid thigh: broad Team panes over gold satin
BREECH = profile([(0.0, 0.052, 0.060), (0.10, 0.108, 0.118), (0.24, 0.146, 0.154), (0.52, 0.174, 0.182), (0.80, 0.146, 0.152), (0.93, 0.090, 0.094), (1.0, 0.056, 0.060)])  # v: half width, half depth
PANES = 7


def breech_at(a, v, off):
    rx, ry = BREECH(v)
    return xyz(0.082 + 0.046 * np.sin(PI * v) + (rx + off) * np.sin(a), 0.002 - (ry + off) * np.cos(a), 1.085 - 0.440 * v)


def breech_weights(p):
    return bc.blend({'thigh_L': 1.0}, {'hips': 1.0}, bc.smooth(0.88, 1.04, p.z) * 0.9)


def lining(u, v, fine):
    a = u * 2 * PI
    d = 0.0
    if fine:
        d = 0.005 * np.cos(28 * a + 2 * np.sin(v * 9)) + 0.004 * noise2(a * 6, v * 9, 15)
    return breech_at(a, v, d - 0.004)


def paint_lining(u, v, P, N):
    a = u * 2 * PI
    p = Paint(u.shape, SATIN)
    c = np.cos(28 * a + 2 * np.sin(v * 9))
    p.put(sm(0.0, -1.0, c), SATIN_DARK, 0.6).put(sm(0.3, 1.0, c) * np.sin(PI * v), SATIN_LIGHT, 0.75)
    p.put(sm(0.75, 1.0, v), SATIN_DARK, 0.6).put(sm(0.25, 0.0, v), SATIN_DARK, 0.7)
    return cloth(p, P, 0.05).c


BV = [0, 0.10, 0.24, 0.42, 0.60, 0.80, 0.93, 1.0]
add('lining', lining, PANES * 2, BV, (230, 130), paint_lining, breech_weights, mirror=True, ao=0.8)


def pane(i):
    def fn(u, v, fine):
        k = (u - 0.5) * 2
        vv = 0.03 + 0.93 * v
        half = PI / PANES * (1.0 - 0.27 * np.sin(PI * vv) ** 0.8)
        d = 0.004 + 0.015 * (1 - k ** 2) * np.sin(PI * vv) ** 0.5
        if fine:
            d = d + 0.004 * np.cos(3.0 * PI * k + 1.2 * np.sin(v * 7 + i)) * (1 - np.abs(k)) + 0.003 * noise2(k * 3 + i * 7, v * 6, 13)
        return breech_at((i + 0.5) * 2 * PI / PANES + k * half, vv, d)
    return fn


def paint_pane(i):
    def paint(u, v, P, N):
        k = np.abs(u - 0.5) * 2
        p = Paint(u.shape, 0xe4e4e4)
        c = np.cos(3.0 * PI * k + 1.2 * np.sin(v * 7 + i))
        p.put(gauss(k, 0.34) * np.sin(PI * v), TEAM_LIGHT, 0.8)
        edge = (k > 0.66)
        p.put(edge, 0x757575).put(edge & (np.abs(((v * 15 + k * 1.3) % 1) - 0.5) < 0.24) & (k > 0.72) & (k < 0.92), TEAM_LIGHT, 0.9)  # a couched cord down each side
        p.put(np.abs(k - 0.64) < 0.04, 0x565656, 0.8)
        row = (v * 5.5) % 1  # sprigs embroidered down the middle
        spr = (np.hypot((k * 0.9), (row - 0.5) * 2.2) < 0.36 + 0.22 * np.cos(4 * np.arctan2((row - 0.5) * 2.2, (u - 0.5) * 2)))
        p.put(spr & (v > 0.09) & (v < 0.91), 0xa8a8a8, 0.6)
        p.put(sm(0.16, 0.0, v), 0x6a6a6a, 0.6).put(sm(0.82, 1.0, v), 0x6a6a6a, 0.75)
        return cloth(p, P, 0.07).c
    return paint


for i in range(PANES):
    add(f'pane{i}', pane(i), 2, [0, 0.10, 0.25, 0.45, 0.65, 0.85, 1.0], (54, 150), paint_pane(i), breech_weights, closed=False, mirror=True, team=True,
        axis=lambda P: xyz(0 * P[..., 2] + 0.115, 0.002, P[..., 2]), ao=0.7)


def cuff(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, [0, 0.2, 0.5, 0.8, 1], [0.050, 0.064, 0.067, 0.064, 0.046])
    return xyz(0.088 + r * np.sin(a), 0.002 - r * 1.06 * np.cos(a), 0.668 - 0.036 * v)


def paint_cuff(u, v, P, N):
    return braid(Paint(u.shape, DARK), u > -1, u * 9, v).c


add('cuff', cuff, 10, [0, 0.2, 0.8, 1.0], (140, 30), paint_cuff, lambda p: {'thigh_L': 1.0}, mirror=True)

# ================================================================ legs like sticks in pale silk hose, gartered under the knee
LEG = tube([(0.1, -0.004, 0.700), (0.1, -0.002, 0.62), (0.1, -0.004, 0.540), (0.1, 0.006, 0.46), (0.1, 0.018, 0.36), (0.1, 0.012, 0.22), (0.1, 0.004, 0.10), (0.1, 0.004, 0.05)],
           [(0.048, 0.050), (0.044, 0.046), (0.040, 0.043), (0.036, 0.039), (0.041, 0.048), (0.030, 0.034), (0.025, 0.029), (0.028, 0.034)], (0, 1, 0))


def leg(u, v, fine):
    P = LEG(u, v, fine)
    if fine:
        z, a = P[..., 2], u * 2 * PI
        w = np.cos(z * 150 + 2.4 * np.sin(a + 0.6) + 2.5 * noise2(a * 0.8, z * 9, 4)) * (gauss(z - 0.120, 0.030) + 0.6 * gauss(z - 0.545, 0.030) + 0.4 * gauss(z - 0.43, 0.02))
        P = P + (P - xyz(0.1, 0.006, z)) * (0.06 * w)[..., None]
    return P


def paint_leg(u, v, P, N):
    z = P[..., 2]
    p = Paint(u.shape, HOSE)
    p.put(gauss(np.abs(P[..., 0] - 0.1), 0.020) * (P[..., 1] < 0), HOSE_LIGHT, 0.6)
    p.put(sm(0.022, 0.044, np.abs(P[..., 0] - 0.1)), HOSE_DARK, 0.45)
    p.put(np.abs(((np.arctan2(P[..., 0] - 0.1, P[..., 1]) * 9) % 1) - 0.5) < 0.10, HOSE_DARK, 0.22)  # knitted ribs
    p.put(np.abs(P[..., 0] - 0.1) + 0 * z < 0.0025 + 0 * z, HOSE_DARK, 0.35 * 1.0)
    clock = np.abs(np.abs(P[..., 0] - 0.1) - 0.026) < 0.0045  # gold clocks at the ankle
    p.put(clock & (z < 0.235) & (((z * 55) % 1) < 0.62), GOLD, 0.75)
    cloth(p, P, 0.05, 200)
    return dirt(p, P, 0.20, 0x6b5a48, 0.45).c


add('leg', leg, 9, [0, 0.14, 0.30, 0.45, 0.60, 0.77, 0.92, 1.0], (120, 230), paint_leg, bc.leg_weights, mirror=True, ao=0.7)

SHIN = bc.rigid('shin_L')


def garter(u, v, fine):
    a = turn(u)
    r = 0.0385 + 0.0075 * np.sin(PI * v) ** 0.7
    return xyz(0.1 + r * np.sin(a), 0.006 - (r + 0.003) * np.cos(a), 0.476 - 0.030 * v)


def paint_ribbon(u, v, P, N):
    p = Paint(u.shape, GOLD)
    p.put(sm(-0.1, 0.8, N[..., 2]), GOLD_LIGHT, 0.45).put(np.abs(np.abs(v - 0.5) - 0.36) < 0.05, GOLD_DARK, 0.7)
    return cloth(p, P, 0.10, 160).c


add('garter', garter, 9, [0, 0.5, 1.0], (90, 20), paint_ribbon, SHIN, mirror=True)


def bow_loop(side):
    c = np.array([0.128, -0.036, 0.462])
    out = np.array([0.72, -0.35, 0.0]) if side > 0 else np.array([-0.66, -0.62, 0.0])
    fwd = np.array([0.5, -0.86, 0.0])

    def fn(u, v, fine):
        """A fat loop, and below it a tail."""
        L = np.interp(v, [0, 0.5, 1], [0.0, 0.040, 0.066])
        h = np.interp(v, [0, 0.5, 1], [0.008, 0.021, 0.015])
        k = (u - 0.5) * 2
        z = 0.012 * np.sin(PI * v) + k * h - 0.010 * v ** 2
        f = 0.012 + 0.010 * np.sin(PI * v) + (0.003 * np.cos(7 * k + 3 * v) if fine else 0)
        return c + out * L[..., None] + fwd * np.asarray(f)[..., None] + xyz(0 * z, 0, z)
    return fn


def bow_tail(u, v, fine):
    k = (u - 0.5) * 2
    side = np.where(u < 0.5, -1.0, 1.0)
    x = 0.128 + 0.010 * v * np.sign(k) + k * (0.012 + 0.014 * v)
    return xyz(x, -0.052 - 0.006 * v + 0.004 * np.abs(k), 0.460 - (0.066 + 0.014 * k) * v + 0.016 * v * (1 - np.abs(k)))


def paint_bow(u, v, P, N):
    p = Paint(u.shape, GOLD)
    p.put(sm(0.35, 0.0, v), GOLD_DARK, 0.75).put(gauss(v - 0.6, 0.2) * gauss(u - 0.6, 0.22), GOLD_LIGHT, 0.75)
    p.put(np.minimum(u, 1 - u) < 0.09, GOLD_DARK, 0.6).put((v > 0.94), GOLD_DARK, 0.6)
    return cloth(p, P, 0.09, 160).c


for side in (1, -1):
    add('bow_a' if side > 0 else 'bow_b', bow_loop(side), 2, 2, (44, 40), paint_bow, SHIN, closed=False, mirror=True, axis=lambda P: np.array([0.10, 0.03, 0.462]), ao=0.4)
add('bow_tail', bow_tail, 2, 1, (40, 40), paint_bow, SHIN, closed=False, mirror=True, axis=lambda P: np.array([0.10, 0.03, 0.44]), ao=0.4)

# ---------------------------------------------------------------- pointed shoes with rosettes
SHOE = profile([(0, 0.001, 0.036, 0.030), (0.05, 0.030, 0.078, 0), (0.28, 0.034, 0.090, 0), (0.50, 0.041, 0.072, 0), (0.68, 0.043, 0.052, 0), (0.84, 0.028, 0.036, 0.002), (0.95, 0.011, 0.022, 0.006), (1.0, 0.001, 0.014, 0.012)])


def shoe(u, v, fine):
    w, top, low = SHOE(v)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = np.sign(s) * np.abs(s) ** np.where(s < 0, 0.45, 0.9)
    y = 0.056 - 0.335 * v
    crease = 0.003 * np.cos(y * 220) * gauss(y + 0.085, 0.03) * (s > 0) if fine else 0.0
    return xyz(0.1 + 0.012 * v * v + w * np.sign(c) * np.abs(c) ** 0.8, y, (top + low) / 2 + (top - low) / 2 * q + crease + 0.030 * sm(0.72, 1.0, v) ** 1.5)


def paint_shoe(u, v, P, N):
    p = leather(Paint(u.shape, 0x3f2a29), P, 0.6)
    p.put(sm(0.2, 0.9, N[..., 2]), 0x755650, 0.5)
    up = P[..., 2] - 0.030 * sm(0.72, 1.0, v) ** 1.5
    p.put(up < 0.013, 0xa8824e, 0.9).put(np.abs(up - 0.015) < 0.002, DARKER, 0.9)
    p.put((np.abs(v - 0.60) < 0.012) & (N[..., 2] > 0), DARKER, 0.7).put(np.abs(up - 0.070) < 0.003, GOLD, 0.9)
    pink = (((v * 26) % 1) < 0.35) & (np.abs(((u * 26) % 1) - 0.5) < 0.2) & (v > 0.62) & (v < 0.9) & (N[..., 2] > 0.2)  # pinked slashes over the toe
    p.put(pink, GOLD, 0.8)
    return dirt(p, P, 0.10, 0x5a4a3c, 0.35).c


add('shoe', shoe, 9, [0, 0.05, 0.28, 0.50, 0.68, 0.84, 1.0], (120, 130), paint_shoe, bc.foot_weights, mirror=True)


def rosette(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, [0, 0.55, 1.0], [0.043, 0.026, 0.0]) * (1 + (0.09 * np.cos(9 * a) * (v < 0.7) if fine else 0))
    h = np.interp(v, [0, 0.55, 1.0], [-0.004, 0.014, 0.020])
    n, e = np.array([0, -0.62, 0.785]), np.array([0, 0.785, 0.62])
    return np.array([0.102, -0.066, 0.082]) + xyz(r * np.cos(a), 0, 0) + e * (r * np.sin(a))[..., None] + n * h[..., None]


def paint_rosette(u, v, P, N):
    p = Paint(u.shape, GOLD)
    c = np.cos(18 * PI * u)
    p.put(sm(0.2, 1.0, c), GOLD_LIGHT, 0.7).put(sm(-0.2, -1.0, c), GOLD_DARK, 0.75).put(v < 0.08, GOLD_LIGHT, 0.8)
    p.put(gauss(v - 0.52, 0.08), GOLD_DARK, 0.7)
    return p.put(v > 0.66, 0x173f40).put(v > 0.72, GEM).put((v > 0.80) & (np.abs(u - 0.3) < 0.14), GEM_LIGHT).c


add('rosette', rosette, 10, [0, 0.55, 1.0], (90, 44), paint_rosette, bc.foot_weights, mirror=True, axis=lambda P: np.array([0.1, 0.0, 0.03]), ao=0.4)

# ================================================================ arms: a great slashed puff (Team colour), a gold band, a tight pale sleeve
PUFF = profile([(0.100, 0.052, 0.052, 1.488), (0.150, 0.066, 0.060, 1.490), (0.225, 0.083, 0.074, 1.498), (0.300, 0.092, 0.084, 1.510), (0.365, 0.076, 0.074, 1.520), (0.410, 0.044, 0.044, 1.520)])
SLITS = 8


def puff(u, v, fine):
    x = 0.100 + 0.310 * v
    hy, hz, cz = PUFF(x)
    a = u * 2 * PI
    c = np.cos(SLITS * a)
    d = 0.0
    if fine:
        d = 0.006 * c * np.sin(PI * v) + 0.004 * noise2(a * 4, v * 7, 3) + 0.004 * np.cos(30 * a) * sm(0.7, 1.0, v)
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def paint_puff(u, v, P, N):
    a = u * 2 * PI
    c = np.cos(SLITS * a)
    p = Paint(u.shape, 0xe0e0e0)
    p.put(sm(0.2, 1.0, c) * np.sin(PI * v), TEAM_LIGHT, 0.8)
    k = -0.35 + 9.0 * np.abs(v - 0.52) ** 2.2
    slit = (c < k - 0.06) & (v > 0.12) & (v < 0.92)
    p.put((np.abs(c - k) < 0.20) & (v > 0.12) & (v < 0.92), 0x747474, 0.9).put((np.abs(c - k - 0.08) < 0.05) & (v > 0.12) & (v < 0.92), TEAM_LIGHT, 0.9)
    p.put(slit, 0x5e5e5e).put(slit & (c < -0.88), 0x858585, 0.6)
    p.put(sm(0.80, 1.0, v), 0x707070, 0.6)
    return cloth(p, P, 0.07).c


puff_weights = lambda p: bc.blend({'upperArm_L': 1.0}, {'spine': 1.0}, bc.smooth(0.21, 0.12, p.x) * 0.7)
add('puff', puff, 14, [0, 0.16, 0.40, 0.65, 0.855, 1.0], (260, 150), paint_puff, puff_weights, mirror=True, team=True, ao=0.7)


def band(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, [0, 0.2, 0.8, 1], [0.040, 0.052, 0.050, 0.038])
    return xyz(0.396 + 0.034 * v, r * np.cos(a), 1.520 + r * np.sin(a))


add('band', band, 10, [0, 0.2, 0.8, 1.0], (130, 32), paint_cuff, bc.rigid('upperArm_L'), mirror=True)
SLEEVE = profile([(0.42, 0.041, 0.041), (0.50, 0.040, 0.040), (0.56, 0.039, 0.038), (0.66, 0.034, 0.032), (0.735, 0.029, 0.027)])


def sleeve(u, v, fine):
    x, a = 0.42 + 0.315 * v, u * 2 * PI
    ry, rz = SLEEVE(x)
    d = 0.0
    if fine:
        d = 0.0035 * np.cos(x * 210 + 2.4 * np.sin(a) + 2 * noise2(a, x * 12, 5)) * (0.35 + gauss(x - 0.515, 0.04)) + 0.002 * noise2(np.cos(a) * 3 + x * 30, np.sin(a) * 3, 6)
    return xyz(x, (ry + d) * np.cos(a), 1.520 + (rz + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    x, a = P[..., 0], u * 2 * PI
    p = Paint(u.shape, HOSE)
    p.put(sm(0.1, 0.9, np.sin(a)), HOSE_LIGHT, 0.6).put(sm(-0.1, -0.9, np.sin(a)), HOSE_DARK, 0.5)
    row = np.floor(x / 0.042)
    p.put(vine(u * 6 + 0.5 * (row % 2), (x / 0.042) % 1), 0xb89a62, 0.6)
    r = np.hypot((u - 0.25) * 0.22, ((x / 0.028) % 1 - 0.5) * 0.028)  # a row of little buttons down the back of the arm
    p.put(np.abs(u - 0.25) < 0.026, HOSE_DARK, 0.7).put(r < 0.0062, GOLD_DARK).put(r < 0.0048, GOLD_LIGHT)
    return cloth(p, P, 0.06).c


add('sleeve', sleeve, 9, [0, 0.22, 0.45, 0.75, 1.0], (130, 170), paint_sleeve, arm_weights, mirror=True)


def wrist(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, [0, 0.12, 0.55, 1.0], [0.029, 0.048, 0.036, 0.029])
    if fine:
        r = r + 0.001 * noise2(a * 3, v * 3, 7)
    return xyz(0.690 + 0.085 * v - 0.012 * (v == 0.0), r * np.cos(a), 1.521 + r * np.sin(a))


def paint_wrist(u, v, P, N):
    p = Paint(u.shape, DARK)
    p.put(sm(0, 0.9, np.sin(u * 2 * PI)), DARK_LIGHT, 0.35)
    t = (v - 0.14) / 0.42
    braid(p, (t > 0) & (t < 1), u * 7, np.clip(t, 0, 1))
    p.put(v > 0.90, GOLD).put(v < 0.14, SATIN)
    return p.c


add('wrist', wrist, 10, [0, 0.12, 0.55, 1.0], (120, 60), paint_wrist, wrist_weights, mirror=True)


def paint_hand(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.4, 0xd99a88)
    p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.045, 0xc48d7c, 0.35)
    return p.put(sm(0.0, -0.9, N[..., 2]), 0xc99484, 0.35)


def paint_finger(u, v, P, N):
    p = paint_hand(u, v, P, N)
    ring_ = (v > 0.19) & (v < 0.27) & (np.abs(P[..., 1] + 0.010) < 0.012)  # the signet
    return p.put(ring_, GOLD).put(sm(0.86, 0.93, v), 0xe7b0a2, 0.5).c


M.hands(paint_finger, size=0.98, segs=4)

# ================================================================ the ruff: a millstone of starched linen in figures of eight, edged with lace
SETS = 34  # pleats round it
RV = [0, 0.26, 0.34, 0.46, 0.54, 0.80, 1.0]
RR = [0.040, 0.322, 0.334, 0.334, 0.324, 0.170, 0.040]
RH = [-0.026, -0.031, -0.024, 0.024, 0.031, 0.030, 0.010]
RUFF_Z = 1.584


def ruff_r(v):
    return np.interp(v, RV, RR)


def ruff_flat(u, v, fine):
    t = PI * u
    c = np.cos(SETS * t)
    r, h = ruff_r(v), np.interp(v, RV, RH)
    k = sm(0.05, 0.27, r)
    h = h * (1 + 0.16 * c * k)
    r = r + 0.0085 * c * k
    if fine:
        rim = sm(0.24, 0.30, v) * sm(0.56, 0.50, v)
        h = h + 0.0050 * c * k * np.sign(h) * (1 - rim)
    P = ring(t, r, r * 0.95, 0.006, RUFF_Z + h)
    P[..., 2] += 0.17 * (P[..., 1] - 0.006) + 0.034 * (P[..., 0] / 0.30) ** 2 + 0.010 * sm(0.08, 0.3, P[..., 1])  # lower in front, so that the chin clears it; its sides a little up
    return P


# It gives way at its sides: they go partly with the arms, so that a raised arm lifts the rim instead of coming through it. An arm at rest
# hangs from the shoulder, so the ruff is modelled as that much sprung up in the T-pose, and lies flat in every stance.
AT_REST = np.array([[0.32, 0.839, -0.232, 0.489],
                    [-0.303, -0.105, -0.873, 1.387],
                    [-0.783, 0.359, 0.28, 1.251],
                    [0.0, 0.0, 0.0, 1.0]])  # an upper arm in a stance, beside the chest: the mean of the idle poses


def give(P):
    return 0.31 * sm(0.09, 0.29, np.abs(P[..., 0]))


def ruff(u, v, fine):
    P = ruff_flat(u, v, fine)
    g = give(ruff_flat(u, v, False))[..., None, None]
    B = np.eye(4) * (1 - g) + AT_REST * g
    return np.linalg.solve(B[..., :3, :3], (P - B[..., :3, 3])[..., None])[..., 0]


def paint_ruff(u, v, P, N):
    s = u * SETS / 2 + 0.5
    x = (s % 1) * 2 - 1  # across one pleat, 0 on its ridge
    c = np.cos(PI * x)
    r = ruff_r(v)
    k = sm(0.05, 0.24, r)
    p = Paint(u.shape, LINEN)
    p.put(sm(0.1, 1.0, c) * k, LINEN_LIGHT, 0.8).put(sm(0.0, -1.0, c), LINEN_DARK, 0.62 * (0.35 + 0.65 * k))
    p.put(sm(0.11, 0.055, r), 0x86828a, 0.45)
    # Bobbin lace round the last of it: a net with a flower worked in each pleat, and a corded edge.
    edge = (0.322 - r) / 0.060
    lace = (edge > 0) & (edge < 1) & ((v < 0.26) | (v > 0.54))
    net = (np.abs(((s * 5 + edge * 3) % 1) - 0.5) < 0.27) & (np.abs(((s * 5 - edge * 3) % 1) - 0.5) < 0.27)
    y = (edge - 0.45) * 2
    a, q = np.arctan2(y, x), np.hypot(x, y)
    flower = q < 0.42 + 0.26 * np.cos(5 * a)
    p.put(lace & net, 0x85818a, 0.75).put(lace & flower, LINEN_LIGHT).put(lace & (q < 0.13), 0x85818a, 0.9)
    p.put(np.abs(edge - 1.03) < 0.07, LINEN_LIGHT, 0.9).put(np.abs(edge - 1.16) < 0.05, LINEN_DARK, 0.55)
    # The rim: each pleat an eight, two dark hollows in a white loop.
    w = (v - 0.40) / 0.075
    rim = np.abs(w) < 1.35
    y2 = (x + 1) % 1 * 2 - 1  # two folds to a pleat, one on each of its faces, by turns a little higher and lower
    up_ = np.where(x < 0, 0.10, -0.10)
    fold = np.hypot(y2 / 0.74, (w - up_) / 1.12)
    p.put(rim, LINEN_LIGHT, 0.85)
    p.put(rim * sm(1.02, 0.80, fold), 0xc9c2ba).put(rim * sm(0.95, 0.10, np.hypot(y2 / 0.70, (w - up_ - 0.10) / 1.05)), 0x625b60, 0.95)
    p.put((v < 0.26), 0x96939a, 0.35)
    return p.mul(1 + 0.03 * noise(P, 60)).c


_ruff_uv = np.meshgrid(np.linspace(0, 1, SETS + 1), RV)
_ruff_at, _ruff_give = ruff(*_ruff_uv, False).reshape(-1, 3), give(ruff_flat(*_ruff_uv, False)).ravel()


def ruff_weights(p):
    g = float(_ruff_give[np.argmin(((_ruff_at - np.array(p)) ** 2).sum(1))])
    return {'spine': 0.75 + 0.25 * g - g, 'head': 0.25 * (1 - g), 'upperArm_L': g}


add('ruff', ruff, SETS, RV, (560, 210), paint_ruff, ruff_weights, closed=False, mirror=True, ao=0.45, axis=lambda P: np.array([0.0, 0.006, RUFF_Z]) + (P - np.array([0, 0.006, RUFF_Z])) * 0.85)

# ================================================================ the short cape (Team colour), a broad border of gold round it
CAPE = profile([(0.0, 0.140, 0.070, 1.560), (0.12, 0.185, 0.112, 1.510), (0.40, 0.220, 0.150, 1.35), (0.70, 0.248, 0.186, 1.18), (1.0, 0.290, 0.232, 1.005)])  # v: half width, y, z
FOLDS = 4.5


def cape_fold(u, v):
    return np.cos(2 * PI * FOLDS * u + 0.8 * np.sin(3 * v) + 0.5 * np.sin(5 * u))


def cape_at(u, v, fine):
    s = 2 * u - 1
    w, y, z = CAPE(v)
    d = (0.002 + 0.022 * v) * cape_fold(u, v)
    if fine:
        d = d + 0.006 * v * noise2(u * 14, v * 3, 21) + 0.002 * noise2(u * 40 + v * 6, v * 9, 23)
    # Slung crooked: lower at his left.
    return xyz(s * (w + 0.4 * d * np.abs(s)), y - 0.085 * np.abs(s) ** 2.5 * sm(0, 0.4, v) + d, z - 0.040 * s * v + 0.012 * v * cape_fold(u, v))


CU = np.linspace(0, 1, 16)
CV = np.array([0, 0.12, 0.27, 0.42, 0.58, 0.74, 0.88, 1.0])
IN_U, IN_V = 0.085, 0.905


def cape(u, v, fine):
    return cape_at(IN_U + (1 - 2 * IN_U) * u, IN_V * v, fine)


def paint_cape(u, v, P, N):
    f = cape_fold(IN_U + (1 - 2 * IN_U) * u, IN_V * v)
    p = Paint(u.shape, 0xdcdcdc)
    p.put(sm(0.0, -1.0, f) * sm(0.03, 0.4, v), 0x8a8a8a, 0.55).put(sm(0.3, 1.0, f) * sm(0.03, 0.4, v), TEAM_LIGHT, 0.5)
    # Little crowns powdered over it, tone on tone.
    row = np.floor(v * 6)
    x, y = ((u * 7 + 0.5 * (row % 2)) % 1 - 0.5) * 2, ((v * 6) % 1 - 0.5) * 2
    crown_ = (np.abs(x) < 0.40) & (y > -0.40 + 0.15 * np.abs(x)) & (y < 0.0) | (np.abs(x) < 0.42) & (y <= -0.0) & (y > -0.45) | (np.abs(x) < 0.42) & (y > -0.5) & (y < -0.02 + 0.42 * np.abs(((x / 0.42 + 1) % 1) - 0.5) * 2 - 0.0)
    crown_ = (np.abs(x) < 0.42) & (y < 0.40) & (y > -(0.05 + 0.42 * np.abs((((x / 0.42 + 1) % 1) - 0.5) * 2)))  # v runs down
    p.put(crown_, 0x868686, 0.75).put((np.abs(x) < 0.42) & (np.abs(y - 0.22) < 0.05), TEAM_LIGHT, 0.7)
    cloth(p, P, 0.07)
    return p.put(sm(0.05, 0.0, np.minimum(np.minimum(u, 1 - u), 1 - v)), 0x5c5c5c, 0.6).c


inside = lambda P: np.array([0, -0.6, 1.3])
add('cape', cape, CU, CV, (320, 330), paint_cape, bc.trunk_weights, closed=False, team=True, axis=inside)
# The border runs down one edge, along the hem and up the other, `v` across it from the cloth to the outside.
_S = np.concatenate([CV, 1 + CU[1:], 2 + CV[1:]])
_U = np.concatenate([0 * CV, CU[1:], 0 * CV[1:] + 1])
_V = np.concatenate([CV, 0 * CU[1:] + 1, CV[::-1][1:]])


def border(u, v, fine):
    s = u * 3
    a, b = np.interp(s, _S, _U), np.interp(s, _S, _V)
    U = (IN_U + (1 - 2 * IN_U) * a) * (1 - v) + a * v
    V = IN_V * b * (1 - v) + b * v
    P = cape_at(U, V, fine)
    n = np.stack([0.35 * (2 * a - 1), 0 * a + 0.94, 0 * a], -1)
    d = 0.009 * np.sin(PI * v) + (0.0035 * gauss(np.abs(v - 0.5) - 0.38, 0.06) if fine else 0)
    return P + n * np.asarray(d)[..., None]


def paint_border(u, v, P, N):
    s = u * 3
    along = np.interp(s, [0, 1, 2, 3], [0, 8, 16, 24])
    p = Paint(u.shape, GOLD)
    p.put((v > 0.20) & (v < 0.80), 0x8c6428, 0.85)
    p.put(vine(along, np.clip((v - 0.20) / 0.60, 0, 1)) & (v > 0.20) & (v < 0.80), GOLD_LIGHT, 0.95)
    p.put((np.abs(np.abs(v - 0.5) - 0.38) < 0.075) & (((along * 6 + v * 5) % 1) < 0.3), GOLD_DARK, 0.6)
    p.put(np.abs(np.abs(v - 0.5) - 0.29) < 0.02, GOLD_DARK, 0.7).put(v < 0.03, GOLD_DARK, 0.7)
    p.put(sm(0.0, -1.0, cape_fold(np.interp(s, _S, _U), 1.0 + 0 * v)) * (s > 1) * (s < 2), GOLD_DARK, 0.45)
    return cloth(p, P, 0.09, 160).c


add('border', border, _S / 3, [0, 0.5, 1.0], (560, 50), paint_border, bc.trunk_weights, closed=False, axis=inside, ao=0.6)

# ================================================================ a chain of office over the doublet, and its great medal
CHAIN_X = np.linspace(-1, 1, 11)
_cx = 0.112 * np.sin(CHAIN_X * PI / 2) * (1 - 0.0 * CHAIN_X)
_cz = 1.345 + 0.190 * np.abs(CHAIN_X) ** 1.9


def on_chest(x, z, off):
    rx, ry, y0 = TRUNK(z)
    return xyz(x, y0 - ry * np.sqrt(np.clip(1 - (x / rx) ** 2, 0.02, 1)) - off, z)


LINKS = 14
_path = on_chest(_cx, _cz, 0.018)
CHAIN = tube([tuple(q) for q in _path], [(0.0095, 0.0075)] * 11, (0, -1, 0.05))


def chain(u, v, fine):
    P = CHAIN(u, v, fine)
    axis = CHAIN(np.zeros_like(u), v, False) * 0.5 + CHAIN(np.zeros_like(u) + 0.5, v, False) * 0.5
    return axis + (P - axis) * (0.72 + 0.62 * np.abs(np.sin(PI * LINKS * v)))[..., None]


def paint_chain(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    k = np.abs(np.sin(PI * LINKS * v))
    p.put(sm(0.45, 0.1, k), GOLD_DARK, 0.9)
    f = np.abs(u - 0.25)
    return p.put((k > 0.80) & (np.minimum(np.abs(u - 0.25), np.abs(u - 0.75)) < 0.10), 0x173f40, 0.85).c


add('chain', chain, 5, LINKS * 2, (40, 330), paint_chain, bc.trunk_weights, ao=0.5)
MED = np.array([0, -0.128, 1.300])


def medal(u, v, fine):
    a = turn(u)
    r = np.interp(v, [0, 0.10, 0.28, 0.36, 1.0], [0.040, 0.050, 0.046, 0.040, 0.0])
    h = np.interp(v, [0, 0.10, 0.28, 0.36, 1.0], [-0.010, 0.002, 0.009, 0.005, 0.008])
    if fine:
        r = r * (1 + 0.03 * np.cos(16 * a) * (v < 0.3))
    n, e = np.array([0, -0.98, -0.20]), np.array([0, -0.20, 0.98])
    return MED + xyz(r * np.sin(a), 0, 0) + e * (r * np.cos(a))[..., None] + n * h[..., None]


def paint_medal(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    x, z = P[..., 0] / 0.040, (P[..., 2] - MED[2]) / 0.039
    p.put((v < 0.30) & (np.cos(turn(u) * 16) < -0.2), GOLD_DARK, 0.6).put(np.abs(v - 0.35) < 0.04, GOLD_DARK, 0.9)
    p.put(v > 0.40, 0x8c6428, 0.65)
    body = (np.abs(x) < 0.50 + 0.12 * z) & (z > -0.42) & (z < 0.02 + 0.50 * np.abs((((x / 0.56 + 1) * 1.5) % 1 - 0.5) * 2) ** 1.2 * 1.0)  # a crown: whose else
    p.put(body, GOLD_LIGHT).put(body & (np.abs(z + 0.24) < 0.05), GOLD_DARK, 0.7)
    return p.put(np.hypot(x, z + 0.62) < 0.10, GEM_LIGHT, 0.9).c


add('medal', medal, 14, [0, 0.10, 0.28, 0.36, 1.0], (110, 70), paint_medal, bc.trunk_weights, axis=lambda P: np.array([0, 0, 1.30]), ao=0.3)

# ================================================================ the head: chin up, a boy's round cheeks
BIG = 1.075
PIVOT = np.array([0, 0, 1.722])
NAPE, CHIN_UP = np.array([0, 0.010, 1.660]), 0.13
RIGID = bc.rigid('head')


def lean(back, side=0.0):
    cb, sb, cs, ss = math.cos(back), math.sin(back), math.cos(side), math.sin(side)
    return np.array([[1, 0, 0], [0, cb, sb], [0, -sb, cb]]) @ np.array([[cs, 0, ss], [0, 1, 0], [-ss, 0, cs]])


HEADWAY = lean(CHIN_UP)


def tipped(fn):
    """`fn`, made on an upright head of common size, on his."""
    return lambda u, v, fine: ((fn(u, v, fine) - PIVOT) * BIG + PIVOT - NAPE) @ HEADWAY.T + NAPE


def upright(P):
    return ((P - NAPE) @ HEADWAY + NAPE - PIVOT) / BIG + PIVOT


HEAD_ROWS = [
    (1.545, 0.036, 0.038, 0.044), (1.590, 0.035, 0.040, 0.046), (1.606, 0.036, 0.047, 0.050), (1.614, 0.032, 0.070, 0.053), (1.622, 0.041, 0.079, 0.059), (1.638, 0.0570, 0.0825, 0.071),
    (1.658, 0.0680, 0.084, 0.082), (1.680, 0.0720, 0.085, 0.092), (1.710, 0.0735, 0.087, 0.096), (1.740, 0.0745, 0.090, 0.098), (1.770, 0.058, 0.070, 0.080), (1.785, 0.030, 0.036, 0.042)]
EYE = (0.0325, 1.7020)
EYE_SIZE = (0.0195, 0.0142)
TILT, OPEN = -0.10, 0.27
MOUTH = 1.6470


def relief(ax, z, front, fine):
    k = np.clip((1.716 - z) / (1.716 - 1.6765), 0, 1)
    d = (0.0195 * np.where(z > 1.6765, k ** 1.3, sm(1.6590, 1.6780, z)) + 0.0030 * gauss(z - 1.6790, 0.007)) * gauss(ax, 0.0078 + 0.0036 * k)  # short, turned up
    d = d + 0.0024 * gauss(ax - 0.0090, 0.0042) * gauss(z - 1.6740, 0.005)
    d = d - 0.0065 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7050, 0.0130)
    d = d + 0.0085 * gauss(ax - 0.0440, 0.0200) * gauss(z - 1.6660, 0.0170)  # full cheeks
    d = d + 0.0036 * gauss(ax, 0.0150) * gauss(z - MOUTH - 0.0045, 0.0045) + 0.0080 * gauss(ax, 0.0150) * gauss(z - MOUTH + 0.0058, 0.0056)  # the lower lip pushed out
    d = d - 0.0012 * gauss(ax, 0.014) * gauss(z - 1.6335, 0.0045) + 0.0050 * gauss(ax, 0.0190) * gauss(z - 1.6225, 0.0080)
    if fine:
        e = np.hypot((ax - EYE[0]) / 0.0195, (z - EYE[1]) / 0.0125)
        d = d + 0.0048 * sm(1.05, 0.2, e) - 0.0014 * gauss(e - 1.18, 0.12)
        d = d - 0.0030 * gauss(z - MOUTH + 0.16 * np.clip(ax - 0.007, 0, 1), 0.0011) * sm(0.021, 0.016, ax)
        d = d - 0.0011 * gauss(ax, 0.0020) * gauss(z - 1.6600, 0.0035)
    return d


face = skull(HEAD_ROWS, relief, 1.545, 1.785)


def paint_head(u, v, P, N):
    P = upright(P)
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.25, 0xdf9f90)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.048, 1.6680, 0.018, 0.014, 0xe59c88, 0.36)  # the flush of a boy kept waiting
    shade(0.0, 1.6790, 0.010, 0.008, 0xe8a898, 0.30)
    shade(0.0, 1.7000, 0.0030, 0.013, 0xfff0e4, 0.50)
    shade(0.0, 1.6680, 0.0110, 0.0060, 0xf8d3c0, 0.85)
    shade(0.0, 1.6345, 0.012, 0.0028, 0xc58d80, 0.40)
    shade(0.0, 1.6225, 0.010, 0.006, 0xfbe6da, 0.45)
    p.put(sm(1.612, 1.598, z), 0xc99c8c, 0.45)
    p.put(front * sm(0.0024, 0.0011, np.hypot(x - 0.0064, (z - 1.6705) * 1.6)), 0x9c5c50, 0.60)
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    # Puffy: a mauve hollow, a swollen pale lid over most of the eye, a bag under it.
    shade(0.034, 1.7140, 0.018, 0.0060, 0xb08088, 0.45)
    shade(0.033, 1.6870, 0.014, 0.0045, 0xc89c98, 0.45)
    p.put(front & (ez > 0) & (ez < 1.14 * lid) & (np.abs(ex) < 1.08), 0xdfaea4, 0.85)
    p.put(front * gauss(ez - 0.72 * lid, 0.16) * (np.abs(ex) < 0.8), 0xfbe0d2, 0.65)
    p.put(front * gauss(ez - 1.16 * lid - 0.03, 0.06) * (np.abs(ex) < 1.0), 0xa87468, 0.45)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x6f9cb8, rim=0x2c4a62, white=0xf3eee6, lid=0x84574c, tilt=TILT, open_=OPEN)
    shade(0.033, 1.6905, 0.013, 0.0014, 0xf6d8cc, 0.45)
    p.put(front * gauss(ez - OPEN * lid - 0.03, 0.075) * (np.abs(ex) < 1.05), 0x7c5046, 0.75)  # the shadow of the lid, no lashes
    # Thick straight brows, low, pinched together over the nose; one of them (his right) higher.
    lift = np.where(X < 0, 0.0028, 0.0) * sm(0.012, 0.035, x)
    bz = np.interp(x, [0.010, 0.018, 0.030, 0.044, 0.058], [1.7205, 1.7220, 1.7250, 1.7262, 1.7225]) + lift
    bw = np.interp(x, [0.0095, 0.014, 0.026, 0.044, 0.058], [0.0, 0.0032, 0.0037, 0.0030, 0.0])
    p.put(front & (np.abs(z - bz) < bw * (1 + 0.25 * noise2(X * 700, z * 90, 5))), 0x7a4d29, 0.85)
    shade(0.0075, 1.7230, 0.0022, 0.0060, 0xc08a7c, 0.55)
    # The pout.
    m = MOUTH - 0.17 * np.clip(x - 0.006, 0, 1) + 0.0006 * np.cos(X * 420) * (x < 0.015)
    half = 0.0180
    up = 0.0030 * np.clip(1 - (x / half) ** 1.7, 0, 1) * (1 - 0.20 * gauss(x, 0.0034))
    lo = 0.0094 * np.clip(1 - (x / (half * 0.90)) ** 2.4, 0, 1)
    lips = front & (z < m + up) & (z > m - lo) & (x < half)
    p.put(lips, 0xdb9c8a).put(lips * sm(m, m + 0.004, z), 0xc78a78, 0.7).put(lips * gauss(z - m + 0.0058, 0.0022) * gauss(x - 0.002, 0.0085), 0xf2cbbc, 0.6)
    p.put(front & (np.abs(z - m) < 0.0009) & (x < half + 0.0016), 0x6a3a32, 0.92)
    p.put(front * gauss(x - 0.0215, 0.0022) * gauss(z - m + 0.0015, 0.0032), 0xb47a70, 0.65)
    p.put(front & (np.hypot(X - 0.0480, z - 1.6800) < 0.0027), 0x20161a, 0.97)  # the beauty patch
    return p.c


def soft_shadows(p):
    """Light the hollows under the nose and the lower lip mostly as if the face were smooth there, or they turn into hard black shapes."""
    plain = Piece('plain', tipped(skull(HEAD_ROWS, lambda ax, z, front, fine: 0 * z, 1.545, 1.785)), 1, 1, (1, 1), None, None)
    own, head = p.normals, p.fn

    def normals(u, v, fine):
        P = upright(head(u, v, False))
        x, z = np.abs(P[..., 0]), P[..., 2]
        k = np.maximum(0.70 * sm(0.022, 0.012, x) * sm(1.6545, 1.6600, z) * sm(1.6800, 1.6735, z), 0.70 * sm(0.030, 0.015, x) * sm(1.6240, 1.6300, z) * sm(1.6450, 1.6395, z))
        k = np.maximum(k, 0.62 * sm(0.014, 0.030, x) * sm(1.6720, 1.6560, z))
        k = np.maximum(k, 0.75 * sm(1.626, 1.612, z))
        k = (k * (P[..., 1] < 0))[..., None]
        n = own(u, v, fine) * (1 - k) + plain.normals(u, v, False) * k
        return n / np.linalg.norm(n, axis=-1, keepdims=True)
    p.normals = normals


HEAD_ZS = np.array([1.545, 1.592, 1.606, 1.6135, 1.622, 1.631, 1.6365, 1.6425, 1.6480, 1.652, 1.659, 1.6665, 1.673, 1.679, 1.692, 1.706, 1.722, 1.785])
add('head', tipped(face), 22, (HEAD_ZS - 1.545) / 0.240, (390, 270), paint_head, RIGID, ao=0.12, bump=0.5)
soft_shadows(M.pieces[-1])

# ================================================================ the pageboy: one bell of chestnut hair turned under at the jaw, a straight fringe
BOB = profile([(1.610, 0.094, 0.080, 0.022), (1.635, 0.112, 0.096, 0.020), (1.665, 0.098, 0.099, 0.014), (1.700, 0.097, 0.103, 0.011), (1.745, 0.089, 0.103, 0.006)])  # z: half width, half depth, y of the middle
TOP, EQ = 1.797, 1.745


def bob(u, v, fine):
    t = turn(u) - 0.25 * np.sin(2 * turn(u))
    a = np.abs(t)
    low = 1.7415 - 0.062 * sm(0.72, 1.00, a) - 0.034 * sm(1.55, 2.2, a)
    if fine:
        low = low + 0.004 * noise2(u * 40, 0 * v, 3)
    w = np.clip((v - 0.35) / 0.55, 0, 1)
    phi = np.clip(v / 0.35, 0, 1) * PI / 2
    z = np.where(v < 0.35, EQ + (TOP - EQ) * np.cos(phi), EQ + w * (low - EQ))
    dome = np.where(v < 0.35, np.sin(phi), 1.0)
    rx, ry, y0 = BOB(z)
    under = sm(0.90, 1.0, v)
    d = -0.020 * under + 0.004 * np.cos(9 * t) * w
    if fine:
        d = d + 0.0045 * strand_noise(u, v, 80, 2.0) * sm(0.02, 0.2, v)
    return ring(t, rx * dome + d * dome, ry * dome + d * dome, y0, z + 0.004 * under)


def paint_bob(u, v, P, N):
    f = strands(*HAIRS, 3.0, 90, 0.0)
    p = Paint(u.shape, 0)
    p.c = f(u, v, P, N)
    q = noise2(u * 26 + 0.6 * np.sin(v * 5), v * 1.6, 4.0)
    p.put(sm(0.0, 0.6, q), HAIRS[2], 0.45).put(sm(-0.1, -0.7, q), HAIRS[1], 0.5)
    p.put(gauss(v - 0.62, 0.09) * sm(-0.5, 0.6, noise2(u * 50, v, 8)), 0xf0c680, 0.55)  # the shine across it
    return p.put(sm(0.84, 1.0, v), HAIRS[1], 0.25).c


BOB_U = np.array([0, 0.08, 0.16, 0.23, 0.29, 0.335, 0.375, 0.43, 0.5, 0.57, 0.625, 0.665, 0.71, 0.77, 0.84, 0.92, 1.0])
add('bob', tipped(bob), BOB_U, [0, 0.12, 0.23, 0.35, 0.50, 0.70, 0.88, 1.0], (330, 130), paint_bob, RIGID, axis=lambda P: np.array([0, 0.02, 1.69]), ao=0.3)



def ear(u, v, fine):
    a = u * 2 * PI
    k = np.interp(v, [0, 0.45, 0.75, 1.0], [0.75, 1.0, 0.72, 0.0])
    out = np.interp(v, [0, 0.45, 0.75, 1.0], [-0.012, 0.007, 0.010, 0.004])
    low = 0.5 - 0.5 * np.sin(a)
    y, z = 0.014 * k * np.cos(a) * (1 - 0.25 * low), 0.026 * k * np.sin(a)
    return xyz(0.076 + out + 0.35 * np.clip(y, 0, 1) + 0.10 * z, 0.006 + y, 1.6860 + z)


def paint_ear(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.25, 0xdf9f90)
    return p.put(gauss(v - 0.80, 0.09), 0xc48c7e, 0.5).put(sm(0.2, 1.0, v) * 0.5, 0xe0a294, 0.6).c


add('ear', tipped(ear), 8, [0, 0.45, 0.75, 1.0], (50, 36), paint_ear, RIGID, mirror=True, axis=lambda P: tipped(lambda u, v, f: xyz(0.05 + 0 * u, 0.006, 1.686))(0.0, 0.0, False), ao=0.3)

# ================================================================ the crown: heavy, too big for him, slid down on his left
CROWN_AT = np.array([0.014, 0.002, 1.728])
TILTED = lean(0.11, 0.25)
POINTS = 6
CEILING = 1.811


def crown_low(t):
    return ring(t, 0.121, 0.128, 0.0, 0.0) @ TILTED.T + CROWN_AT


def crown(u, v, fine):
    t = turn(u)
    c = 0.5 + 0.5 * np.cos(POINTS * t)  # 1 at a point, one of them in front
    out = np.interp(v, [0, 0.10, 0.18, 0.45, 0.53, 1.0], [-0.010, 0.008, 0.010, 0.006, 0.012, 0.012])
    band = np.interp(v, [0, 0.10, 0.18, 0.45, 0.53, 1.0], [0.004, 0.0, 0.006, 0.032, 0.038, 0.038])
    up = sm(0.53, 1.0, v) ** 0.8
    room = np.clip(CEILING - crown_low(t)[..., 2] - 0.044, 0.016, 0.090)  # never above the ceiling
    h = band + up * (0.004 + room * c ** 1.2)
    if fine:
        g = np.hypot((((u * POINTS) % 1) - 0.0 - np.round((u * POINTS) % 1)) * 0.140, h - 0.020)
        g2 = np.hypot((((u * POINTS + 0.5) % 1) - np.round((u * POINTS + 0.5) % 1)) * 0.140, h - 0.020)
        out = out + 0.005 * np.sqrt(np.clip(1 - (g / 0.013) ** 2, 0, 1)) + 0.004 * np.sqrt(np.clip(1 - (g2 / 0.008) ** 2, 0, 1)) + 0.001 * noise2(t * 5, v * 5, 4)
    return ring(t, 0.121 + out, 0.128 + out, 0.0, h) @ TILTED.T + CROWN_AT


def paint_crown(u, v, P, N):
    # The points lean out and face the ground: painted as if they stood upright, or they are black.
    N = N * np.array([1, 1, 0.35]) + np.array([0, 0, 0.62]) * sm(0.5, 0.6, v)[..., None]
    p = gold(Paint(u.shape, 0xe0b050), P, N / np.linalg.norm(N, axis=-1, keepdims=True))
    p.put(v > 0.53, 0xee9c44, 0.75)
    p.mul(1.10 + 0.14 * sm(0.50, 0.58, v))
    band = np.interp(v, [0, 0.10, 0.18, 0.45, 0.53, 1.0], [0.004, 0.0, 0.006, 0.032, 0.038, 0.038])
    p.put((v > 0.18) & (v < 0.45), 0x8c6428, 0.55)
    p.put(((np.abs(v - 0.14) < 0.035) | (np.abs(v - 0.49) < 0.035)) & (((u * 90) % 1) < 0.35), GOLD_DARK, 0.75)
    p.put((np.abs(v - 0.185) < 0.012) | (np.abs(v - 0.445) < 0.012), GOLD_DARK, 0.8)
    w = u * POINTS
    x = (w - np.round(w)) * 0.140
    x2 = (w + 0.5 - np.round(w + 0.5)) * 0.140
    inb = v < 0.53
    g, g2 = np.hypot(x, band - 0.020), np.hypot(x2, band - 0.020)
    p.put(inb & (g < 0.0150), GOLD_DARK).put(inb & (g < 0.0135), GOLD_LIGHT).put(inb & (g < 0.0112), 0x173f40).put(inb & (g < 0.0100), GEM)
    p.put(inb & (np.hypot(x + 0.003, band - 0.0235) < 0.0030), GEM_LIGHT).put(inb & (np.hypot(x - 0.003, band - 0.0160) < 0.0028), 0x4fa79c, 0.8)
    p.put(inb & (g2 < 0.0088), GOLD_DARK).put(inb & (g2 < 0.0070), 0xefe6d8).put(inb & (np.hypot(x2 + 0.002, band - 0.022) < 0.0022), 0xffffff)
    # Chasing up the points.
    k = np.clip((v - 0.55) / 0.45, 0, 1)
    p.put((v > 0.56) & (np.abs(np.abs(x) - 0.030 * (1 - k)) < 0.0022) & (k < 0.8), GOLD_DARK, 0.7)
    p.put((v > 0.56) & (np.hypot(x / 0.008, (k - 0.35) / 0.16) < 1), GOLD_DARK, 0.75).put((v > 0.97), GOLD_LIGHT, 0.7)
    return p.c


CROWN_U = np.sort(np.concatenate([np.arange(POINTS + 1) / POINTS, (np.arange(POINTS)[:, None] / POINTS + np.array([0.27, 0.5, 0.73]) / POINTS).ravel()]))
crown_in = lambda P: CROWN_AT + np.array([0, 0, 0.02])
add('crown', crown, CROWN_U, [0, 0.10, 0.18, 0.45, 0.53, 0.76, 1.0], (520, 120), paint_crown, RIGID, axis=crown_in, ao=0.35)



def pearl(i):
    a = np.array(0.5 + (i - POINTS // 2) / POINTS)
    tip = crown(a, np.array(1.0), False)
    axis = tip + (tip - CROWN_AT) * np.array([0.02, 0.02, 0.0]) + np.array([0, 0, 0.003])

    def fn(u, v, fine):
        b, c = u * 2 * PI, (0.12 + 0.88 * v) * PI
        return axis + 0.0125 * xyz(np.sin(c) * np.cos(b), np.sin(c) * np.sin(b), -np.cos(c))
    return fn


for i in range(POINTS):
    add(f'pearl{i}', pearl(i), 5, 3, (18, 14), lambda u, v, P, N: Paint(u.shape, 0xd8a848).put(sm(-0.2, 0.7, N[..., 2] - 0.4 * N[..., 1]), GOLD_LIGHT, 0.8), RIGID, ao=0.0)

result = M.finish()
