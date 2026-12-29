"""
Generates the Keep Warden Body: a jailer of the frozen keep who never left his post. A wide, stiff hood frozen into a low roof with sagging points, over a
dull iron mask with two lit slits, and a Team-coloured greatcoat that has frozen into a bell, ice hanging from its hem.

    python art/build_warden.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('warden')
add = M.add

# ---- colours (sRGB)
HOOD = 0x4a5563
HOOD_DARK = 0x272d37
IRON = 0x8b9198
IRON_DARK = 0x3a3e45
SILVER = 0xb9c0c6
LEATHER = 0x40342d
LEATHER_DARK = 0x221c19
PADDING = 0x545a62
GLOW = 0x9fe4ff
SOOT = 0x12141a

# ================================================================ the greatcoat (Team colour): frozen into a bell of hard pleats
Z0, Z1 = 0.315, 1.585
COAT = profile([  # z: half width, half depth, y of the middle
    (0.315, 0.362, 0.322, 0.014), (0.50, 0.322, 0.282, 0.012), (0.72, 0.268, 0.226, 0.008), (0.92, 0.218, 0.176, 0.005), (1.06, 0.180, 0.140, 0.003),
    (1.14, 0.162, 0.124, 0.002), (1.19, 0.164, 0.126, 0.002), (1.28, 0.186, 0.140, 0.003), (1.40, 0.190, 0.142, 0.006), (1.48, 0.165, 0.122, 0.008),
    (1.54, 0.120, 0.090, 0.008), (1.585, 0.066, 0.066, 0.008)])
COAT_Z = np.array([Z0, 0.46, 0.64, 0.84, 1.00, 1.09, 1.165, 1.26, 1.38, 1.48, 1.54, 1.585])
PLEATS = 10


def pleat(t, z):
    """-1..1 across each pleat: a flat face and a sharp fall, since the cloth is frozen. None where the coat is buttoned over in front."""
    x = (t * PLEATS / (2 * PI) + 0.5) % 1.0
    return np.where(x < 0.75, x / 0.75, (1 - x) / 0.25) * 2 - 1


def coat_at(t, z, off=0.0):
    rx, ry, y0 = COAT(z)
    d = off + 0.036 * sm(1.08, 0.45, z) * pleat(t, z) * (0.35 + 0.65 * sm(0.15, 0.5, np.abs(t)))
    return ring(t, rx + d, ry + d, y0, z)


def coat(u, v, fine):
    t, z = turn(u), Z0 + v * (Z1 - Z0)
    d = 0.0
    if fine:
        belt = gauss(z - 1.24, 0.07) + gauss(z - 1.05, 0.08)
        d = 0.0045 * belt * np.cos(32 * t + 3 * np.sin(5 * t)) + 0.005 * noise2(t * 5, z * 4, 5) + 0.003 * noise2(t * 14, z * 20, 7)
        d = d + 0.007 * sm(0.0, 0.004, P_flap(t, z))
    return coat_at(t, z, d)


def P_flap(t, z):
    """How far (m) over the edge of the coat's crossed front a point is: the left side lies over the right."""
    rx = COAT(z)[0]
    return np.where(np.cos(t) > 0, (np.sin(t) * rx + 0.052 + 0.02 * sm(1.1, 0.4, z)), -1.0)


