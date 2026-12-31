"""
Generates the Slickman Body: the calmest man in the room, who already knows how the fight ends. Hair slicked back, narrow rimless dark
glasses, and one immaculate black coat to the floor: a high stiff collar standing like a blade behind his head, a row of covered buttons, a
hard narrow waist, and below it an enormous flare swept to one side, with Team-coloured satin in its pleats, its lining and its collar.

    python art/build_slickman.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('slickman')
add = M.add

# ---- colours (sRGB): blacks that differ in their light, so that he is not one hole
WOOL, WOOL_DARK, WOOL_LIGHT = 0x282a31, 0x0f1014, 0x646a7a
SILK, SILK_DARK, SILK_LIGHT = 0x26282f, 0x0e0f13, 0x565b69  # the trousers
THREAD = 0x7b8191  # the tonal embroidery
SHOE, SHOE_LIGHT = 0x1a1b20, 0xb4bccb
SILVER = 0xb9bec8
HAIRS = (0x1d1a1b, 0x0a090b, 0x4d484c)
SKIN, SKIN_DARK, SKIN_LIGHT = 0xdcb6a2, 0x946555, 0xf6dccb
HEAD, SPINE = bc.rigid('head'), bc.rigid('spine')


def folds(p, P, N, dark, light, amount=0.45):
    """Soft sheen by where the cloth faces."""
    f = N[..., 2] + 0.35 * N[..., 0] - 0.15 * N[..., 1]
    return p.put(sm(0.0, -0.8, f), dark, amount).put(sm(0.25, 0.9, f), light, amount)


def wool(p, P, N):
    """The coat's black cloth: a smooth wool, worn pale where it catches."""
    folds(p, P, N, WOOL_DARK, WOOL_LIGHT, 0.40)
    p.put(sm(0.5, 1.2, noise(P, 13) + 0.4 * noise(P, 70)), WOOL_LIGHT, 0.20)
    return cloth(p, P, 0.09)


def satin(p, P, N):
    """Team-coloured satin."""
    folds(p, P, N, 0x8a8a8a, TEAM_LIGHT, 0.40)
    return cloth(p, P, 0.05, 160)


# ================================================================ the coat: one shape from the neck to the floor
COAT = profile([  # z: half width, half depth, x and y of the middle
    (0.060, 0.600, 0.530, 0.095, 0.130), (0.20, 0.515, 0.474, 0.062, 0.128), (0.40, 0.418, 0.394, 0.028, 0.102), (0.60, 0.332, 0.306, 0.010, 0.060), (0.80, 0.248, 0.210, 0.0, 0.014),
    (0.93, 0.187, 0.156, 0.0, 0.004), (1.00, 0.158, 0.130, 0.0, 0.0), (1.08, 0.146, 0.118, 0.0, -0.002), (1.20, 0.172, 0.134, 0.0, -0.002), (1.32, 0.204, 0.148, 0.0, 0.000), (1.42, 0.224, 0.138, 0.0, 0.006),
    (1.490, 0.211, 0.112, 0.0, 0.012), (1.530, 0.160, 0.092, 0.0, 0.014), (1.556, 0.080, 0.074, 0.0, 0.012), (1.575, 0.066, 0.066, 0.0, 0.010)])
WAIST = 1.03
OPEN = lambda z: np.interp(z, [0.05, 0.40, 0.75, 0.965], [0.50, 0.40, 0.21, 0.02])  # the front edge, radians from the middle
SATIN = [(0.98, 1.16), (2.22, 2.42)]  # each inset's middle at the waist and at the hem


def edges(k, z):
    """Where inset `k` (0 in front, 1 behind) lies at height z: its two edges, in radians."""
    down = np.clip((WAIST - z) / (WAIST - 0.06), 0, 1)
    c = SATIN[k][0] + (SATIN[k][1] - SATIN[k][0]) * down
    w = 0.035 + 0.265 * down ** 0.9
    return c - w, c + w


def pleat(t, z):
    """+1 on the crown of a black panel, -1 in the depth of an inset."""
    a = np.where(t > PI, 2 * PI - t, t)
    out = np.ones_like(a)
    for k in (0, 1):
        lo, hi = edges(k, z)
        out = out - 2 * np.clip(1 - np.abs(a - (lo + hi) / 2) / ((hi - lo) / 2 * 1.35), 0, 1) ** 0.8
    return out


def coat_at(t, z, out=0.0, fine=False, pleats=1.0):
    rx, ry, x0, y0 = COAT(z)
    low = sm(0.98, 0.30, z)
    d = pleats * low * (0.030 * pleat(t, z) + 0.014 * np.cos(6 * t + 1.0) * sm(0.7, 0.2, z)) + out
    if fine:
        d = d + 0.007 * noise2(t * 5, z * 3.5, 5) * sm(1.0, 0.7, z)
        d = d + 0.007 * noise2(t * 1.6 + 2.5 * z, z * 11, 2) * gauss(z - 1.10, 0.10)  # drawn across the waist
        d = d + 0.004 * noise2(t * 2.5 - 2 * z, z * 6, 9) * sm(1.15, 1.3, z)
    chest = 0.010 * gauss(np.abs(np.sin(t)) - 0.42, 0.25) * gauss(z - 1.37, 0.07) * (np.cos(t) > 0)
    d = d + chest
    return xyz(x0 + (rx + d) * np.sin(t), y0 - (ry + d) * np.cos(t), z)


