"""
Generates the Jester Body: an imp that a court took for its fool. A grinning devil's mask in red lacquer, broken open round one mad human
eye, short black horns, a great three-pointed cap of bells hanging wide and low, half Team-coloured motley and half black and bone, and
very long shoes that curl up to a bell. He keeps a little king on his belt, by the neck.

    python art/build_jester.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('jester')
add = M.add

# ---- colours (sRGB)
BONE, BONE_DARK, BONE_LIGHT = 0xd9c8a4, 0x86704e, 0xf6ead0
INK, INK_LIGHT, INK_DARK = 0x39303d, 0x6b5e70, 0x1b161f
RED, RED_DARK, RED_LIGHT = 0xb02822, 0x5a0f14, 0xf07a62
GOLD, GOLD_DARK, GOLD_LIGHT = 0xc89a40, 0x5c3f18, 0xffe39a
PALE = 0xd6bfae
HEAD = bc.rigid('head')


def flip(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1.0, 1, 1])


def right_weights(w):
    def out(p):
        q = p.copy()
        q.x = -q.x
        return {(n[:-2] + '_R' if n.endswith('_L') else n): x for n, x in w(q).items()}
    return out


def gold(p, P, N):
    return metal(p, P, N, 1.0, dents=0.6).put(sm(0.4, 1.1, noise(P, 45)), GOLD_DARK, 0.35)


def folds(p, P, N, dark, light, amount=0.45):
    """The cast's cloth: light on what faces up, dark on what faces down."""
    return p.put(sm(0.05, 0.9, N[..., 2]), light, amount).put(sm(-0.05, -0.8, N[..., 2]), dark, amount)


def bands(p, s, P, a=BONE, b=INK, edge=0.05):
    """Black and bone stripes (`s` counts them), sewn together."""
    f = s % 2
    p.put(f < 1, a).put(f >= 1, b)
    k = np.minimum(f % 1, 1 - f % 1)
    p.put(k < edge, INK_DARK, 0.7)
    p.put(sm(0.5, 1.2, fbm(P, 16)) * (f < 1), BONE_DARK, 0.5)
    return p


def lozenges(p, a, b, light=0xf8f8f8, dark=0x747474):
    """Motley in the Team colour: diamonds of two shades, a pale thread along every seam."""
    q, r = a + b, a - b
    p.put((np.floor(q) + np.floor(r)) % 2 < 1, light).put((np.floor(q) + np.floor(r)) % 2 >= 1, dark)
    e = np.minimum(np.abs(q - np.round(q)), np.abs(r - np.round(r)))
    p.put(e < 0.075, 0x3a3a3a, 0.6)
    s = np.where(np.abs(q - np.round(q)) < np.abs(r - np.round(r)), r, q)
    return p.put(stitches(s * 7, e, 0.030, 0.6), TEAM_LIGHT, 0.95)


def bell(name, c, r, weights, segs=7, size=(44, 40), **k):
    """A round brass bell hanging from its top at `c`, slit across below."""
    c = np.array(c, float) - np.array([0, 0, r])
    prof = profile([(0, 0.001, 1.25), (0.10, 0.22, 1.18), (0.22, 0.45, 0.95), (0.45, 0.98, 0.25), (0.55, 1.10, 0.0), (0.65, 0.98, -0.25), (0.85, 0.62, -0.78), (1.0, 0.001, -1.0)])

    def fn(u, v, fine):
        a = u * 2 * PI
        q, h = prof(v)
        return c + r * xyz(q * np.cos(a), q * np.sin(a), h)

    def paint(u, v, P, N):
        p = gold(Paint(u.shape, GOLD), P, N)
        d = (P - c) / r
        p.put(np.abs(v - 0.55) < 0.030, GOLD_LIGHT, 0.8).put(np.abs(np.abs(v - 0.55) - 0.042) < 0.012, GOLD_DARK, 0.9)
        slot = (d[..., 2] < -0.25) & (np.abs(d[..., 0]) < 0.11)
        p.put(slot | ((d[..., 2] < -0.2) & (np.hypot(d[..., 0], d[..., 2] + 0.32) < 0.20)), 0x1a0f08)
        return p.put(np.hypot(d[..., 0] + 0.35, d[..., 2] - 0.42) < 0.17, 0xfff6cf, 0.9 * 1.0).c
    add(name, fn, segs, [0, 0.22, 0.45, 0.65, 0.85, 1.0], size, paint, weights, ao=0.5, **k)


# ================================================================ the doublet: narrow, in motley (Team colour)
TRUNK = profile([
    (1.00, 0.136, 0.104, 0.0), (1.09, 0.114, 0.090, 0.0), (1.20, 0.120, 0.094, 0.0), (1.32, 0.146, 0.110, 0.0), (1.42, 0.162, 0.110, 0.002), (1.49, 0.162, 0.094, 0.006),
    (1.540, 0.120, 0.074, 0.010), (1.575, 0.066, 0.060, 0.008), (1.62, 0.052, 0.052, 0.004)])
T0, T1 = 1.00, 1.62


def trunk(u, v, fine):
    t, z = turn(u), T0 + (T1 - T0) * v
    rx, ry, y0 = TRUNK(z)
    d = 0.0
    if fine:
        d = 0.005 * noise2(t * 4 + z * 14, z * 12, 3) * gauss(z - 1.12, 0.12) + 0.003 * noise2(t * 6, z * 20, 5)
        d = d - 0.004 * gauss(t * rx, 0.004)
    return ring(t, rx + d, ry + d, y0, z)


def paint_trunk(u, v, P, N):
    z = P[..., 2]
    p = lozenges(Paint(u.shape, TEAM), u * 6, z / 0.150)
    folds(p, P, N, 0x808080, TEAM_LIGHT, 0.25)
    cloth(p, P, 0.07)
    p.put(sm(0.7, 1.2, fbm(P, 11)), 0x6e665e, 0.35)
    return p.put((np.abs(P[..., 0]) < 0.0025) & (P[..., 1] < 0), 0x2c2c2c, 0.9).c