def paint_coat(u, v, P, N):
    t, z = turn(u), Z0 + v * (Z1 - Z0)
    p = Paint(u.shape, 0xd6d6d6)
    f = P_flap(t, z)
    edge = (f > 0.004) & (f < 0.034) & (z < 1.50)
    hem = (z > 0.385) & (z < 0.470)
    p.put(edge | hem, TEAM_DARK)
    p.put(hem & ((z < 0.391) | (z > 0.464)), TEAM_LIGHT, 0.8)
    p.put(hem & seals(u * 24, (z - 0.391) / 0.073), TEAM_LIGHT)
    p.put(edge & ~hem & (np.abs(f - 0.030) < 0.0025), TEAM_LIGHT, 0.8)
    p.put(gauss(f, 0.004) * (z < 1.52), 0x202020, 0.85)
    cloth(p, P, 0.07)
    p.mul(1 - 0.34 * sm(1.08, 0.5, z) * sm(0.1, -0.9, pleat(t, z)))
    p.put(sm(0.8, 1.3, noise(P, 12) + 0.5 * noise(P, 45)), 0x70747a, 0.35)
    # Two rows of iron buttons.
    for off in (0.052, 0.128 + 0.06 * sm(1.1, 0.5, z)):
        for zc in (1.42, 1.34, 1.26, 1.00, 0.90, 0.80):
            b = np.hypot(f - off, z - zc)
            p.put(sm(0.0155, 0.0125, b), 0x2a2a2a).put(sm(0.0115, 0.009, b), 0xb8b8b8).put(np.hypot(f - off - 0.002, z - zc - 0.003) < 0.0035, 0xffffff)
    # Frozen white from the hem up, and on the shoulders.
    k = sm(0.72, 0.30, z) * 0.62 + 0.34 * sm(1.36, 1.50, z) * sm(0.0, 0.6, N[..., 2])
    return rime(p, P, k, 0xffffff, 0xe2e2e2, 0.8).c


add('coat', coat, 40, (COAT_Z - Z0) / (Z1 - Z0), (620, 400), paint_coat, robe_weights, team=True)

# ---- the ice on its hem
LONG = np.array([0.050, 0.020, 0.085, 0.030, 0.060, 0.105, 0.025, 0.070, 0.040, 0.092, 0.030, 0.055, 0.110, 0.022, 0.075, 0.035, 0.064, 0.095, 0.028, 0.050])


def hem_ice(u, v, fine):
    t = turn(u)
    n = len(LONG)
    tooth = np.interp(u * n * 2, np.arange(2 * n + 1), np.append(np.stack([np.zeros(n), LONG], -1).ravel(), 0.0))
    top = Z0 + 0.026 + 0.012 * np.cos(9 * t)
    z = top + v * (Z0 - 0.022 - tooth - top)
    d = 0.011 - 0.008 * v + (0.002 * noise2(t * 20, v * 5, 3) if fine else 0)
    P = coat_at(t, np.maximum(z, Z0), d)
    P[..., 2] = z
    return P


add('hem_ice', hem_ice, 40, [0, 0.35, 1], (560, 40), lambda u, v, P, N: ice(Paint(u.shape, 0xffffff), P, N).put(sm(0.35, 0.0, v), 0xe4eef4, 0.8).c, robe_weights, ao=0.3)

# ================================================================ belt, buckle, chain


def ring_band(z_of_t, h, off):
    def fn(u, v, fine):
        t = turn(u)
        return coat_at(t, z_of_t(t) + h * (v - 0.5), off * (0.55 + 0.45 * np.sin(PI * v)))
    return fn


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, LEATHER), P)
    p.put(np.abs(v - 0.5) > 0.38, LEATHER_DARK, 0.8)
    p.put(np.hypot(((u * 44) % 1 - 0.5) * 0.7, v - 0.5) < 0.17, SILVER, 0.85)
    return rime(p, P, 0.35 * sm(0.5, 1.0, v)).c


add('belt', ring_band(lambda t: 1.150 - 0.010 * np.cos(t), 0.056, 0.016), 24, [0, 0.5, 1], (440, 30), paint_belt, bc.trunk_weights)


def seal_paint(radius, centre, base=IRON):
    """An iron disc cut with the order's seal."""
    def paint(u, v, P, N):
        p = metal(Paint(u.shape, base), P, N, 0.9, 0.05)
        x, z = P[..., 0] - centre[0], P[..., 2] - centre[2]
        r = np.hypot(x, z) / radius
        cut = (np.abs(r - 0.70) < 0.075) | (np.abs(r - 0.30) < 0.075) | ((r > 0.30) & (np.abs(z) / radius < 0.055))
        return p.put(cut, SOOT, 0.9).c
    return paint


