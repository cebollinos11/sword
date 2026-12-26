"""
Generates the Goblin Body, "the Looter": a gleeful little thief with enormous ears in a dead officer's greatcoat, far too big
for him, hung with what he has stolen.

    python art/build_goblin_detailed.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py. He is drawn at Size 0.7 in the Delver, so his
details are bold.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('goblin_detailed')
add = M.add
HEAD_WIDE, HEAD_DOWN = 1.07, 0.063


class Head(Model):
    """The head's pieces are drawn at a common height (their numbers and their paint), then widened and sunk into the collar."""

    def add(self, name, fn, us, vs, size, paint, weights, axis=None, **k):
        put = lambda P: P * np.array([HEAD_WIDE, 1, 1]) - np.array([0, 0, HEAD_DOWN])
        back = lambda P: (P + np.array([0, 0, HEAD_DOWN])) / np.array([HEAD_WIDE, 1, 1])
        M.add(name, lambda u, v, fine: put(fn(u, v, fine)), us, vs, size, lambda u, v, P, N: paint(u, v, back(P), N), weights,
              axis=(lambda P: put(axis(back(P)))) if axis else None, **k)


H = Head('head')

# ---- colours (sRGB)
SKIN = 0x868846
SKIN_DARK = 0x474a26
SKIN_LIGHT = 0xb5ab6a
FLUSH = 0xb5603c
INNER_EAR = 0xc88468
LINING = 0x39302f
LINING_DARK = 0x211b1c
SHIRT = 0xb9ab88
BREECHES = 0x64492f
BRASS = 0xc2963f
BRASS_LIGHT = 0xf0d284
ROPE = 0xa98d5c
CLAW = 0x2e2618
TOOTH = 0xe2d6a6
STRAP = 0x5b3a22
DIRT = 0x5a4731
head_only = bc.rigid('head')


def at(p):
    """The weights of the coat at `p`, for something hung there that must not bend."""
    w = robe_weights(Vector(p))
    return lambda q: w


def green(u, v, P, N):
    p = Paint(u.shape, SKIN)
    p.put(sm(0.2, 1.1, fbm(P, 26)), SKIN_LIGHT, 0.45)
    p.put(sm(0.1, 1.0, fbm(P + 3, 17)), SKIN_DARK, 0.42)
    p.mul(1 + 0.10 * noise(P, 120) + 0.07 * noise(P, 260))
    p.put(sm(0.45, 0.9, noise(P + 11, 48)), 0x6f5b2c, 0.35)
    return p.put(noise(P + 5, 75) > 0.98, 0x5b5a26, 0.7)


# ================================================================ the coat: its shape, which the gear lies on
COAT = profile([  # z: half width, front depth, back depth, half the angle it stands open at in front (degrees)
    (0.10, 0.425, 0.300, 0.375, 56), (0.35, 0.365, 0.268, 0.312, 52), (0.60, 0.312, 0.248, 0.256, 47), (0.85, 0.280, 0.242, 0.222, 43),
    (1.05, 0.256, 0.242, 0.205, 42), (1.20, 0.242, 0.222, 0.208, 39), (1.34, 0.230, 0.184, 0.236, 33), (1.44, 0.210, 0.146, 0.250, 28),
    (1.52, 0.165, 0.106, 0.220, 28), (1.58, 0.110, 0.074, 0.150, 30)])
SHIRT_ROWS = profile([  # z: half width, front depth
    (0.86, 0.200, 0.190), (0.94, 0.228, 0.222), (1.02, 0.250, 0.290), (1.10, 0.250, 0.308), (1.20, 0.234, 0.276), (1.32, 0.200, 0.202),
    (1.44, 0.160, 0.140), (1.54, 0.110, 0.096), (1.62, 0.070, 0.060)])


def shirt_front(t, z):
    """The shirt's front depth: the pot belly pushes out between the edges of the coat, not under them."""
    sf = SHIRT_ROWS(z)[1]
    flat = np.minimum(sf, COAT(z)[1] - 0.022)
    return flat + (sf - flat) * sm(0.72, 0.16, np.abs(t))


def surf(t, z, off=0.0):
    """The outside of the coat and of the belly in its opening, `off` metres out, at heading t (0 in front, + to his left)."""
    rx, rf, rb, op = COAT(z)
    c = np.cos(t)
    f = np.maximum(rf, np.where(np.asarray(z) > 0.9, shirt_front(np.arctan2(np.sin(t), c), z), 0))
    return xyz((rx + off) * np.sin(t), -np.where(c > 0, f + off, rb + off) * c, z)


Z0, Z1 = 0.10, 1.58
cz = lambda v: Z0 + v * (Z1 - Z0)
cv = lambda z: (np.asarray(z, float) - Z0) / (Z1 - Z0)
COAT_U = np.linspace(0, 1, 23)
COAT_V = cv(np.array([0.10, 0.26, 0.44, 0.64, 0.84, 1.02, 1.17, 1.30, 1.42, 1.51, 1.58]))
# How far the hem is torn up at each column of the mesh: two tails, parted at the back, in rags.
RAGS = np.array([0.05, -0.02, 0.10, 0.0, 0.07, -0.02, 0.13, 0.01, 0.06, -0.03, 0.10, 0.42, 0.04, -0.03, 0.09, 0.0, 0.17, 0.02, 0.06, -0.02, 0.12, 0.0, 0.07])


def coat_t(u, z):
    op = np.radians(COAT(z)[3])
    return op + u * (2 * PI - 2 * op)


def coat_fold(u, z):
    return np.cos(u * 11 * 2 * PI + 0.7 * np.sin(z * 4))


def coat_at(u, z, fine, off=0.0):
    t = coat_t(u, z)
    rx, rf, rb, _ = COAT(z)
    skirt = sm(1.02, 0.35, z)
    d = off + 0.022 * skirt * (coat_fold(u, z) * 0.8 + 0.4 * np.sin(3 * t + 1))
    d = d + 0.010 * gauss(np.minimum(u, 1 - u), 0.06) * skirt
    if fine:
        # Creases where it bags at the waist and drags from the shoulders; soft folds in the skirts.
        d = d + 0.006 * noise2(t * 3 + z * 9, z * 9, 5) * sm(0.9, 1.1, z) + 0.0045 * noise2(t * 6 - z * 13, z * 5, 8) * sm(0.8, 1.2, z)
        d = d + 0.009 * skirt * noise2(t * 5, z * 2.0, 11) + 0.002 * noise2(t * 20, z * 16, 3)
        tear = tear_off(t, z)
        d = d - 0.007 * gauss(tear, 0.006) * TEAR(z)
    rag = np.interp(u, COAT_U, RAGS)
    zz = z + sm(0.62, 0.10, z) * rag
    c = np.cos(t)
    return xyz((rx + d) * np.sin(t), -np.where(c > 0, rf + d, rb + d) * c, zz)


# A long tear down his left shoulder blade, sewn up.
TEAR = lambda z: sm(0.98, 1.02, z) * sm(1.42, 1.38, z)


def tear_off(t, z):
    """Metres from the tear."""
    return (t - (PI - 0.42 + (z - 1.2) * 0.75 + 0.05 * np.sin(z * 40))) * 0.21


def coat(u, v, fine):
    return coat_at(u, cz(v), fine)


FROGS = (1.36, 1.24, 1.12, 1.00)


