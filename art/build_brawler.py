"""
Generates the Brawler Body: a fairground strongwoman turned pit fighter, good-humoured and fearless, with huge bandaged forearms and
studded fists, enormous Team-coloured balloon trousers, a champion's belt and a thick copper braid over her left shoulder.

    python art/build_brawler.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('brawler')
add = M.add
drape = bc.drape_weights

# ---- colours (sRGB)
SKIN, SKIN_DARK, SKIN_LIGHT = 0xd9a581, 0x9a5f48, 0xf4d0ae
HIDE, HIDE_DARK, HIDE_LIGHT = 0x7a4e38, 0x3a241b, 0xb07f58
STRAP, STRAP_DARK = 0x4c3428, 0x231711
LINEN, LINEN_DARK, LINEN_LIGHT = 0xd6c8a8, 0x7d6a50, 0xf1e8d2
MUSTARD, MUSTARD_DARK, MUSTARD_LIGHT = 0xb48c46, 0x6c4c22, 0xdcbc78
BRASS, BRASS_LIGHT, BRASS_DARK = 0xbd9148, 0xf6dc96, 0x5a3e1c
COPPER = (0xb25a2a, 0x64290f, 0xeb9a58)
INK = 0x35506a


def brass(shape, P, N):
    return metal(Paint(shape, BRASS), P, N, 0.9, dents=0.6).put(sm(0.3, 1.0, noise(P, 60)), BRASS_DARK, 0.30)


# ================================================================ trunk: broad bare shoulders, a waist, a laced leather bodice
TRUNK = profile([  # z: half width, half depth, y of the middle
    (1.02, 0.150, 0.108, 0.0), (1.08, 0.134, 0.098, 0.0), (1.15, 0.119, 0.091, 0.0), (1.21, 0.121, 0.092, 0.0), (1.29, 0.140, 0.101, 0.002),
    (1.39, 0.170, 0.112, 0.006), (1.47, 0.188, 0.104, 0.010), (1.525, 0.172, 0.082, 0.014), (1.558, 0.122, 0.067, 0.014), (1.582, 0.074, 0.056, 0.012),
    (1.602, 0.048, 0.046, 0.008), (1.622, 0.034, 0.036, 0.006)])
Z0, Z1 = 1.04, 1.62


def neckline(x, back):
    """The height of the bodice's edge: a scoop from strap to strap in front, a little deeper behind."""
    x = np.abs(x)
    front = 1.4300 + 0.030 * sm(0.0, 0.055, x) + 0.012 * sm(0.055, 0.10, x)
    behind = 1.452 + 0.9 * np.clip(x - 0.03, 0, 1) ** 1.5
    z = np.where(back, behind, front)
    return z - 0.090 * sm(0.128, 0.170, x)  # cut away under the arm


def bodice(P):
    """How far inside the bodice's edge a point is (m, about; negative on bare skin)."""
    x, z = np.abs(P[..., 0]), P[..., 2]
    strap = np.where(z < 1.588, 0.021 - np.abs(x - 0.106), -1.0)
    return np.maximum(neckline(x, P[..., 1] > 0) - z, strap)


def trunk(u, v, fine):
    z = Z0 + v * (Z1 - Z0)
    t = turn(u)
    a = np.abs(t)
    rx, ry, y0 = TRUNK(z)
    front, back = sm(0.0, 0.7, np.cos(t)), sm(0.0, 0.7, -np.cos(t))
    d = 0.046 * front * gauss(a - 0.56, 0.34) * gauss(z - 1.385, 0.060) + 0.012 * front * gauss(t, 0.35) * gauss(z - 1.380, 0.07)
    d = d + 0.010 * back * gauss(a - 2.45, 0.30) * gauss(z - 1.46, 0.06) - 0.006 * back * gauss(a - PI, 0.16) * sm(1.15, 1.35, z)
    if fine:
        P = ring(t, rx, ry, y0, z)
        x = np.abs(P[..., 0])
        in_ = bodice(P)
        d = d + 0.0055 * sm(-0.001, 0.003, in_) + 0.0025 * gauss(in_ - 0.006, 0.004)
        # On the skin: collar bones, the cleft of her chest, shoulder blades and the long muscles beside the spine.
        bare = sm(0.002, -0.003, in_)
        cz = 1.545 + 0.12 * (x - 0.03)
        d = d + bare * front * (0.0045 * gauss(z - cz, 0.0065) * sm(0.012, 0.03, x) * sm(0.15, 0.10, x) - 0.004 * gauss(z - cz + 0.018, 0.010) * sm(0.02, 0.05, x))
        d = d - bare * front * 0.0040 * gauss(x, 0.006) * sm(1.50, 1.44, z)
        d = d - bare * back * (0.0050 * gauss(x, 0.007) + 0.0035 * gauss(x - 0.055 - 0.25 * (z - 1.47), 0.007) * gauss(z - 1.49, 0.04))
        # On the leather: the boned seams, creases at the waist.
        s = seams(a, z)
        d = d + (1 - bare) * (0.003 * gauss(s - 0.007, 0.005) - 0.004 * gauss(s, 0.003) + 0.0035 * gauss(z - 1.235, 0.035) * noise2(t * 5, z * 42, 3))
    return ring(t, rx + d, ry + d, y0, z)


def seams(a, z):
    return np.abs(a - 0.66 - 0.22 * sm(1.40, 1.30, z) + 0.14 * sm(1.25, 1.12, z)) * 0.13 * (a < 1.6) + np.abs(a - 2.36 - 0.12 * sm(1.2, 1.4, z)) * 0.13 * (a >= 1.6)


def lacing(p, off, z, pitch, half):
    """An opening `half` wide laced across: linen under it, crossing cords, brass eyelets."""
    o = np.abs(off)
    p.put(o < half + 0.010, HIDE_DARK, 0.9)
    p.put(o < half, 0xb9a98a).put(gauss(o - half, 0.004) * (o < half), 0x5c4c3a, 0.8)
    k = z / pitch
    f = (k % 1) * 2 - 1
    w = half + 0.012
    for s in (1, -1):
        cord = np.abs(off / w - s * f) < 0.17
        p.put((np.abs(off / w - s * f) < 0.30) & (o < w), 0x2c1b14, 0.7).put(cord & (o < w), LINEN_LIGHT)
    eye = np.hypot(o - w, (k - np.round(k)) * pitch)
    return p.put(eye < 0.0062, BRASS_LIGHT).put(eye < 0.0026, 0x1c120d)


def paint_trunk(u, v, P, N):
    t, z = turn(u), P[..., 2]
    x, a, back = np.abs(P[..., 0]), np.abs(t), P[..., 1] > 0
    p = Paint(u.shape, SKIN)
    skin(p, P, 0.5, 0xc9785c)
    front = ~back
    p.put(front * gauss(x, 0.007) * sm(1.510, 1.440, z), SKIN_DARK, 0.65)  # the cleft
    p.put(front * gauss(x - 0.060, 0.032) * gauss(z - 1.462, 0.018), SKIN_LIGHT, 0.45)
    p.put(front * gauss(z - 1.528 - 0.12 * x, 0.007) * sm(0.02, 0.05, x) * sm(0.15, 0.11, x), SKIN_DARK, 0.45)
    p.put(front * gauss(z - 1.546 - 0.12 * x, 0.005) * sm(0.012, 0.03, x) * sm(0.15, 0.11, x), SKIN_LIGHT, 0.6)
    p.put(back * gauss(x, 0.006), SKIN_DARK, 0.55).put(back * gauss(x - 0.026, 0.012), SKIN_LIGHT, 0.35)
    p.put(back * gauss(x - 0.058 - 0.25 * (z - 1.47), 0.007) * gauss(z - 1.49, 0.045), SKIN_DARK, 0.55)
    p.put(back * gauss(x - 0.085, 0.020) * gauss(z - 1.51, 0.03), SKIN_LIGHT, 0.4)
    p.put(front * sm(0.55, 0.75, noise(P, 420)) * gauss(z - 1.51, 0.04), 0xb06c48, 0.45)  # freckles on her chest
    p.put(sm(1.555, 1.600, z), SKIN_DARK, 0.42)
    # A cord round her neck.
    cord = z - np.where(front, 1.500 + 0.95 * x, 1.566)
    p.put(front * gauss(cord + 0.005, 0.004) * (z < 1.60), SKIN_DARK, 0.6).put((np.abs(cord) < 0.0030) & front & (z < 1.60), STRAP_DARK)
    in_ = bodice(P)
    b = Paint(u.shape, HIDE)
    b.put(front * gauss(a - 0.56, 0.26) * gauss(z - 1.415, 0.045), HIDE_LIGHT, 0.55)
    b.put(front * sm(1.345, 1.30, z) * sm(1.24, 1.30, z), HIDE_DARK, 0.45)  # the shade under her chest
    leather(b, P, 0.9)
    s = seams(a, z)
    b.put(gauss(s, 0.0030), HIDE_DARK, 0.95).put(stitches(z / 0.015, s - 0.008, 0.0015), 0xdcb582, 0.8)
    lacing(b, np.where(front, P[..., 0], 9.0), z, 0.040, 0.015)
    lacing(b, np.where(back, P[..., 0], 9.0), z, 0.044, 0.012)
    b.put(np.abs(in_ - 0.0125) < 0.0014, 0xdcb582, 0.75).put(in_ < 0.0085, HIDE_LIGHT, 0.65).put(np.abs(in_ - 0.0088) < 0.0014, HIDE_DARK, 0.85)
    p.put(gauss(in_, 0.008) * (in_ < 0), SKIN_DARK, 0.75)
    return p.put(in_ > 0, b.c).c


