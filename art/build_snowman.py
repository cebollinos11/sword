"""
Generates the Snowman Body, the Winter King: a snowman that has stood on a battlefield for a hundred winters and grown cruel and royal.
Three lopsided balls of packed, dirty snow under a wide crown of ice shards, an icicle beard, a huge ragged Team-coloured scarf with its
ends flying out behind, a torn Team-coloured cloak, and somebody's sword still snapped off in his back.

    python art/build_snowman.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('snowman')  # nothing may rise above z 1.84
add = M.add

# ---- colours (sRGB)
SNOW = 0xd2dae5
SNOW_LIGHT = 0xf4f8fc
SNOW_SHADE = 0x7d84b4
SNOW_DEEP = 0x565a90
SLUSH = 0x6b6470
MUD = 0x4b3d33
ICE = 0x9fd6e8
ICE_DEEP = 0x3f86b4
ICE_LIGHT = 0xeafcff
COAL = 0x1d1e26
BARK = 0x43342d
BARK_DARK = 0x1d1614
BARK_LIGHT = 0x86705c
CARROT = 0xcf6a22
IRON = 0x7b828c
BRASS = 0x8d6d3a
LEAF = 0x7a4a24

HEAD_W = bc.rigid('head')
SPINE_W = bc.rigid('spine')

# ================================================================ snow


def crust(P, k=1.0):
    """The relief of old packed snow (m): soft lumps, a thawed and refrozen crust, and pits."""
    pits = sm(0.45, 1.1, noise(P + 3.1, 26))
    return k * (0.0060 * noise(P, 11) + 0.0026 * noise(P, 44) + 0.0008 * noise(P, 120) - 0.0065 * pits)


def paint_snow(P, N, low=0.62, shade=1.0):
    """Never flat white: violet where it turns down and in its pits, pale where the light packs it, dirty near the ground (below `low`)."""
    p = Paint(P.shape[:-1], SNOW)
    p.put(sm(0.20, 1.1, noise(P, 9) + 0.4 * noise(P, 31)), SNOW_SHADE, 0.30)
    p.put(sm(0.35, 0.95, N[..., 2] + 0.20 * noise(P, 20)), SNOW_LIGHT, 0.75)
    p.put(sm(0.10, -0.80, N[..., 2] + 0.16 * noise(P, 18)), SNOW_SHADE, 0.80 * shade)
    p.put(sm(-0.45, -1.0, N[..., 2] + 0.12 * noise(P, 18)), SNOW_DEEP, 0.55 * shade)
    p.put(sm(0.40, 0.95, noise(P + 3.1, 26)), SNOW_DEEP, 0.55)
    clod = noise(P * np.array([1, 1, 1.5]), 38) + 0.6 * noise(P, 88)  # broken crust, in patches
    patch_ = sm(-0.35, 0.45, noise(P + 5, 7))
    p.put(sm(0.25, 0.75, clod) * patch_, SNOW_SHADE, 0.50).put(sm(-0.45, -0.85, clod) * patch_, SNOW_LIGHT, 0.60)
    p.put(sm(1.00, 1.35, noise(P, 150)), 0xffffff, 0.8)  # glitter
    p.put(sm(1.05, 1.4, noise(P + 7.7, 85)), MUD, 0.65)  # grit
    if not low:
        return p
    dirty = sm(low, 0.0, P[..., 2] + 0.16 * noise(P, 8) + 0.06 * noise(P, 34))
    return p.put(dirty, SLUSH, 0.70).put(sm(0.40, 0.95, dirty + 0.22 * noise(P, 45)), MUD, 0.75)


def ball(centre, radii, lean=(0.0, 0.0), square=2.2, lump=0.05, seed=0.0, flat=1.0):
    """A lopsided snowball, rolled up in a spiral: its layers stand out as low ledges. v runs from its foot to its top."""
    c = np.array(centre, float)

    def fn(u, v, fine):
        t, b = turn(u), (v - 0.5) * PI
        cb, sb = np.abs(np.cos(b)) ** (2 / square), np.sign(np.sin(b)) * np.abs(np.sin(b)) ** (2 / square)
        D = np.stack([cb * np.sin(t), -cb * np.cos(t), sb], -1)
        k = 1 + lump * noise(D + seed, 0.9) + 0.4 * lump * noise(D + seed, 2.1)
        P = c + D * np.array(radii) * k[..., None]
        P[..., 0] += lean[0] * sb
        P[..., 1] += lean[1] * sb
        if fine:
            P = P + D * (crust(P) + 0.0055 * roll(t, P[..., 2], seed)[0])[..., None]
        return P

    return fn


def roll(t, z, seed):
    """The rolled layers: (a sawtooth 0..1 falling at each ledge, a line under the ledge)."""
    s = (z * 6.2 + 0.45 * np.sin(t + seed) + 0.16 * np.sin(3 * t + 2 * seed) + seed) % 1.0
    return s * sm(1.0, 0.95, s), gauss(s - 0.985, 0.030) * sm(-0.5, 0.4, np.sin(2.3 * t + seed * 3))


# ---- what the battlefield left on him: dead leaves, painted where they stuck

LEAVES = [  # heading (0 in front, + to his left), height, how it lies, length, colour
    (-0.62, 0.62, 0.7, 0.036, LEAF), (0.52, 0.56, -0.9, 0.040, 0x8c5a28), (0.05, 0.50, 2.2, 0.034, 0x5e3a22), (0.88, 0.80, 0.3, 0.032, 0x6d4424),
    (-0.30, 0.94, 1.9, 0.028, 0x8c5a28), (1.35, 0.60, 1.2, 0.036, LEAF), (-1.2, 0.72, -0.4, 0.036, 0x5e3a22)]


def leaves(p, t, z, r=0.32):
    for a, h, turned, n, colour in LEAVES:
        x, y = (t - a) * r, z - h
        s, w = x * math.cos(turned) + y * math.sin(turned), -x * math.sin(turned) + y * math.cos(turned)
        edge = np.abs(w - 0.10 * n * np.sin(s / n * 3)) - n * 0.46 * np.clip(1 - (s / n) ** 2, 0, 1) * (1 + 0.22 * np.cos(s / n * 16))
        on = np.abs(s) < n
        p.put(on * sm(0.006, 0.0, edge) + 0.0, SNOW_DEEP, 0.55)
        p.put(on & (edge < 0), colour)
        p.put(on & (edge < 0) & ((np.abs(w - 0.10 * n * np.sin(s / n * 3)) < 0.0016) | (np.abs((np.abs(w) * 0.8 - s) % 0.013) < 0.0022)), 0x2f1c12, 0.6)
    return p


def paint_ball(seed, low=0.62, with_leaves=False):
    def paint(u, v, P, N):
        t = turn(u)
        p = paint_snow(P, N, low)
        p.put(roll(t, P[..., 2], seed)[1], SNOW_DEEP, 0.55)
        return (leaves(p, t, P[..., 2]) if with_leaves else p).c
    return paint


def belly_weights(p):
    """The big ball sits on the hips; only its underside gives a little to the thighs."""
    k = bc.smooth(0.80, 0.42, p.z) * 0.30
    left = bc.leg_side(p.x)
    return {'hips': 1 - k, 'thigh_L': k * left, 'thigh_R': k * (1 - left)}


BELLY = ball((0.020, -0.014, 0.738), (0.374, 0.322, 0.345), lean=(-0.030, 0.004), square=2.05, lump=0.075, seed=1.3)
CHEST = ball((-0.020, -0.004, 1.280), (0.262, 0.226, 0.262), lean=(0.032, 0.0), square=2.05, lump=0.070, seed=4.1)
BALL_V = [0, 0.09, 0.18, 0.28, 0.38, 0.48, 0.58, 0.68, 0.78, 0.89, 1.0]
add('belly', BELLY, 20, BALL_V, (430, 250), paint_ball(1.3, 0.76, True), belly_weights)
add('chest', CHEST, 18, [0, 0.12, 0.24, 0.36, 0.48, 0.60, 0.72, 0.86, 1.0], (340, 170), paint_ball(4.1), SPINE_W)

# ================================================================ things with flat faces: ice shards and coal


def shard(path, radii, ref, n=5, seed=0, rough=0.22):
    """A broken splinter of `n` flat sides along the straight pieces of `path`. Its `us` must be n and its `vs` shard_v(path)."""
    path, radii, ref = (np.array(x, float) for x in (path, radii, ref))
    vs = np.linspace(0, 1, len(path))
    rng = np.random.default_rng(seed)
    k = 1 + rng.uniform(-rough, rough, n)
    d = path[-1] - path[0]
    d = d / np.linalg.norm(d)
    w = ref - d * (d @ ref)
    w = w / np.linalg.norm(w)
    s = np.cross(w, d)
    ang = 2 * PI * (np.arange(n) + rng.uniform(-0.18, 0.18, n)) / n
    corner = np.stack([np.cos(ang) * k, np.sin(ang) * k], -1)
    corner = np.concatenate([corner, corner[:1]])
    at = np.linspace(0, 1, n + 1)

    def fn(u, v, fine):
        c = np.stack([np.interp(v, vs, path[:, i]) for i in range(3)], -1)
        a, b = np.interp(v, vs, radii[:, 0]), np.interp(v, vs, radii[:, 1])
        x, y = np.interp(u, at, corner[:, 0]), np.interp(u, at, corner[:, 1])
        return c + s * (a * x)[..., None] + w * (b * y)[..., None]

    return fn


def ice(n, deep=0.45, seed=0.0, dirty=0.0):
    """Painted ice: every face its own tone, bright along the edges and at the point, dark in the root, with white fractures inside."""
    def paint(u, v, P, N):
        p = Paint(u.shape, ICE)
        p.put(sm(0.45, -0.6, N[..., 2] * 0.7 - N[..., 1] * 0.5 + 0.35 * N[..., 0]), ICE_DEEP, 0.85)
        p.put(sm(0.35, 0.95, N[..., 2] * 0.55 - N[..., 1] * 0.55 - 0.35 * N[..., 0]), ICE_LIGHT, 0.65)
        p.put(sm(deep, 0.0, v), ICE_DEEP, 0.60)
        crack = np.abs(noise(P * np.array([1, 1, 0.55]) + seed, 24))
        p.put(sm(0.10, 0.02, crack), 0xffffff, 0.55)
        p.put(sm(0.4, 1.0, noise(P + seed, 40)), 0xd7f0f6, 0.40)
        edge = np.abs((u * n + 0.5) % 1 - 0.5)
        p.put(sm(0.13, 0.03, edge), 0xffffff, 0.70)
        return p.put(sm(0.60, 1.0, v), ICE_LIGHT, 0.75).c
    return paint


def icicle(name, path, radii, weights=HEAD_W, n=5, size=(26, 60), seed=0, ao=0.35):
    """A round, rippled icicle hanging along `path`."""
    f = tube(path, radii, (0, 1, 0.05), ridges=0.10, n_ridges=2, seed=seed)

    def fn(u, v, fine):
        P = f(u, v, fine)
        return P

    def paint(u, v, P, N):
        p = Paint(u.shape, ICE)
        p.put(sm(0.0, 1.0, np.abs(N[..., 0]) + 0.2 * noise(P, 30)), ICE_DEEP, 0.55)
        p.put(sm(0.30, 0.0, v), SNOW, 0.80)
        p.mul(1 + 0.09 * np.sin(v * 26 + 3 * noise(P, 9) + seed))
        p.put(sm(-0.55, -1.0, N[..., 1]) * sm(0.45, 0.0, np.abs(N[..., 0] + 0.35)), 0xffffff, 0.85)
        return p.put(sm(0.70, 1.0, v), ICE_LIGHT, 0.7).c

    add(name, fn, n, len(path) - 1, size, paint, weights, ao=ao)


def coal(name, centre, out, radii, weights, seed=0, spark=0.0, up=(0, 0, 1), size=(34, 26), n=6):
    """A lump of coal pressed in at `centre`, facing `out`; `spark`: how strongly something blue burns inside it."""
    c, d = np.array(centre, float), np.array(out, float)
    d = d / np.linalg.norm(d)
    a, b, h = radii
    fn = shard([c - d * h * 0.7, c + d * h * 0.35, c + d * h * 0.85, c + d * h], [(a * 0.9, b * 0.9), (a, b), (a * 0.62, b * 0.62), (0.000001, 0.000001)], up, n, seed, 0.14)

    def paint(u, v, P, N):
        p = Paint(u.shape, COAL)
        p.mul(0.75 + 0.8 * np.clip(N @ np.array([-0.35, -0.35, 0.87]), 0, 1) + 0.18 * noise(P, 90))
        edge = np.abs((u * n + 0.5) % 1 - 0.5)
        p.put(sm(0.10, 0.03, edge) * sm(0.2, 0.5, v), 0x6d7488, 0.65)
        p.put(sm(0.9, 1.2, noise(P, 120)), 0x9aa3b8, 0.6)
        p.put(sm(0.30, 0.22, v), SNOW_SHADE, 0.7)
        if spark:
            q = P - c
            r = np.sqrt(((q - (q @ d)[..., None] * d) ** 2).sum(-1)) / min(a, b)
            p.put(sm(0.95, 0.25, r) * spark, 0x1f6fd0, 0.85)
            p.put(sm(0.52, 0.22, r) * spark, 0x7fe4ff)
            p.put(sm(0.26, 0.12, r) * spark, 0xf4ffff)
        return p.c

    add(name, fn, n, 3, size, paint, weights, ao=0.25, bump=0.0 if spark else 0.5)


def on(fn, t, z, lo=0.0, hi=1.0, off=0.0):
    """The point (and outward direction) of a ball's surface at heading `t` and height `z`."""
    u = np.array([0.5 + t / (2 * PI)])
    for _ in range(40):
        mid = (lo + hi) / 2
        if fn(u, np.array([mid]), False)[0, 2] < z:
            lo = mid
        else:
            hi = mid
    e = 0.01
    P = fn(u, np.array([lo]), False).reshape(3)
    n = np.cross((fn(u + e, np.array([lo]), False) - fn(u - e, np.array([lo]), False)).reshape(3), (fn(u, np.array([lo + e]), False) - fn(u, np.array([lo - e]), False)).reshape(3))
    n = n / np.linalg.norm(n)
    n = n if n @ np.array([math.sin(t), -math.cos(t), 0]) > 0 else -n
    return P + n * off, n