def paint_coat(u, v, P, N):
    z = cz(v)
    t = coat_t(u, z)
    r = COAT(z)[0]
    edge = np.minimum(u, 1 - u) * (2 * PI - 2 * np.radians(COAT(z)[3])) * r * 0.95
    p = Paint(u.shape, TEAM)
    cloth(p, P, 0.07)
    p.mul(1 - 0.30 * sm(1.0, 0.4, z) * sm(0.2, -1.0, coat_fold(u, z)))
    # The facing down each front edge, embroidered.
    band = (edge > 0.006) & (edge < 0.052)
    p.put(edge < 0.054, TEAM_DARK)
    p.put(band & vine(z / 0.085, (edge - 0.006) / 0.046), TEAM_LIGHT, 0.95)
    # Frogging: a pale braid from the edge to a loop, one gone but for its threads.
    for i, zf in enumerate(FROGS):
        gone = (i == 2) & (t < PI)
        dz = z - zf - 0.10 * (edge - 0.05)
        bar = (np.abs(dz) < 0.011) & (edge > 0.05) & (edge < 0.150)
        loop = np.abs(np.hypot((edge - 0.152), dz) - 0.020) < 0.0085
        m = (bar | loop) & (edge > 0.05)
        p.put((np.abs(dz) < 0.016) & (edge > 0.05) & (edge < 0.150) | (np.abs(np.hypot(edge - 0.152, dz) - 0.020) < 0.0135) & (edge > 0.05), TEAM_DARK, 0.75)
        p.put(m & (~gone | (noise(P, 130) > 0.35)), TEAM_LIGHT)
        p.put(m & (np.abs(np.sin((edge + dz) * 330)) < 0.3), TEAM_DARK, 0.5)
    # Seams: down the back, and the shoulder blades.
    back = np.cos(t) < 0
    p.put(back & (np.abs(t - PI) * r < 0.004) & (z > 0.5), TEAM_DARK, 0.85)
    for s in (-1, 1):
        q = s * (t - PI) - 0.62 + 0.55 * (z - 1.0) ** 2
        p.put(back & (np.abs(q) * r < 0.0035), TEAM_DARK, 0.7)
        p.put(back & stitches(z * 60, q * r - 0.010, 0.0022), TEAM_LIGHT, 0.6)
    # The half-belt behind.
    hb = np.abs(z - 1.045)
    on = np.abs(t - PI) < 0.80
    p.put(on & (hb < 0.036), TEAM_DARK)
    p.put(on & (hb < 0.027) & knot(t * 5.5, (z - 1.018) / 0.054), TEAM_LIGHT, 0.85)
    # The tear: dark cloth in it, and big rough stitches.
    off = tear_off(t, z)
    on = TEAR(z) * back
    p.put(on * gauss(off, 0.017), TEAM_DARK, 0.5)
    p.put(on * (np.abs(off) < 0.006), 0x2a2420)
    q = z / 0.034
    p.put(on * (np.abs(off) < 0.026) * (np.abs(q - np.floor(q) - 0.5 + off * 5) < 0.12), 0x231c18, 0.9)
    # The hem: a dark bound edge, holes, and mud half way up.
    hem = sm(0.215, 0.205, z)
    p.put(hem, TEAM_DARK, 0.75)
    p.put((z < 0.20) & (z > 0.145) & runes(u * 40, (z - 0.145) / 0.055), TEAM_LIGHT, 0.7)
    holes = noise(P + 2, 21) > 1.02
    p.put(holes & (z < 0.75), 0x2a2420, 0.9)
    p.put(sm(0.5, 1.1, fbm(P + 9, 10)), 0x7d7263, 0.35)
    mud = sm(0.66, 0.14, z + 0.16 * noise(P, 9) + 0.07 * noise(P, 40))
    return p.put(mud, DIRT, 0.62).c


INSIDE = lambda P: P * np.array([0.0, 0.0, 1.0])
add('coat', coat, COAT_U, COAT_V, (560, 440), paint_coat, robe_weights, closed=False, team=True, axis=INSIDE)


def lining(u, v, fine):
    return coat_at(u, cz(v), fine, -0.020)


def paint_lining(u, v, P, N):
    p = Paint(u.shape, LINING)
    q = (P[..., 0] * 0 + u * 24) % 1
    p.put(np.abs(q - 0.5) < 0.12, 0x57423a, 0.6)
    cloth(p, P, 0.08)
    return dirt(p, P, 0.5).c


# The lining, seen between the tails: its inside is out.
add('lining', lining, COAT_U, COAT_V[:5], (150, 110), paint_lining, robe_weights, closed=False, axis=lambda P: P * np.array([2.0, 2.0, 1.0]))


def cloth_patch(i0, i1, j0, j1, off):
    """A patch sewn over the coat, on its own columns and rows so the two cannot cross."""
    u0, u1, v0, v1 = COAT_U[i0], COAT_U[i1], COAT_V[j0], COAT_V[j1]
    return lambda u, v, fine: coat_at(u0 + u * (u1 - u0), cz(v0 + v * (v1 - v0)), fine, off)


def burlap(base):
    def paint(u, v, P, N):
        p = Paint(u.shape, base)
        p.mul(1 + 0.16 * np.sign(np.sin(u * 190)) * np.sign(np.sin(v * 190)) + 0.15 * noise(P, 40))
        e = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
        p.put(e < 0.05, 0x3a2b1e, 0.75)
        p.put((np.abs(e - 0.11) < 0.035) & (((u + v) * 9) % 1 < 0.5), 0x1f1713)
        return dirt(p, P, 0.5).c
    return paint


add('patch', cloth_patch(13, 15, 3, 4, 0.007), 2, 1, (90, 110), burlap(0x9b7f4e), robe_weights, closed=False, axis=INSIDE)

# ================================================================ shirt and pot belly


def shirt(u, v, fine):
    z = 0.86 + v * 0.76
    t = (u - 0.5) * 2 * 1.45
    rx, rf = np.minimum(SHIRT_ROWS(z)[0], COAT(z)[0] - 0.018), shirt_front(t, z)
    d = 0.0
    if fine:
        d = 0.006 * noise2(t * 4 + z * 6, z * 12, 3) + 0.004 * np.cos(38 * t) * sm(1.02, 0.93, z)
        d = d - 0.006 * gauss(t * 0.2 - 0.002, 0.004) * (z > 1.03) + 0.006 * gauss(np.hypot(t * 0.24, z - 1.045), 0.016) * -1
    return xyz((rx + d) * np.sin(t), -(rf + d) * np.cos(t), z)


def paint_shirt(u, v, P, N):
    z, x = P[..., 2], P[..., 0]
    p = Paint(u.shape, SHIRT)
    cloth(p, P, 0.10)
    p.put(sm(0.2, 1.0, fbm(P, 13)), 0x7d6a46, 0.55)
    p.put(sm(0.05, 0.9, gauss(np.hypot(x - 0.05, z - 1.18), 0.055) + 0.35 * noise(P, 40) - 0.2), 0x6b3c26, 0.6)  # somebody's dinner
    # Split to the breastbone, and gaping between two buttons over the belly.
    w = 0.016 + 0.42 * np.clip(z - 1.26, 0, 1) + 0.022 * gauss(z - 1.115, 0.034)
    skin_ = green(u, v, P, N).c
    m = np.abs(x) < w
    p.put(np.abs(x) < w + 0.010, 0x6d5c3c, 0.9)
    p.put(m & ((z > 1.27) | (np.abs(z - 1.115) < 0.055)), skin_)
    p.put((np.abs(x) < 0.0028) & (z < 1.27) & (np.abs(z - 1.115) > 0.052), 0x4c3f2a)
    for zb in (1.045, 1.195):
        p.put(np.hypot(x - 0.012, z - zb) < 0.011, 0x3b2a1c)
    return p.put(sm(1.0, 0.92, z), 0x5a4a30, 0.6).c


add('shirt', shirt, 12, [0, 0.10, 0.21, 0.32, 0.45, 0.6, 0.76, 0.9, 1], (230, 230), paint_shirt, robe_weights, closed=False, axis=INSIDE)

# The officer's lace cravat, gone limp: a band round the throat and two ragged falls.


def cravat(u, v, fine):
    a = u * 2 - 1
    w = np.interp(v, [0, 0.12, 0.3, 1.0], [0.084, 0.032, 0.066, 0.092])
    z = 1.532 - 0.215 * v - 0.030 * v * np.cos(a * 5.5) + 0.020 * v * a + 0.028 * a * a * sm(0.2, 0.0, v)
    f = SHIRT_ROWS(z)[1]
    y = -(np.maximum(f, 0.092) + 0.022) - 0.020 * sm(0.1, 0.3, v) * np.cos(a * 3 * PI) + (0.030 + 0.045 * sm(0.2, 0.0, v)) * a * a - 0.018 * gauss(v - 0.10, 0.08)
    if fine:
        y = y + 0.004 * np.cos(a * 22 + 3 * v) * sm(0.05, 0.3, v)
    return xyz(a * w + 0.010 * v, y, z)


def paint_cravat(u, v, P, N):
    p = Paint(u.shape, 0xd2c6a2)
    cloth(p, P, 0.10)
    p.mul(1 - 0.30 * sm(0.2, -1.0, np.cos((u * 2 - 1) * 3 * PI)) * sm(0.1, 0.3, v))
    p.put(sm(0.3, 1.0, fbm(P, 24)), 0x86703f, 0.55)
    p.put(np.abs(v - 0.13) < 0.035, 0x5d4b30, 0.7)
    lace = v > 0.78
    q = u * 11
    p.put(lace & (np.hypot((q - np.floor(q) - 0.5), (v - 0.89) * 9) < 0.28), 0x55452c, 0.8)
    return p.put(np.abs(v - 0.78) < 0.012, 0x6d5a38, 0.8).c


add('cravat', cravat, 8, [0, 0.12, 0.30, 0.65, 1.0], (110, 130), paint_cravat, lambda p: bc.trunk_weights(p, neck=(1.52, 1.66)), closed=False, axis=INSIDE)

# ================================================================ breeches: hung so low that the crotch is at the knee
BREECH = profile([  # v: z, half width, front depth, back depth
    (0.0, 0.485, 0.050, 0.040, 0.040), (0.10, 0.478, 0.150, 0.110, 0.110), (0.24, 0.53, 0.212, 0.172, 0.165), (0.45, 0.64, 0.244, 0.208, 0.172),
    (0.72, 0.80, 0.246, 0.218, 0.160), (1.0, 0.97, 0.218, 0.206, 0.145)])