add('trunk', trunk, 18, (np.array([1.00, 1.08, 1.17, 1.27, 1.36, 1.44, 1.50, 1.545, 1.62]) - T0) / (T1 - T0), (360, 260), paint_trunk, bc.trunk_weights, team=True)

for i, z in enumerate((1.375, 1.290, 1.205)):
    rx, ry, y0 = TRUNK(z)
    add(f'pompon{i}', slab((0, y0 - ry - 0.012, z), (0.021, 0.017, 0.021), 2.1), 7, SLAB_V, (30, 30),
        lambda u, v, P, N: fur(Paint(u.shape, BONE_LIGHT), P * 1.0, (0, 1, 0), 0xffffff, BONE_DARK, 0.9, 260).c, bc.trunk_weights, ao=0.5)

# ================================================================ two skirts of long points: black and bone over it, the Team colour under
FLARE = profile([(0.60, 0.292, 0.262, 0.010), (0.72, 0.262, 0.232, 0.008), (0.85, 0.224, 0.190, 0.004), (0.97, 0.178, 0.140, 0.0), (1.05, 0.138, 0.110, 0.0), (1.12, 0.126, 0.102, 0.0)])


def dags(u, n, phase):
    """0 in the notch between two points, 1 at a point's tip."""
    q = (u * n + phase) % 1.0
    return 1 - np.abs(2 * q - 1)


def skirt(n, phase, notch, tip, off):
    def fn(u, v, fine):
        t = turn(u)
        k = dags(u, n, phase)
        hem = notch + (tip - notch) * k + 0.020 * np.sin(2 * t + 1)
        z = 1.105 + (hem - 1.105) * v
        rx, ry, y0 = FLARE(z)
        d = off + 0.020 * v * (k - 0.5) + 0.022 * v ** 3 * k
        if fine:
            d = d + 0.005 * noise2(t * 5, z * 8, 7) * v - 0.004 * gauss(k, 0.10) * v
        return ring(t, rx + d, ry + d, y0, z)
    return fn


def hemline(p, u, v, n, phase, length, colour, width=0.012, inner=0.0):
    """A cord along the edge of the points."""
    k = dags(u, n, phase)
    e = (1 - v) * length * (0.55 + 0.45 * k)
    return p.put((e > inner) & (e < inner + width), colour)


def paint_under(u, v, P, N):
    p = Paint(u.shape, 0xe6e6e6)
    k = dags(u, 10, 0.5)
    p.put(sm(0.3, 0.0, k) * sm(0.1, 0.6, v), 0x7c7c7c, 0.6).put(sm(0.6, 1.0, k), TEAM_LIGHT, 0.5)
    folds(p, P, N, 0x808080, TEAM_LIGHT, 0.2)
    hemline(p, u, v, 10, 0.5, 0.42, 0x5a5a5a, 0.060)
    e = (1 - v) * 0.42 * (0.55 + 0.45 * k)
    p.put((e > 0.012) & (e < 0.052) & runes(u * 50, np.clip((e - 0.012) / 0.040, 0, 1)), TEAM_LIGHT, 0.95)
    hemline(p, u, v, 10, 0.5, 0.42, TEAM_LIGHT, 0.007)
    cloth(p, P, 0.08)
    return dirt(p, P, 0.85, 0x6a6058, 0.35).c


def paint_over(u, v, P, N):
    n = np.floor(u * 10)
    k = dags(u, 10, 0.0)
    p = Paint(u.shape, INK).put(n % 2 < 1, BONE)
    p.put(sm(0.22, 0.0, k) * sm(0.0, 0.4, v), INK_DARK, 0.7)
    p.put((n % 2 < 1) * sm(0.4, 1.2, fbm(P, 16)), BONE_DARK, 0.45).put((n % 2 >= 1) * sm(0.2, 0.9, N[..., 2]), INK_LIGHT, 0.5)
    hemline(p, u, v, 10, 0.0, 0.25, GOLD_DARK, 0.014)
    hemline(p, u, v, 10, 0.0, 0.25, GOLD, 0.010, 0.002)
    return cloth(p, P, 0.09).c


SK = np.linspace(0, 1, 41)
add('under', skirt(10, 0.5, 0.86, 0.63, 0.000), SK, [0, 0.3, 0.62, 1.0], (480, 200), paint_under, robe_weights, team=True)
add('over', skirt(10, 0.0, 0.985, 0.835, 0.016), SK[::2], [0, 0.45, 1.0], (400, 120), paint_over, robe_weights)


def belt(u, v, fine):
    t, a = turn(u), v * 2 * PI
    d = 0.013 * np.cos(a)
    if fine:
        d = d + 0.0015 * noise2(t * 8, v * 3, 2)
    return ring(t, 0.139 + d, 0.115 + d, 0, 1.095 + 0.024 * np.sin(a) - 0.010 * np.sin(t))


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, 0x4a3029), P)
    p.put(np.abs(v - 0.0) < 0.02, INK_DARK, 0.4)
    q = np.minimum(v, 1 - v)
    return p.put(np.hypot(((u * 22) % 1 - 0.5) * 0.036, q * 0.13) < 0.0085, GOLD).put(np.hypot(((u * 22) % 1 - 0.42) * 0.036, (v if True else q) * 0.13 - 0.003) < 0.003, GOLD_LIGHT).put(np.abs(q - 0.17) < 0.025, INK_DARK, 0.7).c


belt_w = lambda p: robe_weights(Vector((p.x, p.y, 1.09)))
add('belt', belt, 18, 5, (360, 50), paint_belt, belt_w, axis=lambda P: np.broadcast_to(P[:-1].mean(0, keepdims=True), P.shape))


