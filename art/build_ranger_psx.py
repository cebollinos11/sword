"""
Generates the Ranger Body, made as a PlayStation character (Metal Gear Solid's level of detail): the stag warden of the deep wood,
a lean man in a bone mask, with a stag's antlers (one of them broken) growing from his hood, and a cape and cloak cut like leaves.

    python art/build_ranger_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('ranger_psx', ps1=True)

BONE, HORN = 0xd6c8a4, 0xc2ab80
MOSS, BARK, LEATHER = 0x72804a, 0x49372a, 0x6e4a2c


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def sheet(rows):
    """An angular sheet: straight lines between its control points, `rows[i][j]` at v = i / (n - 1), u = j / (m - 1)."""
    A = np.array(rows, float)
    n, m = A.shape[0] - 1, A.shape[1] - 1

    def fn(u, v, fine):
        a, b = np.clip(v, 0, 1) * n, np.clip(u, 0, 1) * m
        i, j = np.minimum(a.astype(int), n - 1), np.minimum(b.astype(int), m - 1)
        s, t = (a - i)[..., None], (b - j)[..., None]
        return (A[i, j] * (1 - t) + A[i, j + 1] * t) * (1 - s) + (A[i + 1, j] * (1 - t) + A[i + 1, j + 1] * t) * s

    return fn


def both(half):
    """A row given from its middle to the left end, as the whole row from right to left."""
    return [(-x, y, z) for x, y, z in half[:0:-1]] + list(half)


# ---- the jerkin: neck to the top of the thighs, in one skin, with a belt
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.70, 0.215, 0.175, 0.0), (0.85, 0.192, 0.150, 0.0), (1.00, 0.154, 0.112, 0.0), (1.08, 0.136, 0.100, 0.0), (1.20, 0.142, 0.100, 0.0), (1.38, 0.166, 0.108, 0.0),
    (1.48, 0.148, 0.086, 0.004), (1.545, 0.095, 0.058, 0.008), (1.58, 0.056, 0.054, 0.008), (1.68, 0.050, 0.050, 0.004)])
TRUNK_Z = np.array([0.70, 0.85, 1.045, 1.095, 1.22, 1.38, 1.48, 1.545, 1.58, 1.68])


def trunk(u, v, fine):
    z = 0.70 + v * 0.98
    rx, ry, y0 = TRUNK(z)
    return ring(turn(u), rx, ry, y0, z)


def paint_trunk(u, v, P, N):
    return Paint(u.shape, BARK).mul(1 - 0.25 * sm(1.0, 0.7, P[..., 2]))


M.add('jerkin', trunk, 10, (TRUNK_Z - 0.70) / 0.98, (64, 60), paint_trunk, bc.drape_weights)

# ---- the tabard (Team colour), from the belt to a leaf's point at the knee
M.add('tabard', sheet([both([(0, -0.122, 1.08), (0.095, -0.104, 1.08)]), both([(0, -0.178, 0.84), (0.135, -0.146, 0.84)]),
                       both([(0, -0.212, 0.66), (0.155, -0.172, 0.66)]), both([(0, -0.225, 0.48), (0.085, -0.202, 0.565)])]),
      2, 3, (36, 50), lambda u, v, P, N: Paint(u.shape, TEAM).mul(1.10 - 0.25 * v), lambda p: bc.drape_weights(p, shins=0.15), closed=False, team=True, axis=lambda P: np.array([0, 0.3, 0.9]))
M.add('belt', lambda u, v, fine: ring(turn(u), 0.150 + 0.004 * np.cos(v * PI), 0.128, 0.0, 1.045 + 0.055 * v), 10, 1, (40, 10), flat(LEATHER), bc.trunk_weights)

# ---- legs: moss leggings, leather boots
M.add('leg', tube([(0.092, 0, 1.00), (0.098, 0, 0.80), (0.1, -0.004, 0.60), (0.1, 0.000, 0.48), (0.1, 0.012, 0.36), (0.1, 0.004, 0.08)],
                  [(0.040, 0.040), (0.066, 0.074), (0.058, 0.062), (0.052, 0.056), (0.062, 0.068), (0.040, 0.044)], (0, 1, 0)), 6, [0, 0.2, 0.42, 0.56, 0.70, 1.0], (28, 60),
      lambda u, v, P, N: Paint(u.shape, MOSS).put(P[..., 2] < 0.41, LEATHER), bc.leg_weights, mirror=True)
M.add('boot', tube([(0.1, 0.068, 0.050), (0.1, 0.030, 0.054), (0.1, -0.050, 0.048), (0.1, -0.130, 0.024), (0.1, -0.190, 0.016)],
                   [(0.024, 0.040), (0.038, 0.052), (0.044, 0.044), (0.042, 0.022), (0.016, 0.012)], (0, 0, 1), sup=3), 6, 4, (24, 24), flat(LEATHER), bc.foot_weights, mirror=True)

# ---- arms: moss sleeves, leather bracers flaring at the elbow
M.add('arm', tube([(0.10, 0.004, 1.500), (0.18, 0, 1.512), (0.30, 0, 1.52), (0.50, 0, 1.52), (0.56, 0, 1.52), (0.775, 0, 1.522)],
                  [(0.036, 0.036), (0.046, 0.044), (0.050, 0.047), (0.043, 0.043), (0.052, 0.050), (0.031, 0.028)], (0, 0, 1)), 6, [0, 0.12, 0.38, 0.62, 0.71, 1.0],
      (30, 58), lambda u, v, P, N: Paint(u.shape, MOSS).put(P[..., 0] > 0.525, LEATHER), arm_weights, mirror=True)
M.mitts(flat(BARK))

# ---- the mask: long planes of bone, a sharp nose ridge, two dark hollows
MASK = [  # from the brow down; each row from the middle of the face outward
    [(0, -0.066, 1.800), (0.026, -0.062, 1.800), (0.054, -0.046, 1.790), (0.074, -0.005, 1.780)],
    [(0, -0.108, 1.742), (0.032, -0.106, 1.746), (0.068, -0.078, 1.764), (0.082, -0.010, 1.750)],
    [(0, -0.102, 1.720), (0.034, -0.070, 1.712), (0.066, -0.062, 1.722), (0.084, -0.008, 1.710)],
    [(0, -0.122, 1.668), (0.026, -0.088, 1.676), (0.064, -0.074, 1.688), (0.080, -0.006, 1.676)],
    [(0, -0.120, 1.622), (0.026, -0.104, 1.624), (0.048, -0.068, 1.634), (0.064, -0.006, 1.630)],
    [(0, -0.100, 1.572), (0.022, -0.092, 1.574), (0.034, -0.062, 1.586), (0.040, 0.000, 1.600)]]


def paint_mask(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    p = Paint(u.shape, BONE)
    lid = z - 1.716 - 0.22 * (x - 0.036)
    p.put(sm(1.25, 0.65, np.hypot((x - 0.039) / 0.022, lid / 0.0115)), 0x1d1712, 0.95)
    p.put(gauss(x - 0.036, 0.007) * gauss(lid + 0.001, 0.0045), 0xe09a30, 0.75)
    return p.put(sm(1.65, 1.58, z), 0x8f7f60, 0.35)


M.add('mask', sheet(MASK), 3, 5, (56, 80), paint_mask, bc.rigid('head'), closed=False, mirror=True, axis=lambda P: np.array([0, 0.06, 1.68]), ao=0.15, bump=0)

# ---- the hood (Team colour): a dark lining, a peaked rim, and a point hanging behind
HOOD = [
    both([(0, -0.050, 1.792), (0.050, -0.045, 1.782), (0.082, -0.020, 1.720), (0.062, 0.000, 1.640), (0.030, 0.005, 1.570)]),
    both([(0, -0.150, 1.812), (0.066, -0.118, 1.790), (0.108, -0.078, 1.715), (0.098, -0.072, 1.630), (0.078, -0.085, 1.560)]),
    both([(0, -0.020, 1.832), (0.074, 0.000, 1.804), (0.114, 0.010, 1.720), (0.104, 0.010, 1.630), (0.094, 0.000, 1.560)]),
    both([(0, 0.105, 1.795), (0.054, 0.098, 1.770), (0.082, 0.085, 1.705), (0.082, 0.075, 1.630), (0.080, 0.070, 1.560)]),
    both([(0, 0.200, 1.700), (0, 0.194, 1.685), (0, 0.165, 1.650), (0, 0.130, 1.610), (0, 0.105, 1.560)])]


def paint_hood(u, v, P, N):
    return Paint(u.shape, TEAM).put(v < 0.235, 0x3c3c3c)


M.add('hood', sheet(HOOD), 8, 4, (72, 60), paint_hood, bc.rigid('head'), closed=False, team=True, axis=lambda P: np.array([0, 0.02, 1.68]), ao=0.5, bump=0)

# ---- the shoulder cape (Team colour): its hem cut in big leaves
CAPE = [
    [(0, -0.085, 1.590), (0.040, -0.080, 1.592), (0.070, -0.060, 1.596), (0.090, -0.035, 1.600), (0.100, 0.005, 1.602), (0.090, 0.045, 1.602), (0.070, 0.075, 1.600), (0.040, 0.092, 1.600), (0, 0.100, 1.600)],
    [(0, -0.140, 1.480), (0.070, -0.132, 1.490), (0.130, -0.118, 1.525), (0.195, -0.104, 1.560), (0.225, 0.000, 1.606), (0.190, 0.094, 1.562), (0.130, 0.122, 1.535), (0.070, 0.135, 1.510), (0, 0.142, 1.500)],
    [(0, -0.190, 1.210), (0.075, -0.155, 1.405), (0.145, -0.170, 1.270), (0.265, -0.140, 1.465), (0.430, -0.010, 1.604), (0.265, 0.128, 1.470), (0.155, 0.195, 1.220), (0.075, 0.170, 1.400), (0, 0.225, 1.130)]]


def loop(half):
    return [(-x, y, z) for x, y, z in half[::-1]] + list(half[1:])


def cape_weights(p):
    """The leaves over the arms go with them; those on the chest and back stay there."""
    return bc.blend(bc.trunk_weights(p, neck=(1.60, 1.70)), {f"upperArm_{'L' if p.x > 0 else 'R'}": 1}, bc.smooth(0.12, 0.215, abs(p.x)) * 0.92)


M.add('cape', sheet([loop(r) for r in CAPE]), 16, 2, (92, 40), lambda u, v, P, N: Paint(u.shape, TEAM_LIGHT).mul(1.0 - 0.16 * v), cape_weights, team=True)

# ---- the cloak (Team colour), torn into leaves, longer on her left
CLOAK_Z = [1.50, 1.20, 0.85, 0.50, 0.30]
HEM = [0.62, 0.36, 0.52, 0.16, 0.34, 0.07, 0.30, 0.13, 0.44]


def cloak_rows():
    rows = []
    for k, z in enumerate(CLOAK_Z):
        rx, ry = np.interp(z, [0.05, 0.5, 1.0, 1.25, 1.5], [0.38, 0.31, 0.205, 0.175, 0.160]), np.interp(z, [0.05, 0.5, 1.0, 1.5], [0.40, 0.32, 0.215, 0.125])
        row = []
        for j in range(9):
            t = PI + (j - 4) / 4 * np.interp(z, [0.3, 1.0, 1.5], [1.75, 1.35, 1.35])
            fold = 1 + 0.05 * (-1) ** j * sm(1.4, 0.6, z)
            zz = z if k < 4 else HEM[j]
            zz = max(zz, HEM[j] + (0.12 if k == 3 else 0.0))
            row.append((-rx * fold * math.sin(t), -ry * fold * math.cos(t), zz))
        rows.append(row)
    return rows


M.add('cloak', sheet(cloak_rows()), 8, 4, (100, 84), lambda u, v, P, N: Paint(u.shape, TEAM).mul(0.80 + 0.07 * np.cos(8 * PI * u) - 0.25 * sm(0.4, 1, v)), bc.drape_weights,
      closed=False, team=True, axis=lambda P: np.array([0, -0.3, 0.9]))

# ---- the antlers: out sideways and back, the right one broken short


def horn(name, path, radii, sides=4, segs=2, size=(12, 16)):
    M.add(name, tube(path, [(r, r) for r in radii], (0.1, 1, 0.2)), sides, segs, size, lambda u, v, P, N: Paint(u.shape, HORN).put(v, BONE, 0.7), bc.rigid('head'), ao=0.3)


horn('beam_l', [(0.060, 0.010, 1.768), (0.170, 0.035, 1.735), (0.300, 0.095, 1.680), (0.420, 0.175, 1.700), (0.510, 0.250, 1.832)], [0.034, 0.032, 0.027, 0.021, 0.001], 5, 5, (20, 44))
horn('tine_l1', [(0.150, 0.028, 1.735), (0.195, -0.025, 1.775), (0.205, -0.060, 1.838)], [0.024, 0.018, 0.001])
horn('tine_l2', [(0.275, 0.080, 1.685), (0.335, 0.060, 1.750), (0.350, 0.060, 1.838)], [0.024, 0.018, 0.001])
horn('tine_l3', [(0.350, 0.125, 1.680), (0.450, 0.140, 1.640), (0.560, 0.170, 1.665)], [0.022, 0.016, 0.001])
horn('beam_r', [(-0.060, 0.010, 1.768), (-0.170, 0.035, 1.735), (-0.270, 0.078, 1.690), (-0.360, 0.128, 1.690), (-0.390, 0.142, 1.725)], [0.034, 0.032, 0.028, 0.025, 0.001], 5, [0, 0.25, 0.5, 0.78, 1], (20, 34))
horn('tine_r1', [(-0.150, 0.028, 1.735), (-0.195, -0.025, 1.775), (-0.205, -0.060, 1.838)], [0.024, 0.018, 0.001])
horn('tine_r2', [(-0.265, 0.075, 1.690), (-0.310, 0.050, 1.745), (-0.320, 0.045, 1.800)], [0.023, 0.017, 0.001])

result = M.finish()