def breeches(u, v, fine):
    z, rx, rf, rb = BREECH(v)
    t = turn(u)
    d = 0.007 * np.cos(9 * t + 2 * np.sin(z * 9)) * sm(0.98, 0.75, z)
    if fine:
        d = d + 0.008 * noise2(t * 3 + z * 8, z * 16, 15) + 0.005 * np.cos(30 * t) * sm(0.88, 0.96, z)
        d = d - 0.012 * gauss(np.sin(t) * rx, 0.012) * sm(0.85, 0.6, z)
    c = np.cos(t)
    zz = z + 0.035 * gauss(np.sin(t) * rx, 0.05) * sm(0.75, 0.5, z)
    return xyz((rx + d) * np.sin(t), -np.where(c > 0, rf + d, rb + d) * c, zz)


def paint_breeches(u, v, P, N):
    p = Paint(u.shape, BREECHES)
    s = P[..., 0] * 30 + 0.25 * noise(P, 9)
    p.put(np.abs(s - np.floor(s) - 0.5) < 0.17, 0x8d6c45, 0.55)
    cloth(p, P, 0.09)
    p.put(sm(0.3, 1.1, fbm(P + 4, 12)), 0x3a2a1c, 0.45)
    # A patch on one knee.
    a, b = (P[..., 0] + 0.115) / 0.062, (P[..., 2] - 0.60) / 0.060
    q = np.maximum(np.abs(a + 0.12 * b), np.abs(b - 0.15 * a))
    front = P[..., 1] < 0
    p.put(front & (q < 1), 0x7f7a63)
    p.put(front & (q < 1) & (np.sin((P[..., 0] + P[..., 2]) * 330) > 0.4), 0x5d5947, 0.6)
    p.put(front & (np.abs(q - 0.88) < 0.09) & (((a - b) * 4) % 1 < 0.5), 0x211812)
    return dirt(p, P, 0.62, 0x4a3a28, 0.6).c


add('breeches', breeches, 16, [0, 0.10, 0.24, 0.45, 0.72, 1.0], (290, 170), paint_breeches, robe_weights)
add('leg', displaced(tube([(0.118, 0.0, 0.66), (0.122, 0, 0.52), (0.120, -0.004, 0.40), (0.112, 0, 0.325), (0.108, 0, 0.300), (0.106, 0, 0.268)],
                          [(0.085, 0.090), (0.104, 0.110), (0.098, 0.104), (0.066, 0.070), (0.050, 0.054), (0.066, 0.070)], (0, -1, 0)),
                     lambda u, v, P, fine: 0.006 * noise2(u * 9, P[..., 2] * 22, 4) + 0.004 * np.cos(u * 2 * PI * 13) * sm(0.45, 0.32, P[..., 2]) if fine else 0 * u),
    10, [0, 0.3, 0.55, 0.75, 0.87, 1.0], (120, 120),
    lambda u, v, P, N: Paint(u.shape, 0).put(1.0, paint_breeches(u, v, P, N)).put(np.abs(P[..., 2] - 0.300) < 0.011, ROPE).put((np.abs(P[..., 2] - 0.300) < 0.011) & (np.sin(u * 90 + P[..., 2] * 500) > 0.3), 0x5c4828).c,
    bc.leg_weights, mirror=True)


def paint_shin(u, v, P, N):
    p = green(u, v, P, N)
    p.put(gauss(P[..., 2] - 0.05, 0.05), SKIN_DARK, 0.4)
    return dirt(p, P, 0.20, 0x40331f, 0.7).c


add('shin', tube([(0.106, 0.004, 0.345), (0.104, 0.012, 0.23), (0.1, 0.008, 0.13), (0.1, 0.002, 0.035)], [(0.036, 0.038), (0.040, 0.046), (0.030, 0.034), (0.040, 0.050)], (0, -1, 0)),
    8, 3, (80, 90), paint_shin, bc.leg_weights, mirror=True)

# ================================================================ big bare feet


def paint_foot(u, v, P, N):
    p = green(u, v, P, N)
    p.put(sm(-0.12, -0.20, P[..., 1]) * sm(0.02, 0.05, P[..., 2]), FLUSH, 0.40)
    p.put(sm(0.016, 0.004, P[..., 2]), 0x3a2c1c, 0.8)
    return p.put(sm(0.5, 1.0, fbm(P, 30)), 0x40331f, 0.55)


FOOT = profile([  # v from the heel: y, half width, top, x
    (0.0, 0.092, 0.002, 0.030, 0.100), (0.08, 0.086, 0.040, 0.062, 0.100), (0.32, 0.030, 0.050, 0.098, 0.101), (0.62, -0.060, 0.062, 0.076, 0.108),
    (0.85, -0.125, 0.076, 0.052, 0.114), (0.96, -0.160, 0.060, 0.038, 0.116), (1.0, -0.170, 0.002, 0.020, 0.116)])


def foot(u, v, fine):
    y, w, top, x = FOOT(v)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = np.sign(s) * np.abs(s) ** np.where(s < 0, 0.45, 0.9)
    d = 0.004 * noise2(u * 12, v * 14, 6) + 0.004 * gauss(np.sin((x + w * c) * 150), 0.4) * sm(0.55, 0.8, v) * (s > 0) if fine else 0.0
    return xyz(x + (w + d) * np.sign(c) * np.abs(c) ** 0.8, y, np.maximum(top / 2 + (top / 2 + d) * q, 0.002))


add('foot', foot, 10, [0, 0.08, 0.34, 0.64, 0.86, 1.0], (120, 110), lambda *a: paint_foot(*a).c, bc.foot_weights, mirror=True)


def paint_toe(u, v, P, N):
    p = paint_foot(u, v, P, N)
    p.put(np.abs(np.sin(v * 24)) * sm(0.6, 0.5, v) < 0.10, SKIN_DARK, 0.35)
    p.put(sm(0.66, 0.70, v), CLAW)
    return p.put((v > 0.70) * sm(0.3, 0.8, N[..., 2]) * gauss(v - 0.8, 0.08), 0x9a8a5c, 0.8).c


for i, (x0, x1, y1, r) in enumerate([(0.066, 0.036, -0.292, 0.0235), (0.114, 0.118, -0.330, 0.0225), (0.160, 0.202, -0.288, 0.0205)]):
    y0 = -0.120
    m = lambda k: (x0 + (x1 - x0) * k, y0 + (y1 - y0) * k)
    add(f'toe{i}', tube([(*m(0), 0.030), (*m(0.32), 0.036), (*m(0.58), 0.026), (*m(0.74), 0.026), (*m(1.0), 0.004)],
                        [(r * 0.9, r * 0.9), (r * 1.12, r * 1.1), (r, r * 0.92), (r * 0.62, r * 0.6), (0.001, 0.001)], (0, 0, 1)), 6, 4, (44, 66), paint_toe, bc.foot_weights, mirror=True)

# ================================================================ the collar: stood up, too big, one side flopped over
COLLAR = [  # heading, then from its foot up the inside, over the crest and down the outside: (x, y, z)
    (30, [(0.088, -0.120, 1.505), (0.106, -0.156, 1.545), (0.138, -0.200, 1.565), (0.182, -0.236, 1.480), (0.198, -0.262, 1.340)]),
    (60, [(0.108, -0.080, 1.535), (0.164, -0.124, 1.590), (0.214, -0.165, 1.630), (0.272, -0.196, 1.555), (0.290, -0.222, 1.425)]),
    (90, [(0.115, 0.000, 1.555), (0.182, -0.004, 1.615), (0.232, -0.004, 1.662), (0.300, 0.000, 1.612), (0.330, 0.000, 1.500)]),
    (132, [(0.090, 0.090, 1.575), (0.146, 0.134, 1.650), (0.188, 0.170, 1.722), (0.250, 0.232, 1.680), (0.274, 0.262, 1.560)]),
    (180, [(0.0, 0.125, 1.585), (0.0, 0.180, 1.675), (0.0, 0.218, 1.758), (0.0, 0.300, 1.715), (0.0, 0.336, 1.575)])]


def _collar():
    head = [d for d, _ in COLLAR] + [360 - d for d, _ in reversed(COLLAR[:-1])]
    rows = [r for _, r in COLLAR] + [[(-x, y, z) for x, y, z in r] for _, r in reversed(COLLAR[:-1])]
    return CubicSpline(np.radians(head), np.array(rows, float))


_c = _collar()
_basis = CubicSpline(np.linspace(0, 1, 5), np.eye(5))


