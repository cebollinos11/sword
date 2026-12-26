"""
Generates the Asturian Body: a proud, stubborn man of the northern Spanish mountains wearing the bear that killed the king, its head
for a hood and its shaggy hide over his shoulders, paws and all, on an embroidered Team-coloured woollen tunic and wooden clogs.

    python art/build_asturian.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('asturian')
add = M.add

# ---- colours (sRGB)
BEAR, BEAR_DARK, BEAR_TIP = 0x6b4a33, 0x2b1c15, 0xb08a62
MUZZLE = 0xb08c66
SKIN = 0xc89472
DARK_HAIR = (0x3a2920, 0x1c1310, 0x6e5140)
CREAM, CREAM_DARK = 0xd9ccae, 0x8d7c62
HIDE, HIDE_DARK, HIDE_LIGHT = 0x6a452e, 0x2f1d14, 0xa57c54
OAK, OAK_DARK, OAK_LIGHT = 0xb98d5c, 0x5e3f26, 0xe0bd8a
GOLD, GOLD_LIGHT = 0xc79a42, 0xffe29a
HORN = 0x3a3029
RIGID = bc.rigid('head')
SPINE = bc.rigid('spine')


def gold(shape, P, N):
    return metal(Paint(shape, GOLD), P, N, 0.9, dents=0.6).put(sm(0.3, 1.1, noise(P, 60)), 0x6a4a1c, 0.30)


def rosette(s, t, r=0.80):
    """A band of the six-petalled flowers carved on Asturian granaries, a dot between each two (`s`, `t` as `runes`). A mask."""
    x, y = (s - np.floor(s)) * 2 - 1, t * 2 - 1
    d, a = np.hypot(x, y), np.arctan2(y, x)
    k = np.abs(((a / (PI / 3)) + 0.5) % 1 - 0.5) * PI / 3
    along, across = d * np.cos(k), d * np.sin(k)
    petal = across < 0.30 * r * (1 - (2 * along / r - 1) ** 2)
    dots = np.hypot(np.abs(x) - 1, np.abs(y) - 0.0) < 0.17
    return petal | dots | (np.abs(d - 0.93) < 0.06)


def flip(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1.0, 1, 1])


def right_weights(w):
    def out(p):
        q = p.copy()
        q.x = -q.x
        return {(n[:-2] + '_R' if n.endswith('_L') else n): x for n, x in w(q).items()}
    return out


# ================================================================ the woollen tunic (Team colour), neck to knee in one skin
TUNIC = profile([  # z: half width, half depth, y of the middle
    (0.53, 0.292, 0.250, 0.010), (0.72, 0.252, 0.210, 0.004), (0.93, 0.206, 0.170, -0.004), (1.045, 0.182, 0.148, -0.006), (1.15, 0.200, 0.168, -0.014),
    (1.28, 0.222, 0.164, -0.004), (1.42, 0.232, 0.140, 0.004), (1.50, 0.196, 0.112, 0.012), (1.545, 0.110, 0.086, 0.010), (1.568, 0.068, 0.070, 0.008), (1.575, 0.060, 0.060, 0.008)])
T0, T1 = 0.53, 1.575
TUNIC_Z = np.array([0.53, 0.61, 0.72, 0.84, 0.96, 1.045, 1.13, 1.24, 1.36, 1.46, 1.52, 1.558, 1.575])


def skirt_weights(p):
    """To the knee only, so it goes with the thighs and less with the shins: a bent knee stays under it. Behind it hangs freer."""
    back = bc.smooth(-0.05, 0.16, p.y)
    return bc.drape_weights(p, bottom=0.80, shins=0.30 + 0.25 * back, amount=0.96 - 0.22 * back)


def folds(t, z):
    """The skirt's deep folds: uneven round it, dying out under the belt."""
    return np.cos(7 * t + 0.7 * np.sin(2 * t + 1)) * sm(1.00, 0.60, z)


def tunic(u, v, fine):
    z = T0 + v * (T1 - T0)
    t = turn(u)
    rx, ry, y0 = TUNIC(z)
    d = 0.013 * folds(t, z)
    if fine:
        d = d + 0.005 * np.cos(29 * t + 3 * noise2(t * 2, z * 5, 1)) * gauss(z - 0.97, 0.06)  # gathered at the belt
        d = d + 0.004 * np.cos(23 * t + 3 * noise2(t * 2, z * 4, 5)) * gauss(z - 1.13, 0.05)
        d = d + 0.010 * noise2(t * 2.2 + 3 * z, z * 9, 2) * sm(1.10, 1.2, z) + 0.006 * noise2(t * 5, z * 5, 7)
        d = d + 0.004 * sm(0.628, 0.622, z)
    return ring(t, rx + d, ry + d, y0, z + 0.012 * (1 - v) ** 6 * np.sin(3 * t + 1))


def team_wool(p, P):
    cloth(p, P, 0.09)
    return p.put(sm(0.4, 1.1, noise(P, 12) + 0.4 * noise(P, 60)), 0x909090, 0.35)


def paint_tunic(u, v, P, N):
    t, z = turn(u), T0 + v * (T1 - T0)
    p = Paint(u.shape, 0xd4d4d4)
    p.put(sm(0.0, -1.0, folds(t, z)) * sm(1.0, 0.75, z), 0x7c7c7c, 0.55).put(sm(0.3, 1.0, folds(t, z)) * sm(1.0, 0.75, z), 0xf2f2f2, 0.45)
    p.put(sm(0.25, 0.9, noise2(t * 2.2 + 3 * z, z * 9, 2)) * sm(1.10, 1.2, z), 0xf0f0f0, 0.35).put(sm(-0.2, -0.9, noise2(t * 2.2 + 3 * z, z * 9, 2)) * sm(1.10, 1.2, z), 0x808080, 0.40)
    p.put(gauss(z - 1.10, 0.03) + gauss(z - 0.985, 0.03), 0x707070, 0.45)
    # The hem: a dark band of flowers between two cords.
    w = (z - 0.553) / 0.060
    p.put((z < 0.628), 0x565656).put((w > 0) & (w < 1) & rosette(u * 24, w), TEAM_LIGHT, 0.97)
    p.put(np.abs(z - 0.622) < 0.0045, TEAM_LIGHT, 0.85).put(np.abs(z - 0.543) < 0.0045, TEAM_LIGHT, 0.7)
    p.put(stitches(u * 90, z - 0.637, 0.0030), TEAM_LIGHT, 0.7)
    team_wool(p, P)
    p.put(sm(0.60, 0.50, z + 0.05 * noise(P, 14)), 0x6d6258, 0.40)
    # The neck: a slit, bound and embroidered.
    p.put(z > 1.535, 0x565656).put(np.abs(z - 1.538) < 0.003, TEAM_LIGHT, 0.8)
    x = np.abs(P[..., 0])
    slit = (P[..., 1] < 0) & (z > 1.415)
    p.put(slit & (x < 0.028), 0x565656).put(slit & (np.abs(x - 0.027) < 0.0025), TEAM_LIGHT, 0.8).put(slit & (x < 0.0025), 0x202020)
    return p.put(slit & (np.abs(x - 0.0145) < 0.0065) & (((z * 55) % 1) < 0.5), TEAM_LIGHT, 0.85).c