def disc(centre, radius, depth):
    f = profile([(0, 0.9, 0.0), (0.3, 1.0, -0.6), (0.45, 0.93, -1.0), (1.0, 0.001, -1.0)])

    def fn(u, v, fine):
        a = u * 2 * PI
        k, y = f(v)
        return xyz(centre[0] + radius * k * np.cos(a), centre[1] + depth * y, centre[2] + radius * k * np.sin(a))
    return fn


BUCKLE = (0.0, -0.134, 1.142)
add('buckle', disc(BUCKLE, 0.050, 0.020), 12, [0, 0.3, 0.45, 1], (76, 60), seal_paint(0.047, BUCKLE), bc.trunk_weights, ao=0.6)


def chain_paint(n):
    """Links on a tube along u: flat ones and edge-on ones in turn. v goes round the tube."""
    def paint(u, v, P, N):
        s = u * n
        x = (s - np.floor(s)) * 2 - 1
        flat = np.floor(s).astype(int) % 2 == 0
        y = np.abs(((v + 0.25) * 2) % 1.0 - 0.5) * 2
        k = np.where(flat, np.maximum(gauss(np.hypot(x * 0.85, y * 1.15) - 0.72, 0.24), sm(0.45, 0.2, y) * sm(0.62, 0.8, np.abs(x))), sm(0.42, 0.16, y) * sm(1.15, 0.9, np.abs(x)))
        p = metal(Paint(u.shape, IRON), P, N, 0.8, 0.10)
        return p.put(1 - np.clip(k * 1.3, 0, 1), SOOT, 0.88).c
    return paint


def loop(z_of_t, off, r):
    def fn(u, v, fine):
        t, a = turn(u), v * 2 * PI
        P = coat_at(t, z_of_t(t), off + r * 0.8 * np.sin(a))
        P[..., 2] = P[..., 2] + r * np.cos(a)
        return P
    return fn


add('chain', loop(lambda t: 1.315 - 0.135 * np.sin(t + 0.2), 0.014, 0.0165), 20, 4, (440, 40), chain_paint(36), robe_weights, axis=lambda P: P * np.array([0.88, 0.88, 1]))

# ================================================================ the lamp at his left hip, as the ones on the keep's walls


def pinned(x, y, z):
    return lambda p: robe_weights(Vector((x, y, z)))


LAMP = np.array([0.232, -0.196, 0.845])
w_lamp = pinned(0.20, -0.16, 0.86)
LAMP_F = profile([(0, 0.001, -0.062), (0.10, 0.040, -0.062), (0.16, 0.046, -0.054), (0.22, 0.036, -0.048), (0.60, 0.040, 0.026), (0.66, 0.052, 0.030), (0.72, 0.048, 0.038), (0.90, 0.014, 0.066), (1.0, 0.001, 0.070)])


def lamp(u, v, fine):
    r, z = LAMP_F(v)
    a = u * 2 * PI + PI / 4 - 0.6
    return xyz(LAMP[0] + r * np.cos(a), LAMP[1] + r * np.sin(a), LAMP[2] + z)


def paint_lamp(u, v, P, N):
    p = metal(Paint(u.shape, IRON_DARK), P, N, 0.9, 0.12)
    x = np.abs((u * 4) % 1.0 - 0.5) * 2
    glass = (v > 0.24) & (v < 0.58) & (x < 0.74)
    k = gauss(x, 0.55) * gauss(v - 0.38, 0.13)
    p.put(glass, 0x2c6f96).put(glass * sm(0.15, 0.8, k), GLOW).put(glass * sm(0.6, 1.0, k), 0xffffff)
    return rime(p, P, 0.55 * (v > 0.66)).c


add('lamp', lamp, 4, [0, 0.10, 0.16, 0.22, 0.60, 0.66, 0.72, 0.90, 1.0], (90, 90), paint_lamp, w_lamp, ao=0.15, bump=0.4)
add('lamp_strap', tube([(0.150, -0.118, 1.140), (0.186, -0.152, 1.06), (0.226, -0.190, 0.98), tuple(LAMP + [0, 0, 0.066])], [(0.007, 0.007)] * 4, (0, 1, 0.2)), 4, 3, (16, 60),
    lambda u, v, P, N: metal(Paint(u.shape, IRON), P, N, 0.8, 0.1).put(((v * 9) % 1) < 0.3, SOOT, 0.8).c, robe_weights)

