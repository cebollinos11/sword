"""
Generates the Prince Body, made as a PlayStation character (Metal Gear Solid's level of detail): a spoiled young king, sulking on a
millstone ruff as wide as his shoulders, under a crown too big for him; a Team-coloured doublet, puffed sleeves, pumpkin breeches
and short cape over legs like sticks.

    python art/build_prince_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('prince_psx', ps1=True)

SKIN, HAIR = 0xecd8cb, 0xdcbf78
IVORY, LINEN = 0xd9caa8, 0xf0e9d8
GOLD, SLIPPER = 0xf0ae34, 0xa87f42


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def tipped(fn, pivot, back=0.0, side=0.0):
    """`fn` leaning `back` (the chin up) and to his left `side` about `pivot`, radians."""
    cb, sb, cs, ss = math.cos(back), math.sin(back), math.cos(side), math.sin(side)
    R = np.array([[1, 0, 0], [0, cb, sb], [0, -sb, cb]]) @ np.array([[cs, 0, ss], [0, 1, 0], [-ss, 0, cs]])
    return lambda u, v, fine: (fn(u, v, fine) - pivot) @ R.T + pivot


NAPE, CHIN_UP = np.array([0, 0.010, 1.680]), 0.13

# ---- the doublet (Team colour): narrow shoulders, a small soft belly
TRUNK = profile([  # z: half width, half depth, y of the middle
    (1.02, 0.128, 0.098, 0.0), (1.12, 0.122, 0.100, -0.006), (1.26, 0.122, 0.102, -0.008), (1.40, 0.142, 0.100, 0.0), (1.50, 0.150, 0.080, 0.004), (1.57, 0.070, 0.056, 0.008), (1.60, 0.046, 0.046, 0.008)])
TRUNK_Z = np.array([1.02, 1.12, 1.26, 1.40, 1.50, 1.57])


def trunk(u, v, fine):
    z = 1.02 + v * 0.55
    return ring(turn(u), *TRUNK(z), z)


def paint_trunk(u, v, P, N):
    return Paint(u.shape, TEAM).mul(0.92 + 0.12 * sm(1.1, 1.45, P[..., 2]))


M.add('doublet', trunk, 8, (TRUNK_Z - 1.02) / 0.55, (60, 44), paint_trunk, bc.trunk_weights, team=True)

BELT = profile([(0.0, 0.124, 0.096, 0.0), (0.5, 0.158, 0.132, 0.0), (1.0, 0.118, 0.092, 0.0)])
M.add('belt', lambda u, v, fine: ring(turn(u), *BELT(v), 1.040 + 0.080 * v), 10, 2, (52, 10), flat(GOLD), bc.rigid('hips'))

# ---- pumpkin breeches (Team colour), ending above the knee
BREECH = profile([(0.0, 0.052, 0.060), (0.22, 0.142, 0.148), (0.55, 0.172, 0.176), (0.84, 0.138, 0.142), (1.0, 0.030, 0.032)])  # v: half width, half depth


def breech(u, v, fine):
    a = u * 2 * PI
    rx, ry = BREECH(v)
    k = 1 + 0.045 * np.cos(5 * a) * np.sin(PI * v)
    return xyz(0.082 + 0.044 * np.sin(PI * v) + rx * k * np.sin(a), 0.002 - ry * k * np.cos(a), 1.080 - 0.450 * v)


def breech_weights(p):
    return bc.blend({'thigh_L': 1.0}, {'hips': 1.0}, bc.smooth(0.88, 1.04, p.z) * 0.9)


def paint_breech(u, v, P, N):
    return Paint(u.shape, TEAM_LIGHT).mul(0.86 + 0.08 * np.cos(5 * 2 * PI * u)).mul(1 - 0.30 * sm(0.62, 1.0, v))


M.add('breech', breech, 10, [0, 0.22, 0.55, 0.84, 1.0], (80, 50), paint_breech, breech_weights, mirror=True, team=True)

# ---- legs like sticks in cream hose, and pointed slippers
M.add('leg', tube([(0.1, -0.004, 0.76), (0.1, 0.0, 0.54), (0.1, 0.016, 0.38), (0.1, 0.004, 0.07)],
                  [(0.048, 0.050), (0.037, 0.040), (0.039, 0.045), (0.022, 0.025)], (0, 1, 0)), 5, 3, (24, 44), flat(IVORY), bc.leg_weights, mirror=True)
M.add('slipper', tube([(0.1, 0.070, 0.044), (0.1, 0.062, 0.046), (0.1, 0.030, 0.046), (0.1, -0.055, 0.036), (0.1, -0.135, 0.020), (0.1, -0.230, 0.030)],
                      [(0.001, 0.001), (0.022, 0.030), (0.031, 0.040), (0.038, 0.034), (0.034, 0.017), (0.001, 0.001)], (0, 0, 1), sup=3), 6, [0, 0.10, 0.4, 0.6, 0.8, 1.0], (24, 24), flat(SLIPPER), bc.foot_weights, mirror=True)

# ---- arms: a puffed upper sleeve (Team colour), a thin cream one below it
M.add('puff', tube([(0.105, 0.004, 1.490), (0.19, 0, 1.512), (0.30, 0, 1.518), (0.41, 0, 1.52), (0.455, 0, 1.52)],
                   [(0.050, 0.050), (0.088, 0.084), (0.096, 0.094), (0.078, 0.076), (0.018, 0.018)], (0, 0, 1)), 7, 4, (56, 40),
      lambda u, v, P, N: Paint(u.shape, TEAM_LIGHT).mul(0.92 - 0.25 * sm(0.75, 1.0, v)),
      lambda p: bc.blend({'upperArm_L': 1.0}, {'spine': 1.0}, bc.smooth(0.21, 0.12, p.x) * 0.7), mirror=True, team=True)
M.add('sleeve', tube([(0.36, 0, 1.52), (0.52, 0, 1.52), (0.60, 0, 1.52), (0.775, 0, 1.522)], [(0.036, 0.036), (0.036, 0.036), (0.037, 0.037), (0.026, 0.024)], (0, 0, 1)),
      5, 2, (24, 36), flat(IVORY), arm_weights, mirror=True)
M.mitts(flat(SKIN))

# ---- the ruff: a millstone of linen, its edge a zigzag
RUFF_V, RUFF_R, RUFF_H = [0, 0.45, 0.55, 1.0], [0.012, 0.292, 0.292, 0.012], [-0.020, -0.017, 0.017, 0.012]


def ruff(u, v, fine):
    t = turn(u)
    zig = 2 * np.abs((u * 11) % 1 - 0.5) * 2 - 1
    rim = sm(0.12, 0.29, np.interp(v, RUFF_V, RUFF_R))
    r = np.interp(v, RUFF_V, RUFF_R) + 0.020 * zig * rim
    P = ring(t, r, r * 0.94, 0.004, 1.592 + np.interp(v, RUFF_V, RUFF_H))
    P[..., 2] += 0.13 * (P[..., 1])  # lower in front, so that the chin clears it
    return P


def paint_ruff(u, v, P, N):
    zig = 2 * np.abs((u * 11) % 1 - 0.5) * 2 - 1
    r = np.interp(v, RUFF_V, RUFF_R)
    return Paint(u.shape, LINEN).mul(1 - 0.13 * sm(-0.3, -1.0, zig) * sm(0.06, 0.2, r)).mul(1 - 0.2 * (v < 0.45))


M.add('ruff', ruff, 22, RUFF_V, (110, 44), paint_ruff, lambda p: {'spine': 0.75, 'head': 0.25}, ao=0.5, axis=lambda P: np.array([0, 0.004, 1.592]))

# ---- the cape (Team colour) behind him, bordered with plain gold (white on red is Father Christmas)
CAPE = profile([(0.0, 0.130, 0.064, 1.588), (0.16, 0.190, 0.120, 1.530), (0.55, 0.220, 0.170, 1.33), (1.0, 0.250, 0.210, 1.10)])  # v: half width, y, z


def cape(u, v, fine):
    s = 2 * u - 1
    w, y, z = CAPE(v)
    return xyz(s * w, y - 0.075 * s ** 2 * sm(0, 0.4, v) + 0.014 * np.cos(3 * PI * s) * v, z)


def border(u, v, fine):
    s = 2 * u - 1
    P = cape(u, np.ones_like(v), fine)
    out = np.sin(PI * v)
    return P + xyz(0.014 * s, 0.005 + 0.020 * out, 0.012 - 0.075 * v)


inside = lambda P: np.array([0, -0.6, 1.4])
M.add('cape', cape, 6, [0, 0.16, 0.55, 1.0], (84, 56), lambda u, v, P, N: Paint(u.shape, TEAM_LIGHT).mul(0.86 + 0.07 * np.cos(3 * PI * (2 * u - 1))),
      bc.trunk_weights, closed=False, team=True, axis=inside)
M.add('border', border, 6, 2, (60, 14), flat(GOLD), bc.trunk_weights, closed=False, axis=inside)

# ---- head
HEAD = [  # z: half width, front, back
    (1.560, 0.040, 0.040, 0.046), (1.603, 0.024, 0.070, 0.038), (1.625, 0.044, 0.081, 0.054), (1.660, 0.061, 0.082, 0.074), (1.695, 0.068, 0.082, 0.088),
    (1.735, 0.069, 0.084, 0.092), (1.775, 0.040, 0.046, 0.054)]
HEAD_Z = np.array([1.560, 1.603, 1.625, 1.648, 1.662, 1.680, 1.702, 1.732, 1.775])


def relief(ax, z, front, fine):
    return (0.015 * gauss(ax, 0.013) * sm(1.722, 1.680, z) * sm(1.658, 1.676, z) - 0.007 * gauss(ax - 0.030, 0.016) * gauss(z - 1.702, 0.014)
            + 0.006 * gauss(ax, 0.018) * gauss(z - 1.645, 0.008) + 0.004 * gauss(ax, 0.016) * gauss(z - 1.618, 0.010))


def paint_head(u, v, P, N):
    """A sleepy smudge for each eye, its outer end drooping, raised faint brows and a small sulky mouth."""
    x, z = np.abs(P[..., 0]), 1.560 + v * 0.215
    front = P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    lid = z - 1.698 + 0.16 * (x - 0.031)
    p.put(front * gauss(x - 0.031, 0.017) * gauss(lid - 0.001, 0.0070), 0x6b4f56, 0.80)
    p.put(front * gauss(x - 0.031, 0.007) * gauss(lid + 0.002, 0.0040), 0x4f6f8c, 0.9)
    p.put(front * gauss(z - 1.727 + 0.12 * (x - 0.031), 0.0035) * sm(0.010, 0.020, x) * sm(0.054, 0.042, x), 0xa58452, 0.7)
    return p.put(front * gauss(x, 0.012) * gauss(z - 1.6440 + 20 * x ** 2, 0.0045), 0xa8525a, 0.85)


M.add('head', tipped(skull(HEAD, relief, 1.560, 1.775), NAPE, CHIN_UP), 10, (HEAD_Z - 1.560) / 0.215, (84, 66), paint_head, bc.rigid('head'), ao=0.08)

# ---- the golden bob: one bell to the jaw, a straight fringe
BOB = profile([(1.605, 0.096, 0.088, 0.014), (1.645, 0.124, 0.112, 0.018), (1.74, 0.090, 0.100, 0.010)])  # z: half width, half depth, y of the middle


def bob(u, v, fine):
    t = turn(u)
    a = np.abs(t)
    low = 1.748 - 0.145 * sm(0.62, 1.02, a)
    phi = np.clip(v / 0.4, 0, 1) * PI / 2
    z = np.where(v < 0.4, 1.74 + 0.062 * np.cos(phi), 1.74 + (v - 0.4) / 0.6 * (1.605 - 1.74))
    z = np.maximum(z, low)
    dome = np.sqrt(np.clip(1 - (np.maximum(z - 1.74, 0) / 0.062) ** 2, 0, 1))
    rx, ry, y0 = BOB(z)
    return ring(t, rx * dome, ry * dome, y0, z)


BOB_U = np.array([0, 0.09, 0.18, 0.27, 0.34, 0.40, 0.5, 0.60, 0.66, 0.73, 0.82, 0.91, 1.0])
M.add('bob', tipped(bob, NAPE, CHIN_UP), BOB_U, [0, 0.22, 0.4, 0.82, 1.0], (60, 40), lambda u, v, P, N: Paint(u.shape, HAIR).mul(1.04 - 0.22 * v), bc.rigid('head'),
      axis=lambda P: np.array([0, 0.02, 1.69]), ao=0.6)

# ---- the crown, too big for him and fallen to one side


def crown(u, v, fine):
    t = turn(u)
    tip = 2 * np.abs((u * 5 + 0.5) % 1 - 0.5)  # 1 between two points, 0 at a point; one stands behind
    r = 0.128 + 0.026 * v
    return ring(t, r, r, 0.010, 1.726 + v * (0.030 + 0.050 * (1 - tip)))


M.add('crown', tipped(crown, np.array([0, 0.010, 1.726]), 0.14, 0.20), 10, [0, 0.45, 1.0], (70, 20), lambda u, v, P, N: Paint(u.shape, GOLD).mul(0.85 + 0.25 * v),
      bc.rigid('head'), axis=lambda P: np.array([0, 0.010, 1.74]), ao=0.4)

result = M.finish()