def coat_weights(p):
    """The skirts go with the legs, but behind they hang more from the hips, clear of the calves when he crouches."""
    if p.z > 1.10:
        return bc.trunk_weights(p)
    back = bc.smooth(-0.02, 0.25, p.y)
    return bc.drape_weights(p, top=1.04, bottom=0.78, shins=0.55 - 0.20 * back, amount=0.90 - 0.55 * back)


def hem_z(t):
    """Not quite level: lifted at the front edges, longest behind."""
    return 0.066 + 0.030 * gauss(np.minimum(t, 2 * PI - t) - 0.45, 0.35)


def panel(lo, hi):
    """A panel of the skirts between two edges (functions of z), v from the waist to the hem."""
    def fn(u, v, fine):
        z = WAIST + (0.066 - WAIST) * v
        a, b = lo(z), hi(z)
        t = a + u * (b - a)
        z = z + (hem_z(t) - 0.066) * v ** 4
        return coat_at(t, z, 0.0, fine)
    return fn


ROWS = [0, 0.07, 0.15, 0.25, 0.37, 0.50, 0.63, 0.76, 0.88, 1.0]
AXIS = lambda P: P * np.array([0.0, 0.0, 1.0]) + np.array([0, 0.03, 0])


def paint_panel(u, v, P, N, edge=None):
    z = P[..., 2]
    p = Paint(u.shape, WOOL)
    wool(p, P, N)
    p.put(sm(0.16, 0.0, np.minimum(u, 1 - u)) * sm(0.1, 0.4, v), WOOL_DARK, 0.35).put(gauss(u - 0.5, 0.20) * sm(0.15, 0.6, v), WOOL_LIGHT, 0.24)
    e = (1 - v) * 0.97  # metres above the hem
    a = np.arctan2(P[..., 0], -P[..., 1] + 0.05)
    # The hem: a band worked in black silk, seen only as the light crosses it.
    w = (e - 0.040) / 0.080
    p.put((w > -0.12) & (w < 1.12), WOOL_DARK, 0.75).put((w > 0) & (w < 1) & knot(a * 8.5, np.clip(w, 0, 1)), THREAD, 0.80)
    for q in (0.031, 0.129):
        p.put(np.abs(e - q) < 0.0035, THREAD, 0.85)
    p.put(e < 0.012, WOOL_DARK, 0.7)
    if edge is not None:
        s = np.abs(u - edge) * 0.42 * (0.35 + v)
        p.put(s < 0.010, WOOL_LIGHT, 0.55).put(stitches(v * 95, s - 0.022, 0.0024), THREAD, 0.7)
    return dirt(p, P, 0.17, 0x6a645f, 0.40).c


def paint_inset(u, v, P, N):
    p = Paint(u.shape, 0xe0e0e0)
    satin(p, P, N)
    deep = np.abs(u - 0.5) * 2
    p.put(sm(0.30, 0.0, deep), 0x868686, 0.50).put(gauss(deep - 0.62, 0.20), TEAM_LIGHT, 0.55).put(sm(0.86, 1.0, deep), 0x5c5c5c, 0.60)
    e = (1 - v) * 0.97
    s = (v * 0.97) / 0.13
    p.put((v > 0.30) & (e > 0.15) & vine(s, np.clip(0.5 + (u - 0.5) * 1.5, 0, 1)) & (deep < 0.62), 0x969696, 0.55)
    w = (e - 0.040) / 0.080
    p.put((w > -0.12) & (w < 1.12), 0x5a5a5a, 0.9).put((w > 0) & (w < 1) & knot(u * 4, np.clip(w, 0, 1)), TEAM_LIGHT, 0.95)
    for q in (0.031, 0.129):
        p.put(np.abs(e - q) < 0.0035, TEAM_LIGHT, 0.9)
    return dirt(p, P, 0.16, 0x8a837c, 0.35).c


L = lambda k, side: (lambda z: edges(k, z)[side])
R = lambda k, side: (lambda z: 2 * PI - edges(k, z)[side])
BLACKS = [('front_L', OPEN, L(0, 0), 4, 190, 0.0), ('side_L', L(0, 1), L(1, 0), 4, 190, None), ('back', L(1, 1), R(1, 1), 6, 260, None),
          ('side_R', R(1, 0), R(0, 1), 4, 190, None), ('front_R', R(0, 0), lambda z: 2 * PI - OPEN(z), 4, 190, 1.0)]
for name, lo, hi, n, w, edge in BLACKS:
    add(name, panel(lo, hi), n, ROWS, (w, 330), lambda u, v, P, N, edge=edge: paint_panel(u, v, P, N, edge), coat_weights, closed=False, axis=AXIS)
for name, lo, hi in (('inset_L0', L(0, 0), L(0, 1)), ('inset_L1', L(1, 0), L(1, 1)), ('inset_R1', R(1, 1), R(1, 0)), ('inset_R0', R(0, 1), R(0, 0))):
    add(name, panel(lo, hi), 4, ROWS, (120, 300), paint_inset, coat_weights, closed=False, team=True, axis=AXIS)