def paint_buckle(u, v, P, N):
    x, z = P[..., 0] / 0.040, (P[..., 2] - 1.090) / 0.040
    p = gold(Paint(u.shape, GOLD), P, N)
    # A small devil's face in brass.
    p.put(np.hypot((np.abs(x) - 0.36) * 1.0, (z - 0.16 - 0.3 * (np.abs(x) - 0.36)) * 1.9) < 0.20, 0x1a0f08)
    p.put((np.abs(z + 0.34 - 0.5 * x ** 2) < 0.13) & (np.abs(x) < 0.52), 0x1a0f08)
    return p.put((np.abs(z + 0.34 - 0.5 * x ** 2) < 0.10) & (np.abs(x) < 0.48) & (np.abs((x * 5) % 1 - 0.5) < 0.36), GOLD_LIGHT).c


add('buckle', slab((0, -0.132, 1.090), (0.040, 0.016, 0.040), 2.6), 9, SLAB_V, (70, 66), paint_buckle, belt_w, ao=0.3)

# ---- the little king, hung by the neck
KX, KY = -0.150, -0.172
KING = robe_weights(Vector((KX, KY, 0.96)))
king_w = lambda p: bc.blend(belt_w(p), KING, bc.smooth(1.08, 1.02, p.z))
add('noose', tube([(-0.112, -0.095, 1.105), (-0.140, -0.150, 1.075), (KX, KY, 1.030), (KX, KY - 0.004, 1.005)], [(0.006, 0.006)] * 4, (0, 1, 0)), 4, 3, (16, 50),
    lambda u, v, P, N: Paint(u.shape, 0xb49a6c).put((v * 12 + u) % 1 < 0.4, 0x5e482e, 0.8).c, king_w)


def king(u, v, fine):
    prof = profile([(0, 0.022, 0.000), (0.06, 0.026, 0.012), (0.10, 0.018, -0.004), (0.18, 0.026, -0.018), (0.30, 0.024, -0.038), (0.36, 0.010, -0.046), (0.42, 0.020, -0.054), (0.60, 0.027, -0.092), (0.80, 0.036, -0.135), (1.0, 0.030, -0.140)])
    r, h = prof(v)
    a = turn(u)
    x, y, z = r * np.sin(a), -0.85 * r * np.cos(a), h + 0.010 * (v < 0.05) * np.cos(5 * a)
    c, s = math.cos(0.22), math.sin(0.22)  # his head on one side, his feet off the ground
    return xyz(KX + c * x - s * z, KY + y, 1.010 + s * x + c * z)


def paint_king(u, v, P, N):
    x = turn(u)
    p = Paint(u.shape, 0x7a2a52)
    p.put(v < 0.105, GOLD).put((v > 0.105) & (v < 0.34), 0xe2c09c).put((v > 0.25) & (v < 0.36) & (np.abs(x) < 1.2), 0xb9b0a4)
    for s in (-1, 1):  # crosses for eyes
        dx, dz = (x - s * 0.42) * 0.024, (v - 0.185) * 0.16
        p.put((np.abs(np.abs(dx) - np.abs(dz)) < 0.0014) & (np.abs(dx) < 0.0055), 0x201418)
    p.put((v > 0.40) & (np.abs(x) < 0.28), 0xe9e0cc).put((v > 0.90), 0xe9e0cc).put((v > 0.9) & (np.sin(x * 9) > 0.5), 0x201418)
    return cloth(p, P, 0.10).c


add('king', king, 8, [0, 0.10, 0.18, 0.30, 0.36, 0.46, 0.80, 1.0], (90, 130), paint_king, king_w, ao=0.6)

# ================================================================ hose: his left leg striped, his right in the Team colour
LEG = tube([(0.1, 0.004, 0.94), (0.1, 0.000, 0.80), (0.1, -0.002, 0.66), (0.1, -0.004, 0.54), (0.1, 0.008, 0.40), (0.1, 0.010, 0.31), (0.1, 0.004, 0.19), (0.1, 0.004, 0.105), (0.1, 0.004, 0.06)],
           [(0.076, 0.084), (0.073, 0.080), (0.061, 0.066), (0.049, 0.053), (0.051, 0.058), (0.050, 0.058), (0.038, 0.043), (0.032, 0.038), (0.034, 0.040)], (0, 1, 0))
leg = displaced(LEG, lambda u, v, P, f: 0.0045 * noise2(np.sin(u * 2 * PI) * 2 + P[..., 2] * 24, P[..., 2] * 16, 3) * (gauss(P[..., 2] - 0.54, 0.09) + gauss(P[..., 2] - 0.12, 0.06)) if f else 0 * u)
LV = [0, 0.18, 0.33, 0.45, 0.60, 0.75, 0.88, 1.0]


def round_light(p, P, cx=0.1):
    """A limb's own light: darker toward its inner side."""
    return p.mul(1 - 0.22 * sm(0.0, 0.05, cx - np.abs(P[..., 0])))


def paint_striped_leg(u, v, P, N):
    p = bands(Paint(u.shape, BONE), P[..., 2] / 0.066 + 0.10 * np.sin(u * 2 * PI), P)
    return dirt(cloth(round_light(p, P), P, 0.08), P, 0.22, 0x4a3f36, 0.5).c


def paint_team_leg(u, v, P, N):
    p = Paint(u.shape, 0xe4e4e4)
    lozenges(p, u * 3, P[..., 2] / 0.17, 0xf0f0f0, 0x8c8c8c)
    return dirt(cloth(round_light(p, P), P, 0.08), P, 0.22, 0x5a5048, 0.5).c


add('leg', leg, 9, LV, (130, 230), paint_striped_leg, bc.leg_weights, ao=0.8)
add('leg_right', flip(leg), 9, LV, (130, 230), paint_team_leg, right_weights(bc.leg_weights), ao=0.8, team=True)

