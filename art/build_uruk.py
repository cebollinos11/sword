"""
Generates the Uruk Body, "the Gatebreaker": the brute who carries the ram. A forged iron ox yoke with great tusks lies across his
shoulders, an iron jaw is bolted to his face, and his warband's banner (Team colour) hangs from the yoke behind and from his belt before.

    python art/build_uruk.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('uruk')  # nothing may rise above z 1.84
add = M.add

# ---- colours (sRGB)
HIDE = 0x868a77
HIDE_DARK = 0x3f423a
HIDE_LIGHT = 0xb4b49c
FLUSH = 0x7d5a52
IRON = 0x4d4f56
IRON_LIGHT = 0x74767c
SOOT = 0x15130f
WORN = 0xb4b2ac
BONE = 0xd9c9a0
BONE_DARK = 0x5c4426
LEATHER = 0x5a3d28
LEATHER_DARK = 0x2f2018
TROUSER = 0x6b5138
CHALK = 0xd8d2c0
MUD = 0x4b3d2f
head_only = bc.rigid('head')
SPINE = bc.rigid('spine')
INSIDE = lambda P: P * np.array([0.0, 0.0, 1.0])


def right(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1.0, 1, 1])


def right_weights(w):
    swap = {'_L': '_R', '_R': '_L'}
    return lambda p: {(n[:-2] + swap[n[-2:]] if n[-2:] in swap else n): x for n, x in w(Vector((-p.x, p.y, p.z))).items()}


def hide(u, v, P, N):
    """His skin: thick grey-olive hide."""
    p = Paint(u.shape, HIDE)
    p.put(sm(0.2, 1.1, fbm(P, 20)), HIDE_LIGHT, 0.40)
    p.put(sm(0.1, 1.0, fbm(P + 3, 14)), HIDE_DARK, 0.40)
    p.mul(1 + 0.08 * noise(P, 110) + 0.06 * noise(P, 250))
    p.put(sm(0.55, 1.1, noise(P + 7, 30)), FLUSH, 0.30)
    return p.put(noise(P + 5, 80) > 1.0, 0x57533f, 0.6)


def scar(p, off, along, length, width=0.005):
    """A pale healed cut with dark edges: `off` metres from its line, `along` metres from its middle."""
    w = width * np.clip(1 - (along / length) ** 2, 0, 1) ** 0.5 + 1e-6
    on = np.abs(along) < length
    p.put(on * sm(2.3, 1.2, np.abs(off) / w), HIDE_DARK, 0.65)
    p.put(on * sm(1.1, 0.7, np.abs(off) / w), 0xd0bda4, 0.95)
    return p.put(on * (np.abs(((along / 0.016) % 1.0) - 0.5) < 0.12) * (np.abs(off) < width * 2.4), 0x2a2620, 0.75)


def fangs(s, t):
    """His trim: a row of fangs standing on a line, a small one between each two. A mask."""
    big = np.abs((s % 1.0) - 0.5) * 2
    small = np.abs(((s + 0.5) % 1.0) - 0.5) * 2
    return (t > 0) & (t < 1) & ((t < 0.16) | (t < 0.95 - 1.25 * big) | (t < 0.50 - 1.25 * small))


def studs(s, off, r, pitch):
    """Rivets in a row: `s` metres along it, `off` metres from it; domes 0..1."""
    return sm(1.0, 0.45, np.hypot(((s / pitch) % 1.0 - 0.5) * pitch, off) / r)


# ================================================================ trunk: a barrel of scarred hide
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.96, 0.160, 0.128, 0.0), (1.06, 0.176, 0.148, -0.004), (1.15, 0.186, 0.156, -0.006), (1.26, 0.194, 0.156, 0.0), (1.37, 0.216, 0.162, 0.004),
    (1.46, 0.212, 0.150, 0.012), (1.56, 0.125, 0.105, 0.016)])
TZ = np.array([1.00, 1.09, 1.18, 1.27, 1.34, 1.40, 1.47, 1.56])


def trunk_at(t, z, off=0.0):
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx + off, ry + off, y0, z)
    P[..., 1] -= 0.026 * gauss(np.abs(P[..., 0]) - 0.088, 0.070) * gauss(z - 1.385, 0.050) * (np.cos(t) > 0)
    return P


def trunk(u, v, fine):
    t, z = turn(u), 1.00 + 0.56 * v
    d = 0.0
    if fine:
        front = sm(0.0, 0.4, np.cos(t))
        x = 0.2 * np.sin(t)
        d = -0.012 * gauss(x, 0.010) * front * sm(1.16, 1.24, z) - 0.010 * gauss(z - 1.318 - 0.4 * np.maximum(np.abs(x) - 0.10, 0), 0.012) * front
        for zz in (1.215, 1.268):
            d = d - 0.008 * gauss(z - zz - 0.06 * np.abs(x), 0.009) * front * sm(0.13, 0.08, np.abs(x))
        d = d - 0.007 * gauss(np.abs(x) - 0.118, 0.012) * front * sm(1.33, 1.28, z)
        d = d + 0.0025 * noise2(t * 8, z * 30, 3)
    return trunk_at(t, z, d)


def paint_trunk(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    front = P[..., 1] < 0
    p = hide(u, v, P, N)
    p.put(front * gauss(z - 1.316 - 0.4 * np.maximum(np.abs(x) - 0.10, 0), 0.012), HIDE_DARK, 0.65)
    p.put(front * gauss(x, 0.008) * sm(1.16, 1.24, z), HIDE_DARK, 0.6)
    for zz in (1.215, 1.268):
        p.put(front * gauss(z - zz - 0.06 * np.abs(x), 0.007) * sm(0.13, 0.08, np.abs(x)), HIDE_DARK, 0.5)
    p.put(front * gauss(np.abs(x) - 0.085, 0.05) * gauss(z - 1.365, 0.03), HIDE_LIGHT, 0.4)
    p.put(sm(1.085, 1.075, z), 0x3a2a1d)
    s, c = math.sin(0.9), math.cos(0.9)
    a, b = (x - 0.055), (z - 1.255)
    scar(p, np.where(front, a * s - b * c, 9), a * c + b * s, 0.085, 0.0055)
    a, b = (x + 0.10), (z - 1.29)
    return scar(p, np.where(front, a * s + b * c, 9), a * c - b * s, 0.05, 0.0045).c


add('trunk', trunk, 18, (TZ - 1.0) / 0.56, (280, 190), paint_trunk, bc.trunk_weights)
add('neck', tube([(0, 0.035, 1.46), (0, 0.020, 1.54), (0, 0.0, 1.63)], [(0.125, 0.110), (0.108, 0.098), (0.100, 0.092)], (0, -1, 0)), 12, 2, (110, 50),
    lambda *a: hide(*a).mul(0.8 + 0.2 * np.sin(a[2][..., 2] * 300)).c, lambda p: bc.trunk_weights(p, neck=(1.50, 1.62)))

# ================================================================ below the belt: one hanging shape every layer lies on
SKIRT = profile([(0.36, 0.285, 0.262, 0.004), (0.60, 0.268, 0.240, 0.002), (0.85, 0.244, 0.212, -0.002), (1.00, 0.214, 0.182, -0.005), (1.10, 0.190, 0.160, -0.006), (1.18, 0.190, 0.160, -0.005)])


def skirt_at(t, z, off=0.0):
    rx, ry, y0 = SKIRT(z)
    return ring(t, rx + off, ry + off, y0, z)


def under(u, v, fine):
    """The hide kilt."""
    t, z = turn(u), 1.08 - 0.50 * v
    d = 0.007 * np.cos(9 * t) * v
    if fine:
        d = d + 0.006 * noise2(t * 6, z * 6, 4) + 0.003 * noise2(t * 30, z * 10, 6)
    return skirt_at(t, z - sm(0.6, 1, v) * 0.035 * np.cos(10 * t + 1.5 * np.sin(3 * t)), d - 0.010)


def paint_under(u, v, P, N):
    p = Paint(u.shape, 0x6e5437)
    fur(p, P, (0, 0, 1), 0xa58a60, 0x2a1c12, 1.0, 130)
    p.put(sm(0.25, 0.0, v), 0x20160f, 0.6)
    return p.put(sm(0.78, 1.0, v), 0x2a1d13, 0.55).c


add('under', under, 20, [0, 0.35, 0.7, 1.0], (300, 120), paint_under, robe_weights)

# ---- the emblem: a gate burst open, painted in pitch


def broken_gate(x, z):
    """Metres outside (+) or inside (-) an arched portcullis about 0.29 wide and 0.38 tall, round (0, 0), one ragged split from crown to foot and its right half dropped."""
    split = 0.060 - 0.34 * (0.19 - z) + 0.018 * (np.abs(((z + 0.4) / 0.052) % 2.0 - 1) * 2 - 1)
    side = np.where(x > split, 1.0, -1.0)
    b = z + 0.19 + np.where(side > 0, 0.020, 0.0)
    a = x - side * 0.006 - np.where(side > 0, 0.012, 0.0)
    arch = np.where(b > 0.225, np.hypot(a, b - 0.225), np.abs(a)) - 0.140
    frame = np.maximum(np.maximum(arch, -arch - 0.032), 0.045 - b)
    # Its bars, sharpened at the foot, and the bands across them.
    k = np.abs(((a + 0.027) / 0.054) % 1.0 - 0.5) * 0.054
    bars = np.maximum(np.maximum(k - 0.0105, 0.35 * (k - (b - 0.0))), arch)
    bands = np.maximum(np.abs(((b - 0.045) / 0.075) % 1.0 - 0.5) * 0.075 - 0.0075, np.maximum(arch, 0.06 - b))
    return np.maximum(np.minimum(np.minimum(frame, bars), bands), 0.009 + 0.035 * np.clip(z + 0.19, 0, 0.4) - np.abs(x - split))


def three_fangs(x, z):
    """Metres outside (+) or inside (-) three curved fangs hanging from (0, 0), the middle one longest."""
    out = 9.0
    for x0, n in ((-0.068, 0.17), (0.0, 0.26), (0.068, 0.17)):
        k = np.clip(-z / n, 0, 1.2)
        out = np.minimum(out, np.maximum(np.maximum(np.abs(x - x0 * (1 - 0.25 * k ** 2)) - 0.029 * np.clip(1 - k, 0, 1) ** 0.75, z), -z - n))
    return np.minimum(out, np.maximum(np.abs(x) - 0.108, np.abs(z - 0.020) - 0.007))


def banner_paint(p, P, x, z, edge, hem, sign):
    """The banner's dye, its toothed border along `edge` (metres in from the side) and over `hem`, and in pitch the `sign` (metres outside it)."""
    w = 0.040
    side = (edge > 0.010) & (edge < 0.010 + w)
    low = (hem > 0.0) & (hem < 0.055) & (edge > 0.010)
    p.put((side | low), 0x5a5a5a, 0.95)
    p.put(side & ~low & fangs(z / 0.046, (edge - 0.010) / w), TEAM_LIGHT, 0.95)
    p.put(low & fangs(x / 0.050, hem / 0.055), TEAM_LIGHT, 0.95)
    worn = noise(P, 55) + 0.5 * noise(P, 170)
    return p.put(sm(0.004, -0.003, sign + 0.003 * noise(P, 90)) * (worn < 0.95), 0x2f2c2c, 0.93)


