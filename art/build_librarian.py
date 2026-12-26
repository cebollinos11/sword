"""
Generates the Librarian Body: "The Lorekeeper", a brilliant, severe, slightly dishevelled scholar in huge round brass spectacles, who
carries her whole archive, tomes, scrolls and map tubes, on a frame on her back; a Team-coloured overgown over a cream underskirt.

    python art/build_librarian.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

HARD = set()  # the pieces drawn with crisp edges: books, posts, the shelf


class Crisp(Model):
    """A Model whose `HARD` pieces are smooth only where their faces meet at less than 46 degrees, so a book keeps its corners."""

    def _build(self, B, p, mirror):
        n = super()._build(B, p, mirror)
        if p.name in HARD:
            me = B.parts[-1].data
            round_ = {}
            for f in me.polygons:
                for i in f.vertices:
                    round_.setdefault(i, []).append((np.array(f.normal), f.area))
            out = []
            for f in me.polygons:
                own = np.array(f.normal)
                for i in f.vertices:
                    s = sum(m * a for m, a in round_[i] if m @ own > 0.69)
                    out.append(tuple(s / np.linalg.norm(s)))
            me.normals_split_custom_set(out)
        return n


M = Crisp('librarian')
add = M.add


def drape(p):
    """All her skirts alike: hanging from the waist and following the legs, but the shins more than the knees behind, so that they cover her heels in a crouch."""
    behind = bc.smooth(-0.04, 0.12, p.y)
    w = bc.drape_weights(p, shins=0.55 + 0.40 * behind)
    return bc.blend(w, {'hips': 1}, 0.25 * behind * bc.smooth(1.0, 0.7, p.z))


SPINE = bc.rigid('spine')
HEAD = bc.rigid('head')

# ---- colours (sRGB)
NAVY, NAVY_LIGHT, NAVY_DARK = 0x34405f, 0x5a6990, 0x1b2236
CREAM, CREAM_LIGHT, CREAM_DARK = 0xd9cba9, 0xf1e7cd, 0x8d7a5c
LEATHER, LEATHER_DARK, LEATHER_LIGHT = 0x6d472d, 0x35231a, 0xa5784e
PARCHMENT, PARCH_DARK = 0xdcc99c, 0x8e7146
BRASS, BRASS_LIGHT, BRASS_DARK = 0xbb8f47, 0xf6dc96, 0x5c4020
OXBLOOD, OCHRE, GREEN, WOOD = 0x7a362d, 0xa87c3a, 0x3e5a43, 0x74502f
HAIRS = (0x84705f, 0x463830, 0xb9a996)
SKIN = 0xe8bfa2


def brass(shape, P, N):
    return metal(Paint(shape, BRASS), P, N, 0.9, dents=0.6).put(sm(0.2, 1.0, noise(P, 60)), BRASS_DARK, 0.30)


def hide(shape, P, colour=LEATHER, amount=0.9):
    return leather(Paint(shape, colour), P, amount)


# ================================================================ her shape: narrow at the waist, the gown flaring to a train behind
BODY = profile([  # z: half width, half depth, y of the middle
    (0.035, 0.335, 0.325, 0.060), (0.20, 0.288, 0.278, 0.046), (0.45, 0.240, 0.222, 0.028), (0.70, 0.206, 0.180, 0.012), (0.92, 0.178, 0.146, 0.002),
    (1.02, 0.152, 0.122, 0.0), (1.09, 0.122, 0.096, 0.0), (1.15, 0.106, 0.083, 0.0), (1.23, 0.112, 0.086, 0.0), (1.33, 0.134, 0.096, 0.0),
    (1.42, 0.150, 0.100, 0.0), (1.50, 0.152, 0.086, 0.004), (1.545, 0.122, 0.062, 0.008), (1.575, 0.052, 0.049, 0.008), (1.61, 0.047, 0.048, 0.006)])


def body(t, z, out=0.0):
    """The point of her gown at the heading `t` (0 in front) and height `z`, `out` metres off it."""
    rx, ry, y0 = BODY(z)
    P = ring(t, rx + out, ry + out, y0, z)
    bust = 0.034 * gauss(z - 1.410, 0.050) * gauss(np.abs(P[..., 0]) - 0.062, 0.042) * sm(0.1, 0.5, np.cos(t))
    P[..., 1] -= bust + 0.010 * gauss(z - 1.41, 0.05) * gauss(P[..., 0], 0.05) * (np.cos(t) > 0)
    return P


def opening(z):
    """Half the angle the overgown stands open at in front."""
    return 0.17 + 0.30 * sm(1.08, 0.05, z) + 0.26 * sm(1.18, 1.46, z)


# ================================================================ the overgown (Team colour): sleeveless, from her shoulders to the hem
FOLDS = 7
GOWN_Z = np.array([1.572, 1.548, 1.50, 1.44, 1.39, 1.32, 1.23, 1.15, 1.08, 0.98, 0.80, 0.58, 0.36, 0.17, 0.040])
Z0, Z1 = 0.040, 1.572
v_of = lambda z: (Z1 - np.asarray(z)) / (Z1 - Z0)


def overgown(u, v, fine):
    z = Z1 - v * (Z1 - Z0)
    g = opening(z)
    s = u + 0.020 * np.sin(2 * PI * u) * sm(1.0, 0.3, z)
    t = g + s * (2 * PI - 2 * g)
    skirt = sm(1.10, 0.25, z)
    crest = np.cos(FOLDS * 2 * PI * u)
    d = 0.052 * skirt * (0.5 + 0.5 * crest) * (0.75 + 0.25 * np.sin(9 * u + 1))
    d = d + 0.006 * sm(1.15, 1.25, z)
    if fine:
        pull = gauss(z - 1.05, 0.10) + 0.7 * gauss(z - 1.24, 0.07)
        d = d + 0.0045 * pull * np.cos(90 * u + 3 * np.sin(12 * u))
        d = d + 0.008 * skirt * noise2(u * 26, z * 2.0, 11) + 0.0035 * noise2(u * 16 + z * 9, z * 8, 5)
    zz = z + sm(0.36, 0.04, z) * (0.030 + 0.012 * np.sin(17 * u + 0.5) + 0.010 * crest - 0.030 * sm(0.2, 0.5, u) * sm(0.8, 0.5, u))
    P = body(t, z, d)
    P[..., 2] = zz
    return P


def gown_shade(p, u, z):
    crest = np.cos(FOLDS * 2 * PI * u)
    p.mul(1 - 0.34 * sm(1.08, 0.5, z) * sm(0.2, -1.0, crest))
    return p.mul(1 + 0.08 * sm(1.0, 0.5, z) * sm(0.5, 1.0, crest))


def paint_overgown(u, v, P, N):
    z = Z1 - v * (Z1 - Z0)
    g = opening(z)
    p = Paint(u.shape, 0xcfcfcf)
    p.put(sm(0.45, 1.1, noise(P, 12) + 0.4 * noise(P, 60)), 0x9a9a9a, 0.35)
    # Seams of its panels.
    for k in (2, 5):
        p.put(np.abs(u - k / FOLDS) < 0.0022, 0x6a6a6a, 0.8)
    side = np.minimum(u, 1 - u) * (2 * PI - 2 * g) * BODY(z)[0]
    low = z - Z0
    w = 0.030 + 0.016 * sm(1.1, 0.3, z)
    hem = 0.062
    trim = (side < w) | (low < hem)
    p.put(trim, TEAM_DARK)
    inner = (side < w) & (low > 0.004)
    p.put(inner & vine(z / 0.085, (side - 0.005) / (w - 0.010)), TEAM_LIGHT, 0.95)
    p.put(~(side < w) & vine(u * 24, (low - 0.010) / (hem - 0.018)), TEAM_LIGHT, 0.95)
    p.put(((np.abs(side - w) < 0.0028) & (low > hem)) | ((np.abs(low - hem) < 0.0028) & (side > w)), 0xf2f2f2, 0.9)
    p.put(side < 0.004, 0xe6e6e6, 0.8)
    # Darts down the bodice.
    p.put(stitches(z * 90, np.abs(P[..., 0]) - 0.075 - 0.02 * np.cos(z * 9), 0.0014) & (z > 1.18) & (P[..., 1] < 0), 0x6a6a6a, 0.7)
    cloth(p, P, 0.07)
    gown_shade(p, u, z)
    # A patch near the hem behind, ink spilt once, and the dust of the stacks.
    q = np.maximum(np.abs(P[..., 0] - 0.11 + 0.1 * (z - 0.42)), np.abs(z - 0.42 - 0.1 * P[..., 0]))
    p.put((q < 0.042) & (P[..., 1] > 0), 0xa6a6a6, 0.8).put((np.abs(q - 0.038) < 0.003) & ((P[..., 0] * 70 + z * 70) % 1 < 0.55) & (P[..., 1] > 0), 0xffffff, 0.9)
    return p.put(sm(0.30, 0.02, z + 0.07 * noise(P, 13) + 0.03 * noise(P, 60)), 0x6d6459, 0.50).c


add('overgown', overgown, 4 * FOLDS, v_of(GOWN_Z), (640, 470), paint_overgown, drape, closed=False, team=True, axis=lambda P: xyz(0, 0.01, P[..., 2]))

# ================================================================ in its opening: the navy gown's front above the belt, a cream underskirt below


def front_strip(z1, z0, out, folds):
    def fn(u, v, fine):
        z = z1 - v * (z1 - z0)
        a = (u - 0.5) * 2
        t = a * (opening(z) + 0.10 + 0.10 * sm(1.0, 0.1, z))
        skirt = sm(1.05, 0.3, z)
        d = out + folds * skirt * (0.5 + 0.5 * np.cos(3 * PI * a))
        if fine:
            d = d + 0.004 * skirt * np.cos(23 * a + 2 * np.sin(z * 7)) + 0.004 * noise2(a * 4, z * 7, 3) * skirt
            d = d + (z > 1.17) * (0.004 * sm(0.0055, 0.002, np.hypot(np.sin(t) * BODY(z)[0], ((z * 24) % 1 - 0.5) / 24)) + 0.0012 * noise2(a * 6, z * 22, 6))
        return body(t, z, d)
    return fn


def paint_underskirt(u, v, P, N):
    a = (u - 0.5) * 2
    z = P[..., 2]
    p = Paint(u.shape, CREAM)
    p.put(sm(0.2, 0.9, np.cos(23 * a + 2 * np.sin(z * 7))) * sm(1.0, 0.6, z), CREAM_LIGHT, 0.5)
    p.put(sm(-0.2, -0.95, np.cos(3 * PI * a)) * sm(1.0, 0.5, z), CREAM_DARK, 0.55)
    # Lines of small writing: she notes things down where she can.
    for z0, x0, x1 in ((0.60, -0.050, 0.030), (0.585, -0.050, 0.045), (0.570, -0.050, 0.010)):
        X = P[..., 0]
        p.put((np.abs(z - z0 - 0.0016 * np.sin(X * 900) * np.sin(X * 310)) < 0.0013) & (X > x0) & (X < x1) & (np.sin(X * 520) > -0.75), 0x2c3350, 0.75)
    band = (z > 0.105) & (z < 0.160)
    p.put(band & vine(P[..., 0] / 0.075, (z - 0.105) / 0.055), 0x4b5a80, 0.8)
    p.put(np.abs(np.abs(z - 0.1325) - 0.034) < 0.0025, 0x4b5a80, 0.8)
    cloth(p, P, 0.05)
    # Spots of ink.
    for x, h, r in ((0.045, 0.43, 0.012), (0.057, 0.405, 0.006), (-0.030, 0.30, 0.008)):
        p.put(np.hypot(P[..., 0] - x, z - h) < r * (1 + 0.3 * noise(P, 120)), 0x27304a, 0.85)
    return p.put(sm(0.26, 0.02, z + 0.07 * noise(P, 13)), 0x6b5b47, 0.55).c


add('underskirt', front_strip(1.13, 0.050, -0.012, 0.020), 8, [0, 0.10, 0.26, 0.44, 0.63, 0.82, 1.0], (170, 380), paint_underskirt, drape, closed=False, axis=lambda P: xyz(0, 0.05, P[..., 2]))


def paint_bodice(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    p = Paint(u.shape, NAVY)
    p.put(np.abs(np.abs(x) - 0.016) < 0.0016, NAVY_LIGHT, 0.7)
    b = np.hypot(x, ((z * 24) % 1 - 0.5) / 24)
    p.put(b < 0.0072, NAVY_DARK, 0.7).put(b < 0.0056, BRASS).put(np.hypot(x + 0.0012, ((z * 24) % 1 - 0.55) / 24) < 0.0024, BRASS_LIGHT)
    return cloth(p, P, 0.08).c


add('bodice', front_strip(1.572, 1.10, -0.003, 0), 8, [0, 0.10, 0.24, 0.34, 0.44, 0.60, 0.80, 1.0], (130, 190), paint_bodice, drape, closed=False, axis=lambda P: xyz(0, 0.05, P[..., 2]))

# ================================================================ a cream falling collar with a scholar's two bands


def collar(u, v, fine):
    t = 0.20 + u * (2 * PI - 0.40)
    a = np.minimum(t, 2 * PI - t)
    low = np.interp(a, [0.2, 0.5, 0.9, 1.35, 1.75, 2.3, PI], [1.488, 1.490, 1.522, 1.549, 1.550, 1.520, 1.500])
    z = 1.612 + (low - 1.612) * v
    out = 0.012 + 0.010 * np.sin(PI * v) + 0.006 * (1 - v)
    if fine:
        out = out + 0.002 * noise2(t * 5, v * 3, 7)
    return body(t, z, out)


def paint_collar(u, v, P, N):
    e = np.minimum(np.minimum(u, 1 - u) * 1.4, (1 - v) * 0.30)
    p = Paint(u.shape, CREAM_LIGHT)
    p.put(e < 0.034, 0xcdbd97, 0.7).put(np.abs(e - 0.036) < 0.006, 0x4b5a80, 0.8)
    return cloth(p, P, 0.04).put(sm(0.25, 0.0, v), CREAM_DARK, 0.45).c


add('collar', collar, 18, [0, 0.22, 0.55, 0.8, 1.0], (250, 70), paint_collar, bc.trunk_weights, closed=False, axis=lambda P: xyz(0, 0.01, P[..., 2] - 0.02), ao=0.6)


def bands(u, v, fine):
    z = 1.540 - v * 0.150
    x = 0.0045 + 0.004 * v + u * (0.018 + 0.014 * v)
    P = body(np.arcsin(np.clip(x / BODY(z)[0], -1, 1)), z, 0.013 + 0.004 * np.sin(PI * u))
    P[..., 2] += 0.006 * u * v
    return P


add('bands', bands, 2, 3, (40, 100), lambda u, v, P, N: cloth(Paint(u.shape, CREAM_LIGHT).put(np.minimum(np.minimum(u, 1 - u), (1 - v) * 4) < 0.14, 0xb9a67e, 0.7), P, 0.05).c, SPINE,
    closed=False, mirror=True, axis=lambda P: xyz(0, 0.05, P[..., 2]))


def paint_cameo(u, v, P, N):
    r = np.hypot(P[..., 0] / 0.017, (P[..., 2] - 1.541) / 0.021)
    p = brass(u.shape, P, N)
    return p.put(r < 0.70, 0x2d4a68).put(np.hypot(P[..., 0] + 0.004, P[..., 2] - 1.547) < 0.0035, 0xdff0ff, 0.9).put(np.abs(r - 0.72) < 0.06, BRASS_DARK, 0.8).c


add('cameo', slab((0, -0.098, 1.541), (0.017, 0.010, 0.021), 2.2), 8, SLAB_V, (34, 36), paint_cameo, SPINE)

# ================================================================ sleeves of the navy gown: gathered at the shoulder, deep bells lined in cream
SLEEVE = profile([  # x: half depth, top, bottom (z from the arm's middle)
    (0.095, 0.040, 0.026, -0.066), (0.16, 0.058, 0.040, -0.074), (0.22, 0.060, 0.044, -0.072), (0.31, 0.051, 0.044, -0.058), (0.43, 0.046, 0.043, -0.052),
    (0.51, 0.050, 0.046, -0.068), (0.60, 0.063, 0.052, -0.122), (0.69, 0.080, 0.057, -0.186), (0.752, 0.092, 0.062, -0.232)])
OUT = 0.76  # the share of v that is the outside
SLEEVE_X = np.array([0.095, 0.155, 0.22, 0.31, 0.42, 0.49, 0.55, 0.63, 0.70, 0.752])


def sleeve(u, v, fine):
    out = v < OUT
    back = np.clip((v - OUT) / (1 - OUT), 0, 1)
    x = np.where(out, 0.095 + v / OUT * 0.657, 0.752 - 0.17 * back)
    hy, top, bot = SLEEVE(x)
    ang = u * 2 * PI
    c, sn = np.cos(ang), np.sin(ang)
    mid, half = (top + bot) / 2, (top - bot) / 2
    d = 0.005 * np.cos(5 * ang + 1) * sm(0.55, 0.75, x)
    if fine:
        puff = gauss(x - 0.27, 0.05) + gauss(x - 0.125, 0.03)
        d = d + 0.004 * puff * np.cos(19 * ang + 2 * np.sin(3 * ang))
        d = d + 0.0055 * (gauss(x - 0.49, 0.07) + 0.35) * noise2(x * 42 + 3 * sn, 4 * c + 9, 31) + 0.004 * noise2(ang * 2.5, x * 5, 33) * sm(0.5, 0.7, x)
    hy = hy * (1 - 0.35 * sm(0.0, -1.0, sn) * sm(0.5, 0.75, x))
    # The lining: back up inside, closing on the wrist.
    k = np.where(out, 0.0, sm(0, 1, back))
    inset = np.where(out, 0, 0.007)
    hy, half, mid = (hy - inset) * (1 - k) + 0.034 * k, (half - inset) * (1 - k) + 0.034 * k, mid * (1 - k) + 0.002 * k
    slant = 0.034 * sm(0.55, 0.752, x) * sn
    return xyz(x + slant, (hy + d * (1 - k)) * c, 1.52 + mid + (half + d * (1 - k)) * sn)


def paint_sleeve(u, v, P, N):
    x = 0.095 + v / OUT * 0.657
    p = Paint(u.shape, NAVY)
    p.put(sm(0.3, 1.0, noise(P, 14)), NAVY_LIGHT, 0.25)
    band = (x > 0.672) & (x < 0.728)
    p.put(band, NAVY_DARK).put(band & vine(u * 9, (x - 0.676) / 0.048), BRASS, 0.95)
    p.put((np.abs(np.abs(x - 0.700) - 0.030) < 0.0024), BRASS_LIGHT, 0.75)
    p.mul(1 - 0.22 * sm(0.55, 0.7, x) * sm(0.2, -1.0, np.cos(5 * u * 2 * PI + 1)))
    cloth(p, P, 0.09)
    back = np.clip((v - OUT) / (1 - OUT), 0, 1)
    lining = Paint(u.shape, CREAM).put(sm(0.2, 1.0, np.cos(u * 2 * PI * 9)), CREAM_LIGHT, 0.4).put(sm(0.45, 1.0, back), 0x4a3c30, 0.75)
    return p.put((x > 0.742) | (v > OUT), cloth(lining, P, 0.05).c).c


add('sleeve', sleeve, 12, np.concatenate([(SLEEVE_X - 0.095) / 0.657 * OUT, [OUT + 0.012, 0.90, 1.0]]), (230, 330), paint_sleeve, arm_weights, mirror=True,
    axis=lambda P: xyz(P[..., 0], 0, P[..., 2][:, :-1].mean(1, keepdims=True)))


def paint_wrist(u, v, P, N):
    x = P[..., 0]
    p = Paint(u.shape, CREAM).mul(1 + 0.10 * np.cos(x * 240))
    p.put(np.abs(x - 0.768) < 0.012, CREAM_LIGHT).put(np.abs(x - 0.754) < 0.0025, 0x4b5a80)
    p.put(noise(P, 55) > 0.62, 0x2c3654, 0.7)
    return cloth(p, P).c


add('wrist', tube([(0.56, 0, 1.52), (0.66, 0, 1.52), (0.735, 0, 1.522), (0.786, 0, 1.526)], [(0.034, 0.034), (0.031, 0.031), (0.028, 0.026), (0.029, 0.024)], (0, 0, 1)),
    7, 3, (72, 64), paint_wrist, wrist_weights, mirror=True, ao=0.5)

# ================================================================ long, thin, ink-stained hands


def paint_hand(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.7)
    p.put(gauss(P[..., 0] - (GRIP[0] + 0.012), 0.010) * sm(1.535, 1.55, P[..., 2]), 0xbe8068, 0.40)
    ink = sm(0.45, 0.75, v + 0.25 * noise(P, 120)) * (P[..., 1] < -0.002)
    p.put(ink, 0x232c48, 0.80)
    return p.put(noise(P, 140) > 0.86, 0x2c3654, 0.6).c


M.hands(paint_hand, size=0.95, segs=4)

# ================================================================ plain shoes under the hem


def paint_shoe(u, v, P, N):
    p = hide(u.shape, P, 0x4a3428)
    p.put(P[..., 2] < 0.016, 0x17110e).put(np.abs(P[..., 2] - 0.019) < 0.002, LEATHER_LIGHT, 0.5)
    return p.put(sm(0.06, 0.0, P[..., 2] + 0.03 * noise(P, 50)), 0x5d4d3d, 0.5).c


M.feet(paint_shoe, width=0.82, length=1.0, height=0.85, curl=0.006, size=(70, 60))
add('shin', tube([(0.1, 0.008, 0.36), (0.1, 0.010, 0.22), (0.1, 0.004, 0.06)], [(0.038, 0.042), (0.040, 0.046), (0.032, 0.036)], (0, 1, 0)), 6, 2, (40, 40),
    lambda u, v, P, N: cloth(Paint(u.shape, NAVY_DARK), P).c, bc.leg_weights, mirror=True)

# ================================================================ her girdle, and what hangs from it


def belt_line(t):
    return 1.120 - 0.022 * np.cos(t)


def belt(u, v, fine):
    t = turn(u)
    z = belt_line(t) + 0.048 * (0.5 - v)
    return body(t, z, 0.012 + 0.006 * np.sin(PI * v))


def paint_belt(u, v, P, N):
    p = hide(u.shape, P)
    e = np.abs(v - 0.5)
    p.put(e > 0.40, LEATHER_DARK, 0.85).put(stitches(u * 90, e - 0.33, 0.035), 0xc9a877, 0.75)
    return p.put((e < 0.22) & vine(u * 13, (v - 0.28) / 0.44), LEATHER_DARK, 0.75).c


add('belt', belt, 20, [0, 0.12, 0.88, 1.0], (400, 40), paint_belt, drape)


def buckle(u, v, fine):
    """A round brass buckle: an open ring, its middle a dark hollow with the tongue across."""
    t = u * 2 * PI
    r = np.interp(v, [0, 0.35, 0.7, 1.0], [0.041, 0.034, 0.023, 0.0])
    out = np.interp(v, [0, 0.35, 0.7, 1.0], [0.0, 0.013, 0.004, 0.004])
    P = body(r * np.cos(t) / 0.11, 1.098 + r * np.sin(t), 0.017)
    P[..., 1] -= out
    return P


def paint_buckle(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - 1.098
    p = brass(u.shape, P, N)
    p.put(v > 0.68, LEATHER_DARK).put((v > 0.66) & (np.abs(z) < 0.005), BRASS_LIGHT)
    return p.put((v > 0.12) & (v < 0.55) & (np.abs((u * 12) % 1 - 0.5) < 0.14), BRASS_DARK, 0.7).c


add('buckle', buckle, 12, [0, 0.35, 0.7, 1.0], (64, 56), paint_buckle, drape, axis=lambda P: np.array([0, 0.1, 1.098]))


def hung(x, z):
    """What hangs from the belt moves as one, with the cloth it lies on."""
    w = drape(Vector((x, 0, z)))
    return lambda p: w


# ---- books: every one is the same rounded block, laid along its spine


def unit(a):
    a = np.array(a, float)
    return a / np.linalg.norm(a)


BOOK_U = np.array([0, 0.30, 0.35, 0.415, 0.485, 0.55, 0.60, 0.90, 1.0])
_T = [-1, -1, -0.86, -0.34, 0.34, 0.86, 1, 1, -1]
_D = [-1, 0.80, 0.93, 1.0, 1.0, 0.93, 0.80, -1, -1]
BOOK_V = [0, 0.10, 0.90, 1]


def book(name, centre, half, along, spine, cover, size, label=None, title=1, corners=False, belts=(), weights=SPINE, seed=0.0):
    """
    A book round `centre`, `half` (thickness, depth, length), its length `along`, its `spine` facing that way. `belts`: where, from -1 to 1
    along it, leather straps are buckled round it.
    """
    HARD.add(name)
    C, L = np.array(centre, float), unit(along)
    D = np.array(spine, float)
    D = unit(D - L * (D @ L))
    T = np.cross(L, D)
    ht, hd, hl = half

    def fn(u, v, fine):
        t, d = np.interp(u, BOOK_U, _T), np.interp(u, BOOK_U, _D)
        k = np.clip(np.minimum(v, 1 - v) / 0.10, 0, 1)
        l = np.interp(v, [0.10, 0.90], [-1, 1])
        if fine:
            r = 1.0 * (d > 0.79) * sum(gauss(l - q, 0.028 * 0.12 / hl) for q in (-0.72, -0.30, 0.30, 0.72))
            r = r + sum(1.3 * (np.abs(l - q) < 0.016 / hl) for q in belts)
            t, d = t * (1 + 0.004 / ht * r * k), d * (1 + 0.004 / hd * r * k)
        return C + (t * k * ht)[..., None] * T + (d * k * hd)[..., None] * D + (l * hl)[..., None] * L

    def paint(u, v, P, N):
        q = P - C
        t, d, l = q @ T / ht, q @ D / hd, q @ L / hl
        end = (v < 0.1) | (v > 0.9)
        p = hide(u.shape, P + seed, cover, 0.8)
        back = (d > 0.78) & ~end
        rib = back * sum(gauss(l - k, 0.045 * 0.12 / hl) for k in (-0.72, -0.30, 0.30, 0.72))
        p.mul(1 - 0.35 * back * sum(gauss(np.abs(l - k) - 0.012 / hl, 0.007 / hl) for k in (-0.72, -0.30, 0.30, 0.72)))
        p.put(rib, LEATHER_LIGHT, 0.45)
        gilt = back & (np.abs(np.abs(l) - 0.86) < 0.012 / hl * 0.35)
        p.put(gilt, 0xd9b060, 0.9)
        if label:
            lab = back & (np.abs(l) < 0.22) & (np.abs(t) < 0.80)
            p.put(lab, label)
            p.put(lab & (np.abs(np.abs(l) - 0.18) < 0.012), 0xe6c777, 0.9)
            p.put(lab & (np.abs(l) < 0.13) & runes(t * 2.2 + 9, (l + 0.13) / 0.26, title), 0xf0d48c, 0.95)
        mark = back & (np.abs(l - 0.51) < 0.10) & (np.abs(t) < 0.5)
        p.put(mark & (np.abs(np.abs(t * 1.3) + np.abs(l - 0.51) * 7 - 0.45) < 0.14), 0xd9b060, 0.85)
        # Worn edges of the boards.
        side = ~end & (d < 0.79)
        edge = np.minimum((1 - np.abs(l)) * hl, np.abs(0.80 - d) * hd)
        p.put(side * sm(0.012, 0.002, edge + 0.004 * noise(P, 90)), LEATHER_LIGHT, 0.55)
        p.put(side & (np.abs((1 - np.abs(l)) * hl - 0.022) < 0.002), 0xd9b060, 0.45)
        if corners:
            p.put(~end & (np.minimum(1 - np.abs(l), 9) * hl < 0.030) & (np.abs(d - 0.79) * hd > 0.0) , metal(Paint(u.shape, BRASS), P, N, 0.8).c)
        # The pages between the boards, at the ends and the front.
        board = np.minimum(1 - np.abs(t), 9) * ht
        pages = (end & (board > 0.009) & (d < 0.84)) | ((d < -0.985) & ~end & (board > 0.009))
        leaf = 0.5 + 0.5 * noise2(t * ht * 900, l * 2 + d * 1.5, seed)
        p.put(pages, PARCHMENT).put(pages * sm(0.6, 0.2, leaf), PARCH_DARK, 0.6).put(pages * sm(0.018, 0.009, board), 0x3b2a1c, 0.75)
        for k in belts:
            b = np.abs(l - k) * hl
            p.put(~end & (b < 0.016), hide(u.shape, P, 0x4a3122).c).put(~end & (np.abs(b - 0.0125) < 0.0014), 0xb08d5e, 0.6)
            p.put(~end & (b < 0.022) & (np.abs(t) < 0.50) & (d > 0.8), brass(u.shape, P, N).c).put(~end & (b < 0.011) & (np.abs(t) < 0.28) & (d > 0.8), LEATHER_DARK)
        return p.c

    add(name, fn, BOOK_U, BOOK_V, size, paint, weights, axis=lambda P: C, ao=0.8)


# Her notebook, strapped at her left hip.
book('notebook', (0.198, -0.030, 0.925), (0.026, 0.056, 0.076), (0.10, -0.06, 1), (0.25, -1, 0), 0x54603f, (110, 90), belts=(0.0,), weights=hung(0.15, 0.96), seed=3)


def strip(points, side, width, bulge=0.0):
    """A strap through `points`, `width` across toward `side` (one vector, or one for each point), its middle raised by `bulge` along its face."""
    k = np.linspace(0, 1, len(points))
    c = CubicSpline(k, np.array(points, float))
    side = np.array(side, float)
    s = CubicSpline(k, side) if side.ndim == 2 else (lambda v: np.broadcast_to(side, v.shape + (3,)))

    def fn(u, v, fine):
        d = c(v, 1)
        q = s(v)
        n = np.cross(q, d)
        n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
        return c(v) + q * ((u - 0.5) * width)[..., None] + n * (bulge * np.sin(PI * u))[..., None]
    return fn


def paint_strap(u, v, P, N):
    p = hide(u.shape, P)
    e = np.minimum(u, 1 - u)
    return p.put(e < 0.09, LEATHER_DARK, 0.8).put(stitches(v * 34, e - 0.18, 0.035), 0xc9a877, 0.75).c


add('book_strap', strip([(0.140, -0.072, 1.125), (0.178, -0.060, 1.060), (0.196, -0.040, 0.985)], (0.45, 0.85, 0.1), 0.026, 0.003), 2, 3, (24, 50), paint_strap, hung(0.15, 0.96),
    closed=False, axis=lambda P: np.array([0.05, 0.02, 1.05]))

# The bottle of ink, on her left in front.
INK_AT = np.array([0.098, -0.128, 1.020])
BOTTLE = profile([(0, 0.001, -0.034), (0.14, 0.024, -0.034), (0.45, 0.028, -0.008), (0.62, 0.012, 0.014), (0.74, 0.012, 0.020), (0.80, 0.016, 0.022), (0.90, 0.015, 0.034), (1.0, 0.001, 0.036)])


def bottle(u, v, fine):
    r, h = BOTTLE(v)
    return INK_AT + ring(u * 2 * PI, r, r, 0, h)


def paint_bottle(u, v, P, N):
    p = Paint(u.shape, 0x2a3a66).put(v < 0.35, 0x151c33)
    p.put(gauss(u - 0.10, 0.045) * (v > 0.15) * (v < 0.55), 0xc5dcf5, 0.9).put(gauss(u - 0.88, 0.03) * (v > 0.15) * (v < 0.5), 0x7f9fcf, 0.6)
    p.put(np.abs(v - 0.70) < 0.07, brass(u.shape, P, N).c)
    return p.put(v > 0.78, 0xa9814f).put(v > 0.96, 0x7d5b34).c


add('bottle', bottle, 7, [0, 0.14, 0.45, 0.62, 0.78, 0.90, 1.0], (60, 56), paint_bottle, hung(0.10, 1.03), ao=0.5)
add('bottle_loop', strip([(0.070, -0.106, 1.118), (0.092, -0.118, 1.082), (0.098, -0.128, 1.044)], (1, 0.35, 0), 0.020, 0.002), 1, 2, (16, 30), paint_strap, hung(0.10, 1.03),
    closed=False, axis=lambda P: np.array([0.05, 0.02, 1.05]))

# A chain with the keys to every locked shelf, on her right.
KEYS = hung(-0.13, 1.00)
CHAIN = [(-0.052, -0.112, 1.110), (-0.075, -0.142, 1.030), (-0.122, -0.134, 0.985), (-0.150, -0.098, 1.030), (-0.146, -0.066, 1.118)]


def paint_chain(u, v, P, N):
    k = np.abs(((v * 16) % 1) - 0.5) * 2
    return brass(u.shape, P, N).put(sm(0.72, 0.95, k), 0x2a1c10, 0.9).put((k < 0.35) & (np.abs(u - 0.5) < 0.25), BRASS_LIGHT, 0.6).c


CHAIN_TUBE = tube(CHAIN, [(0.0062, 0.0062)] * 5, (0, -1, 0.3))
add('chain', CHAIN_TUBE, 4, 8, (24, 130), paint_chain, KEYS, ao=0.4)
for i, (x, y, z, lean, long) in enumerate([(-0.118, -0.150, 0.978, -0.16, 0.110), (-0.140, -0.136, 0.985, 0.20, 0.088)]):
    top = np.array([x, y, z])
    down = unit([lean, -0.10, -1])
    across = unit(np.cross(down, [0, 1, 0]))

    def bow(u, v, fine, top=top, down=down, across=across):
        a, b = v * 2 * PI, u * 2 * PI
        r = 0.0175 + 0.0050 * np.cos(b)
        return top + down * (0.018 - r * np.cos(a))[..., None] + across * (r * np.sin(a))[..., None] + np.array([0, 1, 0]) * (0.0050 * np.sin(b))[..., None]
    add(f'bow{i}', bow, 4, 8, (18, 50), lambda u, v, P, N: brass(u.shape, P, N).c, KEYS, ao=0.4, axis=lambda P: P[:, :-1].mean(1, keepdims=True))
    a = top + down * 0.036
    b = top + down * long
    add(f'stem{i}', tube([a, (a + b) / 2, b], [(0.0052, 0.0052)] * 2 + [(0.0040, 0.0040)], (0, 1, 0)), 4, 1, (14, 40), lambda u, v, P, N: brass(u.shape, P, N).c, KEYS, ao=0.4)

    def bit(u, v, fine, b=b, down=down, across=across):
        return b - down * (0.004 + 0.024 * u)[..., None] + across * (0.022 * v)[..., None]
    add(f'bit{i}', bit, 1, 1, (16, 16), lambda u, v, P, N: brass(u.shape, P, N).put((np.abs(u - 0.5) < 0.16) & (v > 0.45), 0x1c140c).c, KEYS, closed=False, ao=0.4, axis=lambda P: np.array([-0.1, 0.1, 0.95]))

# ================================================================ the archive on her back: a frame, a shelf of upright books, two great tomes, scrolls


def paint_wood(u, v, P, N, along=(1, 1, 0.12)):
    s = noise(P * np.array(along), 150) + 0.6 * noise(P * np.array(along), 380)
    p = Paint(u.shape, WOOD).put(sm(0.1, 1.0, s), 0xa67c4e, 0.6).put(sm(-0.1, -1.0, s), 0x3b2616, 0.65)
    return p


def post(x, y, z0, z1, r=0.016):
    mid = (z0 + z1) / 2
    return tube([(x, y, z0), (x + 0.004, y + 0.004, mid), (x + 0.006, y, z1 - 0.050), (x + 0.006, y, z1 - 0.030), (x + 0.007, y, z1 - 0.014), (x + 0.007, y, z1)],
                [(r, r * 0.9), (r, r * 0.9), (r, r * 0.9), (r * 0.7, r * 0.7), (r * 1.35, r * 1.35), (0.001, 0.001)], (0, 1, 0), sup=3)


def paint_post(u, v, P, N):
    p = paint_wood(u, v, P, N)
    for z in (1.108, 1.345, 1.475):
        off = P[..., 2] - z
        p.put(np.abs(off) < 0.017, 0x8a6a44).put((np.abs(off) < 0.017) & (np.abs(((off + 0.02 * u) * 220) % 1 - 0.5) > 0.32), 0x3b2616, 0.8)
    return p.put(v > 0.79, brass(u.shape, P, N).c).c


POST_V = [0, 0.40, 0.60, 0.80, 1.0]
add('post_back', post(0.232, 0.374, 1.055, 1.650), 6, POST_V, (40, 190), paint_post, SPINE, mirror=True, ao=0.7)
add('post_front', post(0.178, 0.132, 1.080, 1.640, 0.014), 5, [0, 0.60, 0.80, 1.0], (30, 130), paint_post, SPINE, mirror=True, ao=0.7)


def plank(name, centre, half, size, along=(0.12, 1, 1)):
    """A board, with every edge crisp."""
    HARD.add(name)
    C = np.array(centre, float)

    def fn(u, v, fine):
        k = np.clip(np.minimum(v, 1 - v) / 0.08, 0, 1)
        y, z = np.interp(u, [0, 0.25, 0.5, 0.75, 1], [-1, 1, 1, -1, -1]), np.interp(u, [0, 0.25, 0.5, 0.75, 1], [1, 1, -1, -1, 1])
        return C + xyz(np.interp(v, [0.08, 0.92], [-1, 1]) * half[0], y * k * half[1], z * k * half[2])
    add(name, fn, 4, [0, 0.08, 0.92, 1], size, lambda u, v, P, N: paint_wood(u, v, P, N, along).c, SPINE, axis=lambda P: C, ao=0.8)


plank('shelf', (0, 0.250, 1.092), (0.275, 0.135, 0.014), (110, 210))
plank('rail', (0, 0.130, 1.588), (0.200, 0.009, 0.012), (40, 100))

# The row of upright books: (thickness, height, how far its back stands out, colour, label).
x = -0.250
for i, (w, h, out, colour, label) in enumerate([
        (0.082, 0.228, 0.346, OXBLOOD, 0x2a1a16), (0.054, 0.205, 0.336, OCHRE, None), (0.108, 0.236, 0.350, GREEN, 0x7a362d), (0.060, 0.212, 0.330, 0x8f8062, None),
        (0.092, 0.232, 0.348, 0x4b3a55, 0x2a1a16), (0.078, 0.216, 0.340, 0x8a4a2c, None)]):
    lean = 0.10 if i == 5 else 0.0
    book(f'book{i}', (x + w / 2 + (0.010 if lean else 0), (0.150 + out) / 2, 1.107 + h / 2), (w / 2 - 0.0015, (out - 0.150) / 2, h / 2), (-lean, 0, 1), (0, 1, 0), colour, (150, 105), label, title=i, seed=i * 1.7)
    x += w + 0.002
# Two great tomes lying on it, belted shut, and a thinner one askew.
book('tome0', (0.012, 0.244, 1.400), (0.054, 0.112, 0.305), (1, 0.03, 0), (0, 1, 0), 0x7f3a2e, (230, 270), 0x2a1a16, 1, True, (-0.46, 0.46), seed=11)
book('tome1', (-0.030, 0.240, 1.500), (0.044, 0.104, 0.258), (1, -0.13, 0.0), (0.13, 1, 0), 0x36506a, (190, 230), 0x7a362d, 4, True, (0.50,), seed=14)


def roll(name, a, b, r, paint, size, sides=8, waist=0.10, weights=SPINE):
    """A rolled scroll or tube from `a` to `b`, its ends flat discs."""
    a, b = np.array(a, float), np.array(b, float)
    d = unit(b - a)
    s = unit(np.cross(d, [0, 1.0, 0.1]))
    w = np.cross(d, s)

    def fn(u, v, fine):
        t = u * 2 * PI
        k = np.interp(v, [0, 0.10, 0.90, 1], [0, 0, 1, 1])
        rr = r * np.clip(np.minimum(v, 1 - v) / 0.10, 0, 1) * (1 - waist * gauss(k - 0.52, 0.14))
        if fine:
            rr = rr * (1 + 0.02 * noise2(t * 1.5, k * 9, r * 100))
        # The hollow inside a scroll's end.
        dip = 0.012 * sm(0.5, 0.0, np.minimum(v, 1 - v) / 0.10) * np.where(v < 0.5, 1, -1)
        return a + (b - a) * k[..., None] + d * dip[..., None] + rr[..., None] * (np.cos(t)[..., None] * s + np.sin(t)[..., None] * w)

    HARD.add(name)
    add(name, fn, sides, [0, 0.05, 0.10, 0.50, 0.90, 0.95, 1], size, paint(np.linalg.norm(b - a), r), weights, axis=lambda P: P[:, :-1].mean(1, keepdims=True) * 0.999 + (a + b) / 2 * 0.001, ao=0.7)


def scroll(tie, seed=0.0):
    def of(length, r):
        def paint(u, v, P, N):
            k = np.interp(v, [0.10, 0.90], [0, 1]) * length
            e = np.minimum(k, length - k)
            p = Paint(u.shape, PARCHMENT)
            p.mul(1 + 0.08 * noise(P + seed, 30) + 0.05 * noise(P, 160))
            p.put(sm(0.030, 0.0, e + 0.012 * noise(P, 60)), 0xa07a48, 0.65)
            p.put(sm(0.5, 1.0, noise(P + seed, 24)), 0xb08c56, 0.5)
            p.put(gauss(u - 0.30 - 0.02 * np.sin(k * 40), 0.007), 0x6d5230, 0.85)  # the free edge of the sheet
            p.put((np.abs(u - 0.36) < 0.03) & ((k * 60) % 1 < 0.6) & (np.sin(k * 260 + 40 * u) > -0.4), 0x5a4630, 0.30)
            for off in (0.0, 0.026):
                p.put(np.abs(k - 0.52 * length - off) < 0.0075, tie).put(np.abs(np.abs(k - 0.52 * length - off) - 0.0075) < 0.002, 0x2b1a14, 0.7)
            end = (v < 0.10) | (v > 0.90)
            q = np.minimum(v, 1 - v) / 0.10
            spiral = np.abs(((q * 4.0 + u) % 1) - 0.5) * 2
            p.put(end, 0xe8d8b0).put(end * sm(0.45, 0.85, spiral), 0x6d5230, 0.85).put(end * sm(0.30, 0.15, q), 0x2b1d12, 0.95)
            return p.c
        return paint
    return of


def map_tube(colour):
    def of(length, r):
        def paint(u, v, P, N):
            k = np.interp(v, [0.10, 0.90], [0, 1]) * length
            e = np.minimum(k, length - k)
            p = hide(u.shape, P, colour)
            p.put(np.abs(u - 0.30) < 0.012, LEATHER_DARK, 0.8).put(stitches(k * 70, np.abs(u - 0.30) - 0.022, 0.005), 0xc9a877, 0.8)
            for at in (0.40, 0.66):
                p.put(np.abs(k - at * length) < 0.010, LEATHER_DARK, 0.9)
            cap = (e < 0.050) | (v < 0.1) | (v > 0.9)
            p.put(cap, brass(u.shape, P, N).c).put(np.abs(e - 0.044) < 0.004, BRASS_LIGHT, 0.7).put(np.abs(e - 0.052) < 0.0035, 0x2b1a14, 0.8)
            q = np.minimum(v, 1 - v) / 0.10
            return p.put(((v < 0.1) | (v > 0.9)) & (np.abs(q - 0.55) < 0.09), BRASS_DARK, 0.8).c
        return paint
    return of


roll('scroll0', (-0.500, 0.262, 1.622), (0.170, 0.250, 1.588), 0.044, scroll(0x7a2b26), (120, 270))
roll('scroll1', (0.030, 0.268, 1.560), (0.445, 0.262, 1.788), 0.047, scroll(0x3c5a80, 5.0), (120, 220))
roll('scroll2', (0.080, 0.190, 1.590), (0.470, 0.186, 1.640), 0.030, scroll(0x8a6a2c, 9.0), (80, 190), 7)
roll('tube0', (-0.080, 0.310, 1.560), (-0.400, 0.330, 1.786), 0.038, map_tube(0x80512f), (110, 190), 8, 0.0)
roll('tube1', (-0.300, 0.300, 1.040), (0.285, 0.300, 1.036), 0.038, map_tube(0x5d4a33), (120, 260), 8, 0.05)

# Loose leaves stuck between the tomes, hanging out behind.


def leaf_sheet(a, w, long, turn_, seed):
    A = np.array(a, float)

    def fn(u, v, fine):
        s = (u - 0.5) * w
        return A + xyz(s * math.cos(turn_) + 0.02 * v, 0.045 * np.sin(v * 1.9) + 0.006 * np.sin(5 * u + seed) * v, -long * v ** 1.5 + s * math.sin(turn_))
    return fn


def paint_leaf(u, v, P, N):
    p = Paint(u.shape, 0xeadfbd).put(np.minimum(np.minimum(u, 1 - u), 1 - v) < 0.05, 0xa88a58, 0.6)
    row = (v * 11) % 1
    return p.put((np.abs(row - 0.5) < 0.16) & (u > 0.14) & (u < 0.55 + 0.3 * np.abs(np.sin(np.floor(v * 11) * 7.1))) & (np.sin(u * 95 + np.floor(v * 11) * 3) > -0.6), 0x3a3550, 0.8).c


for i, a in enumerate([((0.100, 0.330, 1.456), 0.085, 0.100, 0.10, 0.0), ((-0.170, 0.335, 1.346), 0.075, 0.085, -0.12, 2.0)]):
    add(f'leaf{i}', leaf_sheet(*a), 2, 2, (50, 60), paint_leaf, SPINE, closed=False, ao=0.6, axis=lambda P: np.array([0, 0.1, 1.40]))

# ---- its straps, over the shoulders and back under the arms


def on_body(t, z, out):
    return body(np.array(t), np.array(z), out)


STRAP = [(0.104, 0.140, 1.560), (0.103, 0.070, 1.576), (0.102, 0.005, 1.582), on_body(0.90, 1.520, 0.022), on_body(0.80, 1.450, 0.022), on_body(0.98, 1.370, 0.022),
         on_body(1.25, 1.290, 0.022), on_body(1.70, 1.215, 0.022), (0.120, 0.140, 1.170)]
SIDES = [(1, 0, 0), (1, 0, -0.1), (1, 0, -0.15), (0.95, 0.15, -0.1), (0.9, 0.35, 0), (0.75, 0.45, 0.35), (0.35, 0.40, 0.80), (0, 0.1, 1), (0, 0, 1)]
add('strap', strip(STRAP, SIDES, 0.046, -0.005), 2, 12, (40, 240), paint_strap, SPINE, closed=False, mirror=True, axis=lambda P: np.array([0.06, 0.03, 1.40]))


def paint_strap_buckle(u, v, P, N):
    q = np.maximum(np.abs(u * 2 - 1), 0)
    r = np.sin((v) * PI / 2)
    return brass(u.shape, P, N).put(np.cos((v - 0.5) * PI) < 0.62, LEATHER_DARK).put((np.cos((v - 0.5) * PI) < 0.62) & (np.abs(P[..., 0] - SB[0]) < 0.004), BRASS_LIGHT).c


SB = STRAP[4] + np.array([0, -0.006, 0])
add('strap_buckle', slab(SB, (0.030, 0.008, 0.024), 5, 0.45), 8, SLAB_V, (40, 40), paint_strap_buckle, SPINE, mirror=True)

# ================================================================ the head: slim, lined, clever
BIG = 1.045
HEAD_ROWS = [
    (1.54, 0.034, 0.034, 0.044), (1.590, 0.033, 0.035, 0.044), (1.602, 0.032, 0.046, 0.050), (1.611, 0.024, 0.074, 0.053), (1.620, 0.0285, 0.0835, 0.058), (1.638, 0.0415, 0.0850, 0.070),
    (1.658, 0.0525, 0.085, 0.082), (1.685, 0.0635, 0.086, 0.092), (1.710, 0.0690, 0.087, 0.099), (1.740, 0.0710, 0.090, 0.102), (1.775, 0.067, 0.083, 0.096), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0320, 1.7030)
MOUTH = 1.6455


def relief(ax, z, front, fine):
    k = np.clip((1.722 - z) / (1.722 - 1.6740), 0, 1)
    d = (0.0225 * np.where(z > 1.6740, k ** 1.05, sm(1.6570, 1.6755, z)) + 0.0016 * gauss(z - 1.700, 0.007)) * gauss(ax, 0.0060 + 0.0026 * k)
    d = d + 0.0022 * gauss(ax - 0.0082, 0.0042) * gauss(z - 1.6720, 0.005)
    d = d - 0.0080 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7060, 0.0135)
    d = d + 0.0016 * gauss(z - 1.7350, 0.0100) * sm(0.066, 0.03, ax)
    d = d + 0.0060 * gauss(ax - 0.0460, 0.0150) * gauss(z - 1.6840, 0.0130)
    d = d - 0.0022 * gauss(ax - 0.0390, 0.0130) * gauss(z - 1.6560, 0.0140)
    d = d + 0.0052 * gauss(ax, 0.0155) * gauss(z - MOUTH - 0.0036, 0.0038) + 0.0052 * gauss(ax, 0.0150) * gauss(z - MOUTH + 0.0046, 0.0052)
    d = d - 0.0012 * gauss(ax, 0.014) * gauss(z - 1.6340, 0.0045) + 0.0048 * gauss(ax, 0.0120) * gauss(z - 1.6215, 0.0080)
    if fine:
        d = d - 0.0030 * gauss(z - MOUTH, 0.0011) * sm(0.021, 0.016, ax)
        d = d - 0.0010 * gauss(ax, 0.0020) * gauss(z - 1.6580, 0.0035)
        d = d - 0.0011 * gauss(ax - (0.0165 + (1.6700 - z) * 0.50), 0.0022) * sm(1.6720, 1.6650, z) * sm(1.6440, 1.6520, z)  # from the nose to the mouth
        for i, zf in enumerate((1.7610, 1.7665)):
            d = d - 0.0006 * gauss(z - zf - 0.002 * np.cos(ax * 90 + i), 0.0012) * sm(0.040, 0.02, ax)
    return d


HEAD_ZS = np.array([1.56, 1.592, 1.604, 1.6115, 1.620, 1.629, 1.6345, 1.6405, 1.6455, 1.650, 1.657, 1.6645, 1.671, 1.677, 1.690, 1.706, 1.722, 1.740, 1.785])
PIVOT = np.array([0, 0, 1.73])
face = skull(HEAD_ROWS, relief)


def head(u, v, fine):
    return (face(u, v, fine) - PIVOT) * BIG + PIVOT


def paint_head(u, v, P, N):
    P = (P - PIVOT) / BIG + PIVOT
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = Paint(u.shape, SKIN)
    skin(p, P, 0.3, 0xcc8468)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.047, 1.6740, 0.015, 0.010, 0xdb9078, 0.32)
    shade(0.0, 1.6770, 0.008, 0.006, 0xd8826a, 0.28)
    shade(0.043, 1.6560, 0.012, 0.012, 0xb98468, 0.42)  # hollow under the cheekbone
    shade(0.048, 1.690, 0.010, 0.006, 0xf6dcc4, 0.45)
    shade(0.0, 1.700, 0.0028, 0.014, 0xf6dcc4, 0.45)
    shade(0.0, 1.6335, 0.010, 0.0025, 0xb98468, 0.35)
    shade(0.0, 1.6640, 0.0110, 0.0050, 0xf2c8aa, 0.85)
    p.put(sm(1.614, 1.598, z), 0xa87862, 0.65)
    p.put(front * sm(0.0026, 0.0012, np.hypot(x - 0.0054, (z - 1.6675) * 1.5)), 0x8a4c3a, 0.65)
    shade(0.032, 1.7060, 0.022, 0.0150, 0xb98570, 0.45)
    paint_eyes(p, P, EYE, (0.0168, 0.0104), iris=0x7a8a62, rim=0x33402c, white=0xf2ebe0, lid=0x2a1812, tilt=0.10, open_=0.6)
    p.put(front * sm(1.758, 1.785, z + 0.004 * noise2(X * 260, z * 20, 2)), 0x8f7560, 0.55)
    # Brows, thin and arched, over the rims: her right one up, unconvinced.
    up = X < 0
    bz = np.where(up, np.interp(x, [0.012, 0.022, 0.034, 0.046, 0.057, 0.067], [1.7455, 1.7510, 1.7575, 1.7605, 1.7560, 1.7470]),
                  np.interp(x, [0.012, 0.022, 0.034, 0.046, 0.057, 0.067], [1.7415, 1.7445, 1.7485, 1.7500, 1.7470, 1.7400]))
    bw = np.interp(x, [0.0105, 0.016, 0.030, 0.046, 0.067], [0.0, 0.0028, 0.0029, 0.0021, 0.0])
    p.put(front & (np.abs(z - bz) < bw), 0x4e3a2c, 0.92)
    # Lines: a crease between the brows, faint ones on the forehead over the raised one, and from the nose to the mouth.
    p.put(front * gauss(X - 0.0045, 0.0009) * gauss(z - 1.7440, 0.0050), 0xa06c56, 0.65)
    for i, h in enumerate((1.7655, 1.7705)):
        p.put(front * up * gauss(z - h - 0.0035 * np.cos((x - 0.036) * 60), 0.0009) * sm(0.012, 0.022, x) * sm(0.058, 0.048, x), 0xb07c66, 0.55)
    p.put(front * gauss(x - (0.0170 + (1.6680 - z) * 0.48), 0.0014) * sm(1.6700, 1.6640, z) * sm(1.6460, 1.6530, z), 0xa8705a, 0.60)
    # Full lips pressed thin, tucked in at the corners.
    m = MOUTH - 0.05 * np.clip(x - 0.010, 0, 1) + 0.0005 * np.cos(X * 420) * (x < 0.015)
    half = 0.0190
    hi = 0.0052 * np.clip(1 - (x / half) ** 1.7, 0, 1) * (1 - 0.26 * gauss(x, 0.0032))
    lo = 0.0068 * np.clip(1 - (x / (half * 0.95)) ** 2.6, 0, 1)
    lips = front & (z < m + hi) & (z > m - lo) & (x < half)
    p.put(lips, 0xa85850).put(lips * sm(m, m + 0.004, z), 0x8a433c, 0.7).put(lips * gauss(z - m + 0.0036, 0.0014) * gauss(x, 0.0085), 0xdd9a8a, 0.7)
    p.put(front & (np.abs(z - m) < 0.0009) & (x < 0.0205), 0x3d1410, 0.95)
    p.put(front * gauss(x - 0.0222, 0.0020) * gauss(z - m, 0.0030), 0x9a6450, 0.55)
    return p.put(front & (np.hypot(X - 0.026, z - 1.6385) < 0.0013), 0x5a3a2c, 0.9).c  # a mole by her mouth


def soft_shadows(p):
    """Light the hollows under the nose and the lower lip mostly as if the face were smooth there, or they turn into hard black shapes."""
    plain = skull(HEAD_ROWS, lambda ax, z, front, fine: 0 * z)
    smooth = Piece('smooth', lambda u, v, fine: (plain(u, v, False) - PIVOT) * BIG + PIVOT, 1, 1, (1, 1), None, None)
    own = p.normals

    def normals(u, v, fine):
        P = (head(u, v, False) - PIVOT) / BIG + PIVOT
        x, z = np.abs(P[..., 0]), P[..., 2]
        k = np.maximum(0.72 * sm(0.022, 0.012, x) * sm(1.6515, 1.6575, z) * sm(1.6780, 1.6710, z), 0.70 * sm(0.030, 0.015, x) * sm(1.6215, 1.6275, z) * sm(1.6425, 1.6370, z))
        k = np.maximum(k * (P[..., 1] < 0), 0.35 * sm(0.030, 0.040, x) * sm(1.640, 1.655, z) * sm(1.700, 1.690, z))[..., None]
        n = own(u, v, fine) * (1 - k) + smooth.normals(u, v, False) * k
        return n / np.linalg.norm(n, axis=-1, keepdims=True)
    p.normals = normals


add('head', head, 24, (HEAD_ZS - 1.56) / 0.225, (390, 260), paint_head, HEAD, ao=0.12, bump=0.6)
soft_shadows(M.pieces[-1])

# ================================================================ the spectacles: two great rounds of glass, her eyes large in them
LENS = np.array([0.0465, 1.7020])  # x, z of the left one's middle
LENS_R = 0.0410


def lens_y(x):
    """The spectacles sit out on her nose and bend back a little to the sides."""
    return -0.1130 + 0.24 * np.maximum(np.abs(x) - 0.020, 0) + 2.2 * np.maximum(np.abs(x) - 0.020, 0) ** 2


for side, S in (('L', 1), ('R', -1)):
    def lens(u, v, fine, S=S):
        t, r = u * 2 * PI, LENS_R * v
        X = S * LENS[0] + r * np.cos(t)
        return xyz(X, lens_y(X) - 0.005 * (1 - v ** 2), LENS[1] + r * np.sin(t))

    def paint_lens(u, v, P, N, S=S):
        X, z = P[..., 0], P[..., 2]
        r = np.hypot(X - S * LENS[0], z - LENS[1]) / LENS_R
        p = Paint(u.shape, 0xe6c6ae)
        p.put(gauss(z - LENS[1] - 0.014, 0.012), 0xc4917b, 0.35)
        ex0, ez0, w, h, tilt, op = LENS[0] - 0.0070, LENS[1] + 0.0010, 0.0225, 0.0148, 0.10, 0.60
        dx, dz = X * S - ex0, z - ez0
        ex = (dx * math.cos(tilt) + dz * math.sin(tilt)) / w
        ez = (dz * math.cos(tilt) - dx * math.sin(tilt)) / h
        lid = 1 - 0.85 * ex ** 2
        p.put((ez > 0) & (ez < 1.10 * lid) & (np.abs(ex) < 1.08), 0xc89882, 0.75)
        p.put(gauss(ez - 1.14 * lid, 0.05) * (np.abs(ex) < 1.0), 0x7a4a3a, 0.80)
        p.put(gauss(ez + 1.25 * lid, 0.10) * (np.abs(ex) < 0.95), 0xb07a68, 0.50)  # tired under the eyes
        paint_eyes(p, P, (ex0, ez0), (w, h), iris=0x86a070, rim=0x33432c, white=0xf6f1e6, lid=0x2a1812, tilt=tilt, open_=op, front=np.ones(u.shape, bool))
        edge = np.where(ex < 0.80, op * lid, op * (1 - 0.85 * 0.64) + 0.70 * (ex - 0.80))
        thick = np.interp(ex, [-1.10, -0.6, 0.3, 0.95, 1.40], [0.04, 0.10, 0.19, 0.26, 0.0])
        p.put((ex > -1.10) & (ex < 1.40) & (ez > edge - 0.08) & (ez < edge + thick), 0x1e120e, 0.97)
        comb = np.abs(((ex * 5.0 - (ez - edge) * 1.3) % 1) - 0.5) * 2
        reach = np.interp(ex, [-0.4, 0.4, 1.0, 1.30], [0.0, 0.18, 0.32, 0.0])
        p.put((ex > -0.4) & (ex < 1.30) & (ez > edge) & (ez < edge + thick + reach * (1 - comb)), 0x1e120e, 0.9)
        # The glass: pale round the edge, a window's light lying across it.
        p.put(sm(0.60, 1.0, r), 0xdcebe6, 0.85)
        a = (X - S * LENS[0]) * 0.72 + (z - LENS[1]) * 0.70
        glare = sm(0.0225, 0.0240, a) * sm(0.0335, 0.0320, a) + sm(0.0180, 0.0190, a) * sm(0.0210, 0.0200, a) * 0.8
        p.put(glare, 0xffffff, 0.92)
        low = sm(-0.0300, -0.0315, a) * sm(-0.0360, -0.0345, a)
        p.put(low, 0xffffff, 0.75)
        return p.put(sm(0.955, 0.985, r), 0x3a2a18, 0.8).c
    add(f'lens_{side}', lens, 14, [0, 0.55, 1], (190, 90), paint_lens, HEAD, ao=0, bump=0, axis=lambda P: np.array([0, 0.3, 1.70]))


def rim(u, v, fine):
    a, b = v * 2 * PI, u * 2 * PI
    R = LENS_R + 0.0022 + 0.0048 * np.cos(b)
    X = LENS[0] + R * np.cos(a)
    return xyz(X, lens_y(X) - 0.0055 * np.sin(b), LENS[1] + R * np.sin(a))


def paint_rim(u, v, P, N):
    p = brass(u.shape, P, N).mul(1.10)
    p.put(sm(0.25, 0.9, -N[..., 1]) * sm(-0.2, 0.8, N[..., 2] + 0.35), BRASS_LIGHT, 0.65)
    return p.c


add('rim', rim, 5, 18, (30, 220), paint_rim, HEAD, mirror=True, ao=0.15, axis=lambda P: P[:, :-1].mean(1, keepdims=True))
add('bridge', tube([(0.0065, -0.1125, 1.7080), (0.004, -0.1215, 1.7130), (0.0, -0.1240, 1.7142), (-0.004, -0.1215, 1.7130), (-0.0065, -0.1125, 1.7080)], [(0.0036, 0.0036)] * 5, (0, 0, 1)),
    4, 4, (20, 30), paint_rim, HEAD, ao=0)
add('temple', tube([(0.0900, -0.0850, 1.7120), (0.0835, -0.045, 1.7135), (0.0600, 0.005, 1.7150)], [(0.0030, 0.0040)] * 3, (0, 0, 1)), 4, 2, (16, 40), paint_rim, HEAD, mirror=True, ao=0)

# ================================================================ hair: drawn back into a loose bun with a quill through it
MID = np.array([0, 0.014, 1.722])
BUN = np.array([0, 0.132, 1.770])
ROOT = np.array([0, 0.108, 1.768]) - MID


def scalp(D, more=0.0):
    """The point of the hair's surface in the direction `D` from the middle of the skull."""
    D = D / np.linalg.norm(D, axis=-1, keepdims=True)
    r = np.stack([np.full(D.shape[:-1], 0.0835), np.where(D[..., 1] < 0, 0.1110, 0.1060), np.where(D[..., 2] > 0, 0.1060, 0.1500)], -1)
    k = ((np.abs(D) / r) ** 2.2).sum(-1) ** (-1 / 2.2)
    return MID + D * (k + more)[..., None]