TV = (np.array([1.04, 1.12, 1.19, 1.26, 1.32, 1.36, 1.40, 1.44, 1.49, 1.535, 1.562, 1.585, 1.605, 1.62]) - Z0) / (Z1 - Z0)
add('trunk', trunk, 22, TV, (400, 250), paint_trunk, drape)


def coin(u, v, fine):
    """The prize penny on the cord."""
    a = turn(u)
    r = np.interp(v, [0, 0.4, 0.65, 1.0], [0.011, 0.014, 0.011, 0.0])
    h = np.interp(v, [0, 0.4, 0.65, 1.0], [0.012, -0.001, -0.004, -0.003])
    return xyz(r * np.sin(a), -0.106 + h + 0.30 * r * np.cos(a), 1.486 + r * np.cos(a))


add('coin', coin, 8, [0, 0.4, 0.65, 1.0], (34, 26), lambda u, v, P, N: brass(u.shape, P, N).put(np.abs(v - 0.68) < 0.05, BRASS_DARK, 0.8).c, bc.rigid('spine'), axis=lambda P: np.array([0, 0.1, 1.486]), ao=0.4)

# ================================================================ balloon trousers (Team colour): a seat, and two huge legs gathered at the calf
SEAT = profile([(0.74, 0.015, 0.040, 0.010), (0.80, 0.070, 0.080, 0.010), (0.87, 0.150, 0.106, 0.010), (0.94, 0.190, 0.122, 0.008), (1.02, 0.172, 0.120, 0.003), (1.08, 0.140, 0.104, 0.0)])


def seat(u, v, fine):
    z = 1.08 - 0.34 * v
    rx, ry, y0 = SEAT(z)
    t = turn(u)
    d = 0.007 * np.cos(17 * t + 1.3 * np.sin(3 * t)) * sm(0.85, 1.0, z) if fine else 0.0
    return ring(t, rx + d, ry + d, y0, z)


LEG = profile([  # z: x, y of the middle, half width, half depth
    (0.245, 0.100, 0.012, 0.050, 0.056), (0.275, 0.101, 0.012, 0.070, 0.076), (0.300, 0.106, 0.010, 0.120, 0.124), (0.345, 0.120, 0.008, 0.160, 0.160), (0.44, 0.140, 0.005, 0.186, 0.180),
    (0.56, 0.150, 0.002, 0.192, 0.184), (0.70, 0.150, 0.002, 0.180, 0.174), (0.84, 0.140, 0.004, 0.148, 0.154), (0.96, 0.118, 0.004, 0.104, 0.130), (1.02, 0.108, 0.004, 0.070, 0.104)])
LEG_V = np.array([0.0, 0.14, 0.26, 0.40, 0.54, 0.66, 0.775, 0.86, 0.925, 0.965, 1.0])
LEG_Z = np.array([1.02, 0.93, 0.84, 0.72, 0.59, 0.475, 0.37, 0.312, 0.282, 0.262, 0.245])


def pleats(a, z):
    """The gathers: soft folds that start at the waist and calf and die out in the calm middle; -1 (deep) to 1 (crest)."""
    low, high = sm(0.54, 0.29, z), sm(0.66, 0.98, z)
    f = np.cos(13 * a + 0.9 * np.sin(2 * a) + 5 * (z - 0.3))
    g = np.cos(11 * a + 0.8 * np.sin(3 * a + 1) + 4 * (z - 0.9))
    swag = np.cos(5 * a + 9 * z + 1.2 * np.sin(a + 7 * z))  # long slack folds hanging round the leg
    return f * low + g * high + 0.85 * swag * (1 - low) * (1 - high), low + high


def trouser_at(a, z, out=0.0, fine=False):
    x0, y0, rx, ry = LEG(z)
    d = 0.013 * np.cos(5 * a + 9 * z + 1.2 * np.sin(a + 7 * z)) * sm(0.28, 0.42, z) * sm(1.0, 0.8, z) + out
    if fine:
        q, tight = pleats(a, z)
        d = d + 0.0100 * np.sign(q) * np.abs(q) ** 0.8 * sm(0.25, 0.30, z) + 0.0020 * noise2(np.cos(a) * 5, z * 30 + np.sin(a) * 5, 4)
        d = d + 0.0025 * sm(0.030, 0.026, np.abs(z - BAND(a)))
    return xyz(x0 + (rx + d) * np.sin(a), y0 - (ry + d) * np.cos(a), z)


def BAND(a):
    return 0.475 + 0.010 * np.sin(2 * a + 0.6)


def trouser(u, v, fine):
    return trouser_at(turn(u), np.interp(v, LEG_V, LEG_Z), 0.0, fine)


def paint_team(p, P, q):
    p.put(sm(0.1, -1.0, q), 0x7c7c7c, 0.62).put(sm(0.2, 1.0, q), 0xffffff, 0.60)
    cloth(p, P, 0.06)
    return p.put(sm(0.5, 1.1, noise(P, 12) + 0.4 * noise(P, 60)), 0x9c9c9c, 0.35)


def paint_trouser(u, v, P, N):
    a, z = turn(u), P[..., 2]
    q, _ = pleats(a, z)
    p = paint_team(Paint(u.shape, 0xdadada), P, q)
    # One woven band round each leg.
    w = (z - BAND(a) + 0.026) / 0.052
    inside = (w > 0) & (w < 1)
    b = Paint(u.shape, 0x8c8c8c).put(vine(a * 0.186 / 0.105, (w - 0.14) / 0.72) & (w > 0.14) & (w < 0.86), 0xffffff, 0.95)
    b.put((np.abs(w - 0.07) < 0.05) | (np.abs(w - 0.93) < 0.05), 0xf4f4f4, 0.9).mul(1 + 0.16 * q)
    p.put(gauss(w - 0.5, 0.62), 0x8a8a8a, 0.35).put(inside, b.c)
    # A patch on the seam, and mud above the cuffs.
    k = np.maximum(np.abs(a - 0.95) * 0.18, np.abs(z - 0.685 + 0.03 * (a - 0.95)))
    p.put(k < 0.033, 0xaaaaaa, 0.8).put((np.abs(k - 0.029) < 0.0025) & ((a * 14 + z * 80) % 1 < 0.55), 0xffffff, 0.9)
    p.put(sm(0.40, 0.25, z + 0.05 * noise(P, 14)), 0x75695c, 0.40)
    return p.c


def paint_seat(u, v, P, N):
    t = turn(u)
    return paint_team(Paint(u.shape, 0xd2d2d2), P, np.cos(17 * t + 1.3 * np.sin(3 * t)) * sm(0.85, 1.0, P[..., 2])).c


def trouser_weights(p):
    """The leg's own, but the sash's near the waist, so that a lifted thigh does not push through it."""
    return bc.blend(bc.leg_weights(p), drape(p), bc.smooth(0.84, 0.97, p.z))