# ---- the shoes, half as long again as his shins, curled up to a bell
SHOE = tube([(0.1, 0.076, 0.050), (0.1, 0.060, 0.048), (0.1, 0.000, 0.052), (0.104, -0.080, 0.042), (0.110, -0.170, 0.030), (0.116, -0.262, 0.030), (0.122, -0.340, 0.058), (0.125, -0.375, 0.115), (0.125, -0.345, 0.168), (0.125, -0.295, 0.172)],
            [(0.002, 0.002), (0.038, 0.034), (0.048, 0.047), (0.038, 0.054), (0.030, 0.050), (0.025, 0.038), (0.021, 0.028), (0.018, 0.021), (0.013, 0.014), (0.004, 0.004)], (1, 0, 0))


def shoe(u, v, fine):
    P = SHOE(u, v, fine)
    P[..., 2] = np.where(P[..., 2] < 0.012, 0.004 + 0.3 * np.clip(P[..., 2], 0, None), P[..., 2])
    if fine:
        P = P + xyz(0, 0, 0.003 * np.cos(v * 130) * gauss(v - 0.38, 0.10) * (P[..., 2] > 0.03))
    return P


def shoe_weights(p):
    return {'foot_L': 1.0} if p.y < -0.06 else bc.foot_weights(p)


def paint_shoe(u, v, P, N):
    p = leather(Paint(u.shape, 0x5a4048), P, 0.8)
    folds(p, P, N, 0x2a1a22, 0x9c7a72, 0.5)
    p.put(np.abs(P[..., 0] - 0.1 - 0.06 * v) < 0.0035, INK_DARK, 0.8 * 1.0)
    p.put(P[..., 2] < 0.014, 0x1e1210)
    p.put(np.abs(v - 0.76) < 0.010, GOLD, 0.9)
    return dirt(p, P, 0.07, 0x54473a, 0.5).c


add('shoe', shoe, 9, [0, 0.08, 0.2, 0.34, 0.48, 0.60, 0.70, 0.79, 0.88, 1.0], (120, 190), paint_shoe, shoe_weights, mirror=True)
bell('shoe_bell', (0.125, -0.288, 0.168), 0.022, shoe_weights, 6, (36, 34), mirror=True)


def anklet(u, v, fine):
    t = turn(u)
    k = dags(u, 7, 0.0)
    z = 0.150 - v * (0.030 + 0.050 * k)
    r = 0.040 + 0.040 * v ** 0.8
    return ring(t, r, r * 1.08, 0.004, z) + xyz(0.1, 0, 0)


add('anklet', anklet, 14, [0, 0.5, 1.0], (120, 40), lambda u, v, P, N: cloth(Paint(u.shape, INK).put(np.floor(u * 7) % 2 < 1, BONE).put(v > 0.88, GOLD).put(sm(0.3, 0.0, v), INK_DARK, 0.6), P, 0.08).c,
    lambda p: bc.blend({'shin_L': 1}, {'foot_L': 1}, bc.smooth(0.12, 0.05, p.z)), mirror=True, ao=0.6)

# ================================================================ sleeves: puffed and slashed above, close below, a cuff of points
SLEEVE = profile([(0.10, 0.050, 0.054, 1.496), (0.16, 0.068, 0.066, 1.500), (0.235, 0.080, 0.074, 1.506), (0.31, 0.072, 0.068, 1.514), (0.365, 0.045, 0.045, 1.520),
                  (0.44, 0.046, 0.046, 1.52), (0.52, 0.042, 0.042, 1.52), (0.62, 0.040, 0.040, 1.52), (0.70, 0.032, 0.031, 1.52)])


def sleeve(u, v, fine):
    x = 0.10 + 0.60 * v
    hy, hz, cz = SLEEVE(x)
    a = u * 2 * PI
    puff = sm(0.36, 0.28, x)
    d = 0.007 * puff * np.cos(8 * a)
    if fine:
        d = d + 0.004 * puff * noise2(a * 5, x * 12, 3) + 0.004 * (1 - puff) * noise2(np.cos(a) * 2 + x * 42, np.sin(a) * 2 + 9, 6)
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def slashes(u, P):
    """The panes of the puff: a mask of the slits between them."""
    x = P[..., 0]
    x = np.abs(x)
    return (np.cos(8 * u * 2 * PI) < -0.45 + 6 * np.abs(x - 0.235) ** 1.1) & (x < 0.335) & (x > 0.14)


def paint_team_sleeve(u, v, P, N):
    x = np.abs(P[..., 0])
    p = Paint(u.shape, 0xececec)
    lozenges(p, u * 3, x / 0.17, 0xf4f4f4, 0x6a6a6a)
    p.put(x < 0.355, 0xe6e6e6)
    folds(p, P, N, 0x808080, TEAM_LIGHT, 0.3)
    p.put(slashes(u, P), 0x484848).put(np.abs(x - 0.362) < 0.012, 0x3a3a3a).put(np.abs(x - 0.362) < 0.004, TEAM_LIGHT)
    return cloth(p, P, 0.08).c


def paint_striped_sleeve(u, v, P, N):
    x = np.abs(P[..., 0])
    p = bands(Paint(u.shape, BONE), x / 0.052, P)
    q = Paint(u.shape, INK)
    folds(q, P, N, INK_DARK, INK_LIGHT, 0.5)
    q.put(slashes(u, P), BONE).put(slashes(u, P) * sm(0.4, 1.2, fbm(P, 24)), BONE_DARK, 0.6)
    p.put(x < 0.355, q.c).put(np.abs(x - 0.362) < 0.012, INK_DARK).put(np.abs(x - 0.362) < 0.005, GOLD)
    folds(p, P, N, INK_DARK, BONE_LIGHT, 0.18)
    return cloth(p, P, 0.08).c


SV = (np.array([0.10, 0.16, 0.235, 0.31, 0.365, 0.44, 0.52, 0.60, 0.70]) - 0.10) / 0.60
add('sleeve', sleeve, 12, SV, (190, 220), paint_team_sleeve, arm_weights, ao=0.6, team=True)
add('sleeve_right', flip(sleeve), 12, SV, (190, 220), paint_striped_sleeve, right_weights(arm_weights), ao=0.6)