def lining(u, v, fine):
    z = 0.93 + (0.074 - 0.93) * v
    o = OPEN(z) + 0.004
    t = o + u * (2 * PI - 2 * o)
    z = z + (hem_z(t) - 0.066) * v ** 4
    inside = sm(0.0, 0.06, np.minimum(u, 1 - u))
    A, B = coat_at(t, z, -0.006, False), coat_at(t, z, -(0.060 + 0.050 * sm(0.2, 0.9, -np.cos(t))) * sm(0.95, 0.6, z) - 0.012, False, pleats=0.0)
    if fine:
        B = B * (1 + 0.02 * noise2(t * 7, z * 3, 3))[..., None] * np.array([1, 1, 0]) + B * np.array([0, 0, 1])
    return A * (1 - inside)[..., None] + B * inside[..., None]


def paint_lining(u, v, P, N):
    p = Paint(u.shape, 0xe6e6e6)
    t = u * 2 * PI
    f = np.cos(17 * t + 2 * np.sin(3 * t))
    p.put(sm(0.0, -1.0, f), 0x808080, 0.55).put(sm(0.4, 1.0, f), TEAM_LIGHT, 0.6)
    satin(p, P, N)
    p.put(np.minimum(u, 1 - u) < 0.012, 0x4a4a4a, 0.8)
    return dirt(p, P, 0.16, 0x8a837c, 0.35).c


add('lining', lining, [0, 0.03, 0.08, 0.16, 0.26, 0.38, 0.5, 0.62, 0.74, 0.84, 0.92, 0.97, 1.0], [0, 0.14, 0.30, 0.46, 0.62, 0.80, 1.0], (300, 210), paint_lining, coat_weights, closed=False, team=True,
    axis=lambda P: P * np.array([4.0, 4.0, 1.0]), ao=0.55)

# ---- the body of the coat
B0, B1 = 0.985, 1.575
BODY_Z = np.array([0.985, 1.03, 1.08, 1.15, 1.23, 1.32, 1.41, 1.47, 1.51, 1.54, 1.575])


def body(u, v, fine):
    z = B0 + v * (B1 - B0)
    t = turn(u)
    return coat_at(t, z, 0.013 * sm(1.09, 1.03, z), fine)


def paint_body(u, v, P, N):
    t, z = turn(u), B0 + v * (B1 - B0)
    p = Paint(u.shape, WOOL)
    wool(p, P, N)
    k = noise2(t * 1.6 + 2.5 * z, z * 11, 2) * gauss(z - 1.10, 0.13)
    p.put(sm(0.15, 0.8, k), WOOL_LIGHT, 0.40).put(sm(-0.1, -0.7, k), WOOL_DARK, 0.55)
    p.put(gauss(np.abs(t) - 0.55, 0.28) * gauss(z - 1.37, 0.09), WOOL_LIGHT, 0.30)
    a = np.abs(t)
    for c in (0.86 + 0.45 * sm(1.10, 1.48, z), 2.25 + 0.25 * sm(1.10, 1.48, z)):  # the long seams that cut the waist in
        s = (a - c) * 0.17
        p.put(np.abs(s) < 0.0026, WOOL_DARK, 0.95).put(np.abs(s - 0.0055) < 0.0022, WOOL_LIGHT, 0.65)
    p.put(np.abs(a - PI) * 0.16 < 0.0024, WOOL_DARK, 0.9)
    p.put(np.abs(z - 1.000) < 0.006, WOOL_DARK, 0.7).put(np.abs(z - 1.012) < 0.0026, WOOL_LIGHT, 0.7)
    return p.put((np.abs(P[..., 0]) < 0.026) & (a < 1), WOOL_DARK, 0.6).c


add('body', body, 24, (BODY_Z - B0) / (B1 - B0), (480, 260), paint_body, coat_weights)

# ---- the button band (Team-coloured satin) and its row of small covered buttons, collar to waist
BUTTONS = 15


def band(u, v, fine):
    z = 1.560 + (0.975 - 1.560) * v
    x = (u - 0.5) * 0.042
    rx = COAT(z)[0]
    P = coat_at(np.arcsin(np.clip(x / rx, -1, 1)), z, 0.014 + 0.012 * sm(1.09, 1.03, z) - 0.010 * (np.abs(u - 0.5) * 2) ** 6)
    if fine:
        r = np.hypot(x, ((v * BUTTONS) % 1 - 0.5) * 0.585 / BUTTONS)
        P = P + xyz(0 * u, -0.008 * np.sqrt(np.clip(1 - (r / 0.0125) ** 2, 0, 1)), 0 * u)
    return P


def paint_band(u, v, P, N):
    x, y = (u - 0.5) * 0.042, ((v * BUTTONS) % 1 - 0.5) * 0.585 / BUTTONS
    r = np.hypot(x, y)
    p = satin(Paint(u.shape, 0xd8d8d8), P, N)
    p.put(np.abs(np.abs(x) - 0.0175) < 0.0016, 0x4c4c4c, 0.8)
    p.put(sm(0.0175, 0.0125, np.hypot(x, y + 0.003)), 0x3a3a3a, 0.75)
    p.put(r < 0.0125, 0x2c2c2e).put(sm(0.0075, 0.002, np.hypot(x - 0.003, y + 0.005)), 0xb8b8b8, 0.75)
    return p.c


add('band', band, 2, 10, (54, 420), paint_band, coat_weights, closed=False, team=True, axis=lambda P: P * np.array([1.0, 0, 1.0]) + np.array([0, 0.1, 0]), ao=0.5)

