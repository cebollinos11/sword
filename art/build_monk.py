"""
Generates the Monk Body: a faceless wandering beggar in the manner of a komuso, his whole head under a great basket hat of woven straw,
one lean arm bare, the other in a wide sleeve, a Team-coloured kesa wrapped over an ochre robe, and a string of giant prayer beads.

    python art/build_monk.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('monk')
add = M.add

# ---- colours (sRGB)
STRAW, STRAW_DARK, STRAW_LIGHT, STRAW_GAP = 0xd9b56c, 0x9a7038, 0xf6e0a2, 0x543a1c
OCHRE, OCHRE_DARK, OCHRE_LIGHT = 0x96683a, 0x543620, 0xc09460
SKIN, SKIN_DARK = 0xc48f69, 0x7c4c37
WOOD, WOOD_DARK, WOOD_LIGHT = 0x84402a, 0x341610, 0xc87a50
ROPE, ROPE_DARK = 0xc2aa7e, 0x5c472c
LINEN, LINEN_DARK = 0xa89c84, 0x5c5140
SLOT, MUD = 0x140e0a, 0x54473a
UP = np.array([0, 0, 1.0])


def right(fn):
    """A piece authored on the left, on his right side only."""
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1, 1, 1])


def right_weights(weights):
    def out(p):
        q = p.copy()
        q.x = -q.x
        return {n[:-2] + '_R' if n.endswith('_L') else n: w for n, w in weights(q).items()}
    return out


def at(p):
    """The weights of the robe at `p`, for something hung there that must not bend."""
    w = robe_weights(Vector(p))
    return lambda q: w


def turned(centre, axis_z, spin=0.0):
    """A frame at `centre` whose own upright lies along `axis_z`: maps local points (..., 3) to the body."""
    c, k = np.array(centre, float), np.array(axis_z, float) / np.linalg.norm(axis_z)
    a = np.cross(k, [0.0, 1.0, 0.0])
    a = a / np.linalg.norm(a)
    b = np.cross(k, a)
    a, b = a * math.cos(spin) + b * math.sin(spin), b * math.cos(spin) - a * math.sin(spin)
    return lambda q: c + q[..., :1] * a + q[..., 1:2] * b + q[..., 2:] * k


def twisted(p, s, across, dark=ROPE_DARK):
    """Laid rope: slanting strands (`s` counts them along it, `across` 0..1 round it)."""
    q = (s + across) % 1.0
    p.put(sm(0.20, 0.02, np.minimum(q, 1 - q)), dark, 0.85)
    return p.put(gauss(q - 0.45, 0.16), 0xe8d6ac, 0.45)


# ================================================================ the trunk: bare on his right
TRUNK_ROWS = [  # z: half width, half depth, y of the middle
    (1.00, 0.138, 0.100, 0.0), (1.14, 0.140, 0.099, 0.0), (1.28, 0.160, 0.112, 0.0), (1.40, 0.184, 0.122, 0.0), (1.48, 0.180, 0.104, 0.006),
    (1.535, 0.140, 0.074, 0.010), (1.570, 0.068, 0.056, 0.010), (1.66, 0.050, 0.050, 0.004)]
TRUNK = profile(TRUNK_ROWS)
TRUNK_Z = np.array([1.14, 1.21, 1.28, 1.34, 1.385, 1.43, 1.48, 1.535, 1.570, 1.66])


def wrap_top(t):
    """The upper edge of the kesa round the body: up by the neck on his left, under the armpit on his right."""
    return 1.255 + 0.310 * sm(-0.95, 0.55, np.sin(t))


def trunk(u, v, fine):
    z, t = 1.14 + v * 0.52, turn(u)
    rx, ry, y0 = TRUNK(z)
    x = np.sin(t) * rx  # his right is -x
    front, back = sm(0.0, 0.5, np.cos(t)), sm(0.0, -0.5, np.cos(t))
    d = -0.022 * sm(0.1, 0.5, np.sin(t)) * sm(1.62, 1.57, z)  # well inside the kesa on his left
    pec = sm(1.362, 1.395, z + 0.10 * np.abs(x + 0.085)) * sm(1.50, 1.44, z)
    d = d + 0.011 * front * pec * gauss(x + 0.085, 0.062) - 0.006 * front * gauss(x, 0.018) * sm(1.24, 1.34, z) * sm(1.54, 1.48, z)
    d = d + 0.008 * back * gauss(x + 0.090, 0.050) * gauss(z - 1.42, 0.055) - 0.007 * back * gauss(x, 0.020)
    if fine:
        d = d + 0.007 * front * gauss(z - 1.520 - 0.10 * np.abs(x), 0.008) * sm(0.02, 0.05, np.abs(x))  # collarbone
        d = d - 0.004 * front * gauss(z - 1.374 + 0.10 * np.abs(x + 0.085), 0.006) * gauss(x + 0.085, 0.06)
        for i in range(4):  # ribs
            d = d - 0.0032 * gauss(z - 1.345 + 0.030 * i + 0.25 * np.cos(t) * 0.12, 0.006) * gauss(np.sin(t) + 0.85, 0.30)
        d = d + 0.0012 * noise(xyz(x, np.cos(t) * 0.1, z), 60)
    return ring(t, rx + d, ry + d, y0, z)


def paint_skin(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P)
    return p.put(sm(0.9, 1.3, noise(P, 90)), SKIN_DARK, 0.30)


def paint_trunk(u, v, P, N):
    x, z, t = P[..., 0], P[..., 2], turn(u)
    p = paint_skin(u, v, P, N)
    front = P[..., 1] < 0
    p.put(front * gauss(z - 1.374 + 0.10 * np.abs(x + 0.085), 0.010) * gauss(x + 0.085, 0.06), SKIN_DARK, 0.55)
    p.put(front * gauss(x, 0.010) * sm(1.24, 1.34, z) * sm(1.54, 1.48, z), SKIN_DARK, 0.40)
    p.put(front * (np.hypot(x + 0.098, z - 1.392) < 0.0085), 0x7e4436, 0.85)
    p.put(front * gauss(z - 1.508 - 0.10 * np.abs(x), 0.007) * sm(0.02, 0.05, np.abs(x)), SKIN_DARK, 0.45)
    # An old scar across the ribs.
    s = z - 1.325 + 0.5 * (x + 0.10)
    p.put(front * (np.abs(s) < 0.0025) * (np.abs(x + 0.10) < 0.045), 0xe6bfa0, 0.9)
    p.put(sm(1.57, 1.60, z), 0x3a241a, 0.75)
    return cloth(p.put(z < wrap_top(t) + 0.004, OCHRE_DARK), P).c


add('trunk', trunk, 20, (TRUNK_Z - 1.14) / 0.52, (230, 180), paint_trunk, bc.trunk_weights)

# ================================================================ the kesa (Team colour) and the ochre robe under it
ROBE = profile([(0.20, 0.300, 0.285, 0.030), (0.45, 0.262, 0.240, 0.020), (0.80, 0.206, 0.172, 0.006), (1.00, 0.166, 0.128, 0.0), (1.06, 0.154, 0.116, 0.0),
                (1.14, 0.168, 0.126, 0.0)] + [(z, a + 0.022, b + 0.022, y) for z, a, b, y in TRUNK_ROWS[2:6]] + [(1.575, 0.088, 0.074, 0.010)])
WAIST = 1.065
ROBE_V = np.array([0, 0.09, 0.18, 0.27, 0.35, 0.40, 0.46, 0.55, 0.67, 0.79, 0.90, 1.0])


def folds(t, z):
    """The skirt's hanging folds, the same for both layers so that they never cross."""
    q = 7 * t + 0.9 * np.sin(2 * t + 0.7) + 0.6 * np.sin(z * 5)
    return sm(1.02, 0.50, z) * 0.021 * (0.8 + 0.3 * np.sin(2 * t + 2)) * (np.cos(q) + 0.18 * np.cos(2 * q + 1)), np.cos(q)


