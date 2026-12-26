"""
Generates the Lucid Body: a sleepwalker who has understood that all of this is a dream, and is no longer afraid of it. He fights with his eyes
shut, behind a sleeping mask embroidered with two open ones; a striped nightcap trails down his back to a brass moon, and he wears a quilted dressing
gown in the Team colour, with a huge rolled collar, over his nightshirt and striped trousers.

    python art/build_lucid.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('lucid')
add = M.add

# ---- colours (sRGB)
SKIN = 0xd3a585
CREAM, CREAM_DARK, CREAM_LIGHT = 0xdccfb2, 0x8d7a5e, 0xfaf0d8
NIGHT, NIGHT_DARK, NIGHT_LIGHT = 0x3e3d5e, 0x201e34, 0x77769c
BRASS, BRASS_DARK, BRASS_LIGHT = 0xc4963e, 0x5c3c16, 0xf6d88a
HAIRS = (0x4c3527, 0x22160f, 0x8a6446)
MUD = 0x54473a
HEAD = bc.rigid('head')
INSIDE = lambda P: np.array([0, 0, 1.0])


def star(x, y, r, points=4, sharp=0.32):
    """A star of `points` rays and radius `r` at the origin. A mask."""
    a, d = np.arctan2(x, y), np.hypot(x, y)
    k = np.abs(((a * points / (2 * PI)) % 1) - 0.5) * 2  # 1 on a ray, 0 between
    return d < r * (sharp + (1 - sharp) * k ** 2.6)


def crescent(x, y, r):
    return (np.hypot(x, y) < r) & (np.hypot(x - 0.42 * r, y - 0.18 * r) > 0.80 * r)


# ================================================================ the nightshirt: chest and skirt in one
BODY = profile([(0.50, 0.226, 0.196, 0.004), (0.70, 0.212, 0.180, 0.002), (0.90, 0.184, 0.150, 0.0), (1.02, 0.150, 0.116, 0.0), (1.12, 0.142, 0.106, 0.0), (1.24, 0.154, 0.112, 0.0),
                (1.36, 0.170, 0.118, 0.002), (1.46, 0.172, 0.108, 0.006), (1.53, 0.128, 0.080, 0.008), (1.575, 0.066, 0.062, 0.006), (1.60, 0.056, 0.056, 0.004)])
SZ = np.array([0.66, 0.74, 0.84, 0.96, 1.08, 1.20, 1.32, 1.43, 1.52, 1.60])


def shirt(u, v, fine):
    z, t = 0.66 + 0.94 * v, turn(u)
    rx, ry, y0 = BODY(z)
    low = sm(1.10, 0.6, z)
    d = 0.010 * low * np.cos(8 * t + 1)
    if fine:
        d = d + 0.0050 * np.cos(30 * t + 3 * np.sin(z * 9)) * (gauss(z - 1.14, 0.09) + gauss(z - 1.02, 0.08)) + 0.006 * noise2(t * 5, z * 5, 3) + 0.003 * noise2(t * 14, z * 14, 5)
    return ring(t, rx + d, ry + d, y0, z + 0.015 * low * np.cos(4 * t))


def paint_shirt(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    front = P[..., 1] < 0
    p = cloth(Paint(u.shape, CREAM), P, 0.08)
    p.put(sm(0.3, 1.1, fbm(P, 11)), CREAM_LIGHT, 0.45).put(sm(0.4, 1.2, fbm(P + 5, 12)), CREAM_DARK, 0.35)
    # The placket, with its buttons, one of them gone.
    pl = front & (np.abs(x) < 0.021) & (z > 0.98)
    p.put(pl, CREAM_LIGHT, 0.55).put(front & (np.abs(np.abs(x) - 0.021) < 0.0018) & (z > 0.98), CREAM_DARK, 0.8)
    for i, zb in enumerate((1.49, 1.42, 1.35, 1.28, 1.21)):
        r = np.hypot(x, z - zb)
        if i == 2:
            p.put(front & (np.abs(x + 0.4 * (z - zb)) < 0.0012) & (np.abs(z - zb) < 0.010), CREAM_DARK)
        else:
            p.put(front & (r < 0.0085), BRASS_DARK).put(front & (r < 0.0068), BRASS).put(front & (np.hypot(x + 0.002, z - zb - 0.002) < 0.0022), BRASS_LIGHT)
    return dirt(p.put((z < 0.697) & (z > 0.691), CREAM_DARK, 0.7), P, 0.78, 0x7a6a54, 0.35).c


add('shirt', shirt, 20, (SZ - 0.66) / 0.94, (300, 340), paint_shirt, robe_weights)
add('neck', tube([(0, 0.010, 1.555), (0, 0.004, 1.60), (0, 0.000, 1.655)], [(0.050, 0.050), (0.048, 0.049), (0.048, 0.050)], (0, -1, 0)), 10, 2, (90, 40),
    lambda u, v, P, N: skin(Paint(u.shape, SKIN), P).mul(0.86).c, bc.trunk_weights, ao=0.5)

# ================================================================ the dressing gown (Team colour): fitted to the waist, then two great swinging tails
GOWN = profile([  # z: half width, half depth, y of the middle, half the angle it stands open in front
    (0.10, 0.395, 0.350, 0.045, 1.02), (0.30, 0.345, 0.305, 0.036, 0.95), (0.60, 0.282, 0.246, 0.020, 0.80), (0.85, 0.222, 0.188, 0.008, 0.56), (1.00, 0.180, 0.142, 0.002, 0.34),
    (1.10, 0.168, 0.128, 0.0, 0.24), (1.22, 0.176, 0.132, 0.0, 0.30), (1.36, 0.192, 0.140, 0.002, 0.42), (1.46, 0.194, 0.130, 0.006, 0.50), (1.54, 0.146, 0.098, 0.010, 0.60)])
GV = np.array([1.54, 1.46, 1.36, 1.24, 1.13, 1.03, 0.90, 0.72, 0.52, 0.32, 0.14])


def gown_z(u, v):
    """The hem: two tails, cut away in front and split up the middle behind."""
    a = u * 2 - 1  # 0 in the middle of the back
    hem = 0.155 + 0.36 * sm(0.55, 1.0, np.abs(a)) ** 1.3 + 0.17 * gauss(a, 0.085)
    return 1.54 + (hem - 1.54) * v


def gown_at(u, z, d=0.0):
    rx, ry, y0, op = GOWN(z)
    t = PI + (u * 2 - 1) * (PI - op)  # from his right front edge, round behind, to the left one
    return ring(t, rx + d, ry + d, y0, z), t


def gown_fold(u, z):
    return np.cos(9 * PI * (u * 2 - 1) + 0.6 * np.sin(z * 4))


def quilt(u, z):
    """Diamond quilting: (height 0..1, s, t of the diamond it is in)."""
    a, b = u * 15, (1.54 - z) / 0.105
    s, t = a + b, a - b
    fs, ft = s - np.floor(s), t - np.floor(t)
    e = np.minimum(np.minimum(fs, 1 - fs), np.minimum(ft, 1 - ft))
    return np.sqrt(np.clip(e * 2, 0, 1)), s, t


def gown(u, v, fine):
    z = gown_z(u, v)
    a = u * 2 - 1
    d = 0.026 * sm(1.05, 0.45, z) * gown_fold(u, z)
    if fine:
        d = d + 0.0060 * quilt(u, z)[0] * sm(0.0, 0.05, 1 - np.abs(a)) + 0.004 * noise2(a * 7, z * 5, 3)
        d = d + 0.0045 * gauss(z - 1.10, 0.05) * np.cos(40 * a)
    return gown_at(u, z, d)[0]


def paint_gown(u, v, P, N):
    z = gown_z(u, v)
    a = np.abs(u * 2 - 1)
    p = Paint(u.shape, 0xe4e4e4)
    q, s, t = quilt(u, z)
    p.put(sm(0.38, 0.12, q), 0x6c6c6c, 0.75)
    p.put(sm(0.75, 1.0, q), TEAM_LIGHT, 0.45)
    # A small star sewn in every third diamond.
    fs, ft = s - np.floor(s) - 0.5, t - np.floor(t) - 0.5
    every = (np.floor(s) + 2 * np.floor(t)) % 3 == 0
    p.put(every & star((fs + ft) * 0.10, (fs - ft) * 0.10, 0.036), 0x555555, 0.85)
    edge = (1 - a) * 0.5 * (GOWN(z)[0] * 2 * (PI - GOWN(z)[3]))
    off = np.minimum(edge, (v < 2) * (1 - v) * 1.25)
    band = off < 0.052
    p.put(band, 0x6a6a6a).put(np.abs(off - 0.052) < 0.0035, TEAM_LIGHT, 0.9)
    along = np.where(edge < (1 - v) * 1.25, z / 0.075, u * 26)
    p.put(band & vine(along, np.clip((off - 0.008) / 0.038, 0, 1)), TEAM_LIGHT, 0.95)
    cloth(p, P, 0.06)
    p.mul(1 - 0.28 * sm(1.05, 0.55, z) * sm(0.2, -1.0, gown_fold(u, z)))
    return p.put(sm(0.36, 0.10, z + 0.09 * noise(P, 14) + 0.05 * noise(P, 60)), 0x6a6054, 0.5).c


GU = [0, 0.03, 0.08, 0.14, 0.20, 0.26, 0.32, 0.38, 0.44, 0.475, 0.5, 0.525, 0.56, 0.62, 0.68, 0.74, 0.80, 0.86, 0.92, 0.97, 1.0]
add('gown', gown, GU, (1.54 - GV) / 1.40, (560, 520), paint_gown, robe_weights, closed=False, team=True, axis=lambda P: np.stack([0 * P[..., 0], 0 * P[..., 1], P[..., 2]], -1))

# ---- the cord round it, tied at his left, with two tassels


def cord_paint(n):
    def paint(u, v, P, N):
        p = Paint(u.shape, BRASS).mul(1 + 0.1 * noise(P, 60))
        q = (v * n + u) % 1
        return p.put(sm(0.22, 0.02, np.minimum(q, 1 - q)), BRASS_DARK, 0.85).put(gauss(q - 0.45, 0.14), BRASS_LIGHT, 0.6).c
    return paint


def cord(u, v, fine):
    a, t = u * 2 * PI, turn(v)
    w = 0.0165
    return ring(t, 0.186 + w * np.cos(a), 0.146 + w * np.cos(a), 0, 1.095 - 0.022 * np.sin(t) + w * np.sin(a))


at_waist = lambda p: robe_weights(Vector((p.x, p.y, 1.095)))
add('cord', cord, 5, 22, (36, 380), cord_paint(44), at_waist, axis=lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape))
K = np.array([0.110, -0.134, 1.078])
add('knot', tube([K + p for p in [(-0.036, -0.004, 0.012), (-0.010, -0.026, 0.004), (0.020, -0.022, -0.006), (0.040, 0.014, -0.002)]], [(0.016, 0.016), (0.026, 0.024), (0.026, 0.024), (0.014, 0.014)], (0, 0, 1)),
    7, 5, (44, 60), cord_paint(4), at_waist, ao=0.6)
for i, (dx, dy, low) in enumerate([(-0.020, 0.0, 0.800), (0.034, 0.012, 0.720)]):
    w0 = robe_weights(Vector((K[0] + dx, K[1], low + 0.06)))
    tw = lambda p, w0=w0: bc.blend(at_waist(p), w0, bc.smooth(1.07, 0.93, p.z))
    x, y = K[0] + dx, K[1] - 0.042 + dy
    add(f'end{i}', tube([K + (dx * 0.4, -0.018, -0.006), (x, y - 0.008, 0.99), (x + 0.004, y - 0.030, low + 0.09)], [(0.0105, 0.0105)] * 3, (0, -1, 0)), 5, 4, (26, 100), cord_paint(12), tw)
    add(f'tassel{i}', tube([(x + 0.004, y - 0.030, low + 0.105), (x + 0.004, y - 0.031, low + 0.085), (x + 0.004, y - 0.032, low + 0.070), (x + 0.005, y - 0.036, low + 0.03), (x + 0.006, y - 0.040, low)],
                           [(0.006, 0.006), (0.0195, 0.0195), (0.0125, 0.0125), (0.021, 0.019), (0.027, 0.023)], (0, -1, 0)), 7, [0, 0.25, 0.45, 0.75, 1.0], (60, 80),
        lambda u, v, P, N: strands(BRASS, BRASS_DARK, BRASS_LIGHT, 2.0, 16)(u, v, P, N) * (1 - 0.5 * gauss(v - 0.46, 0.06))[..., None], tw)

# ================================================================ the collar: one huge soft roll, from the cord up round the back of his neck
# Down each side: (x, y, z) of the middle of the roll, its width across the chest, its thickness.
ROLL = CubicSpline(np.linspace(0, 1, 9), np.array([
    (-0.032, -0.150, 1.130, 0.022, 0.014), (-0.096, -0.158, 1.245, 0.056, 0.030), (-0.142, -0.148, 1.390, 0.080, 0.040), (-0.146, -0.052, 1.545, 0.084, 0.046), (0.0, 0.112, 1.600, 0.084, 0.052),
    (0.146, -0.052, 1.545, 0.084, 0.046), (0.142, -0.148, 1.390, 0.080, 0.040), (0.096, -0.158, 1.245, 0.056, 0.030), (0.032, -0.150, 1.130, 0.022, 0.014)]))


def collar(u, v, fine):
    c = ROLL(v)
    q, wide, thick = c[..., :3], c[..., 3], c[..., 4]
    a = ROLL(v, 1)[..., :3]
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    out = q - np.array([0, 0.02, 1.36])
    out[..., 2] = np.maximum(out[..., 2], 0) * 0.9
    n = out - a * (out * a).sum(-1, keepdims=True)
    n = n / np.linalg.norm(n, axis=-1, keepdims=True)
    s = np.cross(a, n)
    t = u * 2 * PI
    k = 1.0
    if fine:
        k = 1 + 0.10 * np.sqrt(np.abs(np.sin(PI * 26 * v))) + 0.05 * noise2(u * 6, v * 30, 4)
    return q + s * (wide * np.cos(t) * k)[..., None] + n * (thick * np.sin(t) * k)[..., None]


def paint_collar(u, v, P, N):
    p = cloth(Paint(u.shape, NIGHT), P, 0.09)
    s = np.abs(np.sin(PI * 26 * v))
    p.put(sm(0.30, 0.0, s), NIGHT_DARK, 0.85).put(sm(0.7, 1.0, s) * sm(0.0, 0.8, N[..., 2] - N[..., 1] * 0.5), NIGHT_LIGHT, 0.50)
    p.put(sm(0.4, 1.1, fbm(P, 14)), NIGHT_LIGHT, 0.25)
    # Stars and a moon, sewn on in brass thread.
    for i in range(26):
        du = ((u - 0.25 - 0.16 * math.sin(i * 2.4)) + 0.5) % 1 - 0.5
        x, y = du * 0.26, (v - (i + 0.5) / 26) * 1.35
        if i % 2 == 0:
            p.put(star(x, y, 0.0165 if i % 4 else 0.022), BRASS_LIGHT, 0.95)
        else:
            p.put(np.hypot(x, y) < 0.0035, CREAM_LIGHT, 0.9)
    return p.c


def collar_w(p):
    s = 'L' if p.x > 0 else 'R'
    base = bc.trunk_weights(p, neck=(1.64, 1.78))
    return bc.blend(base, {f'upperArm_{s}': 1}, bc.smooth(0.12, 0.24, abs(p.x)) * bc.smooth(1.36, 1.50, p.z) * 0.45)


add('collar', collar, 8, [0, 0.07, 0.15, 0.23, 0.31, 0.38, 0.44, 0.5, 0.56, 0.62, 0.69, 0.77, 0.85, 0.93, 1.0], (170, 470), paint_collar, collar_w, ao=0.8,
    axis=lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape))

# ================================================================ sleeves (Team colour), turned back in deep cuffs
SLEEVE = profile([  # x: half depth, top, bottom (from the arm's middle)
    (0.105, 0.052, 0.034, 0.070), (0.18, 0.064, 0.056, 0.076), (0.26, 0.068, 0.060, 0.080), (0.36, 0.063, 0.056, 0.076), (0.48, 0.062, 0.054, 0.076), (0.58, 0.066, 0.056, 0.096), (0.68, 0.074, 0.060, 0.126)])


def sleeve_at(x, a, d=0.0):
    deep, up, down = SLEEVE(x)
    c, s = np.cos(a), np.sin(a)
    return xyz(x, (deep + d) * s * (1 - 0.25 * sm(0.5, 0.66, x) * (c < 0) * c * c), 1.52 + np.where(c > 0, up + d, down + d) * c)


def sleeve(u, v, fine):
    x, a = 0.105 + 0.545 * v, turn(u)
    d = 0.004 * np.cos(5 * a + 12 * x)
    if fine:
        d = d + 0.0075 * noise2(x * 34 + 2.5 * np.sin(a), 3 * np.cos(a) + 9, 31) * (0.4 + gauss(x - 0.49, 0.09)) + 0.003 * noise2(a * 3, x * 9, 33)
    return sleeve_at(x, a, d)


def paint_sleeve(u, v, P, N):
    p = Paint(u.shape, 0xe4e4e4)
    a, b = u * 5, v * 545 / 95
    s, t = a + b, a - b
    fs, ft = s - np.floor(s), t - np.floor(t)
    e = np.minimum(np.minimum(fs, 1 - fs), np.minimum(ft, 1 - ft))
    p.put(sm(0.075, 0.015, e), 0x6c6c6c, 0.70).put(sm(0.28, 0.5, e), TEAM_LIGHT, 0.4)
    return cloth(p, P, 0.07).c


add('sleeve', sleeve, 12, [0, 0.13, 0.28, 0.45, 0.62, 0.74, 0.87, 1.0], (260, 260), paint_sleeve, arm_weights, mirror=True, team=True)


def cuff(u, v, fine):
    a = turn(u)
    out = v < 0.74
    s = np.where(out, v / 0.74, 1.0)
    x = 0.575 + 0.120 * s
    d = 0.013 + 0.012 * np.sin(PI * np.clip(s, 0, 1)) + (0.004 * np.sqrt(np.abs(np.sin(8 * a))) if fine else 0)
    P = sleeve_at(np.minimum(x, 0.68), a, d)
    P[..., 0] = x
    k = sm(0.74, 1.0, v)[..., None]
    P = P * (1 - k) + (np.array([0.600, 0, 1.52]) + (P - np.array([0.695, 0, 1.52])) * np.array([1, 0.5, 0.45])) * k
    lip = sm(0.12, 0.0, v)[..., None]
    return P * (1 - lip) + (np.array([0, 0, 1.52]) + (P - np.array([0, 0, 1.52])) * np.array([1, 0.80, 0.80])) * lip


def paint_cuff(u, v, P, N):
    a = turn(u)
    p = cloth(Paint(u.shape, NIGHT), P, 0.09)
    p.put(sm(0.30, 0.0, np.abs(np.sin(8 * a))), NIGHT_DARK, 0.8).put(sm(0.7, 1.0, np.abs(np.sin(8 * a))), NIGHT_LIGHT, 0.35)
    q = (u * 16) % 1 - 0.5
    p.put(star(q * 0.034, (v - 0.42) * 0.16, 0.014) & (np.floor(u * 16) % 2 == 0), BRASS_LIGHT, 0.95)
    p.put(np.abs(v - 0.70) < 0.022, BRASS, 0.9)
    return p.put(v > 0.78, 0x15131f, 0.95).c


add('cuff', cuff, 12, [0, 0.12, 0.40, 0.74, 1.0], (240, 110), paint_cuff, bc.rigid('forearm_L'), mirror=True)


def paint_wrist(u, v, P, N):
    p = cloth(Paint(u.shape, CREAM), P, 0.09)
    p.mul(1 + 0.16 * np.cos(u * 2 * PI * 9))
    p.put(np.abs(P[..., 0] - 0.742) < 0.004, CREAM_DARK, 0.8)
    return p.put(P[..., 0] > 0.765, skin(Paint(u.shape, SKIN), P).c).c


add('wrist', tube([(0.55, 0, 1.52), (0.65, 0, 1.52), (0.725, 0, 1.521), (0.755, 0, 1.522), (0.768, 0, 1.523), (0.792, 0, 1.526)],
                  [(0.040, 0.040), (0.039, 0.037), (0.034, 0.031), (0.042, 0.036), (0.030, 0.025), (0.030, 0.023)], (0, 0, 1)), 9, [0, 0.4, 0.66, 0.8, 0.88, 1.0], (100, 100), paint_wrist, wrist_weights, mirror=True)


def paint_hand(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P)
    p.put(gauss(P[..., 0] - (GRIP[0] + 0.012), 0.012) * sm(1.535, 1.55, P[..., 2]), 0xb06a54, 0.45)
    return p.c


M.hands(paint_hand, size=1.04)

# ================================================================ striped trousers and curled slippers
LEG = tube([(0.1, 0, 0.72), (0.1, 0, 0.60), (0.1, -0.002, 0.52), (0.1, 0.006, 0.40), (0.1, 0.008, 0.26), (0.1, 0.006, 0.15), (0.1, 0.004, 0.105)],
           [(0.060, 0.064), (0.063, 0.067), (0.065, 0.070), (0.070, 0.077), (0.073, 0.080), (0.078, 0.084), (0.054, 0.062)], (0, 1, 0))


def leg_d(u, v, P, fine):
    if not fine:
        return 0.004 * np.cos(u * 10 * PI) * sm(0.45, 0.15, P[..., 2])
    z = P[..., 2]
    return 0.004 * np.cos(u * 10 * PI) * sm(0.45, 0.15, z) + 0.006 * noise2(u * 5, z * 22, 3) * (0.4 + gauss(z - 0.52, 0.08) + gauss(z - 0.17, 0.07))


def paint_leg(u, v, P, N):
    p = cloth(Paint(u.shape, CREAM), P, 0.08)
    q = (u * 9) % 1
    p.put(sm(0.24, 0.20, np.abs(q - 0.5)), NIGHT, 0.95).put(np.abs(np.abs(q - 0.5) - 0.36) < 0.03, NIGHT, 0.7)
    p.put(sm(0.2, 1.1, fbm(P, 12)), CREAM_DARK, 0.25)
    return dirt(p, P, 0.26, MUD, 0.45).c


add('leg', displaced(LEG, leg_d), 11, [0, 0.2, 0.34, 0.52, 0.74, 0.91, 1.0], (180, 240), paint_leg, bc.leg_weights, mirror=True)


def paint_slipper(u, v, P, N):
    y, z = P[..., 1], P[..., 2]
    p = cloth(Paint(u.shape, NIGHT), P, 0.10)
    p.put(sm(0.3, 1.1, fbm(P, 22)), NIGHT_LIGHT, 0.4)
    p.put(z < 0.018, 0x2a1c14).put(np.abs(z - 0.021) < 0.003, BRASS, 0.8)
    p.put((z > 0.04) & crescent(P[..., 0] - 0.102, y + 0.105, 0.021), BRASS_LIGHT, 0.95)
    p.put(np.abs(z - 0.082 - 0.10 * (y + 0.02)) < 0.0055, BRASS, 0.8)
    return dirt(p, P, 0.07, MUD, 0.5).c


M.feet(paint_slipper, width=1.10, length=1.08, curl=0.055, size=(130, 110))
add('ankle', tube([(0.1, 0.006, 0.135), (0.1, 0.006, 0.085), (0.1, 0.008, 0.050)], [(0.036, 0.040), (0.038, 0.044), (0.040, 0.050)], (0, 1, 0)), 8, 2, (60, 30),
    lambda u, v, P, N: skin(Paint(u.shape, SKIN), P).mul(0.85).c, bc.foot_weights, mirror=True)

# ================================================================ the head: a calm, lean face, asleep
HEAD_ROWS = [(1.560, 0.044, 0.040, 0.050), (1.592, 0.046, 0.060, 0.054), (1.606, 0.046, 0.080, 0.058), (1.625, 0.054, 0.088, 0.066), (1.650, 0.062, 0.089, 0.080), (1.680, 0.069, 0.089, 0.092), (1.710, 0.073, 0.089, 0.100),
             (1.740, 0.074, 0.091, 0.101), (1.775, 0.066, 0.080, 0.092), (1.795, 0.044, 0.056, 0.066)]
MOUTH = 1.6455


def relief(ax, z, front, fine):
    k = np.clip((1.726 - z) / (1.726 - 1.6730), 0, 1)
    d = 0.0290 * np.where(z > 1.6730, k ** 0.95, sm(1.6600, 1.6740, z)) * gauss(ax, 0.0078 + 0.0040 * k)
    d = d + 0.0060 * gauss(ax - 0.0120, 0.0052) * gauss(z - 1.6735, 0.0058)
    d = d - 0.0080 * gauss(ax - 0.031, 0.017) * gauss(z - 1.7085, 0.0125) + 0.0060 * gauss(z - 1.7290, 0.0080) * sm(0.064, 0.03, ax)
    d = d + 0.0080 * gauss(ax - 0.0460, 0.0140) * gauss(z - 1.6860, 0.0110) - 0.0050 * gauss(ax - 0.0430, 0.0130) * gauss(z - 1.6560, 0.0120)
    d = d + 0.0050 * gauss(ax, 0.0200) * gauss(z - MOUTH - 0.0040, 0.0040) + 0.0068 * gauss(ax, 0.0170) * gauss(z - MOUTH + 0.0060, 0.0048)
    d = d - 0.0030 * gauss(ax, 0.014) * gauss(z - 1.6320, 0.0040) + 0.0085 * gauss(ax, 0.0170) * gauss(z - 1.6160, 0.0100)
    if fine:
        d = d - 0.0032 * gauss(z - MOUTH - 0.14 * np.clip(ax - 0.010, 0, 1), 0.0012) * sm(0.029, 0.022, ax)
        d = d - 0.0018 * gauss(ax - (0.0200 + (1.676 - z) * 0.55), 0.0024) * sm(1.680, 1.672, z) * sm(1.640, 1.650, z)
        d = d - 0.0010 * gauss(ax, 0.0022) * gauss(z - 1.6580, 0.0040)
        d = d + 0.0008 * noise(xyz(ax, z, 0), 90)
    return d


def paint_head(u, v, P, N):
    X, z = P[..., 0], P[..., 2]
    x, front = np.abs(X), P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.8)
    f = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    f(0.0, 1.676, 0.012, 0.011, 0xb9604f, 0.32)
    f(0.046, 1.676, 0.015, 0.011, 0xc0705c, 0.38)
    f(0.0, 1.690, 0.0032, 0.012, 0xf6d8bc, 0.5)
    f(0.043, 1.655, 0.013, 0.012, 0x9a6a54, 0.35)
    p.put(front & (np.hypot(x - 0.0085, (z - 1.6665) * 1.5) < 0.0028), 0x6a3a2e, 0.8)
    # Lips closed in a small, certain smile.
    lip = z - MOUTH - 0.14 * np.clip(x - 0.010, 0, 1)
    w = 1 - (x / 0.0245) ** 2
    p.put(front & (lip > 0) & (lip < 0.0062 * w), 0xa8604f, 0.75).put(front & (lip <= 0) & (lip > -0.0085 * w), 0xbf7763, 0.75)
    p.put(front * (np.abs(lip) < 0.0013) * sm(0.0290, 0.0255, x), 0x4a241d, 0.95)
    f(0.0275, 1.6485, 0.0025, 0.0035, 0x85503f, 0.5)
    # A day's beard.
    b = sm(1.662, 1.645, z - 0.35 * np.clip(x - 0.035, 0, 1)) * sm(1.590, 1.606, z)
    p.put(front * b * (0.55 + 0.45 * noise(P, 260)) * (1 - 0.85 * gauss(lip + 0.001, 0.007) * (x < 0.027)), 0x6e5140, 0.42)
    return p.put(sm(1.612, 1.596, z), 0x8a5c48, 0.55).c


HZ = np.array([1.560, 1.592, 1.606, 1.618, 1.632, 1.6425, 1.6520, 1.6620, 1.6730, 1.6840, 1.6980, 1.7130, 1.7290, 1.7500, 1.775, 1.795])
add('head', skull(HEAD_ROWS, relief, 1.56, 1.795), 24, (HZ - 1.56) / 0.235, (360, 270), paint_head, HEAD, ao=0.25, bump=0.6)
add('ear', tube([(0.066, 0.004, 1.660), (0.077, 0.010, 1.680), (0.082, 0.016, 1.702), (0.074, 0.012, 1.718)], [(0.004, 0.006), (0.008, 0.013), (0.009, 0.017), (0.002, 0.005)], (0, 1, 0)), 6, 4, (40, 50),
    lambda u, v, P, N: skin(Paint(u.shape, 0xc99478), P).put(gauss(np.sin(u * 2 * PI) + 0.2, 0.35), 0x8f5442, 0.5).c, HEAD, mirror=True, ao=0.4)

# ---- the sleeping mask, with the eyes he shows the world: wide, golden and awake
MASK_Z = 1.7060


def mask_half(ax):
    """Half its height, |x| from the middle: two lobes, narrowed over the nose, then the strap."""
    return 0.0100 + 0.0240 * gauss(np.maximum(np.abs(ax - 0.040) - 0.012, 0), 0.024) - 0.0020 * gauss(ax, 0.008)


def mask(u, v, fine):
    s = (u * 2 - 1) * 1.52
    ax = 0.080 * np.abs(np.sin(s))
    h = mask_half(ax) * (1 - 0.60 * sm(1.12, 1.45, np.abs(s)))
    k = v * 2 - 1
    z = MASK_Z + k * h - 0.0040 * gauss(ax, 0.013) * (k < 0) * k
    puff = 0.0110 * np.sqrt(np.clip(1 - k ** 4, 0, 1)) * (0.7 + 0.3 * gauss(ax - 0.034, 0.02))
    nose = 0.0120 * gauss(ax, 0.013) * (0.6 - 0.5 * k)
    d = -0.003 + puff + nose
    if fine:
        d = d + 0.0010 * noise2(s * 9, k * 4, 4)
    return xyz((0.0775 + d) * np.sin(s), -(0.0935 + d) * np.cos(s) + 0.002, z)


def paint_mask(u, v, P, N):
    s, k = (u * 2 - 1) * 1.52, v * 2 - 1
    X = P[..., 0]
    x, z = np.abs(X), P[..., 2]
    p = cloth(Paint(u.shape, NIGHT), P, 0.07)
    p.put(sm(0.2, 0.9, k), NIGHT_LIGHT, 0.35)
    p.put(np.abs(k) > 0.86, BRASS).put(np.abs(np.abs(k) - 0.84) < 0.03, NIGHT_DARK, 0.9)
    p.put((np.abs(k) > 0.86) & ((s * 26) % 1 < 0.22), BRASS_DARK, 0.8)
    # The embroidered eyes: satin-stitched cream and gold, too big and too open.
    ex, ez = (x - 0.0340) / 0.0225, (z - MASK_Z + 0.0025) / 0.0150
    lid = 1 - np.clip(np.abs(ex), 0, 2) ** 2.2
    lens = (np.abs(ez) < lid)
    p.put(np.abs(ez) < lid + 0.26, NIGHT_DARK)
    p.put(lens, CREAM_LIGHT).put(lens & ((ez * 7) % 1 < 0.22), 0xcdbf9f, 0.6)
    r, a = np.hypot(x - 0.0340, z - MASK_Z), np.arctan2(z - MASK_Z, x - 0.0340)
    p.put(lens & (r < 0.0105), BRASS_DARK).put(lens & (r < 0.0092), 0xf0b440).put(lens & (r < 0.0092) & ((a * 11 / PI) % 1 < 0.35), 0xb87420, 0.8)
    p.put(lens & (r < 0.0046), 0x100c14)
    p.put(np.hypot(X - np.sign(X) * 0.0340 + 0.0030, z - MASK_Z - 0.0034) < 0.0019, 0xffffff)
    # Lashes, in long gold stitches.
    ray = (np.abs(ex) < 1.0) & (np.abs(ez) > lid + 0.30) & (ez > 0) & (ez < lid + 0.72) & ((ex * 4.5 - 0.4 * ex * ez) % 1 < 0.38)
    return p.put(ray & (np.abs(k) < 0.82), BRASS_LIGHT, 0.95).c


add('mask', mask, [0, 0.08, 0.16, 0.24, 0.31, 0.38, 0.44, 0.5, 0.56, 0.62, 0.69, 0.76, 0.84, 0.92, 1.0], [0, 0.12, 0.38, 0.64, 0.88, 1.0], (420, 130), paint_mask, HEAD, closed=False,
    axis=lambda P: np.array([0, 0.0, MASK_Z]), ao=0.15, bump=0.8)

# ---- dark hair, slept on, sticking out under the cap


def hair_shell(u, v, fine):
    t = 1.50 + u * (2 * PI - 3.00)
    low = 1.600 + 0.050 * sm(1.0, 1.62, np.abs(t - PI)) + 0.010 * np.cos(9 * t)
    z = 1.770 + (low - 1.770) * v
    rx = np.interp(z, [1.59, 1.64, 1.70, 1.77], [0.064, 0.080, 0.085, 0.080])
    ry = np.interp(z, [1.59, 1.64, 1.70, 1.77], [0.074, 0.094, 0.108, 0.104])
    d = 0.007 * v * np.cos(9 * t) + (0.004 * strand_noise(u, v, 50, 2.0) if fine else 0)
    return ring(t, rx + d, ry + d, 0.006, z)


add('hair', hair_shell, 14, 4, (220, 100), strands(*HAIRS, 3.0, 50, 0.4), HEAD, closed=False, axis=lambda P: np.array([0, 0.01, 1.70]), ao=0.6)
for i, (path, r) in enumerate([
        ([(0.066, -0.040, 1.750), (0.084, -0.054, 1.725), (0.092, -0.052, 1.690), (0.086, -0.050, 1.655)], 0.013),
        ([(0.074, 0.030, 1.700), (0.096, 0.036, 1.670), (0.112, 0.044, 1.645), (0.134, 0.050, 1.648)], 0.015),
        ([(0.046, 0.090, 1.690), (0.062, 0.122, 1.655), (0.076, 0.142, 1.622), (0.098, 0.166, 1.620)], 0.016)]):
    M.lock(f'lock{i}', path, [(r * 0.8, r * 0.6), (r, r * 0.75), (r * 0.8, r * 0.6), (0.001, 0.001)], (1, 0, 0.2), HAIRS, sides=5, segs=4, size=(36, 60), weights=HEAD, seed=float(i))

# ================================================================ the nightcap: over the brow, slumped, and a long way down behind his left shoulder
CAP = CubicSpline(np.linspace(0, 1, 9), np.array([  # its middle, and its radii across and up
    (0.000, 0.004, 1.735, 0.092, 0.110), (0.000, 0.010, 1.766, 0.088, 0.106), (0.012, 0.050, 1.780, 0.074, 0.074), (0.052, 0.132, 1.768, 0.060, 0.056), (0.112, 0.214, 1.708, 0.052, 0.046),
    (0.166, 0.276, 1.608, 0.044, 0.040), (0.204, 0.308, 1.490, 0.035, 0.032), (0.224, 0.312, 1.370, 0.025, 0.023), (0.222, 0.300, 1.260, 0.010, 0.010)]))


def cap(u, v, fine):
    c = CAP(v)
    q = c[..., :3]
    a = CAP(np.clip(v, 0.0, 1), 1)[..., :3]
    # Upright where it sits on the head, along its own length after that.
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    k = sm(0.05, 0.36, v)[..., None]
    a = np.array([0, 0.16, 1.0]) * (1 - k) + a * k
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    side = np.array([1.0, 0, 0]) * (1 - k) + np.array([0.80, -0.55, 0.0]) * k
    side = side - a * (side * a).sum(-1, keepdims=True)
    side = side / np.linalg.norm(side, axis=-1, keepdims=True)
    back = np.cross(a, side)
    t = u * 2 * PI
    w = 1 + 0.07 * np.sin(v * 44 + 1.5 * np.sin(t)) * sm(0.25, 0.4, v)
    if fine:
        w = w + 0.05 * noise2(t * 1.5, v * 26, 6) + 0.03 * np.cos(9 * t + 9 * v)
    P = q + side * (c[..., 3] * np.cos(t) * w)[..., None] + back * (c[..., 4] * np.sin(t) * w)[..., None]
    P[..., 2] = np.where(v < 0.55, 1.832 - 0.012 * np.log1p(np.exp((1.832 - P[..., 2]) / 0.012)) * 1.0, P[..., 2])  # never above anyone's head
    return P


def paint_cap(u, v, P, N):
    p = Paint(u.shape, 0xcdbf9f)
    s = (v * 17 + 0.10 * np.sin(u * 2 * PI)) % 2 < 1
    p.put(s, NIGHT)
    e = np.abs(((v * 17 + 0.10 * np.sin(u * 2 * PI)) % 1) - 0.5) > 0.44
    p.put(e, BRASS, 0.75)
    knit = np.cos(u * 2 * PI * 46) * 0.5 + np.cos(v * 420 + 2 * np.abs(((u * 46) % 1) - 0.5) * 5) * 0.5
    p.mul(1 + 0.10 * knit)
    return cloth(p, P, 0.06).put(sm(0.6, 1.2, fbm(P, 13)), 0x54473a, 0.30).c


add('cap', cap, 14, [0, 0.07, 0.14, 0.21, 0.28, 0.36, 0.45, 0.54, 0.64, 0.75, 0.87, 1.0], (300, 420), paint_cap, HEAD, axis=lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape), ao=0.7)


def brim(u, v, fine):
    """Its turned-up edge, a fat roll of dark wool set low on the brow."""
    t, a = turn(u), v * 2 * PI
    w = 0.0165 + (0.002 * np.cos(46 * t) if fine else 0)
    return ring(t, 0.087 + w * np.cos(a), 0.108 + w * np.cos(a), 0.004, 1.753 + 0.006 * np.sin(t) - 0.010 * np.cos(t) * -1 + 1.25 * w * np.sin(a))


add('brim', brim, 18, 6, (300, 60), lambda u, v, P, N: cloth(Paint(u.shape, NIGHT), P, 0.10).put(sm(0.3, -0.9, np.cos(46 * turn(u))), NIGHT_DARK, 0.7).put(sm(0.4, 1.0, np.cos(46 * turn(u))), NIGHT_LIGHT, 0.5).c, HEAD,
    axis=lambda P: np.broadcast_to(P[:-1].mean(0, keepdims=True), P.shape), ao=0.4)

# ---- the moon on the end of it
MOON = np.array([0.222, 0.298, 1.175])


def moon(u, v, fine):
    th = PI * (0.30 + 1.62 * v)  # round the crescent, horn to horn
    r = 0.0265 * np.sin(PI * np.clip(v, 0.0, 1.0)) ** 0.75 + 0.0008
    a = u * 2 * PI
    R = 0.050 - 0.4 * r
    h = R + r * np.cos(a)
    out = np.array([0.80, 0.60, 0.0])
    return MOON + out * (h * np.cos(th))[..., None] + np.array([0, 0, 1.0]) * (h * np.sin(th))[..., None] + np.array([-0.60, 0.80, 0.0]) * (0.62 * r * np.sin(a))[..., None]


add('moon', moon, 7, 10, (70, 170), lambda u, v, P, N: metal(Paint(u.shape, BRASS), P, N, 1.0, 0.0).put(sm(0.7, 1.2, noise(P, 50)), BRASS_DARK, 0.4).c, HEAD, ao=0.4,
    axis=lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape))
add('moon_ring', tube([(0.222, 0.300, 1.275), (0.224, 0.300, 1.245), (0.222, 0.298, 1.214)], [(0.012, 0.012), (0.015, 0.015), (0.006, 0.006)], (0, 1, 0)), 6, 3, (30, 24), cord_paint(3), HEAD, ao=0.4)

result = M.finish()