add('tunic', tunic, 26, (TUNIC_Z - T0) / (T1 - T0), (520, 350), paint_tunic, skirt_weights, team=True)

# ================================================================ a broad belt, its buckle, a cowbell and a pouch


def belt(u, v, fine):
    t = turn(u)
    z = 1.045 + (v - 0.5) * 0.108 - 0.008 * np.cos(t)
    rx, ry, y0 = TUNIC(z)
    out = np.interp(v, [0, 0.1, 0.9, 1], [-0.006, 0.021, 0.021, -0.006])
    return ring(t, rx + out, ry + out, y0, z)


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, HIDE), P)
    w = (v - 0.27) / 0.46
    p.put((w > -0.08) & (w < 1.08), HIDE_DARK, 0.75).put((w > 0) & (w < 1) & rosette(u * 21, w), HIDE_LIGHT, 0.92)
    p.put((np.abs(v - 0.17) < 0.022) | (np.abs(v - 0.83) < 0.022), HIDE_LIGHT, 0.65)
    return p.put((v < 0.09) | (v > 0.91), HIDE_DARK, 0.8).c


add('belt', belt, 22, [0, 0.10, 0.90, 1.0], (420, 72), paint_belt, skirt_weights)

BUCKLE = np.array([0.0, -0.186, 1.037])


def buckle(u, v, fine):
    a = turn(u)
    r = np.interp(v, [0, 0.2, 0.5, 0.7, 1.0], [0.050, 0.055, 0.045, 0.034, 0.0])
    h = np.interp(v, [0, 0.2, 0.5, 0.7, 1.0], [0.018, -0.002, -0.009, 0.000, -0.006])
    q = (np.abs(np.sin(a)) ** 4 + np.abs(np.cos(a)) ** 4) ** (-0.25)  # squarish
    return BUCKLE + xyz(r * np.sin(a) * q, h, r * np.cos(a) * q)


def paint_buckle(u, v, P, N):
    x, z = P[..., 0] / 0.036, (P[..., 2] - BUCKLE[2]) / 0.036
    p = gold(u.shape, P, N)
    p.put((v < 0.6) & (np.abs((u * 16) % 1 - 0.5) < 0.10), 0x5a3d1c, 0.75)
    p.put(np.abs(v - 0.66) < 0.05, 0x2e1c0c, 0.9)
    return p.put(v > 0.7, 0x5a3d1c, 0.7).put((v > 0.7) & rosette((x + 1) / 2, (z + 1) / 2, 0.85) & (np.hypot(x, z) < 0.95), GOLD_LIGHT, 0.95).c


add('buckle', buckle, 12, [0, 0.2, 0.5, 0.7, 1.0], (84, 74), paint_buckle, skirt_weights, axis=lambda P: BUCKLE + [0, 0.1, 0])


def hung(x, y, z):
    """Hanging whole from the belt: all of it goes as the cloth does at one point."""
    w = skirt_weights(Vector((x, y, z)))
    return lambda p: w


BELL = np.array([0.150, -0.168, 0.0])


def bell(u, v, fine):
    """A herdsman's cowbell of hammered bronze, on a strap."""
    z = np.interp(v, [0, 0.16, 0.24, 0.36, 0.85, 0.95, 1.0], [1.005, 0.972, 0.964, 0.955, 0.878, 0.868, 0.885])
    w = np.interp(v, [0, 0.16, 0.24, 0.36, 0.85, 0.95, 1.0], [0.010, 0.011, 0.024, 0.033, 0.039, 0.050, 0.0])
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = (np.abs(c) ** 3 + np.abs(s) ** 3) ** (-1 / 3)
    x, y = w * c * q, np.where(v < 0.2, 0.5, 0.72) * w * s * q - 0.35 * (1.0 - z)
    return BELL + xyz(1.05 * x + 0.32 * (1.0 - z), 1.15 * y + 0.55 * x, z)


def paint_bell(u, v, P, N):
    p = metal(Paint(u.shape, 0x9a7238), P, N, 1.1, dents=1.6).put(np.abs(np.cos(u * 2 * PI)) ** 6, 0x3a2814, 0.75).put(gauss(np.sin(u * 2 * PI + 0.5) + 1, 0.10), GOLD_LIGHT, 0.45).put(sm(0.1, 0.9, noise(P, 50)), 0x5f6a4c, 0.35)
    p.put(np.abs(v - 0.80) < 0.012, 0x4a3318, 0.8).put(np.abs(v - 0.40) < 0.012, 0x4a3318, 0.7)
    return p.put(v < 0.2, leather(Paint(u.shape, HIDE_DARK), P).c).put(v > 0.952, 0x120c08).c


add('bell', bell, 10, [0, 0.16, 0.24, 0.36, 0.85, 0.95, 1.0], (90, 84), paint_bell, hung(0.155, -0.15, 0.905))


def paint_pouch(u, v, P, N):
    z = P[..., 2]
    p = leather(Paint(u.shape, 0x7d5638), P)
    x = (P[..., 0] + 0.165) / 0.06
    flap = 0.952 + 0.022 * x ** 2
    p.put(z > flap, 0x9a6f48, 0.8).put(np.abs(z - flap) < 0.0035, HIDE_DARK, 0.9).put(stitches(P[..., 0] / 0.007, z - flap - 0.010, 0.0014), 0xe0c69a, 0.8)
    knob = np.hypot(P[..., 0] + 0.163, z - 0.964)
    return p.put((knob < 0.010) & (P[..., 1] < 0), GOLD_LIGHT).put((np.abs(knob - 0.0115) < 0.002) & (P[..., 1] < 0), HIDE_DARK, 0.8).c


add('pouch', slab((-0.163, -0.152, 0.960), (0.058, 0.034, 0.060), 3.5, tilt=-0.70), 10, SLAB_V, (120, 100), paint_pouch, hung(-0.155, -0.15, 0.925))

# ================================================================ arms: short sleeves (Team colour), one forearm bound in linen, one bare
SLEEVE = profile([(0.10, 0.056, 0.052, 1.496), (0.18, 0.070, 0.064, 1.506), (0.27, 0.071, 0.066, 1.514), (0.36, 0.067, 0.063, 1.518), (0.43, 0.070, 0.068, 1.518), (0.468, 0.076, 0.074, 1.518), (0.472, 0.050, 0.050, 1.520)])


def sleeve(u, v, fine):
    x = 0.10 + v * 0.372
    a = u * 2 * PI
    hy, hz, cz = SLEEVE(x)
    d = 0.0
    if fine:
        d = 0.006 * noise2(np.cos(a) * 1.6, x * 24 + np.sin(a) * 2, 5) * sm(0.42, 0.39, x) + 0.003 * sm(0.418, 0.422, x)
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    x = P[..., 0]
    a = u * 2 * PI
    k = noise2(np.cos(a) * 1.6, x * 24 + np.sin(a) * 2, 5)
    p = Paint(u.shape, 0xd4d4d4).put(sm(-0.1, -0.8, k), 0x7c7c7c, 0.5).put(sm(0.2, 0.9, k), 0xf4f4f4, 0.4)
    w = (x - 0.425) / 0.038
    p.put(x > 0.418, 0x565656).put((w > 0) & (w < 1) & rosette(u * 11, w), TEAM_LIGHT, 0.95)
    return team_wool(p.put(np.abs(x - 0.419) < 0.0028, TEAM_LIGHT, 0.8), P).c