def collar(u, v, fine):
    t = np.radians(30) + u * np.radians(300)
    P = (np.moveaxis(_c(t), 0, 0) * _basis(v)[..., None]).sum(-2)
    s = np.sin(t)
    # His right side droops, the left stands.
    k = sm(0.25, 0.8, v)
    lift = -0.045 + np.where(s > 0, 0.030 * s * k, 0.038 * s * k)
    out = xyz(np.sin(t), -np.cos(t), 0.4)
    d = 0.010 * np.cos(9 * t + 1) * sm(0.55, 1.0, v)
    if fine:
        d = d + 0.006 * noise2(t * 5, v * 3, 9) + 0.003 * noise(P, 30)
    return P + out * d[..., None] + xyz(0, 0, 1) * lift[..., None]


def paint_collar(u, v, P, N):
    p = Paint(u.shape, TEAM)
    ends = np.minimum(u, 1 - u) * 1.5
    e = np.minimum((1 - v) * 0.34, ends)
    band = (e > 0.012) & (e < 0.062) & (v > 0.5)
    p.put((e < 0.068) & (v > 0.48), TEAM_DARK)
    along = np.where((1 - v) * 0.34 < ends, u * 22, v * 5)
    p.put(band & vine(along, (e - 0.012) / 0.050), TEAM_LIGHT, 0.95)
    p.put(e < 0.006, TEAM_LIGHT, 0.5)
    cloth(p, P, 0.07)
    p.put(sm(0.4, 1.1, fbm(P, 14)), 0x7d7263, 0.35)
    inner = sm(0.475, 0.445, v)
    p.put(inner, 0x4a4342)
    s = u * 26
    p.put(inner * (np.abs(s - np.floor(s) - 0.5) < 0.14), 0x6e625c, 0.6)
    return p.put((v < 0.5) & (ends < 0.075), TEAM_DARK, 0.9).put((v < 0.5) & (ends < 0.012), TEAM_LIGHT, 0.5).c


def collar_weights(p):
    side = 'L' if p.x > 0 else 'R'
    return bc.blend(bc.trunk_weights(p, neck=(3, 4)), {f'upperArm_{side}': 1}, bc.smooth(0.23, 0.36, abs(p.x)) * bc.smooth(1.63, 1.52, p.z) * bc.smooth(-0.24, -0.10, p.y) * 0.75)


add('collar', collar, 20, [0, 0.25, 0.46, 0.62, 0.80, 1.0], (520, 150), paint_collar, collar_weights, closed=False, team=True,
    axis=lambda P: np.array([0, 0, 1.52]) + (P - np.array([0, 0, 1.52])) * 0.0 + np.stack([P[..., 0] * 0.74, P[..., 1] * 0.74, 0 * P[..., 0] + 0.02], -1))

# ================================================================ sleeves and their great turned-back cuffs
SLEEVE = profile([  # x: half depth, top, bottom (from z 1.52)
    (0.09, 0.070, 0.030, -0.110), (0.18, 0.088, 0.036, -0.110), (0.28, 0.092, 0.050, -0.098), (0.40, 0.088, 0.062, -0.090), (0.50, 0.090, 0.066, -0.100), (0.58, 0.080, 0.058, -0.082), (0.66, 0.058, 0.046, -0.056)])


def sleeve_at(x, ang, off=0.0):
    hy, top, bot = SLEEVE(x)
    return xyz(x, (hy + off) * np.cos(ang), 1.52 + (top + bot) / 2 + ((top - bot) / 2 + off) * np.sin(ang))


def sleeve(u, v, fine):
    x = 0.09 + v * 0.57
    ang = u * 2 * PI
    d = 0.007 * np.cos(x * 62 + 1.3 * np.sin(ang + 0.6)) * sm(0.16, 0.30, x)
    if fine:
        d = d + 0.007 * noise2(x * 34 + 2 * np.sin(ang), 3 * np.cos(ang) + 9, 31) + 0.004 * noise2(ang * 3, x * 9, 33)
    return sleeve_at(x, ang, d)


def paint_sleeve(u, v, P, N):
    p = Paint(u.shape, TEAM)
    cloth(p, P, 0.07)
    x = P[..., 0]
    p.mul(1 - 0.16 * sm(0.0, -1.0, np.cos(x * 62 + 1.3 * np.sin(u * 2 * PI + 0.6))) * sm(0.16, 0.30, x))
    p.put(sm(0.2, 1.1, fbm(P, 12)), 0x7d7263, 0.42)
    # Worn through at the elbow, and patched.
    a, b = (x - 0.49) / 0.055, (((u - 0.02 + 0.5) % 1) - 0.5) * 0.56 / 0.052
    q = np.maximum(np.abs(a + 0.1 * b), np.abs(b))
    p.put(q < 1, 0x8d8069)
    return p.put((np.abs(q - 0.87) < 0.08) & (((a + b) * 4) % 1 < 0.5), 0x231c18).c


add('sleeve', sleeve, 12, 9, (230, 250), paint_sleeve, arm_weights, mirror=True, team=True)
CUFF = profile([  # v: x, half depth, top, bottom
    (0.0, 0.620, 0.046, 0.042, -0.044), (0.22, 0.676, 0.072, 0.058, -0.066), (0.30, 0.686, 0.081, 0.065, -0.080), (0.40, 0.674, 0.090, 0.074, -0.094), (0.70, 0.590, 0.114, 0.092, -0.128),
    (0.88, 0.515, 0.134, 0.110, -0.152), (0.94, 0.506, 0.129, 0.104, -0.146), (1.0, 0.530, 0.088, 0.066, -0.090)])


def cuff(u, v, fine):
    x, hy, top, bot = CUFF(v)
    ang = u * 2 * PI
    k = sm(0.3, 0.8, v)
    d = 0.006 * np.cos(5 * ang + 1) * k
    if fine:
        d = d + 0.004 * noise2(ang * 3, x * 22, 3)
    slant = -0.018 * k * np.sin(ang)
    return xyz(x + slant, (hy + d) * np.cos(ang), 1.52 + (top + bot) / 2 + ((top - bot) / 2 + d) * np.sin(ang))


def paint_cuff(u, v, P, N):
    p = Paint(u.shape, LINING)
    cloth(p, P, 0.10)
    p.put(sm(0.3, 1.1, fbm(P, 14)), 0x6a5847, 0.45)
    t = (v - 0.68) / 0.17
    p.put((t > -0.08) & (t < 1.08), LINING_DARK)
    p.put((t > 0) & (t < 1) & vine(u * 13, t), BRASS)
    p.put(np.abs(v - 0.90) < 0.022, BRASS, 0.8)
    p.put(np.abs(v - 0.31) < 0.02, 0x7a6650, 0.7)
    return p.put(v < 0.25, 0x120d0d, 0.8).c


add('cuff', cuff, 12, [0, 0.24, 0.32, 0.62, 0.88, 1.0], (250, 110), paint_cuff, lambda p: {'forearm_L': 1}, mirror=True)


def paint_wrist(u, v, P, N):
    return green(u, v, P, N).put(sm(0.67, 0.62, P[..., 0]), LINING_DARK, 0.8).c


add('wrist', tube([(0.61, 0, 1.52), (0.69, 0, 1.522), (0.768, 0, 1.530)], [(0.044, 0.044), (0.042, 0.042), (0.050, 0.040)], (0, 0, 1)), 8, 2, (60, 50), paint_wrist, wrist_weights, mirror=True)


def paint_hand(u, v, P, N):
    p = green(u, v, P, N)
    finger = np.hypot(P[..., 0] - GRIP[0], P[..., 2] - GRIP[1])
    ang = np.arctan2(P[..., 2] - GRIP[1], P[..., 0] - GRIP[0])
    p.put(gauss(ang - 0.75, 0.30) * sm(0.03, 0.05, finger), FLUSH, 0.60)
    p.put(np.minimum(np.abs(ang - 0.40), np.abs(ang + 0.65)) < 0.05, SKIN_DARK, 0.55)
    # Nails, at the ends of the fingers and the thumb.
    p.put((ang < -1.45) & (ang > -2.4) & (P[..., 0] > GRIP[0] - 0.05) & (P[..., 2] < 1.50), CLAW, 0.85)
    return p.c


M.hands(paint_hand, size=1.85, fingers=[(-0.027, 0.0125, 1.0), (0.0, 0.0135, 1.05), (0.027, 0.0118, 0.95)], texels=1.35)

# ================================================================ the head
HEAD = profile([  # v: z, half width, front, back, y of the middle
    (0.00, 1.582, 0.004, 0.004, 0.004, -0.030), (0.06, 1.586, 0.072, 0.070, 0.050, -0.026), (0.14, 1.602, 0.114, 0.100, 0.085, -0.016), (0.25, 1.634, 0.144, 0.120, 0.112, -0.006),
    (0.40, 1.676, 0.157, 0.124, 0.128, 0.0), (0.55, 1.722, 0.161, 0.120, 0.138, 0.002), (0.68, 1.765, 0.160, 0.117, 0.142, 0.004), (0.80, 1.808, 0.147, 0.108, 0.134, 0.006),
    (0.90, 1.842, 0.114, 0.086, 0.106, 0.010), (0.97, 1.860, 0.060, 0.046, 0.056, 0.012), (1.0, 1.864, 0.003, 0.003, 0.003, 0.012)])