def robe_hem(t):
    return 0.545 - 0.195 * np.sin(t - 0.45) + 0.012 * np.cos(7 * t + 1)


def robe_z(u, v):
    t = turn(u)
    top = wrap_top(t)
    return np.where(v < 0.40, top + (WAIST - top) * v / 0.40, WAIST + (robe_hem(t) - WAIST) * (v - 0.40) / 0.60)


def robe(u, v, fine):
    t, z = turn(u), robe_z(u, v)
    d = folds(t, z)[0]
    up = sm(1.10, 1.17, z)
    drop = wrap_top(t) - z
    d = d + 0.006 * up * gauss(drop - 0.035, 0.030)  # the rolled edge of the wrap
    if fine:
        # Drawn slantwise over the chest, gathered into the rope, and creased where it swings.
        d = d + up * (0.0055 * np.cos(drop * 95 + 2.2 * np.sin(2 * t + 1)) + 0.004 * noise2(t * 3 + drop * 9, drop * 20, 3))
        d = d + 0.005 * (gauss(z - 1.135, 0.040) + gauss(z - 0.985, 0.055)) * np.cos(30 * t + 3 * np.sin(4 * t))
        d = d + 0.007 * sm(1.0, 0.7, z) * noise2(t * 5, z * 3, 7) + 0.003 * noise2(t * 13 + 4 * z, z * 9, 8)
    rx, ry, y0 = ROBE(z)
    return ring(t, rx + d, ry + d, y0, z)


def patchwork(p, P, a, b, size, rim):
    """
    A kesa's cloth: tall panels sewn edge to edge under darker strips, `a` counting the columns, `b` metres down them; `size` (width of a
    column, height of a panel in metres) and `rim` metres in from the edge of the cloth, which has a border of its own.
    """
    w, h = size
    col = np.floor(a)
    x = np.minimum(a - col, 1 - (a - col)) * w
    y = b / h + 0.37 * np.sin(col * 2.4) + 0.5 * (col % 2)
    row = np.floor(y)
    yy = np.minimum(y - row, 1 - (y - row)) * h
    p.mul(1 + 0.085 * np.sin(col * 5.1 + row * 8.7))
    e = np.minimum(x, yy)
    strip = e < 0.010
    p.put(strip, TEAM_DARK, 0.26).put(np.abs(e - 0.0105) < 0.0018, TEAM_DARK, 0.65)
    along = np.where(x < yy, b, (a - col) * w)
    p.put(stitches(along * 75, e - 0.0145, 0.0017, 0.5), TEAM_LIGHT, 0.75)
    hem = rim < 0.036
    p.put(hem, 0x8a8a8a).put(np.abs(rim - 0.036) < 0.0022, 0x505050, 0.8)
    p.put(hem & (np.abs(rim - 0.019) < 0.0095) & knot(along * 0 + b * 0 + a * w / 0.045, np.clip((rim - 0.0095) / 0.019, 0, 1)), TEAM_LIGHT, 0.75)
    return p.put(rim < 0.004, 0x505050, 0.7)


def paint_robe(u, v, P, N):
    t, z = turn(u), robe_z(u, v)
    p = Paint(u.shape, 0xd6d6d6)
    r = ROBE(z)[0]
    rim = np.minimum((wrap_top(t) - z) * 0.80, (z - robe_hem(t)) * 0.92)
    patchwork(p, P, u * 11 + 0.5, wrap_top(t) - z, (1.35 / 11, 0.205), rim)
    cloth(p, P, 0.07)
    p.mul(1 - 0.30 * sm(1.02, 0.6, z) * sm(0.2, -1.0, folds(t, z)[1]))
    return p.put(sm(0.62, 0.34, z + 0.09 * noise(P, 16) + 0.04 * noise(P, 60)), 0x6d6256, 0.42).c


add('robe', robe, 30, ROBE_V, (480, 400), paint_robe, robe_weights, team=True)


def under(u, v, fine):
    t = turn(u)
    hem = 0.285 + 0.018 * np.cos(7 * t + 0.5) + 0.012 * np.sin(3 * t)
    z = 0.90 + (hem - 0.90) * v
    d = folds(t, z)[0] - 0.019 - 0.004 * v
    if fine:
        d = d + 0.007 * noise2(t * 5, z * 3, 7) + 0.0035 * noise2(t * 15 + 4 * z, z * 9, 12)
    rx, ry, y0 = ROBE(z)
    return ring(t, rx + d, ry + d, y0, z)


def paint_ochre(u, v, P, N):
    p = cloth(Paint(u.shape, OCHRE), P, 0.10)
    p.put(sm(0.2, 1.1, fbm(P, 12)), OCHRE_LIGHT, 0.40).put(sm(0.3, 1.1, fbm(P + 4, 13)), OCHRE_DARK, 0.35)
    return p


def paint_under(u, v, P, N):
    t, z = turn(u), P[..., 2]
    p = paint_ochre(u, v, P, N)
    p.mul(1 - 0.32 * sm(0.2, -1.0, folds(t, z)[1]))
    off = (1 - v) * 0.60
    p.put(np.abs(off - 0.030) < 0.0025, OCHRE_DARK, 0.8).put(stitches(u * 90, off - 0.022, 0.0025), 0xe6bf80, 0.7)
    return dirt(p, P, 0.46, MUD, 0.6).c


add('under', under, 28, [0, 0.35, 0.68, 1.0], (400, 170), paint_under, robe_weights)