for i, (t, z, r, fn, w) in enumerate([(0.12, 1.300, 0.026, CHEST, SPINE_W), (0.17, 1.175, 0.029, CHEST, SPINE_W), (0.10, 0.965, 0.032, BELLY, belly_weights),
                                      (0.15, 0.825, 0.035, BELLY, belly_weights), (0.11, 0.675, 0.031, BELLY, belly_weights)]):
    P, n = on(fn, t, z)
    coal(f'button{i}', P, n, (r, r * 0.92, 0.022), (lambda q, w=w, z=z: w(Vector((0.02, -0.2, z)))), seed=20 + i, size=(38, 26))

# ================================================================ the head
HEAD = [(1.545, 0.090, 0.085, 0.080), (1.580, 0.142, 0.132, 0.126), (1.625, 0.170, 0.156, 0.150), (1.680, 0.180, 0.162, 0.162), (1.730, 0.172, 0.154, 0.158),
        (1.770, 0.140, 0.126, 0.132), (1.792, 0.085, 0.078, 0.082), (1.802, 0.0005, 0.0005, 0.0005)]
HZ0, HZ1 = 1.545, 1.802
HEAD_US = [0, 0.09, 0.18, 0.26, 0.32, 0.365, 0.405, 0.44, 0.47, 0.50, 0.53, 0.56, 0.595, 0.635, 0.68, 0.74, 0.82, 0.91, 1.0]
HEAD_VS = (np.array([1.545, 1.575, 1.603, 1.625, 1.645, 1.665, 1.685, 1.703, 1.722, 1.742, 1.765, 1.785, 1.802]) - HZ0) / (HZ1 - HZ0)
EYE = (0.066, 1.694)