def hairline(t):
    a = np.abs(t)
    z = np.interp(a, [0, 0.30, 0.65, 1.00, 1.22, 1.40, 1.75, 2.4, PI], [1.784, 1.787, 1.782, 1.752, 1.712, 1.666, 1.642, 1.626, 1.616])
    return ring(t, 0.073, 0.093 + 0 * t, 0.0, z) - MID


def cap(u, v, fine):
    t = turn(u) - 0.55 * np.sin(turn(u))
    H = hairline(t)
    H = H / np.linalg.norm(H, axis=-1, keepdims=True)
    Q = ROOT / np.linalg.norm(ROOT)
    way = H * (1 - v)[..., None] + Q * v[..., None]
    way = way + np.sign(t)[..., None] * np.array([0.35, 0, 0]) * (np.sin(PI * v) * sm(0.2, 0.9, np.abs(np.sin(t))) * 0.8)[..., None]
    d = -0.016 * sm(0.14, 0.0, v)
    d = d + 0.007 * gauss(v - 0.24, 0.16) * sm(1.3, 0.5, np.abs(t))  # it stands off her brow in soft rolls
    d = d + 0.006 * np.cos(5 * t + 0.6) * np.sin(PI * v) ** 2
    d = d - 0.010 * gauss(t + 0.30, 0.09) * sm(0.50, 0.1, v)  # the parting
    if fine:
        d = d + 0.004 * noise2(u * 46, v * 2.0, 2.0) + 0.004 * np.cos(17 * t + 3 * v) * sm(0.0, 0.2, v)
    return scalp(way, d)