def cuff(u, v, fine):
    a = u * 2 * PI
    k = dags(u, 7, 0.0)
    r = 0.033 + 0.058 * v ** 0.9
    return xyz(0.725 - v * (0.030 + 0.085 * k), r * np.cos(a), 1.52 + r * np.sin(a))


def paint_cuff(u, v, P, N):
    p = Paint(u.shape, BONE).put(np.floor(u * 7) % 2 < 1, INK)
    p.put(sm(0.4, 0.0, v), INK_DARK, 0.6).put(v > 0.90, GOLD)
    return cloth(p, P, 0.08).c


add('cuff', cuff, 14, [0, 0.5, 1.0], (150, 60), paint_cuff, wrist_weights, mirror=True, axis=lambda P: P * np.array([1, 0, 0]) + np.array([0.02, 0, 1.52]), ao=0.7)


def paint_hand(u, v, P, N):
    p = leather(Paint(u.shape, 0x3a3036), P, 0.8)
    folds(p, P, N, INK_DARK, 0x77686f, 0.45)
    return p


def paint_glove(u, v, P, N):
    p = paint_hand(u, v, P, N)
    return p.put((np.abs((v * 3.2) % 1 - 0.5) < 0.05), INK_DARK, 0.5).put((v > 0.80) & (np.abs(P[..., 1]) < 0.045), 0xa83428, 0.8).c


add('wrist', tube([(0.675, 0, 1.52), (0.72, 0, 1.521), (0.76, 0, 1.522), (0.79, 0, 1.526)], [(0.034, 0.034), (0.034, 0.033), (0.030, 0.026), (0.032, 0.022)], (0, 0, 1)), 8, 3, (70, 50), paint_hand, wrist_weights, mirror=True)
M.hands(paint_glove, size=1.10)

# ================================================================ the collar: two layers of points over the shoulders, a bell on every one
MANTLE = [  # at each heading round the neck (0 in front): out from the collar
    (0, [(0, -0.064, 1.575), (0, -0.112, 1.530), (0, -0.142, 1.455), (0, -0.158, 1.370)]),
    (45, [(0.052, -0.050, 1.582), (0.118, -0.096, 1.556), (0.186, -0.130, 1.480), (0.224, -0.156, 1.380)]),
    (90, [(0.070, 0.008, 1.592), (0.165, 0.008, 1.612), (0.272, 0.006, 1.614), (0.372, 0.000, 1.580)]),
    (135, [(0.052, 0.062, 1.594), (0.118, 0.106, 1.568), (0.186, 0.144, 1.490), (0.224, 0.176, 1.380)]),
    (180, [(0, 0.080, 1.596), (0, 0.128, 1.545), (0, 0.158, 1.460), (0, 0.176, 1.350)])]


def heading_spline(rows):
    head = [d for d, _ in rows] + [360 - d for d, _ in reversed(rows[1:-1])] + [360]
    pts = [p for _, p in rows] + [[(-x, y, z) for x, y, z in p] for _, p in reversed(rows[1:-1])] + [rows[0][1]]
    return CubicSpline(np.radians(head), np.array(pts, float), bc_type='periodic')


_mantle = heading_spline(MANTLE)


def mantle_at(t, s):
    c = _mantle(np.asarray(t) % (2 * PI))
    q = np.clip(s, 0, 1.3) * 3
    ls = [-(q - 1) * (q - 2) * (q - 3) / 6, q * (q - 2) * (q - 3) / 2, -q * (q - 1) * (q - 3) / 2, q * (q - 1) * (q - 2) / 6]
    return sum(c[..., i, :] * np.asarray(ls[i])[..., None] for i in range(4))


NP = 8


def points(phase, notch, tip, lift):
    def fn(u, v, fine):
        t = turn(u)
        k = dags(u, NP, phase)
        P = mantle_at(t, v * (notch + (tip - notch) * k))
        d = lift * sm(0, 0.3, v) + 0.012 * v * (k - 0.5)
        if fine:
            d = d + 0.004 * noise2(t * 6, v * 5, 4) * v
        return P + xyz(np.sin(t), -np.cos(t), 0.9) * np.asarray(d)[..., None]
    return fn


def paint_points(n0, phase, a, a_dark, b, b_light):
    def paint(u, v, P, N):
        n = np.floor(u * NP + phase)
        k = dags(u, NP, phase)
        p = Paint(u.shape, a).put((n % 2) < 1, b)
        p.put(((n % 2) >= 1) * sm(0.4, 1.2, fbm(P, 18)), a_dark, 0.45).put(((n % 2) < 1) * sm(0.3, 1.0, N[..., 2]), b_light, 0.5)
        p.put(sm(0.20, 0.0, k), INK_DARK, 0.55).put(gauss(k - 1.0, 0.06), INK_DARK, 0.25)
        e = (1 - v) * 0.30 * (0.5 + 0.5 * k)
        p.put(e < 0.020, GOLD_DARK).put((e > 0.003) & (e < 0.016), GOLD)
        return cloth(p, P, 0.09).put(sm(0.22, 0.0, v), INK_DARK, 0.55).c
    return paint


INSIDE = lambda P: np.array([0, 0, 1.36])
CU = np.linspace(0, 1, 33)
low, top = points(0.5, 0.62, 1.06, 0.002), points(0.0, 0.34, 0.80, 0.030)


def paint_low(u, v, P, N):
    k = dags(u, NP, 0.5)
    p = folds(Paint(u.shape, 0xe6e6e6), P, N, 0x808080, TEAM_LIGHT, 0.3)
    p.put(sm(0.22, 0.0, k), 0x5a5a5a, 0.55)
    e = (1 - v) * 0.36 * (0.5 + 0.5 * k)
    p.put(e < 0.050, 0x565656).put((e > 0.014) & (e < 0.044) & vine(u * 40, np.clip((e - 0.014) / 0.030, 0, 1)), TEAM_LIGHT, 0.95).put(e < 0.010, TEAM_LIGHT)
    return cloth(p, P, 0.09).put(sm(0.5, 0.3, v), 0x4a4a4a, 0.6).c


