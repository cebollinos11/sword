"""
Generates the Uruk Body, made as a PlayStation character (Metal Gear Solid's level of detail): a hunched siege brute under a black iron
yoke with bone spikes, an iron jaw with boar's tusks, and his warband's torn banner (Team colour) worn as cape, sash and loincloth.

    python art/build_uruk_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('uruk_psx', ps1=True)

HIDE, HIDE_DARK = 0x838a70, 0x4a4c40
IRON, IRON_LIGHT, STEEL = 0x3a3c45, 0x5b5e69, 0x7c7e87
BONE, BONE_DARK = 0xdccfae, 0x94805f
LEATHER, BLACK = 0x3a2c25, 0x1c1a1e


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def horn(u, v, P, N):
    """Bone, darker toward the root."""
    return Paint(u.shape, BONE).put(sm(0.45, 0.0, v), BONE_DARK, 0.8)


# ---- trunk: a bare barrel chest over a thick belt
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.96, 0.150, 0.115, 0.0), (1.06, 0.168, 0.135, -0.004), (1.13, 0.176, 0.146, -0.006), (1.25, 0.186, 0.146, 0.0), (1.37, 0.214, 0.158, 0.004),
    (1.46, 0.215, 0.150, 0.012), (1.56, 0.130, 0.110, 0.020)])
TRUNK_Z = np.array([0.96, 1.06, 1.135, 1.25, 1.36, 1.45, 1.56])


def trunk_at(t, z, out=0.0):
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx + out, ry + out, y0, z)
    P[..., 1] -= 0.022 * gauss(np.abs(P[..., 0]) - 0.085, 0.065) * gauss(z - 1.385, 0.055) * (np.cos(t) > 0)  # the chest
    return P


def paint_trunk(u, v, P, N):
    z, x = P[..., 2], np.abs(P[..., 0])
    p = Paint(u.shape, HIDE)
    front = P[..., 1] < 0
    p.put(front * gauss(z - 1.325 - 0.25 * np.maximum(x - 0.09, 0), 0.016) * sm(0.19, 0.12, x), HIDE_DARK, 0.45)  # under the chest
    return p.put(z < 1.135, LEATHER)


M.add('trunk', lambda u, v, fine: trunk_at(turn(u), 0.96 + 0.60 * v), 10, (TRUNK_Z - 0.96) / 0.60, (74, 58), paint_trunk, bc.trunk_weights)

# ---- the banner (Team colour): a sash over his left shoulder, a loincloth, and a cape


SASH_T = np.radians([-72, -36, 0, 36, 39])  # along the trunk's own edges, so that it lies on its flats


def sash(u, v, fine):
    """From under the loincloth at his right hip to under the yoke at his left shoulder."""
    t = SASH_T[0] + u * (SASH_T[-1] - SASH_T[0])
    return trunk_at(t, np.minimum(1.10 + 0.39 * u + (0.5 - v) * 0.190 * (1 - 0.6 * u * (v > 0.5)), 1.50), 0.034 - 0.016 * u)


M.add('sash', sash, (SASH_T - SASH_T[0]) / (SASH_T[-1] - SASH_T[0]), 3, (52, 28), lambda u, v, P, N: Paint(u.shape, TEAM_LIGHT), bc.trunk_weights, closed=False, team=True,
      axis=lambda P: np.array([0, 0, 1.28]))


def points(u, n, lean=0.35):
    """A ragged hem: `n` big teeth, 0 at their roots and 1 at the tips, leaning to one side."""
    s = (u * n) % 1.0
    return np.where(s < lean, s / lean, (1 - s) / (1 - lean))


SKIRT = profile([(0.40, 0.262, 0.238, 0.010), (0.70, 0.246, 0.216, 0.004), (0.95, 0.220, 0.192, -0.002), (1.09, 0.186, 0.156, -0.005)])


def skirt(u, v, fine):
    z = 1.09 - 0.52 * v
    rx, ry, y0 = SKIRT(z)
    tooth = points(u, 6, 0.5)
    front = 0.05 * np.cos(turn(u))
    return ring(turn(u), rx, ry, y0, z - (0.13 * tooth - 0.03 + front) * sm(0.55, 1.0, v))


def paint_cloth(u, v, P, N):
    return Paint(u.shape, TEAM).mul(1 - 0.32 * sm(0.45, 1.0, v))


M.add('skirt', skirt, 12, [0, 0.35, 0.7, 1.0], (84, 44), paint_cloth, bc.drape_weights, team=True)


def cape(u, v, fine):
    s = 2 * u - 1  # -1 his right, 1 his left
    z = 1.51 - 0.97 * v
    x = s * (0.165 + 0.185 * v)
    y = 0.215 + 0.13 * v - (0.10 + 0.02 * v) * s ** 2 + 0.018 * np.cos(4 * PI * u) * v
    tooth = points(u, 4, 0.5)
    return xyz(x, y, z - (0.24 * tooth - 0.02 - 0.06 * s) * sm(0.7, 1.0, v))


def cape_weights(p):
    return bc.drape_weights(p, top=1.10, bottom=0.60, shins=0.35, amount=0.62)


M.add('cape', cape, 8, [0, 0.25, 0.5, 0.75, 1.0], (92, 88), paint_cloth, cape_weights, closed=False, team=True, axis=lambda P: np.array([0, -0.6, 1.0]))

# ---- the yoke: one heavy iron collar and shoulder piece, humped behind the head
YOKE = [  # round from the front (0) by his left to the back (1): inner rim, crest, shoulder, lower edge
    [(0.000, -0.130, 1.500), (0.000, -0.168, 1.505), (0.000, -0.205, 1.480), (0.000, -0.200, 1.425)],
    [(0.105, -0.110, 1.530), (0.150, -0.140, 1.560), (0.185, -0.190, 1.525), (0.180, -0.180, 1.460)],
    [(0.140, -0.030, 1.580), (0.250, -0.090, 1.700), (0.385, -0.130, 1.635), (0.410, -0.120, 1.530)],
    [(0.140, 0.050, 1.620), (0.265, 0.045, 1.755), (0.425, 0.040, 1.680), (0.455, 0.035, 1.550)],
    [(0.125, 0.115, 1.660), (0.235, 0.150, 1.752), (0.355, 0.200, 1.665), (0.375, 0.205, 1.530)],
    [(0.060, 0.145, 1.680), (0.120, 0.200, 1.735), (0.170, 0.262, 1.630), (0.170, 0.268, 1.480)],
    [(0.000, 0.150, 1.685), (0.000, 0.205, 1.735), (0.000, 0.275, 1.630), (0.000, 0.280, 1.430)],
]
YOKE = np.array(YOKE)
YOKE = np.concatenate([(YOKE * [-1, 1, 1])[:0:-1], YOKE])  # from the back, by his right, to the front and round


def grid(G):
    """A faceted sheet straight through the control points G[i][j], u along i and v along j."""
    G = np.array(G, float)

    def fn(u, v, fine):
        a, b = np.clip(u, 0, 1) * (G.shape[0] - 1), np.clip(v, 0, 1) * (G.shape[1] - 1)
        i, j = np.minimum(a.astype(int), G.shape[0] - 2), np.minimum(b.astype(int), G.shape[1] - 2)
        f, g = (a - i)[..., None], (b - j)[..., None]
        return (G[i, j] * (1 - f) + G[i + 1, j] * f) * (1 - g) + (G[i, j + 1] * (1 - f) + G[i + 1, j + 1] * f) * g

    return fn


def yoke_weights(p):
    side = 'L' if p.x > 0 else 'R'
    return bc.blend({'spine': 1.0}, {f'upperArm_{side}': 1.0}, 0.42 * bc.smooth(0.16, 0.36, abs(p.x)))


def paint_yoke(u, v, P, N):
    return Paint(u.shape, IRON).put(v < 0.64, IRON_LIGHT).mul(1.0 - 0.18 * sm(0.62, 0.34, v) * (v < 0.64))


M.add('yoke', grid(YOKE), len(YOKE) - 1, 3, (92, 44), paint_yoke, yoke_weights, axis=lambda P: np.array([0, 0.03, 1.50]))

for name, root, tip, r in (('spike_side', (0.390, 0.03, 1.655), (0.655, 0.050, 1.745), 0.056), ('spike_back', (0.245, 0.185, 1.685), (0.420, 0.390, 1.815), 0.054)):
    a, b = np.array(root), np.array(tip)
    fixed = yoke_weights(Vector(root))
    M.add(name, tube([a - (b - a) * 0.14, a * 0.5 + b * 0.5 + (0.012, 0.012, -0.012), b], [(r, r), (r * 0.66, r * 0.66), (0.001, 0.001)], (0, 0, 1)), 5, 2, (20, 22), horn, lambda p, w=fixed: dict(w), mirror=True, ao=0.5)

# ---- arms: thick and bare; one iron bracer


def paint_arm(u, v, P, N):
    return Paint(u.shape, HIDE)


M.add('arm', tube([(0.12, 0.008, 1.490), (0.20, 0.006, 1.505), (0.30, 0, 1.518), (0.40, 0, 1.522), (0.49, 0.002, 1.52), (0.58, 0, 1.522), (0.68, 0, 1.522), (0.770, 0, 1.522)],
                  [(0.045, 0.045), (0.088, 0.086), (0.096, 0.086), (0.080, 0.074), (0.062, 0.060), (0.082, 0.074), (0.068, 0.062), (0.032, 0.030)], (0, 0, 1)), 6,
      [0, 0.16, 0.30, 0.55, 0.69, 1.0], (34, 52), paint_arm, arm_weights, mirror=True)
M.add('bracer', tube([(0.555, 0, 1.522), (0.64, 0, 1.522), (0.735, 0, 1.522)], [(0.100, 0.092), (0.088, 0.080), (0.062, 0.058)], (0, 0, 1)), 6, 1, (30, 18),
      lambda u, v, P, N: Paint(u.shape, IRON).put(v < 0.22, IRON_LIGHT), bc.rigid('forearm_L'))


def fists(paint, k=1.30):
    """`Model.mitts`, a brute's size: `k` times larger round the grip."""
    G = np.array([0.81, 0, 1.52])
    big = lambda pts: [tuple(G + (np.array(p) - G) * (1.12 if i == 0 else k)) for i, p in enumerate(pts)]
    path = big([(0.755, 0, 1.522), (0.785, 0, 1.543), (0.815, 0, 1.549), (0.840, 0, 1.530), (0.836, 0, 1.502), (0.812, 0, 1.493)])
    M.add('mitt', tube(path, np.array([(0.027, 0.018), (0.037, 0.015), (0.041, 0.013), (0.039, 0.012), (0.034, 0.010), (0.024, 0.005)]) * k, (0, 0, 1), sup=4), 6, 5, (28, 36), paint, bc.rigid('hand_L'), mirror=True, ao=0)
    M.add('thumb', tube(big([(0.782, -0.028, 1.535), (0.798, -0.048, 1.512), (0.822, -0.042, 1.494)]), np.array([(0.013, 0.013), (0.012, 0.011), (0.004, 0.004)]) * k, (0, 1, 0.3)), 4, 2, (10, 14), paint, bc.rigid('hand_L'), mirror=True, ao=0)