add('seat', seat, 16, [0, 0.25, 0.5, 0.75, 1.0], (240, 70), paint_seat, drape, team=True, ao=0.5)
add('trouser', trouser, 16, LEG_V, (400, 300), paint_trouser, trouser_weights, mirror=True, team=True)


def cuff(u, v, fine):
    """The mustard band that gathers them."""
    z = 0.292 - 0.062 * v
    r = np.interp(v, [0, 0.12, 0.5, 0.88, 1.0], [0.058, 0.068, 0.070, 0.065, 0.040])
    a = turn(u)
    return xyz(0.1 + r * np.sin(a), 0.012 - (r + 0.006) * np.cos(a), z + 0.006 * np.cos(a))


def paint_mustard(p, P, q):
    p.put(sm(0.1, -0.9, q), MUSTARD_DARK, 0.75).put(sm(0.2, 0.9, q), MUSTARD_LIGHT, 0.55)
    return cloth(p, P, 0.07)


def paint_cuff(u, v, P, N):
    p = paint_mustard(Paint(u.shape, MUSTARD), P, noise2(u * 9, v * 5, 3))
    return p.put(np.abs(np.abs(v - 0.5) - 0.34) < 0.035, MUSTARD_DARK, 0.85).put(np.hypot(((u * 9) % 1 - 0.5) * 0.05, (v - 0.5) * 0.062) < 0.008, BRASS_LIGHT).c


add('cuff', cuff, 12, [0, 0.12, 0.88, 1.0], (120, 30), paint_cuff, bc.leg_weights, mirror=True)

# ================================================================ bandages: on the shins, the forearms and the fists


def winding(s, a, P, seed):
    """Linen wound on: `s` counts the turns, `a` the angle round. (0 at each turn's covered edge to 1 at its free edge, id)."""
    q = s + a / (2 * PI) + 0.10 * np.sin(2 * a + 1.7 * np.floor(s) + seed)
    return q % 1, np.floor(q)


def paint_linen(shape, P, f, i, seed=0.0, stain=1.0):
    p = Paint(shape, LINEN)
    p.mul(1 + 0.11 * np.sin(i * 2.7 + seed) + 0.09 * (f - 0.5))
    p.put(sm(0.24, 0.0, f), LINEN_DARK, 0.80).put(sm(0.74, 0.88, f) * sm(1.0, 0.95, f), LINEN_LIGHT, 0.75).put(f > 0.965, 0x4e3f2f, 0.75)
    p.mul(1 + 0.05 * noise(P * np.array([1, 0.15, 0.15]), 420) + 0.05 * noise(P * np.array([0.15, 1, 1]), 420))
    p.put(sm(0.25, 1.0, noise(P, 13) + 0.35 * noise(P, 55)), 0x96764c, 0.50 * stain)
    return p


def shin(u, v, fine):
    P = SHIN(u, v, fine)
    if fine:
        a = u * 2 * PI
        f, _ = winding(P[..., 2] / 0.036, a, P, 1)
        P = P + xyz(np.cos(a), np.sin(a), 0 * a) * (0.005 * f)[..., None]
    return P


SHIN = tube([(0.1, 0.014, 0.30), (0.1, 0.012, 0.20), (0.1, 0.006, 0.11), (0.1, 0.004, 0.055)], [(0.050, 0.056), (0.047, 0.053), (0.040, 0.046), (0.037, 0.043)], (0, 1, 0))


def paint_shin(u, v, P, N):
    f, i = winding(P[..., 2] / 0.036, u * 2 * PI, P, 1)
    return dirt(paint_linen(u.shape, P, f, i, 1), P, 0.20, alpha=0.45).c


add('shin', shin, 9, 3, (100, 90), paint_shin, bc.leg_weights, mirror=True, ao=0.6)


def paint_foot(u, v, P, N):
    p = leather(Paint(u.shape, HIDE), P)
    y, z = P[..., 1], P[..., 2]
    p.put(N[..., 2] > 0.5, HIDE_LIGHT, 0.35).put(z < 0.014, 0x1c1410)
    p.put(np.abs(P[..., 0] - 0.105) * (z > 0.03) + 9 * (y > -0.05) < 0.003, HIDE_DARK, 0.9)
    s = np.abs(y + 0.028)
    p.put((s < 0.014) & (z > 0.014), STRAP_DARK).put((s < 0.009) & (z > 0.014), MUSTARD, 0.9)
    return dirt(p, P, 0.09).c


M.feet(paint_foot, width=0.98, length=1.05, height=0.98, curl=0.020, size=(90, 84))

# ================================================================ sash, its tails, and the champion's belt
SASH = profile([(0, 1.092, 0.128, 0.098), (0.15, 1.090, 0.150, 0.116), (0.45, 1.052, 0.178, 0.137), (0.75, 1.008, 0.203, 0.157), (0.93, 0.978, 0.214, 0.168), (1.0, 0.972, 0.190, 0.142)])


def sash_folds(u, v):
    t = turn(u)
    return np.sin(v * 17 + 1.6 * np.sin(t + 0.6) + 0.7 * np.sin(3 * t) + 1.5 * noise2(t * 1.5, v * 3, 2))


def sash(u, v, fine):
    t = turn(u)
    z, rx, ry = SASH(v)
    square = 1 + 0.075 * np.sin(2 * t) ** 2 * sm(0.3, 0.9, v)  # round two legs, not one
    rx, ry = rx * square, ry * square
    d = 0.006 * sash_folds(u, v) * sm(0, 0.15, v) if fine else 0.0
    return ring(t, rx + d, ry + d, 0.004, z - 0.018 * np.sin(t - 0.3) * sm(0.0, 0.5, v) * -1)


add('sash', sash, 20, [0, 0.15, 0.45, 0.75, 0.93, 1.0], (380, 80), lambda u, v, P, N: paint_mustard(Paint(u.shape, MUSTARD), P, sash_folds(u, v)).c, drape)


def tail(side, a0, wide, end, seed):
    """A hanging end of the sash, lying on the trouser leg at the angle `a0` round it (so it takes the leg's own weights)."""
    def fn(u, v, fine):
        z = 1.035 - v * (1.035 - end)
        w = wide * (0.55 + 0.45 * sm(0.0, 0.5, v))
        a = a0 + (u - 0.5) * w * (1 + 0.2 * np.sin(5 * v + seed)) / np.maximum(LEG(z)[2], 0.11)
        out = 0.019 + 0.012 * sm(0.80, 0.62, z) + 0.034 * sm(0.86, 0.98, z) - 0.007 * (2 * u - 1) ** 2 + 0.006 * np.cos((u - 0.5) * 9 + seed)
        if fine:
            out = out + 0.004 * np.cos(u * 17 + seed + 2 * v)
        P = trouser_at(a, z, out)
        P[..., 2] += -0.030 * v * (u - 0.5) * 2
        return P * np.array([side, 1, 1])

    def paint(u, v, P, N):
        p = paint_mustard(Paint(u.shape, MUSTARD), P, np.cos(u * 17 + seed + 2 * v))
        for at in (0.80, 0.86):
            p.put(np.abs(v - at) < 0.013, STRAP, 0.85)
        p.put((np.abs(v - 0.83) < 0.013) & ((u * 6) % 1 < 0.5), LINEN_LIGHT, 0.8)
        fringe = np.abs((u * 11) % 1 - 0.5) * 2
        return p.put((v > 0.93) * sm(0.45, 0.8, fringe), 0x4a3012, 0.85).put(np.abs(v - 0.925) < 0.008, MUSTARD_DARK, 0.9).c
    return fn, paint


def leg_or_right(side):
    def w(p):
        q = p.copy()
        q.x = abs(q.x)
        ws = trouser_weights(q)
        return ws if side > 0 else {(n[:-2] + {'_L': '_R', '_R': '_L'}[n[-2:]] if n[-2:] in ('_L', '_R') else n): x for n, x in ws.items()}
    return w