CLOTH_U = 12
TATTER = np.array([0.085, 0.0, 0.055, 0.105, 0.015, 0.075, -0.02, 0.05, 0.115, 0.02, 0.07, 0.0, 0.10])


def loin(u, v, fine):
    """The war skirt in front."""
    a, z = u * 2 - 1, 1.10 - 0.70 * v
    spread = np.interp(v, [0, 0.25, 1], [0.80, 0.86, 0.80])
    d = 0.030 + 0.022 * sm(0.05, 0.6, v) * (0.5 + 0.5 * np.cos(4 * PI * a + 0.9 + 1.5 * v))
    if fine:
        d = d + 0.007 * noise2(a * 6, z * 3, 5) + 0.004 * noise2(a * 16 + z * 4, z * 5, 8) + 0.005 * np.cos(34 * a) * sm(0.25, 0.02, v)
    rag = np.interp(u, np.linspace(0, 1, CLOTH_U + 1), TATTER)
    return skirt_at(a * spread, z + rag * sm(0.72, 1.0, v), d)


def paint_loin(u, v, P, N):
    a, z = u * 2 - 1, 1.10 - 0.70 * v
    x = a * 0.225
    p = Paint(u.shape, 0xeeeeee)
    banner_paint(p, P, x, z, (1 - np.abs(a)) * 0.225, z - 0.555, 1.15 * three_fangs(x / 1.15, (z - 0.945) / 1.15))
    cloth(p, P, 0.07)
    wave = np.cos(4 * PI * a + 0.9 + 1.5 * v)
    p.mul(1 - 0.30 * sm(0.0, -1.0, wave) * sm(0.05, 0.6, v))
    p.put(sm(0.8, 1.3, noise(P, 13) + 0.5 * noise(P, 45)), 0x6d675c, 0.35)
    return p.put(sm(0.62, 0.42, z + 0.11 * noise2(a * 5, z * 6, 2) + 0.05 * noise2(a * 30, z * 16, 8)), MUD, 0.60).c


add('loin', loin, CLOTH_U, [0, 0.14, 0.30, 0.48, 0.66, 0.82, 1.0], (250, 370), paint_loin, robe_weights, closed=False, team=True, axis=INSIDE)

# ---- iron tassets at his hips: three lames each, the left one longer


def tasset(side, z1):
    def fn(u, v, fine):
        t = side * (0.98 + u * 1.00)
        k = v * 3
        step = np.minimum(k - np.floor(np.minimum(k, 2.999)), 1.0)
        d = 0.018 + 0.014 * step + 0.014 * np.sin(PI * u)
        z = 1.085 - (1.085 - z1) * v - 0.022 * np.sin(PI * u) * v
        if fine:
            d = d + 0.0035 * studs(u * 0.21 + 0.004, (step - 0.22) * 0.11, 0.0075, 0.042) + 0.003 * noise2(u * 5, v * 9, 3)
        return skirt_at(t, z, d)

    def paint(u, v, P, N):
        k = v * 3
        step = k - np.floor(np.minimum(k, 2.999))
        p = metal(Paint(u.shape, 0x53555c), P, N, 0.8, 0.34)
        p.mul(0.58 + 0.42 * sm(0.0, 0.5, step))
        p.put(studs(u * 0.21 + 0.004, (step - 0.22) * 0.11, 0.0075, 0.042), WORN, 0.7)
        p.put(step > 0.92, WORN, 0.4)
        p.put(np.minimum(u, 1 - u) < 0.035, WORN, 0.4)
        return p.put((step < 0.05) & (v > 0.1), SOOT, 0.85).c
    return fn, paint


LAMES = [0, 0.32, 0.34, 0.655, 0.675, 1.0]
for nm, s, low in (('tasset_L', 1, 0.66), ('tasset_R', -1, 0.74)):
    f, pt = tasset(s, low)
    add(nm, f, 5, LAMES, (120, 170), pt, robe_weights, closed=False, axis=INSIDE)

