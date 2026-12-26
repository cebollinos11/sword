"""
Generates the Vampiress Body, made as a PlayStation character (Metal Gear Solid's level of detail): a pale countess with long black
hair, bare shoulders, long gloves, a bat-wing collar and a Team-coloured gown slit up her left leg.

    python art/build_vampiress.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('vampiress', ps1=True)

SKIN, SKIN_SHADE = 0xd9c3b6, 0xa07f80
BLACK, BLACK_LIT = 0x2b2630, 0x514a5c
GARNET, SILVER, HAIR = 0x6e1624, 0xa9a5a4, 0x231f29


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour).mul(1 + 0.05 * noise(P, 30))


# ---- trunk: neck, bare shoulders and the bodice, in one skin
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.94, 0.080, 0.050, 0.0), (1.04, 0.135, 0.092, 0.0), (1.10, 0.126, 0.090, 0.0), (1.19, 0.100, 0.080, 0.0), (1.28, 0.112, 0.086, 0.0),
    (1.40, 0.140, 0.100, 0.0), (1.48, 0.150, 0.082, 0.004), (1.535, 0.125, 0.062, 0.008), (1.565, 0.050, 0.046, 0.008), (1.66, 0.042, 0.044, 0.004)])
TRUNK_Z = np.array([0.94, 1.04, 1.19, 1.31, 1.40, 1.48, 1.535, 1.565, 1.66])


def trunk(u, v, fine):
    z = 0.94 + v * 0.72
    t = turn(u)
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx, ry, y0, z)
    P[..., 1] -= 0.030 * gauss(np.abs(P[..., 0]) - 0.060, 0.050) * gauss(z - 1.390, 0.060) * (np.cos(t) > 0)
    return P


def neckline(P):
    """The bodice's upper edge: a sweetheart front, straight across the back."""
    x = np.abs(P[..., 0])
    return np.where(P[..., 1] < 0, 1.425 + 0.022 * np.sin(np.clip(x / 0.13, 0, 1) * PI) - 0.02 * gauss(x, 0.02), 1.41)


def paint_trunk(u, v, P, N):
    z, x = P[..., 2], np.abs(P[..., 0])
    front = P[..., 1] < 0
    p = Paint(u.shape, SKIN)
    p.put(sm(1.62, 1.56, z) * sm(1.545, 1.565, z), SKIN_SHADE, 0.35)
    p.put(front * gauss(z - 1.535 - 0.10 * x, 0.007) * (x > 0.02), SKIN_SHADE, 0.45)  # collarbones
    top = neckline(P)
    p.put(z < top, BLACK)
    p.put((z < top) & (z > top - 0.016), GARNET)
    p.put((z < top - 0.016) & (np.abs(x - 0.055 - 0.10 * np.abs(z - 1.19)) < 0.006), BLACK_LIT)  # seams
    p.put(front & (x < 0.010) & (z < top - 0.016), GARNET)
    p.put(np.abs(z - 1.600) < 0.010, BLACK)  # a choker, with a stone
    return p.put(front & (x < 0.011) & (np.abs(z - 1.595) < 0.014), 0xb02030)


M.add('trunk', trunk, 10, (TRUNK_Z - 0.94) / 0.72, (76, 70), paint_trunk, bc.trunk_weights)

# ---- the gown (Team colour): slit on her left, its hem cut like a bat's wing
GOWN = profile([(0.05, 0.300, 0.290, 0.030), (0.45, 0.235, 0.205, 0.015), (0.85, 0.182, 0.142, 0.004), (1.02, 0.168, 0.124, 0.0), (1.12, 0.136, 0.102, 0.0)])
SLIT = 0.60


def gown(u, v, fine):
    z = 1.12 - v * 1.05
    gap = 0.50 * sm(0.96, 0.25, z)
    t = SLIT + gap + u * (2 * PI - 2 * gap)
    rx, ry, y0 = GOWN(z)
    fold = 0.018 * sm(1.0, 0.3, z) * np.cos(6 * 2 * PI * u)
    hem = 0.10 * sm(0.30, 0.07, z) * (0.5 - 0.5 * np.cos(6 * 2 * PI * u))
    return ring(t, rx + fold, ry + fold, y0, z + hem)


def paint_gown(u, v, P, N):
    p = Paint(u.shape, TEAM)
    p.mul(0.86 + 0.20 * np.cos(6 * 2 * PI * u))
    p.mul(1 - 0.30 * sm(0.55, 1.0, v))
    p.put((v > 0.93) | (((u < 0.018) | (u > 0.982)) & (v > 0.17)), TEAM_DARK)
    return p.put(v < 0.035, TEAM_DARK)