def face(ax, z, front, fine):
    d = -0.026 * gauss(np.hypot((ax - EYE[0]) / 1.25, z - EYE[1] + 0.002), 0.028)  # sockets
    d = d + 0.012 * gauss(z - 1.735, 0.016) * sm(0.15, 0.08, ax)  # brow
    d = d + 0.016 * gauss(np.hypot((ax - 0.088) / 1.2, z - 1.652), 0.026)  # cheeks
    d = d + 0.010 * gauss(np.hypot(ax, (z - 1.690) / 1.5), 0.030)  # the bed of the nose
    d = d - 0.016 * gauss(z - 1.628 + 1.6 * ax ** 2, 0.011) * sm(0.092, 0.070, ax)  # mouth
    return d + 0.010 * gauss(np.hypot(ax / 1.6, z - 1.600), 0.020)  # chin


def face_turn(u):
    t = turn(u)
    return t - 0.45 * np.sin(t)


_skull = skull(HEAD, face, HZ0, HZ1, angle=face_turn)


def head(u, v, fine):
    P = _skull(u, v, fine)
    P[..., 0] += 0.006 + 0.03 * (P[..., 2] - 1.67) + 0.007 * noise(P, 5)
    if fine:
        c = P - np.array([0, 0, 1.67])
        P = P + c / np.linalg.norm(c, axis=-1, keepdims=True) * (0.7 * crust(P))[..., None]
    return P


def at_head(x, z, off=0.0):
    """The point of the face (y in front) at x and z."""
    v = np.array([(z - HZ0) / (HZ1 - HZ0)])
    lo, hi = 0.2, 0.8
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if head(np.array([mid]), v, False)[0, 0] < x else (lo, mid)
    P = head(np.array([lo]), v, False).reshape(3)
    d = P - np.array([0, 0, P[2]])
    return P + d / np.linalg.norm(d) * off


def paint_head(u, v, P, N):
    x, z = P[..., 0] - 0.006, P[..., 2]
    ax, front = np.abs(x), sm(-0.03, -0.09, P[..., 1])
    p = paint_snow(P, N, 0.0, shade=0.8)
    socket = np.hypot((ax - EYE[0]) / 1.35, z - EYE[1] + 0.002)
    p.put(front * sm(0.044, 0.016, socket), SNOW_DEEP, 0.85)
    p.put(front * sm(0.030, 0.014, socket), 0x23264c, 0.75)
    p.put(front * gauss(z - 1.628 + 1.6 * ax ** 2, 0.012) * sm(0.10, 0.07, ax), 0x23264c, 0.80)
    p.put(front * sm(0.045, 0.018, np.hypot(x, z - 1.683)), SNOW_SHADE, 0.55)
    # Soot wept from the eyes.
    p.put(front * gauss(ax - 0.070 - 0.012 * np.sin(z * 90), 0.006) * sm(1.690, 1.675, z) * sm(1.625, 1.665, z), 0x3a3d5c, 0.55)
    return p.put(sm(1.70, 1.76, z), ICE, 0.35).c  # a glaze of ice under the crown


add('head', head, HEAD_US, HEAD_VS, (380, 260), paint_head, HEAD_W, ao=0.35, bump=0.8)

# ---- brows: heavy ledges of packed snow, low over the nose


def brow(side):
    k = 1.0 if side > 0 else 1.12
    rows = [(0.012, 1.704, -0.004, 0.010, 0.012), (0.034, 1.712, 0.006, 0.020, 0.020 * k), (0.070, 1.727, 0.008, 0.022, 0.021 * k), (0.110, 1.741, 0.002, 0.018, 0.017), (0.146, 1.744, -0.006, 0.005, 0.006)]
    path = [at_head(side * x + 0.006, z, off) for x, z, off, _, _ in rows]
    f = tube(path, [(a, b) for *_, a, b in rows], (0, 0, 1), sup=2.4)

    def fn(u, v, fine):
        P = f(u, v, fine)
        if fine:
            c = P - f(u + 0.5, v, False)
            P = P + c / np.maximum(np.linalg.norm(c, axis=-1, keepdims=True), 1e-6) * (0.55 * crust(P + side))[..., None]
        return P

    add(f'brow{side}', fn, 8, 5, (60, 74), lambda u, v, P, N: paint_snow(P, N, 0.0).put(sm(-0.1, -0.7, N[..., 2]), SNOW_DEEP, 0.6).c, HEAD_W, ao=0.3)


brow(1)
brow(-1)

for side in (1, -1):
    P = at_head(side * EYE[0] + 0.006, EYE[1], 0.0)
    coal(f'eye{side}', P, (side * 0.34, -1, 0.02), (0.027 if side > 0 else 0.024, 0.020, 0.018), HEAD_W, seed=3 + side, spark=1.0, up=(side * -0.3, 0, 1), size=(64, 48), n=7)

# ---- the mouth: a crooked row of coals
for i, (x, z, r) in enumerate([(-0.078, 1.614, 0.0105), (-0.053, 1.625, 0.013), (-0.026, 1.630, 0.0125), (0.003, 1.627, 0.0145), (0.031, 1.631, 0.012), (0.057, 1.626, 0.0135), (0.083, 1.635, 0.010)]):
    P = at_head(x + 0.006, z, 0.006)
    coal(f'tooth{i}', P, (P[0] * 0.8, P[1], 0.1), (r, r * 1.05, 0.012), HEAD_W, seed=40 + i, size=(22, 18), n=5)