add('points_low', low, CU, [0.2, 0.5, 0.78, 1.0], (440, 110), paint_low, mantle_weights, axis=INSIDE, team=True)
add('points_top', top, CU, [0, 0.35, 0.7, 1.0], (440, 110), paint_points(0, 0.0, BONE, BONE_DARK, INK, INK_LIGHT), mantle_weights, axis=INSIDE)
for i in range(NP):
    u = np.array([(i + 0.5) / NP])
    c = top(u, np.array([1.0]), False)[0]
    w = mantle_weights(Vector(c))
    bell(f'bell{i}', c + np.array([0, 0, 0.004]), 0.0185, lambda p, w=w: w, 6, (30, 28))


def ruff(u, v, fine):
    t, a = turn(u), v * 2 * PI
    w = 0.016 * (1 + 0.25 * np.cos(16 * t))
    return ring(t, 0.082 + w * np.cos(a), 0.086 + w * np.cos(a), 0.006, 1.592 - 0.012 * np.cos(t) + w * np.sin(a))


add('neck', ruff, 16, 4, (200, 30), lambda u, v, P, N: Paint(u.shape, GOLD).put((u * 40 + v) % 1 < 0.35, GOLD_DARK, 0.85).put(gauss((u * 40 + v) % 1 - 0.65, 0.12), GOLD_LIGHT, 0.6).c, bc.trunk_weights,
    axis=lambda P: np.broadcast_to(P[:-1].mean(0, keepdims=True), P.shape))

# ================================================================ the mask: a grinning imp in red lacquer, broken open round his left eye
HEAD_ROWS = [(1.560, 0.044, 0.040, 0.050), (1.592, 0.030, 0.074, 0.054), (1.604, 0.036, 0.096, 0.060), (1.622, 0.050, 0.098, 0.068), (1.650, 0.065, 0.096, 0.082), (1.680, 0.076, 0.096, 0.092), (1.710, 0.080, 0.095, 0.098),
             (1.740, 0.080, 0.096, 0.100), (1.768, 0.072, 0.088, 0.092), (1.792, 0.048, 0.058, 0.066), (1.802, 0.001, 0.001, 0.001)]
EYE = (0.0350, 1.7080)
SMILE = lambda x: 1.6375 + 7.5 * x ** 2 + 90 * x ** 4  # the line between his teeth
GAPE = lambda x: 0.0150 * np.clip(1 - (x / 0.0600) ** 4, 0, 1) ** 0.7


def hole_at(X, z):
    """Under 1 inside the broken-out part of the mask."""
    a = np.arctan2(z - EYE[1], X - EYE[0])
    r = np.hypot((X - EYE[0]) / 0.0275, (z - EYE[1] - 0.002) / 0.0230)
    return r / (1 + 0.20 * np.sin(3 * a + 0.6) + 0.13 * np.sin(5 * a + 2.0) + 0.06 * np.sin(11 * a))


CRACKS = [[(0.030, 1.728), (0.022, 1.742), (0.030, 1.755), (0.018, 1.785)], [(0.050, 1.690), (0.047, 1.674), (0.058, 1.662), (0.050, 1.640), (0.055, 1.625)],
          [(0.012, 1.700), (0.002, 1.695), (-0.006, 1.703), (-0.014, 1.699)], [(0.047, 1.674), (0.036, 1.668), (0.031, 1.658)]]