M.add('gown', gown, 12, [0, 0.10, 0.30, 0.60, 0.82, 1.0], (104, 84), paint_gown, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.6]))

# ---- legs: bare thigh, black boots over the knee


def paint_leg(u, v, P, N):
    z = P[..., 2]
    p = Paint(u.shape, SKIN)
    p.put(sm(0.3, -0.8, N[..., 0]), SKIN_SHADE, 0.35)
    p.put(z < 0.60 + 0.02 * (P[..., 1] < 0), BLACK)
    p.put((z < 0.60) & (N[..., 1] < -0.75), BLACK_LIT, 0.7)
    return p.put((z < 0.62) & (z > 0.595), SILVER)


M.add('leg', tube([(0.092, 0, 1.00), (0.098, 0, 0.80), (0.1, -0.004, 0.60), (0.1, 0.002, 0.50), (0.1, 0.014, 0.34), (0.1, 0.004, 0.08)],
                  [(0.035, 0.035), (0.066, 0.072), (0.050, 0.052), (0.045, 0.048), (0.046, 0.052), (0.031, 0.036)], (0, 1, 0)), 6, 5, (28, 64), paint_leg, bc.leg_weights, mirror=True)
M.add('boot', tube([(0.1, 0.062, 0.050), (0.1, 0.030, 0.052), (0.1, -0.050, 0.044), (0.1, -0.120, 0.020), (0.1, -0.180, 0.012)],
                   [(0.020, 0.040), (0.031, 0.050), (0.036, 0.040), (0.035, 0.018), (0.008, 0.008)], (0, 0, 1), sup=3), 6, 4, (24, 24), flat(BLACK), bc.foot_weights, mirror=True)

# ---- arms: bare to the middle of the upper arm, then long gloves


def paint_arm(u, v, P, N):
    x = P[..., 0]
    p = Paint(u.shape, SKIN)
    p.put(sm(0.2, -0.9, N[..., 2]), SKIN_SHADE, 0.4)
    p.put(x > 0.385, BLACK)
    p.put((x > 0.40) & (N[..., 2] > 0.5), BLACK_LIT, 0.6)
    return p.put((x > 0.375) & (x < 0.395), SILVER)


M.add('arm', tube([(0.10, 0.004, 1.500), (0.18, 0, 1.512), (0.30, 0, 1.52), (0.50, 0, 1.52), (0.58, 0, 1.52), (0.775, 0, 1.522)],
                  [(0.040, 0.044), (0.048, 0.046), (0.042, 0.040), (0.033, 0.033), (0.037, 0.035), (0.023, 0.021)], (0, 0, 1)), 6, [0, 0.12, 0.38, 0.62, 0.76, 1.0],
      (30, 58), paint_arm, arm_weights, mirror=True)
M.mitts(lambda u, v, P, N: Paint(u.shape, BLACK).put(N[..., 2] > 0.4, BLACK_LIT, 0.6).put((np.abs(np.mod(P[..., 1] + 0.01, 0.02) - 0.01) < 0.002) & (P[..., 0] > 0.80), 0x17141a))

# ---- head
HEAD = [  # z: half width, front, back
    (1.600, 0.018, 0.076, 0.030), (1.625, 0.040, 0.083, 0.050), (1.655, 0.057, 0.082, 0.070), (1.695, 0.067, 0.083, 0.088), (1.735, 0.069, 0.086, 0.094),
    (1.775, 0.063, 0.074, 0.084), (1.805, 0.030, 0.035, 0.040)]
HEAD_Z = np.array([1.600, 1.622, 1.648, 1.668, 1.685, 1.712, 1.735, 1.775, 1.805])


def relief(ax, z, front, fine):
    return (0.020 * gauss(ax, 0.011) * sm(1.735, 1.685, z) * sm(1.660, 1.680, z) - 0.008 * gauss(ax - 0.030, 0.016) * gauss(z - 1.712, 0.014)
            + 0.005 * gauss(ax, 0.018) * gauss(z - 1.650, 0.010))