# ---- the nose: a crooked, shrivelled carrot
NOSE = tube([(0.006, -0.130, 1.684), (0.012, -0.175, 1.692), (0.004, -0.218, 1.690), (-0.010, -0.262, 1.672), (0.000, -0.300, 1.650), (0.022, -0.335, 1.632)],
            [(0.0300, 0.0290), (0.0275, 0.0265), (0.0225, 0.0215), (0.0165, 0.0155), (0.0095, 0.0090), (0.0010, 0.0010)], (0, 0, 1))


def nose_ring(u, v):
    s = v * 11 + 0.5 * np.sin(u * 2 * PI + v * 17) + 0.6 * noise2(u * 3, v * 9, 4)
    return gauss((s % 1) - 0.5, 0.13) * sm(-0.4, 0.3, noise2(u * 4, np.floor(s) * 3.1, 8))


def nose(u, v, fine):
    P = NOSE(u, v, fine)
    if fine:
        c = NOSE(u + 0.5, v, False)
        P = P + (c - P) * (0.055 * nose_ring(u, v))[..., None]
    return P


def paint_nose(u, v, P, N):
    p = Paint(u.shape, CARROT)
    p.put(sm(0.0, 0.9, N[..., 2]), 0xee9340, 0.60).put(sm(-0.1, -0.9, N[..., 2]), 0x7c2f1c, 0.75)
    p.put(nose_ring(u, v), 0x5b2414, 0.80)
    p.mul(1 + 0.08 * noise(P * np.array([1, 0.2, 1]), 160))
    p.put(sm(0.72, 1.0, v), 0x43201a, 0.75)
    return p.put(sm(0.12, 0.0, v + 0.04 * noise(P, 60)), SNOW_LIGHT, 0.8).c


add('nose', nose, 9, [0, 0.12, 0.26, 0.40, 0.53, 0.66, 0.82, 1.0], (76, 90), paint_nose, HEAD_W, ao=0.3)

# ---- the beard: icicles from the chin and cheeks, out over the scarf
for i, (x, z, dx, out, n, r) in enumerate([  # where it hangs from, how far it swings aside and out in front, its length and thickness
        (0.004, 1.600, 0.012, 0.185, 0.330, 0.030), (-0.040, 1.602, -0.012, 0.180, 0.270, 0.027), (0.050, 1.604, 0.020, 0.180, 0.245, 0.028),
        (-0.082, 1.604, -0.030, 0.165, 0.205, 0.026), (0.092, 1.608, 0.034, 0.165, 0.225, 0.026), (-0.120, 1.622, -0.040, 0.140, 0.170, 0.023), (0.128, 1.624, 0.042, 0.140, 0.150, 0.023),
        (0.026, 1.592, 0.004, 0.155, 0.200, 0.020), (-0.020, 1.592, -0.006, 0.155, 0.180, 0.020), (-0.152, 1.648, -0.030, 0.090, 0.115, 0.018), (0.162, 1.650, 0.030, 0.090, 0.125, 0.018)]):
    a = at_head(x + 0.006, z, -0.012)
    o = np.array([a[0] * 0.5, -1.0, 0]) / math.hypot(a[0] * 0.5, 1.0)
    at = lambda k, f: a + np.array([dx * k, 0, -n * k]) + o * out * f
    icicle(f'icicle{i}', [at(-0.04, 0.0), at(0.18, 0.62), at(0.52, 0.95), at(1.0, 1.0)], [(r * 0.9, r * 0.8), (r, r * 0.9), (r * 0.62, r * 0.6), (0.001, 0.001)], n=5, size=(30, 84 if n > 0.2 else 56), seed=i)

# ================================================================ the crown: a ring of ice and its shards, wide, never high
CX, CZ = 0.012, 1.742


def crown_ring(t, r, z):
    """A point at radius offset `r` from the head's wall, the ring tipped back a little."""
    return ring(t, 0.170 + r, 0.158 + r, 0.002, z - 0.018 * (0.5 - 0.5 * np.cos(t)) + 0.006 * np.sin(t)) + np.array([CX, 0, 0])


def band(u, v, fine):
    t = turn(u)
    off = np.interp(v, [0, 0.25, 0.7, 1.0], [-0.012, 0.020, 0.028, -0.010])
    z = np.interp(v, [0, 0.25, 0.7, 1.0], [CZ - 0.012, CZ - 0.008, CZ + 0.026, CZ + 0.034])
    k = np.abs(((t / (2 * PI) * 17) % 1) - 0.5)
    return crown_ring(t, off + 0.010 * k, z + 0.012 * k * (v - 0.4))


add('crown', band, 17, [0, 0.25, 0.7, 1.0], (240, 34), ice(17, 0.3, 2.0), HEAD_W, ao=0.35)
# Heading in degrees (0 in front, 90 on his left), length, how steeply it rises (degrees), half width.
for i, (deg, n, rise, r) in enumerate([(-4, 0.105, 56, 0.052), (25, 0.085, 44, 0.038), (50, 0.175, 30, 0.056), (74, 0.095, 26, 0.040), (98, 0.235, 24, 0.060), (128, 0.120, 26, 0.044), (156, 0.190, 26, 0.056),
                                       (-172, 0.115, 34, 0.044), (-144, 0.220, 24, 0.060), (-116, 0.110, 24, 0.042), (-88, 0.205, 27, 0.060), (-60, 0.115, 26, 0.042), (-34, 0.140, 36, 0.050)]):
    t, e = math.radians(deg), math.radians(rise)
    foot = np.reshape(crown_ring(np.array(t), 0.006, CZ + 0.004), 3)
    d = np.array([math.sin(t) * math.cos(e), -math.cos(t) * math.cos(e), math.sin(e)])
    side = np.array([math.cos(t), math.sin(t), 0])
    over = min(0.0, 1.834 - (foot + d * n)[2])
    bend = side * 0.10 * n * (1 if i % 2 else -1) + np.array([0, 0, over])
    add(f'shard{i}', shard([foot - d * 0.02, foot + d * n * 0.40 + bend * 0.2, foot + d * n + bend], [(r, r * 0.50), (r * 0.74, r * 0.42), (0.000001, 0.000001)], (0, 0, 1), 5, 60 + i, 0.20), 5, 2, (40, 44),
        ice(5, 0.40, i * 1.7), HEAD_W, ao=0.3)

# ================================================================ the cloak (Team colour): torn, open in front over the snow
CLOAK = profile([  # z: half width, half depth, y of the middle
    (0.20, 0.290, 0.570, 0.080), (0.45, 0.335, 0.470, 0.045), (0.72, 0.402, 0.385, 0.012), (0.90, 0.372, 0.345, 0.006), (1.06, 0.222, 0.262, 0.004), (1.22, 0.300, 0.268, 0.004), (1.38, 0.288, 0.252, 0.004), (1.55, 0.150, 0.135, 0.012)])