for name, side, a0, wide, end, seed in (('tail_front', -1, 0.40, 0.105, 0.57, 1.0), ('tail_short', -1, 1.02, 0.085, 0.70, 4.0), ('tail_back', 1, 2.72, 0.110, 0.55, 2.5)):
    fn, paint = tail(side, a0, wide, end, seed)
    add(name, fn, 3, 8, (60, 150), paint, leg_or_right(side), closed=False, axis=lambda P, s=side: np.array([s * 0.14, 0, 0.8]))


def knot_paint(u, v, P, N):
    return paint_mustard(Paint(u.shape, MUSTARD), P, np.cos(u * 2 * PI * 4 + 6 * v)).c


HUNG = drape(Vector((-0.12, -0.12, 1.02)))
add('knot', slab((-0.128, -0.128, 1.030), (0.040, 0.030, 0.034), 2.4, tilt=-0.65), 8, SLAB_V, (50, 40), knot_paint, lambda p: HUNG)


def belt_shape(t):
    """The champion's belt: (middle, half its height), deep in front behind its plate."""
    f = sm(1.7, 0.0, np.abs(t))
    return 1.128 - 0.004 * np.cos(t), 0.036 + 0.018 * f


BELT_V = [0, 0.09, 0.5, 0.91, 1.0]


def belt(u, v, fine):
    t = turn(u)
    m, h = belt_shape(t)
    z = m + h * np.interp(v, BELT_V, [-0.94, -1.0, 0, 1.0, 0.94])
    rx, ry, y0 = TRUNK(z)
    o = np.interp(v, BELT_V, [0.006, 0.024, 0.026, 0.022, -0.006]) + 0.010 * sm(1.12, 1.07, z)
    if fine:
        o = o + 0.003 * sm(0.60, 0.72, np.abs(v - 0.5) * 2)
    return ring(t, rx + o, ry + o, y0, z)


def paint_belt(u, v, P, N):
    t = turn(u)
    p = leather(Paint(u.shape, STRAP), P)
    k = np.abs(v - 0.5) * 2
    w = (v - 0.27) / 0.46
    on = (w > 0) & (w < 1) & (np.abs(t) > 0.9)
    p.put(on, STRAP_DARK, 0.55).put(on & knot(t * 0.135 / 0.052, w), 0xa3764c, 0.9)
    p.put(np.abs(k - 0.60) < 0.05, STRAP_DARK, 0.8).put(stitches(t * 0.135 / 0.012, k - 0.70, 0.022), 0xd6ac78, 0.8)
    return p.put(k > 0.86, HIDE, 0.8).c


add('belt', belt, 20, BELT_V, (380, 80), paint_belt, drape)


def plate(cx, tilt, w, h, z0, y, deep):
    """A brass plate, dished inside its rim, turned `tilt` round the body."""
    c, s = math.cos(tilt), math.sin(tilt)

    def fn(u, v, fine):
        a = turn(u)
        r = np.interp(v, PLATE_V, [0.92, 1.0, 0.90, 0.80, 0.42, 0.0])
        out = np.interp(v, PLATE_V, [-0.012, 0.004, 0.011, 0.004, 0.011, 0.014]) * deep
        q = (np.abs(np.cos(a)) ** 2.5 + np.abs(np.sin(a)) ** 2.5) ** (-1 / 2.5)
        x, z = w * r * q * np.sin(a), h * r * q * np.cos(a)
        if fine:
            out = out + deep * emblem(x / w, z / h) * 0.004 * (v > 0.6)
        out = out - 1.9 * x * x  # bent round her waist
        return xyz(cx + c * x + s * out, y + s * x - c * out, z0 + z)

    def paint(u, v, P, N):
        a = turn(u)
        r = np.interp(v, PLATE_V, [0.92, 1.0, 0.90, 0.80, 0.42, 0.0])
        q = (np.abs(np.cos(a)) ** 2.5 + np.abs(np.sin(a)) ** 2.5) ** (-1 / 2.5)
        X, Z = r * q * np.sin(a), r * q * np.cos(a)
        p = brass(u.shape, P, N)
        e = emblem(X, Z)
        p.put(v > 0.60, BRASS_DARK, 0.55).put((v > 0.6) * sm(0.35, 0.6, e), BRASS_LIGHT, 0.85)
        p.put(np.abs(v - 0.60) < 0.022, 0x2c1c0c, 0.85)
        bead = np.abs((u * 24) % 1 - 0.5) * 2
        return p.put((v > 0.28) & (v < 0.54) & (bead > 0.72), BRASS_DARK, 0.8).put((v > 0.30) & (v < 0.52) & (bead < 0.35), BRASS_LIGHT, 0.6).c
    return fn, paint


PLATE_V = [0, 0.2, 0.42, 0.62, 0.82, 1.0]


def emblem(x, z):
    """A star of eight rays round a boss."""
    r, a = np.hypot(x, z), np.arctan2(x, z)
    ray = 0.30 + 0.44 * np.abs(np.cos(2 * a)) ** 5 + 0.16 * np.abs(np.sin(2 * a)) ** 7
    return sm(ray + 0.04, ray - 0.04, r) * sm(0.17, 0.21, r) + sm(0.15, 0.11, r)


fn, paint = plate(0, 0, 0.074, 0.064, 1.126, -0.126, 1.0)
add('plate', fn, 14, PLATE_V, (150, 100), paint, drape, axis=lambda P: np.array([0, 0.1, 1.126]), ao=0.6)
fn, paint = plate(0.113, 0.98, 0.030, 0.034, 1.127, -0.078, 0.7)
add('side_plate', fn, 8, [0, 0.2, 0.42, 0.62, 1.0], (60, 50), paint, drape, mirror=True, axis=lambda P: np.array([0, 0.02, 1.127]), ao=0.6)

# ================================================================ arms: bare and muscular, then bandages swelling into gorilla forearms
ARM = profile([  # x: half depth, half height, y, z of the middle
    (0.09, 0.052, 0.050, 0.008, 1.494), (0.15, 0.072, 0.074, 0.006, 1.504), (0.21, 0.080, 0.083, 0.003, 1.514), (0.27, 0.074, 0.074, 0.001, 1.518), (0.34, 0.066, 0.066, 0.0, 1.520),
    (0.41, 0.064, 0.063, 0.0, 1.520), (0.48, 0.050, 0.050, 0.0, 1.520), (0.54, 0.050, 0.050, 0.0, 1.520)])


def deltoid(x, a):
    """The groove under the shoulder's muscle, a V that points down the arm: distance from it (m)."""
    s = np.abs(((a - PI / 2 + PI) % (2 * PI)) - PI)  # from the top of the arm (its outer side when it hangs)
    return x - (0.345 - 0.085 * s ** 1.5), s


def arm(u, v, fine):
    x = 0.09 + 0.45 * v
    a = u * 2 * PI  # 0 behind, pi/2 on top, pi in front
    hy, hz, y0, z0 = ARM(x)
    front = gauss(((a - PI * 1.02 + PI) % (2 * PI)) - PI, 0.75)
    d = 0.007 * front * gauss(x - 0.385, 0.050)  # biceps
    if fine:
        g, s = deltoid(x, a)
        d = d - 0.0040 * gauss(g, 0.010) * sm(1.7, 1.2, s)
    return xyz(x, y0 + (hy + d) * np.cos(a), z0 + (hz + d) * np.sin(a))