def collar(u, v, fine):
    """The edge of the ochre robe, a soft roll along the top of the kesa."""
    t = turn(v)
    z = wrap_top(t) + 0.008
    rx, ry, y0 = ROBE(z)
    a = u * 2 * PI
    k = 0.013 + (0.002 * np.cos(t * 40 + 3 * a) if fine else 0)
    # It lies on the skin inside the kesa and ends round the neck.
    return ring(t, rx - 0.013 + k * np.cos(a), ry - 0.013 + k * np.cos(a), y0, z + 1.35 * k * np.sin(a))


add('collar', collar, 4, 22, (34, 330), lambda u, v, P, N: paint_ochre(u, v, P, N).put(stitches(v * 110, np.cos(2 * PI * (u - 0.1)) - 0.6, 0.12), OCHRE_DARK, 0.6).c,
    bc.trunk_weights, axis=lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape))

# ================================================================ his left arm: a wide ochre sleeve, the kesa thrown over the shoulder
SLEEVE = profile([  # x: top and bottom (from the arm's middle), half depth
    (0.085, 0.030, 0.070, 0.055), (0.20, 0.056, 0.080, 0.070), (0.32, 0.056, 0.092, 0.072), (0.45, 0.054, 0.120, 0.076), (0.58, 0.056, 0.185, 0.084), (0.70, 0.062, 0.285, 0.098)])


def sleeve_at(x, a, fine, grow=0.0):
    up, down, deep = SLEEVE(x)
    c, s = np.cos(a), np.sin(a)
    low = sm(0.42, 0.68, x)
    d = grow + 0.006 * low * np.cos(5 * a + 9 * x)
    if fine:
        d = d + 0.0065 * noise2(x * 30 + 2.5 * s, 3 * c + 9, 31) * (0.5 + gauss(x - 0.50, 0.09)) + 0.004 * noise2(a * 2.6, x * 6, 33) * low
    half = (deep + d) * s * (1 - 0.38 * low * (c < 0) * c * c)
    return xyz(x - 0.035 * low * (c < 0) * c * c, half, 1.52 + np.where(c > 0, up + d, down + d) * c)


def sleeve(u, v, fine):
    out = v < 0.86
    x = 0.10 + np.where(out, v / 0.86, 1.0) * 0.60
    P = sleeve_at(x, turn(u), fine)
    k = sm(0.86, 1.0, v)[..., None]  # back in under the cuff
    return P * (1 - k) + (np.array([0.585, 0, 1.52]) + (P - np.array([0.70, 0, 1.52])) * np.array([1, 0.45, 0.35])) * k


def paint_sleeve(u, v, P, N):
    p = paint_ochre(u, v, P, N)
    off = (0.86 - v) / 0.86 * 0.60
    p.put((off > 0.0) & (off < 0.030), OCHRE_DARK, 0.8).put(stitches(u * 46, off - 0.040, 0.0025), 0xe6bf80, 0.7)
    p.put((off > 0.008) & (off < 0.026) & knot(u * 13, (off - 0.008) / 0.018), 0xd8b070, 0.8)
    return p.put(v > 0.865, 0x38241a, 0.9).c


SLEEVE_X = np.array([0.10, 0.20, 0.30, 0.40, 0.48, 0.56, 0.64, 0.70])
add('sleeve', sleeve, 14, np.concatenate([(SLEEVE_X - 0.10) / 0.60 * 0.86, [1.0]]), (260, 260), paint_sleeve, arm_weights)


def cape_end(a):
    return 0.355 + 0.020 * np.cos(3 * a + 0.5) - 0.045 * sm(0.2, -1.0, np.cos(a))


def cape(u, v, fine):
    a = turn(u)
    x = 0.055 + (cape_end(a) - 0.055) * v
    P = sleeve_at(np.maximum(x, 0.085), a, False, 0.016 + 0.010 * sm(0.4, 1.0, v) + 0.006 * v * np.cos(6 * a + 1) +
                  (0.006 * np.cos(x * 90 + 2 * np.sin(2 * a)) + 0.004 * noise2(a * 4, x * 20, 8) if fine else 0))
    P[..., 0] = np.broadcast_to(x, P.shape[:-1])
    return P


def paint_cape(u, v, P, N):
    a = turn(u)
    p = Paint(u.shape, 0xd6d6d6)
    patchwork(p, P, u * 4 + 0.5, v * 0.30 + 0.03, (0.12, 0.17), (1 - v) * 0.30)
    return cloth(p, P, 0.07).c


add('cape', cape, 14, [0, 0.25, 0.5, 0.75, 1.0], (270, 140), paint_cape, arm_weights, team=True)

# ================================================================ arms
ARM = tube([(0.085, 0.004, 1.480), (0.135, 0.002, 1.500), (0.185, 0, 1.516), (0.245, 0, 1.524), (0.310, 0, 1.522), (0.37, 0, 1.521), (0.44, 0, 1.52), (0.50, 0.002, 1.52),
            (0.545, 0, 1.52), (0.60, 0, 1.52), (0.68, 0, 1.521), (0.74, 0, 1.522), (0.785, 0, 1.524)],
           [(0.052, 0.064), (0.064, 0.072), (0.070, 0.073), (0.068, 0.069), (0.055, 0.056), (0.055, 0.057), (0.047, 0.047), (0.038, 0.040),
            (0.047, 0.044), (0.049, 0.045), (0.040, 0.035), (0.030, 0.026), (0.029, 0.023)], (0, 0, 1))


def muscles(u, v, P, fine):
    """Lean: grooves round the deltoid, between biceps and triceps, down the forearm; cords and veins."""
    x, a = P[..., 0], u * 2 * PI  # a: 0 behind, pi/2 on top, pi in front, 3/2 pi below
    g = lambda at, w: gauss((a - at + PI) % (2 * PI) - PI, w)
    win = lambda lo, hi, s=0.03: sm(lo - s, lo + s, x) * sm(hi + s, hi - s, x)
    d = 0.007 * g(2.4, 0.7) * win(0.33, 0.43) + 0.006 * g(4.9, 0.7) * win(0.29, 0.40) + 0.005 * g(1.2, 0.8) * win(0.54, 0.64)
    if fine:
        d = d - 0.0035 * gauss(x - 0.292 - 0.030 * np.cos(a - 1.7), 0.010)
        d = d - 0.0050 * (g(3.5, 0.16) + g(0.9, 0.16)) * win(0.33, 0.45)
        d = d - 0.0040 * (g(2.2, 0.13) + g(3.6, 0.15) + g(0.3, 0.13)) * win(0.54, 0.70)
        d = d + 0.0022 * gauss((a - 2.9 - 1.1 * np.sin(x * 17)) * 0.045, 0.0032) * win(0.36, 0.74)  # a vein
        d = d + 0.0010 * noise(P, 70)
    return -d