def paint_hair(n, seed, root=0.0):
    f = strands(*HAIRS, seed, n, root)

    def paint(u, v, P, N):
        if n > 60:
            s = 0.55 * noise2(u * n * 0.5 + 0.4 * np.sin(v * 5), v * 2.0, seed) + 0.6 * noise2(u * n * 1.6 + 1.2 * np.sin(v * 5), v * 3, seed + 9)
            p = Paint(u.shape, HAIRS[0]).put(sm(0.0, -0.7, s), HAIRS[1], 0.70).put(sm(0.05, 0.7, s), HAIRS[2], 0.75)
        else:
            p = Paint(u.shape, 0)
            p.c = f(u, v, P, N) * 1.08
            q = noise2(u * 30 + np.sin(v * 5), v * 3, seed + 2)
            p.put(sm(0.05, 0.5, q), HAIRS[2], 0.6).put(sm(-0.15, -0.6, q), HAIRS[1], 0.55)
        return p.mul(1 + 0.10 * noise(P, 22)).put(sm(0.5, 1.0, N[..., 2]) * 0.6, 0xd5c8b6, 0.30).c
    return paint


def paint_cap(u, v, P, N):
    t = turn(u) - 0.55 * np.sin(turn(u))
    p = Paint(u.shape, 0)
    p.c = paint_hair(120, 3.0)(u, v, P, N)
    p.put(gauss(t + 0.30, 0.040) * sm(0.50, 0.3, v), 0x5a463a, 0.85)
    for c in (-0.95, 0.62):  # grey at the temples
        p.put(gauss(t - c, 0.13) * (0.6 + 0.4 * np.sin(t * 90 + v * 4)), 0xd4cdc2, 0.75)
    return p.put(sm(0.72, 1.0, v), HAIRS[1], 0.45).c


