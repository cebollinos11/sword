"""
Generates the Fortune Teller Body (`seer`): an old woman who has already seen how this ends, and has bet on it. One eye milky, one far too
sharp, a gold tooth; a huge rolled and knotted headscarf hung with coins, hoops in her ears, and a Team-coloured shawl over a bent back,
fringed all round. At her belt a fan of cards and a crystal ball in a net.

    python art/build_seer.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('seer')
add = M.add

# ---- colours (sRGB)
PLUM, PLUM_LIGHT, PLUM_DARK = 0x6a3f58, 0xa8748c, 0x331b2b
OCHRE, OCHRE_LIGHT, OCHRE_DARK = 0xb98a3e, 0xe8c474, 0x6b4a1e
TEAL, TEAL_LIGHT, TEAL_DARK = 0x33605c, 0x6c9c90, 0x17302f
CREAM, CREAM_DARK, CREAM_LIGHT = 0xdccbaa, 0x8c7654, 0xf6ebd2
GOLD, GOLD_DARK, GOLD_LIGHT = 0xcf9f42, 0x60421a, 0xffe7a0
SKIN, SKIN_DARK, SKIN_LIGHT = 0xc08f6b, 0x7a4a36, 0xe6bd95
HAIRS = (0xa8a29c, 0x5a5553, 0xe8e4dc)
HEAD = bc.rigid('head')
round_v = lambda P: np.broadcast_to(P[:-1].mean(0, keepdims=True), P.shape)


def gold(p, P, N):
    return metal(p, P, N, 1.0, dents=0.6).put(sm(0.4, 1.1, noise(P, 45)), GOLD_DARK, 0.30)


def folds(p, P, N, dark, light, amount=0.45):
    return p.put(sm(0.05, 0.9, N[..., 2]), light, amount).put(sm(-0.05, -0.8, N[..., 2]), dark, amount)


def flower(s, t):
    """A row of round flowers with leaves between them (`s` counts them, `t` 0..1 across): (petals, heart)."""
    x, y = (s % 1) * 2 - 1, t * 2 - 1
    a, r = np.arctan2(y, x), np.hypot(x * 1.0, y)
    petals = r < 0.46 + 0.20 * np.abs(np.cos(3 * a))
    leaf = (np.abs(np.abs(x) - 0.90) + np.abs(y) * 0.45 < 0.26)
    return (petals & (r > 0.24)) | leaf, r < 0.17


# ================================================================ the bodice, laced over a cream blouse
TRUNK = profile([
    (1.00, 0.158, 0.128, 0.0), (1.10, 0.138, 0.112, 0.0), (1.20, 0.142, 0.114, 0.0), (1.32, 0.160, 0.126, 0.0), (1.42, 0.164, 0.120, 0.004), (1.49, 0.158, 0.100, 0.012),
    (1.545, 0.118, 0.080, 0.016), (1.580, 0.062, 0.060, 0.008), (1.62, 0.046, 0.048, 0.000)])
T0, T1 = 1.02, 1.62


def trunk(u, v, fine):
    t, z = turn(u), T0 + (T1 - T0) * v
    rx, ry, y0 = TRUNK(z)
    x = np.abs(rx * np.sin(t))
    d = 0.022 * sm(0.2, 0.7, np.cos(t)) * gauss(x - 0.065, 0.050) * gauss(z - 1.325, 0.055)
    if fine:
        d = d + 0.004 * noise2(t * 5, z * 18, 5) + 0.006 * gauss(x - 0.040, 0.006) * sm(1.40, 1.36, z) * (np.cos(t) > 0)
    return ring(t, rx + d, ry + d, y0, z)


def paint_trunk(u, v, P, N):
    x, z, front = np.abs(P[..., 0]), P[..., 2], P[..., 1] < 0
    p = Paint(u.shape, PLUM_DARK)
    p.put(vine(u * 16, (z / 0.055) % 1), PLUM, 0.7)
    folds(p, P, N, 0x1c0f18, PLUM_LIGHT, 0.4)
    c = Paint(u.shape, CREAM)
    c.put(sm(0.0, -1.0, np.cos(u * 2 * PI * 34 + z * 9)), CREAM_DARK, 0.5)
    cut = front & (x < 0.036 + 0.35 * np.clip(z - 1.33, 0, 1))
    p.put(cut | (z > 1.42), c.c)
    p.put(front & (np.abs(x - 0.040 - 0.35 * np.clip(z - 1.33, 0, 1)) < 0.004) & (z < 1.42), OCHRE)
    q = (z / 0.036) % 1
    lace = np.abs(np.abs(q - 0.5) * 2 - x / 0.036) < 0.10
    p.put(front & lace & (x < 0.036) & (z < 1.36), 0x4a2a20)
    s = skin(Paint(u.shape, SKIN), P)
    s.put(gauss((z * 60 + 2 * noise2(P[..., 0] * 30, z * 20)) % 1 - 0.5, 0.12), SKIN_DARK, 0.35).put(gauss(x - 0.014, 0.005), SKIN_DARK, 0.4)
    return cloth(p.put(z > 1.545 - 0.6 * np.clip(0.03 - x, 0, 1) * front, s.c), P, 0.05).c


add('trunk', trunk, 18, [0, 0.13, 0.28, 0.42, 0.52, 0.64, 0.78, 0.875, 0.935, 1.0], (290, 200), paint_trunk, bc.trunk_weights)


def eye_charm(u, v, fine):
    a, r = u * 2 * PI, np.interp(v, [0, 0.3, 1], [1, 0.95, 0]) * 0.026
    return xyz(r * np.cos(a), -0.196 - np.interp(v, [0, 0.3, 1], [0, 0.010, 0.016]), 1.375 + r * np.sin(a))


def paint_charm(u, v, P, N):
    r = np.hypot(P[..., 0], P[..., 2] - 1.375)
    p = gold(Paint(u.shape, GOLD), P, N)
    return p.put(r < 0.020, 0x1f4e8c).put(r < 0.0135, 0xf2ede0).put(r < 0.0090, 0x4aa0c8).put(r < 0.0045, 0x0c1018).put(np.hypot(P[..., 0] + 0.004, P[..., 2] - 1.380) < 0.0028, 0xffffff).c


add('charm', eye_charm, 10, [0, 0.3, 1.0], (64, 40), paint_charm, bc.trunk_weights, axis=lambda P: np.array([0, 0, 1.375]), ao=0.2)
add('chain', tube([(0.074, -0.090, 1.560), (0.062, -0.154, 1.490), (0.034, -0.186, 1.425), (0.0, -0.196, 1.400), (-0.034, -0.186, 1.425), (-0.062, -0.154, 1.490), (-0.074, -0.090, 1.560)], [(0.0065, 0.0065)] * 7, (0, 0, 1)), 4, 10, (20, 170),
    lambda u, v, P, N: Paint(u.shape, GOLD).put((v * 30) % 1 < 0.30, 0x7a2430).put(np.abs((v * 30) % 1 - 0.65) < 0.12, GOLD_LIGHT, 0.8).c, bc.trunk_weights, ao=0.4)

# ================================================================ three tiers of skirts, each gathered onto the one above
TIERS = [(1.075, 0.800, 0.148, 0.250), (0.815, 0.480, 0.236, 0.318), (0.495, 0.095, 0.300, 0.392)]
SV = [0, 0.05, 0.16, 0.30, 0.333, 0.39, 0.50, 0.62, 0.660, 0.72, 0.84, 0.94, 1.0]


def skirts_at(v):
    """Along all three tiers: (height, half width, which tier, how far down it)."""
    k = np.clip(np.floor(v * 3 + 1e-6), 0, 2).astype(int)
    f = np.clip(v * 3 - k, 0, 1)
    A = np.array(TIERS)[k]
    r = A[..., 2] + (A[..., 3] - A[..., 2]) * f ** 0.75
    return A[..., 0] + (A[..., 1] - A[..., 0]) * f, r, k, f


def gather(t, k, f):
    n = np.choose(k, [9, 12, 15])
    return np.cos(n * t + 1.1 * np.sin(2 * t + k) + 0.6 * f)


def skirts(u, v, fine):
    t = turn(u)
    z, r, k, f = skirts_at(v)
    g = gather(t, k, f)
    d = 0.016 * g * (0.4 + 0.6 * f)
    if fine:
        d = d + 0.006 * np.cos(48 * t + 2 * np.sin(3 * t)) * sm(0.35, 0.0, f) + 0.006 * noise2(t * 6, z * 7, 3)
    hem = (k == 2) * f ** 3 * (0.020 * np.sin(2 * t + 0.8) + 0.014 * g)
    return ring(t, r + d, r * 0.90 + d, 0.012, z + hem)


def paint_skirts(u, v, P, N):
    t = turn(u)
    z, r, k, f = skirts_at(v)
    g = gather(t, k, f)
    p = Paint(u.shape, PLUM)
    p.put(k == 0, PLUM).put(k == 1, OCHRE).put(k == 2, TEAL)
    # Plum: a scatter of little stars; ochre: stripes and a row of flowers; teal: a broad worked border.
    s1, s2 = (u * 30 + 0.5 * (np.floor(z / 0.055) % 2)) % 1 - 0.5, (z / 0.055) % 1 - 0.5
    p.put((k == 0) & (np.abs(s1) + np.abs(s2) < 0.16), OCHRE_LIGHT, 0.9)
    pet, heart = flower(u * 18, np.clip((f - 0.42) / 0.36, 0, 1))
    b = (k == 1) & (f > 0.42) & (f < 0.78)
    p.put(b, 0x7c2f34).put(b & pet, CREAM).put(b & heart, OCHRE_LIGHT)
    p.put((k == 1) & (np.abs(np.abs(f - 0.60) - 0.20) < 0.018), PLUM_DARK)
    pet, heart = flower(u * 16, np.clip((f - 0.58) / 0.30, 0, 1))
    b = (k == 2) & (f > 0.58) & (f < 0.88)
    p.put(b, TEAL_DARK).put(b & pet, 0xc0653c).put(b & heart, CREAM_LIGHT)
    p.put((k == 2) & (np.abs(np.abs(f - 0.73) - 0.17) < 0.014), OCHRE)
    p.put(sm(0.2, -1.0, g) * sm(0.0, 0.3, f), 0x1e1420, 0.42).put(sm(0.3, 1.0, g) * sm(0.1, 0.5, f), 0xf0dcb4, 0.16)
    p.put(sm(0.14, 0.0, f), 0x1e1420, 0.55)
    p.put((f > 0.955) & (k < 2), np.where((k == 0)[..., None], rgb(OCHRE), rgb(PLUM_DARK)))
    # A patch, crookedly sewn.
    dx, dz = (t - 0.62) * 0.36 + 0.18 * (z - 0.33), z - 0.33 - 0.18 * (t - 0.62) * 0.36
    q = np.maximum(np.abs(dx) / 0.050, np.abs(dz) / 0.045)
    p.put((q < 1), 0x8a6a4a).put((q < 1) & ((dx * 90) % 1 < 0.25), 0x5e4630, 0.7).put((np.abs(q - 0.95) < 0.05) & (((dx + dz) * 110) % 1 < 0.5), CREAM)
    cloth(p, P, 0.09)
    return dirt(p, P, 0.34, 0x54473a, 0.65).c


add('skirts', skirts, 30, SV, (600, 480), paint_skirts, robe_weights)


def paint_foot(u, v, P, N):
    p = leather(Paint(u.shape, 0x6a3c34), P)
    folds(p, P, N, 0x2c1614, 0xa06a54, 0.5)
    p.put(P[..., 2] < 0.014, 0x1e1210)
    return dirt(p, P, 0.10, 0x54473a, 0.5).c


M.feet(paint_foot, width=0.90, length=1.10, height=0.92, curl=0.030, size=(80, 70))

# ================================================================ the sash, its cards and its crystal ball
belt_w = lambda p: robe_weights(Vector((p.x, p.y, 1.07)))


def sash(u, v, fine):
    t = turn(u)
    k = (v - 0.5) * 2
    d = 0.016 * (1 - np.abs(k) ** 4) + 0.004
    if fine:
        d = d + 0.005 * noise2(t * 2.5 + v * 1.5, v * 9, 4)
    return ring(t, 0.146 + d, 0.120 + d, 0, 1.085 + 0.046 * k - 0.020 * np.sin(t))


def paint_sash(u, v, P, N):
    p = Paint(u.shape, 0x8a3038)
    f = noise2(turn(u) * 2.5 + v * 1.5, v * 9, 4)
    p.put(sm(0, -0.8, f), 0x3c1218, 0.65).put(sm(0.1, 0.9, f), 0xc8685c, 0.5)
    c = np.hypot(((u * 26) % 1 - 0.5) * 0.034, (v - 0.12) * 0.09)
    return cloth(p, P, 0.08).put(c < 0.0125, GOLD_DARK).put(c < 0.0110, GOLD).put(np.hypot(((u * 26) % 1 - 0.42) * 0.034, (v - 0.16) * 0.09) < 0.0035, GOLD_LIGHT).c


add('sash', sash, 18, [0, 0.12, 0.5, 0.88, 1.0], (340, 70), paint_sash, belt_w)


def hung(x, y):
    """Hangs from the sash and swings with the skirt behind it."""
    low = robe_weights(Vector((x, y, 0.92)))
    return lambda p: bc.blend(belt_w(p), low, bc.smooth(1.07, 0.98, p.z))


def paint_card(kind):
    def paint(u, v, P, N):
        x, y = (u - 0.5) * 0.074, (0.5 - v) * 0.122
        p = Paint(u.shape, CREAM).put(sm(0.3, 1.2, fbm(P, 30)), CREAM_DARK, 0.5)
        e = np.minimum(0.037 - np.abs(x), 0.061 - np.abs(y))
        p.put((e > 0.005) & (e < 0.0072), 0x3a2430)
        inside = e > 0.0072
        r, a = np.hypot(x, y - 0.004), np.arctan2(y - 0.004, x)
        if kind == 'sun':
            p.put(inside, 0xb0502c).put(inside & (r < 0.0125 + 0.010 * (np.abs(np.cos(a * 5)) > 0.75)), OCHRE_LIGHT).put(r < 0.0105, GOLD).put(np.hypot(np.abs(x) - 0.004, y - 0.006) < 0.0015, 0x3a1810)
        elif kind == 'moon':
            p.put(inside, 0x26375c).put((r < 0.019) & (np.hypot(x - 0.009, y - 0.008) > 0.016), CREAM_LIGHT).put(inside & (noise(P, 260) > 0.85), CREAM_LIGHT)
        elif kind == 'death':
            p.put(inside, 0x231a26).put((np.hypot(x, (y - 0.006) * 0.9) < 0.0165) | ((np.abs(x) < 0.0095) & (np.abs(y + 0.012) < 0.009)), CREAM_LIGHT)
            p.put(np.hypot(np.abs(x) - 0.0068, y - 0.003) < 0.0046, 0x231a26).put((np.abs(y + 0.0155) < 0.0045) & ((x * 280) % 1 < 0.3) & (np.abs(x) < 0.009), 0x231a26)
        else:
            p.put(inside, 0x7a2436).put(np.abs(y - 0.004) < 0.0145 * (1 - (x / 0.026) ** 2), CREAM_LIGHT).put(r < 0.0105, TEAL).put(r < 0.0048, 0x120c14).put(inside & (np.abs(np.abs(y - 0.002) - 0.034) < 0.003) & (np.abs(x) < 0.018), GOLD)
        return p.c
    return paint


HOLD = np.array([0.062, -0.166, 1.055])
for i, kind in enumerate(('eye', 'moon', 'sun', 'death')):
    a = -0.42 + 0.36 * i
    down, side = np.array([math.sin(a), -0.30, -math.cos(a)]), np.array([math.cos(a), 0.30, math.sin(a)])
    c = HOLD + np.array([0, -0.006 * i, 0])
    at = lambda s, l, c=c, down=down, side=side: tuple(c + side * s * 0.040 + down * l * 0.130)
    add(f'card_{kind}', patch([[at(-1, 0.02), at(0, 0.0), at(1, 0.02)], [at(-1, 1), at(0, 1), at(1, 1)]]), 1, 1, (74, 120), paint_card(kind), hung(0.062, -0.17), closed=False, axis=lambda P: np.array([0.05, 0, 1.0]), ao=0.4)

BALL = np.array([-0.158, -0.178, 0.905])


def ball(u, v, fine):
    a, b = u * 2 * PI, (v - 0.5) * PI
    r = 0.056
    return BALL + r * xyz(np.cos(b) * np.cos(a), np.cos(b) * np.sin(a), -np.sin(b))


def paint_ball(u, v, P, N):
    d = (P - BALL) / 0.056
    p = Paint(u.shape, 0x2c6a70)
    s = fbm(P + 0.02 * noise(P, 30)[..., None], 26)
    p.put(sm(-0.2, 0.9, s), 0x7fe0c8, 0.85).put(sm(0.5, 1.2, s), 0xf0fff0, 0.9).put(sm(0.0, -0.9, s), 0x142e44, 0.7)
    p.put(sm(-0.3, -1.0, d[..., 2]), 0x10283a, 0.5).put(np.hypot(d[..., 0] + 0.35, d[..., 2] - 0.45) < 0.20, 0xffffff, 0.95)
    q, r = u * 6 + v * 3.2, u * 6 - v * 3.2
    net = np.minimum(np.abs(q - np.round(q)), np.abs(r - np.round(r))) < 0.045
    return p.put(net | (v < 0.10), 0x9c7a4c).c


add('ball', ball, 10, 7, (150, 90), paint_ball, hung(-0.158, -0.18), ao=0.25)
add('ball_cord', tube([(-0.118, -0.108, 1.090), (-0.146, -0.160, 1.045), (-0.157, -0.177, 1.000), (-0.158, -0.178, 0.950)], [(0.007, 0.007), (0.007, 0.007), (0.009, 0.009), (0.020, 0.020)], (0, 1, 0)), 5, 3, (20, 60),
    lambda u, v, P, N: Paint(u.shape, 0xb08c5a).put((v * 9 + u) % 1 < 0.35, 0x5a4024, 0.8).c, hung(-0.158, -0.18))
add('ball_tassel', tube([BALL + (0, 0, -0.050), BALL + (0, 0, -0.072), BALL + (0, 0, -0.120)], [(0.009, 0.009), (0.013, 0.013), (0.018, 0.018)], (0, 1, 0)), 5, 2, (30, 40),
    lambda u, v, P, N: Paint(u.shape, 0x8a3038).put((u * 12) % 1 < 0.3, 0x3c1218, 0.8).put(np.abs(v - 0.35) < 0.08, GOLD).c, hung(-0.158, -0.18))

# ================================================================ arms: full blouse sleeves caught below the elbow, thin old forearms, a stack of bangles
SLEEVE = profile([(0.10, 0.052, 0.054, 1.500), (0.18, 0.068, 0.068, 1.508), (0.28, 0.074, 0.076, 1.512), (0.40, 0.076, 0.082, 1.510), (0.50, 0.084, 0.092, 1.508), (0.565, 0.070, 0.076, 1.514), (0.595, 0.044, 0.044, 1.52), (0.635, 0.070, 0.072, 1.52)])


def sleeve(u, v, fine):
    x = 0.10 + 0.535 * v
    hy, hz, cz = SLEEVE(x)
    a = u * 2 * PI
    d = 0.006 * np.cos(6 * a + 8 * x) * sm(0.2, 0.4, x)
    if fine:
        d = d + 0.005 * noise2(a * 4, x * 9, 3) + 0.004 * np.cos(22 * a) * gauss(x - 0.595, 0.035)
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    x, a = P[..., 0], u * 2 * PI
    p = Paint(u.shape, CREAM)
    c = np.cos(6 * a + 8 * x)
    folds(p, P, N, CREAM_DARK, CREAM_LIGHT, 0.5)
    p.put(sm(0.1, -1.0, c), CREAM_DARK, 0.35)
    for x0 in (0.44, 0.53):
        b = np.abs(x - x0) < 0.016
        p.put(b & vine(u * 11, np.clip((x - x0 + 0.016) / 0.032, 0, 1)), 0x8a3038, 0.9).put(np.abs(np.abs(x - x0) - 0.019) < 0.002, TEAL)
    p.put(np.abs(x - 0.595) < 0.008, 0x8a3038).put(x > 0.628, 0x8a3038, 0.9)
    return cloth(p, P, 0.07).c


add('sleeve', sleeve, 12, (np.array([0.10, 0.18, 0.28, 0.40, 0.48, 0.525, 0.565, 0.595, 0.635]) - 0.10) / 0.535, (200, 220), paint_sleeve, arm_weights, mirror=True, ao=0.7)


def old_skin(P, N, amount=1.0):
    p = skin(Paint(P.shape[:-1], SKIN), P, amount, 0x9a4f3c)
    p.put(sm(0.0, 0.8, N[..., 2]), SKIN_LIGHT, 0.35).put(sm(0.72, 0.85, noise(P, 110)), 0x7a4a30, 0.45)
    return p.put(gauss(noise(P * np.array([0.4, 1, 1]), 60), 0.07), 0x6d6a70, 0.25)


add('forearm', tube([(0.60, 0, 1.52), (0.66, 0, 1.52), (0.72, 0, 1.521), (0.76, 0, 1.522), (0.79, 0, 1.526)], [(0.036, 0.036), (0.032, 0.033), (0.026, 0.026), (0.025, 0.023), (0.030, 0.022)], (0, 0, 1)), 8, 4, (90, 70),
    lambda u, v, P, N: old_skin(P, N).c, wrist_weights, mirror=True)


def bangles(u, v, fine):
    a, q = u * 2 * PI, v * 3
    f = q % 1
    r = 0.031 + 0.011 * np.where(v >= 1, 0, np.sin(PI * f))
    return xyz(0.672 + 0.054 * v, r * np.cos(a), 1.517 + r * np.sin(a))


def paint_bangles(u, v, P, N):
    k = np.floor(np.clip(v, 0, 0.999) * 3)
    f = (v * 3) % 1
    p = gold(Paint(u.shape, GOLD), P, N).put(k == 1, 0x2d7a78).put((k == 1) & ((u * 14) % 1 < 0.4), GOLD_LIGHT)
    p.put((k != 1) & ((u * 24 + f) % 1 < 0.35), GOLD_DARK, 0.7)
    return p.put(np.minimum(f, 1 - f) < 0.12, 0x2a1a10, 0.85).c


add('bangles', bangles, 10, [0, 1 / 6, 1 / 3, 0.5, 2 / 3, 5 / 6, 1.0], (120, 60), paint_bangles, bc.rigid('forearm_L'), mirror=True, ao=0.5)


def paint_hand(u, v, P, N):
    p = old_skin(P, N, 1.1)
    p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.06, SKIN_DARK, 0.5)
    p.put((v > 0.30) & (v < 0.42) & (np.abs(P[..., 1]) < 0.022) & (P[..., 2] > 1.53), GOLD)
    return p.put(v > 0.88, 0x4a1c2c, 0.8).c


M.hands(paint_hand, size=1.0)

# ================================================================ the shawl (Team colour): over a bent back, long behind, open in front
S = {0: [(0, -0.070, 1.530), (0, -0.122, 1.480), (0, -0.150, 1.440), (0, -0.162, 1.405), (0, -0.168, 1.370)],
     30: [(0.044, -0.066, 1.560), (0.090, -0.126, 1.515), (0.124, -0.172, 1.400), (0.142, -0.192, 1.250), (0.150, -0.204, 1.085)],
     60: [(0.070, -0.032, 1.588), (0.158, -0.082, 1.575), (0.242, -0.134, 1.480), (0.290, -0.172, 1.340), (0.310, -0.190, 1.170)],
     90: [(0.078, 0.018, 1.606), (0.180, 0.016, 1.626), (0.300, 0.012, 1.628), (0.415, 0.006, 1.622), (0.520, 0.000, 1.606)],
     120: [(0.068, 0.068, 1.612), (0.152, 0.128, 1.592), (0.242, 0.186, 1.480), (0.300, 0.222, 1.320), (0.322, 0.244, 1.130)],
     150: [(0.042, 0.098, 1.620), (0.092, 0.180, 1.585), (0.144, 0.236, 1.430), (0.184, 0.268, 1.190), (0.200, 0.296, 0.940)],
     180: [(0, 0.108, 1.622), (0, 0.200, 1.588), (0, 0.256, 1.420), (0, 0.286, 1.130), (0, 0.318, 0.820)]}
ANGLES = [-180, -150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150, 180]
SHAWL = patch([[tuple(np.array(S[abs(a)][i]) * (np.sign(a) if abs(a) < 180 and a else 1, 1, 1)) for a in ANGLES] for i in range(5)], round_=True)


def drapes(u, v):
    t = turn(u)
    return np.cos(11 * t + 0.8 * np.sin(2 * t) + 0.5 * v)


OUT = lambda t: xyz(np.sin(t), -np.cos(t), 0.55)


def shawl(u, v, fine):
    t = turn(u)
    P = SHAWL(u, v, fine)
    d = 0.013 * sm(0.15, 0.9, v) * drapes(u, v)
    if fine:
        d = d + 0.006 * noise2(t * 7, v * 4, 5) * sm(0, 0.2, v)
    return P + OUT(t) * d[..., None]


def shawl_weights(p):
    side = 'L' if p.x > 0 else 'R'
    arm = bc.smooth(0.10, 0.25, abs(p.x)) * 0.92 * bc.smooth(1.02, 1.36, p.z)
    return bc.blend(robe_weights(p) if p.z < 1.10 else bc.trunk_weights(p, neck=(1.60, 1.70)), {f'upperArm_{side}': 1}, arm)


def paint_shawl(u, v, P, N):
    t = turn(u)
    p = Paint(u.shape, 0xe2e2e2)
    g = drapes(u, v)
    p.put(sm(0.1, -1.0, g) * sm(0.1, 0.6, v), 0x868686, 0.55).put(sm(0.3, 1.0, g) * sm(0.1, 0.6, v), TEAM_LIGHT, 0.5)
    folds(p, P, N, 0x808080, TEAM_LIGHT, 0.2)
    # Two rows of roses in pale thread, the lower one broad.
    for v0, v1, n in ((0.70, 0.925, 24), (0.44, 0.56, 24)):
        b = (v > v0) & (v < v1)
        pet, heart = flower(u * n, np.clip((v - v0) / (v1 - v0), 0, 1))
        p.put(b, 0x5e5e5e, 0.92).put(b & pet, TEAM_LIGHT).put(b & heart, TEAM_LIGHT, 0.8)
        for e in (v0, v1):
            p.put(np.abs(v - e) < 0.009, TEAM_LIGHT, 0.95)
    p.put(v > 0.975, 0x5e5e5e, 0.9)
    cloth(p, P, 0.09)
    return p.put(sm(0.7, 1.2, fbm(P, 10)), 0x7a7068, 0.35).put(sm(0.10, 0.0, v), 0x4a4a4a, 0.5).c


INSIDE = lambda P: np.stack([0 * P[..., 0], 0 * P[..., 0] + 0.02, np.clip(P[..., 2] - 0.10, 0.6, 1.45)], -1)
SU = 36
add('shawl', shawl, SU, [0, 0.14, 0.30, 0.48, 0.66, 0.84, 1.0], (560, 330), paint_shawl, shawl_weights, axis=INSIDE, team=True)
rng = np.random.default_rng(3)
TIPS = np.where(np.arange(2 * SU + 1) % 2 == 0, 1.0, 0.72) * rng.uniform(0.9, 1.12, 2 * SU + 1)
TIPS[-1] = TIPS[0]


def fringe(u, v, fine):
    A, B = shawl(u, np.full_like(v, 1.0), False), shawl(u, np.full_like(v, 0.90), False)
    way = A - B
    way = way / np.linalg.norm(way, axis=-1, keepdims=True)
    P = A - way * 0.006 + way * (0.125 * v * np.interp(u, np.linspace(0, 1, 2 * SU + 1), TIPS))[..., None]
    if fine:
        P = P + OUT(turn(u)) * (0.003 * np.cos(u * 2 * PI * 150))[..., None]
    return P


def paint_fringe(u, v, P, N):
    s = u * 150 + 0.25 * np.sin(v * 5 + u * 60)
    f = np.abs(s % 1 - 0.5) * 2
    p = Paint(u.shape, CREAM).put(f > 0.62, 0x4a3524, 0.85).put(f < 0.25, CREAM_LIGHT, 0.7)
    knots = (np.abs(v - 0.20 - 0.05 * np.cos(u * PI * 150)) < 0.055)
    return p.put(knots, OCHRE, 0.95).put(knots & (f > 0.7), OCHRE_DARK).put(sm(0.12, 0.0, v), 0x4a3524, 0.7).put(sm(0.7, 1.0, v), CREAM_DARK, 0.4).c


add('fringe', fringe, 2 * SU, [0, 1.0], (640, 70), paint_fringe, shawl_weights, axis=INSIDE, ao=0.7)

# ================================================================ the head
HEAD_ROWS = [(1.555, 0.038, 0.034, 0.046), (1.590, 0.034, 0.040, 0.048), (1.602, 0.026, 0.074, 0.052), (1.614, 0.033, 0.088, 0.058), (1.632, 0.046, 0.085, 0.068), (1.655, 0.056, 0.082, 0.082),
             (1.685, 0.0665, 0.086, 0.092), (1.710, 0.0705, 0.087, 0.098), (1.740, 0.0725, 0.089, 0.101), (1.775, 0.067, 0.081, 0.094), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0325, 1.7030)
EYE_SIZE = (0.0160, 0.0100)
MOUTH = 1.6420


def relief(ax, z, front, fine):
    k = np.clip((1.722 - z) / (1.722 - 1.668), 0, 1)
    nose = np.where(z > 1.668, 0.040 * k ** 1.05 + 0.008 * gauss(z - 1.700, 0.010), 0.040 * sm(1.652, 1.668, z))  # hooked, with a bump on the bridge
    d = nose * gauss(ax, 0.0080 + 0.0050 * k)
    d = d + 0.0050 * gauss(ax - 0.0110, 0.0050) * gauss(z - 1.6690, 0.006)
    d = d - 0.0095 * gauss(ax - 0.0320, 0.0190) * gauss(z - EYE[1], 0.0130)
    d = d + 0.0060 * gauss(z - 1.7290 - 0.10 * (ax - 0.03), 0.0080) * sm(0.068, 0.04, ax)
    d = d + 0.0110 * gauss(ax - 0.0470, 0.0140) * gauss(z - 1.6850, 0.0100)  # high cheekbones over hollow cheeks
    d = d - 0.0070 * gauss(ax - 0.0440, 0.0120) * gauss(z - 1.6560, 0.0130)
    d = d + 0.0035 * gauss(ax, 0.0170) * gauss(z - MOUTH, 0.0075)
    d = d - 0.0030 * gauss(ax, 0.016) * gauss(z - 1.6290, 0.0045) + 0.0200 * gauss(ax, 0.0150) * gauss(z - 1.6130, 0.0095)  # a chin that comes to meet the nose
    if fine:
        e = np.hypot((ax - EYE[0]) / 0.0175, (z - EYE[1]) / 0.0108)
        d = d + 0.0045 * sm(1.05, 0.2, e) - 0.0016 * gauss(e - 1.22, 0.12)
        d = d - 0.0032 * gauss(crease_smile(ax, z), 0.0022)
        for zz in (1.7450, 1.7530):
            d = d - 0.0016 * gauss(z - zz - 0.003 * np.cos(ax * 90), 0.0014) * sm(0.055, 0.035, ax)
        d = d - 0.0013 * gauss(np.sin(ax * 900), 0.35) * gauss(z - MOUTH - 0.010, 0.006) * sm(0.022, 0.016, ax)
        d = d - 0.0016 * crow(ax, z) - 0.0018 * gauss(z - 1.6895 + 0.10 * np.abs(ax - 0.032), 0.0018) * gauss(ax - 0.031, 0.013)
    return d


def crease_smile(ax, z):
    """Metres from the fold that runs from the wing of the nose round the corner of the mouth."""
    line = np.interp(z, [1.622, 1.640, 1.655, 1.670, 1.678], [0.0340, 0.0350, 0.0300, 0.0200, 0.0165])
    return np.where((z > 1.620) & (z < 1.680), ax - line, 1.0)


def crow(ax, z):
    a = np.arctan2(z - EYE[1] + 0.001, ax - 0.046)
    r = np.hypot(z - EYE[1], ax - 0.046)
    return gauss(np.sin(a * 5.5), 0.35) * sm(0.002, 0.005, r) * sm(0.018, 0.012, r) * (ax > 0.047)


def paint_head(u, v, P, N):
    X, z = P[..., 0], P[..., 2]
    x, front = np.abs(X), P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.7, 0xa8583f)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.047, 1.6890, 0.013, 0.006, SKIN_LIGHT, 0.65)
    shade(0.0, 1.692, 0.0040, 0.016, SKIN_LIGHT, 0.55)
    shade(0.0, 1.6730, 0.010, 0.006, 0xc0654c, 0.45)
    shade(0.0, 1.6180, 0.010, 0.006, SKIN_LIGHT, 0.45)
    shade(0.044, 1.6560, 0.011, 0.012, SKIN_DARK, 0.45)
    shade(0.0, 1.6620, 0.0110, 0.0045, 0xb07a5a, 0.8)
    shade(0.034, 1.7060, 0.021, 0.0130, 0x5a3440, 0.65)  # kohl, and years, round the eyes
    p.put(front * sm(0.0030, 0.0014, np.hypot(x - 0.0068, (z - 1.6655) * 1.6)), 0x5a2c22, 0.7)
    line = lambda m, a: p.put(front * m, 0x6a3a2a, a)
    line(gauss(crease_smile(x, z), 0.0016), 0.75)
    line(crow(x, z), 0.55)
    for zz in (1.7450, 1.7530):
        line(gauss(z - zz - 0.003 * np.cos(x * 90), 0.0010) * sm(0.055, 0.035, x), 0.5)
    line(gauss(np.sin(x * 900), 0.35) * gauss(z - MOUTH - 0.0110, 0.0045) * sm(0.022, 0.016, x), 0.30)
    line(gauss(x - 0.0060, 0.0012) * gauss(z - 1.7300, 0.007), 0.6)
    line(gauss(z - 1.6895 + 0.10 * np.abs(x - 0.032), 0.0012) * gauss(x - 0.031, 0.013), 0.6)
    p.put(sm(1.606, 1.594, z), SKIN_DARK, 0.6)
    # Her left eye sees you. Her right eye sees the rest.
    tilt = 0.06
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0xd08a22, rim=0x4a2408, white=0xeee2cc, lid=0x1e1014, tilt=tilt, open_=0.62, look=0.0008, front=front & (X > 0))
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0xd8e6e4, rim=0x9cb4b6, white=0xe4ded2, lid=0x1e1014, tilt=tilt, open_=0.80, look=0.0, pupil=None, front=front & (X <= 0))
    ez = (z - EYE[1]) / EYE_SIZE[1]
    ex = (x - EYE[0]) / EYE_SIZE[0]
    op = np.where(X > 0, 0.62, 0.80) * (1 - 0.85 * ex ** 2)
    p.put(front & (ez > op - 0.05) & (ez < op + 0.24) & (np.abs(ex) < 1.12), 0x1a0e12, 0.95)
    # Grey brows, wild at the ends, one up.
    bz = np.interp(x, [0.010, 0.024, 0.040, 0.056, 0.068], [1.7235, 1.7285, 1.7315, 1.7300, 1.7240]) + np.where(X > 0, 0.0050, 0.0) * sm(0.018, 0.045, x)
    hairs = 0.0014 * noise2(X * 700, z * 60, 4)
    p.put(front & (np.abs(z - bz + hairs) < np.interp(x, [0.009, 0.020, 0.045, 0.070], [0.0, 0.0030, 0.0034, 0.0])), 0x8d8680, 0.95)
    # A thin, sly smile, open on one side over what teeth are left; one of them gold.
    m = MOUTH + 7.0 * np.clip(x - 0.004, 0, 1) ** 2 + np.where(X > 0, 0.14, 0.02) * np.clip(x - 0.004, 0, 1)
    gape = 0.0046 * np.clip(1 - ((X - 0.006) / 0.0185) ** 2, 0, 1)
    p.put(front & (np.abs(z - m) < gape + 0.0032) & (x < 0.0255), 0x8e3a36, 0.85)
    p.put(front & (z < m - gape) & (z > m - gape - 0.0030) & (x < 0.018), 0xc06a5c, 0.6)
    mouth = front & (np.abs(z - m) < gape + 0.0007) & (x < 0.0265)
    p.put(mouth, 0x240c0e)
    s = X / 0.0062 + 0.5
    f = np.abs(s % 1 - 0.5) * 2
    tooth = front & (np.abs(z - m) < gape - 0.0003) & (f < 0.84) & (z > m - 0.0018)
    n = np.floor(s)
    p.put(tooth & (n != 0) & (n != 3), 0xd8c494).put(tooth & (n == 2), GOLD_LIGHT).put(tooth & (n == 2) & (z < m), GOLD)
    # Her hair, drawn back under the scarf.
    back = sm(-0.022, -0.008, P[..., 1]) * sm(1.612, 1.632, z + 0.35 * np.clip(0.06 - P[..., 1], 0, 1) * 0.3)
    p.put(back, hair(u.shape, z * 3, u * 6, *HAIRS, 60, 2.0).c, 0.95)
    # A wart, with its hair.
    w = np.hypot(X + 0.0230, z - 1.6250)
    p.put(front & (w < 0.0032), 0x7a4434).put(front & (np.hypot(X + 0.0238, z - 1.6260) < 0.0013), 0xd09a78)
    return p.c


HZ = np.array([1.555, 1.590, 1.600, 1.608, 1.616, 1.626, 1.636, 1.644, 1.652, 1.660, 1.667, 1.675, 1.686, 1.700, 1.714, 1.730, 1.752, 1.795])
add('head', skull(HEAD_ROWS, relief, 1.555, 1.795), 24, (HZ - 1.555) / 0.240, (400, 300), paint_head, HEAD, ao=0.20, bump=0.60)

# ---- the ears are long, and what hangs in them longer
add('ear', tube([(0.068, 0.004, 1.655), (0.079, 0.002, 1.664), (0.087, 0.012, 1.690), (0.086, 0.020, 1.716), (0.076, 0.014, 1.728)], [(0.004, 0.004), (0.009, 0.007), (0.013, 0.007), (0.013, 0.006), (0.002, 0.002)], (1, 0, 0)), 6, 4, (34, 40),
    lambda u, v, P, N: old_skin(P, N).put(gauss(u - 0.75, 0.10) * sm(0.15, 0.4, v), SKIN_DARK, 0.6).c, HEAD, mirror=True, ao=0.3)
HC, HR = np.array([0.098, 0.000, 1.618]), 0.041


def hoop(u, v, fine):
    a, b = v * 2 * PI, u * 2 * PI
    r = HR + 0.0050 * np.cos(b)
    return HC + xyz(0.0050 * np.sin(b) + 0.10 * r * np.cos(a) * -1, r * np.sin(a), r * np.cos(a))


def hoop_axis(P):
    d = (P - HC) * np.array([0, 1, 1])
    return HC + HR * d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 1e-6)


add('hoop', hoop, 4, 14, (24, 120), lambda u, v, P, N: Paint(u.shape, 0xe0ae4c).put(sm(0.2, 0.8, N[..., 2]), 0xfff2ba, 0.85).put(sm(0.0, -0.8, N[..., 2]), 0x7a5522, 0.7).put((v * 28) % 1 < 0.22, GOLD_DARK, 0.6).c, HEAD, mirror=True, ao=0, axis=hoop_axis)

# ---- grey hair: at her temples, and two thin plaits
M.lock('temple', [(0.050, -0.068, 1.752), (0.068, -0.052, 1.735), (0.080, -0.030, 1.700), (0.081, -0.022, 1.655), (0.074, -0.030, 1.615)], [(0.010, 0.006), (0.017, 0.010), (0.018, 0.010), (0.013, 0.008), (0.001, 0.001)], (0, -1, 0), HAIRS, 5, 5, (40, 90), HEAD, seed=2.0)


def plait(path, r, n):
    c = CubicSpline(np.linspace(0, 1, len(path)), np.array(path, float))
    q = np.linspace(0, 1, 60)
    rr = r * np.interp(q, [0, 0.1, 0.8, 0.86, 0.90, 1.0], [0.6, 1.0, 0.85, 0.5, 0.9, 0.05])
    bulge = 1 + 0.16 * np.cos(2 * PI * n * q)
    return tube(c(q), np.stack([rr * bulge * 1.15, rr * bulge * 0.85], -1), (0, -1, 0.1))


def paint_plait(n):
    def paint(u, v, P, N):
        s = v * n
        f = np.abs((s + 1.2 * np.abs(u * 2 % 1 - 0.5)) % 1 - 0.5) * 2
        p = hair(u.shape, u, v * 8, *HAIRS, 10, 4.0)
        p.put(f > 0.75, HAIRS[1], 0.85)
        return p.put(np.abs(v - 0.865) < 0.018, 0x8a3038).put(np.abs(v - 0.55) < 0.016, GOLD).put(np.abs(v - 0.30) < 0.016, 0x2d7a78).c
    return paint


add('plait', plait([(0.070, -0.050, 1.665), (0.082, -0.084, 1.610), (0.094, -0.140, 1.540), (0.104, -0.186, 1.440), (0.106, -0.212, 1.330), (0.104, -0.222, 1.230)], 0.0165, 11), 6, 15, (40, 230), paint_plait(11), falling(1.50, 1.64), mirror=True, ao=0.5)

# ================================================================ the headscarf: a fat twisted roll round the brow, the cloth bagged over a knot of hair behind, and tied at her left
ROLL = lambda t: ring(t, 0.122 + 0.014 * np.abs(np.sin(t)), 0.116 + 0.014 * (np.cos(t) < 0) * np.cos(t) ** 2, 0.010, 1.7760 + 0.012 * np.cos(t) + 0.006 * np.sin(t))


def roll(u, v, fine):
    t, a = turn(u), v * 2 * PI
    s = 7 * t + a
    r = 0.043 * (1 + 0.10 * np.cos(s)) * (1 + 0.12 * np.sin(t) + 0.10 * np.cos(t + PI))
    if fine:
        r = r + 0.004 * np.cos(5 * s + 2 * np.sin(3 * t)) + 0.002 * noise2(t * 8, a * 2, 3)
    P = ROLL(t)
    e = xyz(np.sin(t), -np.cos(t), 0)
    P = P + e * (r * np.cos(a))[..., None]
    P[..., 2] += 0.98 * r * np.sin(a)
    P[..., 2] = np.where(P[..., 2] > 1.828, 1.828 + 0.3 * (P[..., 2] - 1.828), P[..., 2])
    return P


def scarf(p, P, N):
    """Aubergine with gold dots, worn."""
    folds(p, P, N, PLUM_DARK, PLUM_LIGHT, 0.55)
    cloth(p, P, 0.08)
    return p.put(sm(0.7, 1.2, fbm(P, 16)), 0x3c2430, 0.4)


def paint_roll(u, v, P, N):
    t, a = turn(u), v * 2 * PI
    s = (7 * t + a) / (2 * PI)
    f = s % 1
    p = Paint(u.shape, PLUM).put((f > 0.55) & (f < 0.95), OCHRE)
    q = Paint(u.shape, PLUM)
    scarf(p, P, N)
    p.put((f > 0.55) & (f < 0.95) & (np.cos(5 * 2 * PI * s) > 0.6), OCHRE_LIGHT, 0.5)
    p.put(np.minimum(np.abs(f - 0.55), np.abs(f - 0.95)) < 0.035, 0x24121e, 0.85)
    return p.put(gauss(f - 0.27, 0.05), PLUM_LIGHT, 0.45).c


add('roll', roll, 26, 7, (520, 110), paint_roll, HEAD, axis=round_v, ao=0.6)


def crown(u, v, fine):
    t = turn(u)
    k = np.cos(v * PI / 2)
    z = 1.780 + 0.056 * np.sin(v * PI / 2)
    d = 0.004 * np.cos(9 * t + 3 * v) * (1 - v) if fine else 0.0
    return ring(t, 0.114 * k + d, 0.112 * k + d, 0.014, z)


def paint_dots(u, v, P, N):
    p = scarf(Paint(u.shape, PLUM), P, N)
    q = P[..., 0] * 30, P[..., 2] * 30 + P[..., 1] * 22
    d = np.hypot((q[0] + 0.5 * (np.floor(q[1]) % 2)) % 1 - 0.5, q[1] % 1 - 0.5)
    return p.put(d < 0.14, GOLD_LIGHT, 0.9).c


add('crown', crown, 14, [0, 0.35, 0.7, 1.0], (120, 60), paint_dots, HEAD)
add('bag', tube([(0, 0.060, 1.750), (0, 0.120, 1.748), (0, 0.176, 1.712), (0, 0.200, 1.655), (0.010, 0.196, 1.600), (0.016, 0.188, 1.560)], [(0.090, 0.066), (0.098, 0.070), (0.084, 0.062), (0.050, 0.044), (0.022, 0.018), (0.040, 0.010)], (0, 0, 1), ridges=0.06, n_ridges=7), 12, 7, (200, 150),
    lambda u, v, P, N: (lambda p: p.put(np.abs(v - 0.80) < 0.035, OCHRE).c)(Paint(u.shape, 0) .put(1.0, paint_dots(u, v, P, N))), HEAD, ao=0.6)

KNOT = np.array([0.166, -0.022, 1.776])
add('knot', slab(KNOT, (0.034, 0.036, 0.036), 2.3), 8, [0, 0.25, 0.5, 0.75, 1.0], (70, 60), lambda u, v, P, N: scarf(Paint(u.shape, OCHRE), P, N).put(gauss((P[..., 2] - P[..., 0]) * 60 % 1 - 0.5, 0.15), OCHRE_DARK, 0.7).c, HEAD, ao=0.5)


def tail(rows, seed):
    fn = patch(rows)

    def out(u, v, fine):
        P = fn(u, v, fine)
        d = 0.010 * np.cos(2 * PI * 1.5 * u + seed) * sm(0.0, 0.4, v)
        if fine:
            d = d + 0.005 * noise2(u * 5, v * 5, seed)
        return P + np.array([0.3, -0.9, 0.2]) * np.asarray(d)[..., None]
    return out


def paint_tail(u, v, P, N):
    p = Paint(u.shape, 0)
    p.c = paint_dots(u, v, P, N)
    p.put(sm(0.0, -1.0, np.cos(2 * PI * 1.5 * u + 1)) * sm(0.0, 0.3, v), PLUM_DARK, 0.45)
    p.put(sm(0.25, 0.0, v), PLUM_DARK, 0.6).put((v > 0.84) & (v < 0.95), OCHRE).put((v > 0.86) & (v < 0.93) & ((u * 8) % 1 < 0.5), 0x8a3038)
    return p.put(np.minimum(u, 1 - u) < 0.05, OCHRE, 0.9).c


AX = lambda P: P + np.array([-0.05, 0.3, 0])
add('tail_long', tail([[(0.150, -0.050, 1.780), (0.166, -0.030, 1.772), (0.170, 0.000, 1.775)], [(0.180, -0.074, 1.735), (0.214, -0.030, 1.738), (0.222, 0.024, 1.745)],
                       [(0.180, -0.090, 1.655), (0.232, -0.040, 1.660), (0.262, 0.026, 1.672)], [(0.164, -0.110, 1.560), (0.236, -0.056, 1.570), (0.284, 0.024, 1.590)], [(0.178, -0.130, 1.470), (0.246, -0.070, 1.440), (0.300, 0.014, 1.480)]], 1.0),
    4, 6, (120, 210), paint_tail, HEAD, closed=False, axis=AX, ao=0.5)
add('tail_up', tail([[(0.160, -0.046, 1.770), (0.168, -0.024, 1.782), (0.160, 0.004, 1.792)], [(0.204, -0.072, 1.758), (0.212, -0.030, 1.794), (0.202, 0.022, 1.822)],
                     [(0.280, -0.090, 1.726), (0.296, -0.036, 1.778), (0.284, 0.042, 1.820)], [(0.352, -0.080, 1.640), (0.392, -0.036, 1.680), (0.378, 0.034, 1.735)]], 2.0),
    4, 4, (110, 130), paint_tail, HEAD, closed=False, axis=lambda P: P + np.array([0, 0.3, -0.3]), ao=0.5)

NC = 15


def coins(u, v, fine):
    t = (u - 0.5) * 2 * 2.05
    k = np.abs(np.sin(PI * NC * u))
    P = ring(t, 0.094, 0.1045, 0.006, 1.752 + 0.010 * np.cos(t) - v * (0.018 + 0.016 * k ** 0.45) - 0.012 * v * gauss(t, 0.12))
    return P


def paint_coins(u, v, P, N):
    x, y = ((u * NC) % 1 - 0.5) * 0.030, (0.62 - v) * 0.034
    r = np.hypot(x, y)
    p = Paint(u.shape, 0x3a2030).put(v < 0.22, GOLD_DARK)
    p.put(r < 0.0142, GOLD_DARK).put(r < 0.0128, GOLD).put(np.abs(r - 0.0098) < 0.0010, GOLD_DARK, 0.8)
    return p.put((r < 0.007) & (np.abs(x) + np.abs(y) < 0.0062), GOLD_LIGHT).put(np.hypot(x + 0.005, y - 0.006) < 0.0030, 0xfff8d8, 0.9).put((v > 0.10) & (v < 0.18), GOLD_LIGHT, 0.7).c


add('coins', coins, 4 * NC, [0, 1.0], (420, 44), paint_coins, HEAD, closed=False, axis=lambda P: P * np.array([0, 0, 1]), ao=0.25)

result = M.finish()