def paint_arm(u, v, P, N):
    x, a = np.abs(P[..., 0]), u * 2 * PI
    p = paint_skin(u, v, P, N)
    p.put(gauss(x - 0.294 - 0.030 * np.cos(a - 1.7), 0.014), SKIN_DARK, 0.28)
    p.put(gauss(x - 0.503, 0.020) * sm(0.2, 1.0, np.cos(a)), 0xa8604a, 0.5)  # elbow
    p.put(sm(0.0, -0.9, N[..., 2]), SKIN_DARK, 0.22)
    return p


ARM_V = np.array([0, 0.10, 0.19, 0.27, 0.34, 0.42, 0.50, 0.58, 0.64, 0.71, 0.82, 0.92, 1.0])
add('arm', right(displaced(ARM, lambda u, v, P, f: muscles(u, v, P, f))), 10, ARM_V, (170, 330), paint_arm, right_weights(lambda p: bc.blend(arm_weights(p), {'hand_L': 1}, bc.smooth(0.745, 0.79, p.x))))
add('forearm', lambda u, v, fine: ARM(u, 0.70 + 0.30 * v, fine), 8, 3, (60, 70), lambda u, v, P, N: paint_skin(u, v, P, N).c, wrist_weights)


def paint_hand(u, v, P, N):
    p = paint_skin(u, v, P, N)
    p.put(gauss(P[..., 0] - (GRIP[0] + 0.012), 0.012) * sm(1.535, 1.55, P[..., 2]), 0xa8604a, 0.45)
    return p.c


M.hands(paint_hand, size=1.04, segs=4)

# ================================================================ shins bound in linen, bare feet in straw sandals
LEG = tube([(0.1, 0.000, 0.62), (0.1, -0.004, 0.53), (0.1, 0.010, 0.40), (0.1, 0.012, 0.32), (0.1, 0.006, 0.19), (0.1, 0.004, 0.105), (0.1, 0.004, 0.055)],
           [(0.056, 0.060), (0.052, 0.056), (0.056, 0.063), (0.055, 0.063), (0.043, 0.048), (0.036, 0.041), (0.036, 0.043)], (0, 1, 0))
wind = lambda u, P: P[..., 2] * 27 + 0.8 * np.sin(u * 2 * PI + 0.6)


def leg_d(u, v, P, fine):
    if not fine:
        return 0 * u
    q = wind(u, P) % 1
    on = sm(0.10, 0.12, P[..., 2])
    return on * (0.006 * q + 0.002 * noise2(u * 7, P[..., 2] * 60, 5))


def paint_leg(u, v, P, N):
    p = cloth(Paint(u.shape, LINEN), P, 0.10)
    w = wind(u, P)
    q = w % 1
    p.mul(1 + 0.10 * np.sin(np.floor(w) * 2.3))
    p.put(sm(0.20, 0.0, q), LINEN_DARK, 0.75).put(gauss(q - 0.9, 0.10), 0xd8ccb0, 0.35)
    bare = P[..., 2] < 0.107
    p.put(bare, paint_skin(u, v, P, N).c)
    return dirt(p, P, 0.24, MUD, 0.45).c


add('leg', displaced(LEG, leg_d), 10, [0, 0.2, 0.42, 0.62, 0.82, 1.0], (130, 200), paint_leg, bc.leg_weights, mirror=True)

FOOT = profile([(0, 0.004, 0.055, 0.034), (0.07, 0.030, 0.082, 0.018), (0.28, 0.036, 0.098, 0.018), (0.55, 0.040, 0.076, 0.018), (0.82, 0.045, 0.050, 0.018), (0.96, 0.043, 0.040, 0.018), (1.0, 0.036, 0.034, 0.020)])


def foot(u, v, fine):
    w, top, low = FOOT(v)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    x, y = w * np.sign(c) * np.abs(c) ** 0.8, 0.058 - v * 0.214
    h = (top + low) / 2 + (top - low) / 2 * np.sign(s) * np.abs(s) ** np.where(s < 0, 0.5, 0.9)
    if fine:  # the tendons to the toes
        h = h + 0.0025 * sm(0.45, 0.8, v) * (s > 0) * np.cos(x * 330)
    return xyz(0.1 + 0.006 * v + x, y, h)


def paint_foot(u, v, P, N):
    p = paint_skin(u, v, P, N)
    p.put(sm(0.035, 0.018, P[..., 2]), SKIN_DARK, 0.6)
    return dirt(p, P, 0.10, MUD, 0.35).c


add('foot', foot, 10, [0, 0.07, 0.30, 0.58, 0.85, 1.0], (90, 90), paint_foot, bc.foot_weights, mirror=True)
for i, (x, r, y, bend) in enumerate([(0.0745, 0.0155, -0.204, 0.0), (0.0955, 0.0108, -0.203, 0.3), (0.1130, 0.0102, -0.197, 0.8), (0.1285, 0.0098, -0.187, 1.0), (0.1425, 0.0092, -0.174, 1.4)]):
    add(f'toe{i}', tube([(x - 0.003 * bend, -0.128, 0.030), (x, (y - 0.145) / 2 - 0.004, 0.022 + r * 1.25), (x, y + 0.004, 0.019 + r), (x, y - 0.005, 0.019 + r * 0.8)],
                        [(r * 0.9, r * 0.9), (r, r), (r, r * 0.95), (r * 0.35, r * 0.3)], (0, 0, 1)), 5, [0, 0.5, 1.0], (18, 26),
        lambda u, v, P, N: paint_skin(u, v, P, N).put((v > 0.72) * sm(0.35, 0.7, N[..., 2]), 0xe6c4a4, 0.8).put(v < 0.2, SKIN_DARK, 0.4).c, bc.foot_weights, mirror=True)


def sole(u, v, fine):
    a = u * 2 * PI
    y = 0.076 * np.where(np.cos(a) > 0, 1.0, 2.05) * np.cos(a)
    w = 0.047 + 0.010 * sm(0.0, -0.13, y)
    x = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** 0.72 * w
    k = np.interp(v, [0, 0.12, 0.45, 0.72, 1.0], [0.0, 0.93, 1.0, 0.95, 0.10])
    z = np.interp(v, [0, 0.12, 0.45, 0.72, 1.0], [0.0, 0.0, 0.010, 0.0215, 0.0215])
    return xyz(0.106 + x * k, -0.066 + (y + 0.066 * 0.6) * k, z)


def paint_straw(u, v, P, N, s):
    p = Paint(u.shape, STRAW).mul(0.92 + 0.14 * noise(P, 150))
    return twisted(p, s, 0.0, STRAW_GAP)


add('sole', sole, 13, [0.12, 0.45, 0.80], (170, 40), lambda u, v, P, N: dirt(paint_straw(u, v, P, N, u * 46 + v * 2), P, 0.05, MUD, 0.5).c, bc.foot_weights, mirror=True,
    axis=lambda P: np.array([0.106, -0.05, 0.0]))