# ================================================================ the collar: stiff, open a finger's width in front, a blade behind his head
COLLAR_TOP = lambda t: 1.606 + 0.118 * sm(0.75, 2.5, t) + 0.010 * gauss(t - 0.30, 0.25)


def collar(out):
    def fn(u, v, fine):
        s = (u - 0.5) * 2
        gap = 0.13 + 0.12 * v
        a = gap + np.abs(s) * (PI - gap)
        a = PI - (1 - np.abs(s)) * (PI - gap)  # |s| 1 is... the front; 0 the middle of the back
        a = gap + (1 - np.abs(s)) * (PI - gap)
        t = np.where(s < 0, a, 2 * PI - a)
        z = 1.530 + (COLLAR_TOP(a) - 1.530) * v
        flare = v ** 1.3
        back = sm(0.9, 2.6, a)
        rx = 0.079 + (0.034 + 0.040 * gauss(a - 1.9, 0.7)) * flare
        ry = 0.076 + (0.020 + 0.078 * back) * flare
        rim = out * (1 - 0.7 * sm(0.93, 1.0, v))
        return xyz((rx + rim) * np.sin(t), 0.012 - (ry + rim) * np.cos(t), z)
    return fn


CU = [0, 0.04, 0.10, 0.17, 0.24, 0.31, 0.38, 0.44, 0.5, 0.56, 0.62, 0.69, 0.76, 0.83, 0.90, 0.96, 1.0]


def paint_collar(u, v, P, N):
    p = wool(Paint(u.shape, WOOL), P, N)
    w = (v - 0.66) / 0.22
    p.put((w > -0.15) & (w < 1.15), WOOL_DARK, 0.7).put((w > 0) & (w < 1) & knot(u * 19, np.clip(w, 0, 1)), THREAD, 0.75)
    p.put(v > 0.955, WOOL_LIGHT, 0.85).put(v < 0.10, WOOL_DARK, 0.7)
    return p.put(np.minimum(u, 1 - u) < 0.012, WOOL_LIGHT, 0.7).c


def paint_collar_in(u, v, P, N):
    p = satin(Paint(u.shape, 0xe8e8e8), P, N)
    p.put(sm(0.5, 0.0, v), 0x505050, 0.6)
    return p.put(stitches(u * 60, v - 0.90, 0.02), 0x6a6a6a, 0.8).c


add('collar', collar(0.005), CU, [0, 0.35, 0.70, 0.94, 1.0], (330, 100), paint_collar, SPINE, closed=False, axis=lambda P: P * np.array([0, 0, 1.0]) + np.array([0, 0.012, 0]))
add('collar_in', collar(-0.003), CU, [0, 0.35, 0.70, 1.0], (260, 84), paint_collar_in, SPINE, closed=False, team=True, axis=lambda P: P * np.array([4.0, 4.0, 1.0]), ao=0.6)



def stand(u, v, fine):
    """The corded seam the collar rises from."""
    t, b = turn(u), v * 2 * PI
    k = 0.0075 * np.cos(b)
    return ring(t, 0.086 + k, 0.082 + k, 0.012, 1.550 + 0.0080 * np.sin(b))


add('stand', stand, 20, 4, (200, 20), lambda u, v, P, N: wool(Paint(u.shape, WOOL_DARK), P, N).put(((u * 90 + v * 2) % 1) < 0.35, THREAD, 0.55).c, SPINE, axis=lambda P: ring(np.arctan2(P[..., 0], 0.012 - P[..., 1]), 0.086, 0.082, 0.012, 1.550))

# ================================================================ sleeves: close, a hard shoulder, a cuff that opens over the hand
SLEEVE = profile([(0.10, 0.026, 0.026, 1.470), (0.16, 0.052, 0.049, 1.480), (0.22, 0.063, 0.058, 1.496), (0.32, 0.063, 0.062, 1.513), (0.42, 0.056, 0.055, 1.518), (0.50, 0.056, 0.055, 1.519), (0.60, 0.053, 0.051, 1.520),
                  (0.69, 0.056, 0.053, 1.521), (0.735, 0.066, 0.063, 1.522), (0.765, 0.076, 0.072, 1.522)])
SX = np.array([0.10, 0.16, 0.22, 0.32, 0.41, 0.46, 0.50, 0.55, 0.64, 0.72])


def sleeve_at(x, a, out=0.0):
    hy, hz, cz = SLEEVE(x)
    return xyz(x, (hy + out) * np.cos(a), cz + (hz + out) * np.sin(a))


def sleeve(u, v, fine):
    x = 0.10 + v * 0.62
    a = u * 2 * PI
    d = 0.0
    if fine:
        d = 0.007 * noise2(np.cos(a) * 1.5, x * 22 + np.sin(a) * 2, 5) * (0.45 + gauss(x - 0.50, 0.09)) * sm(0.13, 0.24, x)
    return sleeve_at(x, a, d)


def sleeve_weights(p):
    w = bc.blend(arm_weights(p), {'spine': 1}, bc.smooth(0.30, 0.12, p.x))
    return bc.blend(w, {'hand_L': 1}, bc.smooth(0.73, 0.80, p.x) * 0.55)