add('sleeve', sleeve, 11, (np.array([0.10, 0.18, 0.27, 0.36, 0.43, 0.468, 0.472]) - 0.10) / 0.372, (190, 130), paint_sleeve, arm_weights, mirror=True, team=True)

FOREARM = profile([(0.41, 0.050, 0.050, 1.520), (0.50, 0.050, 0.049, 1.519), (0.57, 0.058, 0.054, 1.518), (0.64, 0.050, 0.047, 1.520), (0.72, 0.037, 0.035, 1.523), (0.79, 0.031, 0.026, 1.523)])
FORE_V = [0, 0.22, 0.42, 0.60, 0.80, 1.0]


def forearm(u, v, fine):
    x = 0.41 + v * 0.38
    a = u * 2 * PI
    hy, hz, cz = FOREARM(x)
    d = 0.003 * noise2(np.cos(a) * 2, x * 18 + np.sin(a) * 2, 8) if fine else 0.0
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def wraps(u, v):
    """Turns of linen, each lapped over the last: 0..1 across each."""
    a = u * 2 * PI
    return (v * 9.5 + 0.30 * np.sin(a) + 0.12 * np.sin(2 * a + v * 9)) % 1


def forearm_weights(p):
    """From the elbow, bending with it, to the wrist."""
    fore = bc.smooth(0.44, 0.56, p.x)
    return bc.blend({'upperArm_L': 1 - fore, 'forearm_L': fore}, {'hand_L': 1}, bc.smooth(0.73, 0.79, p.x))


def bound(u, v, fine):
    P = forearm(u, v, False)
    out = P - xyz(P[..., 0], 0 * u, 1.52)
    k = 1.07
    if fine:
        k = k + 0.09 * wraps(u, v) + 0.03 * noise2(u * 9, v * 40, 3)
    return xyz(P[..., 0], out[..., 1] * k, 1.52 + out[..., 2] * k)


def paint_bound(u, v, P, N):
    w = wraps(u, v)
    p = cloth(Paint(u.shape, CREAM), P, 0.12, 200)
    p.put(sm(0.22, 0.0, w), 0x6d5a42, 0.8).put(sm(0.7, 0.95, w), 0xf4ead0, 0.5)
    p.put(sm(0.3, 1.0, noise(P, 26)), 0x9c8662, 0.4)
    return p.c


def paint_bare(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 1.1)
    p.put(sm(-0.2, -0.9, N[..., 2]), 0xa87458, 0.4)
    hairs = noise(P * np.array([0.28, 1, 1]) + 0.2 * P[..., [2, 0, 1]], 520)
    p.put(sm(0.15, 0.7, hairs) * sm(-0.35, 0.35, N[..., 2]) * sm(0.05, 0.25, v) * sm(0.80, 0.66, v), DARK_HAIR[0], 0.60)
    band = (v > 0.76) & (v < 0.93)
    b = leather(Paint(u.shape, HIDE), P).put((v < 0.785) | (v > 0.905), HIDE_DARK, 0.8).put(np.abs(((u * 9) % 1 - 0.5)) < 0.09 - 0.0 * v, HIDE_LIGHT, 0.7)
    return p.put(band, b.c).put(np.abs(v - 0.755) < 0.008, 0x6a4636, 0.7).c


add('forearm_bound', bound, 10, FORE_V, (130, 150), paint_bound, forearm_weights)
add('forearm_bare', flip(forearm), 10, FORE_V, (130, 150), paint_bare, right_weights(forearm_weights))


def paint_hand(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 1.2)
    p.put(sm(0.0, -0.9, N[..., 2]), 0xa06c50, 0.35).put(sm(0.4, 0.9, N[..., 2]), 0xe4bb98, 0.35)
    p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.05, 0x9a6448, 0.55)
    return p.put(sm(0.5, 1.0, noise(P * np.array([0.4, 1, 1]), 420)) * (v < 0.5) * (N[..., 2] > 0.3), DARK_HAIR[0], 0.35).c


M.hands(paint_hand, size=1.12, segs=5)

# ================================================================ legs: cream wool, cross-laced; wooden clogs on three pegs
LEG = tube([(0.103, 0, 0.72), (0.105, -0.002, 0.57), (0.105, 0.006, 0.45), (0.105, 0.016, 0.34), (0.103, 0.010, 0.20), (0.1, 0.004, 0.115), (0.1, 0.002, 0.060)],
           [(0.076, 0.074), (0.066, 0.066), (0.064, 0.067), (0.074, 0.080), (0.056, 0.060), (0.048, 0.052), (0.050, 0.056)], (0, 1, 0))


def lacing(u, z):
    """Two bands wound opposite ways up the shin: (distance from the nearer one in its half-widths, whether it is on top)."""
    k = (0.455 - z) / 0.115
    a = np.abs(((k - u + 0.25) + 0.5) % 1 - 0.5)
    b = np.abs(((k + u - 0.25) + 0.5) % 1 - 0.5)
    on = (z < 0.470) & (z > 0.085)
    top = np.floor(2 * k + 0.5) % 2 < 1
    first, second = np.where(top, a, b), np.where(top, b, a)
    return np.where(on, first, 9) / 0.090, np.where(on, second, 9) / 0.090


def leg(u, v, fine):
    P = LEG(u, v, fine)
    if fine:
        out = P - xyz(0.103, 0.006, P[..., 2])
        f, s = lacing(u, P[..., 2])
        k = 0.05 * noise2(np.cos(u * 2 * PI) * 2 + 5, P[..., 2] * 24 + np.sin(u * 2 * PI), 6) + 0.07 * sm(1.0, 0.8, np.minimum(f, s))
        P = P + out * k[..., None]
    return P


def paint_leg(u, v, P, N):
    z = P[..., 2]
    p = cloth(Paint(u.shape, CREAM), P, 0.12)
    p.put(sm(0.0, -0.8, noise2(np.cos(u * 2 * PI) * 2 + 5, z * 24 + np.sin(u * 2 * PI), 6)), CREAM_DARK, 0.45)
    f, s = lacing(u, z)
    band = leather(Paint(u.shape, 0x6e4a31), P)
    for d in (s, f):
        p.put(sm(1.55, 1.0, d), 0x5a4934, 0.55).put(d < 1, band.c).put(np.abs(d - 0.85) < 0.13, HIDE_DARK, 0.7).put(d < 0.25, 0x93684a, 0.5)
    p.put(np.abs(z - 0.472) < 0.013, band.c).put(np.abs(z - 0.458) < 0.003, HIDE_DARK)
    p.put(z < 0.105, cloth(Paint(u.shape, 0x5b5149), P, 0.1).c)  # a felt slipper in the clog
    return dirt(p, P, 0.26, alpha=0.5).c


add('leg', leg, 10, [0, 0.25, 0.42, 0.56, 0.76, 0.89, 1.0], (150, 230), paint_leg, bc.leg_weights, mirror=True, ao=0.6)