CLOAK_Z = np.array([1.550, 1.440, 1.330, 1.210, 1.080, 0.920, 0.740, 0.530, 0.240])
CLOAK_V = np.linspace(0, 1, len(CLOAK_Z))
HOLE = np.array([0.08, 0.06, 0.03, 0.01, 0.0, 0.0, 0.0, 0.0, 0.0])  # how far the armhole cuts each row down
GAP = profile([(0.20, 1.78), (0.45, 1.92), (0.75, 2.06), (0.95, 2.08), (1.08, 2.12), (1.30, 2.06), (1.55, 1.45)])  # its edges stay behind the balls, which bulge out past them
CLOAK_US = 22
RAGS = np.array([0.24, 0.05, 0.09, 0.0, 0.13, 0.06, 0.0, 0.27, 0.08, 0.05, 0.0, 0.02, 0.15, 0.20, 0.02, 0.05, 0.29, 0.10, 0.03, 0.0, 0.10, 0.03, 0.18])
_cz = PchipInterpolator(CLOAK_V, CLOAK_Z)
_hole = PchipInterpolator(CLOAK_V, HOLE)


def cloak_fold(u, z):
    return 0.5 + 0.5 * np.cos(u * 2 * PI * 8.5 + 0.8 * np.sin(z * 4))


def cloak_at(u, v):
    """(heading, height) of the cloak at u, v."""
    z = _cz(v)
    gap = GAP(z)[0]
    t = gap + u * (2 * PI - 2 * gap)
    z = z - _hole(v) * np.abs(np.sin(t)) ** 5 * (np.cos(t) < 0.75)
    return t, z + sm(0.60, 0.24, z) * np.interp(u, np.linspace(0, 1, CLOAK_US + 1), RAGS)


def cloak(u, v, fine):
    t, z = cloak_at(u, v)
    rx, ry, y0 = CLOAK(z)
    skirt = sm(1.12, 0.45, z)
    d = 0.052 * (cloak_fold(u, z) - 0.35) * skirt
    if fine:
        d = d + 0.007 * (0.3 + skirt) * noise2(u * 26, z * 2.2, 5) + 0.0035 * noise2(u * 80 + z * 5, z * 7, 7)
        d = d + 0.006 * sm(1.0, 1.35, z) * np.cos(u * 90 + 6 * np.sin(z * 9))
    return ring(t, rx + d, ry + d, y0, z)


def paint_cloak(u, v, P, N):
    t, z = cloak_at(u, v)
    rx, ry, _ = CLOAK(z)
    p = Paint(u.shape, 0xcacaca)
    edge = np.minimum(u, 1 - u) * (2 * PI - 2 * GAP(z)[0]) * 0.5 * (rx + ry)
    zh = _cz(v)
    side_band = (edge > 0.010) & (edge < 0.070) & (z < 1.45)
    hem = (zh > 0.515) & (zh < 0.605) & (edge > 0.070)
    rim = (side_band & ((edge < 0.016) | (edge > 0.064))) | (hem & ((zh < 0.524) | (zh > 0.596)))
    p.put(side_band | hem, 0x5a5a5a)
    p.put(side_band & runes(zh / 0.062, (edge - 0.016) / 0.048, 2), TEAM_LIGHT, 0.95)
    p.put(hem & runes(u * 28, (zh - 0.524) / 0.072, 5), TEAM_LIGHT, 0.95)
    p.put(rim, 0xe8e8e8, 0.9)
    cloth(p, P, 0.08)
    p.mul(1 - 0.38 * sm(1.10, 0.55, z) * sm(0.55, 0.0, cloak_fold(u, z)))
    p.mul(1 + 0.14 * sm(1.10, 0.60, z) * sm(0.65, 1.0, cloak_fold(u, z)))
    # Holes worn and cut through it, mended with big stitches; frost and mud up from the hem.
    p.put(sm(0.6, 1.3, noise(P, 14) + 0.6 * noise(P, 50)), 0x6c6c6c, 0.40)
    sx, sz = P[..., 0] + 0.10, P[..., 2] - 1.31  # where the sword went in
    slit = np.abs(sx * 0.7 + sz * 0.7) / 0.020 + np.abs(sx * 0.7 - sz * 0.7) / 0.095
    p.put((P[..., 1] > 0) * sm(1.35, 1.0, slit), 0xf0f0f0, 0.7).put((P[..., 1] > 0) * sm(1.0, 0.8, slit), 0x101010)
    for a, h, n in ((0.36, 0.98, 0.10), (0.70, 1.02, 0.08), (0.62, 0.72, 0.09)):
        q = (u - a) * 1.9 + 0.35 * (z - h)
        p.put((np.abs(z - h) < n) & (np.abs(q) < 0.0035), 0x202020, 0.8)
        p.put((np.abs(z - h) < n * 0.95) & (np.abs(q) < 0.016) & (((z - h) / 0.024) % 1 < 0.28), 0xf0f0f0, 0.8)
    frost = sm(0.55, 1.0, noise(P, 20) + 0.7 * noise(P, 60) + 0.8 * sm(1.25, 1.5, z) + 0.3 * sm(0.6, 0.3, z))
    p.put(frost, 0xf6f6f6, 0.32)
    dirty = sm(0.60, 0.22, z + 0.12 * noise2(u * 14, z * 5, 2) + 0.07 * noise2(u * 70, z * 16, 8))
    return p.put(dirty, 0x4c463f, 0.62).c


def cloak_weights(p):
    if p.z > 1.0:
        return bc.trunk_weights(p)
    behind = bc.smooth(-0.05, 0.22, p.y)  # there it lies on the big ball, and goes with it rather than with the legs
    return bc.drape_weights(p, top=0.95, bottom=0.40, shins=0.35 - 0.10 * behind, amount=0.62 - 0.36 * behind)


add('cloak', cloak, CLOAK_US, CLOAK_V, (560, 330), paint_cloak, cloak_weights, closed=False, team=True, axis=lambda P: P * np.array([0, 0, 1]))

# ================================================================ the scarf (Team colour): two great wraps, a knot and four ends


def knit(p, a, b, P):
    """Thick knitting: `a` counts the stitches along, `b` the ribs across. Drawn as rows of small Vs, with every third rib sunk."""
    x = (b % 1) - 0.5
    y = (a + np.abs(x) * 1.1) % 1
    p.mul(0.80 + 0.28 * sm(0.50, 0.20, np.abs(x)) - 0.20 * sm(0.22, 0.05, np.minimum(y, 1 - y)))
    p.mul(1 - 0.16 * (np.floor(b) % 3 == 0))
    return p.mul(1 + 0.10 * noise(P, 10) + 0.05 * noise(P, 120))


def scarf_wear(p, P, N):
    p.put(sm(-0.25, -0.95, N[..., 2]), 0x5a5a5a, 0.45)
    p.put(sm(0.70, 1.15, noise(P, 13) + 0.4 * noise(P, 55)), 0x6e6e6e, 0.45)
    return p.put(sm(0.35, 0.95, N[..., 2]) * sm(0.1, 0.8, noise(P, 28) + 0.5 * noise(P, 90)), 0xffffff, 0.50)