# ---- belt: a wide band of hide, an iron ram's-head plate


def belt(u, v, fine):
    t = turn(u)
    z = 1.045 + 0.135 * v
    d = np.interp(v, [0, 0.12, 0.88, 1.0], [0.020, 0.046, 0.046, 0.012])
    if fine:
        d = d + 0.003 * noise2(t * 9, v * 4, 3) - 0.004 * (np.abs(np.abs(v - 0.5) - 0.30) < 0.025)
    return skirt_at(t, z, d)


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, 0x6a4830), P)
    s = turn(u) * 0.215
    p.put((np.abs(v - 0.5) < 0.24) & fangs(s / 0.062, (v - 0.26) / 0.48), LEATHER_DARK, 0.85)
    p.put(np.abs(np.abs(v - 0.5) - 0.31) < 0.03, LEATHER_DARK, 0.8)
    return p.put(np.abs(v - 0.5) > 0.44, 0x9a7a55, 0.45).c


add('belt', belt, 20, [0, 0.12, 0.88, 1.0], (400, 64), paint_belt, lambda p: bc.trunk_weights(Vector((p.x, p.y, 1.09))))


def paint_buckle(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - 1.110
    p = metal(Paint(u.shape, 0x7a7c82), P, N, 1.0, 0.22)
    r = np.maximum(np.abs(x) / 0.084, np.abs(z) / 0.064)
    p.put(np.abs(r - 0.76) < 0.045, SOOT, 0.7)
    for i in (-1, 1):
        for j in (-1, 1):
            q = np.hypot(x - i * 0.070, z - j * 0.052)
            p.put(q < 0.0095, SOOT, 0.6).put(q < 0.0070, 0xd0cec6, 0.9)
    q = np.hypot(x, z)
    return p.put(q < 0.031, SOOT, 0.75).put(q < 0.025, metal(Paint(u.shape, 0x9a9ba0), P, N, 1.0, 0.1).c).c


add('buckle', slab((0, -0.212, 1.110), (0.086, 0.022, 0.066), 5.0), 12, SLAB_V, (130, 90), paint_buckle, lambda p: bc.trunk_weights(Vector((0, 0, 1.10))))

# ================================================================ the banner down his back
CAPE_U = 14
RAGS = np.array([0.02, 0.13, 0.0, 0.07, 0.20, 0.03, 0.10, -0.03, 0.05, 0.16, 0.0, 0.27, 0.09, 0.02, 0.12])
CAPE_X = profile([(0, 0.265), (0.18, 0.262), (0.5, 0.292), (1.0, 0.365)])


def cape_xz(u, v):
    s = 2 * u - 1
    return s * CAPE_X(v)[0], 1.60 - 1.09 * v


def cape(u, v, fine):
    s = 2 * u - 1
    x, z = cape_xz(u, v)
    fold = np.cos(5 * PI * s + 0.6 + 1.2 * np.sin(2.4 * v))
    y = np.interp(v, [0, 0.10, 0.30, 0.45, 1.0], [0.190, 0.222, 0.232, 0.252, 0.430]) - (0.095 + 0.03 * v) * s ** 2 + 0.024 * fold * sm(0.05, 0.7, v)
    sag = 0.035 * (1 - s ** 2) * sm(0.5, 0.0, v)
    if fine:
        y = y + 0.008 * noise2(s * 6, z * 2.4, 11) + 0.004 * noise2(s * 18 + z * 4, z * 6, 7) + 0.004 * np.cos(12 * PI * s) * sm(0.35, 0.05, v)
    rag = np.interp(u, np.linspace(0, 1, CAPE_U + 1), RAGS)
    return xyz(x, y, z - sag + rag * sm(0.74, 1.0, v))


def paint_cape(u, v, P, N):
    s = 2 * u - 1
    x, z = cape_xz(u, v)
    p = Paint(u.shape, 0xeeeeee)
    edge = (1 - np.abs(s)) * CAPE_X(v)[0]
    banner_paint(p, P, x, z, edge, z - 0.695, 1.30 * broken_gate(x / 1.30, (z - 1.080) / 1.30))
    cloth(p, P, 0.07)
    fold = np.cos(5 * PI * s + 0.6 + 1.2 * np.sin(2.4 * v))
    p.mul(1 - 0.30 * sm(0.0, 1.0, fold) * sm(0.05, 0.7, v))
    # Slashes and burnt holes.
    for hx, hz, r in ((0.17, 0.80, 0.017), (-0.20, 1.22, 0.013), (-0.10, 0.60, 0.015), (0.215, 1.30, 0.010)):
        q = np.hypot(x - hx, (z - hz) * 0.6) + 0.006 * noise(P, 60)
        p.put(sm(r * 2.2, r, q), 0x4a4038, 0.7).put(q < r, 0x201a18)
    p.put(sm(0.8, 1.3, noise(P, 11) + 0.5 * noise(P, 45)), 0x6d675c, 0.35)
    return p.put(sm(0.70, 0.44, z + 0.13 * noise2(s * 6, z * 5, 2) + 0.05 * noise2(s * 40, z * 16, 8)), MUD, 0.60).c


def cape_weights(p):
    """Loose from the chest down to the thighs, and swept back by the shins so that no heel comes through it."""
    left, shin = bc.smooth(-0.16, 0.16, p.x), 0.62 * bc.smooth(0.76, 0.46, p.z)
    legs = {'thigh_L': left * (1 - shin), 'shin_L': left * shin, 'thigh_R': (1 - left) * (1 - shin), 'shin_R': (1 - left) * shin}
    return bc.blend(bc.trunk_weights(p), legs, 0.70 * bc.smooth(1.10, 0.62, p.z))


add('cape', cape, CAPE_U, [0, 0.07, 0.16, 0.30, 0.45, 0.60, 0.74, 0.86, 1.0], (400, 460), paint_cape, cape_weights, closed=False, team=True, axis=lambda P: np.array([0, -0.6, 1.0]))

# ================================================================ the yoke
# ---- its shoulder plates, round from the front (0) by his left to the back (1): inner rim, crest, shoulder, lower edge
PLATE = np.array([
    [(0.000, -0.128, 1.485), (0.000, -0.176, 1.488), (0.000, -0.206, 1.455), (0.000, -0.205, 1.392)],
    [(0.080, -0.112, 1.500), (0.115, -0.165, 1.522), (0.140, -0.208, 1.492), (0.142, -0.204, 1.418)],
    [(0.128, -0.050, 1.535), (0.215, -0.112, 1.618), (0.310, -0.150, 1.578), (0.330, -0.150, 1.480)],
    [(0.138, 0.020, 1.555), (0.250, 0.010, 1.668), (0.385, -0.010, 1.630), (0.425, -0.010, 1.520)],
    [(0.120, 0.090, 1.570), (0.220, 0.130, 1.672), (0.330, 0.150, 1.630), (0.365, 0.155, 1.510)],
    [(0.060, 0.122, 1.580), (0.110, 0.175, 1.650), (0.170, 0.215, 1.600), (0.180, 0.222, 1.470)],
    [(0.000, 0.128, 1.585), (0.000, 0.180, 1.640), (0.000, 0.222, 1.590), (0.000, 0.232, 1.440)]])
_full = np.concatenate([(PLATE * [-1, 1, 1])[:0:-1], PLATE])
plate_at = patch(np.moveaxis(_full, 0, 1), round_=True)


def plates(u, v, fine):
    P = plate_at(u, v, fine)
    if fine:
        e = np.abs(np.abs(u - 0.5) - np.array(0.13))
        up = 0.004 * studs(u * 2.0, (v - 0.80) * 0.25, 0.010, 0.0667) + 0.006 * sm(0.90, 0.93, v) + 0.004 * noise2(np.abs(u - 0.5) * 16, v * 4, 3)
        up = up - 0.006 * gauss(e, 0.004) - 0.006 * gauss(v - 0.38, 0.018)
        P = P + up[..., None] * np.array([0, 0, 1.0]) + up[..., None] * (P * np.array([1, 1, 0])) * 3
    return P


def plate_weights(p):
    side = 'L' if p.x > 0 else 'R'
    return bc.blend({'spine': 1.0}, {f'upperArm_{side}': 1.0}, 0.34 * bc.smooth(0.20, 0.40, abs(p.x)))


def paint_plates(u, v, P, N):
    p = metal(Paint(u.shape, IRON), P, N, 1.0, 0.22)
    s = u * 2.0
    p.put((v > 0.52) & (v < 0.72) & fangs(s / 0.0833, (v - 0.52) / 0.20), SOOT, 0.60)
    p.put(np.abs(np.abs(v - 0.62) - 0.115) < 0.010, SOOT, 0.6)
    r = studs(s, (v - 0.80) * 0.25, 0.010, 0.0667)
    p.put(studs(s, (v - 0.80) * 0.25 + 0.003, 0.015, 0.0667), SOOT, 0.5).put(r, WORN, 0.8)
    p.put(sm(0.4, 1.0, noise2(s * 16, v * 1.5, 9)) * sm(0.78, 0.86, v), 0x5d3521, 0.5)
    p.put(gauss(v - 0.38, 0.012) + gauss(np.abs(np.abs(u - 0.5) - 0.13), 0.003), SOOT, 0.75)
    p.put(v > 0.925, WORN, 0.45)
    return p.put(sm(0.10, 0.0, v), SOOT, 0.7).c


add('plates', plates, [0, 0.0833, 0.125, 0.1667, 0.21, 0.25, 0.29, 0.3333, 0.375, 0.4167, 0.46, 0.5, 0.54, 0.5833, 0.625, 0.6667, 0.71, 0.75, 0.79, 0.8333, 0.875, 0.9167, 1.0],
    [0, 0.33, 0.52, 0.76, 1.0], (460, 150), paint_plates, plate_weights, axis=lambda P: np.array([0, 0.02, 1.42]))

# ---- its beam: an ox yoke, humped over each shoulder and bowed round the neck, bound in straps
BEAM_X = [(-0.400, 0.092, 1.655), (-0.33, 0.100, 1.682), (-0.23, 0.115, 1.688), (-0.12, 0.150, 1.640), (0, 0.170, 1.616)]
BEAM_R = [(0.074, 0.076), (0.068, 0.076), (0.066, 0.076), (0.052, 0.058), (0.046, 0.050)]
BEAM = BEAM_X + [(-x, y, z) for x, y, z in BEAM_X[-2::-1]]
STRAPS = (0.040, 0.300, 0.700, 0.960)


def beam_band(v):
    return sum(sm(0.024, 0.020, np.abs(v - s)) for s in STRAPS)


_beam = tube(BEAM, BEAM_R + BEAM_R[-2::-1], (0, 0, 1), sup=4.0)


def beam_d(u, v, P, fine):
    d = 0.009 * beam_band(v) - 0.03 * sm(0.010, 0.0, np.minimum(v, 1 - v))
    if fine:
        d = d + 0.003 * noise(P, 30) + 0.002 * noise(P, 80) + 0.005 * beam_studs(u, v)
    return d


def beam_studs(u, v):
    return sum(sm(1.0, 0.45, np.hypot(((u * 8) % 1.0 - 0.5) * 0.055, (v - s) * 0.98) / 0.011) for s in STRAPS)


def paint_beam(u, v, P, N):
    p = metal(Paint(u.shape, 0x686a70), P, N, 1.0, 0.36)
    b = beam_band(v)
    p.put(b, 0x34353a, 0.6)
    p.put(sum(gauss(np.abs(v - s) - 0.024, 0.0035) for s in STRAPS), SOOT, 0.8)
    p.put(beam_studs(u, v), WORN, 0.85)
    # Blows it has taken for him.
    for x0, k in ((0.29, 1.1), (0.16, -0.7), (-0.27, -1.3), (-0.20, 0.6)):
        off = P[..., 0] - x0 - k * (P[..., 1] - 0.10) * 0.5
        p.put((np.abs(off) < 0.004) & (N[..., 2] > 0.35), 0xd4d2ca, 0.8).put((np.abs(off + 0.005) < 0.002) & (N[..., 2] > 0.3), SOOT, 0.8)
    return p.c


BEAM_V = [0, 0.016, 0.018, 0.064, 0.066, 0.17, 0.276, 0.278, 0.322, 0.324, 0.41, 0.5, 0.59, 0.676, 0.678, 0.722, 0.724, 0.83, 0.934, 0.936, 0.982, 0.984, 1.0]
add('beam', displaced(_beam, beam_d), 8, BEAM_V, (150, 420), paint_beam, SPINE)

# ---- its tusks: the left whole, the right broken and shod with iron


def tusk_paint(ring_v=0.0, broken=False, k=1.0):
    def paint(u, v, P, N):
        p = Paint(u.shape, BONE)
        p.put(sm(0.0, -0.8, noise2(u * 14 + 0.5 * np.sin(v * 9), v * 2.5, 3)), 0x9b7f50, 0.55)
        p.put(sm(0.55, 0.0, v), 0x8a6a3e, 0.65)
        p.put(sm(0.22, 0.0, v), BONE_DARK, 0.7)
        p.put(np.abs(np.sin(v * 34 * k + 0.6 * noise2(u * 5, v * 3, 5))) < 0.10, BONE_DARK, 0.28)
        p.put(noise2(u * 26, v * 5, 8) > 1.0, 0x4b3720, 0.75)
        p.mul(1 + 0.12 * N[..., 2])
        p.put(sm(0.72, 1.0, v), 0xf0e6c6, 0.5)
        if broken:
            # Shod with iron where it broke, and a crack running back from there.
            crack = np.abs(u - 0.80 - 0.05 * noise2(v * 14, 0 * v, 4)) < 0.022 * sm(0.25, 0.6, v)
            p.put(crack & (v > 0.25), SOOT, 0.8)
            p.put(v > 0.62, metal(Paint(u.shape, 0x6e7077), P, N, 1.0, 0.25).c).put(np.abs(v - 0.625) < 0.012, SOOT, 0.8)
            p.put(studs(u * 0.2, (v - 0.68) * 0.4, 0.010, 0.0667), WORN, 0.8)
        elif ring_v:
            p.put(np.abs(v - ring_v) < 0.045, IRON, 1.0).put(np.abs(v - ring_v - 0.012) < 0.010, WORN, 0.6).put(np.abs(np.abs(v - ring_v) - 0.05) < 0.007, SOOT, 0.8)
        return p.c
    return paint


HORN = [(0.370, 0.092, 1.652), (0.470, 0.088, 1.640), (0.580, 0.066, 1.652), (0.668, 0.028, 1.716), (0.700, -0.010, 1.824)]
add('horn_L', tube(HORN, [(0.060, 0.062), (0.066, 0.068), (0.054, 0.055), (0.033, 0.034), (0.001, 0.001)], (0, 0, 1), ridges=0.022, n_ridges=4), 9, [0, 0.16, 0.36, 0.56, 0.76, 0.90, 1.0], (120, 200), tusk_paint(), SPINE, ao=0.6)
STUMP = [(0.370, 0.092, 1.652), (0.455, 0.088, 1.636), (0.545, 0.070, 1.638), (0.625, 0.038, 1.676), (0.672, 0.008, 1.752)]
add('horn_R', right(tube(STUMP, [(0.058, 0.060), (0.063, 0.065), (0.053, 0.054), (0.036, 0.037), (0.001, 0.001)], (0, 0, 1), ridges=0.022, n_ridges=4)), 9, [0, 0.16, 0.36, 0.56, 0.76, 0.90, 1.0], (120, 170), tusk_paint(0.80, True),
    SPINE, ao=0.6)
# ================================================================ chains


def link(c, a, b, half=0.030, wide=0.017, r=0.0062):
    """One link: long along `a`, wide along `b`."""
    c, a, b = np.array(c, float), np.array(a, float), np.array(b, float)
    a = a / np.linalg.norm(a)
    b = b - a * (a @ b)
    b = b / np.linalg.norm(b)
    n = np.cross(a, b)

    def fn(u, v, fine):
        th, ph = v * 2 * PI, u * 2 * PI
        o = np.cos(th)[..., None] * a * half + np.sin(th)[..., None] * b * wide
        w = np.cos(th)[..., None] * a + np.sin(th)[..., None] * b
        return c + o + r * (np.cos(ph)[..., None] * w + np.sin(ph)[..., None] * n)
    return fn, c


def paint_link(u, v, P, N):
    return metal(Paint(u.shape, 0x8b8c90), P, N, 1.1, 0.30).c


def chain(name, path, n, weights, face=(0, -1, 0), **k):
    c = CubicSpline(np.linspace(0, 1, len(path)), np.array(path, float))
    s = np.linspace(0, 1, 400)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c(s), axis=0), axis=1))])
    step = d[-1] / n
    for i in range(n):
        t = np.interp((i + 0.5) * step, d, s)
        a = c(t, 1)
        side = np.cross(a, face)
        b = side if i % 2 == 0 else np.array(face, float) + 0.35 * side / np.linalg.norm(side)
        fn, centre = link(c(t), a, b, step * 0.62, 0.017)
        add(f'{name}{i}', fn, 4, 6, (22, 44), paint_link, weights, axis=lambda P, cc=centre: P * 0 + cc, ao=0.5, **k)


