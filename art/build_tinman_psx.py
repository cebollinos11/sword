"""
Generates the TinMan Body, made as a PlayStation character (Metal Gear Solid's level of detail): a walking furnace, a pot-bellied
stove with a glowing grate, a bent chimney over his right shoulder, one giant arm and an iron funnel for a hat.

    python art/build_tinman_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('tinman_psx', ps1=True)

SOOT, IRON, COPPER, EMBER, DARK = 0x3d3a40, 0x85868e, 0xb06a3c, 0xff7d1a, 0x17141a


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def loft(rows, ref, sup=2.0, phase=0.0):
    """
    Riveted sheet iron: straight between rings, unlike `tube`, so that it stays angular. `rows`: (centre, radius across, radius toward
    `ref`[, axis]); an axis is worked out from the neighbours when it is not given. The rings lie evenly along v.
    """
    C = np.array([r[0] for r in rows], float)
    k = np.linspace(0, 1, len(rows))
    S, W = [], []
    for i, r in enumerate(rows):
        a = np.array(r[3], float) if len(r) > 3 else C[min(i + 1, len(C) - 1)] - C[max(i - 1, 0)]
        a = a / np.linalg.norm(a)
        w = np.array(ref, float) - a * (a @ np.array(ref, float))
        w /= np.linalg.norm(w)
        S.append(np.cross(w, a) * r[1])
        W.append(w * r[2])
    S, W = np.array(S), np.array(W)
    at = lambda A, v: np.stack([np.interp(v, k, A[:, i]) for i in range(3)], -1)

    def fn(u, v, fine):
        a = u * 2 * PI + phase
        c, s = np.cos(a), np.sin(a)
        q = (np.abs(c) ** sup + np.abs(s) ** sup) ** (-1 / sup)
        return at(C, v) + at(S, v) * (c * q)[..., None] + at(W, v) * (s * q)[..., None]

    return fn


def on_right(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1, 1, 1])


def right_weights(weights):
    def out(p):
        q = p.copy()
        q.x = -q.x
        return {(n[:-2] + '_R' if n.endswith('_L') else n): w for n, w in weights(q).items()}
    return out


# ---- the boiler: a pot belly, its front black iron, its back enamelled in the Team colour
BOILER = [  # z: half width, half depth, y of the middle
    (0.95, 0.100, 0.090, 0.010), (1.035, 0.205, 0.178, 0.020), (1.08, 0.280, 0.245, 0.036), (1.20, 0.305, 0.268, 0.044), (1.34, 0.262, 0.230, 0.036),
    (1.47, 0.180, 0.155, 0.020), (1.565, 0.098, 0.102, 0.0)]
BZ = np.array([r[0] for r in BOILER])
EDGE = 1.75  # radians from the front to where the enamel begins


def boiler_at(t, z):
    rx, ry, y0 = (np.interp(z, BZ, [r[i] for r in BOILER]) for i in (1, 2, 3))
    return ring(t, rx, ry, y0, z)


def boiler_weights(p):
    return bc.trunk_weights(p, waist=(1.02, 1.14), neck=(2, 3))


def zs(v):
    return np.interp(v, np.linspace(0, 1, len(BZ)), BZ)


def paint_boiler(u, v, P, N):
    return Paint(u.shape, SOOT).put(np.abs(P[..., 2] - 1.415) < 0.022, COPPER)


INSIDE = lambda P: np.array([0, 0.03, 1.22])
M.add('boiler', lambda u, v, fine: boiler_at((u - 0.5) * 2 * EDGE, zs(v)), 7, 6, (76, 50), paint_boiler, boiler_weights, closed=False, axis=INSIDE)
M.add('boilerBack', lambda u, v, fine: boiler_at(EDGE + u * 2 * (PI - EDGE), zs(v)), 5, 6, (50, 44), lambda u, v, P, N: Paint(u.shape, TEAM).mul(0.80 + 0.22 * sm(1.0, 1.3, P[..., 2])),
      boiler_weights, closed=False, team=True, axis=INSIDE)

# ---- the grate: an arched door standing off the belly, flat ember behind three thick bars
HALF, LOW, SQUARE, ARCH = 0.108, 1.095, 0.115, 0.100  # half width, its foot, the height of its upright sides and of the arch over them


def on_belly(x, z, out):
    P = boiler_at(np.arcsin(np.clip(x / 0.305, -1, 1)), z)
    P[..., 1] -= out
    return P


def frame(u, v, fine):
    """The copper surround, a flat arched hoop."""
    k = np.array([0, 0.14, 0.32, 0.41, 0.5, 0.59, 0.68, 0.86, 1.0])
    x = np.interp(u, k, np.array([0, 1, 1, 0.72, 0, -0.72, -1, -1, 0])) * HALF
    z = LOW + np.interp(u, k, np.array([0, 0, SQUARE, SQUARE + 0.74 * ARCH, SQUARE + ARCH, SQUARE + 0.74 * ARCH, SQUARE, 0, 0]))
    grow = np.interp(v, [0, 0.3, 0.8, 1], [1.30, 1.24, 1.0, 0.98])
    mid = LOW + 0.5 * (SQUARE + ARCH)
    return on_belly(x * grow, mid + (z - mid) * grow, np.interp(v, [0, 0.3, 0.8, 1], [-0.015, 0.034, 0.034, 0.005]))


def ember(u, v, fine):
    a = np.abs(u - 0.5) * 2
    return on_belly((u - 0.5) * 2 * HALF * 1.02, LOW + v * (SQUARE + ARCH * np.interp(a, [0, 0.72, 1], [1, 0.74, 0])), 0.012)


def paint_ember(u, v, P, N):
    return Paint(u.shape, EMBER).put(np.abs(np.abs(u - 0.5) - 0.25) < 0.062, DARK).put(np.abs(u - 0.5) < 0.062, DARK)


M.add('frame', frame, [0, 0.14, 0.32, 0.41, 0.5, 0.59, 0.68, 0.86, 1.0], [0, 0.3, 0.8, 1], (40, 10), flat(COPPER), boiler_weights, axis=lambda P: np.array([0, 0.03, 1.2]), ao=0.3)
M.add('ember', ember, [0, 0.14, 0.5, 0.86, 1], 2, (48, 40), paint_ember, boiler_weights, closed=False, axis=lambda P: np.array([0, 0.03, 1.2]), ao=0.0)

# ---- the enamel apron: one plate before and one behind, hips to knee
PLATE = [(1.065, 0.172, 0.150, 0.022), (0.94, 0.226, 0.204, 0.020), (0.76, 0.256, 0.232, 0.015), (0.54, 0.292, 0.268, 0.010)]


def plate(mid, half):
    def fn(u, v, fine):
        z = 1.065 - v * 0.525
        rx, ry, y0 = (np.interp(-z, [-r[0] for r in PLATE], [r[i] for r in PLATE]) for i in (1, 2, 3))
        t = (u - 0.5) * 2 * half * (1 + 0.10 * v)
        return ring(mid + t, rx, ry, y0, z + 0.09 * v * np.abs(u - 0.5) * 2)
    return fn


def paint_plate(u, v, P, N):
    return Paint(u.shape, TEAM).mul(1.0 - 0.28 * sm(0.3, 1.0, v))


for name, mid in (('apron', 0.0), ('apronBack', PI)):
    M.add(name, plate(mid, 1.02), 4, 4, (48, 48), paint_plate, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0.0, 0.8]))

# ---- legs: stovepipes, and big square feet


def paint_leg(u, v, P, N):
    return Paint(u.shape, IRON).put((P[..., 2] > 0.56) | (P[..., 2] < 0.17), SOOT)


M.add('leg', loft([((0.10, 0, 1.00), 0.07, 0.07), ((0.105, 0, 0.80), 0.086, 0.090), ((0.105, 0, 0.60), 0.076, 0.080), ((0.105, 0, 0.50), 0.092, 0.096), ((0.105, 0.004, 0.28), 0.100, 0.104),
                   ((0.105, 0.0, 0.09), 0.072, 0.072)], (0, 1, 0)), 6, 5, (32, 56), paint_leg, bc.leg_weights, mirror=True)
M.add('foot', loft([((0.112, 0.121, 0.060), 0.001, 0.001, (0, -1, 0)), ((0.112, 0.120, 0.060), 0.076, 0.060, (0, -1, 0)), ((0.112, 0.0, 0.066), 0.088, 0.064, (0, -1, 0)), ((0.115, -0.13, 0.050), 0.096, 0.048, (0, -1, 0)),
                    ((0.115, -0.200, 0.036), 0.086, 0.034, (0, -1, 0)), ((0.115, -0.202, 0.036), 0.001, 0.001, (0, -1, 0))], (0, 0, 1), sup=6, phase=PI / 4), 4, 5, (28, 32), flat(SOOT), bc.foot_weights, mirror=True)

# ---- his left arm: the giant one


def paint_big(u, v, P, N):
    return Paint(u.shape, IRON).put(P[..., 0] > 0.68, COPPER).put(P[..., 0] < 0.475, SOOT)


M.add('bigArm', loft([((0.16, 0, 1.51), 0.070, 0.070), ((0.34, 0, 1.52), 0.066, 0.066), ((0.47, 0, 1.52), 0.066, 0.066), ((0.505, 0, 1.52), 0.096, 0.096), ((0.68, 0, 1.52), 0.124, 0.124),
                      ((0.735, 0, 1.52), 0.124, 0.124), ((0.745, 0, 1.52), 0.02, 0.02)], (0, 0, 1)), 7, 6, (40, 60), paint_big, arm_weights, mirror=False)


def pauldron(u, v, fine):
    """A great ball over the shoulder, flatter underneath."""
    k = np.linspace(0, 1, 5)
    x = np.interp(v, k, [0.115, 0.150, 0.265, 0.395, 0.435])
    r = np.interp(v, k, [0.001, 0.155, 0.205, 0.175, 0.060])
    t = turn(u)
    return xyz(x + 0.0 * u, 0.012 + r * 0.98 * np.sin(t), 1.515 + r * np.cos(t) * np.where(np.cos(t) < 0, 0.72, 1.0))


M.add('pauldron', pauldron, 8, 4, (56, 40), lambda u, v, P, N: Paint(u.shape, TEAM).mul(1.02 - 0.2 * sm(0.6, 0.95, v)),
      lambda p: bc.blend({'spine': 1}, {'upperArm_L': 1}, 0.55 + 0.35 * bc.smooth(0.10, 0.20, p.x)), team=True)

# ---- his right arm: a thin piston


def paint_piston(u, v, P, N):
    x = np.abs(P[..., 0])
    return Paint(u.shape, SOOT).put(x > 0.545, IRON).put(x > 0.70, COPPER)


M.add('piston', on_right(loft([((0.08, 0, 1.475), 0.050, 0.050), ((0.24, 0, 1.52), 0.062, 0.062), ((0.46, 0, 1.52), 0.048, 0.048), ((0.545, 0, 1.52), 0.052, 0.052), ((0.555, 0, 1.52), 0.030, 0.030),
                              ((0.70, 0, 1.52), 0.030, 0.030), ((0.71, 0, 1.52), 0.046, 0.046), ((0.77, 0, 1.52), 0.040, 0.040)], (0, 0, 1))), 6, 7, (28, 56), paint_piston, right_weights(arm_weights))


def fist(size):
    """`Model.mitts`, one hand and its size: a block of fingers round the grip, and a thumb."""
    at = lambda p: (GRIP[0] + (p[0] - GRIP[0]) * size, p[1] * size, GRIP[1] + (p[2] - GRIP[1]) * size)
    thick = lambda rs: [(a * size, b * size) for a, b in rs]
    path = [(0.755, 0, 1.522), (0.785, 0, 1.543), (0.815, 0, 1.549), (0.840, 0, 1.530), (0.836, 0, 1.502), (0.812, 0, 1.493)]
    return (tube([at(p) for p in path], thick([(0.024, 0.020), (0.036, 0.016), (0.040, 0.013), (0.038, 0.012), (0.035, 0.011), (0.030, 0.006)]), (0, 0, 1), sup=4),
            tube([at(p) for p in [(0.782, -0.028, 1.535), (0.798, -0.048, 1.512), (0.822, -0.042, 1.494)]], thick([(0.012, 0.012), (0.012, 0.011), (0.004, 0.004)]), (0, 1, 0.3)))


for name, size, side, weights in (('fist', 1.45, lambda f: f, bc.rigid('hand_L')), ('hand', 1.05, on_right, bc.rigid('hand_R'))):
    fingers, thumb = fist(size)
    M.add(name, side(fingers), 6, 5, (20, 30), flat(SOOT), weights, ao=0)
    M.add(name + 'Thumb', side(thumb), 4, 2, (10, 12), flat(SOOT), weights, ao=0)

# ---- the chimney: out of his back, bent up over the right shoulder
UP = (0, 0, 1)
M.add('chimney', loft([((-0.100, 0.170, 1.33), 0.074, 0.074, (-0.6, 0.35, 0.7)), ((-0.275, 0.262, 1.545), 0.074, 0.074, (-0.3, 0.15, 1)), ((-0.285, 0.265, 1.745), 0.074, 0.074, UP), ((-0.285, 0.265, 1.747), 0.100, 0.100, UP),
                       ((-0.285, 0.265, 1.825), 0.100, 0.100, UP), ((-0.285, 0.265, 1.826), 0.074, 0.074, UP), ((-0.285, 0.265, 1.77), 0.001, 0.001, UP)], (0, 1, 0)), 7, 6, (44, 56),
      lambda u, v, P, N: Paint(u.shape, COPPER).put(v > 0.45, SOOT).put(v > 0.84, DARK), lambda p: {'spine': 1.0}, ao=0.6)

# ---- head: an iron pot with a dark slit, under an iron funnel
HEAD = profile([(1.535, 0.085, 0.090, 0.0), (1.63, 0.106, 0.118, -0.004), (1.69, 0.104, 0.114, 0.0), (1.745, 0.092, 0.092, -0.008)])


def head(u, v, fine):
    z = 1.535 + v * 0.21
    rx, ry, y0 = HEAD(z)
    return ring(turn(u), rx, ry, y0, z)


def paint_head(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < 0
    p = Paint(u.shape, IRON)
    p.put(front * (np.abs(z - 1.680) < 0.021) * (x < 0.082), DARK)
    return p.put(front * gauss(x - 0.040, 0.017) * gauss(z - 1.680, 0.012), EMBER)


M.add('head', head, 8, [0, 0.43, 0.70, 1], (72, 40), paint_head, bc.rigid('head'), ao=0.2)
LEAN = np.array([0.10, 0.17, 1.0]) / np.linalg.norm([0.10, 0.17, 1.0])
stem = lambda k: tuple(np.array([0, 0.002, 1.722]) + LEAN * k)
M.add('funnel', loft([(stem(0.012), 0.09, 0.09, LEAN), (stem(0), 0.118, 0.126, LEAN), (stem(0.018), 0.116, 0.124, LEAN), (stem(0.074), 0.036, 0.036, LEAN), (stem(0.113), 0.028, 0.028, LEAN), (stem(0.113), 0.001, 0.001, LEAN)], (0, 1, 0)),
      8, 5, (44, 36), lambda u, v, P, N: Paint(u.shape, IRON).put(v < 0.40, COPPER), bc.rigid('head'), axis=lambda P: np.array(stem(0.02)), ao=0.4)

result = M.finish()
