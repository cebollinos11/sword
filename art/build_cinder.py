"""
Generates the Cinder Body: the last keeper of a mountain temple, who burned with it and walked out to find who lit the fire. Charred skin
split over live embers, a mane of burning coals swept back from the brow, the temple's own stove grate worn as a mask, a rain cape of scorched
straw, and a Team-coloured robe hanging from the waist by a bell rope.

    python art/build_cinder.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('cinder')
add = M.add

# ---- colours (sRGB)
CHAR, CHAR_DARK, CHAR_LIGHT = 0x53463f, 0x241a18, 0x8d7c70
EMBER, EMBER_HOT, EMBER_DEEP = 0xff7a1e, 0xffe08a, 0xa82c10
STRAW, STRAW_DARK, STRAW_LIGHT = 0xa98a54, 0x4a3420, 0xe2c88c
ROPE, ROPE_DARK = 0xcdb78c, 0x5e482e
IRON = 0x67625f
BRASS, BRASS_DARK = 0xc4963e, 0x55380f
LINEN, LINEN_DARK = 0x9c8f7c, 0x463a30
HEAD = bc.rigid('head')


def cracks(P, freq=17.0):
    """0..1 along the splits of a burned crust: where two slow noises cross zero."""
    P = P + np.array([0.83, 0.55, 0.21])
    a = noise(P + 0.012 * noise(P, 60)[..., None], freq)
    b = noise(P[..., [1, 2, 0]] + 3.3, freq * 1.25)
    return np.maximum(gauss(a, 0.085), 0.9 * gauss(b, 0.075) * sm(-0.2, 0.3, a))


def char(P, live=1.0):
    """Burned skin: grey-brown crust, ash on it, and the fire in its splits (`live` 0..1, may be an array)."""
    p = Paint(P.shape[:-1], CHAR)
    p.put(sm(0.0, 1.0, fbm(P, 20)), CHAR_LIGHT, 0.50).put(sm(0.1, 1.1, fbm(P + 5, 26)), CHAR_DARK, 0.55)
    p.put(sm(0.7, 1.2, noise(P, 120)), 0xb0a294, 0.35)
    c = cracks(P)
    hot = np.clip(live * sm(-0.9, 0.5, noise(P + 9, 7)), 0, 1)
    p.put(sm(0.10, 0.55, c), CHAR_DARK, 0.85)
    p.put(sm(0.35, 0.80, c) * hot, EMBER_DEEP)
    p.put(sm(0.60, 0.92, c) * hot, EMBER)
    return p.put(sm(0.88, 1.0, c) * hot, EMBER_HOT, 0.8)


def crust(P):
    return 0.0014 * noise(P, 70) - 0.0030 * sm(0.3, 0.9, cracks(P))


def twisted(p, s, across):
    q = (s + across) % 1.0
    p.put(sm(0.20, 0.02, np.minimum(q, 1 - q)), ROPE_DARK, 0.85)
    return p.put(gauss(q - 0.45, 0.16), 0xf0e0b8, 0.45)


# ================================================================ the trunk: lean and bare
TRUNK_ROWS = [
    (1.00, 0.134, 0.100, 0.0), (1.12, 0.130, 0.096, 0.0), (1.22, 0.140, 0.102, 0.0), (1.34, 0.172, 0.120, 0.0), (1.42, 0.186, 0.124, 0.0), (1.49, 0.176, 0.104, 0.006),
    (1.540, 0.132, 0.078, 0.010), (1.575, 0.070, 0.062, 0.008), (1.66, 0.054, 0.054, 0.000)]
TRUNK = profile(TRUNK_ROWS)
TZ = np.array([1.04, 1.12, 1.20, 1.28, 1.345, 1.40, 1.45, 1.50, 1.545, 1.580, 1.66])


def trunk(u, v, fine):
    z, t = 1.04 + 0.62 * v, turn(u)
    rx, ry, y0 = TRUNK(z)
    x = np.abs(np.sin(t) * rx)
    front, back = sm(0.0, 0.5, np.cos(t)), sm(0.0, -0.5, np.cos(t))
    pec = sm(1.345, 1.385, z + 0.12 * np.abs(x - 0.080)) * sm(1.505, 1.45, z)
    d = 0.015 * front * pec * gauss(x - 0.080, 0.060) - 0.007 * front * gauss(x, 0.015) * sm(1.12, 1.2, z) * sm(1.54, 1.48, z)
    d = d + 0.009 * back * gauss(x - 0.085, 0.05) * gauss(z - 1.42, 0.06) - 0.008 * back * gauss(x, 0.02)
    if fine:
        for zz in (1.325, 1.265, 1.200):
            d = d - 0.0055 * front * gauss(z - zz + 0.05 * x, 0.007) * sm(0.085, 0.06, x)
        d = d + 0.0045 * front * gauss(x - 0.040, 0.026) * sm(1.12, 1.18, z) * sm(1.36, 1.32, z)
        d = d - 0.0050 * front * gauss(z - 1.360 + 0.12 * np.abs(x - 0.08), 0.007) * gauss(x - 0.08, 0.06)
        d = d + 0.0070 * front * gauss(z - 1.518 - 0.10 * x, 0.009) * sm(0.02, 0.05, x)
        for i in range(4):
            d = d - 0.0035 * gauss(z - 1.330 + 0.030 * i, 0.006) * gauss(np.abs(np.sin(t)) - 0.88, 0.22)
        d = d + crust(ring(t, rx, ry, y0, z))
    return ring(t, rx + d, ry + d, y0, z)


def paint_trunk(u, v, P, N):
    x, z, y = P[..., 0], P[..., 2], P[..., 1]
    front = sm(0.02, -0.04, y)
    p = char(P, 0.70 + 0.60 * gauss(np.hypot(x, z - 1.34), 0.18))
    p.put(front * gauss(z - 1.360 + 0.12 * np.abs(np.abs(x) - 0.08), 0.010) * gauss(np.abs(x) - 0.08, 0.06), CHAR_DARK, 0.6)
    p.put(front * gauss(x, 0.008) * sm(1.14, 1.2, z) * sm(1.5, 1.44, z), CHAR_DARK, 0.5)
    p.put(front * gauss(z - 1.425, 0.022) * gauss(np.abs(x) - 0.085, 0.050), CHAR_LIGHT, 0.45)
    return p.c


add('trunk', trunk, 20, (TZ - 1.04) / 0.62, (330, 280), paint_trunk, bc.trunk_weights)

# ================================================================ the robe, stripped to the waist (Team colour), its hem burned away
ROBE = profile([(0.12, 0.325, 0.300, 0.030), (0.35, 0.290, 0.262, 0.022), (0.65, 0.242, 0.210, 0.012), (0.90, 0.196, 0.160, 0.004), (1.02, 0.164, 0.126, 0.0), (1.13, 0.150, 0.116, 0.0)])
RU = 36
rng = np.random.default_rng(5)
BURN = np.where(np.arange(RU + 1) % 2 == 0, -0.045, 0.045) * rng.uniform(0.3, 1.3, RU + 1) + 0.05 * np.sin(np.linspace(0, 6 * PI, RU + 1))
BURN[-1] = BURN[0]


def robe_z(u, v):
    t = turn(u)
    # Tucked up in front of his left knee, long behind.
    hem = 0.265 - 0.085 * np.cos(t + PI) * -1 * 0 - 0.080 * sm(0.3, -1.0, np.cos(t)) + 0.150 * gauss(t - 0.45, 0.50)
    return 1.135 + (hem - 1.135) * v + np.interp(u, np.linspace(0, 1, RU + 1), BURN) * sm(0.70, 1.0, v)


def pleat(t, v):
    return np.cos(9 * t + 1.0 * np.sin(2 * t + 0.4) + 0.8 * v)


def robe(u, v, fine):
    t, z = turn(u), robe_z(u, v)
    rx, ry, y0 = ROBE(z)
    d = 0.026 * sm(0.08, 0.8, v) * pleat(t, v)
    if fine:
        d = d + 0.006 * np.cos(44 * t + 2 * np.sin(3 * t)) * sm(0.28, 0.04, v) + 0.007 * noise2(t * 5, z * 3, 3) + 0.003 * noise2(t * 15 + 3 * z, z * 9, 4)
    return ring(t, rx + d, ry + d, y0, z)


def burned(p, off, P, width=1.0):
    """The edge a fire has eaten: `off` metres in from it. Scorched brown, black, then a thread of ember."""
    o = off / width + 0.022 * noise(P, 26) + 0.010 * noise(P, 80)
    p.put(sm(0.150, 0.040, o), 0x5c4a3e, 0.75).put(sm(0.060, 0.030, o), 0x1c1412, 0.95)
    return p


def paint_robe(u, v, P, N):
    t, z = turn(u), robe_z(u, v)
    p = Paint(u.shape, 0xe8e8e8)
    # Woven waves, large and quiet, in two bands.
    for v0, w in ((0.36, 0.030), (0.62, 0.060)):
        b = np.abs(v - v0) < w
        p.put(b, 0x747474).put(np.abs(np.abs(v - v0) - w) < 0.005, TEAM_LIGHT, 0.9)
        p.put(b & vine(u * (30 if w < 0.05 else 18), np.clip((v - v0 + w) / (2 * w), 0, 1)), TEAM_LIGHT, 0.9)
    cloth(p, P, 0.08)
    p.mul(1 - 0.30 * sm(0.08, 0.7, v) * sm(0.2, -1.0, pleat(t, v)))
    p.put(sm(0.6, 1.2, fbm(P, 9)), 0x7a6c60, 0.35)
    # Sparks have landed on it.
    s = noise(P + 2, 30)
    p.put(sm(0.92, 1.05, s), 0x2a1e1a, 0.85)
    return burned(p, (1 - v) * 0.87, P).c


add('robe', robe, RU, [0, 0.12, 0.28, 0.46, 0.64, 0.80, 0.90, 1.0], (560, 430), paint_robe, robe_weights, team=True)

# ---- the sleeves of it, hanging empty and knotted in front


def rope_belt(k):
    def fn(u, v, fine):
        t, a = turn(u), v * 2 * PI
        w = 0.0185 + (0.0025 * np.cos(2 * PI * (t * 7 / PI * 2 + v)) if fine else 0)
        return ring(t, 0.158 + w * np.cos(a), 0.124 + w * np.cos(a), 0, 1.120 + 0.031 * k + 0.010 * np.sin(t + 0.5) * (1 - 2 * k) + w * np.sin(a))
    return fn


paint_rope = lambda n: (lambda u, v, P, N: twisted(Paint(u.shape, ROPE).mul(1 + 0.10 * noise(P, 60)), u * n, v).put(sm(0.6, 1.1, noise(P, 18)), 0x4a382a, 0.5).c)
round_v = lambda P: np.broadcast_to(P[:-1].mean(0, keepdims=True), P.shape)
round_u = lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape)
for k in (0, 1):
    add(f'rope{k}', rope_belt(k), 18, 5, (360, 36), paint_rope(44), lambda p: robe_weights(Vector((p.x, p.y, 1.12))), axis=round_v)
KNOT = np.array([0.050, -0.142, 1.130])
for nm, path, rr in (('knot_a', [(-0.045, 0.020, 0.0), (-0.018, -0.016, 0.020), (0.022, -0.020, -0.012), (0.050, 0.018, -0.002)], 0.020),
                     ('knot_b', [(0.012, 0.010, 0.044), (-0.016, -0.026, 0.014), (0.014, -0.030, -0.016), (0.000, 0.004, -0.044)], 0.020)):
    add(nm, tube([KNOT + p for p in path], [(rr * 0.8, rr * 0.8), (rr, rr), (rr, rr), (rr * 0.8, rr * 0.8)], (0, -1, 0)), 6, 5, (30, 60),
        lambda u, v, P, N: twisted(Paint(u.shape, ROPE), v * 6, u).c, lambda p: robe_weights(Vector((p.x, p.y, 1.12))), ao=0.6)

# The small bell of the temple, on the rope's end.
HANG = robe_weights(Vector((0.055, -0.17, 0.95)))
hang_w = lambda p: bc.blend(robe_weights(Vector((p.x, p.y, 1.12))), HANG, bc.smooth(1.11, 1.03, p.z))
add('bell_rope', tube([(0.050, -0.158, 1.105), (0.060, -0.182, 1.050), (0.056, -0.196, 0.990)], [(0.013, 0.013), (0.0125, 0.0125), (0.011, 0.011)], (0, -1, 0)), 5, 3, (30, 80),
    lambda u, v, P, N: twisted(Paint(u.shape, ROPE), v * 7, u).c, hang_w)
BELL = profile([(0, 0.001, 0.0), (0.10, 0.022, -0.004), (0.25, 0.033, -0.020), (0.55, 0.038, -0.060), (0.80, 0.046, -0.086), (0.92, 0.054, -0.094), (1.0, 0.040, -0.092)])


def bell(u, v, fine):
    r, h = BELL(v)
    a = u * 2 * PI
    return xyz(0.056 + r * np.cos(a), -0.200 + 0.9 * r * np.sin(a), 0.995 + h)


def paint_bell(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.0)
    p.put(sm(0.4, 1.0, noise(P, 40)), 0x4f7a66, 0.45)
    for w in (0.30, 0.72):
        p.put(np.abs(v - w) < 0.018, BRASS_DARK, 0.85)
    p.put((v > 0.36) & (v < 0.66) & runes(u * 9, (v - 0.36) / 0.30, 1), BRASS_DARK, 0.75)
    return p.put(v > 0.95, 0x1a100a).c


add('bell', bell, 11, [0, 0.10, 0.25, 0.55, 0.80, 0.92, 1.0], (120, 100), paint_bell, lambda p: HANG)

# ================================================================ arms: burned, bound at the wrist
ARM = tube([(0.105, 0.004, 1.480), (0.150, 0.002, 1.500), (0.200, 0, 1.520), (0.255, 0, 1.526), (0.320, 0, 1.522), (0.39, 0, 1.521), (0.45, 0, 1.52), (0.50, 0.002, 1.52),
            (0.55, 0, 1.52), (0.60, 0, 1.52), (0.68, 0, 1.521), (0.74, 0, 1.522), (0.785, 0, 1.524)],
           [(0.052, 0.062), (0.064, 0.070), (0.072, 0.074), (0.068, 0.070), (0.055, 0.057), (0.057, 0.060), (0.048, 0.049), (0.040, 0.042),
            (0.049, 0.047), (0.050, 0.047), (0.041, 0.037), (0.032, 0.028), (0.030, 0.024)], (0, 0, 1))


def arm_d(u, v, P, fine):
    x, a = P[..., 0], u * 2 * PI
    g = lambda at, w: gauss((a - at + PI) % (2 * PI) - PI, w)
    win = lambda lo, hi, s=0.03: sm(lo - s, lo + s, x) * sm(hi + s, hi - s, x)
    d = 0.008 * g(2.4, 0.7) * win(0.33, 0.43) + 0.007 * g(4.9, 0.7) * win(0.29, 0.40) + 0.006 * g(1.2, 0.8) * win(0.54, 0.64)
    if fine:
        d = d - 0.0045 * gauss(x - 0.300 - 0.030 * np.cos(a - 1.7), 0.010) - 0.0055 * (g(3.5, 0.16) + g(0.9, 0.16)) * win(0.33, 0.45) + crust(P)
    return -d


def paint_arm(u, v, P, N):
    p = char(P, 0.30 + 0.70 * sm(0.30, 0.62, P[..., 0]))
    return p.put(gauss(P[..., 0] - 0.302 - 0.030 * np.cos(u * 2 * PI - 1.7), 0.013), CHAR_DARK, 0.45).c


add('arm', displaced(ARM, arm_d), 10, [0, 0.10, 0.19, 0.28, 0.38, 0.48, 0.57, 0.65, 0.74, 0.86, 1.0], (230, 330), paint_arm,
    lambda p: bc.blend(arm_weights(p), {'hand_L': 1}, bc.smooth(0.745, 0.79, p.x)), mirror=True)


def binding(u, v, fine):
    a, x = u * 2 * PI, 0.605 + 0.150 * v
    r = np.interp(x, [0.60, 0.66, 0.72, 0.76], [0.058, 0.054, 0.045, 0.040])
    r = r * np.interp(v, [0, 0.06, 0.94, 1.0], [0.86, 1.0, 1.0, 0.86])
    if fine:
        r = r + 0.0045 * ((x * 48 + 0.12 * np.sin(a * 2) + a / (2 * PI)) % 1) + 0.0015 * noise2(a * 3, x * 80, 2)
    return xyz(x + 0 * a, r * 0.96 * np.cos(a), 1.521 + r * np.sin(a))


def paint_binding(u, v, P, N):
    x, a = 0.605 + 0.150 * v, u * 2 * PI
    q = (x * 48 + 0.12 * np.sin(a * 2) + a / (2 * PI)) % 1
    p = cloth(Paint(u.shape, LINEN), P, 0.12)
    p.put(sm(0.18, 0.0, q), LINEN_DARK, 0.85)
    return p.put(sm(0.3, 1.0, fbm(P, 24)), 0x2a201c, 0.65).c


add('binding', binding, 10, [0, 0.06, 0.5, 0.94, 1.0], (150, 110), paint_binding, wrist_weights, mirror=True)


def paint_hand(u, v, P, N):
    return char(P, 0.9).put(gauss(P[..., 0] - (GRIP[0] + 0.012), 0.010) * sm(1.535, 1.55, P[..., 2]), EMBER, 0.55).c


M.hands(paint_hand, size=1.10)

# ================================================================ legs under the robe, bound to the knee, and split-toed boots
LEG = tube([(0.1, 0.000, 0.60), (0.1, -0.002, 0.53), (0.1, 0.010, 0.40), (0.1, 0.012, 0.31), (0.1, 0.006, 0.19), (0.1, 0.004, 0.105), (0.1, 0.004, 0.055)],
           [(0.058, 0.062), (0.054, 0.058), (0.060, 0.067), (0.058, 0.066), (0.046, 0.051), (0.040, 0.046), (0.040, 0.050)], (0, 1, 0))
wind = lambda u, P: P[..., 2] * 25 + 0.8 * np.sin(u * 2 * PI + 0.6)


def paint_leg(u, v, P, N):
    w = wind(u, P)
    p = cloth(Paint(u.shape, 0x6d6257), P, 0.10).mul(1 + 0.10 * np.sin(np.floor(w) * 2.3))
    p.put(sm(0.20, 0.0, w % 1), 0x2a201c, 0.8).put(gauss(w % 1 - 0.9, 0.10), 0xa89a86, 0.4)
    return dirt(p.put(sm(0.4, 1.0, fbm(P, 20)), 0x2a201c, 0.5), P, 0.22, 0x3a3230, 0.5).c


add('leg', displaced(LEG, lambda u, v, P, f: 0.006 * (wind(u, P) % 1) if f else 0 * u), 10, [0, 0.2, 0.42, 0.62, 0.82, 1.0], (140, 210), paint_leg, bc.leg_weights, mirror=True)


def paint_foot(u, v, P, N):
    p = leather(Paint(u.shape, 0x453830), P)
    p.put(P[..., 2] < 0.016, 0x120d0b)
    p.put((np.abs(P[..., 0] - 0.087) < 0.0035) & (P[..., 1] < -0.10), 0x120d0b, 0.95)
    y = P[..., 1]
    p.put((np.abs((y + 0.045) + 0.35 * np.abs(P[..., 0] - 0.1)) < 0.012) | (np.abs((y - 0.012) - 0.25 * np.abs(P[..., 0] - 0.1)) < 0.010), ROPE, 0.9)
    return p.put(sm(0.06, 0.0, P[..., 2] + 0.02 * noise(P, 50)), 0x756a62, 0.5).c


M.feet(paint_foot, width=1.04, size=(120, 100))

# ================================================================ the rain cape: three shaggy courses of scorched straw
# At each heading round the neck (0 in front), out from the collar: (x, y, z).
MANTLE = [
    (0, [(0, -0.070, 1.545), (0, -0.112, 1.510), (0, -0.146, 1.460), (0, -0.160, 1.405)]),
    (35, [(0.050, -0.062, 1.556), (0.096, -0.108, 1.532), (0.150, -0.146, 1.460), (0.178, -0.164, 1.365)]),
    (60, [(0.072, -0.034, 1.572), (0.150, -0.078, 1.572), (0.238, -0.122, 1.520), (0.300, -0.146, 1.395)]),
    (90, [(0.080, 0.010, 1.584), (0.170, 0.010, 1.606), (0.280, 0.006, 1.614), (0.408, 0.000, 1.588)]),
    (120, [(0.070, 0.054, 1.586), (0.146, 0.098, 1.574), (0.234, 0.142, 1.510), (0.292, 0.176, 1.370)]),
    (147, [(0.044, 0.078, 1.588), (0.092, 0.130, 1.545), (0.150, 0.178, 1.440), (0.186, 0.222, 1.270)]),
    (180, [(0, 0.086, 1.590), (0, 0.142, 1.545), (0, 0.192, 1.430), (0, 0.240, 1.235)])]


def heading_spline(rows):
    head = [d for d, _ in rows] + [360 - d for d, _ in reversed(rows[1:-1])] + [360]
    pts = [p for _, p in rows] + [[(-x, y, z) for x, y, z in p] for _, p in reversed(rows[1:-1])] + [rows[0][1]]
    return CubicSpline(np.radians(head), np.array(pts, float), bc_type='periodic')


_mantle = heading_spline(MANTLE)
SU = 40


def stalks(u, v, seed):
    """Straight stalks laid side by side down the cape: about -1..1, thick ones with thin ones between."""
    lean = 0.010 * noise2(u * 26, v * 0.8, seed)
    return 0.75 * noise2((u + lean * v) * 230, v * 0.9, seed) + 0.55 * noise2((u - lean * v) * 520, v * 1.3, seed + 5)


def shag(seed, deep):
    r = np.random.default_rng(seed)
    a = np.where(np.arange(SU + 1) % 2 == 0, 1.0, -0.6) * r.uniform(0.45, 1.25, SU + 1) * deep
    a[-1] = a[0]
    return a


def course(v0, v1, lift, seed, deep):
    """One course of straw, from `v0` to `v1` down the mantle, lying `lift` over the one below."""
    tips = shag(seed, deep)

    def fn(u, v, fine):
        s = v0 + (v1 - v0) * v + np.interp(u, np.linspace(0, 1, SU + 1), tips) * sm(0.45, 1.0, v)
        t = turn(u) % (2 * PI)
        c = _mantle(t)
        q = np.clip(s, 0, 1.25) * 3
        ls = [-(q - 1) * (q - 2) * (q - 3) / 6, q * (q - 2) * (q - 3) / 2, -q * (q - 1) * (q - 3) / 2, q * (q - 1) * (q - 2) / 6]
        P = sum(c[..., i, :] * ls[i][..., None] for i in range(4))
        d = lift * (0.25 + 0.75 * sm(0.0, 0.5, v)) + 0.007 * v * np.cos(11 * t + seed)
        if fine:
            d = d + 0.0022 * stalks(u, v, seed) * sm(0.0, 0.2, v)
        return P + xyz(np.sin(t), -np.cos(t), 0.75) * np.asarray(d)[..., None]
    return fn


def paint_straw(seed, burn):
    def paint(u, v, P, N):
        s = stalks(u, v, seed)
        p = Paint(u.shape, STRAW)
        p.put(sm(0.0, -0.8, s), STRAW_DARK, 0.85).put(sm(0.05, 0.8, s), STRAW_LIGHT, 0.75)
        p.put(gauss(noise2(u * 300, v * 1.1, seed + 2), 0.13), 0x2e1e12, 0.80)  # the gaps between them
        p.put(sm(0.20, 0.0, v), STRAW_DARK, 0.70)
        b = v + 0.16 * noise2(u * 14, v * 2, seed) + 0.10 * s
        p.put(sm(burn, burn + 0.28, b), 0x2a1c14, 0.92)
        tip = sm(burn + 0.26, burn + 0.40, b)
        p.put(tip * sm(0.1, 0.7, noise2(u * 60, v * 4, seed + 4)), EMBER, 0.95)
        return p.put(tip * sm(0.65, 1.1, noise2(u * 60, v * 4, seed + 4)), EMBER_HOT, 0.9).c
    return paint


INSIDE = lambda P: np.array([0, 0, 1.36])
add('straw_low', course(0.50, 1.02, 0.000, 3, 0.13), SU, [0, 0.45, 0.75, 1.0], (520, 130), paint_straw(3, 0.60), mantle_weights, axis=INSIDE)
add('straw_mid', course(0.20, 0.68, 0.024, 8, 0.10), SU, [0, 0.5, 1.0], (480, 90), paint_straw(8, 0.72), mantle_weights, axis=INSIDE)
add('straw_top', course(0.00, 0.34, 0.040, 14, 0.07), SU, [0, 0.5, 1.0], (380, 60), paint_straw(14, 0.80), mantle_weights, axis=INSIDE)


def collar_rope(u, v, fine):
    t, a = turn(u), v * 2 * PI
    w = 0.017
    return ring(t, 0.082 + w * np.cos(a), 0.084 + w * np.cos(a), 0.008, 1.580 - 0.024 * np.cos(t) + w * np.sin(a))


add('collar', collar_rope, 14, 5, (220, 36), paint_rope(24), bc.trunk_weights, axis=round_v)

# ================================================================ the head
HEAD_ROWS = [(1.56, 0.046, 0.040, 0.052), (1.600, 0.050, 0.070, 0.058), (1.625, 0.056, 0.088, 0.066), (1.650, 0.063, 0.092, 0.080), (1.680, 0.070, 0.092, 0.092), (1.710, 0.074, 0.091, 0.100),
             (1.740, 0.075, 0.093, 0.102), (1.770, 0.069, 0.084, 0.094), (1.795, 0.046, 0.056, 0.066), (1.806, 0.001, 0.001, 0.001)]
EYE = (0.0325, 1.7090)


def relief(ax, z, front, fine):
    d = 0.018 * gauss(ax, 0.0085) * sm(1.727, 1.700, z) * sm(1.668, 1.678, z)
    d = d - 0.012 * gauss(ax - 0.032, 0.017) * gauss(z - 1.710, 0.0115)
    d = d + 0.011 * gauss(z - 1.7300 - 0.18 * (ax - 0.03), 0.0080) * sm(0.068, 0.03, ax)  # a hard brow, drawn down in the middle
    d = d + 0.009 * gauss(ax - 0.048, 0.014) * gauss(z - 1.690, 0.011)
    if fine:
        e = np.hypot((ax - EYE[0]) / 0.0145, (z - EYE[1]) / 0.0088)
        d = d + 0.0040 * sm(1.0, 0.2, e)
        d = d - 0.0025 * gauss(ax - 0.007, 0.0018) * gauss(z - 1.735, 0.008)
        d = d + 0.0010 * noise(xyz(ax, z, 0), 80)
    return d


def paint_head(u, v, P, N):
    X, z = P[..., 0], P[..., 2]
    x, front = np.abs(X), P[..., 1] < -0.02
    p = char(P, 0.75)
    p.put(front * gauss(x - 0.032, 0.020) * gauss(z - 1.7095, 0.013), CHAR_DARK, 0.85)
    p.put(front * gauss(x - 0.050, 0.012) * gauss(z - 1.692, 0.006), CHAR_LIGHT, 0.6)
    p.put(front * gauss(z - 1.734 - 0.18 * (x - 0.03), 0.004) * sm(0.065, 0.04, x), CHAR_LIGHT, 0.6)
    # Burning irises in dark eyes, narrowed.
    paint_eyes(p, P, EYE, (0.0150, 0.0078), iris=0xff8a20, rim=0xb8360c, white=0x3a1610, lid=0x0c0605, tilt=0.20, open_=0.72)
    r = np.hypot((x - EYE[0]) / 1.0, z - EYE[1]) / 0.0050
    return p.put(front * gauss(r - 0.95, 0.30) * (np.abs(z - EYE[1]) < 0.0045), EMBER_HOT, 0.55).c


HZ = np.array([1.56, 1.60, 1.64, 1.668, 1.682, 1.694, 1.704, 1.714, 1.724, 1.734, 1.748, 1.772, 1.795, 1.806])
add('head', skull(HEAD_ROWS, relief, 1.56, 1.806), 22, (HZ - 1.56) / 0.246, (330, 260), paint_head, HEAD, ao=0.30, bump=0.7)

# ---- the stove grate over the lower face: a bowed iron door, its bars open on the glow of the breath


def grate(u, v, fine):
    s = (u * 2 - 1) * 1.45
    k = 1 - np.abs(u * 2 - 1) ** 3
    top = 1.660 + 0.036 * k * (0.35 + 0.65 * gauss(s, 0.55)) + 0.018 * sm(0.8, 1.45, np.abs(s))
    low = 1.590 + 0.036 * sm(0.5, 1.45, np.abs(s))
    z = low + (top - low) * v
    belly = 0.012 * np.sin(PI * np.clip(v, 0, 1)) + 0.016 * gauss(s, 0.35) * gauss(v - 0.85, 0.30)
    rx, ry = 0.077 + belly, 0.103 + belly
    d = 0.0
    if fine:
        d = 0.0045 * (np.maximum(np.abs(v - 0.5) * 2, 0) > 0.72) - 0.006 * grate_slot(s, v)
    return xyz((rx + d) * np.sin(s), -(ry + d) * np.cos(s), z)


def grate_slot(s, v):
    """0..1 in the openings between the bars: they fan out from the middle."""
    n = s / 0.205
    q = np.abs(n - np.floor(n) - 0.5)
    return sm(0.34, 0.26, q) * sm(0.35, 0.29, np.abs(v - 0.48)) * (np.abs(s) < 1.02)


def paint_grate(u, v, P, N):
    s = (u * 2 - 1) * 1.45
    p = metal(Paint(u.shape, IRON), P, N, 1.1, 0.50)
    slot = grate_slot(s, v)
    p.put(sm(0.05, 0.5, slot), 0x160c0a)
    glow = sm(0.6, 1.0, slot)
    p.put(glow, EMBER_DEEP).put(glow * sm(0.70, 0.30, v + 0.10 * noise(P, 60)), EMBER).put(glow * sm(0.42, 0.18, v + 0.08 * noise(P, 90)) * gauss(s, 0.7), EMBER_HOT)
    rim = np.abs(v - 0.5) > 0.40
    p.put(np.abs(np.abs(v - 0.5) - 0.385) < 0.018, 0x1c1614, 0.8)
    q = np.hypot(((s / 0.205) % 1 - 0.5) * 0.020, (np.abs(v - 0.5) - 0.445) * 0.08)
    p.put(rim & (q < 0.0036), 0xb8aca0).put(rim & (np.abs(q - 0.0042) < 0.0008), 0x1c1614, 0.8)
    return p.c


add('grate', grate, 18, [0, 0.18, 0.5, 0.82, 1.0], (330, 130), paint_grate, HEAD, closed=False, axis=lambda P: np.array([0, 0.0, 1.64]), ao=0.25)
add('strap', lambda u, v, f: ring(1.30 + u * (2 * PI - 2.60), 0.080, 0.104, 0.004, 1.655 + 0.022 * v + 0.012 * np.sin(PI * u)), 10, [0, 1.0], (150, 20),
    lambda u, v, P, N: leather(Paint(u.shape, 0x3a2a22), P).c, HEAD, closed=False, axis=lambda P: np.array([0, 0, 1.66]), ao=0.4)

# ---- the mane: tongues of burning coal, blown back from the brow
def paint_mane(seed, hot):
    def paint(u, v, P, N):
        s = strand_noise(u, v, 12, seed)
        p = Paint(u.shape, 0x2e2220)
        p.put(sm(0.1, 0.9, s), 0x6e5a50, 0.6)
        h = v + 0.35 * s
        p.put(sm(hot - 0.25, hot + 0.15, h), EMBER_DEEP, 0.95).put(sm(hot + 0.05, hot + 0.40, h), EMBER).put(sm(hot + 0.42, hot + 0.75, h), EMBER_HOT)
        return p.put(gauss(s, 0.10) * sm(0.05, 0.3, v), EMBER, 0.55).c
    return paint


def tongue(name, path, r0, seed, hot=0.45, sides=7, segs=6, mirror=True):
    rs = [(r0 * k, r0 * k * 0.72) for k in (0.60, 1.0, 1.05, 0.78, 0.42)] + [(0.001, 0.001)]
    add(name, tube(path, rs[:len(path) - 1] + [(0.001, 0.001)], (0, 0, 1), ridges=0.16, n_ridges=3, seed=seed), sides, segs, (56, 130), paint_mane(seed, hot), HEAD, mirror=mirror, ao=0.35)


tongue('mane_top', [(0.0, -0.066, 1.768), (0.0, -0.010, 1.797), (0.004, 0.090, 1.797), (0.012, 0.200, 1.780), (0.0, 0.310, 1.792), (-0.012, 0.420, 1.818)], 0.040, 1.0, 0.45, 8, 8, False)
tongue('mane_a', [(0.030, -0.062, 1.768), (0.050, 0.000, 1.795), (0.068, 0.090, 1.785), (0.082, 0.185, 1.742), (0.086, 0.275, 1.738), (0.092, 0.375, 1.768)], 0.034, 2.0)
tongue('mane_b', [(0.056, -0.040, 1.752), (0.077, 0.010, 1.758), (0.092, 0.090, 1.725), (0.102, 0.175, 1.680), (0.108, 0.255, 1.672), (0.124, 0.340, 1.700)], 0.030, 4.0)
tongue('mane_c', [(0.066, -0.014, 1.725), (0.078, 0.030, 1.715), (0.082, 0.095, 1.675), (0.092, 0.150, 1.640), (0.100, 0.210, 1.618), (0.116, 0.280, 1.625)], 0.025, 6.0, 0.55)
tongue('mane_d', [(0.020, 0.060, 1.770), (0.034, 0.120, 1.745), (0.044, 0.190, 1.690), (0.048, 0.255, 1.655), (0.050, 0.310, 1.655), (0.062, 0.370, 1.685)], 0.036, 8.0, 0.50)
tongue('mane_e', [(0.016, 0.070, 1.700), (0.030, 0.105, 1.660), (0.036, 0.150, 1.610), (0.040, 0.195, 1.575), (0.050, 0.240, 1.565), (0.070, 0.285, 1.585)], 0.030, 10.0, 0.60)

result = M.finish()