CLOG = profile([  # y: half width, top, bottom
    (-0.262, 0.0, 0.112, 0.112), (-0.252, 0.011, 0.110, 0.086), (-0.225, 0.028, 0.096, 0.050), (-0.185, 0.046, 0.090, 0.032), (-0.130, 0.056, 0.098, 0.028), (-0.075, 0.057, 0.116, 0.030),
    (-0.045, 0.055, 0.102, 0.034), (0.000, 0.054, 0.084, 0.034), (0.050, 0.055, 0.088, 0.028), (0.078, 0.044, 0.086, 0.030), (0.090, 0.0, 0.060, 0.060)])
CLOG_Y = np.array([-0.262, -0.250, -0.220, -0.170, -0.120, -0.075, -0.045, 0.045, 0.080, 0.090])


def clog(u, v, fine):
    y = -0.262 + 0.352 * v
    w, top, low = CLOG(y)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = (np.abs(c) ** 2.7 + np.abs(s) ** 2.7) ** (-1 / 2.7)
    z = (top + low) / 2 + (top - low) / 2 * s * q
    if fine:
        z = z + 0.003 * gauss(np.abs(y + 0.098) - 0.012, 0.003) * (s > 0)
    return xyz(0.103 - 0.02 * sm(-0.1, -0.26, y) * 0 + w * c * q, y, z)


def paint_clog(u, v, P, N):
    x, y, z = P[..., 0] - 0.103, P[..., 1], P[..., 2]
    grain = noise(P * np.array([1, 0.10, 1]), 190) + 0.5 * noise(P * np.array([1, 0.08, 1]), 420)
    p = Paint(u.shape, OAK).mul(1 + 0.16 * grain + 0.08 * noise(P, 25))
    p.put(sm(0.0, 0.9, N[..., 2]), OAK_LIGHT, 0.40).put(sm(-0.1, -0.9, N[..., 2]), OAK_DARK, 0.55)
    # Carved: a flower on the instep, a line round the opening and along the side.
    up = N[..., 2] > 0.15
    r = np.hypot(x, y + 0.158) / 0.034
    p.put(up & (r < 1) & rosette((x / 0.034 + 1) / 2, ((y + 0.158) / 0.034 + 1) / 2, 0.86), OAK_DARK, 0.85)
    p.put((np.abs(y + 0.098) < 0.0035) & (z > 0.045), OAK_DARK, 0.85).put((np.abs(y + 0.111) < 0.0020) & (z > 0.045), OAK_DARK, 0.7)
    p.put((np.abs(z - 0.052 - 0.10 * np.clip(-0.15 - y, 0, 1)) < 0.0024), OAK_DARK, 0.75)
    p.put(sm(0.052, 0.040, np.hypot(x, (y - 0.002) * 0.9)) * (N[..., 2] > 0.3), 0x2b1c12, 0.9)
    return dirt(p, P, 0.07, alpha=0.5).c


add('clog', clog, 10, (CLOG_Y + 0.262) / 0.352, (120, 130), paint_clog, bc.foot_weights, mirror=True, ao=0.7)


def paint_peg(u, v, P, N):
    p = Paint(u.shape, 0x8e683f).mul(1 + 0.2 * noise(P, 160))
    return p.put(P[..., 2] < 0.008, 0x33271c, 0.8).put(P[..., 2] > 0.030, 0x3a2716, 0.7).c


for i, (x, y) in enumerate(((0.074, -0.140), (0.134, -0.140), (0.103, 0.045))):
    add(f'peg{i}', tube([(x, y, 0.046), (x, y, 0.020), (x, y - 0.002, 0.001), (x, y - 0.002, 0.0)], [(0.021, 0.024), (0.018, 0.020), (0.0155, 0.017), (0.001, 0.001)], (0, 1, 0)), 6, [0, 0.62, 0.98, 1.0], (30, 16), paint_peg,
        bc.rigid('foot_L'), mirror=True, ao=0.3)

# ================================================================ bear fur


class Tufts:
    """A hem of `n` uneven tufts: `us` has a column in every notch and at every tip."""

    def __init__(self, n, seed):
        rnd = np.random.default_rng(seed)
        w = rnd.uniform(0.6, 1.5, n)
        self.notch = np.concatenate([[0], np.cumsum(w) / w.sum()])
        self.tip = self.notch[:-1] + np.diff(self.notch) * rnd.uniform(0.30, 0.70, n)
        self.long = rnd.uniform(0.80, 1.15, n) * np.where(np.arange(n) % 2, 1.0, 0.62)
        self.n, self.us = n, np.sort(np.concatenate([self.notch, self.tip]))

    def __call__(self, u):
        """0 between two tufts up to 1 at a tip, times how long each is."""
        i = np.clip(np.searchsorted(self.notch, u, side='right') - 1, 0, self.n - 1)
        a, m, b = self.notch[i], self.tip[i], self.notch[i + 1]
        return np.where(u < m, (u - a) / (m - a), (b - u) / (b - m)) * self.long[i]


def locks(a, b, seed):
    """
    Short tufts of hair in rows, each lying over the row below; `a` counts tufts across, `b` rows down.
    (0 at a tuft's root to 1 at its tip, how thick it is there, fine hairs -1..1.)
    """
    q = b + 0.30 * noise2(a * 0.4, b * 0.5, seed + 6)
    along, thick = np.zeros(np.shape(a)), np.zeros(np.shape(a))
    for back in (0, 1):  # the row that starts here, then the end of the one above, over it
        i = np.floor(q) - back
        x = a + 0.5 * (i % 2) + 0.35 * noise2(a * 0.6, i * 3.7, seed + 7) + 0.25 * np.sin(q * 2 + a * 0.2)
        c = np.floor(x)
        rnd = np.modf(np.abs(np.sin(c * 127.1 + i * 311.7 + seed) * 43758.5))[0]
        dx = np.abs((x - c) * 2 - 1)
        length = (0.72 + 0.26 * rnd) * (1 - 0.42 * dx ** 1.5) + 0.14 * noise2(a * 7, q * 0.8, seed + 8)
        k = (q - i) / 1.75 / np.maximum(length, 0.2)
        on = sm(1.05, 0.88, k) if back else 1.0
        along = along * (1 - on) + np.clip(k, 0, 1) * on
        thick = thick * (1 - on) + (1 - 0.6 * dx ** 2) * sm(0.0, 0.4, k) * sm(1.1, 0.8, k) * on
    return along, thick, 0.6 * noise2(a * 5, b * 1.6, seed + 1) + 0.6 * noise2(a * 11, b * 2.2, seed + 2)


def fur_paint(a, b, P, seed, shade=1.0, tip=0.70):
    k, _, hairs = locks(a, b, seed)
    k = k + 0.36 * hairs
    p = Paint(np.shape(a), BEAR).mul(shade * (1 + 0.16 * noise(P, 11) + 0.10 * noise(P, 32)))
    p.put(sm(0.50, -0.05, k), BEAR_DARK, 0.70).put(sm(0.52, 0.95, k), BEAR_TIP, tip)
    return p.mul(1 + 0.26 * hairs)