def paint_arm(tattoo):
    def paint(u, v, P, N):
        x, a = P[..., 0], u * 2 * PI
        p = Paint(u.shape, SKIN)
        skin(p, P, 0.5, 0xc9785c)
        g, s = deltoid(x, a)
        p.put(gauss(g, 0.012) * sm(1.7, 1.2, s), SKIN_DARK, 0.32)
        p.put(gauss(g + 0.055, 0.040) * gauss(s, 0.7), SKIN_LIGHT, 0.40)
        front = ((a - PI + PI) % (2 * PI)) - PI
        p.put(gauss(front - 0.05, 0.40) * gauss(x - 0.385, 0.040), SKIN_LIGHT, 0.45)
        p.put(gauss(front - 0.80, 0.16) * sm(0.28, 0.34, x) * sm(0.48, 0.43, x), SKIN_DARK, 0.45)  # under the biceps
        p.put(gauss(front + 0.62, 0.14) * sm(0.33, 0.37, x) * sm(0.48, 0.43, x), SKIN_DARK, 0.40)  # beside it
        p.put(gauss(np.abs(((a + PI) % (2 * PI)) - PI) - 0.45, 0.13) * sm(0.30, 0.35, x) * sm(0.46, 0.40, x), SKIN_DARK, 0.35)  # triceps
        p.put(sm(0.6, 0.8, noise(P, 420)) * gauss(s, 0.9) * sm(0.36, 0.22, x), 0xb06c48, 0.40)
        p.put(sm(0.455, 0.495, x), SKIN_DARK, 0.55)
        if tattoo:
            # A heart with a banner over it on the outer front of her shoulder, and a ring of points round the arm.
            c = (((a - 2.42) + PI) % (2 * PI)) - PI
            X, Y = c * 0.074 / 0.030, -(x - 0.232) / 0.030  # Y up when the arm hangs
            heart = (X * X + (Y * 1.05 + 0.12 - 0.72 * np.sqrt(np.abs(X) + 1e-6)) ** 2) - 0.95
            p.put(sm(0.10, -0.05, heart), 0x9c3a30, 0.72).put(sm(0.30, 0.16, np.abs(heart + 0.02)), INK, 0.85)
            b = np.abs(Y + 0.05 - 0.30 * X)
            p.put((b < 0.34) & (np.abs(X) < 1.45), INK, 0.85).put((b < 0.23) & (np.abs(X) < 1.36), 0xe9c9a4, 0.95)
            p.put((b < 0.09) & (np.abs(X) < 1.1) & ((X * 3.2) % 1 < 0.62), INK, 0.8)
        else:
            f = np.abs((a * 7 / PI) % 1 - 0.5) * 2
            t = (x - 0.290) / 0.030
            p.put((t > 0) & (t < 1) & (f < t), INK, 0.72).put((np.abs(t + 0.18) < 0.09) | (np.abs(t - 1.20) < 0.09), INK, 0.72)
        return p.c
    return paint


def flip(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1.0, 1, 1])


def right_weights(w):
    def out(p):
        q = p.copy()
        q.x = -q.x
        return {(n[:-2] + '_R' if n.endswith('_L') else n): x for n, x in w(q).items()}
    return out


def flip_paint(paint):
    return lambda u, v, P, N: paint(u, v, P * np.array([-1.0, 1, 1]), N * np.array([-1.0, 1, 1]))


def elbow_weights(p):
    """As `arm_weights`, with a rounder elbow."""
    fore = bc.smooth(0.41, 0.58, p.x)
    return bc.blend({'upperArm_L': 1 - fore, 'forearm_L': fore}, {'spine': 1}, bc.smooth(0.21, 0.12, p.x) * 0.7)


ARM_V = (np.array([0.09, 0.15, 0.21, 0.27, 0.34, 0.41, 0.46, 0.50, 0.54]) - 0.09) / 0.45
add('arm', arm, 12, ARM_V, (190, 170), paint_arm(True), elbow_weights)
add('arm_right', flip(arm), 12, ARM_V, (190, 170), flip_paint(paint_arm(False)), right_weights(elbow_weights))

WRAP = profile([  # v: x, half depth, half height
    (0, 0.478, 0.044, 0.044), (0.06, 0.468, 0.062, 0.062), (0.15, 0.490, 0.082, 0.082), (0.32, 0.545, 0.108, 0.108), (0.50, 0.605, 0.118, 0.116), (0.68, 0.660, 0.106, 0.103), (0.84, 0.706, 0.082, 0.076), (0.94, 0.742, 0.062, 0.055), (1.0, 0.772, 0.046, 0.038)])
TURNS = 0.0345


def windings(x, a, P):
    """The forearm's bandage: turns running round, and a few late ones slanting over them."""
    f, i = winding(x / TURNS, a, P, 2)
    slant = x - 0.600 + 0.060 * np.cos(a - 0.7)
    over = np.abs(slant) < 0.026
    f2 = (slant + 0.026) / 0.052
    return np.where(over, f2, f), np.where(over, 40, i), over


def wrap(u, v, fine):
    a = u * 2 * PI
    x, hy, hz = WRAP(v)
    P0 = xyz(x, hy * np.cos(a), hz * np.sin(a))
    d = 0.004 * np.cos(3 * a + x * 40)
    if fine:
        f, i, over = windings(x, a, P0)
        d = d + 0.008 * f * sm(0.05, 0.12, v) + 0.005 * over
    return xyz(x, (hy + d) * np.cos(a), 1.521 + (hz + d) * np.sin(a))


def paint_wrap(u, v, P, N):
    a = u * 2 * PI
    f, i, over = windings(P[..., 0], a, P)
    p = paint_linen(u.shape, P, f, i, 2, 1.0)
    p.put(over & ((f < 0.05) | (f > 0.95)), 0x4e3f2f, 0.7)
    return p.put(sm(0.14, 0.0, v), LINEN_DARK, 0.7).c


add('wrap', wrap, 14, [0, 0.06, 0.15, 0.32, 0.50, 0.68, 0.84, 0.94, 1.0], (330, 200), paint_wrap, wrist_weights, mirror=True)


# On her right forearm: two leather straps with studs buckled over the linen.
def bracer(at, half):
    def fn(u, v, fine):
        a = u * 2 * PI
        vv = np.interp(v, [0, 0.15, 0.85, 1.0], [-1, -0.96, 0.96, 1]) * half + at
        x = np.interp(vv, np.linspace(0, 1, 60), WRAP(np.linspace(0, 1, 60))[0])
        _, hy, hz = WRAP(vv)
        o = np.interp(v, [0, 0.15, 0.85, 1.0], [-0.004, 0.015, 0.015, -0.004])
        return xyz(-x, (hy + o) * np.cos(a), 1.521 + (hz + o) * np.sin(a))

    def paint(u, v, P, N):
        p = leather(Paint(u.shape, HIDE), P)
        k = np.abs(v - 0.5)
        p.put(k > 0.30, STRAP_DARK, 0.75).put(np.abs(k - 0.27) < 0.02, HIDE_LIGHT, 0.6)
        d = np.hypot(((u * 11) % 1 - 0.5) * 0.058, (v - 0.5) * 0.040)
        return p.put(d < 0.0105, STRAP_DARK, 0.8).put(d < 0.0080, BRASS).put(np.hypot(((u * 11) % 1 - 0.5) * 0.058 - 0.002, (v - 0.5) * 0.040 + 0.002) < 0.004, BRASS_LIGHT).c
    return fn, paint


for name, at in (('bracer_a', 0.36), ('bracer_b', 0.70)):
    fn, paint = bracer(at, 0.050)
    add(name, fn, 14, [0, 0.15, 0.85, 1.0], (240, 30), paint, right_weights(wrist_weights), ao=0.6)

# ---- fists: linen to the last joint, a leather guard with four brass studs over the knuckles
BIG_FIST = 1.62


def paint_fist(u, v, P, N):
    f, i = (v * 4.2 + 0.12 * np.sin(u * 2 * PI)) % 1, np.floor(v * 4.2)
    p = paint_linen(u.shape, P, f, i, 1.0, 0.8)
    s = skin(Paint(u.shape, SKIN), P, 0.6)
    s.put(sm(0.72, 0.66, v), SKIN_DARK, 0.7)
    return p.put((v > 0.66) & (P[..., 2] < 1.52), s.c).c


M.hands(paint_fist, size=BIG_FIST, segs=5, texels=1.05)


def about_grip(deg, r, y):
    a = np.radians(deg)
    return xyz(GRIP[0] + r * np.cos(a), y, GRIP[1] + r * np.sin(a))


def guard(u, v, fine):
    k = np.abs(u * 2 - 1)
    r = 0.0700 - 0.017 * k ** 4 + (0.002 * sm(0.80, 0.72, np.maximum(k, np.abs(v * 2 - 1))) if fine else 0)
    return about_grip(128 - 128 * v, r, (u * 2 - 1) * 0.068 * (1 - 0.10 * v))


def paint_guard(u, v, P, N):
    p = leather(Paint(u.shape, HIDE), P)
    k = np.maximum(np.abs(u * 2 - 1), np.abs(v * 2 - 1) * 1.0)
    return p.put(k > 0.86, STRAP_DARK, 0.85).put((np.abs(k - 0.78) < 0.025) & (((u + v) * 14) % 1 < 0.55), 0xdcb582, 0.85).c