def paint_sleeve(u, v, P, N):
    x = P[..., 0]
    a = u * 2 * PI
    k = noise2(np.cos(a) * 1.5, x * 22 + np.sin(a) * 2, 5) * (0.45 + gauss(x - 0.50, 0.09))
    p = wool(Paint(u.shape, WOOL), P, N)
    p.put(sm(0.1, 0.8, k), WOOL_LIGHT, 0.45).put(sm(-0.05, -0.7, k), WOOL_DARK, 0.6)
    p.put(sm(0.3, 0.95, N[..., 2]) * sm(0.36, 0.22, x), WOOL_LIGHT, 0.40)
    return p.put(np.abs(x - 0.205 - 0.02 * np.sin(a)) < 0.0028, WOOL_DARK, 0.9).put(np.abs(x - 0.212 - 0.02 * np.sin(a)) < 0.0022, WOOL_LIGHT, 0.6).c


add('sleeve', sleeve, 11, (SX - 0.10) / 0.62, (200, 200), paint_sleeve, sleeve_weights, mirror=True)


def cuff(u, v, fine):
    x = np.interp(v, [0, 0.10, 0.62, 0.72, 1.0], [0.692, 0.690, 0.764, 0.764, 0.725])
    out = np.interp(v, [0, 0.10, 0.62, 0.72, 1.0], [-0.004, 0.007, 0.007, -0.002, -0.020])
    return sleeve_at(x, u * 2 * PI, out)


def paint_cuff(u, v, P, N):
    p = satin(Paint(u.shape, 0xdedede), P, N)
    w = (v - 0.19) / 0.34
    p.put((v > 0.13) & (v < 0.59), 0x5a5a5a, 0.85).put((w > 0) & (w < 1) & knot(u * 11, np.clip(w, 0, 1)), TEAM_LIGHT, 0.95)
    return p.put(v > 0.70, 0x505050, 0.8).c


add('cuff', cuff, 11, [0, 0.10, 0.62, 0.72, 1.0], (190, 60), paint_cuff, sleeve_weights, mirror=True, team=True, axis=lambda P: P * np.array([1.0, 0, 0]) + np.array([0, 0, 1.52]), ao=0.6)


def paint_hand(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.7)
    p.put(sm(0.0, -0.9, N[..., 2]), SKIN_DARK, 0.45).put(sm(0.4, 0.9, N[..., 2]), SKIN_LIGHT, 0.40)
    return p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.05, SKIN_DARK, 0.5).c


M.hands(paint_hand, size=1.06, segs=5)

# ================================================================ loose straight trousers, breaking over the shoes


def seat(u, v, fine):
    z = 0.84 + v * 0.17
    return ring(turn(u), np.interp(v, [0, 0.4, 1], [0.140, 0.150, 0.130]), np.interp(v, [0, 0.4, 1], [0.088, 0.096, 0.088]), 0.002, z)


def silk(p, P, N, k):
    folds(p, P, N, SILK_DARK, SILK_LIGHT, 0.40)
    p.put(sm(0.1, 0.9, k), SILK_LIGHT, 0.50).put(sm(0.0, -0.8, k), SILK_DARK, 0.65)
    return cloth(p, P, 0.06)


add('seat', seat, 12, 2, (120, 50), lambda u, v, P, N: silk(Paint(u.shape, SILK), P, N, np.cos(9 * turn(u))).c, coat_weights)
LEG = tube([(0.080, 0.006, 0.90), (0.094, 0.002, 0.76), (0.102, 0.0, 0.56), (0.104, 0.006, 0.36), (0.104, 0.006, 0.18), (0.104, -0.002, 0.075), (0.104, -0.004, 0.042)],
           [(0.050, 0.054), (0.080, 0.084), (0.083, 0.090), (0.080, 0.090), (0.082, 0.096), (0.086, 0.106), (0.084, 0.104)], (0, 1, 0))


def crumple(u, z):
    """Slack folds at the knee, and deep ones where the cloth breaks on the shoe."""
    a = u * 2 * PI
    return noise2(np.cos(a) * 1.4 + 4, z * 13 + np.sin(a) * 1.5, 6) * (0.35 + gauss(z - 0.52, 0.10) + 1.1 * gauss(z - 0.13, 0.10))


def leg(u, v, fine):
    P = LEG(u, v, fine)
    if fine:
        P = P + (P - xyz(0.102, 0.0, P[..., 2])) * (0.11 * crumple(u, P[..., 2]))[..., None]
    return P


def paint_leg(u, v, P, N):
    z = P[..., 2]
    p = silk(Paint(u.shape, SILK), P, N, crumple(u, z))
    crease = np.abs(P[..., 0] - 0.103)
    p.put((crease < 0.0030) & (z < 0.80), SILK_LIGHT, 0.75).put((np.abs(crease - 0.006) < 0.003) & (z < 0.80), SILK_DARK, 0.5)
    return dirt(p, P, 0.14, 0x6a645f, 0.35).c


add('leg', leg, 11, [0, 0.2, 0.38, 0.55, 0.72, 0.87, 0.96, 1.0], (150, 230), paint_leg, bc.leg_weights, mirror=True, ao=0.7)

# ================================================================ shoes: polished, square in the toe, on a thick heel shod with silver
SHOE_AT = profile([(0, 0.030, 0.070, 0.028), (0.06, 0.040, 0.082, 0.026), (0.30, 0.043, 0.098, 0.026), (0.52, 0.049, 0.078, 0.010), (0.74, 0.054, 0.060, 0.002), (0.93, 0.053, 0.050, 0.002), (0.985, 0.049, 0.040, 0.004), (1.0, 0.040, 0.026, 0.010)])