for name, path in (('thong_out', [(0.0855, -0.162, 0.036), (0.094, -0.140, 0.056), (0.122, -0.085, 0.066), (0.146, -0.030, 0.046), (0.150, -0.008, 0.016)]),
                   ('thong_in', [(0.0855, -0.162, 0.036), (0.086, -0.140, 0.058), (0.074, -0.090, 0.066), (0.062, -0.035, 0.048), (0.058, -0.010, 0.016)])):
    add(name, tube(path, [(0.0065, 0.006)] * 5, (0, 0, 1)), 4, 4, (20, 60), lambda u, v, P, N: paint_straw(u, v, P, N, v * 11 + u).c, bc.foot_weights, mirror=True)


def ankle(u, v, fine):
    a, b = u * 2 * PI, v * 2 * PI
    r = 0.0075
    return xyz(0.1 + (0.038 + r * np.cos(b)) * np.cos(a), 0.004 + (0.045 + r * np.cos(b)) * np.sin(a), 0.100 + 0.010 * np.sin(a) + r * np.sin(b))


add('ankle', ankle, 8, [0.75, 1.0, 1.25], (90, 16), lambda u, v, P, N: paint_straw(u, v, P, N, u * 18 + v).c, bc.leg_weights, mirror=True, axis=lambda P: np.array([0.1, 0.004, 0.10]))

# ================================================================ the basket (tengai): a great bell of woven straw over his whole head
OUTLINE = profile([  # down from the crown: z, radius
    (0.0, 1.8290, 0.001), (0.10, 1.8255, 0.064), (0.20, 1.810, 0.122), (0.30, 1.779, 0.171), (0.42, 1.728, 0.206), (0.60, 1.655, 0.226),
    (0.78, 1.588, 0.242), (0.90, 1.543, 0.262), (1.0, 1.500, 0.292)])
SEEN = np.linspace(0, 1, 400)
LENGTH = np.concatenate([[0], np.cumsum(np.hypot(*[np.diff(q) for q in OUTLINE(SEEN)]))])  # metres down the outside
NOD, LEAN = math.radians(5), math.radians(-3)


def bow(P):
    """He looks down a little, and leans his head."""
    x, y, z = P[..., 0], P[..., 1] - 0.004, P[..., 2] - 1.70
    y, z = y * math.cos(NOD) - z * math.sin(NOD), y * math.sin(NOD) + z * math.cos(NOD)
    x, z = x * math.cos(LEAN) - z * math.sin(LEAN), x * math.sin(LEAN) + z * math.cos(LEAN)
    return xyz(x, y + 0.004, z + 1.70)


def basket_at(t, s, out=0.0):
    z, r = OUTLINE(s)
    low = sm(0.62, 1.0, s)
    r = r * (1 + 0.020 * np.cos(2 * t + 1.0) * sm(0.15, 0.5, s) + low * 0.030 * np.cos(3 * t + 0.4)) + out
    # Lifted over the shoulders, hanging lower before and behind; an old dent above his left temple.
    z = z + low * (0.050 * np.sin(t) ** 2 + 0.008 * np.sin(3 * t + 1)) + out * sm(0.35, 0.05, s)
    r = r - 0.014 * gauss(t - 1.15, 0.45) * gauss(s - 0.36, 0.13)
    return ring(t, r, r * 1.0, 0.0, z)


SLIT_S, SLIT_W, SLIT_H = 0.475, 0.74, 0.0185


def slit(t, s):
    """How far a point is from the middle of the viewing slit: 1 at its edge. It is a long window of openwork right across his eyes."""
    dz = (np.interp(s, SEEN, LENGTH) - np.interp(SLIT_S, SEEN, LENGTH)) - 0.004 * (t / SLIT_W) ** 2
    return np.maximum(np.abs(t / SLIT_W) ** 6, np.abs(dz / SLIT_H)), dz


STAKES, CELL = 72, 0.0200
CROWN = 0.235  # above it the straw is coiled, not woven


def weave(u, s):
    """The plaited straw: (height 0..1, which way each strand runs: 1 across, tone -1..1 per strand, gap 0..1)."""
    a, b = u * STAKES, np.interp(s, SEEN, LENGTH) / CELL
    i, j = np.floor(a), np.floor(b)
    fa, fb = a - i - 0.5, b - j - 0.5
    across = (i + j) % 2 < 1
    off, along = np.where(across, fb, fa), np.where(across, fa, fb)
    height = np.sqrt(np.clip(1 - (off / 0.47) ** 2, 0, 1)) * (1 - 1.5 * along ** 2)
    tone = np.where(across, np.sin(j * 37.7 + np.floor((i + j) / 2) * 0.9), np.sin(i * 51.3 + 1.7))
    split = np.abs(np.abs(off) - 0.17)  # each strand is three stalks laid flat
    return np.clip(height, 0, 1), across, tone, np.maximum(sm(0.38, 0.49, np.abs(off)), 0.35 * sm(0.05, 0.01, split))


def coil(s):
    b = np.interp(s, SEEN, LENGTH) / 0.0155
    return np.abs(np.sin(PI * b)) ** 0.6, b


def patched(t, s):
    """A patch of cloth sewn over a hole, low on his left: 1 at its edge, and its own axes."""
    a, b = (t - 0.86) * 0.235, np.interp(s, SEEN, LENGTH) - np.interp(0.70, SEEN, LENGTH)
    a, b = (a + 0.18 * b) / 0.046, (b - 0.12 * a) / 0.041
    return np.maximum(np.abs(a), np.abs(b)), a, b


def basket(u, v, fine):
    t = turn(u)
    d = 0.0
    if fine:
        h = np.where(v < CROWN, coil(v)[0], weave(u, v)[0])
        q = slit(t, v)[0]
        pt = sm(1.03, 0.95, patched(t, v)[0])
        d = 0.0042 * h * (1 - pt) * sm(0.02, 0.06, v) + pt * (0.0045 + 0.0012 * noise2(t * 40, v * 40, 2)) - 0.008 * sm(1.0, 0.86, q)
    return bow(basket_at(t, v, d))