add('cap', cap, 22, [0, 0.10, 0.26, 0.5, 0.76, 1.0], (290, 150), paint_cap, HEAD, ao=0.5, axis=lambda P: MID)


def bun(u, v, fine):
    """A coil wound round itself, a little lopsided."""
    a, b = u * 2 * PI, (v - 0.08) / 0.92 * PI
    b = np.maximum(b, 0)
    coil = np.cos(2 * a + v * 13)
    k = 1 + 0.075 * coil * np.sin(b)
    if fine:
        k = k + 0.030 * noise2(v * 26 - a * 0.9, a * 1.2, 4)
    return BUN + xyz(0.062 * np.sin(b) * np.cos(a) * k + 0.006, 0.050 * -np.cos(b) * k + 0.004, 0.053 * np.sin(b) * np.sin(a) * k - 0.002)


def paint_bun(u, v, P, N):
    a = u * 2 * PI
    s = 0.7 * noise2(v * 34 - a * 1.6, a * 1.0, 4) + 0.5 * noise2(v * 90 - a * 4, a * 2, 8)
    p = Paint(u.shape, HAIRS[0]).put(sm(0.0, -0.7, s), HAIRS[1], 0.7).put(sm(0.05, 0.7, s), HAIRS[2], 0.8)
    p.put(sm(-0.45, -1.0, np.cos(2 * a + v * 13)), 0x352a24, 0.70)
    return p.put(sm(0.5, 1.0, np.cos(2 * a + v * 13)), HAIRS[2], 0.30).c