# ================================================================ the hide: from under the bear's skull over his shoulders, open in front
# Rows from the head down, each from the front edge over the shoulder to the middle of the back.
ROWS = [
    [(0.112, -0.052, 1.765), (0.130, -0.025, 1.775), (0.140, 0.030, 1.785), (0.122, 0.120, 1.795), (0, 0.172, 1.800)],
    [(0.124, -0.056, 1.645), (0.152, -0.030, 1.680), (0.166, 0.034, 1.700), (0.138, 0.142, 1.705), (0, 0.206, 1.705)],
    [(0.126, -0.150, 1.545), (0.222, -0.170, 1.645), (0.315, 0.010, 1.742), (0.218, 0.195, 1.660), (0, 0.240, 1.600)],
    [(0.145, -0.184, 1.430), (0.285, -0.212, 1.525), (0.450, 0.010, 1.695), (0.300, 0.245, 1.460), (0, 0.275, 1.400)],
    [(0.188, -0.182, 1.250), (0.345, -0.226, 1.345), (0.565, 0.010, 1.605), (0.360, 0.295, 1.225), (0, 0.310, 1.115)]]


def hide_rows():
    out = []
    for r in ROWS:
        r = np.array(r, float)
        r = np.concatenate([[r[0] + [0.022, 0.040, -0.004]], r])  # the front edge rolls in
        out.append(np.concatenate([r, r[:-1][::-1] * [-1, 1, 1]]))
    return out


SHEET = patch(hide_rows())
CORE = np.array([0, 0.01, 1.45])


def pelt(tufts, v0, v1, cut, lift, across, down, seed, shade):
    """The part of the hide between rows `v0` and `v1`, its hem cut `cut` deep between the tufts and standing `lift` off the sheet."""
    def fn(u, v, fine, even=False):
        tooth = 0.6 if even else tufts(u)
        ve = v0 + (v1 - v0) * v * (1 - cut * sm(0.45, 1.0, v) * (1 - tooth))
        P = SHEET(u, ve, False)
        out = P - CORE
        out = out / np.linalg.norm(out, axis=-1, keepdims=True)
        d = lift * sm(0.0, 0.3, v) + (0 if even else 0.016 * sm(0.5, 1.0, v) * tooth)
        d = d + 0.010 * noise2(u * 9, ve * 5, seed)
        if fine:
            d = d + 0.0045 * locks(u * across, v * down, seed)[1] * sm(0.0, 0.15, v)
        return P + out * np.broadcast_to(d, np.shape(u))[..., None]

    def paint(u, v, P, N):
        p = fur_paint(u * across, v * down, P, seed, shade)
        s = np.abs(u - 0.5) * 2
        p.put(sm(0.22, 0.0, s) * sm(-0.3, 0.6, noise2(u * 26, v * 3, 3) + 0.4), BEAR_DARK, 0.35)  # the dark stripe of his spine
        return p.put(sm(0.70, 1.0, v) * sm(0.1, 0.8, tufts(u)), BEAR_TIP, 0.22).c
    return fn, paint


def fur_light(p, fn):
    """Light the piece `p` as one soft roll of fur, with none of the facets of its tufts."""
    soft = Piece('soft', lambda u, v, fine: fn(u, v, False, even=True), 1, 1, (1, 1), None, None, closed=False, axis=lambda P: CORE)
    own = p.normals

    def normals(u, v, fine):
        n = soft.normals(u, v, False)
        if fine:
            n = n + 0.9 * (own(u, v, True) - own(u, v, False))
            n = n / np.linalg.norm(n, axis=-1, keepdims=True)
        return n
    p.normals = normals


def hide_weights(p):
    side = 'L' if p.x > 0 else 'R'
    arm = bc.smooth(0.13, 0.30, abs(p.x)) * bc.smooth(1.22, 1.50, p.z)
    return bc.blend(bc.trunk_weights(p, neck=(1.58, 1.68)), {f'upperArm_{side}': 1}, arm)


for name, n, v0, v1, cut, lift, across, down, seed, shade, size, vs in (
        ('hide', 21, 0.42, 1.0, 0.40, 0.0, 120, 7.5, 4, 0.80, (640, 170), [0, 0.30, 0.58, 0.80, 1.0]),
        ('mane', 17, 0.0, 0.66, 0.30, 0.024, 104, 9, 9, 1.12, (560, 170), [0, 0.30, 0.55, 0.78, 1.0])):
    tufts = Tufts(n, seed)
    fn, paint = pelt(tufts, v0, v1, cut, lift, across, down, seed, shade)
    add(name, fn, tufts.us, vs, size, paint, hide_weights, closed=False, axis=lambda P: CORE, ao=0.7)
    fur_light(M.pieces[-1], fn)

# ---- his forepaws, hanging down on the chest
PAW_V = [0, 0.2, 0.42, 0.62, 0.78, 0.90, 1.0]
PAW_R = [(0.046, 0.016), (0.044, 0.019), (0.038, 0.019), (0.034, 0.019), (0.050, 0.026), (0.050, 0.024), (0.022, 0.008)]


def paint_paw(u, v, P, N):
    p = fur_paint(u * 11, v * 8, P, 12, 1.0)
    p.put(sm(0.66, 0.80, v), 0x4a3224, 0.45)
    a = np.sin(u * 2 * PI)  # +1 in front
    toe = np.abs(((np.cos(u * 2 * PI) * 2.4) % 1) - 0.5)
    return p.put((v > 0.82) & (toe > 0.40) & (a > -0.2), 0x1e130e, 0.85).c


def paint_claw(u, v, P, N):
    return Paint(u.shape, HORN).put(sm(0.4, 1.0, v), 0xb9a98c, 0.75).put(sm(0.5, 1.0, np.sin(u * 2 * PI)), 0xd8ccb0, 0.35).c


for side, path in (('L', [(0.150, -0.150, 1.600), (0.158, -0.196, 1.525), (0.166, -0.208, 1.430), (0.156, -0.198, 1.330), (0.148, -0.194, 1.240), (0.146, -0.196, 1.200), (0.145, -0.194, 1.160)]),
                   ('R', [(-0.150, -0.150, 1.600), (-0.162, -0.196, 1.535), (-0.172, -0.210, 1.450), (-0.168, -0.204, 1.365), (-0.156, -0.198, 1.290), (-0.150, -0.200, 1.255), (-0.146, -0.198, 1.220)])):
    base = tube(path, PAW_R, (0, -1, 0))

    def paw(u, v, fine, base=base):
        P = base(u, v, fine)
        if fine:
            P[..., 1] -= 0.004 * locks(u * 11, v * 8, 12)[1]
        return P
    add(f'paw_{side}', paw, 8, PAW_V, (80, 170), paint_paw, SPINE, ao=0.6)
    x0, y0, z0 = path[-1]
    for i, k in enumerate((-1.5, -0.5, 0.5, 1.5)):
        x, z = x0 + 0.0235 * k, z0 + 0.026 + 0.004 * k * k
        add(f'claw_{side}{i}', tube([(x, y0 - 0.006, z), (x + 0.004 * k, y0 - 0.026, z - 0.022), (x + 0.005 * k, y0 - 0.016, z - 0.058)], [(0.0085, 0.010), (0.0075, 0.009), (0.001, 0.001)], (0, -1, 0)), 4, 3, (12, 24), paint_claw, SPINE, ao=0.3)

