"""
Generates the Wraith Body, made as a PlayStation character (Metal Gear Solid's level of detail): "the Gibbeted", the ghost of a hanged
man, an empty hood lolling in the iron gibbet cage he still carries, over a Team-coloured shroud that falls to rags and has no feet.

    python art/build_wraith_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('wraith_psx', ps1=True)

GREY, BONE, IRON = 0x7a8083, 0xb9bbae, 0x4e3d38
VOID, TEAL = 0x0b1013, 0x58e6d6
HEAD = bc.rigid('head')


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def steps(v, rows):
    """Rows of numbers, evenly spaced over v, joined by straight lines: angular on purpose."""
    k, rows = np.linspace(0, 1, len(rows)), np.array(rows, float)
    return [np.interp(v, k, rows[:, i]) for i in range(rows.shape[1])]


def zigzag(u, n):
    """0 at the seam and between `n` points, 1 at each point."""
    return 1 - np.abs(1 - 2 * ((u * n) % 1.0))


# ---- the hood, hanging to one side as from a broken neck, and the dark inside it
LOLL = 0.20


def loll(P):
    x, z = P[..., 0], P[..., 2] - 1.62
    return xyz(x * math.cos(LOLL) + z * math.sin(LOLL) - 0.012, P[..., 1], 1.62 + z * math.cos(LOLL) - x * math.sin(LOLL))


HOOD = [  # from inside, round the rim, to the tail behind: y, half width, up, down, z of the middle, how far the top juts forward
    (-0.020, 0.064, 0.086, 0.100, 1.685, 0.0), (-0.112, 0.072, 0.094, 0.110, 1.685, 0.045), (-0.100, 0.092, 0.112, 0.125, 1.685, 0.045),
    (0.010, 0.112, 0.114, 0.130, 1.680, 0.0), (0.095, 0.082, 0.070, 0.110, 1.675, 0.0), (0.190, 0.002, 0.002, 0.002, 1.640, 0.0)]


def hood(u, v, fine):
    y, w, up, down, z, jut = steps(v, HOOD)
    c, s = np.cos(turn(u)), np.sin(turn(u))
    return loll(xyz(w * s * (1 - 0.42 * np.clip(c, 0, 1)), y - jut * c, z + np.where(c > 0, up, down) * c))


def paint_hood(u, v, P, N):
    return Paint(u.shape, GREY).put(v < 0.21, VOID)


M.add('hood', hood, 8, 5, (72, 60), paint_hood, HEAD, axis=lambda P: np.array([0, 0.02, 1.68]), ao=0.5)


def dark(u, v, fine):
    return loll(xyz((u - 0.5) * 0.145 * np.interp(v, [0, 0.3, 0.72, 1], [0.2, 0.9, 0.8, 0.3]), -0.052 + 0 * u, 1.580 + v * 0.200))


def paint_dark(u, v, P, N):
    x, z = np.abs(u - 0.5) * 0.145 * np.interp(v, [0, 0.3, 0.72, 1], [0.2, 0.9, 0.8, 0.3]), 1.580 + v * 0.200
    lid = z - 1.702 - 0.30 * (x - 0.028)
    p = Paint(u.shape, VOID)
    p.put(gauss(x - 0.028, 0.026) * gauss(lid, 0.020), 0x1f7f7c, 0.75)
    return p.put(np.clip(1.5 * gauss(x - 0.028, 0.0145) * gauss(lid, 0.0095), 0, 1), TEAL)


M.add('dark', dark, 2, [0, 0.3, 0.72, 1.0], (48, 60), paint_dark, HEAD, closed=False, axis=lambda P: np.array([0, 0.5, 1.68]), ao=0)

# ---- the gibbet cage
CAGE = [(0.055, 1.806), (0.175, 1.785), (0.248, 1.718), (0.268, 1.655), (0.250, 1.590)]  # a bar's radius and height, top to bottom
CY = 0.012
SQUARE = [(1, 1), (-1, 1), (-1, -1), (1, -1), (1, 1)]


def bar(angle):
    def fn(u, v, fine):
        a, b = steps(u, SQUARE)
        r, z = steps(v, CAGE)
        r, z = r + 0.008 * b * sm(0.0, 0.7, v), z + 0.008 * b * sm(0.9, 0.2, v)
        side = a * 0.017
        return xyz(r * math.sin(angle) + side * math.cos(angle), CY - r * math.cos(angle) + side * math.sin(angle), z - 0.10 * r * math.cos(angle) * v)
    return fn


def hoop(radius, z, high, thick, tilt=0.0):
    def fn(u, v, fine):
        a, b = steps(v, SQUARE)
        return ring(turn(u), radius + a * thick, radius + a * thick, CY, z + b * high - tilt * radius * np.cos(turn(u)))
    return fn


for i, deg in enumerate((32, 90, 148)):
    M.add(f'bar{i}', bar(math.radians(deg)), 4, 4, (16, 30), flat(IRON), HEAD, mirror=True, ao=0.4)
M.add('hoop', hoop(0.254, 1.588, 0.021, 0.011, 0.10), 12, 4, (60, 16), flat(IRON), HEAD, ao=0.4, axis=lambda P: ring(np.arctan2(P[..., 0], CY - P[..., 1]), 0.254, 0.254, CY, 1.588 - 0.10 * (CY - P[..., 1])))
M.add('crown', hoop(0.056, 1.808, 0.013, 0.010), 6, 4, (30, 14), flat(IRON), HEAD, ao=0.4, axis=lambda P: ring(np.arctan2(P[..., 0], CY - P[..., 1]), 0.056, 0.056, CY, 1.808))


def link(middle, along, across):
    """One link of the broken chain."""
    middle, along, across = (np.array(q, float) for q in (middle, along, across))
    along /= np.linalg.norm(along)
    up = np.cross(along, across)

    def fn(u, v, fine):
        c, s, a, b = np.cos(turn(u)), np.sin(turn(u)), np.cos(v * 2 * PI), np.sin(v * 2 * PI)
        return middle + along * (c * (0.050 + 0.011 * a))[..., None] + across * (s * (0.028 + 0.011 * a))[..., None] + up * (0.010 * b)[..., None]
    return fn, lambda P: middle + along * (0.050 * np.cos(U := np.arctan2((P - middle) @ across / 0.028, (P - middle) @ along / 0.050)))[..., None] + across * (0.028 * np.sin(U))[..., None]


for i, q in enumerate([((0, 0.105, 1.826), (0, 1, -0.05), (1, 0, 0)), ((0, 0.178, 1.795), (0, 1, -0.9), (0, 0.669, 0.743)), ((0.004, 0.232, 1.722), (0.1, 0.25, -1), (0.995, 0, 0.0995))]):
    fn, axis = link(*q)
    M.add(f'link{i}', fn, 6, 3, (20, 10), flat(IRON), HEAD, axis=axis, ao=0.3)

# ---- the shroud (Team colour): narrow at the waist, then long ragged strips, tapering and trailing behind
SHROUD = profile([  # z: half width, half depth, y of the middle
    (0.03, 0.125, 0.110, 0.140), (0.30, 0.185, 0.155, 0.075), (0.55, 0.212, 0.176, 0.026), (0.80, 0.180, 0.145, 0.006), (0.98, 0.142, 0.110, 0.0), (1.12, 0.098, 0.076, 0.0),
    (1.28, 0.124, 0.088, 0.0), (1.42, 0.160, 0.098, 0.0), (1.53, 0.140, 0.070, 0.004)])
TIPS = 7
LONG = np.array([0.12, 0.05, 0.40, 0.05, 0.24, 0.08, 0.30])  # how high each strip ends
HIGH = np.array([0.56, 0.72, 0.64, 0.80, 0.66, 0.78, 0.60, 0.56])  # how high it is torn, before each


def hem(u):
    i = np.clip((u * TIPS).astype(int), 0, TIPS - 1)
    f = u * TIPS - i
    return np.where(f < 0.5, HIGH[i] + (LONG[i] - HIGH[i]) * 2 * f, HIGH[i + 1] + (LONG[i] - HIGH[i + 1]) * 2 * (1 - f))


SHROUD_Z = [1.53, 1.42, 1.27, 1.12, 0.98, 0.86]


def shroud(u, v, fine):
    z = np.where(v < 0.625, np.interp(v / 0.625, np.linspace(0, 1, 6), SHROUD_Z), 0.86 + (v - 0.625) / 0.375 * (hem(u) - 0.86))
    rx, ry, y0 = SHROUD(z)
    fold = 0.034 * sm(1.0, 0.6, z) * (zigzag(u, TIPS) - 0.5)
    return ring(turn(u), rx + fold, ry + fold, y0, z)


def paint_shroud(u, v, P, N):
    p = Paint(u.shape, TEAM_LIGHT).mul(0.80 + 0.12 * zigzag(u, TIPS) * sm(1.1, 0.8, P[..., 2]))
    return p.mul(1 - 0.45 * sm(0.60, 0.05, P[..., 2]))


M.add('shroud', shroud, 2 * TIPS, 7, (104, 90), paint_shroud, robe_weights, team=True)

# a grey under-shroud, whose points show in the tears


def under(u, v, fine):
    z = 0.90 - v * (0.90 - (0.25 + 0.27 * zigzag(u, TIPS)))
    rx, ry, y0 = SHROUD(z)
    return ring(turn(u), rx - 0.055, ry - 0.070, y0, z)


M.add('under', under, 2 * TIPS, 3, (60, 30), lambda u, v, P, N: Paint(u.shape, GREY).mul(1 - 0.35 * v), robe_weights, ao=0.5)

# ---- a ragged grey cowl on the shoulders
COWL = [(0.070, 0.070, 1.625), (0.115, 0.098, 1.585), (0.168, 0.112, 1.560), (0.182, 0.124, 1.520)]


def cowl(u, v, fine):
    rx, ry, z = steps(v, COWL)
    t = turn(u)
    return ring(t, rx, ry, 0.005, z - 0.20 * sm(0.66, 1.0, v) * zigzag((u + 1 / 12) % 1.0, 6) * np.abs(np.cos(t)) ** 3)


def cowl_weights(p):
    side = 'L' if p.x > 0 else 'R'
    return bc.blend(bc.trunk_weights(p, neck=(1.585, 1.68)), {f'upperArm_{side}': 1}, bc.smooth(0.10, 0.22, abs(p.x)) * 0.25)


M.add('cowl', cowl, 12, 3, (64, 36), lambda u, v, P, N: Paint(u.shape, GREY).mul(1 - 0.18 * v), cowl_weights)

# ---- bony forearms out of long hanging sleeves
M.add('arm', tube([(0.45, 0, 1.51), (0.51, 0, 1.512), (0.59, 0, 1.52), (0.775, 0, 1.522)], [(0.018, 0.018), (0.024, 0.024), (0.028, 0.026), (0.016, 0.018)], (0, 0, 1)), 5, 3,
      (18, 36), flat(BONE), arm_weights, mirror=True)
M.mitts(flat(BONE))
SLEEVE = [(0.13, 0.034, 0.022, 0.045), (0.30, 0.050, 0.050, 0.055), (0.47, 0.060, 0.054, 0.085), (0.60, 0.060, 0.050, 0.150)]  # x, half depth, up, down


def sleeve(u, v, fine):
    x, d, up, down = steps(v, SLEEVE)
    c, s = np.cos(turn(u)), np.sin(turn(u))
    rag = sm(0.66, 1.0, v) * (0.10 * zigzag(u, 4) - 0.05)
    return xyz(x + rag * (c > -0.5), d * s, 1.52 + np.where(c > 0, up, down + 1.3 * np.abs(rag) * (c < -0.8)) * c)


M.add('sleeve', sleeve, 8, [0, 0.33, 0.56, 0.72, 1.0], (56, 44), lambda u, v, P, N: Paint(u.shape, TEAM).mul(1 - 0.35 * sm(0.4, 1.0, v)), arm_weights, mirror=True, team=True)

result = M.finish()