add('guard', guard, [0, 0.1, 0.35, 0.65, 0.9, 1.0], 5, (70, 80), paint_guard, bc.rigid('hand_L'), closed=False, mirror=True, axis=lambda P: np.array([GRIP[0], 0, GRIP[1]]), ao=0.5)


def stud(y):
    n = np.array([math.cos(math.radians(52)), 0, math.sin(math.radians(52))])
    c = np.array([GRIP[0], y, GRIP[1]]) + n * 0.068
    e = np.array([-n[2], 0, n[0]])

    def fn(u, v, fine):
        a = u * 2 * PI
        r, h = np.interp(v, [0, 0.55, 1.0], [0.0162, 0.0120, 0.0]), np.interp(v, [0, 0.55, 1.0], [0.0, 0.0085, 0.0145])
        return c + e * (r * np.cos(a))[..., None] + np.array([0, 1.0, 0]) * (r * np.sin(a))[..., None] + n * h[..., None]
    return fn, c


for i, y in enumerate((-0.048, -0.016, 0.016, 0.048)):
    fn, c = stud(y)
    add(f'stud{i}', fn, 6, [0, 0.55, 1.0], (18, 14), lambda u, v, P, N: brass(u.shape, P, N).put(v < 0.15, BRASS_DARK, 0.8).put(v > 0.6, BRASS_LIGHT, 0.55).c, bc.rigid('hand_L'), mirror=True, axis=lambda P, c=c: c, ao=0.2)

# ================================================================ the head
BIG = 1.05
HEAD_ROWS = [
    (1.54, 0.046, 0.046, 0.050), (1.590, 0.042, 0.043, 0.049), (1.604, 0.040, 0.049, 0.052), (1.613, 0.034, 0.072, 0.055), (1.622, 0.038, 0.082, 0.060), (1.638, 0.050, 0.0850, 0.072),
    (1.658, 0.0600, 0.086, 0.082), (1.685, 0.0675, 0.087, 0.092), (1.710, 0.0710, 0.087, 0.098), (1.740, 0.0720, 0.089, 0.101), (1.775, 0.067, 0.081, 0.095), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0325, 1.7050)
EYE_SIZE = (0.0172, 0.0110)
TILT, OPEN = 0.09, 0.62
MOUTH = 1.6480


def relief(ax, z, front, fine):
    k = np.clip((1.720 - z) / (1.720 - 1.6765), 0, 1)
    d = (0.0185 * np.where(z > 1.6765, k ** 1.15, sm(1.6590, 1.6780, z)) + 0.0018 * gauss(z - 1.6800, 0.006)) * gauss(ax, 0.0066 + 0.0030 * k)
    d = d + 0.0024 * gauss(ax - 0.0090, 0.0044) * gauss(z - 1.6740, 0.005)
    d = d - 0.0078 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7060, 0.0135)
    d = d + 0.0016 * gauss(z - 1.7330, 0.0100) * sm(0.066, 0.03, ax)
    d = d + 0.0062 * gauss(ax - 0.0440, 0.0165) * gauss(z - 1.6800, 0.0145)  # full, smiling cheeks
    d = d + 0.0064 * gauss(ax, 0.0165) * gauss(z - MOUTH - 0.0040, 0.0040) + 0.0066 * gauss(ax, 0.0155) * gauss(z - MOUTH + 0.0052, 0.0058)
    d = d - 0.0012 * gauss(ax, 0.014) * gauss(z - 1.6365, 0.0045) + 0.0042 * gauss(ax, 0.0150) * gauss(z - 1.6235, 0.0080)
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0184) ** 2 + ((z - EYE[1]) / 0.0118) ** 2)
        d = d + 0.0045 * sm(1.05, 0.2, e) - 0.0014 * gauss(e - 1.18, 0.12)
        d = d - 0.0028 * gauss(z - MOUTH, 0.0011) * sm(0.021, 0.016, ax)
    return d


HEAD_ZS = np.array([1.56, 1.592, 1.606, 1.6135, 1.622, 1.631, 1.6365, 1.6425, 1.6480, 1.652, 1.659, 1.6665, 1.673, 1.679, 1.692, 1.706, 1.719, 1.735, 1.785])
PIVOT = np.array([0, 0, 1.73])
face = skull(HEAD_ROWS, relief)


def head(u, v, fine):
    return (face(u, v, fine) - PIVOT) * BIG + PIVOT


def paint_head(u, v, P, N):
    P = (P - PIVOT) / BIG + PIVOT
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = Paint(u.shape, SKIN).mul(1.0 + 0 * u)
    skin(p, P, 0.3, 0xcc7c5e)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.042, 1.6800, 0.019, 0.013, 0xdd7f62, 0.45)  # a warm colour in her cheeks and nose
    shade(0.0, 1.6790, 0.009, 0.007, 0xd57a60, 0.35)
    shade(0.052, 1.660, 0.010, 0.012, 0xb97a5a, 0.35)
    shade(0.046, 1.692, 0.011, 0.006, 0xf8dcc0, 0.45)
    shade(0.0, 1.700, 0.0030, 0.014, 0xf8dcc0, 0.45)
    shade(0.0, 1.745, 0.030, 0.014, 0xf0c8a4, 0.35)
    shade(0.0, 1.6355, 0.010, 0.0025, 0xb87c5e, 0.35)
    shade(0.0, 1.6215, 0.012, 0.0060, 0xf0c8a4, 0.35)
    shade(0.0, 1.6680, 0.0110, 0.0060, 0xefbf9a, 0.80)
    freckle = sm(0.50, 0.68, noise(P, 520)) * np.maximum(gauss(x - 0.030, 0.026) * gauss(z - 1.6840, 0.011), 0.8 * gauss(x, 0.012) * gauss(z - 1.689, 0.009))
    p.put(front * freckle, 0xa65a34, 0.70)
    p.put(sm(1.622, 1.606, z), SKIN_DARK, 0.30)
    p.put(front * sm(0.0026, 0.0012, np.hypot(x - 0.0058, (z - 1.6700) * 1.5)), 0x8a4632, 0.65)
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    shade(0.036, 1.7160, 0.018, 0.0060, 0x9a5c44, 0.50)
    p.put(front & (ez > 0) & (ez < 1.10 * lid) & (np.abs(ex) < 1.08), 0xbd7f62, 0.75)
    p.put(front * gauss(ez - 0.88 * lid, 0.11) * (np.abs(ex) < 0.8), 0xeec4a4, 0.5)
    p.put(front * gauss(ez - 1.15 * lid - 0.03, 0.06) * (np.abs(ex) < 1.0), 0x74402e, 0.75)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x7fa24e, rim=0x2c3f1e, white=0xf4ede2, lid=0x2a150e, tilt=TILT, open_=OPEN)
    shade(0.031, 1.6895, 0.013, 0.0018, 0xa8654c, 0.45)  # the lower lids pushed up by a smile
    p.put(front * sm(1.752, 1.785, z + 0.004 * noise2(X * 260, z * 20, 2)), 0xa8582c, 0.60)  # short hairs at the hairline
    edge = np.where(ex < 0.80, OPEN * lid, OPEN * (1 - 0.85 * 0.64) + 0.70 * (ex - 0.80))
    thick = np.interp(ex, [-1.10, -0.6, 0.3, 0.95, 1.40], [0.04, 0.12, 0.22, 0.28, 0.0])
    p.put(front & (ex > -1.10) & (ex < 1.40) & (ez > edge - 0.08) & (ez < edge + thick), 0x1e100b, 0.97)
    comb = np.abs(((ex * 5.5 - (ez - edge) * 1.3) % 1) - 0.5) * 2
    reach = np.interp(ex, [-0.4, 0.4, 1.0, 1.30], [0.0, 0.18, 0.30, 0.0])
    p.put(front & (ex > -0.4) & (ex < 1.30) & (ez > edge) & (ez < edge + thick + reach * (1 - comb)), 0x1e100b, 0.9)
    # Copper brows, her left one cocked.
    lift = np.where(X > 0, 0.0045, 0.0) * sm(0.018, 0.045, x)
    bz = np.interp(x, [0.012, 0.022, 0.034, 0.046, 0.056, 0.066], [1.7300, 1.7338, 1.7372, 1.7384, 1.7355, 1.7285]) + lift
    bw = np.interp(x, [0.0115, 0.016, 0.030, 0.046, 0.066], [0.0, 0.0030, 0.0031, 0.0022, 0.0])
    p.put(front & (np.abs(z - bz) < bw), 0x7a3818, 0.92)
    # Full lips in a crooked half smile, up on her left.
    curl = np.clip(X - 0.002, 0, 1)
    m = MOUTH + 0.20 * curl + 9.0 * curl ** 2 + 2.5 * np.clip(-X - 0.010, 0, 1) ** 2 + 0.0007 * np.cos(X * 420) * (x < 0.015)
    half = np.where(X > 0, 0.0215, 0.0190)
    up = 0.0072 * np.clip(1 - (x / half) ** 1.7, 0, 1) * (1 - 0.24 * gauss(x, 0.0032))
    lo = 0.0096 * np.clip(1 - (x / (half * 0.97)) ** 2.6, 0, 1)
    lips = front & (z < m + up) & (z > m - lo) & (x < half)
    p.put(lips, 0xb8544a).put(lips * sm(m, m + 0.004, z), 0x983f36, 0.7).put(lips * gauss(z - m + 0.0050, 0.0018) * gauss(x, 0.0090), 0xeaa391, 0.7)
    p.put(front & (np.abs(z - m) < 0.0009) & (x < half + 0.0015), 0x3d1410, 0.95)
    p.put(front * gauss(X - 0.0262, 0.0022) * gauss(z - m - 0.001, 0.0045), 0x92543c, 0.75)  # a dimple
    # A plaster stuck across her right brow.
    c, s = math.cos(0.5), math.sin(0.5)
    dx, dz = -X - 0.0480, z - 1.7370
    al, off = dx * c - dz * s, dx * s + dz * c
    k = np.maximum(np.abs(al) / 0.0145, np.abs(off) / 0.0058)
    p.put(front & (k < 1.22), 0x8a5a42, 0.55).put(front & (k < 1), 0xf3e2c0).put(front & (np.abs(al) < 0.0045) & (np.abs(off) < 0.0040), 0xcdb98f, 0.9)
    p.put(front & (np.abs(np.abs(al) - 0.0095) < 0.0009) & (np.abs(off) < 0.003), 0xb39c70, 0.8)
    return p.c