# It would face out of each link's own middle; a torus needs the ring's core instead, so the axis is the mean of each small ring.
def chain_axis_fix():
    for p in M.pieces:
        if p.fn.__qualname__.startswith('link.'):
            u, v = np.meshgrid(np.linspace(0, 1, 41), np.linspace(0, 1, 41))
            P = p.fn(u, v, False)
            p.sign = 1.0
            if (p.normals(u, v, False) * (P - P[:, :-1].mean(1, keepdims=True))).sum(-1).mean() < 0:
                p.sign = -1.0


chain('chest', [(0.150, -0.222, 1.440), (0.105, -0.228, 1.330), (0.0, -0.214, 1.262), (-0.110, -0.228, 1.335), (-0.155, -0.222, 1.440)], 9, SPINE)
chain('drop', [(-0.415, 0.060, 1.590), (-0.418, 0.055, 1.500), (-0.415, 0.055, 1.400)], 4, SPINE)
chain_axis_fix()

# ================================================================ arms


def paint_arm(u, v, P, N):
    x = P[..., 0]
    p = hide(u, v, P, N)
    front, up = -N[..., 1], N[..., 2]
    ang = u * 2 * PI
    p.put(gauss(x - 0.47, 0.05) * 0.5, HIDE_DARK, 0.5)
    p.put(sm(-0.2, -0.9, up) * 0.5, HIDE_DARK, 0.6)
    p.put(sm(0.3, 0.9, up) * gauss(x - 0.33, 0.07), HIDE_LIGHT, 0.4)
    # Chalk bars round the upper arm, flaking.
    flake = noise(P, 60) + 0.5 * noise(P, 170) < 0.75
    for x0 in (0.372, 0.400, 0.428):
        p.put((np.abs(x - x0 - 0.006 * np.sin(ang * 3)) < 0.0085) & (front > -0.5) & flake, CHALK, 0.75)
    a = (P[..., 2] - 1.545)
    b = x - 0.305
    return scar(p, np.where(front > -0.2, a * 0.8 - b * 0.6, 9), a * 0.6 + b * 0.8, 0.055, 0.005).c