def shoe(u, v, fine):
    w, top, low = SHOE_AT(np.minimum(v / 0.96, 1.0))
    shut = np.where(v > 0.96, 0.02, 1.0)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    y = 0.062 - np.minimum(v / 0.96, 1.0) * 0.315
    x = shut * w * np.sign(c) * np.abs(c) ** 0.62
    q = shut * np.sign(s) * np.abs(s) ** np.where(s < 0, 0.35, 0.85)
    return xyz(0.1 + 0.010 * v + x, y, (top + low) / 2 + (top - low) / 2 * q)


def paint_shoe(u, v, P, N):
    p = Paint(u.shape, SHOE)
    up = N[..., 2] + 0.25 * N[..., 0]
    y, z = P[..., 1], P[..., 2]
    p.put(gauss(up - 0.62, 0.16), 0x5b6170, 0.75).put(gauss(up - 0.72, 0.05), SHOE_LIGHT, 0.75)
    p.put(np.abs(y + 0.165) < 0.0025, 0x07080a, 0.95).put(np.abs(y + 0.170) < 0.0020, 0x5b6170, 0.8)  # the cap of the toe
    p.put((z < 0.014) & (y < -0.02), 0x0a0a0c, 0.9).put((np.abs(z - 0.0165) < 0.002) & (y < -0.02), 0x858c9b, 0.8)
    return p.put(sm(0.5, 1.1, noise(P, 60)) * (z < 0.03), 0x6a645f, 0.4).c


add('shoe', shoe, 12, [0, 0.10, 0.30, 0.50, 0.71, 0.89, 0.95, 0.96, 1.0], (130, 120), paint_shoe, bc.foot_weights, mirror=True, ao=0.6)


def heel(u, v, fine):
    a = turn(u)
    z = np.interp(v, [0, 0.45, 0.55, 0.92, 1.0], [0.040, 0.021, 0.021, 0.001, 0.0])
    k = np.interp(v, [0, 0.45, 0.55, 0.92, 1.0], [0.92, 0.98, 1.08, 1.12, 0.02])
    q = (np.abs(np.sin(a)) ** 4 + np.abs(np.cos(a)) ** 4) ** (-0.25)
    return xyz(0.101 + 0.044 * k * q * np.sin(a), 0.028 - 0.040 * k * q * np.cos(a), z)


add('heel', heel, 8, [0, 0.45, 0.55, 0.92, 1.0], (80, 36), lambda u, v, P, N: Paint(u.shape, SHOE).put(v > 0.5, metal(Paint(u.shape, SILVER), P, N, 1.2).c).put((v > 0.70) & (v < 0.76), 0x3c4048, 0.8).c, bc.foot_weights, mirror=True, ao=0.3)

# ================================================================ the head: composed, clean-shaven, giving nothing away
BIG = 1.05
PIVOT = np.array([0, 0, 1.73])
HEAD_ROWS = [  # z: half width, front, back
    (1.530, 0.052, 0.050, 0.056), (1.590, 0.050, 0.052, 0.058), (1.604, 0.050, 0.062, 0.060), (1.613, 0.044, 0.083, 0.062), (1.622, 0.050, 0.0895, 0.066), (1.638, 0.0630, 0.0905, 0.074),
    (1.658, 0.0705, 0.089, 0.084), (1.685, 0.0740, 0.089, 0.092), (1.710, 0.0750, 0.089, 0.097), (1.740, 0.0740, 0.091, 0.098), (1.770, 0.063, 0.076, 0.088), (1.785, 0.040, 0.050, 0.060)]
MOUTH = 1.6430
HEAD_ZS = np.array([1.53, 1.590, 1.604, 1.6125, 1.621, 1.631, 1.642, 1.652, 1.662, 1.671, 1.679, 1.692, 1.703, 1.714, 1.725, 1.745, 1.785])


def relief(ax, z, front, fine):
    k = np.clip((1.720 - z) / (1.720 - 1.6740), 0, 1)
    d = (0.0250 * np.where(z > 1.6740, k ** 1.05, sm(1.6560, 1.6760, z)) + 0.003 * gauss(z - 1.703, 0.007)) * gauss(ax, 0.0072 + 0.0036 * k)
    d = d + 0.0042 * gauss(ax - 0.0110, 0.0052) * gauss(z - 1.6710, 0.0060)
    d = d - 0.0070 * gauss(ax - 0.0330, 0.0190) * gauss(z - 1.7020, 0.0120)
    d = d + 0.0052 * gauss(z - 1.7240, 0.0090) * sm(0.070, 0.045, ax)
    d = d + 0.0062 * gauss(ax - 0.0520, 0.0140) * gauss(z - 1.6860, 0.0100) - 0.0042 * gauss(ax - 0.0460, 0.0120) * gauss(z - 1.6560, 0.0130)
    d = d + 0.0034 * gauss(ax, 0.0170) * (gauss(z - MOUTH + 0.0060, 0.0045) + 0.8 * gauss(z - MOUTH - 0.0050, 0.0040))
    d = d + 0.0060 * gauss(ax, 0.0190) * gauss(z - 1.6200, 0.0085) + 0.0040 * gauss(ax - 0.0520, 0.012) * gauss(z - 1.6360, 0.010)
    if fine:
        d = d - 0.0014 * gauss(z - (1.6670 - 0.60 * (ax - 0.018)), 0.0024) * sm(0.016, 0.022, ax) * sm(0.040, 0.032, ax)
        d = d - 0.0012 * gauss(ax, 0.0022) * gauss(z - 1.6540, 0.004)
    return d