# ================================================================ sleeves and gloves
SLEEVE = profile([  # x: half depth, half height, z of the middle
    (0.12, 0.066, 0.062, 1.515), (0.22, 0.073, 0.070, 1.518), (0.34, 0.066, 0.063, 1.520), (0.48, 0.060, 0.058, 1.520), (0.60, 0.064, 0.062, 1.518), (0.66, 0.068, 0.066, 1.516)])


def sleeve(u, v, fine):
    x = 0.12 + v * 0.54
    a, b, z = SLEEVE(x)
    ang = u * 2 * PI
    d = 0.005 * np.cos(x * 55) * gauss(x - 0.48, 0.09)
    if fine:
        d = d + 0.006 * noise2(x * 26 + 2 * np.sin(ang), 3 * np.cos(ang), 4) + 0.003 * np.cos(x * 90 + 3 * np.sin(ang)) * gauss(x - 0.49, 0.10)
    return xyz(x, (a + d) * np.cos(ang), z + (b + d) * np.sin(ang))


def paint_sleeve(u, v, P, N):
    p = cloth(Paint(u.shape, 0xd0d0d0), P, 0.07)
    return p.put(gauss(np.sin(u * 2 * PI) + 1, 0.02), 0x505050, 0.6).put(sm(0.8, 1.3, noise(P, 12) + 0.5 * noise(P, 45)), 0x70747a, 0.35).c


add('sleeve', sleeve, 10, [0, 0.2, 0.4, 0.58, 0.68, 0.78, 1.0], (170, 200), paint_sleeve, arm_weights, mirror=True, team=True)

CUFF = [(0.660, 0.060), (0.612, 0.072), (0.606, 0.084), (0.640, 0.088), (0.715, 0.098), (0.722, 0.092), (0.700, 0.056)]
cuff_f = profile([(i / 6, *q) for i, q in enumerate(CUFF)])


def cuff(u, v, fine):
    x, r = cuff_f(v)
    s = np.sin(u * 2 * PI)
    return xyz(x - 0.020 * s * sm(0.62, 0.72, x), r * 0.92 * np.cos(u * 2 * PI), 1.518 + r * s + (0.002 * noise2(u * 12, x * 40, 2) if fine else 0))


def paint_cuff(u, v, P, N):
    p = cloth(Paint(u.shape, HOOD), P, 0.09)
    b = (v > 0.38) & (v < 0.66)
    p.put(b & seals(u * 11, (v - 0.38) / 0.28), SILVER, 0.9)
    p.put(v > 0.88, SOOT, 0.85)
    return rime(p, P, 0.75 * gauss(v - 0.76, 0.09)).c


add('cuff', cuff, 10, [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1.0], (170, 100), paint_cuff, lambda p: {'forearm_L': 1}, mirror=True)
add('wrist', tube([(0.66, 0, 1.52), (0.72, 0, 1.522), (0.788, 0, 1.526)], [(0.044, 0.044), (0.040, 0.038), (0.034, 0.027)], (0, 0, 1)), 8, 2, (80, 50),
    lambda u, v, P, N: leather(Paint(u.shape, LEATHER), P).put(((v * 5) % 1) < 0.18, LEATHER_DARK, 0.8).c, wrist_weights, mirror=True)


def paint_glove(u, v, P, N):
    p = leather(Paint(u.shape, 0x4b3d34), P)
    p.put(np.abs((v * 4) % 1 - 0.5) < 0.05, LEATHER_DARK, 0.6)
    return rime(p, P, 0.42 * sm(1.53, 1.56, P[..., 2])).c


M.hands(paint_glove, size=1.12, segs=4)

# ================================================================ boots


def paint_boot(u, v, P, N):
    p = leather(Paint(u.shape, 0x3a3230), P)
    z = P[..., 2]
    p.put(z < 0.018, SOOT)
    for zz in (0.13, 0.21, 0.29):
        p.put(np.abs(z - zz - 0.15 * P[..., 1]) < 0.011, LEATHER_DARK).put(np.abs(z - zz - 0.013 - 0.15 * P[..., 1]) < 0.003, 0x7d6c5c, 0.6)
    return rime(p, P, 0.46 * sm(0.12, 0.02, z)).c