# ================================================================ a small gold Cross of Victory on a cord
CROSS = np.array([0, -0.184, 1.368])
ARMS = ((0.000, 0.052, 0.026), (PI / 2, 0.047, 0.024), (PI, 0.074, 0.029), (3 * PI / 2, 0.047, 0.024))  # which way, how long, half its splayed end
CORNERS = []
for a0, long, half in ARMS:
    for k in (-1, 0, 1):
        CORNERS.append(((a0 + k * math.atan2(half, long)) % (2 * PI), math.hypot(long, half * abs(k)) - (0.003 if k == 0 else 0)))
    CORNERS.append((a0 + PI / 4, 0.0120))
CORNERS.sort()
CA = np.array([c[0] for c in CORNERS] + [CORNERS[0][0] + 2 * PI])
CR = np.array([c[1] for c in CORNERS] + [CORNERS[0][1]])


def cross(u, v, fine):
    i = u * (len(CA) - 1)
    a, r = np.interp(i, np.arange(len(CA)), CA), np.interp(i, np.arange(len(CA)), CR)
    k = np.interp(v, [0, 0.35, 1], [1.0, 0.90, 0.0])
    h = np.interp(v, [0, 0.35, 1], [0.012, -0.004, -0.010])
    return CROSS + xyz(k * r * np.sin(a), h - 0.10 * k * r * np.cos(a), k * r * np.cos(a))


def paint_cross(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - CROSS[2]
    p = gold(u.shape, P, N).mul(1.12 + 0 * u).put(v < 0.42, 0x7a5420, 0.45)
    for gx, gz, c in ((0, 0, 0xa03028), (0, 0.036, 0x2f6a58), (0, -0.054, 0x2f6a58), (0.032, 0, 0x2f6a58), (-0.032, 0, 0x2f6a58)):
        d = np.hypot(x - gx, z - gz)
        p.put(d < 0.0078, 0x4a2e10, 0.9).put(d < 0.0058, c).put(np.hypot(x - gx + 0.0015, z - gz - 0.0018) < 0.0018, 0xffffff, 0.9)
    return p.c


add('cross', cross, len(CA) - 1, [0, 0.35, 1.0], (90, 60), paint_cross, SPINE, axis=lambda P: CROSS + [0, 0.1, 0], ao=0.3)


def paint_cord(u, v, P, N):
    return Paint(u.shape, 0x3a2418).put(((v * 26 + u) % 1) < 0.4, 0x8c6844, 0.8).c


add('cord', tube([(0.0, -0.180, 1.414), (0.030, -0.164, 1.455), (0.058, -0.142, 1.500), (0.082, -0.105, 1.545)], [(0.0042, 0.0042)] * 4, (0, -1, 0)), 4, 4, (14, 70), paint_cord, SPINE, mirror=True, ao=0.2)

# ================================================================ the man's head, low under the muzzle
HEAD_ROWS = [  # z: half width, front, back
    (1.500, 0.056, 0.050, 0.055), (1.552, 0.054, 0.052, 0.055), (1.566, 0.052, 0.076, 0.058), (1.578, 0.060, 0.090, 0.062), (1.600, 0.073, 0.0935, 0.074), (1.630, 0.080, 0.0935, 0.084),
    (1.665, 0.083, 0.093, 0.092), (1.705, 0.083, 0.095, 0.096), (1.745, 0.080, 0.090, 0.094), (1.790, 0.060, 0.066, 0.076)]
HEAD_ZS = np.array([1.50, 1.552, 1.565, 1.576, 1.588, 1.601, 1.614, 1.630, 1.641, 1.650, 1.660, 1.671, 1.683, 1.695, 1.707, 1.722, 1.790])
EYE = (0.0345, 1.6810)
EYE_SIZE = (0.0158, 0.0088)
TILT, OPEN = -0.10, 0.62


def relief(ax, z, front, fine):
    k = np.clip((1.700 - z) / (1.700 - 1.650), 0, 1)
    d = 0.0290 * np.where(z > 1.650, 0.25 + 0.75 * k ** 1.2, sm(1.6285, 1.6520, z)) * gauss(ax, 0.0100 + 0.0065 * k) * sm(1.712, 1.690, z)
    d = d + 0.0060 * gauss(ax - 0.0175, 0.0070) * gauss(z - 1.6470, 0.0075)
    d = d - 0.0085 * gauss(ax - 0.0340, 0.0190) * gauss(z - 1.6820, 0.0125)
    d = d + 0.0080 * gauss(z - 1.7030 + 0.10 * (ax - 0.035), 0.0085) * sm(0.075, 0.050, ax) * sm(0.004, 0.014, ax)
    d = d + 0.0060 * gauss(ax - 0.0500, 0.0170) * gauss(z - 1.6590, 0.0140)
    d = d - 0.0030 * gauss(ax - 0.0560, 0.0140) * gauss(z - 1.6250, 0.0160)
    d = d + 0.0050 * gauss(ax, 0.0160) * gauss(z - 1.6080, 0.0055) + 0.0070 * gauss(ax, 0.0200) * gauss(z - 1.5830, 0.0110)
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0175) ** 2 + ((z - EYE[1]) / 0.0105) ** 2)
        d = d + 0.0040 * sm(1.05, 0.2, e) - 0.0012 * gauss(e - 1.2, 0.12)
        d = d - 0.0012 * gauss(z - 1.6690 + 0.22 * (ax - 0.03), 0.0018) * sm(0.016, 0.024, ax) * sm(0.052, 0.044, ax)  # bags
        d = d - 0.0010 * gauss(ax - 0.0065 - 0.05 * (z - 1.70), 0.0014) * gauss(z - 1.7060, 0.0070)  # the frown
    return d


head = skull(HEAD_ROWS, relief, 1.50, 1.79)