def paint_basket(u, v, P, N):
    t = turn(u)
    h, across, tone, gap = weave(u, v)
    p = Paint(u.shape, STRAW)
    p.mul(np.where(across, 1.05, 0.90) * (1 + 0.085 * tone))
    p.put(sm(0.55, 1.0, h), STRAW_LIGHT, 0.48).put(gap, STRAW_GAP, 0.72)
    # The coiled crown, whipped with slanting stitches.
    c, b = coil(v)
    top = v < CROWN
    k = Paint(u.shape, STRAW).mul(1 + 0.08 * np.sin(np.floor(b) * 3.1) + 0.10 * noise2(b * 2, t * 14, 5))
    k.put(sm(0.55, 0.05, c), STRAW_GAP, 0.75).put(sm(0.8, 1.0, c), STRAW_LIGHT, 0.45)
    n = np.maximum(1, np.floor(10 + np.floor(b) * 6))
    k.put((np.abs((u * n + 0.35 * (b % 1)) % 1 - 0.5) < 0.07) & (b > 1.0), STRAW_DARK, 0.65)
    p.put(top, k.c)
    # Age: smoke and rain, darker toward the crown and the rim, bleached between.
    p.put(sm(0.1, 1.1, fbm(P, 9)), STRAW_DARK, 0.42).put(sm(0.2, 1.1, fbm(P + 3, 7)), 0xf0dca8, 0.26)
    p.put(sm(0.86, 1.0, v), STRAW_DARK, 0.45)
    p.put(gauss(v - CROWN, 0.012), STRAW_GAP, 0.7)
    # The patch.
    e, a, b2 = patched(t, v)
    on = e < 1
    p.put((e < 1.12) & ~on, STRAW_GAP, 0.5)
    p.put(on, cloth(Paint(u.shape, 0x8c5f3a).put(sm(0.2, 1.1, fbm(P, 24)), 0x5f4028, 0.45), P, 0.12).c)
    p.put(on & stitches((np.where(np.abs(a) > np.abs(b2), b2, a) + 1) * 4, e - 0.84, 0.07), 0xeadcb4)
    # The slit: dark, crossed by a lattice of thin reeds.
    q, dz = slit(t, v)
    p.put(sm(1.16, 1.0, q), STRAW_GAP, 0.7)
    p.put(sm(1.02, 0.94, q), SLOT)
    for way in (1, -1):
        x = (t * 0.215 + way * 0.62 * dz) / 0.0230
        p.put((q < 0.97) & (np.abs(x - np.round(x)) < 0.095), 0x7a5a32, 0.85 if way > 0 else 0.65)
    return p.c


BASKET_V = [0, 0.09, 0.18, 0.26, 0.34, 0.44, 0.56, 0.68, 0.79, 0.88, 0.95, 1.0]
head_only = bc.rigid('head')
add('basket', basket, 24, BASKET_V, (640, 250), paint_basket, head_only, ao=0.35)

# Straw ends fraying out below the rim.
_even = [(i / 32, 0.013 + 0.007 * np.sin(i * 2.3) ** 2) for i in range(33)]
_even[-1] = (1.0, _even[0][1])
_stray = [(at + d / 100, long) for at, tip in ((0.045, 0.040), (0.17, 0.034), (0.29, 0.044), (0.43, 0.032), (0.535, 0.043), (0.64, 0.035), (0.76, 0.046), (0.92, 0.037))
          for d, long in ((-0.22, 0.015), (0.08, tip), (0.22, 0.015))]  # a few long stalks among the short
FRAY_US, FRAY_LONG = np.array(sorted(_even + _stray)).T


def fray_long(u):
    return np.interp(u, FRAY_US, FRAY_LONG)


def fray(u, v, fine):
    P = basket_at(turn(u), np.ones_like(v), -0.002)
    down, t = v * fray_long(u), turn(u)
    return bow(P + xyz(np.sin(t) * 0.55, -np.cos(t) * 0.55, -0.9) * down[..., None])


def paint_fray(u, v, P, N):
    """Cut ends of straw side by side, dark between them."""
    q = u * 150 + 0.5 * noise2(u * 60, v, 4)
    i = np.floor(q)
    p = Paint(u.shape, STRAW).mul(0.95 + 0.20 * np.sin(i * 7.7))
    p.put(gauss(q - i - 0.45, 0.2), STRAW_LIGHT, 0.4)
    p.put(np.minimum(q - i, 1 - q + i) < 0.10 + 0.16 * v + 0.12 * np.sin(i * 3.3), STRAW_GAP, 0.85)
    return p.put(sm(0.35, 0.0, v), STRAW_DARK, 0.7).c


add('fray', fray, FRAY_US, 1, (620, 16), paint_fray, head_only, closed=False, axis=lambda P: np.array([0, 0, 1.52]), ao=0.4)


def basket_inside(u, v, fine):
    t = turn(u)
    P = basket_at(t, np.ones_like(v), -0.004)
    k = v[..., None]
    return bow(P * (1 - k) + ring(t, 0.040, 0.040, 0.004, 1.63 + 0 * t) * k)


add('inside', basket_inside, 24, 1, (200, 24), lambda u, v, P, N: Paint(u.shape, 0x4a3419).put(sm(0.0, 0.5, v), SLOT, 0.9).c, head_only, axis=lambda P: np.array([0, 0, 1.80]))


def lip(path, r, seg_scale=1.0):
    """A closed roll of straw lying on the basket along `path(v)` -> (angle, s)."""
    def fn(u, v, fine):
        e = 2e-3
        on = lambda w, o: bow(basket_at(*path(w % 1.0), o))
        c, tan = on(v, 0.0), on(v + e, 0.0) - on(v - e, 0.0)
        out = on(v, 0.01) - c
        out = out / np.linalg.norm(out, axis=-1, keepdims=True)
        tan = tan / np.linalg.norm(tan, axis=-1, keepdims=True)
        a = u * 2 * PI
        k = r * (1 + (0.13 * np.cos(2 * PI * (v * 60 * seg_scale + u)) if fine else 0))
        return c + out * (k * np.cos(a) + r * 0.3)[..., None] + np.cross(out, tan) * (k * np.sin(a))[..., None]
    return fn


def slit_path(w):
    a = 2 * PI * w
    c, s = np.cos(a), np.sin(a)
    t = SLIT_W * np.sign(c) * np.abs(c) ** 0.30
    l = np.interp(SLIT_S, SEEN, LENGTH) + 0.004 * (t / SLIT_W) ** 2 - (SLIT_H + 0.002) * np.sign(s) * np.abs(s) ** 0.30
    return t, np.interp(l, LENGTH, SEEN)


middle = lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape)
add('slit_rim', lip(slit_path, 0.0060), 4, 20, (22, 200), lambda u, v, P, N: twisted(Paint(u.shape, 0xa87c42), v * 60, u, STRAW_GAP).c, head_only, axis=middle, ao=0.5)
CORD_S = lambda t: 0.325 + 0.018 * np.cos(t + 0.6)
add('cord', lip(lambda w: (turn(w), CORD_S(turn(w))), 0.0095, 2.0), 3, 24, (26, 420), lambda u, v, P, N: twisted(Paint(u.shape, 0x7a3a28), v * 100, u, WOOD_DARK).c, head_only, axis=middle, ao=0.5)
KNOT_T = -0.98
KNOT = bow(basket_at(np.array(KNOT_T), np.array(float(CORD_S(KNOT_T))), 0.010))