fists(flat(0x757b62))

# ---- legs: bare knees, black iron shins, heavy boots


def paint_leg(u, v, P, N):
    z = P[..., 2]
    return Paint(u.shape, HIDE).put(z < 0.49, IRON).put(np.abs(z - 0.465) < 0.025, IRON_LIGHT)


M.add('leg', tube([(0.100, 0, 0.98), (0.106, 0, 0.80), (0.108, -0.004, 0.58), (0.110, -0.002, 0.500), (0.112, -0.006, 0.480), (0.112, 0.008, 0.32), (0.108, 0.004, 0.09)],
                  [(0.060, 0.060), (0.094, 0.100), (0.072, 0.076), (0.070, 0.074), (0.098, 0.106), (0.090, 0.102), (0.066, 0.074)], (0, 1, 0)), 6, [0, 0.2, 0.5, 0.64, 0.667, 1.0],
      (34, 60), paint_leg, bc.leg_weights, mirror=True)
M.add('boot', tube([(0.108, 0.090, 0.060), (0.108, 0.040, 0.066), (0.110, -0.060, 0.056), (0.112, -0.150, 0.036), (0.112, -0.205, 0.022)],
                   [(0.044, 0.058), (0.066, 0.072), (0.074, 0.062), (0.072, 0.040), (0.046, 0.020)], (0, 0, 1), sup=3), 6, 4, (24, 24), flat(LEATHER), bc.foot_weights, mirror=True)