def paint_head(u, v, P, N):
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.6, 0xb8604a)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.050, 1.6560, 0.018, 0.012, 0xcc6a50, 0.45)  # wind in his cheeks
    shade(0.0, 1.6480, 0.017, 0.010, 0xc9664c, 0.42)
    shade(0.0, 1.6750, 0.0040, 0.018, 0xf0cba6, 0.50)
    shade(0.052, 1.6680, 0.013, 0.005, 0xeec6a0, 0.45)
    shade(0.0225, 1.6500, 0.0035, 0.010, 0x8a4c36, 0.70)
    shade(0.0150, 1.6750, 0.0040, 0.014, 0xa0684c, 0.45)
    shade(0.0075, 1.6370, 0.0045, 0.0028, 0x5c2c20, 0.70)
    shade(0.036, 1.6920, 0.017, 0.0050, 0x9a6048, 0.50)
    # Stubble.
    jaw = sm(1.640, 1.622, z - 0.35 * np.clip(x - 0.050, 0, 1)) * sm(1.556, 1.572, z)
    p.put(jaw, 0x5e4d44, 0.52).put(jaw * sm(0.0, 0.5, noise(P, 1100)), 0x33261f, 0.40)
    p.put(sm(1.566, 1.552, z), 0x9a6a50, 0.55)
    # Eyes, narrowed at the outer corners.
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    p.put(front & (ez > 0) & (ez < 1.25 * lid) & (np.abs(ex) < 1.08), 0xb8805f, 0.8)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x7a9a7c, rim=0x2f4636, white=0xf0e8da, lid=0x2a1812, tilt=TILT, open_=OPEN)
    shade(0.034, 1.6695, 0.013, 0.0020, 0x8c5642, 0.55)
    for k in (-1, 0, 1):  # crow's feet
        p.put(front & (x > 0.053) & (x < 0.066) & (np.abs(z - 1.6790 - k * (0.0025 + 0.45 * (x - 0.053))) < 0.0008), 0x8c5642, 0.7)
    p.put(front & (np.abs(x - 0.0065 - 0.12 * (z - 1.70)) < 0.0010) & (z > 1.6985) & (z < 1.714), 0x8c5642, 0.8)
    for h, a in ((1.7150, 0.5), (1.7230, 0.5)):  # a lined forehead
        p.put(front * gauss(z - h - 0.003 * np.cos(x * 70), 0.0009) * sm(0.055, 0.035, x), 0x8c5642, a)
    p.put(front * gauss(x - 0.0300 - 0.55 * (1.652 - z), 0.0016) * sm(1.625, 1.632, z) * sm(1.657, 1.650, z), 0x8c5642, 0.6)
    # Heavy brows, the left one raised.
    lift = np.where(X > 0, 0.0030, 0.0) * sm(0.020, 0.045, x)
    bz = np.interp(x, [0.010, 0.022, 0.040, 0.056, 0.070], [1.6985, 1.7015, 1.7065, 1.7055, 1.6960]) + lift
    bw = np.interp(x, [0.009, 0.014, 0.030, 0.050, 0.070], [0.0, 0.0052, 0.0060, 0.0048, 0.0])
    ragged = 0.0022 * noise2(x * 520 - z * 260, z * 40, 3)
    p.put(front & (np.abs(z - bz) < bw + ragged * (bw > 0)), DARK_HAIR[0], 0.96).put(front & (np.abs(z - bz) < bw) & (noise2(x * 520 - z * 260, z * 40, 5) > 0.3), DARK_HAIR[2], 0.5)
    # His lower lip, under the moustache.
    lip = front & (np.abs(x) < 0.021) & (z < 1.6160) & (z > 1.6160 - 0.0085 * np.clip(1 - (x / 0.021) ** 2.4, 0, 1))
    p.put(lip, 0xa85f50).put(front & (np.abs(z - 1.6165) < 0.0016) & (x < 0.024), 0x3d1a14, 0.95)
    shade(0.0, 1.6030, 0.013, 0.0022, 0x7a4c3c, 0.45)
    # Hair at the temples and behind.
    side = sm(0.062, 0.070, x + 0.10 * np.clip(z - 1.67, -0.02, 1) + 0.004 * noise2(z * 300, x * 40, 4)) * sm(1.640, 1.652, z) * (P[..., 1] > -0.062)
    p.put(np.maximum(side, (P[..., 1] > 0.0) * (z > 1.57)), hair(u.shape, u, v, *DARK_HAIR, 90, 2.0).c)
    return p.c


def soft_shadows(p):
    """Light the hollows under the nose mostly as if the face were smooth there, or they turn into hard black shapes."""
    smooth = Piece('smooth', skull(HEAD_ROWS, lambda ax, z, front, fine: 0 * z, 1.50, 1.79), 1, 1, (1, 1), None, None)
    own = p.normals

    def normals(u, v, fine):
        P = head(u, v, False)
        x, z = np.abs(P[..., 0]), P[..., 2]
        k = np.maximum(0.60 * sm(0.036, 0.018, x) * sm(1.618, 1.628, z) * sm(1.652, 1.643, z), 0.55 * sm(0.036, 0.018, x) * sm(1.585, 1.595, z) * sm(1.612, 1.604, z)) * (P[..., 1] < 0)
        k = k[..., None]
        n = own(u, v, fine) * (1 - k) + smooth.normals(u, v, False) * k
        return n / np.linalg.norm(n, axis=-1, keepdims=True)
    p.normals = normals


add('head', head, 24, (HEAD_ZS - 1.50) / 0.29, (400, 270), paint_head, RIGID, ao=0.10, bump=0.6)
soft_shadows(M.pieces[-1])


def paint_moustache(u, v, P, N):
    s = strand_noise(u, v, 26, 3) + 0.5 * noise2(u * 9, v * 2, 6)
    p = Paint(u.shape, 0x3f2c22).put(sm(0.0, -0.7, s), 0x1c1310, 0.8).put(sm(0.05, 0.7, s), 0x8a6850, 0.80)
    return p.put(sm(0.12, 0.0, v), 0x1c1310, 0.7).c


add('moustache', tube([(-0.002, -0.106, 1.637), (0.020, -0.119, 1.638), (0.050, -0.114, 1.626), (0.071, -0.107, 1.600), (0.085, -0.110, 1.571), (0.102, -0.120, 1.559), (0.114, -0.124, 1.578)],
                      [(0.010, 0.009), (0.0165, 0.014), (0.0200, 0.017), (0.0175, 0.016), (0.0125, 0.012), (0.0075, 0.007), (0.0008, 0.0008)], (0, -1, 0.2), ridges=0.08, n_ridges=4, seed=2.0), 8, 9, (90, 150), paint_moustache, RIGID, mirror=True, ao=0.3)

# ================================================================ the bear's head, worn as a hood: wide and flat, its upper jaw jutting over his brow
SKULL = profile([  # y: half width, top, bottom
    (-0.286, 0.0, 1.779, 1.779), (-0.282, 0.026, 1.796, 1.758), (-0.266, 0.041, 1.804, 1.744), (-0.240, 0.050, 1.800, 1.735), (-0.190, 0.059, 1.795, 1.731), (-0.150, 0.074, 1.798, 1.728),
    (-0.118, 0.106, 1.814, 1.724), (-0.085, 0.140, 1.830, 1.712), (-0.020, 0.160, 1.838, 1.680), (0.060, 0.160, 1.838, 1.650), (0.130, 0.134, 1.820, 1.640), (0.185, 0.085, 1.785, 1.650), (0.205, 0.0, 1.720, 1.720)])
SKULL_Y = np.array([-0.286, -0.281, -0.264, -0.235, -0.180, -0.145, -0.118, -0.092, -0.060, 0.010, 0.080, 0.140, 0.185, 0.205])
BEAR_EYE = np.array([0.083, 1.790])


def bear(u, v, fine):
    y = -0.286 + 0.491 * v
    w, top, low = SKULL(y)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = (np.abs(c) ** 2.5 + np.abs(s) ** 2.5) ** (-1 / 2.5)
    x, z = w * c * q, (top + low) / 2 + (top - low) / 2 * s * q
    ax = np.abs(x)
    y = y - 0.012 * gauss(ax - 0.080, 0.026) * gauss(z - 1.812, 0.012) * (y < -0.05)  # brows
    e = np.hypot(ax - BEAR_EYE[0], z - BEAR_EYE[1])
    y = y + 0.010 * gauss(e, 0.016) * (y < -0.07)
    if fine:
        y = y - 0.006 * gauss(e, 0.008) * (y < -0.07)
        fur_on = sm(-0.250, -0.140, y) * np.where(y < -0.05, sm(0.018, 0.034, e), 1.0) * sm(0.14, 0.10, y)
        z = z + 0.004 * fur_on * locks(u * 40, v * 13, 21)[1]
        z = z - 0.004 * gauss(np.abs(z - 1.752), 0.003) * sm(-0.262, -0.250, y) * sm(-0.15, -0.17, y)
    return xyz(x, y, z)