def arm_d(u, v, P, fine):
    x = P[..., 0]
    a = u * 2 * PI
    # Biceps under, triceps behind, a cut between them and the shoulder.
    d = 0.010 * gauss(x - 0.36, 0.05) * np.abs(np.cos(a)) + 0.008 * gauss(x - 0.60, 0.05) * np.abs(np.cos(a - 0.5))
    if fine:
        d = d - 0.006 * gauss(x - 0.30 - 0.025 * np.cos(a * 2), 0.010) - 0.005 * gauss(np.sin(a), 0.12) * gauss(x - 0.38, 0.05)
        d = d + 0.003 * noise2(u * 6 + 2 * np.sin(x * 20), x * 30, 5) + 0.003 * gauss(np.sin(a * 1 + x * 14), 0.10) * sm(0.36, 0.42, x)
    return d


ARM = displaced(tube([(0.105, 0.010, 1.485), (0.19, 0.008, 1.500), (0.27, 0.002, 1.512), (0.36, 0, 1.522), (0.44, 0, 1.522), (0.50, 0.002, 1.52), (0.58, 0, 1.522), (0.68, 0, 1.522), (0.775, 0, 1.524)],
                     [(0.050, 0.055), (0.092, 0.094), (0.103, 0.096), (0.096, 0.086), (0.080, 0.074), (0.070, 0.068), (0.088, 0.080), (0.070, 0.064), (0.040, 0.036)], (0, 0, 1)), arm_d)
add('arm', ARM, 10, [0, 0.10, 0.22, 0.34, 0.45, 0.53, 0.60, 0.70, 0.85, 1.0], (190, 220), paint_arm, arm_weights, mirror=True)


def bracer(u, v, fine):
    a = u * 2 * PI
    x = 0.545 + 0.200 * v
    r = np.interp(v, [0, 0.10, 0.20, 0.75, 0.88, 1.0], [0.092, 0.113, 0.103, 0.082, 0.086, 0.066])
    r = r + 0.012 * gauss(np.sin(a / 1 - 0.0) - 1, 0.5) * sm(0.3, 0.0, v)
    if fine:
        r = r + 0.004 * studs(a * 0.09, (v - 0.075) * 0.2, 0.009, 0.0471) + 0.003 * noise2(np.cos(a) * 3, v * 5 + np.sin(a) * 3, 3) - 0.005 * (np.abs(v - 0.50) < 0.012)
    return xyz(x - 0.030 * np.sin(a) * sm(0.35, 0.0, v), r * np.cos(a), 1.522 + 0.94 * r * np.sin(a))


def paint_bracer(u, v, P, N):
    a = u * 2 * PI
    p = metal(Paint(u.shape, 0x62646b), P, N, 1.0, 0.26)
    p.put((v > 0.20) & (v < 0.42) & fangs(u * 9, (v - 0.21) / 0.20), SOOT, 0.6)
    p.put(np.abs(v - 0.165) < 0.018, SOOT, 0.7).put(np.abs(v - 0.50) < 0.010, SOOT, 0.7).put(np.abs(v - 0.82) < 0.012, SOOT, 0.6)
    p.put(studs(a * 0.09, (v - 0.075) * 0.2, 0.009, 0.0471), WORN, 0.85)
    p.put(v > 0.93, WORN, 0.4)
    for x0, k in ((0.60, 0.3), (0.72, -0.5), (0.30, 0.4)):
        p.put((np.abs(u - x0 - k * (v - 0.6)) < 0.005) & (np.abs(v - 0.65) < 0.12), 0xd4d2ca, 0.8)
    return p.c