def soft_shadows(p):
    """Light the hollows under the nose and the lower lip mostly as if the face were smooth there, or they turn into hard black shapes."""
    plain = skull(HEAD_ROWS, lambda ax, z, front, fine: 0 * z)
    smooth = Piece('smooth', lambda u, v, fine: (plain(u, v, False) - PIVOT) * BIG + PIVOT, 1, 1, (1, 1), None, None)
    own = p.normals

    def normals(u, v, fine):
        P = (head(u, v, False) - PIVOT) / BIG + PIVOT
        x, z = np.abs(P[..., 0]), P[..., 2]
        k = np.maximum(0.68 * sm(0.022, 0.012, x) * sm(1.6545, 1.6600, z) * sm(1.6800, 1.6735, z), 0.70 * sm(0.030, 0.015, x) * sm(1.6240, 1.6300, z) * sm(1.6450, 1.6395, z))
        k = np.maximum(k * (P[..., 1] < 0), 0.35 * sm(0.030, 0.040, x) * sm(1.640, 1.655, z) * sm(1.700, 1.690, z))[..., None]
        n = own(u, v, fine) * (1 - k) + smooth.normals(u, v, False) * k
        # Her neck and the underside of the chin, lit as an upright column rather than as a ceiling.
        under = 0.75 * sm(1.632, 1.612, z)[..., None]
        flat = P * np.array([1.0, 1, 0])
        n = n * (1 - under) + under * (flat / np.maximum(np.linalg.norm(flat, axis=-1, keepdims=True), 1e-9) + np.array([0, 0, 0.25]))
        return n / np.linalg.norm(n, axis=-1, keepdims=True)
    p.normals = normals


add('head', head, 24, (HEAD_ZS - 1.56) / 0.225, (390, 260), paint_head, bc.rigid('head'), ao=0.15, bump=0.6)
soft_shadows(M.pieces[-1])


def paint_ear(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.4)
    return p.put(gauss(u - 0.75, 0.10) * sm(0.15, 0.3, v) * sm(0.9, 0.75, v), 0x8a4c38, 0.6).put(v < 0.25, 0xd57a60, 0.3).c


add('ear', tube([(0.0715, 0.000, 1.664), (0.0790, 0.004, 1.676), (0.0850, 0.012, 1.700), (0.0830, 0.018, 1.720), (0.076, 0.012, 1.728)], [(0.002, 0.002), (0.009, 0.006), (0.014, 0.007), (0.012, 0.006), (0.002, 0.002)], (1, 0, 0)), 6, 4, (34, 40), paint_ear, bc.rigid('head'), mirror=True, ao=0.3)


def hoop(u, v, fine):
    a, b = v * 2 * PI, u * 2 * PI
    r = 0.0175 + 0.0030 * np.cos(b)
    return xyz(0.0855 + 0.0030 * np.sin(b), 0.004 + r * np.sin(a), 1.6535 + r * np.cos(a))


add('hoop', hoop, 4, 10, (16, 60), lambda u, v, P, N: Paint(u.shape, 0xe0b45c).put(sm(0.2, 0.8, N[..., 2]), 0xfff0b8, 0.8).put(sm(0.0, -0.8, N[..., 2]), 0x7a5522, 0.7).c, bc.rigid('head'), mirror=True, ao=0, axis=lambda P: np.array([0.0855, 0.004, 1.6535]) + 0.0175 * ((P - np.array([0.0855, 0.004, 1.6535])) * np.array([0, 1, 1])) / np.maximum(np.linalg.norm((P - np.array([0.0855, 0.004, 1.6535])) * np.array([0, 1, 1]), axis=-1, keepdims=True), 1e-6))

# ================================================================ hair: dragged hard back from her brow into a knot, the braid falling from it over her left shoulder
MID = np.array([0, 0.014, 1.722])
KNOT = np.array([0.0, 0.128, 1.776])
ROOT = KNOT - MID
RIGID = bc.rigid('head')


def scalp(D, more=0.0):
    """The point of the hair's surface in the direction `D` from the middle of the skull."""
    D = D / np.linalg.norm(D, axis=-1, keepdims=True)
    r = np.stack([np.full(D.shape[:-1], 0.0840), np.where(D[..., 1] < 0, 0.1110, 0.1070), np.where(D[..., 2] > 0, 0.1040, 0.1500)], -1)
    k = ((np.abs(D) / r) ** 2.2).sum(-1) ** (-1 / 2.2)
    return MID + D * (k + more)[..., None]


def hairline(t):
    a = np.abs(t)
    z = np.interp(a, [0, 0.30, 0.65, 0.95, 1.15, 1.40, 1.70, 1.95, 2.15, 2.5, PI], [1.780, 1.784, 1.776, 1.758, 1.728, 1.722, 1.736, 1.722, 1.672, 1.630, 1.612])
    return ring(t, 0.075, 0.093 + 0 * t, 0.0, z) - MID


def cap(u, v, fine):
    t = turn(u) - 0.45 * np.sin(turn(u))
    H = hairline(t)
    H = H / np.linalg.norm(H, axis=-1, keepdims=True)
    Q = ROOT / np.linalg.norm(ROOT)
    way = H * (1 - v)[..., None] + Q * v[..., None]
    way = way + np.sign(t)[..., None] * np.array([0.35, 0, 0]) * (np.sin(PI * v) * sm(0.2, 0.9, np.abs(np.sin(t))) * 0.8)[..., None]
    d = -0.014 * sm(0.12, 0.0, v) + 0.006 * gauss(v - 0.22, 0.16) * sm(1.2, 0.4, np.abs(t))
    d = d + 0.0018 * np.cos(9 * t + 1.0) * sm(0.05, 0.3, v)  # combed into ropes
    if fine:
        d = d + 0.004 * noise2(u * 46, v * 2.0, 2.0) + 0.003 * np.cos(27 * t + 3 * v) * sm(0.0, 0.2, v)
    return scalp(way, d)


