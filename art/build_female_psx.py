"""
Generates the female Body ("Warrior"), made as a PlayStation character: a veteran sellsword with a round shield strapped on her left
shoulder, a wolf-fur mantle, a thick blond braid, a rust leather cuirass and a Team-coloured gambeson.

    python art/build_female_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('female_psx', ps1=True)

SKIN, SKIN_SHADE = 0xdcb79f, 0xac8069
RUST, BOOT, TROUSERS = 0x6a412f, 0x3a3634, 0x5a5450
IRON, WOLF, WOLF_DARK, BLOND = 0x7e858e, 0x5d626b, 0x3d4149, 0xb98d50


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- trunk: the neck and the fitted cuirass, in one skin
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.98, 0.160, 0.112, 0.0), (1.05, 0.148, 0.104, 0.0), (1.14, 0.114, 0.088, 0.0), (1.27, 0.128, 0.094, 0.0),
    (1.40, 0.158, 0.108, 0.0), (1.49, 0.168, 0.088, 0.004), (1.545, 0.130, 0.062, 0.008), (1.58, 0.050, 0.048, 0.008), (1.66, 0.042, 0.045, 0.004)])
TRUNK_Z = np.array([1.04, 1.14, 1.27, 1.385, 1.49, 1.58, 1.66])


def trunk(u, v, fine, out=0.0):
    z = 1.04 + v * 0.62
    t = turn(u)
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx + out, ry + out, y0, z)
    P[..., 1] -= 0.042 * gauss(np.abs(P[..., 0]) - 0.066, 0.052) * gauss(z - 1.385, 0.065) * (np.cos(t) > 0)
    return P


def paint_trunk(u, v, P, N):
    z = P[..., 2]
    return Paint(u.shape, RUST).mul(0.82 + 0.25 * sm(1.10, 1.40, z)).put(z > 1.56, SKIN)


M.add('trunk', trunk, 10, (TRUNK_Z - 1.04) / 0.62, (76, 60), paint_trunk, bc.drape_weights)


def back_panel(u, v, fine):
    """A broad panel of the Team colour laid on the back of the cuirass, from under the fur to the coat."""
    z = 1.10 + v * 0.41
    half = 0.62 + 0.30 * v
    return trunk((((u - 0.5) * 2 * half) / (2 * PI)) % 1.0, (z - 1.04) / 0.62, fine, 0.013)


M.add('panel', back_panel, 4, 4, (48, 48), lambda u, v, P, N: Paint(u.shape, TEAM).mul(0.85 + 0.15 * v), bc.drape_weights, closed=False, team=True,
      axis=lambda P: np.array([0, 0, 1.3]))

# ---- the skirts of the gambeson (Team colour): one panel in front, one behind, split over each thigh
COAT = profile([(0.40, 0.250, 0.250, 0.030), (0.72, 0.218, 0.182, 0.010), (0.95, 0.190, 0.138, 0.0), (1.07, 0.156, 0.112, 0.0), (1.12, 0.130, 0.100, 0.0)])


def skirt(mid, half_top, half_foot, foot, folds, point):
    def fn(u, v, fine):
        z = 1.115 - v * (1.115 - foot)
        half = half_top + (half_foot - half_top) * v ** 0.8
        t = mid + (u - 0.5) * 2 * half
        rx, ry, y0 = COAT(z)
        fold = 0.026 * v * np.cos(2 * PI * folds * u)
        return ring(t, rx + fold, ry + fold, y0, z + point * v ** 2 * np.abs(u - 0.5) * 2)
    return fn


def paint_skirt(u, v, P, N):
    return Paint(u.shape, TEAM).mul(1.08 - 0.30 * sm(0.4, 1.0, v)).put(v < 0.10, TEAM_DARK)


SKIRT_V = [0, 0.10, 0.30, 0.62, 1.0]
M.add('skirt_front', skirt(0, 0.86, 0.42, 0.46, 0, 0.13), 4, SKIRT_V, (52, 60), paint_skirt, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.8]))
M.add('skirt_back', skirt(PI, 2.36, 1.75, 0.36, 4, 0.20), 8, SKIRT_V, (80, 64), paint_skirt, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.8]))

# ---- legs: dark trousers, tall boots, and the knee and shin plate in one


def paint_leg(u, v, P, N):
    return Paint(u.shape, TROUSERS).put(P[..., 2] < 0.47, BOOT)


M.add('leg', tube([(0.094, 0, 0.98), (0.1, -0.002, 0.62), (0.1, 0.002, 0.48), (0.1, 0.014, 0.35), (0.1, 0.004, 0.08)],
                  [(0.080, 0.086), (0.062, 0.068), (0.066, 0.068), (0.062, 0.070), (0.040, 0.044)], (0, 1, 0)), 6, [0, 0.30, 0.70, 1.0], (28, 50), paint_leg, bc.leg_weights, mirror=True)
M.add('boot', tube([(0.1, 0.066, 0.050), (0.1, 0.030, 0.054), (0.1, -0.060, 0.046), (0.1, -0.190, 0.018)],
                   [(0.022, 0.044), (0.038, 0.054), (0.044, 0.044), (0.022, 0.014)], (0, 0, 1), sup=3), 6, 3, (24, 24), flat(BOOT), bc.foot_weights, mirror=True)


def greave(u, v, fine):
    """A pointed knee and a shin in one keeled plate."""
    z = 0.64 - v * 0.46
    w = np.interp(v, [0, 0.20, 0.42, 1], [0.020, 0.072, 0.064, 0.040])
    y = np.interp(v, [0, 0.20, 0.42, 1], [-0.080, -0.118, -0.094, -0.070])
    k = np.abs(u - 0.5) * 2
    return xyz(0.1 + (u - 0.5) * 2 * w, y + 0.066 * k ** 2.4, z)


M.add('greave', greave, 4, [0, 0.20, 0.42, 1.0], (26, 40), lambda u, v, P, N: Paint(u.shape, IRON).mul(1.12 - 0.35 * v), lambda p: {'shin_L': 1.0}, closed=False, mirror=True,
      axis=lambda P: np.array([0.1, 0.1, 0.45]))

# ---- arms: gambeson sleeves (Team colour) to the elbow, leather gloves, a steel bracer on the sword arm
M.add('sleeve', tube([(0.10, 0.004, 1.500), (0.19, 0, 1.512), (0.34, 0, 1.52), (0.545, 0, 1.52)],
                     [(0.048, 0.050), (0.062, 0.060), (0.056, 0.052), (0.046, 0.044)], (0, 0, 1)), 6, 3, (34, 44),
      flat(TEAM), arm_weights, mirror=True, team=True)
M.add('forearm', tube([(0.50, 0, 1.52), (0.58, 0, 1.52), (0.775, 0, 1.522)], [(0.036, 0.036), (0.043, 0.041), (0.027, 0.025)], (0, 0, 1)), 6, 2, (28, 26), flat(BOOT), arm_weights, mirror=True)
M.add('bracer', tube([(-0.525, 0, 1.52), (-0.60, 0, 1.52), (-0.755, 0, 1.522)], [(0.058, 0.056), (0.053, 0.051), (0.036, 0.034)], (0, 0, 1)), 6, 2, (30, 28),
      lambda u, v, P, N: Paint(u.shape, IRON).mul(1.1 - 0.25 * v), lambda p: {'forearm_R': 1.0})
M.mitts(flat(BOOT))

# ---- head
HEAD = [  # z: half width, front, back
    (1.600, 0.030, 0.074, 0.030), (1.625, 0.049, 0.082, 0.050), (1.655, 0.060, 0.082, 0.070), (1.695, 0.068, 0.083, 0.088), (1.735, 0.069, 0.086, 0.094),
    (1.775, 0.063, 0.074, 0.084), (1.805, 0.030, 0.035, 0.040)]
HEAD_Z = np.array([1.600, 1.622, 1.648, 1.668, 1.685, 1.712, 1.735, 1.775, 1.805])


def relief(ax, z, front, fine):
    return (0.011 * gauss(ax, 0.014) * sm(1.735, 1.685, z) * sm(1.660, 1.680, z) - 0.008 * gauss(ax - 0.030, 0.016) * gauss(z - 1.712, 0.014)
            + 0.005 * gauss(ax, 0.018) * gauss(z - 1.650, 0.010))


def paint_head(u, v, P, N):
    """Hardly painted: a smudge with a little grey for each eye, faint brows, a muted mouth."""
    x, z = np.abs(P[..., 0]) / BIG, (P[..., 2] - 1.73) / BIG + 1.73
    front = P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    lid = z - 1.7085 - 0.06 * (x - 0.031)
    p.put(front * gauss(x - 0.031, 0.017) * gauss(lid - 0.002, 0.0072), 0x4a3630, 0.80)
    p.put(front * gauss(x - 0.031, 0.007) * gauss(lid, 0.0040), 0x66767e, 0.85)
    p.put(front * gauss(z - 1.7365 - 0.004 * np.sin((x - 0.012) / 0.040 * PI), 0.0035) * sm(0.010, 0.020, x) * sm(0.056, 0.044, x), 0x7a5436, 0.65)
    p.put(front * gauss(x, 0.015) * gauss(z - 1.6485, 0.0046), 0x9a5148, 0.80)
    return p.put(sm(1.618, 1.603, z), SKIN_SHADE, 0.4)


BIG = 1.05
face = skull(HEAD, relief, 1.600, 1.805)


def head(u, v, fine):
    return (face(u, v, fine) - [0, 0, 1.73]) * BIG + [0, 0, 1.73]


M.add('head', head, [0, *(np.arange(2, 11) / 12), 1], (HEAD_Z - 1.600) / 0.205, (84, 66), paint_head, bc.rigid('head'), ao=0.08)

# ---- blond hair: full, swept back from a side parting, a lock at each temple, and one thick braid
HAIR_RINGS = profile([(1.60, 0.056, 0.082, 0.034), (1.67, 0.097, 0.108, 0.020), (1.745, 0.104, 0.112, 0.010)])
HEAD_RINGS = profile(HEAD)
PARTING = -0.30


def hair_shell(u, v, fine):
    t = turn(u)
    a = np.abs(t)
    low = 1.797 - 0.036 * sm(0.0, 0.75, np.abs(t - PARTING)) - 0.085 * sm(0.80, 1.30, a) - 0.075 * sm(1.35, 2.2, a)
    end = np.where(low > 1.745, 0.55 * np.arccos(np.clip((low - 1.745) / 0.093, 0, 1)) / (PI / 2), 0.55 + 0.45 * (1.745 - low) / 0.145)
    k = v * end
    z = np.where(k < 0.55, 1.745 + 0.093 * np.cos(k / 0.55 * PI / 2), 1.745 + (k - 0.55) / 0.45 * (1.60 - 1.745))
    rx, ry, y0 = HAIR_RINGS(z)
    ry = ry - 0.012 * sm(0.3, 0.9, np.cos(t))  # flatter over the brow than behind
    dome = np.clip(1 - (np.maximum(z - 1.745, 0) / 0.093) ** 2, 0, 1) ** 0.40
    P = ring(t, rx * dome, ry * dome, y0, z)
    w, f, b = HEAD_RINGS((z - 1.73) / BIG + 1.73)  # its edge is tucked in to the head
    edge = ring(t, w * BIG + 0.006, np.where(np.cos(t) > 0, f, b) * BIG + 0.007, 0 * z, z)
    tuck = (sm(0.55, 1.0, v) * sm(2.0, 1.5, a))[..., None]
    P = P * (1 - tuck) + edge * tuck
    P[..., 2] -= 0.016 * gauss(t - PARTING, 0.25) * sm(0.0, 0.5, v) * (1 - v)
    return P


def paint_hair(u, v, P, N):
    return Paint(u.shape, BLOND).mul(1.06 - 0.22 * v)


M.add('hair', hair_shell, 12, [0, 0.36, 0.62, 0.82, 1.0], (60, 40), paint_hair, bc.rigid('head'), ao=0.6)
M.add('temple', tube([(0.048, -0.046, 1.782), (0.085, -0.050, 1.715), (0.074, -0.074, 1.628)], [(0.012, 0.026), (0.013, 0.034), (0.001, 0.001)], (0, 1, 0)), 3, 3, (12, 26),
      flat(BLOND), bc.rigid('head'), mirror=True, ao=0.3)

KNOTS = 4
BRAID = CubicSpline([0, 0.18, 0.45, 1.0], np.array([(0, 0.080, 1.772), (0, 0.162, 1.690), (0, 0.196, 1.500), (0, 0.150, 1.12)]))


def braid(u, v, fine):
    k = np.clip(v / 0.86, 0, 1) * KNOTS
    swell = 0.80 + 0.32 * np.abs(np.sin(k * PI))
    r = np.where(v > 0.86, np.interp(v, [0.86, 0.92, 1], [0.024, 0.030, 0.001]), 0.058 * swell * (1 - 0.35 * v))
    a = u * 2 * PI
    return BRAID(v) + xyz(r * np.cos(a), 0.75 * r * np.sin(a), 0 * r)


M.add('braid', braid, 5, np.concatenate([np.arange(2 * KNOTS + 1) / (2 * KNOTS) * 0.86, [0.92, 1.0]]), (26, 56),
      lambda u, v, P, N: Paint(u.shape, BLOND).mul(np.where(v < 0.86, 0.82 + 0.25 * np.abs(np.sin(np.clip(v / 0.86, 0, 1) * KNOTS * PI)), 0.8)), falling(1.46, 1.62), ao=0.5)

# ---- the wolf-fur mantle: a thick ruff with a few big points
POINTS = 6


def mantle(u, v, fine):
    t = turn(u)
    tooth = 1 - np.abs(((u * POINTS) % 1.0) - 0.5) * 2  # 0 between two points, 1 at a point
    front = sm(0.3, 1.0, np.cos(t))
    tooth = tooth * (1 - 0.8 * sm(0.6, 0.95, np.sin(t)))  # none under the shield
    side = np.sin(t) ** 4  # over the arms it lies flat in the T-pose and falls with them
    rows = [(0.055, 0.058, 1.575), (0.112 + 0.022 * tooth, 0.102 + 0.022 * tooth, 1.608 + 0.022 * tooth), (0.200, 0.150, 1.572 + 0.030 * side), (0.200 + 0.170 * tooth, 0.138 + 0.090 * tooth, 1.530 + 0.075 * side - 0.205 * tooth * (1 - side))]
    k = np.linspace(0, 1, 4)
    rx, ry, z = (sum(np.interp(v, k, np.eye(4)[i]) * rows[i][j] for i in range(4)) for j in range(3))
    return ring(t, rx, ry, 0.014 - 0.01 * front, z - 0.030 * front * sm(0.0, 0.33, v))


def fur_weights(p):
    side = 'L' if p.x > 0 else 'R'
    return bc.blend({'spine': 1.0}, {f'upperArm_{side}': 1.0}, bc.smooth(0.12, 0.25, abs(p.x)) * 0.6)


M.add('mantle', mantle, 12, 3, (92, 32), lambda u, v, P, N: Paint(u.shape, WOLF).mul(1.15 - 0.2 * v).put(sm(0.62, 1.0, v), WOLF_DARK, 0.75), fur_weights,
      axis=lambda P: np.array([0, 0.01, 1.42]), ao=0.6)

# ---- the round shield, worn as a pauldron: it stands upright beside the shoulder and hardly follows the arm, which swings inside it
CENTRE = np.array([0.335, 0.030, 1.480])
OUT = np.array([0.76, 0.58, 0.28])
OUT = OUT / np.linalg.norm(OUT)
ALONG = np.cross([0, 1.0, 0], OUT)
ALONG = ALONG / np.linalg.norm(ALONG)
ACROSS = np.cross(OUT, ALONG)
FACE = profile([(0, 0.0, 0.118), (0.18, 0.072, 0.066), (0.46, 0.212, 0.018), (0.50, 0.216, 0.034), (0.62, 0.268, 0.014), (0.68, 0.262, -0.024), (1.0, 0.0, 0.010)])


def shield(u, v, fine):
    r, h = FACE(v)
    a = (u + 0.5 / 10) * 2 * PI
    return CENTRE + ALONG * (r * np.cos(a))[..., None] + ACROSS * (r * np.sin(a))[..., None] + OUT * h[..., None]


def paint_shield(u, v, P, N):
    p = Paint(u.shape, 0x9c9080).put((P - CENTRE) @ ACROSS > 0, RUST)
    return p.put((v < 0.18) | (v > 0.46), IRON).put(v > 0.74, 0x6a4a34)


M.add('shield', shield, 10, [0, 0.18, 0.46, 0.50, 0.62, 0.68, 1.0], (70, 84), paint_shield, lambda p: {'upperArm_L': 0.10, 'spine': 0.90}, axis=lambda P: CENTRE - OUT * 0.01)

result = M.finish()