add('shaft', tube([(0.1, 0.006, 0.05), (0.1, 0.006, 0.14), (0.1, 0.010, 0.28), (0.1, 0.004, 0.46)], [(0.052, 0.056), (0.050, 0.056), (0.062, 0.066), (0.056, 0.058)], (0, 1, 0)),
    10, 3, (130, 120), paint_boot, bc.leg_weights, mirror=True)
M.feet(paint_boot, width=1.22, length=1.03, height=1.12, size=(120, 90))

# ================================================================ the head: a cowl, darkness, and the mask


def cowl(u, v, fine):
    t = turn(u)
    rx, ry, z = COWL(v)
    d = 0.006 * np.cos(7 * t + 5 * v) * np.sin(PI * v)
    if fine:
        d = d + 0.006 * noise2(np.sin(t) * 5, np.cos(t) * 5 + v * 9, 6) + 0.007 * sm(0.0, 0.3, (v * 4.2 + 0.5 * np.sin(t + 0.6)) % 1.0)
    return ring(t, rx + d, ry + d, 0.006, z - 0.035 * v * sm(0.2, 1.0, np.cos(t)))


def paint_cowl(u, v, P, N):
    w = (v * 4.2 + 0.5 * np.sin(turn(u) + 0.6)) % 1.0
    p = cloth(Paint(u.shape, 0x343c48), P, 0.10)
    p.put(sm(0.22, 0.0, w), SOOT, 0.75).put(gauss(w - 0.42, 0.16), 0x5b6878, 0.6)
    return rime(p, P, 0.34 * sm(0.90, 1.0, v)).c


COWL = profile([(0, 0.078, 0.080, 1.665), (0.3, 0.104, 0.100, 1.620), (0.65, 0.150, 0.130, 1.560), (0.88, 0.178, 0.150, 1.505), (1.0, 0.172, 0.142, 1.480)])
add('cowl', cowl, 16, 5, (300, 90), paint_cowl, bc.trunk_weights, axis=lambda P: np.array([0, 0, 1.45]))

add('dark', tube([(0, 0.012, 1.58), (0, 0.012, 1.63), (0, 0.012, 1.72), (0, 0.012, 1.775)], [(0.055, 0.05), (0.074, 0.075), (0.080, 0.084), (0.060, 0.065)], (0, 1, 0)), 10, 3, (24, 20),
    lambda u, v, P, N: Paint(u.shape, SOOT).c, bc.rigid('head'), ao=0)

MASK = profile([  # z: half width, how far forward the middle is
    (1.572, 0.012, 0.128), (1.585, 0.034, 0.132), (1.615, 0.056, 0.130), (1.650, 0.076, 0.124), (1.690, 0.089, 0.120), (1.720, 0.093, 0.122), (1.750, 0.086, 0.118), (1.785, 0.070, 0.102)])
MASK_Z = np.array([1.572, 1.588, 1.620, 1.660, 1.698, 1.716, 1.736, 1.785])
SLIT = 1.712


def slit(x, z):
    """1 at the edge of the nearer eye slit, less inside: it slants down to the nose."""
    ax = np.abs(x)
    zz = SLIT + 0.22 * (ax - 0.040)
    return np.maximum(np.abs(z - zz) / (0.0078 * (1 - 0.35 * np.clip((ax - 0.04) / 0.03, -1, 1))), np.abs(ax - 0.0415) / 0.0275)


