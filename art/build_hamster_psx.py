"""
Generates the Hamster Body, made as a PlayStation character (Metal Gear Solid's level of detail): a small, solemn samurai hamster with fat
cheeks, a black kabuto with a flaring neck guard and a golden crescent, square shoulder plates, a plain cuirass, and a Team-coloured
surcoat over wide Team-coloured hakama.

    python art/build_hamster_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py. He is drawn at Size 0.7: preview him with `--size 0.7 --weapon "Twin Swords"`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('hamster_psx', ps1=True)

FUR, CREAM, PINK = 0xc98f45, 0xefdcb4, 0xc97f78
LACQUER, LACQUER_LIGHT, GOLD = 0x2f2d38, 0x474453, 0xe0ac34


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- the cuirass: one round black barrel, a cream throat at the top
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.86, 0.262, 0.236, -0.012), (0.98, 0.258, 0.232, -0.012), (1.12, 0.246, 0.204, -0.004), (1.32, 0.214, 0.160, 0.004),
    (1.44, 0.180, 0.135, 0.0), (1.52, 0.130, 0.100, 0.004), (1.60, 0.085, 0.080, 0.004)])
TRUNK_Z = np.array([0.86, 0.98, 1.12, 1.32, 1.44, 1.52, 1.60])


def trunk(u, v, fine):
    z = 0.86 + v * 0.74
    rx, ry, y0 = TRUNK(z)
    return ring(turn(u), rx, ry, y0, z)


def paint_trunk(u, v, P, N):
    z = P[..., 2]
    p = Paint(u.shape, LACQUER).put(sm(1.05, 1.36, z), LACQUER_LIGHT, 0.7)
    return p.put(z > 1.49, CREAM)


M.add('trunk', trunk, 10, (TRUNK_Z - 0.86) / 0.74, (76, 50), paint_trunk, bc.drape_weights)

# ---- hakama (Team colour): two very wide trouser legs


def paint_hakama(u, v, P, N):
    return Paint(u.shape, 0x9a9a9a).mul(1 - 0.30 * sm(0.45, 1.0, v))


M.add('hakama', tube([(0.095, 0, 1.00), (0.108, -0.004, 0.84), (0.150, 0, 0.55), (0.178, 0.010, 0.19)],
                     [(0.105, 0.150), (0.128, 0.190), (0.158, 0.210), (0.172, 0.222)], (0, 1, 0), sup=2.4), 8, [0, 0.25, 0.60, 1.0],
      (64, 60), paint_hakama, bc.drape_weights, mirror=True, team=True)

# ---- the surcoat (Team colour): no sleeves, open in front, square at the shoulders
COAT = profile([(0.72, 0.410, 0.370, 0.040), (0.85, 0.335, 0.300, 0.016), (0.98, 0.288, 0.258, 0.0), (1.12, 0.274, 0.236, 0.0),
                (1.32, 0.250, 0.200, 0.004), (1.46, 0.245, 0.155, 0.004), (1.555, 0.125, 0.105, 0.010)])
COAT_Z = np.array([1.555, 1.46, 1.32, 1.12, 0.97, 0.85, 0.72])


def coat(u, v, fine):
    z = 1.555 - v * 0.835
    gap = np.interp(z, [0.72, 1.0, 1.30, 1.555], [1.12, 0.88, 0.76, 0.48])
    t = gap + u * (2 * PI - 2 * gap)
    rx, ry, y0 = COAT(z)
    return ring(t, rx, ry, y0, z)


def paint_coat(u, v, P, N):
    return Paint(u.shape, 0xe2e2e2).mul(1 - 0.28 * sm(0.55, 1.0, v))


M.add('coat', coat, 10, (1.555 - COAT_Z) / 0.835, (110, 70), paint_coat, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 1.0]))

# ---- legs and bare paws
M.add('leg', tube([(0.1, 0, 0.42), (0.1, 0.008, 0.25), (0.1, 0.004, 0.06)], [(0.052, 0.056), (0.052, 0.058), (0.046, 0.050)], (0, 1, 0)), 5, 2, (16, 18), flat(FUR), bc.leg_weights, mirror=True)
M.add('foot', tube([(0.1, 0.070, 0.045), (0.1, 0.020, 0.052), (0.104, -0.080, 0.046), (0.108, -0.165, 0.030), (0.110, -0.195, 0.022)],
                   [(0.030, 0.030), (0.048, 0.050), (0.060, 0.044), (0.060, 0.028), (0.030, 0.012)], (0, 0, 1), sup=2.3), 6, 4, (22, 24), flat(FUR), bc.foot_weights, mirror=True)

# ---- short-furred arms and paws
M.add('arm', tube([(0.12, 0.004, 1.480), (0.22, 0, 1.51), (0.36, 0, 1.52), (0.50, 0, 1.52), (0.60, 0, 1.52), (0.775, 0, 1.522)],
                  [(0.050, 0.055), (0.066, 0.062), (0.058, 0.055), (0.047, 0.046), (0.054, 0.050), (0.032, 0.029)], (0, 0, 1)), 6, [0, 0.18, 0.58, 0.76, 1.0],
      (28, 44), flat(FUR), arm_weights, mirror=True)
M.mitts(flat(FUR))

# ---- sode: a big square plate on each upper arm, hanging from the shoulder (in the T-pose it lies flat on the arm)


def sode(u, v, fine):
    """A flat box from the shoulder (v 0) to its lower edge (v 1); u goes round its four sides."""
    k = np.array([0, 0.08, 0.5, 0.58, 1.0])
    out = 0.200 + 0.235 * v
    half = 0.135 + 0.025 * v
    y = np.interp(u, k, [-1, -1, 1, 1, -1]) * half
    top = np.interp(u, k, [0, 1, 1, 0, 0])
    bow = 0.030 * (1 - (y / half) ** 2)
    return xyz(out, y + 0.055, 1.580 + 0.022 * v + bow + 0.022 * top)


def paint_sode(u, v, P, N):
    return Paint(u.shape, LACQUER_LIGHT).put(v > 0.74, GOLD)


M.add('sode', sode, [0, 0.08, 0.29, 0.5, 0.58, 0.79, 1.0], 2, (52, 34), paint_sode, lambda p: {'upperArm_L': 0.9, 'spine': 0.1}, mirror=True)

# ---- head: fat cheeks, a short muzzle
HEAD = [  # z: half width, front, back
    (1.500, 0.060, 0.060, 0.060), (1.530, 0.150, 0.120, 0.100), (1.575, 0.226, 0.164, 0.130), (1.620, 0.224, 0.164, 0.145), (1.675, 0.168, 0.142, 0.150),
    (1.730, 0.142, 0.130, 0.145), (1.770, 0.100, 0.090, 0.110)]
HEAD_Z = np.array([1.500, 1.530, 1.565, 1.600, 1.630, 1.660, 1.690, 1.730, 1.770])


def relief(ax, z, front, fine):
    return (0.046 * gauss(ax, 0.045) * sm(1.690, 1.630, z) * sm(1.545, 1.590, z)  # the muzzle
            + 0.014 * gauss(z - 1.694 - 0.25 * (ax - 0.06), 0.014) * gauss(ax - 0.06, 0.05)  # brows, slanting down to the nose
            - 0.012 * gauss(ax - 0.066, 0.024) * gauss(z - 1.656, 0.018)
            + 0.024 * gauss(ax - 0.140, 0.045) * gauss(z - 1.590, 0.035))


def paint_head(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.02
    p = Paint(u.shape, FUR)
    p.put(front * sm(1.631, 1.618, z - 0.10 * np.clip(x - 0.06, 0, 1)), CREAM)
    lid = z - 1.656 - 0.28 * (x - 0.066)
    p.put(front * gauss(x - 0.066, 0.026) * gauss(lid, 0.0130), 0x2a1c1c, 0.95)
    p.put(front * gauss(lid - 0.030, 0.008) * sm(0.018, 0.032, x) * sm(0.112, 0.095, x), 0x6e4722, 0.6)
    return p.put(front * gauss(x, 0.017) * gauss(z - 1.630, 0.011), PINK)


M.add('head', skull(HEAD, relief, 1.500, 1.770, lambda u: turn(u) - 0.55 * np.sin(turn(u))), 14, (HEAD_Z - 1.500) / 0.270, (100, 76), paint_head, bc.rigid('head'), ao=0.1)


def teeth(u, v, fine):
    """The two front teeth as one small block."""
    k = np.linspace(0, 1, 5)
    return xyz(np.interp(u, k, [-1, 1, 1, -1, -1]) * 0.017, np.interp(u, k, [-1, -1, 1, 1, -1]) * 0.014 - 0.198 + 0.006 * v, 1.596 - 0.036 * v)


M.add('teeth', teeth, 4, 1, (8, 8), flat(0xf6efdc), bc.rigid('head'), ao=0)
M.add('ear', tube([(0.212, 0.030, 1.772), (0.212, 0.010, 1.772), (0.212, -0.012, 1.772)], [(0.001, 0.001), (0.060, 0.056), (0.001, 0.001)], (0, 0, 1)), 7, 2, (16, 12), 
      lambda u, v, P, N: Paint(u.shape, FUR).put(v > 0.76, 0x8a5a3a), bc.rigid('head'), mirror=True, ao=0.2)

# ---- kabuto: bowl, neck guard and crescent
BOWL_Z, BOWL_H = 1.712, 0.118


def bowl(u, v, fine):
    a = v * PI / 2
    return ring(turn(u), 0.176 * np.cos(a) ** 0.7, 0.172 * np.cos(a) ** 0.7, 0.002, BOWL_Z + BOWL_H * np.sin(a))


M.add('bowl', bowl, 10, [0, 0.36, 0.70, 1.0], (60, 26), lambda u, v, P, N: Paint(u.shape, LACQUER_LIGHT).put(v < 0.2, LACQUER), bc.rigid('head'))


def guard(u, v, fine):
    gap = 1.32 + 0.06 * v
    t = gap + u * (2 * PI - 2 * gap)
    return ring(t, 0.168 + 0.190 * v, 0.162 + 0.180 * v, 0.004 + 0.02 * v, 1.735 - 0.135 * v ** 1.2)


M.add('guard', guard, 10, 2, (84, 30), lambda u, v, P, N: Paint(u.shape, LACQUER).put(v > 0.5, LACQUER_LIGHT), bc.rigid('head'), closed=False, axis=lambda P: np.array([0, 0, 1.60]))
M.add('crest', tube([(-0.185, -0.140, 1.838), (-0.118, -0.184, 1.775), (0, -0.196, 1.745), (0.118, -0.184, 1.775), (0.185, -0.140, 1.838)],
                    [(0.001, 0.001), (0.010, 0.031), (0.012, 0.042), (0.010, 0.031), (0.001, 0.001)], (0, 0, 1)), 4, 6, (20, 44), flat(GOLD), bc.rigid('head'), ao=0.2)

result = M.finish()