def paint_hair(n, seed):
    def paint(u, v, P, N):
        s = 0.55 * noise2(u * n * 0.5 + 0.4 * np.sin(v * 5), v * 2.0, seed) + 0.6 * noise2(u * n * 1.6 + 1.2 * np.sin(v * 5), v * 3, seed + 9)
        p = Paint(u.shape, COPPER[0]).put(sm(0.0, -0.7, s), COPPER[1], 0.70).put(sm(0.05, 0.7, s), COPPER[2], 0.70)
        return p.mul(1 + 0.10 * noise(P, 22)).put(sm(0.5, 1.0, N[..., 2]) * 0.6, 0xf2ae6c, 0.30).c
    return paint


def paint_cap(u, v, P, N):
    p = Paint(u.shape, 0)
    p.c = paint_hair(120, 3.0)(u, v, P, N)
    return p.put(gauss(v - 0.42, 0.10), COPPER[2], 0.18).put(sm(0.74, 1.0, v), COPPER[1], 0.55).c


add('cap', cap, 24, [0, 0.10, 0.26, 0.5, 0.76, 1.0], (300, 150), paint_cap, RIGID, ao=0.6, axis=lambda P: MID)


def bun(u, v, fine):
    """The coiled knot."""
    a, b = u * 2 * PI, v * PI
    r = 0.049 * (1 + 0.10 * np.cos(2 * a + 5 * b) + (0.06 * np.cos(6 * a + 14 * b) if fine else 0))
    q = xyz(r * np.sin(b) * np.cos(a), -0.036 * np.cos(b) * (1 + 0.1 * np.cos(a)), 0.88 * r * np.sin(b) * np.sin(a))
    return KNOT + np.array([0, 0.018, -0.002]) + q


def paint_bun(u, v, P, N):
    k = np.cos(6 * u * 2 * PI + 14 * v * PI)
    p = Paint(u.shape, 0)
    p.c = paint_hair(40, 6.0)(u, v, P, N)
    p.put(sm(-0.3, -1.0, k), COPPER[1], 0.8).put(sm(0.4, 1.0, k), COPPER[2], 0.45)
    return p.put(np.abs(v - 0.30) < 0.075, MUSTARD).put(np.abs(np.abs(v - 0.30) - 0.075) < 0.012, MUSTARD_DARK, 0.9).c


add('bun', bun, 10, [0.08, 0.28, 0.45, 0.62, 0.8, 1.0], (110, 80), paint_bun, RIGID, ao=0.6)

PLAIT, KNOTS = 0.90, 8.0
BT = [0, 0.09, 0.20, 0.31, 0.42, 0.54, 0.70, 0.86, 1.0]
BRAID = CubicSpline(BT, np.array([(0.012, 0.150, 1.762), (0.052, 0.166, 1.700), (0.104, 0.118, 1.648), (0.134, 0.030, 1.640), (0.132, -0.070, 1.602), (0.118, -0.156, 1.508), (0.104, -0.212, 1.380), (0.094, -0.204, 1.245), (0.088, -0.176, 1.130)]))
OUTWARD = CubicSpline(BT, np.array([(0.2, 1, 0.3), (0.3, 1, 0.5), (0.5, 0.5, 0.9), (0.5, 0, 1), (0.4, -0.6, 0.7), (0.2, -1, 0.35), (0.1, -1, 0.05), (0.1, -1, 0), (0.1, -1, 0)], float))


def lobes(u, v):
    """The chevrons of a plait: how far up its strand's swell each point is, and which strand."""
    s = np.cos(u * 2 * PI)
    k = np.clip(v / PLAIT, 0, 1) * KNOTS + 0.5 * (s > 0) + 0.55 * np.abs(s)
    return np.abs(np.sin(k * PI)), k


def braid(u, v, fine):
    a = u * 2 * PI
    s = np.cos(a)
    T = BRAID(v, 1)
    T = T / np.linalg.norm(T, axis=-1, keepdims=True)
    O = OUTWARD(v)
    O = O - T * (O * T).sum(-1, keepdims=True)
    O = O / np.linalg.norm(O, axis=-1, keepdims=True)
    W = np.cross(T, O)
    r = np.interp(v, [0, 0.05, 0.14, 0.45, PLAIT - 0.02, PLAIT, 0.92, 0.955, 1.0], [0.026, 0.042, 0.050, 0.050, 0.034, 0.020, 0.023, 0.028, 0.001])
    swell, k = lobes(u, v)
    on = sm(0.03, 0.10, v) * (v < PLAIT)
    w = 1 + on * 0.24 * (np.abs(np.sin((np.clip(v / PLAIT, 0, 1) * KNOTS + 0.5 * (s > 0) + 0.55) * PI)) - 0.55) * sm(0.2, 0.9, np.abs(s))
    if fine:
        w = w + on * 0.14 * (swell ** 0.6 - 0.6) + 0.03 * strand_noise(u, v * 2, 20, 6)
    return BRAID(v) + W * (r * w * s)[..., None] + O * (0.74 * r * w * np.sin(a))[..., None]


def paint_braid(u, v, P, N):
    swell, k = lobes(u, v)
    s = np.cos(u * 2 * PI)
    on = v < PLAIT
    q = 0.6 * noise2(np.where(on, k * 11, u * 40), np.where(on, np.abs(s) * 2 + np.floor(k) * 7, v * 9), 5) + 0.5 * noise2(np.where(on, k * 28, u * 90), np.where(on, np.abs(s) * 3, v * 9), 8)
    p = Paint(u.shape, COPPER[0]).put(sm(0.0, -0.7, q), COPPER[1], 0.65).put(sm(0.0, 0.7, q), COPPER[2], 0.80)
    p.put(on * sm(0.55, 0.05, swell), 0x481a08, 0.85).put(on * sm(0.7, 1.0, swell), COPPER[2], 0.35)
    band = np.abs(v - PLAIT - 0.004)
    return p.put(band < 0.020, MUSTARD).put(np.abs(band - 0.018) < 0.004, MUSTARD_DARK).c


BV = np.concatenate([[0, 0.05], np.linspace(0.11, PLAIT - 0.02, 14), [PLAIT + 0.01, 0.955, 1.0]])
add('braid', braid, 8, BV, (120, 330), paint_braid, falling(1.50, 1.67), ao=0.5)

# Wisps that have worked loose: at both temples and one across her brow; they lie on the hair before they hang.
WISP = [(0.005, 0.010), (0.007, 0.014), (0.006, 0.012), (0.005, 0.008), (0.0006, 0.0006)]
on_hair = lambda x, y, z, more=0.002: scalp(np.array([[x, y, z]]) - MID, more)[0]
for name, path, k, seed in (
        ('wisp_R', [on_hair(-0.046, -0.050, 1.800), on_hair(-0.064, -0.066, 1.775), (-0.079, -0.054, 1.735), (-0.080, -0.047, 1.695), (-0.072, -0.058, 1.655)], 1.0, 1.0),
        ('wisp_L', [on_hair(0.046, -0.050, 1.800), on_hair(0.064, -0.066, 1.775), (0.079, -0.052, 1.738), (0.080, -0.046, 1.708), (0.074, -0.056, 1.680)], 0.85, 4.0),
        ('fringe', [on_hair(0.004, -0.040, 1.812), on_hair(-0.018, -0.080, 1.800), (-0.036, -0.092, 1.780), (-0.054, -0.083, 1.758), (-0.064, -0.074, 1.735)], 0.85, 7.0)):
    add(name, tube(path, [(a * k, b * k) for a, b in WISP], (0, -1, 0.1), ridges=0.10, n_ridges=3, seed=seed), 5, 5, (34, 90), paint_hair(14, seed), RIGID, ao=0.3)


def occluders(own=M._occluders):
    """What hangs on one side only casts no baked shade: mirrored pieces would show it on both."""
    every = M.pieces
    M.pieces = [p for p in every if not p.name.startswith(('tail', 'bracer'))]
    tree = own()
    M.pieces = every
    return tree


M._occluders = occluders
result = M.finish()