def paint_cord(n):
    return lambda u, v, P, N: twisted(Paint(u.shape, 0x7a3a28), v * n, u, WOOD_DARK).put(sm(0.80, 0.86, v) * (0.5 + 0.5 * (np.sin(u * 40) > 0)), 0xa85a3c, 0.6).c


add('cord_knot', slab(KNOT, (0.020, 0.018, 0.017), 2.6, 0.9), 6, [0, 0.35, 0.65, 1.0], (30, 24), lambda u, v, P, N: twisted(Paint(u.shape, 0x7a3a28), v * 5, u * 2, WOOD_DARK).c, head_only)
for name, dt, long in (('cord_a', -0.10, 0.50), ('cord_b', 0.09, 0.40)):
    pts = [KNOT] + [bow(basket_at(np.array(KNOT_T + dt * q), np.array(0.34 + long * q), 0.013)) for q in (0.3, 0.65, 0.9, 1.0)]
    add(name, tube(pts, [(0.007, 0.006), (0.008, 0.007), (0.008, 0.007), (0.013, 0.010), (0.009, 0.005)], (0, -1, 0.1)), 5, 4, (20, 80), paint_cord(16), head_only)

# ================================================================ giant prayer beads, from his left shoulder to his right hip
LOOP_PTS = np.array([
    (0.128, 0.012, 1.612), (0.098, -0.150, 1.480), (0.012, -0.196, 1.345), (-0.100, -0.188, 1.205), (-0.222, -0.055, 1.095), (-0.222, 0.060, 1.095),
    (-0.100, 0.186, 1.205), (0.012, 0.196, 1.345), (0.098, 0.160, 1.480), (0.128, 0.012, 1.612)])
_raw = CubicSpline(np.linspace(0, 1, 10), LOOP_PTS, bc_type='periodic')
_w = np.linspace(0, 1, 2000)
_len = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(_raw(_w), axis=0), axis=1))])
AROUND = _len[-1]
N_BEADS = 14
LOOP = CubicSpline(np.linspace(0, 1, 201), np.concatenate([_raw(np.interp(np.linspace(0, 1, 201)[:-1] * AROUND, _len, _w)), LOOP_PTS[:1]]), bc_type='periodic')
PITCH = AROUND / N_BEADS
BEAD_R = 0.056


def beads(u, v, fine):
    c, a = LOOP(v % 1.0), LOOP(v % 1.0, 1)
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    out = c - np.array([-0.04, 0, 1.33])
    out = out - a * (out * a).sum(-1, keepdims=True)
    out = out / np.linalg.norm(out, axis=-1, keepdims=True)
    side = np.cross(out, a)
    q = ((v * N_BEADS) % 1.0 - 0.5) * 2  # -1..1 along a bead
    r = np.maximum(0.010, BEAD_R * np.sqrt(np.clip(1 - np.abs(q) ** 2.3, 0, 1)))
    if fine:
        r = r - 0.0022 * gauss(np.abs(q) - 0.70, 0.045) + 0.0012 * noise2(u * 6, v * 50, 3)
    return c + (out * np.cos(2 * PI * u)[..., None] + side * np.sin(2 * PI * u)[..., None]) * r[..., None]


def paint_beads(u, v, P, N):
    i = np.floor(v * N_BEADS)
    q = np.abs(((v * N_BEADS) % 1.0 - 0.5) * 2)
    p = Paint(u.shape, WOOD).mul(1 + 0.13 * np.sin(i * 4.7 + 1))
    c, s = np.cos(2 * PI * u), np.sin(2 * PI * u)
    grain = noise2(c * 5 + i * 3, q * 1.4 + s * 5, 7) + 0.5 * noise2(c * 14 + i, s * 14 + q * 2, 9)
    p.put(sm(0.1, 0.9, np.abs(grain)), WOOD_DARK, 0.35)
    p.put(np.abs(q - 0.70) < 0.045, WOOD_DARK, 0.8).put(np.abs(q - 0.61) < 0.03, WOOD_LIGHT, 0.35)
    up = N @ (np.array([-0.35, -0.45, 0.82]))
    p.put(gauss(up - 0.92, 0.17), WOOD_LIGHT, 0.65).put(gauss(up - 1.0, 0.05), 0xf6d4ac, 0.60)
    p.put(sm(0.0, -0.8, N[..., 2]), WOOD_DARK, 0.45)
    return p.put(sm(0.90, 0.985, q), 0x1c0f0a).c


BEAD_V = [0.0, 0.10, 0.34, 0.66, 0.90]
add('beads', beads, 7, [(i + b) / N_BEADS for i in range(N_BEADS) for b in BEAD_V] + [1.0], (130, 860), paint_beads, bc.rigid('spine'),
    axis=lambda P: LOOP(np.linspace(0, 1, 41) % 1.0)[:, None], ao=0.55)

# Its tassel, below the lowest beads in front.
TASSEL = np.array(LOOP(4.0 / N_BEADS)) + np.array([-0.004, -0.020, -0.035])
TAS = profile([(0, 0.0, 0.006), (0.10, -0.022, 0.010), (0.17, -0.034, 0.021), (0.27, -0.052, 0.021), (0.34, -0.064, 0.014), (0.50, -0.095, 0.022), (0.85, -0.172, 0.030), (1.0, -0.200, 0.020)])


def tassel(u, v, fine):
    dz, r = TAS(v)
    a = u * 2 * PI
    r = r * (1 + (0.12 * noise2(u * 26, v * 2, 4) * sm(0.34, 0.5, v) if fine else 0))
    return TASSEL + xyz(r * np.cos(a), r * np.sin(a) - 0.02 * v, dz + 0.012 * sm(0.8, 1.0, v) * np.cos(3 * a))


def paint_tassel(u, v, P, N):
    p = hair(u.shape, u, v, 0x9a4a30, WOOD_DARK, 0xd08458, 16, 3.0)
    p.put((v > 0.12) & (v < 0.32), twisted(Paint(u.shape, ROPE), v * 26, u).c)
    return p.put(v < 0.12, 0x1c0f0a).c


TW = robe_weights(Vector(TASSEL))
add('tassel', tassel, 7, [0, 0.10, 0.20, 0.30, 0.5, 0.85, 1.0], (70, 110), paint_tassel, lambda p: bc.blend({'spine': 1}, TW, bc.smooth(TASSEL[2], TASSEL[2] - 0.12, p.z)))

# ================================================================ the rope belt, its knot and ends
BELT_Z = lambda t, v: 1.040 + 0.062 * v - 0.012 * np.cos(t) + 0.010 * np.sin(t)