HEAD_V = [0, 0.06, 0.14, 0.215, 0.27, 0.32, 0.38, 0.45, 0.52, 0.59, 0.66, 0.72, 0.79, 0.87, 0.94, 1.0]
EYE_X, EYE_Z = 0.066, 1.750


def mouth_z(x):
    """The line of the grin: up at the corners, further on his left."""
    return 1.638 + 2.4 * x * x + 0.10 * x


MOUTH_W = 0.110


def gape(x):
    """Half the height of the open mouth at x."""
    return 0.0125 * np.clip(1 - (x / MOUTH_W) ** 2, 0, 1) ** 0.6 * (1 + 0.35 * np.clip(x / 0.1, -1, 1))


def goblin_head(u, v, fine):
    z, w, f, b, yc = HEAD(v)
    t = face_angle(u)
    c = np.cos(t)
    x, y = w * np.sin(t), yc - np.where(c > 0, f, b) * c
    ax = np.abs(x)
    front = sm(0.0, 0.45, c)
    raised = 0.008 * sm(0.02, 0.07, x)
    zb = 1.792 - 0.020 * sm(0.075, 0.0, ax) + raised  # the brow dips to the nose
    d = 0.024 * gauss(z - zb, 0.017) * sm(0.145, 0.09, ax)
    d = d - 0.016 * gauss(ax - EYE_X, 0.040) * gauss(z - EYE_Z, 0.026)
    d = d + 0.020 * gauss(ax - 0.108, 0.030) * gauss(z - 1.706, 0.022)  # cheeks pushed up by the grin
    d = d + 0.020 * gauss(ax, 0.075) * gauss(z - 1.658, 0.030)  # muzzle
    d = d + 0.024 * gauss(ax, 0.040) * gauss(z - 1.606, 0.018)  # chin
    d = d - 0.008 * gauss(z - mouth_z(x), 0.010) * sm(0.12, 0.10, ax)
    if fine:
        m = (z - mouth_z(x)) / np.maximum(gape(x), 1e-4)
        inside = sm(1.15, 0.85, np.abs(m)) * (ax < MOUTH_W)
        d = d - 0.007 * inside + 0.0045 * gauss(np.abs(m) - 1.5, 0.35) * (ax < MOUTH_W)
        # The creases of the grin, from the nose round the mouth's corners; bags; furrows.
        g = np.hypot((ax - 0.02) / 1.02, (z - 1.655) * 1.35)
        d = d - 0.006 * gauss(g - 0.104, 0.0045) * sm(1.625, 1.66, z) * sm(1.735, 1.71, z)
        for k in (0, 1):
            d = d - 0.0035 * gauss(np.hypot(ax - EYE_X, (z - EYE_Z) * 1.1) - 0.046 - 0.010 * k, 0.0022) * sm(1.745, 1.725, z)
        for i in range(3):
            d = d - 0.004 * gauss(z - 1.812 - 0.013 * i - 0.004 * np.sin(ax * 60 + i), 0.0026) * sm(0.11, 0.05, ax)
        d = d - 0.004 * gauss(ax - 0.010, 0.0025) * gauss(z - 1.785, 0.014)
        d = d + 0.0022 * noise(xyz(x, y, z), 70) + 0.0012 * noise(xyz(x, y, z), 170)
    d = d * front
    return xyz(x * (1 + 0.6 * d / 0.16), y - d, z)


