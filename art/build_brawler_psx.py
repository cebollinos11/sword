"""
Generates the Brawler Body, made as a PlayStation character (Metal Gear Solid's level of detail): a fairground strongwoman turned pit
fighter, with huge rope-wrapped forearms, ballooning Team-coloured trousers and a thick copper braid over her shoulder.

    python art/build_brawler_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('brawler_psx', ps1=True)

SKIN, SKIN_SHADE = 0xc89068, 0x8e5c42
WRAP, LEATHER, COPPER, BRASS = 0xd9cfb8, 0x5a3c2c, 0xa04a20, 0xaa853e


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- trunk: thick neck, sloping shoulders, a wedge down to the waist; a sleeveless leather top
TRUNK = profile([  # z: half width, half depth, y of the middle
    (1.06, 0.142, 0.104, 0.0), (1.16, 0.112, 0.088, 0.0), (1.26, 0.130, 0.096, 0.0), (1.38, 0.176, 0.112, 0.004), (1.47, 0.204, 0.108, 0.010),
    (1.550, 0.180, 0.084, 0.014), (1.595, 0.080, 0.062, 0.014), (1.625, 0.052, 0.052, 0.010), (1.69, 0.048, 0.048, 0.006)])
TRUNK_Z = np.array([1.06, 1.16, 1.27, 1.38, 1.47, 1.545, 1.590, 1.625, 1.69])


def trunk(u, v, fine):
    z = 1.06 + v * 0.63
    t = turn(u)
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx, ry, y0, z)
    P[..., 1] -= 0.066 * gauss(np.abs(P[..., 0]) - 0.078, 0.058) * gauss(z - 1.385, 0.062) * (np.cos(t) > 0)
    return P


def paint_trunk(u, v, P, N):
    z, t = P[..., 2], np.abs(turn(u))
    strap = (t > 0.55) & (t < 1.12) & (z < 1.605)
    band = (z > 1.586) & (z < 1.614)
    p = Paint(u.shape, SKIN).put((z < 1.455) | strap | band, LEATHER)
    return p.mul(1 - 0.32 * gauss(z - 1.305, 0.035) * sm(1.5, 0.9, t))  # the shade under her chest


M.add('trunk', trunk, 10, (TRUNK_Z - 1.06) / 0.63, (100, 74), paint_trunk, bc.trunk_weights)


# The top's back panel, in the Team colour: a broad wedge laced over the leather
def back(u, v, fine):
    z = 1.10 + v * 0.45
    rx, ry, y0 = TRUNK(z)
    t = PI + (u - 0.5) * 2 * np.interp(v, [0, 0.62, 1], [0.80, 1.05, 0.72])
    return ring(t, rx + 0.011, ry + 0.011, y0, z)


M.add('back', back, 4, [0, 0.36, 0.62, 0.82, 1.0], (56, 48), flat(TEAM), bc.trunk_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 1.3]))

# ---- balloon trousers (Team colour): a seat, and two legs far wider than hers, gathered at the shin
SEAT = profile([(0.80, 0.150, 0.110, 0.010), (0.90, 0.205, 0.150, 0.008), (1.00, 0.180, 0.134, 0.004), (1.09, 0.142, 0.106, 0.0)])


def seat(u, v, fine):
    z = 1.09 - 0.29 * v
    rx, ry, y0 = SEAT(z)
    return ring(turn(u), rx, ry, y0, z)


def paint_team(u, v, P, N):
    return Paint(u.shape, TEAM).mul(1 - 0.28 * sm(0.55, 0.28, P[..., 2]))


M.add('seat', seat, 10, 2, (60, 24), paint_team, bc.drape_weights, team=True)
M.add('trouser', tube([(0.110, 0.004, 1.00), (0.148, 0.004, 0.82), (0.172, 0.000, 0.64), (0.150, 0.006, 0.43), (0.106, 0.012, 0.31), (0.1, 0.012, 0.25)],
                      [(0.085, 0.115), (0.146, 0.150), (0.171, 0.166), (0.144, 0.144), (0.078, 0.084), (0.050, 0.056)], (0, 1, 0)), 8, [0, 0.2, 0.42, 0.64, 0.84, 1.0],
      (72, 70), paint_team, bc.leg_weights, mirror=True, team=True)

# ---- wrapped shins and flat shoes
M.add('shin', tube([(0.1, 0.014, 0.33), (0.1, 0.012, 0.22), (0.1, 0.004, 0.06)], [(0.040, 0.046), (0.046, 0.052), (0.037, 0.042)], (0, 1, 0)), 5, 2, (20, 22), flat(WRAP), bc.leg_weights, mirror=True)
M.add('shoe', tube([(0.1, 0.080, 0.050), (0.1, 0.030, 0.052), (0.1, -0.060, 0.042), (0.103, -0.135, 0.026), (0.104, -0.185, 0.020)],
                   [(0.012, 0.020), (0.042, 0.050), (0.050, 0.040), (0.052, 0.025), (0.030, 0.014)], (0, 0, 1), sup=3), 5, 4, (24, 24), flat(LEATHER), bc.foot_weights, mirror=True)


# ---- a wide brass-coloured sash, its two tails hanging before and behind
def sash(u, v, fine):
    z = 1.015 + 0.145 * v
    k = np.sin(PI * v) ** 0.5
    return ring(turn(u), 0.146 + 0.020 * k + 0.036 * (1 - v), 0.108 + 0.020 * k + 0.028 * (1 - v), 0.0, z)


def sash_weights(p):
    return bc.trunk_weights(p)


M.add('sash', sash, 10, [0, 0.35, 1.0], (60, 18), lambda u, v, P, N: Paint(u.shape, BRASS), sash_weights)


def tail(side):
    def fn(u, v, fine):
        w = 0.045 + 0.030 * v
        y = np.interp(v, [0, 0.25, 0.6, 1.0], [0.150, 0.180, 0.196, 0.190])
        x = (u - 0.5) * 2 * w + side * 0.0
        return xyz(x, side * (y - 0.020 * np.abs(2 * u - 1)), 1.07 - 0.44 * v - 0.06 * v * np.where(side < 0, u, 1 - u))
    return fn


for name, side in (('tail front', -1), ('tail back', 1)):
    M.add(name, tail(side), 2, 4, (24, 44), lambda u, v, P, N: Paint(u.shape, BRASS).mul(1 - 0.25 * v), bc.drape_weights, closed=False, axis=lambda P: np.array([0, 0, 0.8]))


# ---- arms: bare and muscular, then rope wraps swelling into gorilla forearms, and fists like blocks
def paint_arm(u, v, P, N):
    return Paint(u.shape, SKIN).put(P[..., 0] > 0.485, WRAP)


ARM = tube([(0.10, 0.006, 1.500), (0.20, 0.004, 1.512), (0.32, 0, 1.52), (0.46, 0, 1.52), (0.50, 0, 1.52), (0.595, 0, 1.52), (0.71, 0, 1.52), (0.785, 0, 1.52)],
           [(0.060, 0.056), (0.082, 0.084), (0.066, 0.066), (0.046, 0.046), (0.070, 0.070), (0.108, 0.102), (0.074, 0.064), (0.040, 0.038)], (0, 0, 1))
M.add('arm', ARM, 6, [0, 0.143, 0.30, 0.515, 0.575, 0.714, 0.875, 1.0], (40, 70), paint_arm, arm_weights, mirror=True)
FIST = [(0.750, 0, 1.525), (0.780, 0, 1.560), (0.822, 0, 1.568), (0.864, 0, 1.538), (0.858, 0, 1.488), (0.814, 0, 1.478)]
M.add('fist', tube(FIST, [(0.040, 0.048), (0.034, 0.062), (0.030, 0.066), (0.029, 0.064), (0.026, 0.060), (0.012, 0.050)], (0, 1, 0), sup=5), 6, 5, (28, 40), flat(WRAP), bc.rigid('hand_L'), mirror=True, ao=0)
M.add('thumb', tube([(0.772, -0.040, 1.535), (0.796, -0.068, 1.508), (0.832, -0.058, 1.486)], [(0.018, 0.018), (0.018, 0.016), (0.006, 0.006)], (0, 1, 0.3)), 4, 2, (10, 14), flat(SKIN), bc.rigid('hand_L'), mirror=True, ao=0)

# ---- head: a square jaw and a broken nose
HEAD = [  # z: half width, front, back
    (1.600, 0.033, 0.072, 0.030), (1.624, 0.055, 0.080, 0.052), (1.655, 0.066, 0.083, 0.072), (1.695, 0.070, 0.084, 0.088), (1.735, 0.071, 0.087, 0.094),
    (1.775, 0.064, 0.074, 0.084), (1.805, 0.030, 0.035, 0.040)]
HEAD_Z = np.array([1.598, 1.618, 1.646, 1.668, 1.685, 1.712, 1.735, 1.775, 1.805])


def relief(ax, z, front, fine):
    return (0.013 * gauss(ax, 0.013) * sm(1.738, 1.690, z) * sm(1.662, 1.680, z) - 0.009 * gauss(ax - 0.031, 0.017) * gauss(z - 1.710, 0.014)
            + 0.005 * gauss(z - 1.737, 0.012) * (ax < 0.055) + 0.007 * gauss(ax, 0.026) * gauss(z - 1.616, 0.014))


SKULL = skull(HEAD, relief, 1.598, 1.805)


def head(u, v, fine):
    """The nose knocked to her right below its bridge."""
    P = SKULL(u, v, fine)
    P[..., 0] -= 0.007 * gauss(P[..., 0], 0.022) * gauss(P[..., 2] - 1.690, 0.014) * (P[..., 1] < -0.05)
    return P


def paint_head(u, v, P, N):
    """Hardly painted at all: a smudge round each eye, faint level brows and a firm mouth."""
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    lid = z - 1.7085
    p.put(front * gauss(x - 0.032, 0.019) * gauss(lid - 0.002 - 0.12 * (x - 0.032), 0.0095), 0x33201e, 0.9)
    p.put(front * gauss(x - 0.031, 0.006) * gauss(lid, 0.0038), 0x9db08c, 0.75)
    p.put(front * gauss(z - 1.7335 - 0.12 * (x - 0.03), 0.0036) * sm(0.010, 0.018, x) * sm(0.056, 0.046, x), 0x74361c, 0.7)
    return p.put(front * gauss(x, 0.017) * gauss(z - 1.6490, 0.0060), 0x86352e, 0.85)


M.add('head', head, 12, (HEAD_Z - 1.598) / 0.207, (84, 66), paint_head, bc.rigid('head'), ao=0.08)

# ---- copper hair swept hard back into a high knot, and the braid that falls from it over her left shoulder
HAIR_RINGS = profile([(1.62, 0.062, 0.060, 0.030), (1.68, 0.078, 0.092, 0.014), (1.745, 0.079, 0.099, 0.008)])


def hair_shell(u, v, fine):
    t = turn(u)
    a = np.abs(t)
    low = 1.776 - 0.10 * sm(0.55, 1.45, a) - 0.05 * sm(1.7, 2.5, a)
    phi = np.clip(v / 0.6, 0, 1) * PI / 2
    z = np.where(v < 0.6, 1.745 + 0.074 * np.cos(phi), 1.745 + (v - 0.6) / 0.4 * (1.62 - 1.745))
    z = np.maximum(z, low)
    rx, ry, y0 = HAIR_RINGS(z)
    dome = np.sqrt(np.clip(1 - (np.maximum(z - 1.745, 0) / 0.074) ** 2, 0, 1))
    return ring(t, rx * dome, ry * dome, y0, z)


M.add('hair', hair_shell, 10, [0, 0.25, 0.45, 0.6, 0.8, 1.0], (56, 40), flat(COPPER), bc.rigid('head'), axis=lambda P: np.array([0, 0.02, 1.66]))
BRAID = [(0.0, 0.060, 1.775), (0.0, 0.128, 1.778), (0.050, 0.145, 1.690), (0.112, 0.090, 1.620), (0.128, -0.020, 1.610), (0.120, -0.125, 1.530), (0.108, -0.190, 1.410), (0.098, -0.180, 1.290), (0.094, -0.165, 1.180)]
FAT = [0.034, 0.056, 0.032, 0.054, 0.034, 0.058, 0.034, 0.055, 0.030, 0.046, 0.022, 0.001]  # fat and thin by turns: a plait's lumps


def braid(u, v, fine):
    k = np.interp(v, np.linspace(0, 1, 12), FAT)
    P, C = BRAID_LINE(u, v, fine), BRAID_LINE(u, v, fine) * 0.5 + BRAID_LINE((u + 0.5) % 1, v, fine) * 0.5
    return C + (P - C) * k[..., None]


BRAID_LINE = tube(BRAID, [(1, 0.85)] * 9, (1, 0, 0.2))
M.add('braid', braid, 5, 11, (28, 80), flat(COPPER), falling(1.52, 1.68))
M.add('ear', tube([(0.067, 0.000, 1.672), (0.077, 0.010, 1.693), (0.071, 0.018, 1.714)], [(0.008, 0.007), (0.015, 0.007), (0.012, 0.004)], (0, 1, 0)), 3, 2, (10, 12), flat(SKIN), bc.rigid('head'), mirror=True)

result = M.finish()