def belt(u, v, fine):
    """Two turns of thick rope."""
    t = turn(u)
    k = np.abs(np.sin(2 * PI * v)) ** 0.7
    d = -0.004 + 0.026 * k + (0.003 * k * np.cos(2 * PI * (u * 70 + 2 * v)) if fine else 0)
    return ring(t, 0.156 + d, 0.118 + d, 0, BELT_Z(t, v))


def paint_belt(u, v, P, N):
    p = twisted(Paint(u.shape, ROPE), u * 70, 2 * v)
    return p.put(gauss(np.abs(np.sin(2 * PI * v)), 0.30), ROPE_DARK, 0.85).c


add('belt', belt, 22, [0, 0.14, 0.36, 0.5, 0.64, 0.86, 1.0], (560, 50), paint_belt, robe_weights, axis=lambda P: np.array([0, 0, 1.07]))
paint_rope = lambda n: lambda u, v, P, N: twisted(Paint(u.shape, ROPE), v * n, u).c
KN = np.array([0.030, -0.152, 1.062])
add('knot', slab(KN, (0.036, 0.024, 0.031), 2.5, 0.1), 9, [0, 0.35, 0.62, 0.82, 1.0], (70, 50), lambda u, v, P, N: twisted(Paint(u.shape, ROPE), (P[..., 0] + P[..., 2]) * 60, 0.0).c, at(KN))


def frayed(n):
    def paint(u, v, P, N):
        p = twisted(Paint(u.shape, ROPE), v * n, u)
        p.put((v > 0.74) & (v < 0.80), ROPE_DARK, 0.9)
        return p.put(v > 0.80, hair(u.shape, u, v, ROPE, ROPE_DARK, 0xe8d6ac, 12, 2.0).c).c
    return paint


HANG = robe_weights
add('rope_a', tube([KN + (0, -0.010, -0.010), (0.022, -0.208, 0.960), (0.012, -0.238, 0.840), (0.010, -0.257, 0.755), (0.008, -0.268, 0.690)],
                   [(0.013, 0.013), (0.013, 0.013), (0.013, 0.013), (0.015, 0.015), (0.025, 0.020)], (0, 1, 0)), 6, [0, 0.25, 0.5, 0.76, 0.82, 1.0], (36, 180), frayed(20), HANG)
add('rope_b', tube([KN + (0.012, -0.008, -0.010), (0.062, -0.202, 0.975), (0.064, -0.226, 0.890), (0.066, -0.240, 0.830), (0.067, -0.248, 0.785)],
                   [(0.013, 0.013), (0.013, 0.013), (0.013, 0.013), (0.015, 0.015), (0.023, 0.018)], (0, 1, 0)), 6, [0, 0.3, 0.72, 0.80, 1.0], (36, 130), frayed(14), HANG)

# ================================================================ a gourd bottle on his left hip, a begging bowl behind his right
GOURD_AT = np.array([0.158, -0.158, 0.990])
GOURD = profile([(0.0, 0.028, 0.004), (0.06, 0.026, 0.012), (0.13, 0.008, 0.012), (0.18, 0.000, 0.015), (0.32, -0.032, 0.034), (0.46, -0.066, 0.023), (0.52, -0.078, 0.025), (0.72, -0.130, 0.053), (0.90, -0.172, 0.036), (1.0, -0.180, 0.001)])
gourd_frame = turned(GOURD_AT, (-0.16, 0.18, 1.0))


def gourd(u, v, fine):
    z, r = GOURD(v)
    a = u * 2 * PI
    r = r * (1 + (0.02 * noise2(np.cos(a) * 3, np.sin(a) * 3 + v * 4, 6) if fine else 0))
    return gourd_frame(xyz(r * np.cos(a), r * np.sin(a), z))


def paint_gourd(u, v, P, N):
    p = Paint(u.shape, 0xb06a2c)
    p.put(sm(0.0, 1.0, fbm(P, 28)), 0x6a3a18, 0.55).put(noise(P, 130) > 0.95, 0x4a2810, 0.6)
    up = N @ np.array([-0.3, -0.5, 0.8])
    p.put(gauss(up - 0.85, 0.20), 0xeab470, 0.55).put(sm(0, -0.8, N[..., 2]), 0x4a2810, 0.45)
    p.put(np.abs(v - 0.485) < 0.045, twisted(Paint(u.shape, 0x7a3a28), u * 12, v * 20, WOOD_DARK).c)
    p.put(v < 0.14, 0x4a3020).put(np.abs(v - 0.15) < 0.012, 0x24140c)
    return p.c


add('gourd', gourd, 10, [0, 0.06, 0.15, 0.24, 0.35, 0.44, 0.53, 0.63, 0.74, 0.88, 1.0], (150, 130), paint_gourd, at(GOURD_AT), ao=0.6)
add('gourd_cord', tube([gourd_frame(np.array([0.0, 0.026, -0.070])), GOURD_AT + (0.004, -0.030, 0.030), GOURD_AT + (0.0, 0.020, 0.075)], [(0.005, 0.005)] * 3, (1, 0, 0)), 4, 3, (16, 40), paint_cord(8), at(GOURD_AT))
BOWL_AT = np.array([-0.120, 0.168, 0.945])
bowl_frame = turned(BOWL_AT, (0.55, -1.0, 0.30))  # its mouth against the robe


def bowl(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, [0, 0.12, 0.35, 0.6, 0.8, 0.86, 1.0], [0.062, 0.070, 0.064, 0.049, 0.030, 0.027, 0.002])
    z = np.interp(v, [0, 0.12, 0.35, 0.6, 0.8, 0.86, 1.0], [0.012, 0.004, -0.018, -0.038, -0.047, -0.054, -0.052])
    return bowl_frame(xyz(r * np.cos(a), r * np.sin(a), z))


def paint_bowl(u, v, P, N):
    p = Paint(u.shape, 0x4a2418)
    p.mul(1 + 0.15 * noise(P * np.array([1, 1, 5]), 40))
    p.put(gauss(N[..., 2] - 0.62, 0.20), 0xb86a48, 0.55)
    p.put(np.abs(v - 0.13) < 0.05, 0xb58f4a).put(np.abs(v - 0.19) < 0.012, 0x1c0f0a, 0.8)
    return p.c


add('bowl', bowl, 10, [0, 0.12, 0.35, 0.6, 0.8, 0.86, 1.0], (150, 80), paint_bowl, at(BOWL_AT), axis=lambda P: BOWL_AT + (0.02, -0.04, 0))
add('bowl_cord', tube([BOWL_AT + (0.0, 0.062, -0.050), BOWL_AT + (0, 0.066, 0.000), BOWL_AT + (0.004, 0.020, 0.074), BOWL_AT + (0.01, -0.035, 0.115)], [(0.0055, 0.0055)] * 4, (1, 0, 0)), 4, 5, (16, 60), paint_cord(12), at(BOWL_AT))

result = M.finish()