def crack(X, z):
    """Metres to the nearest crack."""
    best = np.full(np.shape(X), 1.0)
    for line in CRACKS:
        for (ax, az), (bx, bz) in zip(line[:-1], line[1:]):
            dx, dz = bx - ax, bz - az
            k = np.clip(((X - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
            best = np.minimum(best, np.hypot(X - ax - k * dx, z - az - k * dz))
    return best


def relief(ax, z, front, fine):
    k = np.clip((1.722 - z) / (1.722 - 1.674), 0, 1)
    d = 0.036 * np.where(z > 1.674, k ** 1.4, sm(1.656, 1.674, z)) * gauss(ax, 0.0095 + 0.005 * k)  # a hooked beak of a nose
    d = d + 0.006 * gauss(ax - 0.013, 0.006) * gauss(z - 1.676, 0.007)
    d = d + 0.017 * gauss(ax - 0.052, 0.018) * gauss(z - 1.683, 0.015)  # round cheeks, pushed up by the grin
    d = d + 0.015 * gauss(z - 1.7300 - 0.42 * (ax - 0.02), 0.0095) * sm(0.004, 0.018, ax) * sm(0.075, 0.055, ax)  # brows like wings
    d = d - 0.007 * gauss(ax - 0.034, 0.018) * gauss(z - EYE[1], 0.011)
    d = d + 0.018 * gauss(ax, 0.018) * gauss(z - 1.606, 0.011)  # the chin juts
    if fine:
        m = z - SMILE(ax)
        d = d + 0.0040 * gauss(np.abs(m) - GAPE(ax) - 0.002, 0.0030) * sm(0.070, 0.060, ax)
        d = d - 0.0030 * sm(1.0, 0.6, np.abs(m) / np.maximum(GAPE(ax), 1e-4))
        for c, w in ((0.0, 0.0), (0.013, 0.0), (0.026, 0.0)):
            d = d - 0.0022 * gauss(np.hypot(ax - 0.0, z - 1.742 - 0.0) - 0.020 - c * 0.7, 0.0022) * (z > 1.742) * sm(0.05, 0.03, ax)  # his frown, carved
    return d


def paint_head(u, v, P, N):
    X, z = P[..., 0], P[..., 2]
    x, front = np.abs(X), P[..., 1] < -0.02
    p = Paint(u.shape, RED)
    p.mul(1 + 0.05 * noise(P, 30))
    p.put(sm(0.15, 0.95, N[..., 2] * 0.8 - N[..., 1] * 0.25), RED_LIGHT, 0.45).put(sm(0.0, -0.8, N[..., 2]), RED_DARK, 0.65)
    # A lacquer's hard lights.
    p.put(front * gauss(x - 0.053, 0.009) * gauss(z - 1.692, 0.0045), 0xffd9c4, 0.85)
    p.put(front * gauss(x - 0.002, 0.0028) * gauss(z - 1.692, 0.013), 0xffc4ac, 0.7)
    p.put(front * gauss(x, 0.007) * gauss(z - 1.612, 0.0035), 0xffc4ac, 0.6)
    p.put(front * gauss(x - 0.034, 0.024) * gauss(z - 1.7075, 0.016), RED_DARK, 0.75)
    # Worn to the wood where he handles it.
    p.put(front * sm(0.55, 0.9, noise(P, 55)) * sm(0.045, 0.075, x), 0x4a1c16, 0.6)
    # Brows, black and gold.
    b = z - 1.7330 - 0.44 * (x - 0.02) - 0.0035 * np.sin(x * 260)
    bw = np.interp(x, [0.006, 0.016, 0.040, 0.066, 0.074], [0.0, 0.0065, 0.0055, 0.0030, 0.0])
    p.put(front & (np.abs(b) < bw + 0.0012), GOLD, 0.95).put(front & (np.abs(b) < bw - 0.0004), 0x1a1012)
    # Painted flames on the cheeks and a moustache of a line.
    curl = np.hypot(x - 0.060, z - 1.676)
    p.put(front & (np.abs(curl - 0.0075 - 0.0009 * np.arctan2(z - 1.676, x - 0.060) / 1.0) < 0.0014), GOLD, 0.9)
    # The grin.
    m, g = z - SMILE(x), GAPE(x)
    lip = front & (np.abs(m) < g + 0.0042) & (x < 0.0640)
    p.put(lip, 0x1c0c0e)
    p.put(lip & (np.abs(np.abs(m) - g - 0.0030) < 0.0010), GOLD, 0.85)
    teeth = front & (np.abs(m) < g - 0.0005) & (x < 0.0585)
    s = x / 0.0108 + 0.5
    f = np.abs(s % 1 - 0.5) * 2
    p.put(teeth, 0xe6d3a2).put(teeth * sm(0.0, 1.0, np.abs(m) / np.maximum(g, 1e-4)), 0xa07c48, 0.55)
    p.put(teeth & (f > 0.86), 0x2a1410).put(teeth & (np.abs(m) < 0.0013), 0x2a1410)
    fang = teeth & (np.floor(s) == 2)
    p.put(fang & (f < 0.8), 0xfff2cc, 0.8)
    p.put(teeth & (np.floor(s) == 1) & (X < 0) & (m > 0), GOLD_LIGHT, 0.9).put(teeth & (np.floor(s) == 3) & (X > 0) & (m < 0), 0x1c0c0e)
    # His right eye: a slit in the lacquer, ringed in gold, something bright far inside.
    ex, ez = (x - EYE[0]) / 0.0185, (z - EYE[1] - 0.30 * (x - EYE[0])) / 0.0085
    lens = ez ** 2 + ex ** 2 * 0.8 < 1
    p.put(front & (X < 0) & (np.hypot(ex, ez) < 1.40), GOLD).put(front & (X < 0) & lens, 0x120a0c)
    e = np.hypot(X + EYE[0] - 0.001, z - EYE[1]) / 0.0052
    p.put(front & (X < 0) & lens & (e < 1), 0xffb52a).put(front & (X < 0) & lens & (e < 0.55), 0xfff0a8)
    # The cracks, and the hole: pale skin, and an eye held far too wide open.
    c = crack(X, z)
    p.put(front & (c < 0.0030) & (X > -0.02), 0xe0a07c, 0.55).put(front & (c < 0.0016) & (X > -0.02), 0x1c0a0a)
    h = hole_at(X, z)
    p.put(front & (h < 1.16), 0xd8b48a).put(front & (h < 1.06), 0x6e4a30, 0.6)
    s = skin(Paint(u.shape, PALE), P, 0.6, 0x9a5a5a)
    s.put(gauss(x - EYE[0], 0.020) * gauss(z - EYE[1], 0.012), 0x7c4852, 0.75)
    s.put(sm(0.70, 1.0, h), 0x2a1414, 0.85)
    paint_eyes(s, P, EYE, (0.0165, 0.0125), iris=0xe8c12a, rim=0x7a4a08, white=0xf6ecdc, lid=0x3a1418, look=-0.0005, tilt=0.05, front=front & (X > 0))
    r = np.hypot(X - EYE[0], z - EYE[1])
    a = np.arctan2(z - EYE[1], X - EYE[0])
    veins = (np.abs(np.sin(a * 4.5 + 3 * noise2(r * 300, a * 2, 3))) < 0.16) & (r > 0.0078) & (r < 0.0145) & (np.abs(z - EYE[1]) < 0.0085)
    s.put(veins, 0xc02a24, 0.75)
    small = np.hypot(X - EYE[0] + 0.0005, z - EYE[1] - 0.0006)
    s.put(small < 0.0044, 0xe8c12a).put(small < 0.0021, 0x0d0708).put(np.hypot(X - EYE[0] - 0.0025, z - EYE[1] - 0.0035) < 0.0014, 0xffffff)
    p.put(front & (h < 1), s.c)
    return p.put(sm(1.592, 1.578, z), INK_DARK, 0.8).c


HZ = np.array([1.560, 1.590, 1.600, 1.608, 1.620, 1.635, 1.652, 1.662, 1.670, 1.678, 1.690, 1.704, 1.720, 1.732, 1.745, 1.768, 1.802])
add('head', skull(HEAD_ROWS, relief, 1.560, 1.802), 24, (HZ - 1.560) / 0.242, (420, 330), paint_head, HEAD, ao=0.25, bump=0.65)


def paint_horn(u, v, P, N):
    p = Paint(u.shape, 0x4a3c3c)
    p.mul(0.85 + 0.3 * np.abs(np.sin(v * 30 + np.sin(u * 6)))).put(sm(0.55, 1.0, v), 0xd8c4a0, 0.6).put(sm(0.1, 0.8, N[..., 2]), 0x9a8680, 0.4)
    return p.put(v < 0.14, GOLD).c


add('horn', tube([(0.040, -0.074, 1.752), (0.052, -0.100, 1.768), (0.074, -0.126, 1.786), (0.092, -0.132, 1.812), (0.094, -0.116, 1.838)], [(0.015, 0.015), (0.0155, 0.0155), (0.012, 0.012), (0.007, 0.007), (0.001, 0.001)], (0, 0, 1)),
    7, 5, (50, 70), paint_horn, HEAD, mirror=True, ao=0.3)

# ================================================================ the cap: a hood round the mask, and three great points
HOOD = profile([(1.560, 0.078, 0.084, 0.008), (1.600, 0.080, 0.088, 0.010), (1.655, 0.089, 0.098, 0.010), (1.710, 0.095, 0.107, 0.008), (1.760, 0.089, 0.104, 0.008), (1.790, 0.066, 0.080, 0.008), (1.812, 0.001, 0.001, 0.008)])


def hood(u, v, fine):
    z = 1.565 + v * 0.247
    t0 = np.interp(z, [1.56, 1.60, 1.65, 1.71, 1.745, 1.764, 1.772], [0.75, 1.00, 1.16, 1.14, 0.92, 0.45, 0.0])
    t = t0 + u * (2 * PI - 2 * t0)
    rx, ry, y0 = HOOD(z)
    edge = np.minimum(u, 1 - u)
    d = 0.006 * sm(0.05, 0.0, edge) * (t0 > 0.05)
    if fine:
        d = d + 0.005 * noise2(t * 3, z * 26, 5)
    return ring(t, rx + d, ry + d, y0, z)


def paint_hood(u, v, P, N):
    p = Paint(u.shape, INK)
    folds(p, P, N, INK_DARK, INK_LIGHT, 0.6)
    z = P[..., 2]
    t = np.arctan2(P[..., 0], -(P[..., 1] - 0.008))
    open_ = np.interp(z, [1.56, 1.60, 1.65, 1.71, 1.745, 1.764, 1.772], [0.75, 1.00, 1.16, 1.14, 0.92, 0.45, 0.0])
    e = np.where(z < 1.764, (np.abs(t) - open_) * 0.095, 9)
    e = np.minimum(e, np.where((z > 1.74) & (np.abs(t) < 1.0), np.hypot(np.clip(z - 1.768 + 0.02 * np.clip(np.abs(t) - 0.4, 0, 1), 0, 1), 0), 9))
    p.put(e < 0.016, GOLD_DARK).put(e < 0.013, GOLD).put((e < 0.013) & ((z * 110 + t * 9) % 1 < 0.3), GOLD_DARK, 0.7)
    return cloth(p, P, 0.09).c


add('hood', hood, [0, 0.05, 0.13, 0.22, 0.32, 0.42, 0.5, 0.58, 0.68, 0.78, 0.87, 0.95, 1.0], [0, 0.16, 0.36, 0.56, 0.72, 0.81, 0.86, 0.93, 1.0], (260, 150), paint_hood, HEAD, closed=False, axis=lambda P: np.array([0, 0.008, 1.68]), ao=0.5)


def paint_point(kind):
    def paint(u, v, P, N):
        if kind == 'stripes':
            p = bands(Paint(u.shape, BONE), v * 9 + 0.35 * np.sin(u * 2 * PI), P)
            folds(p, P, N, INK_DARK, BONE_LIGHT, 0.25)
        else:
            p = lozenges(Paint(u.shape, TEAM), u * 3, v * 4.5, 0xf4f4f4, 0x6a6a6a) if kind == 'motley' else Paint(u.shape, 0xe8e8e8)
            folds(p, P, N, 0x747474, TEAM_LIGHT, 0.35)
        p.put(gauss(v - 0.985, 0.02), INK_DARK if kind == 'stripes' else 0x3a3a3a, 0.9)
        return cloth(p, P, 0.09).c
    return paint


def point(name, path, radii, kind, br):
    fn = tube(path, radii, (0, 1, 0.2), ridges=0.07, n_ridges=4, seed=len(name))
    add(name, fn, 10, [0, 0.14, 0.28, 0.42, 0.56, 0.70, 0.85, 1.0], (170, 260), paint_point(kind), HEAD, ao=0.55, team=kind != 'stripes')
    bell(name + '_bell', np.array(path[-1]) + np.array([0, 0, br * 0.35]), br, HEAD, 8, (56, 52))


point('point_l', [(0.030, 0.010, 1.735), (0.115, 0.014, 1.768), (0.225, 0.020, 1.775), (0.325, 0.016, 1.712), (0.380, 0.002, 1.610), (0.392, -0.012, 1.510)],
      [(0.060, 0.082), (0.064, 0.080), (0.056, 0.066), (0.044, 0.050), (0.027, 0.030), (0.010, 0.010)], 'motley', 0.034)
point('point_r', [(-0.030, 0.010, 1.735), (-0.115, 0.010, 1.768), (-0.235, 0.010, 1.784), (-0.350, 0.000, 1.752), (-0.430, -0.014, 1.670), (-0.455, -0.026, 1.580)],
      [(0.060, 0.082), (0.064, 0.080), (0.053, 0.064), (0.043, 0.048), (0.026, 0.028), (0.010, 0.010)], 'stripes', 0.034)
point('point_b', [(0.000, 0.020, 1.735), (0.006, 0.105, 1.764), (0.020, 0.200, 1.752), (0.036, 0.275, 1.670), (0.044, 0.300, 1.550), (0.040, 0.290, 1.430)],
      [(0.066, 0.062), (0.076, 0.066), (0.068, 0.056), (0.052, 0.046), (0.030, 0.028), (0.010, 0.010)], 'motley', 0.034)

result = M.finish()