def wrap(name, r0, z0, a, b, tilt, seed, cols=28, rows=7):
    """One loop round the neck: `r0` the radius of its middle line, `a` and `b` its half thickness outward and up; `tilt` (x, y) tips it."""
    def fn(u, v, fine):
        t = turn(u)
        g = (v * 0.80 - 0.40) * 2 * PI  # its hidden inner side is left out
        fat = 1 + 0.16 * np.cos(2 * t + seed) + 0.08 * np.cos(5 * t + 2 * seed) * sm(0.8, 0.3, np.abs(np.sin(t)))
        crease = 0.10 * np.cos(3 * g + 2 * np.sin(t + seed)) * sm(0.65, 0.25, np.abs(np.sin(t))) + (0.10 * np.cos(5 * g + 3 * np.sin(2 * t + seed) + seed) + 0.05 * noise2(np.sin(t) * 6, np.cos(t) * 6 + g, seed) if fine else 0)
        ra, rb = a * fat * (1 + crease), b * fat * (1 + crease) * (1 + 0.16 * np.sin(t) ** 2)
        r = r0 + ra * np.cos(g)
        z = z0 + tilt[0] * np.sin(t) - tilt[1] * np.cos(t) + rb * np.sin(g)
        return ring(t, r * (1.24 if rows > 7 else 1.08), r, 0.004, z)  # the low one is wide enough for the shoulders to sit in

    def paint(u, v, P, N):
        p = knit(Paint(u.shape, 0xe6e6e6), u * 92, v * 17 + 0.8 * np.sin(turn(u) + seed), P)
        g = (v * 0.80 - 0.40) * 2 * PI
        p.mul(1 - 0.30 * sm(0.3, -1.0, np.cos(3 * g + 2 * np.sin(turn(u) + seed))))
        return scarf_wear(p, P, N).c

    add(name, fn, cols, rows, (440, 84), paint, SPINE_W, team=True, ao=0.8, axis=lambda P: P.mean(0, keepdims=True))


wrap('scarf_low', 0.176, 1.456, 0.092, 0.068, (0.016, 0.018), 1.0, 34, 9)
wrap('scarf_high', 0.146, 1.540, 0.074, 0.052, (-0.016, 0.036), 3.3)


def end(name, path, halves, face_to, weights, ragged, size=(110, 220), thick=0.013, segs=7, seed=0.0):
    """A hanging end of the scarf along `path`, `halves` its half widths, its flat side toward `face_to`, `ragged` its torn end (m, across)."""
    n = len(path)
    f = tube(path, [(h, thick * (0.6 if i == n - 1 else 1.0)) for i, h in enumerate(halves)], face_to, sup=2.0)
    long = sum(np.linalg.norm(np.subtract(path[i + 1], path[i])) for i in range(n - 1))

    def fn(u, v, fine):
        across = np.cos(u * 2 * PI)
        rag = np.interp(across, np.linspace(-1, 1, len(ragged)), ragged) / long
        vv = np.clip(v - rag * sm(0.62, 1.0, v), 0, 1)
        P = f(u, vv, fine)
        e = 0.01
        n = np.cross(f(u, np.clip(vv + e, 0, 1), False) - f(u, np.clip(vv - e, 0, 1), False), f(np.zeros_like(u), vv, False) - f(np.zeros_like(u) + 0.5, vv, False))
        n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
        d = 0.014 * np.cos(across * 4.2 + v * 5 + seed) * sm(0.0, 0.3, v)
        if fine:
            d = d + np.sign(np.sin(u * 2 * PI)) * 0.0025 * np.cos(across * 11 + 2 * np.sin(v * 7 + seed))
        return P + n * np.asarray(d)[..., None]

    def paint(u, v, P, N):
        across = np.cos(u * 2 * PI)
        p = knit(Paint(u.shape, 0xe6e6e6), v * long / 0.016, across * 5 * halves[-1] / 0.09 + 0.5, P)
        for lo, hi in ((0.62, 0.74),):
            inside = (v > lo) & (v < hi)
            q = Paint(u.shape, 0x5a5a5a).put(runes(across * 2.0 + 0.5, (v - lo) / (hi - lo), 1 + int(seed)), TEAM_LIGHT, 0.95)
            p.put(inside, q.c)
            p.put((np.abs(v - lo) < 0.009) | (np.abs(v - hi) < 0.009), 0xffffff, 0.8)
        # The torn end, all loose threads.
        p.put(sm(0.80, 0.90, v) * sm(0.2, -0.4, np.cos(across * 40 + 2 * np.sin(v * 9))), 0x3c3c3c, 0.65)
        p.mul(1 - 0.28 * sm(0.4, 1.0, np.cos(across * 4.2 + v * 5 + seed + PI)))
        p = scarf_wear(p, P, N * np.array([1, 1, 0.4]))
        return p.put(sm(0.55, 0.30, P[..., 2] + 0.05 * noise(P, 30)), 0x4c463f, 0.45).c

    add(name, fn, 10, segs, size, paint, weights, team=True)


def front_weights(p):
    """Over the chest, then down the belly it lies on."""
    return belly_weights(p) if p.z < 1.0 else bc.trunk_weights(p)


end('end_front', [(-0.122, -0.190, 1.440), (-0.128, -0.250, 1.350), (-0.108, -0.262, 1.200), (-0.104, -0.290, 1.030), (-0.140, -0.366, 0.850), (-0.155, -0.382, 0.660), (-0.170, -0.366, 0.460)],
    [0.050, 0.070, 0.076, 0.082, 0.104, 0.114, 0.122], (-0.15, 1, 0), front_weights, [0.10, 0.0, 0.13, 0.03, 0.0, 0.16], (120, 260), 0.014, 9, 0.6)
end('end_short', [(-0.085, -0.200, 1.440), (-0.055, -0.256, 1.350), (-0.035, -0.258, 1.235), (-0.026, -0.262, 1.110)],
    [0.036, 0.050, 0.058, 0.066], (0.1, 1, 0.05), bc.trunk_weights, [0.0, 0.07, 0.01, 0.09], (84, 120), 0.012, 5, 2.4)
end('end_back', [(0.060, 0.190, 1.500), (0.100, 0.300, 1.480), (0.165, 0.400, 1.380), (0.225, 0.500, 1.250), (0.290, 0.640, 1.190), (0.350, 0.780, 1.120)],
    [0.044, 0.066, 0.080, 0.088, 0.096, 0.104], (-0.2, 0.5, 1), SPINE_W, [0.12, 0.0, 0.15, 0.03, 0.10, 0.0], (120, 230), 0.013, 8, 1.7)
end('end_back2', [(0.000, 0.190, 1.490), (0.020, 0.290, 1.430), (0.055, 0.370, 1.290), (0.070, 0.440, 1.120), (0.100, 0.550, 0.980)],
    [0.040, 0.060, 0.072, 0.080, 0.088], (0, 0.8, 0.6), SPINE_W, [0.0, 0.11, 0.02, 0.14, 0.0], (100, 190), 0.012, 6, 3.9)

KNOT = tube([(-0.112, -0.130, 1.530), (-0.128, -0.206, 1.522), (-0.128, -0.250, 1.462), (-0.118, -0.216, 1.392), (-0.105, -0.130, 1.395)], [(0.046, 0.020), (0.060, 0.026), (0.056, 0.026), (0.050, 0.022), (0.040, 0.016)], (1, 0.0, 0.0), ridges=0.10, n_ridges=4, seed=2.0)
add('scarf_knot', lambda u, v, fine: KNOT(u, v, fine), 8, 6, (80, 80), lambda u, v, P, N: scarf_wear(knit(Paint(u.shape, 0xeeeeee), v * 16, u * 14, P), P, N).c, SPINE_W, team=True)