def paint_bear(u, v, P, N):
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    p = fur_paint(u * 40, v * 13, P, 21, 1.05)
    nape = fur_paint(P[..., 0] / 0.013 + 40, (1.86 - z) / 0.026 + 3, P, 33, 1.0)
    p.put(sm(0.125, 0.150, y + 0.01 * noise(P, 60)), nape.c)
    # The muzzle: short pale hair, darker along the bridge, wrinkled.
    k = noise(P * np.array([1, 0.35, 1]), 330)
    m = Paint(u.shape, MUZZLE).mul(1 + 0.16 * k + 0.10 * noise(P, 40))
    m.put(gauss(x, 0.018) * (z > 1.77), 0x6b4a33, 0.55).put(sm(0.4, 0.9, k), 0xdcc09a, 0.35)
    m.put(sm(0.22, 0.04, np.abs(((y + 0.20) * 52 + x * 16) % 1 - 0.5)) * sm(0.018, 0.030, x) * sm(1.766, 1.776, z) * sm(-0.232, -0.215, y) * sm(-0.160, -0.180, y), 0x6b4a33, 0.38)
    p.put(sm(-0.128, -0.158, y + 0.012 * noise(P, 60)), m.c)
    # Nose, lips and the roof of his mouth.
    nose = sm(-0.254, -0.260, y + 0.10 * np.clip(1.772 - z, 0, 1)) * sm(1.752, 1.757, z)
    p.put(nose, 0x231a18).put(nose * sm(0.5, 0.9, N[..., 2]), 0x7a6c66, 0.55).put(nose * gauss(np.hypot((x - 0.018) * 0.9, z - 1.777), 0.0070), 0x050404, 0.95).put(nose * gauss(x, 0.0020) * (z < 1.785), 0x050404, 0.8)
    under = sm(-0.45, -0.75, N[..., 2]) * (y < -0.06)
    p.put(sm(1.7470, 1.7425, z - 0.02 * sm(-0.16, -0.12, y)) * (y < -0.12), 0x3a2220, 0.9).put(under * (x < 0.046), 0x8a463e, 0.8)
    p.put(under * (x < 0.046) * (np.abs((y * 60) % 1 - 0.5) < 0.12), 0x5a2822, 0.7)
    # Dead eyes: sunk in a dark socket, clouded, half shut.
    near = y < -0.06
    ex, ez = (x - BEAR_EYE[0]), (z - BEAR_EYE[1]) + 0.25 * (x - BEAR_EYE[0])
    e = np.hypot(ex, ez * 1.25)
    p.put(near * sm(0.030, 0.016, e), 0x1e130e, 0.94)
    ball = near & (np.hypot(ex, ez) < 0.0125) & (ez < 0.0015)
    p.put(ball, 0x85836f).put(ball & (np.hypot(ex, ez) < 0.0080), 0x3c3f38, 0.85).put(ball & (np.hypot(ex + 0.003, ez + 0.002) < 0.0020), 0xdcdccc, 0.8)
    p.put(near & (np.abs(ez - 0.0040) < 0.0032) & (np.abs(ex) < 0.0145), 0x7a563a, 0.95)
    p.put(near * gauss(x - 0.080, 0.020) * gauss(z - 1.815, 0.005), BEAR_TIP, 0.45)
    # An old spear cut across his crown.
    off, al = (P[..., 0] + 0.055) + 0.55 * (y - 0.0), y
    cut = (np.abs(al + 0.02) < 0.045) & (z > 1.79)
    p.put(cut * gauss(off, 0.0055), 0x3a1a14, 0.9)
    return p.put(cut & (np.abs(off) < 0.012) & (((y / 0.016) % 1) < 0.22), 0xd8ccb0, 0.9).c


add('bear', bear, 22, (SKULL_Y + 0.286) / 0.491, (420, 300), paint_bear, RIGID, ao=0.5)

EAR = np.array([0.174, 0.020, 1.785])
EAR_OUT, EAR_UP = np.array([0.95, 0.10, 0.18]), np.array([-0.18, 0.0, 0.95])


def ear(u, v, fine):
    """A round cupped ear: v from its rim behind, over the edge, into the cup in front."""
    a = u * 2 * PI
    r = np.interp(v, [0, 0.30, 0.50, 0.68, 1.0], [0.0, 0.043, 0.051, 0.040, 0.0])
    y = np.interp(v, [0, 0.30, 0.50, 0.68, 1.0], [0.020, 0.014, -0.004, -0.012, 0.004])
    if fine:
        y = y - 0.002 * noise2(u * 40, v * 3, 3)
    return EAR + EAR_OUT * (r * np.cos(a) * 1.08)[..., None] + EAR_UP * (r * np.sin(a))[..., None] + xyz(0 * u, y, 0 * u)


def paint_ear(u, v, P, N):
    k = noise(P * np.array([1, 1, 0.35]), 260) + 0.5 * noise(P * np.array([1, 1, 0.35]), 520)
    p = Paint(u.shape, BEAR).mul(1 + 0.22 * k).put(gauss(v - 0.55, 0.10) * sm(-0.3, 0.5, k), BEAR_TIP, 0.65)
    return p.put(sm(0.62, 0.76, v), 0x33201a, 0.92).put(gauss(v - 0.74, 0.06) * sm(0.0, 0.6, k), 0x8a6446, 0.7).c


add('ear', ear, 10, [0, 0.30, 0.50, 0.68, 1.0], (110, 80), paint_ear, RIGID, mirror=True, ao=0.4, axis=lambda P: EAR)

N_TEETH = 14


def teeth(u, v, fine):
    """A row of teeth hanging from the upper jaw, round its front."""
    t = (u * 2 - 1) * 1.35
    s = u * N_TEETH
    point = np.abs(np.abs(s - np.floor(s) - 0.5) * 2 - 1)
    x = (0.044 + 0.012 * sm(0.5, 1.2, np.abs(t))) * np.sign(t) * np.sin(np.clip(np.abs(t) / 0.55, 0, 1) * PI / 2)
    y = np.interp(np.abs(t), [0, 0.35, 0.55, 1.35], [-0.264, -0.257, -0.243, -0.125])
    return xyz(x, y, 1.747 - v * (0.004 + 0.020 * point * sm(1.36, 1.05, np.abs(t))))


add('teeth', teeth, N_TEETH * 2, 1, (120, 20), lambda u, v, P, N: Paint(u.shape, 0xe8dcba).put(sm(0.5, 0.0, v), 0xa08250, 0.6).c, RIGID, closed=False, axis=lambda P: np.array([0, -0.18, 1.74]), ao=0.0)


def paint_fang(u, v, P, N):
    return Paint(u.shape, 0xefe4c4).put(sm(0.4, 0.0, v), 0x9a7c4c, 0.7).mul(1 + 0.08 * noise(P, 300)).c


add('fang', tube([(0.044, -0.238, 1.750), (0.050, -0.247, 1.724), (0.050, -0.240, 1.699)], [(0.0100, 0.0115), (0.0082, 0.0095), (0.0008, 0.0008)], (0, -1, 0)), 6, 3, (30, 40), paint_fang, RIGID, mirror=True, ao=0)

result = M.finish()