add('bun', bun, 12, [0.08, 0.26, 0.42, 0.58, 0.74, 0.88, 1.0], (160, 110), paint_bun, HEAD, ao=0.5, axis=lambda P: BUN)

LOCK = [(0.007, 0.010), (0.009, 0.014), (0.0075, 0.012), (0.005, 0.008), (0.0006, 0.0006)]
thin = lambda k: [(a * k, b * k) for a, b in LOCK]
for name, path, k, seed in (
        ('lock_L', [(0.060, -0.060, 1.790), (0.090, -0.062, 1.752), (0.098, -0.056, 1.700), (0.088, -0.064, 1.645), (0.094, -0.082, 1.596)], 0.95, 1.0),
        ('lock_R', [(-0.060, -0.060, 1.790), (-0.090, -0.060, 1.750), (-0.099, -0.050, 1.700), (-0.092, -0.056, 1.655), (-0.080, -0.072, 1.622)], 0.80, 4.0),
        ('wisp', [(-0.034, -0.074, 1.806), (-0.006, -0.093, 1.799), (0.022, -0.0985, 1.782), (0.036, -0.0985, 1.768), (0.052, -0.094, 1.760)], 0.40, 7.0),
        ('stray0', [(0.020, 0.150, 1.735), (0.046, 0.168, 1.722), (0.058, 0.176, 1.700), (0.056, 0.176, 1.676), (0.066, 0.178, 1.655)], 0.65, 9.0),
        ('stray1', [(-0.020, 0.090, 1.690), (-0.045, 0.112, 1.660), (-0.050, 0.112, 1.625), (-0.040, 0.108, 1.600), (-0.050, 0.112, 1.575)], 0.70, 11.0)):
    add(name, tube(path, thin(k), (0, -1, 0.1), ridges=0.10, n_ridges=3, seed=seed), 4, 5, (30, 90), paint_hair(14, seed), HEAD, ao=0.3)

