"""
Generates the Monk Body, made as a PlayStation character: a faceless wandering komuso under a great straw basket hat, one arm bare and
the other in a wide sleeve, a Team-coloured robe wrapped over an ochre one, and a string of giant prayer beads.

    python art/build_monk_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('monk_psx', ps1=True)

STRAW, STRAW_DARK, OCHRE, SKIN, SKIN_SHADE, LINEN, SLOT, WOOD, ROPE, SANDAL = 0xc09a58, 0x8a6436, 0xa8702c, 0xb98562, 0x8a5c44, 0x7c7264, 0x17120f, 0x6e4024, 0x2a1a14, 0x6a4c2c


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def right(fn):
    """A piece authored on the left, on his right side only."""
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1, 1, 1])


def right_weights(weights):
    def out(p):
        q = p.copy()
        q.x = -q.x
        return {n[:-2] + '_R' if n.endswith('_L') else n: w for n, w in weights(q).items()}
    return out


# ---- trunk: bare on his right, the under-robe's edge showing along the wrap
TRUNK_ROWS = [  # z: half width, half depth, y of the middle
    (1.00, 0.138, 0.100, 0.0), (1.14, 0.142, 0.100, 0.0), (1.28, 0.160, 0.112, 0.0), (1.40, 0.182, 0.122, 0.0), (1.48, 0.178, 0.104, 0.006),
    (1.535, 0.140, 0.074, 0.010), (1.570, 0.066, 0.056, 0.010), (1.64, 0.052, 0.050, 0.004)]
TRUNK = profile(TRUNK_ROWS)
TRUNK_Z = np.array([1.12, 1.26, 1.40, 1.48, 1.535, 1.570, 1.64])


def wrap_top(t):
    """The upper edge of the wrapped robe round the body: up by the neck on his left, under the armpit on his right."""
    return 1.265 + 0.300 * sm(-0.95, 0.55, np.sin(t))


def trunk(u, v, fine):
    z = 1.12 + v * 0.52
    t = turn(u)
    rx, ry, y0 = TRUNK(z)
    k = 0.020 * sm(0.1, 0.5, np.sin(t)) * sm(1.62, 1.57, z)  # well inside the robe on his left
    return ring(t, rx - k, ry - k, y0, z)


def paint_trunk(u, v, P, N):
    p = Paint(u.shape, SKIN)
    p.put((P[..., 1] < 0) * gauss(P[..., 2] - 1.395 + 0.25 * np.abs(P[..., 0] + 0.09), 0.014), SKIN_SHADE, 0.45)  # under the breast
    return p.put(P[..., 2] < wrap_top(turn(u)) + 0.040, OCHRE)


M.add('trunk', trunk, 12, (TRUNK_Z - 1.12) / 0.52, (64, 44), paint_trunk, bc.trunk_weights)

# ---- the robe (Team colour), wrapped over his left shoulder, its hem rising to his right
ROBE = profile([(0.20, 0.345, 0.325, 0.040), (0.45, 0.275, 0.255, 0.022), (0.80, 0.205, 0.172, 0.006), (1.00, 0.164, 0.126, 0.0), (1.05, 0.154, 0.116, 0.0),
                (1.14, 0.172, 0.128, 0.0)] + [(z, a + 0.020, b + 0.020, y) for z, a, b, y in TRUNK_ROWS[2:6]] + [(1.575, 0.084, 0.070, 0.010)])
ROBE_V = np.array([0, 0.12, 0.26, 0.40, 0.46, 0.64, 0.82, 1.0])


def robe(u, v, fine):
    t = turn(u)
    top, hem = wrap_top(t), 0.57 - 0.20 * np.sin(t - 0.35)
    z = np.where(v < 0.40, top + (1.05 - top) * v / 0.40, 1.05 + (hem - 1.05) * (v - 0.40) / 0.60)
    return ring(t, *ROBE(z), z)


def paint_robe(u, v, P, N):
    return Paint(u.shape, 0xd2d2d2).mul(1 - 0.22 * sm(0.50, 1.0, v)).mul(0.95 + 0.07 * np.cos(5 * turn(u) + 0.6))


M.add('robe', robe, 12, ROBE_V, (104, 90), paint_robe, robe_weights, team=True)


def under(u, v, fine):
    t = turn(u)
    z = 0.86 - v * 0.52
    rx, ry, y0 = ROBE(z)
    return ring(t, rx - 0.018 - 0.012 * v, ry - 0.018 - 0.012 * v, y0, z)


M.add('under', under, 12, 3, (72, 30), lambda u, v, P, N: Paint(u.shape, OCHRE).mul(1.05 - 0.25 * v), robe_weights)

# ---- the wide sleeve on his left (Team colour)
SLEEVE = profile([(0.0, 0.085, 0.025, 0.070, 0.055), (0.22, 0.190, 0.064, 0.085, 0.076), (0.55, 0.400, 0.060, 0.130, 0.084), (1.0, 0.680, 0.058, 0.270, 0.110)])


def sleeve(u, v, fine):
    x, up, down, deep = SLEEVE(v)
    a = turn(u)
    c = np.cos(a)
    return xyz(x, deep * np.sin(a) * (1 - 0.25 * (c < 0) * c * c), 1.52 + np.where(c > 0, up, down) * c)


def sleeve_lining(u, v, fine):
    P = sleeve(u, np.ones_like(v), fine)
    k = v[..., None]
    return P * (1 - k) + (np.array([0.58, 0, 1.52]) + (P - np.array([0.68, 0, 1.52])) * 0.25) * k


M.add('sleeve', sleeve, 8, [0, 0.22, 0.55, 1.0], (60, 56), lambda u, v, P, N: Paint(u.shape, 0xd2d2d2).mul(1 - 0.15 * sm(0.3, 1.0, v)), arm_weights, team=True)
M.add('cuff', sleeve_lining, 8, 1, (16, 8), flat(0x4c4c4c), arm_weights, team=True, axis=lambda P: np.array([0.4, 0, 1.45]))

# ---- arms: his right bare and sinewy, of his left only the forearm
ARM = tube([(0.09, 0.004, 1.480), (0.17, 0, 1.512), (0.25, 0, 1.525), (0.38, 0, 1.52), (0.50, 0, 1.52), (0.59, 0, 1.52), (0.775, 0, 1.522)],
           [(0.060, 0.070), (0.072, 0.074), (0.066, 0.064), (0.052, 0.052), (0.037, 0.038), (0.049, 0.044), (0.027, 0.023)], (0, 0, 1))
M.add('arm', right(ARM), 6, [0, 0.17, 0.33, 0.50, 0.67, 0.81, 1.0], (30, 54), flat(SKIN), right_weights(arm_weights))
M.add('forearm', lambda u, v, fine: ARM(u, 0.70 + 0.30 * v, fine), 6, 2, (20, 20), flat(SKIN), arm_weights)
M.mitts(flat(SKIN))

# ---- shins with linen wraps, straw sandals


def paint_leg(u, v, P, N):
    return Paint(u.shape, SKIN).put((P[..., 2] < 0.30) * (P[..., 2] > 0.115), LINEN)


M.add('leg', tube([(0.1, 0.000, 0.52), (0.1, 0.012, 0.36), (0.1, 0.008, 0.20), (0.1, 0.004, 0.07)], [(0.052, 0.054), (0.056, 0.062), (0.046, 0.050), (0.036, 0.040)], (0, 1, 0)),
      6, 3, (28, 40), paint_leg, bc.leg_weights, mirror=True)
M.add('foot', tube([(0.1, 0.070, 0.048), (0.1, 0.030, 0.050), (0.102, -0.060, 0.042), (0.106, -0.140, 0.028), (0.108, -0.195, 0.020)],
                   [(0.026, 0.040), (0.040, 0.050), (0.046, 0.042), (0.050, 0.027), (0.030, 0.012)], (0, 0, 1), sup=3), 6, 4, (28, 26),
      lambda u, v, P, N: Paint(u.shape, SKIN).put((P[..., 2] < 0.030) | (np.abs(P[..., 1] + 0.080) < 0.024), SANDAL), bc.foot_weights, mirror=True)

# ---- the basket: a beehive of straw down to the shoulders, one dark slot to look through
BASKET = profile([(0.0, 1.838, 0.001), (0.16, 1.832, 0.085), (0.32, 1.794, 0.150), (0.60, 1.680, 0.200), (1.0, 1.505, 0.238)])


def basket(u, v, fine):
    z, r = BASKET(v)
    return ring(turn(u), r, r * 0.98, 0.004, z)


def paint_basket(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    p = Paint(u.shape, STRAW).put((z < 1.600) | (z > 1.765), STRAW_DARK)
    return p.put((P[..., 1] < 0) * (np.abs(z - 1.722) < 0.019) * (x < 0.088), SLOT)


def basket_inside(u, v, fine):
    r = 0.238 + (0.050 - 0.238) * v
    return ring(turn(u), r, r * 0.98, 0.004, 1.505 + 0.09 * v)


M.add('basket', basket, 10, [0, 0.16, 0.32, 0.60, 1.0], (100, 60), paint_basket, bc.rigid('head'), ao=0.35)
M.add('basket_inside', basket_inside, 10, 1, (16, 8), flat(SLOT), bc.rigid('head'), axis=lambda P: np.array([0, 0, 1.75]))

# ---- giant prayer beads: one string from his left shoulder to his right hip, front and back
N_BEADS = 9
LOOP = CubicSpline(np.linspace(0, 1, 9), np.array([
    (0.125, 0.010, 1.590), (0.085, -0.150, 1.470), (0.000, -0.190, 1.330), (-0.105, -0.175, 1.190), (-0.215, 0.000, 1.080),
    (-0.105, 0.175, 1.190), (0.000, 0.185, 1.330), (0.085, 0.150, 1.470), (0.125, 0.010, 1.590)]), bc_type='periodic')
BEAD = [0.0, 0.28, 0.72]  # along one bead: the string, and the two shoulders of a faceted barrel


def beads(u, v, fine):
    c, a = LOOP(v), LOOP(v, 1)
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    out = c - np.array([-0.04, 0, 1.33])
    out = out - a * (out * a).sum(-1, keepdims=True)
    out = out / np.linalg.norm(out, axis=-1, keepdims=True)
    side = np.cross(out, a)
    r = np.interp((v * N_BEADS) % 1.0, BEAD + [1.0], [0.012, 0.058, 0.058, 0.012])
    return c + (out * np.cos(2 * PI * u)[..., None] + side * np.sin(2 * PI * u)[..., None]) * r[..., None]


def paint_beads(u, v, P, N):
    k = np.abs(2 * ((v * N_BEADS) % 1.0) - 1)  # 0 in the middle of a bead, 1 at the string
    return Paint(u.shape, WOOD).put(sm(0.45, 0.85, k), ROPE)


M.add('beads', beads, 5, [(i + b) / N_BEADS for i in range(N_BEADS) for b in BEAD] + [1.0], (20, 130), paint_beads, bc.rigid('spine'),
      axis=lambda P: LOOP(np.linspace(0, 1, 41))[:, None], ao=0.4)

# ---- the rope belt and its hanging ends


def belt(u, v, fine):
    z = 1.075 - 0.05 * v
    return ring(turn(u), 0.158 + 0.022 * np.sin(PI * v), 0.120 + 0.022 * np.sin(PI * v), 0, z)


M.add('belt', belt, 12, 2, (50, 8), flat(ROPE), bc.trunk_weights)
M.add('rope', tube([(0.060, -0.135, 1.055), (0.072, -0.170, 0.90), (0.082, -0.205, 0.72)], [(0.022, 0.018), (0.016, 0.014), (0.030, 0.022)], (0, 1, 0)), 4, 2, (12, 24), flat(ROPE), bc.drape_weights)

result = M.finish()