# ================================================================ legs and feet: stumps of trodden snow


def leg(u, v, fine):
    z = 0.700 - v * 0.660
    rx, ry = np.interp(v, [0, 0.12, 0.45, 0.75, 1.0], [0.072, 0.092, 0.102, 0.116, 0.092]), np.interp(v, [0, 0.12, 0.45, 0.75, 1.0], [0.072, 0.092, 0.104, 0.118, 0.092])
    a = u * 2 * PI
    P = xyz(0.106 + rx * np.cos(a), 0.004 + ry * np.sin(a), z)
    k = 1 + 0.05 * noise(P, 7)
    P[..., 0], P[..., 1] = 0.106 + (P[..., 0] - 0.106) * k, 0.004 + (P[..., 1] - 0.004) * k
    if fine:
        P = P + np.stack([np.cos(a), np.sin(a), 0 * a], -1) * crust(P, 1.1)[..., None]
    return P


def paint_leg(u, v, P, N):
    p = paint_snow(P, N * np.array([1, 1, 0.8]), 0.50)
    return p.put(sm(0.42, 0.62, P[..., 2]), SNOW_SHADE, 0.40).c  # in the shadow of the belly


add('leg', leg, 10, [0, 0.12, 0.35, 0.55, 0.78, 1.0], (170, 180), paint_leg, bc.leg_weights, mirror=True)
FOOT = profile([(0, 0.004, 0.050, 0.045), (0.07, 0.074, 0.112, 0), (0.30, 0.100, 0.150, 0), (0.55, 0.108, 0.120, 0), (0.80, 0.098, 0.094, 0), (0.95, 0.062, 0.070, 0), (1.0, 0.003, 0.036, 0.030)])  # half width, top, bottom


def foot(u, v, fine):
    w, top, bottom = FOOT(v)
    a = u * 2 * PI
    s = np.sin(a)
    q = np.sign(s) * np.abs(s) ** np.where(s < 0, 0.45, 0.9)
    P = xyz(0.112 + 0.012 * v + w * np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.8, 0.122 - v * 0.345, (top + bottom) / 2 + (top - bottom) / 2 * q)
    if fine:
        P[..., 2] += crust(P, 1.2) * (s > 0)
    return P


add('foot', foot, 10, [0, 0.07, 0.35, 0.65, 0.9, 1.0], (130, 110), paint_leg, bc.foot_weights, mirror=True)

# ================================================================ arms: packed snow, then a gnarled black branch
ARM = profile([(0.06, 0.000001, 0.000001), (0.078, 0.040, 0.041), (0.105, 0.070, 0.072), (0.145, 0.092, 0.094), (0.20, 0.102, 0.102), (0.32, 0.092, 0.090), (0.42, 0.080, 0.078), (0.475, 0.074, 0.072), (0.500, 0.030, 0.030)])


def bark_relief(u, v, n=7):
    return np.cos(u * 2 * PI * n + 1.8 * np.sin(v * 7) + 1.5 * noise2(u * 3, v * 5, 2))


def paint_bark(u, v, P, N, n=7):
    ridge = bark_relief(u, v, n)
    p = Paint(u.shape, BARK)
    p.put(sm(0.0, -0.8, ridge), BARK_DARK, 0.85)
    p.put(sm(0.45, 1.0, ridge) * sm(-0.6, 0.5, noise(P, 60)), BARK_LIGHT, 0.65)
    p.mul(1 + 0.14 * noise(P, 40))
    # Rime in the cracks and along the top.
    p.put(sm(0.55, 1.05, noise(P, 34) + 0.45 * N[..., 2]), 0xc4dbe6, 0.70)
    return p


def arm_snow(u, v, fine):
    x = 0.06 + v * 0.44
    a, b = ARM(x)
    g = u * 2 * PI
    P = xyz(x + 0.022 * np.cos(3 * g + 1) * sm(0.36, 0.48, x), a * np.cos(g), 1.518 + b * np.sin(g))
    k = (1 + 0.09 * noise(P, 7) * sm(0.16, 0.28, x))[..., None]
    c = np.stack([P[..., 0], 0 * g, 0 * g + 1.518], -1)
    P = c + (P - c) * k
    if fine:
        P = P + np.stack([0 * g, np.cos(g), np.sin(g)], -1) * crust(P)[..., None]
    return P


def shoulder_weights(p):
    """No chest in it: the round shoulder turns in its place."""
    fore = bc.smooth(0.44, 0.56, p.x)
    return {'upperArm_L': 1 - fore, 'forearm_L': fore}


def paint_arm(u, v, P, N):
    # In play the arm hangs, so what faces the hand faces down.
    L = np.stack([N[..., 0], N[..., 1], np.clip(0.5 * N[..., 2] - 0.7 * N[..., 0] + 0.25, -1, 1)], -1)
    p = paint_snow(P, L, 0.0)
    return p.put(sm(0.42, 0.49, P[..., 0] + 0.02 * noise(P, 30)), SNOW_DEEP, 0.7).c


add('arm_snow', arm_snow, 11, (np.array([0.06, 0.078, 0.105, 0.145, 0.20, 0.32, 0.42, 0.475, 0.50]) - 0.06) / 0.44, (190, 170), paint_arm, shoulder_weights, mirror=True, ao=0.6)

BRANCH = tube([(0.400, 0.004, 1.516), (0.480, 0.010, 1.512), (0.560, -0.006, 1.528), (0.650, 0.008, 1.518), (0.730, -0.002, 1.528), (0.790, 0.0, 1.530)],
              [(0.040, 0.040), (0.044, 0.042), (0.034, 0.034), (0.040, 0.038), (0.030, 0.030), (0.034, 0.030)], (0, 0, 1), ridges=0.10, n_ridges=3, seed=1.0)


def branch(u, v, fine):
    P = BRANCH(u, v, False)
    if fine:
        c = P - BRANCH(u + 0.5, v, False)
        P = P + c / np.maximum(np.linalg.norm(c, axis=-1, keepdims=True), 1e-6) * (0.0035 * bark_relief(u, v))[..., None]
    return P


def fore_weights(p):
    return wrist_weights(p) if p.x > 0.62 else shoulder_weights(p)


add('branch', branch, 7, 7, (90, 170), lambda u, v, P, N: paint_bark(u, v, P, N).c, fore_weights, mirror=True)


def clump(u, v, fine):
    """Snow frozen on the forearm in a ring."""
    x = 0.580 + v * 0.115
    g = u * 2 * PI
    r = np.interp(v, [0, 0.12, 0.45, 0.85, 1.0], [0.030, 0.056, 0.066, 0.052, 0.028]) * (1 + 0.10 * np.cos(2 * g + 1))
    P = xyz(x + 0.014 * np.cos(2 * g) , r * np.cos(g), 1.522 + r * np.sin(g))
    return P + np.stack([0 * g, np.cos(g), np.sin(g)], -1) * crust(P)[..., None] if fine else P


add('clump', clump, 8, [0, 0.12, 0.45, 0.85, 1.0], (100, 60), paint_arm, bc.rigid('forearm_L'), mirror=True)