def paint_head(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    p.put(sm(0.040, 0.066, x) * sm(1.71, 1.66, z), SKIN_SHADE, 0.55)  # hollow cheeks
    p.put(front * gauss(x, 0.012) * gauss(z - 1.668, 0.005), SKIN_SHADE, 0.6)
    p.put(front * gauss(x - 0.031, 0.021) * gauss(z - 1.717, 0.013), 0x6a4656, 0.75)  # shadowed lids
    ex, ez = (x - 0.031) / 0.0165, (z - 1.7085 - 0.10 * (x - 0.031)) / 0.0068
    eye = front & (np.abs(ex) < 1) & (np.abs(ez) < 1 - 0.7 * ex ** 2)
    p.put(eye, 0xd8d0cc)
    p.put(eye & (np.abs(x - 0.0305) < 0.0062), 0xc0202a)
    p.put(front & (np.abs(ex) < 1.25) & (np.abs(ez - 1.15 + 0.5 * np.minimum(ex, 0) ** 2) < 0.42), 0x1a141c)  # lashes
    p.put(front & (np.abs(z - 1.7405 - 0.004 * np.sin((x - 0.012) / 0.040 * PI)) < 0.0030) & (x > 0.013) & (x < 0.054), 0x2a2029)
    mouth = front & (x < 0.020)
    p.put(mouth & (np.abs(z - 1.6485) < 0.0085 * (1 - (x / 0.022) ** 2) + 0.0012), 0x861a2c)
    p.put(mouth & (np.abs(z - 1.6485) < 0.0016), 0x3a0c18)
    return p.put(sm(1.618, 1.603, z), SKIN_SHADE, 0.6)


M.add('head', skull(HEAD, relief, 1.600, 1.805), 12, (HEAD_Z - 1.600) / 0.205, (84, 66), paint_head, bc.rigid('head'), ao=0.25)
M.add('ear', tube([(0.062, 0.004, 1.695), (0.082, 0.018, 1.715), (0.106, 0.040, 1.760)], [(0.016, 0.008), (0.017, 0.006), (0.001, 0.001)], (1, -0.6, 0)), 4, 2, (10, 14), flat(SKIN), bc.rigid('head'), mirror=True)

# ---- long black hair, from the crown down the back, with a silver streak
HAIR_RINGS = profile([  # z: half width, half depth, y of the middle
    (1.26, 0.085, 0.030, 0.105), (1.40, 0.115, 0.048, 0.085), (1.50, 0.112, 0.066, 0.066), (1.60, 0.092, 0.080, 0.040), (1.68, 0.085, 0.092, 0.020), (1.745, 0.083, 0.099, 0.010)])


def hair_shell(u, v, fine):
    t = turn(u)
    a = np.abs(t)
    low = 1.782 - 0.022 * gauss(t, 0.25) - 0.022 * sm(0.45, 0.95, a) - (0.44 + 0.02 * np.cos(4 * t)) * sm(0.95, 1.45, a)
    phi = np.clip(v / 0.45, 0, 1) * PI / 2
    z = np.where(v < 0.45, 1.745 + 0.088 * np.cos(phi), 1.745 + (v - 0.45) / 0.55 * (1.26 - 1.745))
    z = np.maximum(z, low)
    rx, ry, y0 = HAIR_RINGS(z)
    dome = np.sqrt(np.clip(1 - (np.maximum(z - 1.745, 0) / 0.088) ** 2, 0, 1))
    return ring(t, rx * dome, ry * dome, y0, z)


def paint_hair(u, v, P, N):
    p = Paint(u.shape, HAIR)
    p.put(sm(0.2, 0.9, np.cos(u * 2 * PI * 12)), 0x3f3849, 0.7)
    p.put(gauss(v - 0.36, 0.05), 0x5b5368, 0.55)
    return p.put(np.abs(u - 0.57) < 0.022, SILVER)


M.add('hair', hair_shell, 12, [0, 0.20, 0.34, 0.45, 0.62, 0.80, 1.0], (72, 60), paint_hair, falling(1.44, 1.62), axis=lambda P: np.array([0, 0.02, 1.62]))

# ---- the collar: two bat wings standing off her shoulders
BASE = np.array([(0.000, 0.088, 1.46), (0.070, 0.086, 1.48), (0.120, 0.074, 1.50), (0.155, 0.050, 1.51), (0.165, 0.020, 1.50)])
RIM = np.array([(0.000, 0.150, 1.62), (0.130, 0.170, 1.79), (0.195, 0.150, 1.70), (0.330, 0.110, 1.835), (0.290, 0.030, 1.62)])


def wing(u, v, fine):
    k = np.linspace(0, 1, len(BASE))
    lerp = lambda A: np.stack([np.interp(u, k, A[:, i]) for i in range(3)], -1)
    return lerp(BASE) * (1 - v)[..., None] + lerp(RIM) * v[..., None]


def paint_wing(u, v, P, N):
    p = Paint(u.shape, GARNET).mul(0.65 + 0.5 * v)
    p.put((np.abs(np.mod(u * 4 + 0.5, 1) - 0.5) < 0.10) | (v > 0.93), BLACK)
    return p


M.add('collar', wing, 4, 2, (44, 28), paint_wing, lambda p: {'spine': 1.0}, closed=False, mirror=True, axis=lambda P: np.array([0, -0.4, 1.6]))

result = M.finish()