def mask(u, v, fine):
    z = 1.572 + v * (1.785 - 1.572)
    w, f = MASK(z)
    a = u * 2 - 1
    x = w * np.sin(a * 1.45) / math.sin(1.45)
    # A keel down its middle, flat cheeks, a heavy brow over the slits.
    y = -f + 0.095 * np.abs(a) ** 2.2 - 0.016 * gauss(x, 0.016) * sm(1.60, 1.66, z) - 0.010 * gauss(z - 1.738, 0.013) * sm(0.088, 0.05, np.abs(x)) + 0.006 * gauss(np.abs(x) - 0.040, 0.025) * gauss(z - 1.708, 0.012)
    if fine:
        y = y + 0.006 * sm(1.25, 0.85, slit(x, z)) + 0.0010 * noise(xyz(x, y, z), 45)
        y = y - 0.0022 * mask_rivets(a, z)
    return xyz(x, y, z)


def mask_rivets(a, z):
    return gauss(np.hypot((np.abs(a) - 0.86) * 0.05, ((z * 34) % 1 - 0.5) / 34), 0.0036)


def paint_mask(u, v, P, N):
    x, z, a = P[..., 0], P[..., 2], u * 2 - 1
    p = metal(Paint(u.shape, IRON), P, N, 0.9, 0.16)
    p.put(gauss(np.abs(a) - 0.72, 0.022), SOOT, 0.7).put(mask_rivets(a, z), 0xd8dcde, 0.8)
    p.put(np.abs(z - 1.652 + 0.10 * np.abs(x)) < 0.0016, SOOT, 0.7)
    holes = np.hypot(((np.abs(x) * 95) % 1 - 0.5) / 95, ((z * 95) % 1 - 0.5) / 95) < 0.0030
    p.put(holes & (np.abs(z - 1.625) < 0.020) & (np.abs(x) < 0.034) & (np.abs(x) > 0.010), SOOT)
    s = slit(x, z)
    p.put(sm(1.7, 1.0, s), SOOT, 0.9)
    p.put(s < 1, 0x0d2a3a)
    k = gauss(np.abs(x) - 0.040, 0.019) * gauss(z - SLIT - 0.22 * (np.abs(x) - 0.04), 0.0058)
    p.put((s < 1) * sm(0.12, 0.55, k), GLOW).put((s < 1) * sm(0.6, 0.95, k), 0xffffff)
    # Rime down his right cheek, and tears of it under the slits.
    frost = 0.62 * sm(0.02, -0.09, x + 0.5 * (z - 1.66)) * (s > 1.5) + 0.55 * sm(1.60, 1.575, z)
    return rime(p, P, frost).c


add('mask', mask, [0, 0.07, 0.17, 0.28, 0.38, 0.46, 0.5, 0.54, 0.62, 0.72, 0.83, 0.93, 1.0], (MASK_Z - 1.572) / (1.785 - 1.572), (270, 270), paint_mask, bc.rigid('head'), closed=False,
    axis=lambda P: np.array([0, 0.05, 1.68]), ao=0.30, bump=0.8)

# ================================================================ the hood: a frozen roof over his head and shoulders
REACH, TOP = 0.405, 1.828
NAPE = profile([(0, 0.0), (0.05, 0.006), (0.10, 0.026), (0.145, 0.095), (0.20, 0.250), (0.25, 0.410), (0.30, 0.450)])
WING = profile([(0, 0.0), (0.12, 0.006), (0.25, 0.030), (0.36, 0.105), (0.52, 0.178), (0.75, 0.222), (0.92, 0.252), (1.0, 0.290), (1.1, 0.30)])


def hood_at(t, k, off=0.0):
    """Heading `t` (0 in front, +pi/2 his left), `k` 0 at the ridge to 1 at the rim."""
    s, c = np.sin(t), np.cos(t)
    x = REACH * np.sign(s) * np.abs(s) ** 1.45
    y = np.where(c > 0, -0.190 * np.abs(c) ** 1.05, 0.245 * np.abs(c) ** 1.2)
    side = np.abs(x) / REACH
    # Close over the skull, then it sweeps out into its points; in front it only dips to the brow, behind it falls down his neck.
    # By the distance from its middle, so that the crown is round and clear of the mask whichever way it slopes from there.
    far = np.hypot(x, y) * k
    front, wing, nape = 0.030 * k ** 2, WING(far / REACH)[0], NAPE(far)[0]
    side = sm(0.0, 0.75, side)
    back = sm(0.0, 1.0, -c)
    z = TOP + off - (front * (1 - side) + wing * side) * (1 - back) - back * (nape * (1 - 0.3 * side) + 0.05 * side * k)
    return xyz(x * k, 0.012 + y * k, z)