add('bracer', bracer, 10, [0, 0.10, 0.20, 0.75, 0.88, 1.0], (170, 110), paint_bracer, bc.rigid('forearm_L'))


def wrap(u, v, fine):
    a = u * 2 * PI
    x = 0.590 + 0.155 * v
    r = np.interp(v, [0, 0.08, 0.6, 1.0], [0.078, 0.094, 0.082, 0.058])
    if fine:
        r = r + 0.004 * np.abs(np.sin((v * 5 + u) * PI)) ** 0.5 + 0.002 * noise2(u * 12, v * 12, 4)
    return xyz(x, r * np.cos(a), 1.522 + 0.94 * r * np.sin(a))


def paint_wrap(u, v, P, N):
    p = leather(Paint(u.shape, 0x745338), P)
    q = np.abs(np.sin((v * 5 + u) * PI))
    p.put(sm(0.30, 0.05, q), LEATHER_DARK, 0.85)
    m = np.abs(v - 0.50) < 0.13
    p.put(m, metal(Paint(u.shape, 0x6a6c72), P, N, 1.0, 0.3).c)
    p.put(np.abs(np.abs(v - 0.50) - 0.13) < 0.015, SOOT, 0.8)
    return p.put(studs(u * 0.52, (v - 0.5) * 0.155, 0.010, 0.0867), WORN, 0.85).c


add('wrap', right(wrap), 9, [0, 0.08, 0.5, 1.0], (120, 80), paint_wrap, right_weights(bc.rigid('forearm_L')))


def paint_hand(u, v, P, N):
    p = hide(u, v, P, N)
    p.put(sm(0.3, 0.9, N[..., 2]) * 0.5, HIDE_DARK, 0.4)
    nail = sm(0.80, 0.84, v) * (P[..., 2] < 1.52)
    return p.put(nail, 0x2b241b, 0.9).c


M.hands(paint_hand, size=1.27, texels=0.95)

# ================================================================ legs


def paint_trouser(u, v, P, N):
    z = P[..., 2]
    p = leather(Paint(u.shape, TROUSER), P, 1.2)
    p.put(sm(0.3, 1.1, fbm(P + 4, 12)), 0x33261a, 0.5)
    s = np.abs(np.sin(u * 2 * PI + 0.4))
    p.put(gauss(np.cos(u * 2 * PI), 0.05), LEATHER_DARK, 0.8)
    p.put(stitches(z * 55, np.abs(np.cos(u * 2 * PI)) - 0.13, 0.035), 0xa58a60, 0.7)
    return dirt(p, P, 0.62, MUD, 0.5).c


add('trouser', displaced(tube([(0.100, 0, 0.93), (0.106, 0, 0.80), (0.110, -0.004, 0.64), (0.114, -0.004, 0.54), (0.114, 0.000, 0.44), (0.112, 0.002, 0.37)],
                              [(0.074, 0.076), (0.098, 0.104), (0.094, 0.100), (0.098, 0.106), (0.098, 0.106), (0.076, 0.084)], (0, -1, 0)),
                         lambda u, v, P, fine: 0.007 * noise2(u * 8, P[..., 2] * 20, 4) + 0.006 * np.cos(P[..., 2] * 130 + 2 * np.sin(u * 2 * PI)) * sm(0.56, 0.44, P[..., 2]) if fine else 0 * u),
    10, [0, 0.35, 0.55, 0.72, 0.88, 1.0], (170, 170), paint_trouser, bc.leg_weights, mirror=True)


def boot_d(u, v, P, fine):
    z = P[..., 2]
    plate = sm(-0.10, -0.35, P[..., 1] / 0.09 + 0.25 * (z < 0) + 0)
    d = 0.0
    if fine:
        d = 0.004 * noise2(u * 8, z * 14, 8) + 0.004 * greave(P) + 0.004 * np.cos(z * 160) * (1 - greave(P)) * sm(0.24, 0.14, z)
    return d + 0 * u


def greave(P):
    """The iron plate on the shin."""
    y, z = P[..., 1], P[..., 2]
    return sm(-0.030, -0.040, y - 0.01) * sm(0.105, 0.115, z)


def paint_boot(u, v, P, N):
    y, z = P[..., 1], P[..., 2]
    p = leather(Paint(u.shape, 0x4e3626), P)
    p.put(sm(0.345, 0.375, z), 0x8a6d49, 0.7)
    g = greave(P)
    m = metal(Paint(u.shape, 0x64666d), P, N, 1.0, 0.30)
    m.put(np.abs(P[..., 0] - 0.112) < 0.0035, WORN, 0.6)
    m.put(np.abs(z - 0.250) < 0.004, SOOT, 0.7)
    for zz in (0.14, 0.235, 0.265, 0.355):
        q = np.hypot(np.abs(P[..., 0] - 0.112) - 0.052, z - zz)
        m.put(q < 0.009, WORN, 0.8)
    p.put(g, m.c).put(gauss(y - 0.01 + 0.035, 0.005) * (z > 0.10), SOOT, 0.8)
    for zz in (0.19, 0.31):
        p.put((np.abs(z - zz) < 0.013) * (1 - g), LEATHER_DARK, 0.8)
    return dirt(p, P, 0.26, MUD, 0.6).c


add('boot', displaced(tube([(0.112, 0.000, 0.415), (0.112, 0.000, 0.385), (0.112, 0.008, 0.28), (0.108, 0.006, 0.16), (0.104, 0.000, 0.055)],
                           [(0.100, 0.108), (0.108, 0.118), (0.090, 0.104), (0.070, 0.082), (0.066, 0.078)], (0, -1, 0)), boot_d),
    12, [0, 0.10, 0.36, 0.68, 1.0], (180, 160), paint_boot, bc.leg_weights, mirror=True)


def paint_foot(u, v, P, N):
    y, z = P[..., 1], P[..., 2]
    p = leather(Paint(u.shape, 0x4e3626), P)
    cap = sm(-0.122, -0.130, y)
    m = metal(Paint(u.shape, 0x6e7077), P, N, 1.0, 0.30)
    p.put(cap, m.c).put(gauss(y + 0.124, 0.005), SOOT, 0.8)
    p.put(studs(P[..., 0] + 0.010, y + 0.142, 0.0085, 0.030) * (N[..., 2] > 0.2), WORN, 0.8)
    p.put((np.abs(y + 0.050) < 0.014) & (z > 0.03), LEATHER_DARK, 0.75)
    p.put(sm(0.026, 0.020, z), 0x3a3b40, 0.95)
    return dirt(p, P, 0.10, MUD, 0.5).c


M.feet(paint_foot, width=1.42, length=1.12, height=1.10, size=(130, 120))

# ================================================================ head
HEAD = profile([  # v: z, half width, front, back, y of the middle
    (0.00, 1.560, 0.004, 0.004, 0.004, -0.030), (0.06, 1.563, 0.072, 0.066, 0.050, -0.028), (0.14, 1.580, 0.106, 0.098, 0.085, -0.020), (0.26, 1.612, 0.121, 0.116, 0.104, -0.014),
    (0.42, 1.656, 0.125, 0.118, 0.116, -0.010), (0.56, 1.698, 0.121, 0.112, 0.122, -0.006), (0.68, 1.732, 0.118, 0.110, 0.126, -0.004), (0.80, 1.768, 0.108, 0.088, 0.122, 0.002),
    (0.91, 1.796, 0.078, 0.056, 0.092, 0.010), (0.97, 1.808, 0.040, 0.028, 0.050, 0.016), (1.0, 1.811, 0.003, 0.003, 0.003, 0.018)])