def twig(name, path, r, weights, mirror=False, size=(16, 40)):
    n = len(path)
    add(name, tube(path, [(r * (1 - 0.55 * i / (n - 1)) if i < n - 1 else 0.001,) * 2 for i in range(n)], (0.1, 0.2, 1)), 4, n - 1, size, lambda u, v, P, N: paint_bark(u, v, P, N, 2).c, weights, mirror=mirror, ao=0.6)


twig('twig_a', [(0.535, 0.010, 1.530), (0.575, 0.040, 1.580), (0.565, 0.070, 1.620), (0.600, 0.085, 1.660)], 0.014, bc.rigid('forearm_L'), True)
twig('twig_b', [(0.720, 0.010, 1.530), (0.690, 0.055, 1.545), (0.700, 0.090, 1.580)], 0.012, bc.rigid('forearm_L'), True)
P, n = on(BELLY, 0.95, 0.63)
twig('twig_c', [P - n * 0.02, P + n * 0.06 + (0, 0, 0.01), P + n * 0.10 + (0.02, 0, 0.05)], 0.010, belly_weights)
P, n = on(BELLY, -0.50, 0.545)
twig('twig_d', [P - n * 0.02, P + n * 0.05 + (-0.01, 0, -0.01), P + n * 0.11 + (-0.03, 0, 0.02)], 0.009, belly_weights)

M.hands(lambda u, v, P, N: paint_bark(u, v, P, N, 4).c, size=1.30, fingers=THREE_FINGERS, segs=5, texels=0.9)

# ================================================================ the sword that broke in his back


def broken(name, path, half, thick, ref, rag, size, frost_at):
    """A length of blade along `path`, its flat toward `ref`, snapped off at the end along the saw-tooth `rag` (m short of the end, across)."""
    n = len(path)
    t = np.linspace(0, 1, n)
    c = CubicSpline(t, np.array(path, float))
    ref = np.array(ref, float)
    long = sum(np.linalg.norm(np.subtract(path[i + 1], path[i])) for i in range(n - 1))
    at = np.linspace(0, 1, 9)

    def across(u):
        return np.interp(u, at, [1, 0.5, 0, -0.5, -1, -0.5, 0, 0.5, 1]), np.interp(u, at, [0, 0.8, 1, 0.8, 0, -0.8, -1, -0.8, 0])

    def end_at(x):
        return 1 - np.interp(x, np.linspace(-1, 1, len(rag)), rag) / long

    def fn(u, v, fine):
        x, y = across(u)
        w = np.minimum(v / 0.94, 1) * end_at(x)
        a = c(w, 1)
        a = a / np.linalg.norm(a, axis=-1, keepdims=True)
        up = ref - a * (a @ ref)[..., None]
        up = up / np.linalg.norm(up, axis=-1, keepdims=True)
        side = np.cross(up, a)
        return c(w) + side * (half * x)[..., None] + up * (thick * y * np.where(v > 0.94, (1 - v) / 0.06, 1))[..., None]

    def paint(u, v, P, N):
        x, _ = across(u)
        p = metal(Paint(u.shape, 0x596069), P, N, 1.0, 0.42)
        p.put(np.abs(x) > 0.80, 0xc6ccd2, 0.65).put(np.abs(x) < 0.17, 0x2c3036, 0.75)
        p.put(sm(0.5, 0.9, noise(P, 34) + 0.9 * sm(frost_at, 0.0, v)), 0xd3ecf4, 0.65)
        return p.put(sm(0.90, 0.935, v), 0xf2f6f8, 0.95).c  # the bright metal of the break

    add(name, fn, 8, [0, 0.35, 0.65, 0.94, 1.0], size, paint, SPINE_W, ao=0.5)


def paint_hilt(u, v, P, N):
    p = leather(Paint(u.shape, 0x4e3524), P)
    p.put(gauss(((v * 8 + u) % 1) - 0.5, 0.16), 0x1e130d, 0.8)
    return p.put(sm(0.4, 0.9, noise(P, 34) + 0.3 * N[..., 2]), 0xd3ecf4, 0.6).c


def paint_guard(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.1, 0.25)
    return p.put(sm(0.45, 0.9, noise(P, 34) + 0.4 * N[..., 2]), 0xe4f4fa, 0.75).c


# The blade, bent by the blow and snapped off short...
broken('blade', [(-0.070, 0.120, 1.270), (-0.150, 0.225, 1.420), (-0.225, 0.310, 1.540), (-0.330, 0.385, 1.640)], 0.056, 0.011, (0.45, 1.0, -0.35),
       [0.075, 0.0, 0.060, 0.020, 0.115, 0.085], (76, 130), 0.55)
for i, (p0, n) in enumerate((((-0.190, 0.262, 1.462), 0.090), ((-0.262, 0.330, 1.560), 0.120))):
    q = np.array(p0)
    icicle(f'drip{i}', [q + (0, 0, 0.012), q + (0, 0.004, -n * 0.45), q + (0, 0.006, -n)], [(0.013, 0.013), (0.009, 0.009), (0.001, 0.001)], SPINE_W, 4, (16, 30), 7 + i)
# ...and its hilt, hung from it by the frozen sword knot.
H0, H1 = np.array([-0.205, 0.330, 1.300]), np.array([-0.262, 0.345, 1.030])
H_DIR = (H1 - H0) / np.linalg.norm(H1 - H0)
H_REF = np.array([-0.35, 1.0, 0.0])
hilt_at = lambda k: H0 + (H1 - H0) * k
add('strap', tube([(-0.165, 0.250, 1.425), (-0.195, 0.315, 1.400), (-0.200, 0.330, 1.350), hilt_at(0.05)], [(0.010, 0.005)] * 4, H_REF), 4, 3, (16, 40), paint_hilt, SPINE_W)
add('pommel', tube([hilt_at(0), hilt_at(0.03), hilt_at(0.10), hilt_at(0.17)], [(0.000001, 0.000001), (0.020, 0.017), (0.031, 0.024), (0.010, 0.010)], H_REF), 7, 3, (40, 30), paint_guard, SPINE_W)
add('hilt', tube([hilt_at(0.14), hilt_at(0.32), hilt_at(0.52)], [(0.015, 0.013), (0.020, 0.017), (0.016, 0.014)], H_REF), 6, 2, (40, 50), paint_hilt, SPINE_W)
_side = np.cross(H_REF, H_DIR)
_side = _side / np.linalg.norm(_side)
G = hilt_at(0.53)
add('guard', tube([G - _side * 0.110 + H_DIR * 0.022, G - _side * 0.095 + H_DIR * 0.014, G, G + _side * 0.095 + H_DIR * 0.014, G + _side * 0.110 + H_DIR * 0.022],
                  [(0.001, 0.001), (0.019, 0.015), (0.014, 0.014), (0.019, 0.015), (0.001, 0.001)], H_REF), 6, 4, (36, 70), paint_guard, SPINE_W)
broken('stump', [hilt_at(0.54), hilt_at(0.80), hilt_at(1.10)], 0.040, 0.010, H_REF, [0.0, 0.060, 0.020, 0.075, 0.040, 0.085], (50, 60), 0.0)

result = M.finish()