face = skull(HEAD_ROWS, relief, 1.53, 1.785)
flat_face = skull(HEAD_ROWS, lambda ax, z, front, fine: 0 * z, 1.53, 1.785)
grow = lambda P: (P - PIVOT) * BIG + PIVOT


def paint_head(u, v, P, N):
    P = (P - PIVOT) / BIG + PIVOT
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.35)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.0, 1.698, 0.0036, 0.018, SKIN_LIGHT, 0.65)
    shade(0.0, 1.6745, 0.005, 0.004, SKIN_LIGHT, 0.55)
    shade(0.050, 1.6880, 0.013, 0.005, SKIN_LIGHT, 0.60)
    shade(0.0, 1.7450, 0.035, 0.012, SKIN_LIGHT, 0.40)
    shade(0.0, 1.6200, 0.012, 0.006, SKIN_LIGHT, 0.45)
    shade(0.047, 1.660, 0.011, 0.015, SKIN_DARK, 0.24)  # hollow cheeks
    shade(0.0115, 1.690, 0.0035, 0.015, SKIN_DARK, 0.45)
    shade(0.034, 1.7010, 0.022, 0.012, 0x6d4236, 0.60)  # the eyes are only a shadow behind the glass
    shade(0.0, 1.6325, 0.013, 0.0024, SKIN_DARK, 0.60)
    p.put(front * sm(1.612, 1.600, z), SKIN_DARK, 0.55).put((~front) * sm(1.625, 1.60, z), SKIN_DARK, 0.5)
    p.put(front * sm(0.0034, 0.0018, np.hypot(x - 0.0072, (z - 1.6650) * 1.5)), 0x4a231b, 0.8)
    p.put(front * gauss(z - (1.6670 - 0.60 * (x - 0.018)), 0.0020) * sm(0.016, 0.022, x) * sm(0.038, 0.030, x), SKIN_DARK, 0.28)
    # A closed level mouth.
    lo = 0.0060 * np.clip(1 - (x / 0.0215) ** 2.4, 0, 1)
    hi = 0.0050 * np.clip(1 - (x / 0.0215) ** 2.0, 0, 1) - 0.0012 * gauss(x, 0.003)
    p.put(front & (z < MOUTH + hi) & (z > MOUTH - lo), 0xb27a69, 0.85).put(front & (z < MOUTH + hi) & (z > MOUTH), 0x935546, 0.8)
    p.put(front * gauss(x, 0.010) * gauss(z - MOUTH + 0.0042, 0.0014), 0xd9a08c, 0.6)
    p.put(front & (np.abs(z - MOUTH + 0.10 * np.clip(x - 0.014, 0, 1)) < 0.0010) & (x < 0.0245), 0x3c1a16, 0.95)
    # Straight dark brows, just clear of the glasses.
    bz = np.interp(x, [0.010, 0.024, 0.045, 0.064], [1.7215, 1.7245, 1.7285, 1.7230])
    bw = np.interp(x, [0.009, 0.014, 0.036, 0.066], [0.0, 0.0042, 0.0040, 0.0])
    p.put(front & (np.abs(z - bz) < bw * (1 + 0.25 * noise2(X * 500, z * 200, 3))), HAIRS[0], 0.95)
    # The shaved shadow of his jaw, cropped sides and the nape.
    p.put(front * sm(1.655, 1.640, z) * sm(0.012, 0.030, x + (z < 1.632) * 0.03), 0x8d7a74, 0.22)
    edge = 0.0660 + 0.0020 * noise2(z * 300, x * 40, 4)
    side = (x > edge) * (P[..., 1] > -0.050 + 0.55 * np.clip(1.700 - z, 0, 1)) * (P[..., 1] < 0.012) * sm(-0.003, 0.003, z - 1.690 + 0.55 * np.clip(P[..., 1], -0.05, 0.0))
    nape = (P[..., 1] > 0.012) * sm(1.618, 1.632, z)
    return p.put(np.clip(np.maximum(side, nape), 0, 1), hair(u.shape, u, v, *HAIRS, 90, 2.0).c).c


add('head', lambda u, v, f: grow(face(u, v, f)), 24, (HEAD_ZS - 1.53) / 0.255, (380, 270), paint_head, HEAD, ao=0.15, bump=0.55)


def soft_shadows(p):
    """Light the hollows under the nose and lip mostly as if the face were smooth there, or they turn into hard black shapes."""
    plain = Piece('plain', lambda u, v, f: grow(flat_face(u, v, f)), 1, 1, (1, 1), None, None)
    own = p.normals

    def normals(u, v, fine):
        P = (grow(face(u, v, False)) - PIVOT) / BIG + PIVOT
        x, z = np.abs(P[..., 0]), P[..., 2]
        k = np.maximum(0.70 * sm(0.030, 0.014, x) * sm(1.6480, 1.6560, z) * sm(1.6760, 1.6690, z), 0.60 * sm(0.036, 0.018, x) * sm(1.6240, 1.6300, z) * sm(1.6420, 1.6370, z))
        k = np.maximum(k, 0.75 * sm(1.624, 1.612, z))
        k = (k * (P[..., 1] < 0))[..., None]
        n = own(u, v, fine) * (1 - k) + plain.normals(u, v, False) * k
        return n / np.linalg.norm(n, axis=-1, keepdims=True)
    p.normals = normals