def paint_head(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    ax = np.abs(x)
    front = (np.cos(face_angle(u)) > 0.05).astype(float)
    p = green(u, v, P, N)
    p.put(sm(1.80, 1.86, z), SKIN_LIGHT, 0.25)
    p.put(sm(1.66, 1.59, z), SKIN_DARK, 0.30)
    p.put(front * gauss(ax - 0.106, 0.030) * gauss(z - 1.704, 0.020), FLUSH, 0.55)
    p.put(front * gauss(ax, 0.040) * gauss(z - 1.615, 0.018), SKIN_LIGHT, 0.35)
    p.put(front * gauss(ax - EYE_X, 0.036) * gauss(z - EYE_Z, 0.030), 0x4b3524, 0.75)
    for k in range(3):
        p.put(front * gauss(z - 1.812 - 0.013 * k - 0.004 * np.sin(ax * 60 + k), 0.0024) * sm(0.11, 0.05, ax), SKIN_DARK, 0.7)
    g = np.hypot((ax - 0.02) / 1.02, (z - 1.655) * 1.35)
    p.put(front * gauss(g - 0.104, 0.004) * sm(1.625, 1.66, z) * sm(1.735, 1.71, z), 0x39371a, 0.75)
    p.put(front * sm(0.35, 1.0, fbm(P + 7, 34)), 0x6c5a2c, 0.40)
    for wx, wz, wr in ((0.118, 1.668, 0.0075), (-0.040, 1.612, 0.0085), (-0.128, 1.735, 0.006), (0.030, 1.838, 0.007)):
        q = np.hypot(x - wx, z - wz) / wr
        p.put(front * sm(1.5, 1.0, q), SKIN_DARK, 0.8).put(front * sm(1.0, 0.4, np.hypot(x - wx + 0.0015, z - wz - 0.002) / wr), 0xa07c46, 0.9)
    # The grin: dark lips, black inside, a row of small bad teeth in the gum, with gaps.
    m = (z - mouth_z(x)) / np.maximum(gape(x), 1e-4)
    in_w = front * (ax < MOUTH_W)
    p.put(in_w * sm(2.1, 1.3, np.abs(m)), 0x6b4a2b, 0.85)
    p.put(front * gauss(np.hypot(ax - MOUTH_W, z - mouth_z(x)), 0.007), 0x2b2413, 0.8)
    p.put(in_w * (np.abs(m) < 1), 0x230d0c)
    p.put(in_w * (np.abs(m) < 1) * (m < -0.3) * (ax < 0.07), 0x7c2f2c, 0.8)
    q = x / 0.0165 + 0.3
    n = np.floor(q)
    r = q - n - 0.5
    has = np.isin(n, [-5, -4, -2, -1, 1, 2, 4, 5])
    length = 0.75 + 0.5 * np.modf(np.abs(np.sin(n * 91.7)) * 10)[0]
    p.put(in_w * has * (m < 1.0) * (m > 1 - 1.5 * length * (1 - 0.8 * (2 * np.abs(r)) ** 3)) * (np.abs(r) < 0.43), TOOTH)
    p.put(in_w * has * (m < 1.0) * (m > 0.7) * (np.abs(r) < 0.45), 0x8a6a38, 0.7)
    # A pale scar through the brow on his right.
    s = x + 0.092 + 0.35 * (z - 1.79)
    p.put(front * (np.abs(s) < 0.0045) * (np.abs(z - 1.785) < 0.062), 0xcfc18e, 0.85)
    p.put(front * (np.abs(np.abs(s) - 0.007) < 0.0025) * (np.abs(z - 1.785) < 0.062), SKIN_DARK, 0.6)
    return p.c


H.add('head', goblin_head, 26, HEAD_V, (400, 300), paint_head, head_only, ao=0.45)
add('neck', tube([(0, 0.02, 1.46), (0, 0.01, 1.54), (0, 0.0, 1.59)], [(0.095, 0.085), (0.080, 0.072), (0.080, 0.075)], (0, -1, 0)), 10, 2, (70, 40),
    lambda u, v, P, N: cloth(Paint(u.shape, 0xb8ab86), P, 0.1).mul(0.85 + 0.15 * np.cos(P[..., 2] * 420)).c, lambda p: bc.trunk_weights(p, neck=(1.50, 1.62)))

# ---- eyes: bulging, with lids of their own, his right one narrowed
EYE_R = 0.034


def eyeball(s):
    c = np.array([s * EYE_X, -0.098, EYE_Z])
    f = np.array([s * 0.18, -1, 0.0])
    f = f / np.linalg.norm(f)
    side = np.array([-f[1], f[0], 0.0])

    def fn(u, v, fine):
        a, e = u * 2 * PI, v * math.radians(105)
        return c + EYE_R * (np.cos(e)[..., None] * f + (np.sin(e) * np.cos(a))[..., None] * side + np.sin(e)[..., None] * np.sin(a)[..., None] * np.array([0, 0, 1.0]))

    def paint(u, v, P, N):
        q = (P - c) / EYE_R
        h, z = q @ side, q[..., 2]
        h = h - 0.06  # both look a little to his left
        r = np.hypot(h, z)
        p = Paint(u.shape, 0xf3cf45)
        p.put(sm(0.55, 1.0, r), 0xb5702a, 0.75)
        p.put(sm(0.4, 1.0, noise(xyz(np.arctan2(h, z) * 6, r * 2, 0), 1.0)) * sm(0.45, 0.8, r), 0xa03a22, 0.6)
        p.put(np.abs(r - 0.50) < 0.045, 0x8a4c14, 0.9)
        p.put(r < 0.46, 0xffdf3c)
        p.put(sm(0.46, 0.15, r), 0xffa51e, 0.5)
        p.put(np.abs(h) < 0.135 * np.sqrt(np.clip(1 - (z / 0.47) ** 2, 0, 1)), 0x120c08)
        return p.put(np.hypot(h - 0.19, z - 0.20) < 0.085, 0xffffff).c
    return fn, paint


def eyelid(s, upper, edge, tilt):
    """A lid round the eye: from behind it to `edge` degrees above its middle, `tilt` degrees higher at the outer corner."""
    c = np.array([s * EYE_X, -0.098, EYE_Z])

    def fn(u, v, fine):
        a = (u - 0.5) * 2 * math.radians(86)
        out = np.sin(a)
        far = 118 if upper else -105
        e = np.radians(far + (edge + tilt * out - far) * v)
        r = EYE_R * (1.10 + 0.06 * v)
        if fine:
            r = r + 0.0016 * np.cos(v * 26) * sm(0.2, 0.7, v)
        ca = np.cos(a) ** 0.8
        return c + np.stack([s * r * np.sin(a), -r * ca * np.cos(e), r * ca * np.sin(e)], -1)

    def paint(u, v, P, N):
        p = green(u, v, P, N)
        p.put(sm(0.5, 0.9, v), 0x7d4c2c if upper else 0x96603a, 0.55)
        return p.put(v > 0.90, 0x1e150c).c
    return fn, paint, lambda P: c


for s, n in ((1, 'L'), (-1, 'R')):
    fn, paint = eyeball(s)
    H.add(f'eye{n}', fn, 10, [0, 0.35, 0.68, 1.0], (70, 64), paint, head_only, ao=0.25, bump=0.0)
    fn, paint, axis = eyelid(s, True, 30 if s > 0 else 15, 14)
    H.add(f'lid{n}', fn, 7, 3, (70, 40), paint, head_only, closed=False, axis=axis, ao=0.4)
    fn, paint, axis = eyelid(s, False, -34 if s > 0 else -20, 4)
    H.add(f'low{n}', fn, 7, 2, (60, 30), paint, head_only, closed=False, axis=axis, ao=0.4)
    up = 0.018 if s > 0 else -0.004
    H.lock(f'brow{n}', [(s * 0.012, -0.136, 1.768), (s * 0.045, -0.152, 1.790 + up * 0.6), (s * 0.085, -0.142, 1.808 + up), (s * 0.120, -0.116, 1.814 + up), (s * 0.150, -0.104, 1.836 + up)],
           [(0.012, 0.012), (0.0175, 0.016), (0.0170, 0.016), (0.012, 0.012), (0.001, 0.001)], (0, -1, 0), (0x3a3020, 0x1b150d, 0x75653f), sides=5, segs=4, size=(40, 66), weights=head_only, mirror=False)

# ---- the last of his hair
for i, (x, y, tx, ty, tz) in enumerate(((-0.020, 0.010, -0.125, 0.010, 1.874), (0.022, 0.020, 0.115, 0.060, 1.872), (-0.004, -0.010, -0.075, -0.085, 1.872))):
    H.lock(f'wisp{i}', [(x, y, 1.852), (x + (tx - x) * 0.25, y + (ty - y) * 0.2, 1.852 + (tz - 1.852) * 0.6), (x + (tx - x) * 0.60, y + (ty - y) * 0.55, tz), (tx, ty, tz - 0.022)],
           [(0.012, 0.012), (0.010, 0.010), (0.007, 0.007), (0.001, 0.001)], (0.3, 1, 0), (0x3a3020, 0x1b150d, 0x75653f), sides=4, segs=4, size=(24, 40), weights=head_only, mirror=False, seed=i)

# ---- the nose
NOSE = [(0, -0.085, 1.742), (0, -0.140, 1.750), (0, -0.194, 1.750), (0, -0.244, 1.728), (0, -0.272, 1.690), (0, -0.270, 1.654)]


def nose_d(u, v, P, fine):
    # The wings, low on both sides near its root, and a lump on the bridge.
    d = 0.010 * gauss(np.abs(P[..., 0]) - 0.030, 0.014) * gauss(P[..., 1] + 0.158, 0.020) * sm(1.745, 1.725, P[..., 2])
    if fine:
        d = d + 0.0016 * noise(P, 90) + 0.007 * gauss(np.linalg.norm(P - WART, axis=-1), 0.009) + 0.005 * gauss(np.linalg.norm(P - WART2, axis=-1), 0.006)
        d = d - 0.0024 * gauss(np.sin(P[..., 1] * 300 + 0.5), 0.25) * sm(-0.17, -0.15, P[..., 1]) * sm(1.745, 1.755, P[..., 2])
    return d


WART, WART2 = np.array([0.016, -0.200, 1.773]), np.array([-0.022, -0.250, 1.738])


def paint_nose(u, v, P, N):
    p = green(u, v, P, N)
    p.put(sm(-0.13, -0.24, P[..., 1]), FLUSH, 0.68)
    p.put(sm(-0.235, -0.272, P[..., 1]) * sm(0.2, 0.8, N[..., 2] * 0.5 - N[..., 1] * 0.6), 0xe09a6c, 0.55)
    for w, r in ((WART, 0.0095), (WART2, 0.0065)):
        p.put(sm(r, r * 0.6, np.linalg.norm(P - w, axis=-1)), 0x6b4a26, 0.85)
    ax = np.abs(P[..., 0])
    p.put(sm(1.0, 0.6, np.hypot((ax - 0.020) / 0.010, (P[..., 1] + 0.172) / 0.016)) * sm(-0.3, -0.7, N[..., 2]), 0x1c1009)
    return p.c


H.add('nose', displaced(tube(NOSE, [(0.036, 0.026), (0.034, 0.031), (0.028, 0.027), (0.027, 0.028), (0.023, 0.026), (0.002, 0.002)], (1, 0, 0)), nose_d),
    10, [0, 0.18, 0.36, 0.52, 0.67, 0.80, 0.90, 0.96, 1.0], (130, 150), paint_nose, head_only, ao=0.45)

# ---- snaggle teeth that stand out over the lips
for i, (x, top, l, r, lean) in enumerate([(0.052, True, 0.034, 0.0095, 0.004), (-0.026, False, 0.036, 0.0100, -0.004), (-0.074, True, 0.026, 0.0080, -0.003), (0.082, False, 0.026, 0.0080, 0.003)]):
    z = mouth_z(x) + (0.009 if top else -0.009)
    y = -0.150 + 5.0 * x * x
    k = -1 if top else 1
    H.add(f'tooth{i}', tube([(x, y + 0.002, z - k * 0.012), (x, y - 0.003, z), (x + lean * 0.5, y - 0.006, z + k * l * 0.55), (x + lean, y - 0.002, z + k * l)],
                          [(r, r * 0.8), (r, r * 0.8), (r * 0.75, r * 0.6), (0.001, 0.001)], (0, -1, 0)), 5, [0, 0.33, 0.68, 1], (24, 36),
        lambda u, v, P, N: Paint(u.shape, TOOTH).put(sm(0.5, 0.2, v), 0x8f6f38, 0.8).mul(1 + 0.08 * noise(P, 200)).c, head_only, ao=0.3)

# ---- the ears
EAR_PATH = [(0.124, 0.015, 1.762), (0.200, 0.036, 1.786), (0.310, 0.074, 1.822), (0.430, 0.112, 1.832), (0.545, 0.142, 1.782), (0.606, 0.155, 1.664)]
EAR = profile([  # v: above and below the path, thickness, cup
    (0.0, 0.034, 0.036, 0.022, 0.004), (0.10, 0.042, 0.044, 0.020, 0.012), (0.28, 0.066, 0.076, 0.014, 0.028), (0.48, 0.070, 0.092, 0.011, 0.032),
    (0.68, 0.052, 0.064, 0.009, 0.024), (0.86, 0.026, 0.036, 0.007, 0.011), (1.0, 0.001, 0.001, 0.001, 0.0)])
EAR_V = [0, 0.10, 0.22, 0.34, 0.46, 0.54, 0.60, 0.66, 0.78, 0.90, 1.0]
_ear = CubicSpline(np.linspace(0, 1, 6), np.array(EAR_PATH, float))


def ear(s, notch):
    def fn(u, v, fine):
        c, a = _ear(v), _ear(v, 1)
        a = a / np.linalg.norm(a, axis=-1, keepdims=True)
        fwd = np.array([0.30, -1.0, 0.10])
        fwd = fwd - a * (a @ fwd)[..., None]
        fwd = fwd / np.linalg.norm(fwd, axis=-1, keepdims=True)
        up = np.cross(a, fwd)
        up = up * np.sign(up[..., 2:3])
        hi, lo, th, cup = EAR(v)
        if notch:
            lo = lo * (1 - 0.95 * np.clip(1 - np.abs(v - 0.60) / 0.065, 0, 1))
            hi = hi * (1 - 0.50 * np.clip(1 - np.abs(v - 0.34) / 0.11, 0, 1))
        ang = u * 2 * PI
        k, n = np.cos(ang), np.sin(ang)
        across = np.where(k > 0, hi, lo) * np.sign(k) * np.abs(k) ** 0.8
        d = th * n - cup * (1 - k * k) - 0.012 * sm(0.6, 0.0, v) * k
        if fine:
            d = d + (n > 0) * (0.007 * gauss(np.abs(k) - 0.78, 0.09) - 0.004 * gauss(np.sin(k * 7 + v * 5), 0.35) * sm(0.85, 0.3, v)) + 0.0015 * noise2(k * 6, v * 20, 5)
        P = c + up * across[..., None] + fwd * d[..., None]
        return P * np.array([s, 1, 1])

    def paint(u, v, P, N):
        k, n = np.cos(u * 2 * PI), np.sin(u * 2 * PI)
        p = green(u, v, P, N)
        p.put(sm(0.45, 1.0, v), FLUSH, 0.55)
        inner = sm(0.05, 0.35, n) * sm(0.86, 0.62, np.abs(k)) * sm(1.0, 0.8, v)
        p.put(inner, INNER_EAR, 0.85)
        p.put(inner * gauss(np.sin(k * 7 + v * 5), 0.35), 0x7c3f33, 0.55)
        p.put(inner * sm(0.35, 0.05, v), 0x3b1f19, 0.8)
        # Veins on the back.
        p.put((n < 0) * gauss(np.sin(k * 5 + 2.5 * noise2(v * 6, k, 3)), 0.12) * sm(0.05, 0.2, v), SKIN_DARK, 0.5)
        if notch:
            p.put(gauss(v - 0.60, 0.05) * (k < 0) + 0.7 * gauss(v - 0.34, 0.07) * (k > 0.5), 0x8f3f2c, 0.6)
        return p.c
    return fn, paint


for s, n in ((1, 'L'), (-1, 'R')):
    fn, paint = ear(s, s > 0)
    H.add(f'ear{n}', fn, 10, EAR_V, (150, 190), paint, head_only, ao=0.5)


def brass(u, v, P, N):
    return metal(Paint(u.shape, BRASS), P, N, 1.0, 0.12).c


def hoop(c, r, thick, tilt=0.0):
    pts = [(c[0] + r * math.sin(a) * math.cos(tilt), c[1] + r * math.sin(a) * math.sin(tilt), c[2] + r * math.cos(a)) for a in np.linspace(0, 2 * PI, 9)]
    return tube(pts, [(thick, thick)] * 9, (-math.sin(tilt), math.cos(tilt), 0.01))


_low = ear(-1, False)[0]
for i, (v, r_, th) in enumerate(((0.44, 0.044, 0.0095), (0.64, 0.033, 0.0085))):
    q = _low(np.array(0.5), np.array(v), False)
    H.add(f'ring{i}', hoop((q[0], q[1] - 0.004, q[2] - r_ * 0.72), r_, th, 0.9), 5, 8, (30, 90), brass, head_only)

# ================================================================ rope round the waist


def rope(u, v, P, N):
    p = Paint(u.shape, ROPE)
    s = np.sin(u * 2 * PI + v * 170)
    p.put(sm(0.0, -0.9, s), 0x54411f, 0.85).put(sm(0.5, 1.0, s), 0xd9c08a, 0.6)
    return p.mul(1 + 0.12 * noise(P, 160)).c


ROPE_T = np.linspace(-1.25, 1.25, 9)
add('rope', tube([(0.242 * math.sin(t), -0.240 * math.cos(t), 0.935 - 0.020 * math.cos(t) + 0.012 * t) for t in ROPE_T], [(0.0175, 0.0175)] * 9, (0, 0, 1)), 6, 9, (50, 240), rope, robe_weights)
KNOT = (0.035, -0.255, 0.918)
add('rope_knot', slab(KNOT, (0.034, 0.026, 0.028), 2.6), 7, SLAB_V, (50, 40), lambda u, v, P, N: rope(u, v * 0.3, P, N), at(KNOT))
for i, (dx, l) in enumerate(((-0.030, 0.20), (0.034, 0.145))):
    x, y, z = KNOT
    add(f'rope_end{i}', tube([(x, y, z), (x + dx, y - 0.010, z - 0.05), (x + dx * 1.3, y - 0.004, z - l * 0.75), (x + dx * 1.5, y - 0.004, z - l)],
                             [(0.013, 0.013), (0.014, 0.014), (0.014, 0.014), (0.020, 0.012)], (0, -1, 0)), 5, 3, (36, 70), lambda u, v, P, N: rope(u, v * 0.35, P, N), at(KNOT))

# ================================================================ the bandolier and the loot on it
strap_z = lambda t: 1.262 - 0.250 * np.sin(t) - 0.03 * np.cos(t)


def strap(u, v, fine):
    t = turn(u)
    return surf(t, strap_z(t) + (v - 0.5) * 0.058, 0.017 + 0.004 * np.sin(PI * v) + 0.010 * sm(1.32, 1.45, strap_z(t)))


def paint_strap(u, v, P, N):
    p = leather(Paint(u.shape, STRAP), P)
    p.put(np.abs(np.abs(v - 0.5) - 0.44) < 0.06, 0x2a1a10, 0.8)
    p.put(stitches(u * 90, np.abs(v - 0.5) - 0.31, 0.04), 0xc8a873, 0.8)
    q = u * 26
    return p.put(np.hypot((q - np.floor(q) - 0.5) * 1.1, (v - 0.5) * 1.3) < 0.17, BRASS_LIGHT, 0.9).c


add('strap', strap, 24, [0, 1], (420, 30), paint_strap, robe_weights, axis=INSIDE)


def hang(t, drops, off=0.030):
    """Points down the front from the bandolier at heading t."""
    z = float(strap_z(t))
    return [tuple(surf(np.array(t), np.array(z - d), off)) for d in drops]


def disc(c, n, r, h, up=(0, 0, 1)):
    """A shallow dome facing `n`: v from its middle out to its rim, and a little back."""
    c, n = np.array(c, float), np.array(n, float)
    n = n / np.linalg.norm(n)
    b = np.array(up, float) - n * (n @ np.array(up, float))
    b = b / np.linalg.norm(b)
    a = np.cross(b, n)

    def fn(u, v, fine):
        t = u * 2 * PI
        rr = r * np.minimum(v / 0.8, 1.0)
        d = h * np.sqrt(np.clip(1 - (v / 0.95) ** 2, 0, 1)) - h * 0.8 * sm(0.8, 1.0, v)
        return c + (rr * np.cos(t))[..., None] * a + (rr * np.sin(t))[..., None] * b + d[..., None] * n
    fn.frame = (c, a, b, r)
    return fn


def out_at(t):
    return (math.sin(t), -math.cos(t), 0.0)


# A spoon.
p0 = hang(-0.10, (0.0, 0.05, 0.10, 0.135, 0.165, 0.195), 0.030)
add('spoon', tube(p0, [(0.0095, 0.006), (0.0065, 0.005), (0.0065, 0.005), (0.018, 0.006), (0.025, 0.008), (0.003, 0.002)], (0, -1, 0)), 6, [0, 0.4, 0.55, 0.7, 0.85, 1], (40, 90),
    lambda u, v, P, N: metal(Paint(u.shape, 0xa8a69c), P, N, 1.0, 0.15).put((v > 0.64) * gauss((v - 0.80) / 0.11, 0.9) * (np.sin(u * 2 * PI) > 0.3), 0x55524c, 0.6).c, at(p0[2]))
# A fang.
p1 = hang(-0.40, (0.0, 0.03, 0.07, 0.105), 0.028)
add('fang', tube(p1, [(0.013, 0.012), (0.015, 0.013), (0.011, 0.010), (0.001, 0.001)], (0, -1, 0)), 6, 3, (36, 50),
    lambda u, v, P, N: Paint(u.shape, TOOTH).put(sm(0.7, 1.0, v), 0x9b8048, 0.6).put(v < 0.22, STRAP).mul(1 + 0.1 * noise(P, 160)).c, at(p1[1]))
# A great iron key.
p2 = hang(0.24, (-0.005, 0.045, 0.10, 0.165), 0.030)
iron = lambda u, v, P, N: metal(Paint(u.shape, 0x7b7672), P, N, 0.9, 0.35).c
add('key_bow', hoop((p2[0][0], p2[0][1] - 0.004, p2[0][2] - 0.028), 0.022, 0.0065, 0.2), 4, 7, (26, 60), iron, at(p2[1]))
add('key', tube([p2[1], p2[2], p2[3]], [(0.0075, 0.0075)] * 3, (0, -1, 0)), 5, 2, (24, 50), iron, at(p2[1]))
bit = np.array(p2[3])
add('key_bit', slab((bit[0] + 0.015, bit[1], bit[2] + 0.014), (0.018, 0.006, 0.013), 8), 4, [0.4, 0.55, 1.0], (24, 24), iron, at(p2[1]))
# A pocket watch, stopped.
W = np.array(hang(0.62, (0.085,), 0.034)[0])


def paint_watch(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.05)
    t = u * 2 * PI
    p.put(v < 0.60, 0xe9dfc2)
    p.put((v > 0.44) & (v < 0.55) & (np.abs(((t / (2 * PI) * 12 + 0.5) % 1) - 0.5) < 0.16), 0x241d18)
    q = v * np.exp(1j * t)
    for a, l in ((0.9, 0.44), (2.6, 0.30)):
        k = q * np.exp(-1j * a)
        p.put((np.abs(k.imag) < 0.045) & (k.real > -0.05) & (k.real < l), 0x241d18)
    return p.put(np.abs(v - 0.62) < 0.03, 0x5c4218).c


add('watch', disc(W, (math.sin(0.62), -math.cos(0.62), 0.25), 0.044, 0.012), 10, [0, 0.62, 0.8, 1], (76, 60), paint_watch, at(W))
add('watch_ring', hoop((W[0], W[1], W[2] + 0.054), 0.014, 0.0055, 0.5), 4, 6, (20, 40), brass, at(W))

# ---- the coat's brass: buttons at the ends of the frogs (one gone), two on the half-belt
B = 0
for s in (1, -1):
    for i, zf in enumerate(FROGS):
        if s > 0 and i in (2, 0) or s < 0 and i == 0:
            continue  # lost, or under the collar
        zz = zf + 0.10 * 0.10
        t = s * (math.radians(float(COAT(np.array(zz))[3])) + 0.152 / (float(COAT(np.array(zz))[0]) * 0.95))
        c = np.array(surf(np.array(t), np.array(zz), 0.003))
        add(f'button{B}', disc(c, out_at(t), 0.018, 0.012), 7, [0, 0.7, 1], (28, 22), brass, at(c))
        B += 1
for s in (-1, 1):
    c = surf(np.array(PI + s * 0.74), np.array(1.045), 0.003)
    add(f'button{B}', disc(c, out_at(PI + s * 0.74), 0.024, 0.014), 7, [0, 0.7, 1], (32, 26), brass, at(c))
    B += 1

# ---- the medal, pinned on upside down: the star above, its ribbon falling from it
MT = 0.93
mc = np.array(surf(np.array(MT), np.array(1.315), 0.010))


def paint_medal(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.0)
    star = 0.42 + 0.30 * np.abs(((u * 5) % 1) - 0.5) * 2
    p.put(v < star, BRASS_LIGHT)
    p.put(np.abs(v - star) < 0.045, 0x5c4218)
    return p.put(v < 0.16, 0x8d2a22).c


add('medal', disc(mc + np.array(out_at(MT)) * 0.006, out_at(MT), 0.036, 0.012), 10, [0, 0.75, 1], (60, 44), paint_medal, at(mc))


def ribbon(u, v, fine):
    w = 0.024 + 0.008 * v
    t = MT + (u - 0.5) * 2 * w / 0.24
    return surf(t, 1.300 - v * 0.105 + 0.018 * v * np.cos((u - 0.5) * 2 * PI), 0.012 + 0.004 * np.sin(v * 5))


add('ribbon', ribbon, 2, 2, (40, 56), lambda u, v, P, N: cloth(Paint(u.shape, 0xe3d9bd).put(np.abs(u - 0.5) < 0.16, 0x2f3a2c).put(np.abs(np.abs(u - 0.5) - 0.38) < 0.07, 0x2f3a2c), P).c,
    at(mc), closed=False, axis=INSIDE)

# ---- one tarnished epaulette, on his left; its fellow is long sold


def epaulette(u, v, fine):
    x = 0.190 + 0.180 * v
    w = np.interp(v, [0, 0.35, 0.55, 0.62, 1.0], [34, 58, 74, 80, 84])
    ang = PI / 2 + (u - 0.5) * 2 * np.radians(w)
    off = np.interp(v, [0, 0.3, 0.50, 0.58, 0.66, 1.0], [0.006, 0.016, 0.026, 0.030, 0.020, 0.024])
    if fine:
        off = off + 0.004 * np.cos(u * 2 * PI * 17) * sm(0.62, 0.68, v) + 0.004 * gauss(v - 0.56, 0.03)
    x = x + 0.022 * v ** 4 * np.cos(u * 2 * PI * 4)
    return sleeve_at(x, ang, off)


def paint_epaulette(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 0.7, 0.12)
    p.put((v < 0.48) & knot(v * 7, np.clip((u - 0.25) * 2, 0, 1)), BRASS_LIGHT, 0.7)
    e = np.minimum(u, 1 - u)
    p.put((e < 0.09) & (v < 0.5), 0x6b4d1c, 0.8)
    fringe = v > 0.63
    p.put(fringe & (np.cos(u * 2 * PI * 17) < -0.2), 0x573d16, 0.85)
    p.put(np.abs(v - 0.62) < 0.02, 0x4c3412)
    return p.put(sm(0.4, 1.1, noise(P, 26)), 0x5d5a3a, 0.5).c


add('epaulette', epaulette, 9, [0, 0.32, 0.56, 0.66, 1.0], (120, 120), paint_epaulette,
    lambda p: bc.blend({'spine': 1}, {'upperArm_L': 1}, 0.70 + 0.25 * bc.smooth(0.16, 0.26, p.x)), closed=False, axis=lambda P: np.stack([P[..., 0], 0 * P[..., 0], 0 * P[..., 0] + 1.50], -1))

# ---- the swag: a tied sack on his left hip, behind; a dented pot lid on the right
ST = 2.02
sc = np.array(surf(np.array(ST), np.array(0.86), 0.050))
SACK = profile([(0, -0.115, 0.004), (0.10, -0.110, 0.050), (0.30, -0.070, 0.092), (0.50, -0.005, 0.092), (0.70, 0.060, 0.056), (0.80, 0.085, 0.024), (0.90, 0.108, 0.036), (1.0, 0.132, 0.050)])


def sack(u, v, fine):
    z, r = SACK(v)
    t = turn(u)
    r = r * (1 + 0.10 * np.sin(2 * t + 1) + 0.08 * np.sin(3 * t + z * 30))
    if fine:
        r = r + 0.005 * np.cos(13 * t) * sm(0.45, 0.8, v) + 0.005 * noise2(t * 3, z * 30, 2)
    return sc + xyz(r * np.sin(t), -0.85 * r * np.cos(t), z)


def paint_sack(u, v, P, N):
    p = Paint(u.shape, 0xa88c5c)
    p.mul(1 + 0.14 * np.sign(np.sin(u * 260)) * np.sign(np.sin(v * 170)) + 0.14 * noise(P, 34))
    p.put(sm(0.2, 1.0, fbm(P, 18)), 0x5f4a2c, 0.55)
    p.put(np.abs(v - 0.80) < 0.035, 0x3a2716)
    return p.put(sm(0.35, 0.0, v), 0x4a3823, 0.5).c


add('sack', sack, 10, [0, 0.10, 0.30, 0.52, 0.70, 0.80, 1.0], (140, 100), paint_sack, at(sc))
LT = -1.28
lc = np.array(surf(np.array(LT), np.array(0.90), 0.016))
_lid = disc(lc, (*out_at(LT)[:2], 0.12), 0.098, 0.034)


def lid(u, v, fine):
    P = _lid(u, v, fine)
    n = np.array(out_at(LT))
    d = -0.020 * gauss(v - 0.62, 0.2) * gauss(np.sin(PI * (u - 0.30)), 0.35)
    if fine:
        d = d + 0.003 * gauss(v - 0.62, 0.03) - 0.003 * gauss(v - 0.70, 0.03) + 0.0015 * noise(P, 60)
    return P + n * np.asarray(d)[..., None]


add('lid_', lid, 12, [0, 0.4, 0.66, 0.8, 1], (120, 90), lambda u, v, P, N: metal(Paint(u.shape, 0x8b8579), P, N, 1.0, 0.40).put(np.abs(v - 0.68) < 0.03, 0x3f3830, 0.8).c, at(lc))
add('lid_knob', disc(lc + np.array(out_at(LT)) * 0.034, out_at(LT), 0.018, 0.020), 6, [0, 0.6, 1], (24, 24), lambda u, v, P, N: leather(Paint(u.shape, 0x4a2f1c), P).c, at(lc))

result = M.finish()