# ---- the quill: a goose feather, its nib still wet
QUILL = CubicSpline([0, 0.5, 1], np.array([(0.128, 0.118, 1.728), (-0.060, 0.140, 1.788), (-0.268, 0.165, 1.788)]))
BARB = profile([(0, 0.0022, 0.0022), (0.34, 0.0032, 0.0032), (0.42, 0.010, 0.012), (0.52, 0.025, 0.030), (0.70, 0.026, 0.036), (0.86, 0.020, 0.028), (1.0, 0.001, 0.001)])


def quill(u, v, fine):
    a, b = BARB(v)
    s = np.interp(u, [0, 0.5, 1], [-1, 0, 1])
    w = np.where(s > 0, s * a, s * b)
    c = QUILL(v)
    notch = 0.010 * gauss(v - 0.80, 0.012) * (s < 0)
    return c + xyz(-0.35 * np.abs(w), 0.006 * np.abs(s) * sm(0.35, 0.5, v) - 0.10 * w, w * 0.95 + notch)


def paint_quill(u, v, P, N):
    s = np.abs(u * 2 - 1)
    p = Paint(u.shape, 0xe9e4d6)
    barb = np.abs(((v * 60 - s * 3.0) % 1) - 0.5) * 2
    p.put(sm(0.5, 1.0, barb) * (v > 0.38), 0xa79f8f, 0.6)
    p.put(sm(0.72, 0.95, v + 0.05 * np.sin(s * 9)), 0x6b5a4a, 0.75)
    p.put((s < 0.10) | (v < 0.38), 0xf4e6b8).put((s > 0.10) & (s < 0.20) & (v > 0.4), 0x8d8370, 0.6)
    return p.put(v < 0.07, 0x1c2238).c


add('quill', quill, 2, [0, 0.36, 0.44, 0.54, 0.70, 0.86, 1.0], (50, 150), paint_quill, HEAD, closed=False, ao=0.2, axis=lambda P: np.array([0, 0.6, 1.78]))

result = M.finish()