soft_shadows(M.pieces[-1])


def paint_ear(u, v, P, N):
    return skin(Paint(u.shape, SKIN), P, 0.4).put(gauss(u - 0.75, 0.10) * sm(0.15, 0.3, v) * sm(0.9, 0.75, v), SKIN_DARK, 0.75).put(sm(0.6, 1.0, v), SKIN_LIGHT, 0.3).c


add('ear', tube([(0.068, 0.004, 1.664), (0.080, 0.008, 1.672), (0.087, 0.016, 1.696), (0.086, 0.021, 1.716), (0.078, 0.014, 1.726)], [(0.002, 0.002), (0.010, 0.006), (0.016, 0.007), (0.013, 0.006), (0.002, 0.002)], (1, 0, 0)), 6, 4, (40, 46), paint_ear, HEAD, mirror=True, ao=0.3)

# ---- hair, slicked straight back from the brow
HAIR_C = np.array([0.0, 0.004, 1.716])


def slick(u, v, fine):
    a = (u - 0.5) * 2 * 1.42
    ax = np.abs(a)
    start = np.radians(33 + 13 * gauss(ax - 0.62, 0.26) - 14 * sm(0.95, 1.35, ax))  # a low peak, high temples
    stop = np.radians(180 + 56 - 40 * sm(0.75, 1.35, ax))
    phi = start + v * (stop - start)
    lift = 0.955 + 0.075 * sm(0.0, 0.07, v) - 0.05 * sm(0.93, 1.0, v)
    lift = lift + 0.030 * gauss(v - 0.16, 0.10) * np.cos(a)  # it rises off the brow before it lies back
    if fine:
        lift = lift + 0.012 * strand_noise(u, v * 0.4, 34, 4)
    ry = np.where(np.cos(phi) < 0, 0.112, 0.097)
    return HAIR_C + xyz(0.0845 * lift * np.sin(a), -ry * lift * np.cos(a) ** 0.9 * np.cos(phi), 0.094 * lift * np.cos(a) ** 0.8 * np.sin(phi))


def paint_slick(u, v, P, N):
    p = hair(u.shape, u, v * 0.35, *HAIRS, 80, 4.0)
    p.put(gauss(v - 0.24 - 0.03 * np.cos(u * 40), 0.045) * sm(-0.3, 0.5, strand_noise(u, v * 0.35, 80, 4.0)), 0xa7a2a6, 0.65)  # the shine of the oil
    p.put(gauss(v - 0.62, 0.05) * sm(0.0, 0.6, strand_noise(u, v * 0.35, 80, 4.0)), 0x7d7476, 0.45)
    return p.put(sm(0.05, 0.0, v), HAIRS[1], 0.5).c


add('slick', slick, 20, [0, 0.05, 0.13, 0.24, 0.38, 0.52, 0.66, 0.80, 0.92, 1.0], (240, 230), paint_slick, HEAD, closed=False, axis=lambda P: HAIR_C, ao=0.4)

# ================================================================ narrow rimless dark glasses
GLASS = np.array([0.0350, -0.1120, 1.7030])


def lens(u, v, fine):
    """A thin plate of glass, a narrow rectangle with its corners rounded, wrapped a little round the face."""
    a, b = u * 2 - 1, v * 2 - 1
    x, z = 0.0250 * a * np.sqrt(1 - 0.22 * b ** 4), 0.0130 * b * np.sqrt(1 - 0.30 * a ** 4)
    return GLASS + xyz(x, 0.20 * x + 0.0030 * a * a, z)


def paint_lens(u, v, P, N):
    x, z = u * 2 - 1, v * 2 - 1
    p = Paint(u.shape, 0x0a0c10).put(sm(-0.4, 1.2, z), 0x3c4654, 0.80)
    p.put((np.abs(x - 0.25 * z - 0.30) < 0.12) | (np.abs(x - 0.25 * z - 0.02) < 0.05), 0xc4d2e0, 0.70)
    return p.put((np.abs(x) > 0.94) | (np.abs(z) > 0.89), 0x8a94a3, 0.8).c


add('lens', lens, 6, 4, (100, 60), paint_lens, HEAD, closed=False, mirror=True, axis=lambda P: P + np.array([0, 0.1, 0]), ao=0.0, bump=0.0)
wire = lambda u, v, P, N: Paint(u.shape, SILVER).put(sm(0.0, -0.8, N[..., 2]), 0x4d525c, 0.8).c
add('bridge', tube([(-0.0135, -0.1165, 1.7055), (0.0, -0.1200, 1.7085), (0.0135, -0.1165, 1.7055)], [(0.0016, 0.0016)] * 3, (0, 0, 1)), 4, 3, (16, 20), wire, HEAD, ao=0.0)
add('temple', tube([(0.0560, -0.1085, 1.7060), (0.0660, -0.0960, 1.7070), (0.0780, -0.0500, 1.7090), (0.0850, 0.0080, 1.7120)], [(0.0022, 0.0028), (0.0018, 0.0026), (0.0016, 0.0024), (0.0012, 0.0016)], (0, 0, 1)), 4, 4, (14, 60), wire, HEAD, mirror=True, ao=0.0)

result = M.finish()