HEAD_V = [0, 0.10, 0.22, 0.32, 0.38, 0.43, 0.48, 0.53, 0.58, 0.63, 0.68, 0.73, 0.80, 0.88, 0.95, 1.0]
EYE_X, EYE_Z = 0.047, 1.7100


def brow_z(x):
    """The lower edge of the brow: down to the nose, his left one lifted in contempt."""
    return 1.7335 - 0.014 * sm(0.055, 0.0, np.abs(x)) + 0.007 * sm(0.02, 0.06, x)


def nose_x(z):
    """The line of a nose broken twice."""
    return 0.010 * gauss(z - 1.704, 0.014) - 0.004 * gauss(z - 1.675, 0.014)


def lip_z(x):
    """The upper lip, curled on his left."""
    return 1.652 + 0.010 * sm(0.0, 0.06, x) - 0.5 * np.maximum(np.abs(x) - 0.04, 0) ** 1


def head(u, v, fine):
    z, w, f, b, yc = HEAD(v)
    t = face_angle(u)
    c = np.cos(t)
    x, y = w * np.sin(t), yc - np.where(c > 0, f, b) * c
    ax = np.abs(x)
    front = sm(0.0, 0.45, c)
    d = 0.026 * gauss(z - brow_z(x) - 0.010, 0.016) * sm(0.118, 0.075, ax)
    d = d - 0.017 * gauss(ax - EYE_X, 0.026) * gauss(z - EYE_Z, 0.015)
    nx = np.abs(x - nose_x(z))
    d = d + 0.022 * gauss(nx, 0.019) * sm(1.722, 1.695, z) * sm(1.655, 1.672, z)
    d = d + 0.012 * gauss(nx, 0.019) * gauss(z - 1.680, 0.012) + 0.011 * gauss(nx - 0.026, 0.012) * gauss(z - 1.676, 0.012)
    d = d + 0.014 * gauss(ax - 0.088, 0.026) * gauss(z - 1.690, 0.016)
    d = d + 0.010 * gauss(ax, 0.060) * gauss(z - 1.645, 0.020)
    if fine:
        g = ax - 0.036 - 0.9 * (1.690 - z)
        d = d - 0.0045 * gauss(g, 0.005) * sm(1.640, 1.655, z) * sm(1.700, 1.685, z)
        d = d - 0.004 * gauss(z - EYE_Z + 0.018 + 0.10 * (ax - EYE_X), 0.003) * gauss(ax - EYE_X, 0.022)
        for i in range(3):
            d = d - 0.0035 * gauss(z - 1.757 - 0.012 * i - 0.003 * np.sin(ax * 70 + i), 0.0026) * sm(0.085, 0.04, ax)
        d = d - 0.004 * gauss(ax - 0.011, 0.003) * gauss(z - 1.730, 0.012)
        d = d + 0.0018 * noise(xyz(x, y, z), 70) + 0.0010 * noise(xyz(x, y, z), 170)
    d = d * front
    return xyz(x * (1 + 0.5 * d / 0.12), y - d, z)


