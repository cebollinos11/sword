"""
Generates the Snake Body, made as a PlayStation character (Metal Gear Solid's level of detail): a cobra assassin of the desert, with a
wide flared hood, a small sleek head leaning out of it, a long thin tail and a Team-coloured wrapped coat split at the front.

    python art/build_snake_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('snake_psx', ps1=True)

SAND, PALE, LINEN = 0xb98f52, 0xe8d8b0, 0xc4b48e
DARK, EMERALD = 0x2c262b, 0x18b070


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def loft(sections):
    """Straight facets through rings of points: `sections[i][j]`, the last point of each ring the same as its first."""
    G = np.array(sections, float)
    n, m = G.shape[0] - 1, G.shape[1] - 1

    def fn(u, v, fine):
        a, b = np.clip(u, 0, 1) * m, np.clip(v, 0, 1) * n
        i, j = np.minimum(b.astype(int), n - 1), np.minimum(a.astype(int), m - 1)
        s, t = (a - j)[..., None], (b - i)[..., None]
        return (G[i, j] * (1 - s) + G[i, j + 1] * s) * (1 - t) + (G[i + 1, j] * (1 - s) + G[i + 1, j + 1] * s) * t

    return fn


# ---- the coat above the waist (Team colour), wrapped left over right
COAT = profile([  # z: half width, half depth, y of the middle
    (1.02, 0.122, 0.092, 0.0), (1.12, 0.108, 0.084, 0.0), (1.22, 0.122, 0.092, 0.0), (1.36, 0.158, 0.110, 0.0), (1.47, 0.172, 0.100, 0.004),
    (1.54, 0.140, 0.080, 0.010), (1.585, 0.072, 0.062, 0.012)])
COAT_Z = np.array([1.08, 1.15, 1.24, 1.37, 1.47, 1.54, 1.585])


def coat(u, v, fine):
    z = 1.08 + v * 0.505
    rx, ry, y0 = COAT(z)
    return ring(turn(u), rx, ry, y0, z)


def paint_coat(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    p = Paint(u.shape, TEAM).mul(0.80 + 0.26 * sm(1.10, 1.45, z))
    wrap = z - 1.57 + 1.75 * (x + 0.075)  # below 0: the side that lies under, its edge from her right collar down to the left hip
    return p.put((P[..., 1] < 0) & (wrap < 0), 0x747474)


M.add('coat', coat, 10, (COAT_Z - 1.08) / 0.505, (84, 56), paint_coat, bc.trunk_weights, team=True)

# ---- its skirts, split at the front, calf length and longer behind
SKIRT = profile([(0.24, 0.265, 0.270, 0.050), (0.50, 0.215, 0.195, 0.026), (0.82, 0.180, 0.146, 0.004), (0.98, 0.156, 0.116, 0.0), (1.10, 0.118, 0.092, 0.0)])


def skirt(u, v, fine):
    z = 1.10 - v * 0.80
    gap = 0.004 + 0.66 * sm(0.96, 0.25, z)
    t = gap + u * (2 * PI - 2 * gap)
    rx, ry, y0 = SKIRT(z)
    back = 0.5 - 0.5 * np.cos(t)
    fold = 0.012 * sm(1.0, 0.4, z) * np.cos(5 * 2 * PI * u)
    return ring(t, rx + fold, ry + fold, y0, z + sm(0.8, 0.3, z) * (0.13 - 0.19 * back))


def paint_skirt(u, v, P, N):
    p = Paint(u.shape, TEAM).mul(0.95 + 0.07 * np.cos(5 * 2 * PI * u))
    return p.mul(1 - 0.28 * sm(0.45, 1.0, v))


M.add('skirt', skirt, 12, [0, 0.14, 0.36, 0.60, 0.80, 1.0], (104, 70), paint_skirt, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.7]))

# ---- the broad sash, and its clasp
SASH = profile([(1.00, 0.170, 0.132, 0.0), (1.09, 0.134, 0.106, 0.0), (1.19, 0.127, 0.100, 0.0)])


def sash(u, v, fine):
    z = 1.00 + v * 0.19
    rx, ry, y0 = SASH(z)
    t = turn(u)
    return ring(t, rx, ry, y0, z + 0.022 * np.sin(t))


M.add('sash', sash, 10, 2, (50, 18), flat(DARK), robe_weights)
M.add('clasp', slab((0.052, -0.102, 1.105), (0.034, 0.020, 0.034), power=2.0), 4, [0.3, 0.55, 1.0], (14, 14), flat(EMERALD), bc.trunk_weights)

# ---- legs: plain wraps, soft dark boots


def paint_leg(u, v, P, N):
    return Paint(u.shape, LINEN).mul(0.85 + 0 * u).put(P[..., 2] < 0.33, DARK)


M.add('leg', tube([(0.092, 0.012, 0.86), (0.098, 0.006, 0.74), (0.1, -0.004, 0.58), (0.1, 0.004, 0.46), (0.1, 0.012, 0.33), (0.1, 0.004, 0.08)],
                  [(0.024, 0.020), (0.056, 0.056), (0.052, 0.056), (0.050, 0.054), (0.054, 0.060), (0.034, 0.038)], (0, 1, 0)), 6, 5, (26, 52), paint_leg, bc.leg_weights, mirror=True)
M.add('boot', tube([(0.1, 0.066, 0.050), (0.1, 0.030, 0.054), (0.1, -0.050, 0.046), (0.1, -0.125, 0.026), (0.1, -0.195, 0.030)],
                   [(0.020, 0.040), (0.034, 0.052), (0.038, 0.042), (0.036, 0.022), (0.008, 0.008)], (0, 0, 1), sup=3), 6, 4, (22, 22), flat(DARK), bc.foot_weights, mirror=True)

# ---- arms: loose wrapped sleeves gathered into dark bracers


def paint_arm(u, v, P, N):
    return Paint(u.shape, LINEN).put(P[..., 0] > 0.585, DARK)


M.add('arm', tube([(0.09, 0.006, 1.500), (0.18, 0, 1.512), (0.29, 0, 1.52), (0.48, 0, 1.52), (0.575, 0, 1.515), (0.60, 0, 1.52), (0.775, 0, 1.522)],
                  [(0.045, 0.048), (0.072, 0.066), (0.060, 0.056), (0.043, 0.043), (0.064, 0.062), (0.043, 0.041), (0.027, 0.024)], (0, 0, 1)), 6,
      [0, 0.167, 0.333, 0.50, 0.667, 0.833, 1.0], (32, 56), paint_arm, arm_weights, mirror=True)
M.mitts(flat(SAND))

# ---- the throat: a pale column in wide plain stripes, rising into the hood
NECK = falling(1.50, 1.68)


def paint_throat(u, v, P, N):
    return Paint(u.shape, PALE).put(np.sin((P[..., 2] - 1.535) / 0.066 * 2 * PI) > 0.1, SAND)


M.add('throat', tube([(0, -0.010, 1.500), (0, -0.026, 1.565), (0, -0.018, 1.640), (0, -0.004, 1.735)], [(0.086, 0.066), (0.070, 0.054), (0.056, 0.046), (0.046, 0.040)], (0, 1, 0)),
      8, 3, (40, 34), paint_throat, NECK, ao=0.5)

# ---- the hood: a wide spoon behind the head, its rim curling forward
HOOD = profile([  # z: half width, y of the middle, thickness
    (1.36, 0.020, 0.114, 0.006), (1.47, 0.140, 0.122, 0.018), (1.57, 0.242, 0.114, 0.022), (1.665, 0.308, 0.100, 0.024), (1.745, 0.228, 0.084, 0.026), (1.80, 0.120, 0.060, 0.024),
    (1.836, 0.002, 0.040, 0.002)])
HOOD_Z = np.array([1.36, 1.47, 1.57, 1.665, 1.745, 1.80, 1.836])


def hood(u, v, fine):
    z = 1.36 + v * 0.476
    w, y0, d = HOOD(z)
    t = turn(u)
    s = np.sin(t)
    return xyz(w * s, y0 - 0.095 * np.abs(s) ** 2 * w / 0.30 - d * np.cos(t), z)


def paint_hood(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    inside = np.abs(turn(u)) < PI / 2
    p = Paint(u.shape, SAND)
    bow = z + 0.35 * x
    p.put(~inside & ((np.abs(bow - 1.735) < 0.027) | (np.abs(bow - 1.62) < 0.027)), DARK)
    return p.put(inside, PALE).put(inside * sm(0.10, 0.02, x), SAND, 0.6)


M.add('hood', hood, 12, (HOOD_Z - 1.36) / 0.476, (92, 60), paint_hood, NECK, ao=0.4)

# ---- the head: small, flat and sleek, leaning out of the hood


def section(y, top, brow, eye, jaw, low):
    """Eight points round the head at `y`: the middle of the top, then brow, eye and jaw as (x, z), and the middle underneath."""
    half = [brow, eye, jaw]
    pts = [(0, top)] + half + [(0, low)] + [(-x, z) for x, z in half[::-1]] + [(0, top)]
    return [(x, y, z) for x, z in pts]


HEAD = [
    section(0.085, 1.775, (0.030, 1.770), (0.050, 1.740), (0.036, 1.705), 1.700),
    section(0.020, 1.802, (0.054, 1.796), (0.086, 1.738), (0.062, 1.682), 1.674),
    section(-0.050, 1.800, (0.068, 1.796), (0.072, 1.738), (0.062, 1.676), 1.666),
    section(-0.112, 1.768, (0.056, 1.762), (0.050, 1.726), (0.052, 1.678), 1.668),
    section(-0.165, 1.742, (0.034, 1.738), (0.042, 1.712), (0.038, 1.682), 1.676),
    section(-0.190, 1.722, (0.024, 1.718), (0.030, 1.704), (0.026, 1.690), 1.686),
    [(0, -0.198, 1.703)] * 9]


def paint_head(u, v, P, N):
    """Plain sand, paler under the jaw; for each eye a dark smudge with emerald in it."""
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    p = Paint(u.shape, SAND).put((np.abs(u - 0.5) < 0.125) & (v < 0.80), PALE)
    lift = z - 1.752 - 0.42 * (y + 0.085)
    side = x > 0.030
    p.put(side * gauss(y + 0.085, 0.034) * gauss(lift, 0.013), 0x2c2420, 0.9)
    return p.put(side * gauss(y + 0.088, 0.018) * gauss(lift, 0.0062), EMERALD)


M.add('head', loft(HEAD), 8, 6, (72, 52), paint_head, bc.rigid('head'), ao=0.08, bump=0)

# ---- the tail: a long thin S behind, clear of the floor


def paint_tail(u, v, P, N):
    return Paint(u.shape, SAND).put((np.abs(v - 0.62) < 0.035) | (np.abs(v - 0.78) < 0.035) | (v > 0.93), DARK)


M.add('tail', tube([(0, 0.02, 1.00), (-0.02, 0.20, 0.90), (0.06, 0.34, 0.70), (0.24, 0.46, 0.54), (0.30, 0.62, 0.50), (0.12, 0.76, 0.58), (-0.08, 0.84, 0.72), (-0.10, 0.92, 0.88), (0.04, 1.00, 0.98)],
                   [(0.066, 0.066), (0.062, 0.062), (0.054, 0.054), (0.046, 0.046), (0.038, 0.038), (0.030, 0.030), (0.022, 0.022), (0.013, 0.013), (0.001, 0.001)], (0, 0.3, 1)),
      6, 10, (28, 72), paint_tail, bc.rigid('hips'), ao=0.6)

result = M.finish()