# ---- head: a low sloping brow over deep sockets
HEAD = [  # z: half width, front, back
    (1.600, 0.055, 0.075, 0.050), (1.635, 0.080, 0.096, 0.070), (1.675, 0.090, 0.104, 0.088), (1.700, 0.088, 0.104, 0.096), (1.728, 0.090, 0.108, 0.102),
    (1.760, 0.080, 0.070, 0.102), (1.790, 0.054, 0.022, 0.084), (1.806, 0.020, -0.012, 0.050)]
HEAD_Z = np.array([1.600, 1.645, 1.672, 1.698, 1.722, 1.756, 1.790, 1.806])


def relief(ax, z, front, fine):
    return (0.022 * gauss(ax, 0.024) * gauss(z - 1.668, 0.022) - 0.020 * gauss(ax - 0.036, 0.022) * gauss(z - 1.698, 0.013)
            + 0.012 * gauss(z - 1.726, 0.012))


def paint_head(u, v, P, N):
    """Hardly painted: an ember in a dark smudge for each eye."""
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.02
    p = Paint(u.shape, HIDE)
    lid = z - 1.698 - 0.16 * (x - 0.036)
    p.put(front * gauss(x - 0.036, 0.021) * gauss(lid - 0.002, 0.010), 0x2e2022, 0.92)
    return p.put(front * gauss(x - 0.036, 0.010) * gauss(lid, 0.0052), 0xe2461c, 0.95)