def paint_head(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    ax = np.abs(x)
    front = (np.cos(face_angle(u)) > 0.05).astype(float)
    p = hide(u, v, P, N)
    p.put(sm(1.735, 1.80, z), HIDE_LIGHT, 0.15)
    p.put(sm(1.690, 1.62, z), HIDE_DARK, 0.25)
    p.put(front * gauss(z - brow_z(x) - 0.012, 0.010) * sm(0.105, 0.075, ax), HIDE_LIGHT, 0.45)
    p.put(front * gauss(ax - 0.086, 0.022) * gauss(z - 1.692, 0.013), HIDE_LIGHT, 0.45)
    nx = np.abs(x - nose_x(z))
    p.put(front * gauss(nx, 0.010) * sm(1.715, 1.70, z) * sm(1.665, 1.675, z), HIDE_LIGHT, 0.5)
    p.put(front * gauss(nx, 0.030) * gauss(z - 1.674, 0.012), FLUSH, 0.45)
    # Sockets: deep, and dark enough for the embers in them.
    p.put(front * gauss(ax - EYE_X, 0.027) * gauss(z - EYE_Z - 0.002, 0.0135), 0x1f1614, 0.92)
    p.put(front * gauss(z - brow_z(x) + 0.002, 0.004) * sm(0.095, 0.075, ax), 0x1f1a15, 0.7)
    for i in range(3):
        p.put(front * gauss(z - 1.757 - 0.012 * i - 0.003 * np.sin(ax * 70 + i), 0.0024) * sm(0.085, 0.04, ax), HIDE_DARK, 0.7)
    g = ax - 0.036 - 0.9 * (1.690 - z)
    p.put(front * gauss(g, 0.0045) * sm(1.640, 1.655, z) * sm(1.700, 1.685, z), HIDE_DARK, 0.75)
    q = np.hypot((nx - 0.0145) / 0.0080, (z - 1.6655) / 0.0045)
    p.put(front * sm(1.25, 0.8, q), 0x1c1310, 0.9)
    # The curled lip and what shows of his teeth above the iron.
    lz = lip_z(x)
    p.put(front * gauss(z - lz - 0.004, 0.0045) * sm(0.066, 0.055, ax), 0x574540, 0.75)
    in_m = front * (z < lz) * (ax < 0.058)
    p.put(in_m, 0x1d0f0e, 0.95)
    # The nose's broken line: light down its bridge, dark beside it.
    p.put(front * gauss(nx - 0.024, 0.008) * sm(1.716, 1.700, z) * sm(1.668, 1.682, z), HIDE_DARK, 0.6)
    p.put(front * gauss(nx, 0.009) * gauss(z - 1.684, 0.012), 0xc9c4aa, 0.6)
    k = (x / 0.0155) % 1.0 - 0.5
    p.put(in_m * (z > lz - 0.013 * (1 - (2 * np.abs(k)) ** 3)) * (np.abs(k) < 0.43), 0xc4ae78)
    # Chalk: a broad bar down over his left eye, flaked, and finger strokes on the other cheek.
    flake = noise(P, 60) + 0.5 * noise(P, 170) < 0.62
    p.put(front * (np.abs(x - 0.049) < 0.0145 + 0.002 * np.sin(z * 260)) * (np.abs(z - 1.7365) < 0.062) * (np.abs(z - 1.7125) > 0.0085) * flake, CHALK, 0.82)
    for i in range(3):
        p.put(front * (np.abs(z - 1.690 + 0.0125 * i + 0.25 * (x + 0.08)) < 0.0035) * (np.abs(x + 0.085) < 0.026) * flake, CHALK, 0.75)
    # A cleaver's scar through the other brow, across the nose.
    a, b = x + 0.052, z - 1.724
    s, c = math.sin(2.35), math.cos(2.35)
    scar(p, np.where((front > 0) & (np.hypot(ax - EYE_X, (z - EYE_Z) * 1.6) > 0.017), a * s - b * c, 9), a * c + b * s, 0.056, 0.0042)
    # Embers.
    tilt = 0.24
    dx, dz = ax - EYE_X, z - EYE_Z
    ex, ez = (dx * math.cos(tilt) + dz * math.sin(tilt)) / 0.0165, (dz * math.cos(tilt) - dx * math.sin(tilt)) / 0.0072
    e = np.hypot(ex, ez)
    p.put(front * gauss(e, 1.5), 0xa02c10, 0.65)
    lens = front * (np.abs(ez) < 1 - 0.9 * ex ** 2) * (np.abs(ex) < 1.05) * (ez < 0.55)
    p.put(lens, 0xff7a1c)
    r = np.hypot(dx, dz - 0.0005) / 0.0066
    p.put(lens * sm(1.25, 0.6, r), 0xffd95a)
    p.put(lens * (r < 0.36), 0x1a0a06)
    # Stubble where the scalp is shaven.
    shaven = sm(1.762, 1.780, z + 0.06 * np.maximum(P[..., 1], 0))
    return p.put(shaven * (noise(P, 330) > 0.35), 0x2c2a26, 0.45).c


add('head', head, 26, HEAD_V, (400, 290), paint_head, head_only, ao=0.30, bump=0.75)

# ---- the plate over his cracked skull, on his right
PU, PV = (0.27, 0.455), (0.735, 0.945)


def scalp(u, v, fine):
    P = head(PU[0] + u * (PU[1] - PU[0]), PV[0] + v * (PV[1] - PV[0]), False)
    e = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
    c = np.array([0, 0.01, 1.69])
    return c + (P - c) * (1.0 + 0.085 * sm(-0.02, 0.10, e) - 0.01)[..., None]


def paint_scalp(u, v, P, N):
    p = metal(Paint(u.shape, 0x7c7e84), P, N, 1.0, 0.26)
    e = np.minimum(np.minimum(u, 1 - u) * 1.4, np.minimum(v, 1 - v))
    p.put(e < 0.04, SOOT, 0.7)
    for a in (0.14, 0.5, 0.86):
        for b in (0.15, 0.85):
            q = np.hypot((u - a) * 1.4, v - b)
            p.put(q < 0.085, SOOT, 0.6).put(q < 0.060, 0xd0cec6, 0.95)
    return p.c


add('scalp', scalp, [0, 0.12, 0.5, 0.88, 1], [0, 0.12, 0.5, 0.88, 1], (110, 80), paint_scalp, head_only, closed=False, axis=lambda P: np.array([0, 0.01, 1.69]), ao=0.4)


# ---- the iron jaw


def jaw(u, v, fine):
    """A shovel of iron from ear to ear, its chin thrust out, with a rolled lip."""
    t = (u - 0.5) * 2 * 1.95
    side = sm(0.55, 1.6, np.abs(t))
    f = sm(1.1, 0.2, np.abs(t))
    top = 1.638 + 0.068 * side - 0.004 * f
    low = 1.552 + 0.030 * side
    h = np.interp(v, [0, 0.10, 0.20, 0.60, 0.88, 1.0], [0.90, 1.0, 0.96, 0.42, 0.06, 0.0])
    z = low + (top - low) * h
    k = np.interp(v, [0, 0.10, 0.20, 0.60, 0.88, 1.0], [0.88, 1.03, 1.02, 1.07, 1.0, 0.72])
    if fine:
        k = k + 0.030 * np.clip(jaw_studs(t, v), 0, 1) - 0.035 * gauss(np.abs(t) - 0.62, 0.016) * (v > 0.2) + 0.012 * noise2(t * 3, v * 5, 4)
    sup = (np.abs(np.sin(t)) ** 2.7 + np.abs(np.cos(t)) ** 2.7) ** (-1 / 2.7)
    ry = np.where(np.cos(t) > 0, 0.134, 0.06)
    P = ring(t, 0.134 * k * sup, ry * k * sup, -0.010, z)
    P[..., 1] -= 0.024 * f * np.interp(v, [0, 0.2, 0.7, 1.0], [0.3, 0.6, 1.0, 0.6])
    return P


def jaw_studs(t, v):
    out = 0.0
    for a in (0.80, 1.18, 1.62):
        for b in (0.32, 0.80):
            out = out + sm(1.0, 0.5, np.hypot((np.abs(t) - a) * 0.13, (v - b) * 0.10) / 0.0085)
    return out


def paint_jaw(u, v, P, N):
    t = (u - 0.5) * 2 * 1.95
    p = metal(Paint(u.shape, 0x7e8087), P, N, 0.9, 0.24)
    p.put(np.abs(v - 0.22) < 0.025, SOOT, 0.75)
    p.put(gauss(np.abs(t) - 0.62, 0.016) * (v > 0.2), SOOT, 0.85)
    p.put(np.clip(jaw_studs(t, v), 0, 1), WORN, 0.9)
    # A grille of teeth punched into the chin.
    q = (t / 0.17) % 1.0 - 0.5
    slot = (np.abs(t) < 0.50) & (np.abs(q) < 0.24 - 0.20 * np.abs(v - 0.52) / 0.26) & (np.abs(v - 0.52) < 0.20)
    p.put(slot, SOOT, 0.92)
    p.put(sm(0.4, 1.0, noise2(t * 9, v * 2, 9)) * sm(0.3, 0.7, v), 0x5d3521, 0.45)
    p.put((v > 0.05) & (v < 0.17), WORN, 0.4)
    return p.put(v < 0.04, SOOT, 0.8).c


add('jaw', jaw, 14, [0, 0.10, 0.20, 0.60, 0.88, 1.0], (340, 120), paint_jaw, head_only, closed=False, axis=lambda P: np.array([0, 0.0, 1.61]), ao=0.4)
add('tusk', tube([(0.078, -0.120, 1.598), (0.116, -0.176, 1.592), (0.150, -0.196, 1.640), (0.158, -0.180, 1.705), (0.146, -0.156, 1.768)],
                 [(0.024, 0.024), (0.027, 0.027), (0.024, 0.024), (0.015, 0.015), (0.001, 0.001)], (1, 0, 0.2)), 7, [0, 0.2, 0.4, 0.62, 0.82, 1], (60, 110), tusk_paint(0.24, k=0.5), head_only, mirror=True, ao=0.4)

# ---- ears: small, torn
EAR = [(0.108, 0.012, 1.705), (0.142, 0.030, 1.722), (0.170, 0.052, 1.738), (0.190, 0.072, 1.752)]


def paint_ear(u, v, P, N):
    p = hide(u, v, P, N)
    p.put(sm(0.1, 0.8, -N[..., 1]) * sm(0.9, 0.6, v), FLUSH, 0.6)
    return p.put(np.hypot(v - 0.55, u - 0.2) < 0.07, SOOT, 0.7).c


add('ear', tube(EAR, [(0.014, 0.026), (0.012, 0.034), (0.008, 0.022), (0.001, 0.001)], (0, 0, 1)), 6, 3, (60, 60), paint_ear, head_only, mirror=True, ao=0.4)

# ---- topknot, bound in iron
HAIR = (0x2a2622, 0x0f0d0c, 0x5e564a)
add('knot', tube([(0, 0.040, 1.788), (0, 0.075, 1.803), (0, 0.112, 1.806)], [(0.034, 0.024), (0.028, 0.026), (0.025, 0.023)], (0, 0, 1)), 7, 2, (50, 30),
    lambda u, v, P, N: metal(Paint(u.shape, 0x6e7077), P, N, 1.0, 0.25).put(np.abs(v - 0.5) < 0.06, SOOT, 0.7).c, head_only, ao=0.5)
for i, (x1, y1, z1, r) in enumerate(((0.012, 0.300, 1.640, 0.030), (0.050, 0.262, 1.690, 0.020), (-0.044, 0.275, 1.660, 0.022))):
    M.lock(f'tail{i}', [(x1 * 0.2, 0.100, 1.806), (x1 * 0.6, 0.165, 1.806 - 0.004 * i), (x1 * 0.9, 0.165 + (y1 - 0.165) * 0.6, 1.775), (x1, y1, z1)],
           [(r * 0.75, r * 0.7), (r * 1.1, r), (r, r * 0.8), (0.001, 0.001)], (0, 0, 1), HAIR, sides=6, segs=4, size=(50, 80), weights=head_only, mirror=False, seed=i)

result = M.finish()