def hood(u, v, fine):
    t = turn(u)
    d = 0.013 * np.cos(12 * t) * sm(0.2, 0.7, v) * sm(1.05, 0.8, v)
    if fine:
        d = d + 0.006 * noise2(np.sin(t) * 5 * v, np.cos(t) * 5 * v, 5) + 0.004 * np.cos(16 * t + 3 * np.sin(3 * t)) * v
    return hood_at(t, v, d)


def paint_hood(u, v, P, N):
    p = cloth(Paint(u.shape, HOOD), P, 0.10, 90)
    p.mul(1 - 0.34 * sm(0.15, 0.7, v) * sm(0.3, -1.0, np.cos(12 * turn(u))))
    band = (v > 0.83) & (v < 0.955)
    p.put(band, HOOD_DARK).put(band & seals(u * 34, (v - 0.83) / 0.125), SILVER, 0.95)
    p.put(gauss(P[..., 0], 0.005) * (v < 0.83), HOOD_DARK, 0.7)
    p.put(gauss(np.abs(P[..., 0]) - 0.011, 0.0018) * (((P[..., 1] * 60) % 1) < 0.55) * (v < 0.83), SILVER, 0.7)
    k = 0.60 * sm(0.45, 1.0, np.abs(P[..., 0]) / REACH) + 0.30 * sm(0.3, -0.3, P[..., 0]) * sm(0.4, 0.9, N[..., 2]) + 0.25 * sm(0.94, 1.0, v)
    return rime(p, P, k * np.where(band, 0.6, 1.0)).c


HOOD_US = 36
head_w = bc.rigid('head')
add('hood', hood, HOOD_US, [0, 0.14, 0.26, 0.40, 0.58, 0.78, 1.0], (520, 220), paint_hood, head_w, axis=lambda P: np.array([0, 0.01, 1.40]))


def hood_in(u, v, fine):
    P = hood_at(turn(u), 1 - 0.62 * v, -0.004)
    P[..., 2] = P[..., 2] - 0.020 * sm(0, 0.3, v)
    return P


add('hood_in', hood_in, HOOD_US, [0, 0.3, 0.65, 1.0], (160, 40), lambda u, v, P, N: cloth(Paint(u.shape, HOOD_DARK), P).put(sm(0.2, 0.9, v), SOOT, 0.6).c, head_w,
    axis=lambda P: P + np.array([0, 0, 0.1]), ao=0.4)


def rim(u, v, fine):
    t, a = turn(u), v * 2 * PI
    s = 0.0120 + (0.003 * noise2(t * 12, a, 4) if fine else 0)
    return hood_at(t, 1 + s * np.cos(a) / 0.26, s * np.sin(a) - 0.002)


add('rim', rim, HOOD_US, 4, (520, 24), lambda u, v, P, N: rime(cloth(Paint(u.shape, HOOD_DARK), P), P, 0.40 + 0.3 * sm(0.1, 0.35, np.abs(P[..., 0]))).c, head_w, axis=lambda P: P.mean(0, keepdims=True), ao=0.5)

for i, (deg, k, h) in enumerate([(90, 0.985, 0.115), (77, 0.99, 0.060), (104, 0.99, 0.075), (-90, 0.985, 0.080), (-76, 0.99, 0.095), (-103, 0.99, 0.045), (-62, 1.0, 0.040), (118, 1.0, 0.040)]):
    c = np.reshape(hood_at(np.array(math.radians(deg)), k), 3)
    add(f'icicle{i}', tube([c + (0, 0, 0.004), c - (0, 0, 0.35 * h), c - (0, 0, h)], [(0.013, 0.013), (0.009, 0.008), (0.0006, 0.0006)], (0, 1, 0)), 5, [0, 0.4, 1], (20, 30),
        lambda u, v, P, N: ice(Paint(u.shape, 0xffffff), P, N).c, head_w, ao=0.2)

result = M.finish()