M.add('head', skull(HEAD, relief, 1.600, 1.806), 12, (HEAD_Z - 1.600) / 0.206, (80, 58), paint_head, bc.rigid('head'), ao=0.15)


def jaw(u, v, fine):
    """An iron shovel of a jaw, from ear to ear, its chin thrust out."""
    t = turn(u)
    side = sm(0.5, 1.5, np.abs(t))
    top = 1.644 + 0.050 * side
    z = top + (1.555 - top) * v
    chin = np.interp(v, [0, 0.5, 1], [0.0, 0.026, -0.022]) * (1 - side)
    k = np.interp(v, [0, 0.5, 1], [1.0, 1.06, 0.72])
    sup = (np.abs(np.sin(t)) ** 3 + np.abs(np.cos(t)) ** 3) ** (-1 / 3)
    return ring(t, 0.110 * k * sup, np.where(np.cos(t) > 0, 0.128, 0.05) * k * sup + chin, 0.0, z)


M.add('jaw', jaw, 10, 2, (52, 22), lambda u, v, P, N: Paint(u.shape, STEEL).mul(1 - 0.25 * sm(0.5, 1, v)), bc.rigid('head'), ao=0.3)
M.add('tusk', tube([(0.080, -0.080, 1.612), (0.120, -0.166, 1.620), (0.148, -0.166, 1.675), (0.140, -0.140, 1.750)], [(0.024, 0.024), (0.024, 0.024), (0.016, 0.016), (0.001, 0.001)], (1, 0, 0.2)), 5, 3, (16, 26),
      horn, bc.rigid('head'), mirror=True, ao=0)
M.add('topknot', tube([(0, 0.030, 1.775), (0, 0.105, 1.795), (0, 0.210, 1.775), (0, 0.310, 1.650)], [(0.038, 0.018), (0.030, 0.026), (0.040, 0.030), (0.001, 0.001)], (0, 0, 1)), 5, 3, (18, 30),
      flat(BLACK), falling(1.40, 1.45))

result = M.finish()
