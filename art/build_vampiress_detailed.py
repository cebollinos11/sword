"""
Generates the Vampiress Body: "The Bat Countess", a haughty duellist in a black
gown, with a wide collar of two bat wings and a Team-coloured wing of a cloak.

    python art/build_vampiress_detailed.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('vampiress_detailed')
add = M.add


def drape(p):
    """Gown, panel and cloak alike, so that none comes through another."""
    return bc.drape_weights(p)


# ---- colours (sRGB)
GOWN = 0x4a4052
GOWN_LIGHT = 0x6d6078
GOWN_DARK = 0x2a2530
HIDE = 0x403843
HIDE_DARK = 0x29232e
SILVER = 0xa9a49c
SILVER_LIGHT = 0xd9d5ca
STEEL = 0x8b8890
GARNET = 0x6d1a2a
GARNET_DARK = 0x3f1420
GARNET_LIGHT = 0xd2404e
SKIN = 0xdfd2c8
HAIRS = (0x332d3a, 0x1d1922, 0x6a6276)
SILVER_HAIR = (0xb9b6b8, 0x716d76, 0xf4f2ee)


def tarnished(p, P, N, mask=None):
    """Old silver: black in the hollows, worn bright on the crests."""
    return metal(p, P, N, 0.9, dents=0.6).put(sm(0.2, 1.0, noise(P, 40) + 0.4 * noise(P, 150)), 0x3c3738, 0.45)


def facets(p, x, z, size):
    """A cut garnet: bright and dark facets round a table."""
    a, r = np.arctan2(z, x), np.hypot(x, z) / size
    k = 0.5 + 0.5 * np.sin(np.floor(a / (PI / 4)) * 2.3 + 0.7)
    p.put(1.0, GARNET).put(k * (r > 0.55), 0x9c2536, 0.9).put((1 - k) * (r > 0.55), GARNET_DARK, 0.8)
    p.put((r < 0.55) & (x + z > 0), 0xa82b3c)
    return p.put(np.hypot(x + 0.28 * size, z - 0.34 * size) < 0.20 * size, 0xffd9d4, 0.95)


def bat(x, z):
    """A bat with spread wings, about -1..1 across and -0.45..0.4 high: a mask."""
    ax = np.abs(x)
    top = np.interp(ax, [0, 0.12, 0.36, 0.72, 1.0], [0.10, 0.12, 0.46, 0.34, -0.06])
    low = np.interp(ax, [0, 0.10, 0.34, 0.67, 1.0], [-0.40, -0.26, -0.34, -0.28, -0.06]) + 0.20 * np.abs(np.sin(ax * PI * 3)) * (ax > 0.02)
    wing = (ax < 1) & (z < top) & (z > low)
    body = (x / 0.12) ** 2 + ((z + 0.05) / 0.42) ** 2 < 1
    ears = (np.abs(ax - 0.07) < 0.06 * (0.58 - z) / 0.25) & (z > 0.2) & (z < 0.56)
    return wing | body | ears


# ================================================================ the gown's skirt
SKIRT = profile([  # z: half width, half depth, y of its middle
    (0.02, 0.345, 0.325, 0.060), (0.12, 0.292, 0.272, 0.042), (0.28, 0.236, 0.212, 0.024), (0.48, 0.200, 0.172, 0.014), (0.70, 0.184, 0.152, 0.010),
    (0.88, 0.174, 0.140, 0.008), (0.98, 0.160, 0.128, 0.006), (1.07, 0.133, 0.106, 0.003), (1.14, 0.112, 0.090, 0.0)])
SKIRT_Z = np.array([0.02, 0.10, 0.22, 0.38, 0.56, 0.76, 0.95, 1.10])
FOLDS = 9


def skirt_at(t, z, fine):
    rx, ry, y0 = SKIRT(z)
    bell = sm(0.85, 0.10, z)
    hidden = sm(-0.3, -0.9, np.cos(t))  # flatter under the cloak
    crest = np.cos(FOLDS * t + 0.6 * np.sin(z * 4) + 0.5 * np.sin(2 * t))
    d = bell * 0.026 * crest * (1 - 0.6 * hidden) - 0.058 * hidden * gauss(z - 0.72, 0.27)  # and drawn in there, clear of it in a crouch
    if fine:
        d = d + 0.010 * bell * noise2(np.sin(t) * 7 + 9, np.cos(t) * 7 + z * 2.0, 11) + 0.0035 * sm(1.0, 0.8, z) * noise2(t * 12, z * 3, 5)
        d = d + 0.006 * gauss(z - 1.03, 0.10) * np.cos(26 * t + 3 * np.sin(4 * t))
        d = d + 0.004 * noise2(t * 3 + z * 16, z * 9 - t * 2, 7) * sm(0.55, 0.9, z)
    zz = z + sm(0.3, 0.02, z) * (0.020 + 0.012 * crest)
    return ring(t, rx + d, ry + d, y0, zz)


def skirt(u, v, fine):
    return skirt_at(turn(u), 0.02 + v * 1.12, fine)


def paint_skirt(u, v, P, N):
    z, t = 0.02 + v * 1.12, turn(u)
    p = Paint(u.shape, GOWN)
    crest = np.cos(FOLDS * t + 0.6 * np.sin(z * 4) + 0.5 * np.sin(2 * t))
    # Watered silk: a dull shine on the crests, crossed by a moire.
    shine = sm(0.2, 1.0, crest) * sm(1.0, 0.5, z)
    p.put(shine, GOWN_LIGHT, 0.55)
    p.put(sm(0.0, -1.0, crest) * sm(1.0, 0.5, z), GOWN_DARK, 0.75)
    p.put(sm(0.25, 0.9, noise2(t * 5 + 2 * np.sin(z * 11), z * 55, 3)) * (0.35 + shine), 0x85778f, 0.28)
    band = (z > 0.075) & (z < 0.135)
    p.put(band, GOWN_DARK).put(band & vine(u * 40, (z - 0.075) / 0.06), SILVER, 0.75)
    p.put((np.abs(z - 0.072) < 0.004) | (np.abs(z - 0.138) < 0.004), SILVER, 0.6)
    cloth(p, P, 0.06)
    return dirt(p, P, 0.20, 0x5b4d45, 0.6).c


add('skirt', skirt, 32, SKIRT_Z / 1.12 - 0.02 / 1.12, (430, 330), paint_skirt, drape)

# ---------------------------------------------------------------- the front panel (Team colour), pointed like a wing


def panel_hem(a):
    return 0.075 + 0.13 * np.abs(a) + 0.115 * np.abs(np.sin(PI * a)) ** 0.75


def panel_at(a, v, fine):
    lo = panel_hem(a)
    z = lo + v * (1.115 - lo)
    t = a * (0.80 + 0.10 * sm(1.0, 0.2, z) - 0.10 * sm(0.85, 1.1, z))
    P = skirt_at(t, z, False)
    rib = np.exp(-np.abs(a) / 0.09) + 0.8 * np.exp(-(1 - np.abs(a)) / 0.08)
    bell = sm(1.0, 0.25, z)
    d = 0.015 + 0.016 * bell + 0.012 * bell * rib + 0.016 * gauss(z - 0.55, 0.28)
    d = d * (0.25 + 0.75 * sm(1.09, 0.99, z))
    if fine:
        d = d + 0.007 * bell * noise2(a * 5, z * 2.5, 41) + 0.003 * noise2(a * 14 + z * 4, z * 5, 43)
        d = d + 0.004 * gauss(z - 1.0, 0.12) * np.cos(a * 24)
    return P + xyz(np.sin(t), -np.cos(t), 0) * d[..., None], z


def paint_panel(u, v, P, N):
    a = u * 2 - 1
    lo = panel_hem(a)
    z = P[..., 2]
    w = SKIRT(z)[0] * 0.86
    p = Paint(u.shape, 0xd2d2d2)
    side = (1 - np.abs(a)) * w
    low = (z - lo) * 0.80
    off = np.minimum(side, low)
    band = (off > 0.010) & (off < 0.046)
    along = np.where(side < low, z / 0.075, P[..., 0] / 0.075 + 0.3)
    p.put(band, TEAM_DARK).put(band & vine(along, (off - 0.010) / 0.036), TEAM_LIGHT, 0.95)
    p.put((np.abs(off - 0.052) < 0.0025) | (off < 0.006), TEAM_DARK, 0.9)
    # Tone on tone: the veins of a wing, fanning from the middle.
    k = np.abs(a)
    vein = np.abs(((z * 5.0 + k * 2.4 + 0.3 * noise2(a * 5, z * 6, 5)) % 1) - 0.5) < 0.028
    p.put(vein * sm(0.03, 0.10, k) * (off > 0.056) * sm(0.66, 0.52, z), 0x8c8c8c, 0.6)
    p.put(sm(0.3, 1.0, noise(P, 13) + 0.4 * noise(P, 50)), 0x909090, 0.35)
    # Down the middle a wing bone, and her badge: a bat over a drop.
    p.put(gauss(a * w, 0.012) * (z < 0.62), TEAM_LIGHT, 0.7)
    x = P[..., 0]
    p.put(bat(x / 0.105, (z - 0.735) / 0.105) & (off > 0.055), 0x5c5c5c, 0.95)
    p.put(np.hypot(x, z - 0.655) < 0.012 - 0.35 * np.clip(z - 0.655, 0, 1), 0x5c5c5c, 0.95)
    p.put(sm(0.012, 0.0, np.abs(x) - 0.004) * sm(0.60, 0.80, z) * (z > 0.80), 0x8a8a8a, 0.6)
    cloth(p, P, 0.07)
    p.mul(1 - 0.22 * sm(0.4, 1.0, np.sin(np.abs(a) * PI)) * sm(0.9, 0.3, z))
    return dirt(p, P, 0.24, 0x6a6058, 0.5).c


add('panel', lambda u, v, f: panel_at(u * 2 - 1, v, f)[0], 12, [0, 0.12, 0.27, 0.45, 0.63, 0.80, 0.91, 1.0], (240, 350), paint_panel, drape,
    closed=False, team=True, axis=lambda P: np.array([0, 0.05, 0.6]))

# ================================================================ the bodice: black tooled leather ribbed with steel
BODICE = profile([
    (0.93, 0.203, 0.177, 0.006), (1.00, 0.183, 0.157, 0.004), (1.06, 0.151, 0.127, 0.002), (1.12, 0.124, 0.100, 0.001), (1.155, 0.119, 0.096, 0.0),
    (1.21, 0.127, 0.102, 0.0), (1.29, 0.149, 0.116, -0.001), (1.37, 0.165, 0.124, 0.000), (1.44, 0.167, 0.114, 0.003), (1.50, 0.147, 0.093, 0.008),
    (1.535, 0.092, 0.070, 0.010), (1.560, 0.052, 0.053, 0.007), (1.582, 0.043, 0.047, 0.006), (1.605, 0.046, 0.052, 0.007), (1.628, 0.050, 0.056, 0.008)])


def bodice_z(u, v):
    t = turn(u)
    lo = 1.045 - 0.105 * np.exp(-np.abs(t) / 0.32) - 0.005 * sm(0.6, 1.0, -np.cos(t)) - 0.018 * np.abs(np.cos(t * 2.5))
    return lo + v * (1.583 + 0.022 * sm(0.3, -0.6, np.cos(t)) - lo)


def ribs(t, z):
    """How near a steel rib (0..1): they spring from the busk and sweep up round the sides like the fingers of a wing."""
    k = (z - 1.16 - 0.16 * np.abs(t) ** 0.8) / 0.066
    return gauss(k - np.round(k), 0.13) * sm(0.10, 0.16, np.abs(t)) * sm(1.8, 1.4, np.abs(t)) * (np.abs(np.round(k) - 0.5) < 3)


def bodice(u, v, fine):
    t, z = turn(u), bodice_z(u, v)
    rx, ry, y0 = BODICE(z)
    front = sm(0.0, 0.7, np.cos(t))
    d = 0.020 * front * gauss(np.abs(t) - 0.62, 0.42) * gauss(z - 1.385, 0.060)
    d = d + 0.010 * gauss(t, 0.10) * sm(1.46, 1.38, z) * sm(1.60, 1.40, z)
    if fine:
        d = d + 0.007 * ribs(t, z)
        d = d + 0.005 * sm(0.115, 0.095, np.abs(t)) * sm(1.45, 1.44, z)
        d = d + 0.0025 * noise2(t * 6, z * 30, 3) * gauss(z - 1.13, 0.06)
        d = d - 0.003 * gauss(np.abs(np.cos(t * 0.5)) - 0.35, 0.03)
        d = d + 0.003 * np.cos(z * 300) * sm(1.56, 1.575, z) * sm(1.625, 1.615, z)
    d = d - 0.014 * sm(-0.4, -0.9, np.cos(t)) * sm(1.10, 1.02, z)  # clear of the cloak behind
    return ring(t, rx + d, ry + d, y0, z)


def paint_bodice(u, v, P, N):
    t, z = turn(u), bodice_z(u, v)
    p = Paint(u.shape, HIDE)
    p.put(sm(0.15, 0.9, N[..., 2] + 0.4 * gauss(np.abs(t) - 0.62, 0.3)), 0x6b6070, 0.55)  # the shine of polished hide
    # Tooling between the ribs: scrolls pressed into the hide.
    tool = vine(np.abs(t) * 5, ((z - 1.16 - 0.16 * np.abs(t) ** 0.8) / 0.066 + 0.0) % 1.0) & (np.abs(t) < 1.7) & (z > 1.08) & (z < 1.45)
    p.put(tool, 0x776b7c, 0.55)
    leather(p, P, 0.7)
    s = Paint(u.shape, STEEL)
    tarnished(s, P, N)
    r = np.maximum(sm(0.25, 0.5, ribs(t, z)), sm(0.115, 0.105, np.abs(t)) * (z < 1.45))
    p.put(gauss(r - 0.35, 0.25), HIDE_DARK, 0.8).put(r > 0.5, s.c)
    p.put((np.abs(np.abs(t) - 0.115) < 0.012) & (z < 1.45), 0x1f1a22, 0.9)
    knob = (np.hypot(t * 0.12, ((z / 0.035) % 1 - 0.5) * 0.035) < 0.0065) & (z < 1.43)
    p.put(knob, SILVER_LIGHT)
    # Silver piping round the lower edge, laced up the back, a lace band at the throat.
    e = v * (1.628 - 1.0)
    p.put(e < 0.012, SILVER).put((e > 0.012) & (e < 0.030), HIDE_DARK).put((e > 0.012) & (e < 0.030) & vine(u * 26, (e - 0.012) / 0.018), SILVER, 0.7)
    back = np.abs(np.abs(t) - PI)
    p.put((np.abs(((z / 0.035) % 1) - 0.5 - np.sign(t) * (back - 0.1) * 3) < 0.12) & (back < 0.2) & (z < 1.45), GARNET, 0.8)
    w = (z - 1.482) / 0.055  # a yoke of black lace, worked with a vine, and a scalloped edge under it
    p.put((z > 1.462 + 0.012 * np.abs(np.sin(t * 9))) & (z < 1.555), GOWN_DARK, 0.85)
    p.put((w > 0) & (w < 1) & vine(t * 2.0, w), 0x8f8796, 0.85)
    p.put(np.abs(z - 1.462 - 0.012 * np.abs(np.sin(t * 9))) < 0.003, SILVER, 0.7)
    p.put(z > 1.549, GOWN_DARK).put((z > 1.553) & (z < 1.578) & knot(u * 15, (z - 1.553) / 0.025), SILVER, 0.75).put(v > 0.985, SILVER)
    return p.c


BV = [0, 0.08, 0.17, 0.27, 0.37, 0.48, 0.58, 0.68, 0.78, 0.87, 0.93, 1.0]
add('bodice', bodice, 24, BV, (440, 260), paint_bodice, lambda p: drape(p) if p.z < 1.10 else bc.trunk_weights(p, neck=(1.57, 1.65)))

# The brooch at her breast: a great garnet between two silver wings.
BROOCH = (0.0, -0.125, 1.462)


def brooch(u, v, fine):
    a = turn(u)
    x, z = np.cos(a), np.sin(a)
    k = np.interp(v, [0, 0.35, 0.55, 0.62, 1.0], [1.0, 1.0, 0.72, 0.66, 0.0])
    h = np.interp(v, [0, 0.35, 0.55, 0.62, 1.0], [0.012, -0.010, -0.014, -0.010, -0.026])
    k = k * (1 + 0.10 * np.abs(np.cos(3 * a)) * (v < 0.5))
    return xyz(0.037 * k * x, BROOCH[1] + h + 0.45 * 0.045 * k * z * -1, BROOCH[2] + 0.044 * k * z)


def paint_brooch(u, v, P, N):
    p = Paint(u.shape, SILVER)
    tarnished(p, P, N).put((v < 0.45) & (np.abs((u * 18) % 1 - 0.5) < 0.18), SILVER_LIGHT, 0.8)
    p.put(np.abs(v - 0.58) < 0.03, 0x2a2024)
    g = facets(Paint(u.shape, GARNET), P[..., 0], P[..., 2] - BROOCH[2], 0.026)
    return p.put(v > 0.61, g.c).c


add('brooch', brooch, 12, [0, 0.35, 0.55, 0.63, 0.82, 1.0], (80, 70), paint_brooch, bc.rigid('spine'), axis=lambda P: np.array([0, 0.1, 1.46]))
paint_silver = lambda u, v, P, N: tarnished(Paint(u.shape, SILVER), P, N).c
add('brooch_wing', patch([[(0.026, -0.128, 1.485), (0.070, -0.118, 1.512), (0.118, -0.088, 1.532)],
                          [(0.028, -0.144, 1.468), (0.070, -0.140, 1.478), (0.104, -0.114, 1.500)],
                          [(0.026, -0.146, 1.440), (0.052, -0.147, 1.456), (0.074, -0.140, 1.448)]]), 5, 2, (70, 40), paint_silver, bc.rigid('spine'),
    closed=False, mirror=True, axis=lambda P: np.array([0, 0.2, 1.40]))

# ================================================================ the cloak (Team colour): one great folded wing
CLOAK = profile([  # z: half width, y in the middle of the back, how far its edges come forward
    (0.01, 0.560, 0.490, 0.300), (0.10, 0.480, 0.430, 0.250), (0.25, 0.400, 0.375, 0.215), (0.50, 0.322, 0.318, 0.175), (0.80, 0.232, 0.250, 0.115), (0.98, 0.176, 0.212, 0.080),
    (1.10, 0.146, 0.184, 0.056), (1.22, 0.144, 0.160, 0.046), (1.36, 0.164, 0.146, 0.042), (1.49, 0.172, 0.124, 0.040), (1.55, 0.135, 0.098, 0.030)])
BAYS = 4


def cloak_hem(a):
    b = (a + 1) / 2 * BAYS
    arch = np.abs(np.sin(PI * b)) ** 0.7
    return 0.012 + arch * (0.15 + 0.10 * np.abs(a)) + 0.07 * np.abs(a) ** 3


def cloak(u, v, fine):
    a = u * 2 - 1
    lo = cloak_hem(a)
    z = lo + v * (1.515 - lo)
    w, y, wrap = CLOAK(z)
    b = (a + 1) / 2 * BAYS
    sag = np.abs(np.sin(PI * b))
    skirted = sm(1.50, 0.3, z)
    d = 0.052 * skirted * (0.45 - sag) + 0.012 * (0.5 - sag)
    if fine:
        bone = np.exp(-np.abs(b - np.round(b)) / 0.05)
        d = d + 0.008 * bone + 0.006 * gauss(z - 0.93, 0.02) * bone
        d = d + 0.008 * skirted * noise2(a * 8, z * 1.8, 21) + 0.003 * noise2(a * 24 + z * 3, z * 6, 23)
        d = d + 0.004 * np.cos(np.abs(b - np.round(b)) * 30 + z * 16) * sag * skirted  # skin drawn tight between the bones
    return xyz(a * w, y - wrap * np.abs(a) ** 2.0 + d, z)


def paint_cloak(u, v, P, N):
    a = u * 2 - 1
    z = P[..., 2]
    b = (a + 1) / 2 * BAYS
    sag = np.abs(np.sin(PI * b))
    w = CLOAK(z)[0]
    p = Paint(u.shape, 0xd6d6d6)
    p.mul(1 - 0.30 * sag * sm(1.45, 0.5, z))
    # Veins branching off the bones.
    k = np.abs(b - np.round(b))
    vein = np.abs(((z * 5.5 + k * 3.2 + 0.25 * noise2(b * 5, z * 6, 5)) % 1) - 0.5) < 0.030
    p.put(vein * sm(0.52, 0.10, k) * sm(0.02, 0.06, k), 0x858585, 0.55)
    off = np.minimum((1 - np.abs(a)) * w, (z - cloak_hem(a)) * 0.62)
    band = (off > 0.010) & (off < 0.052)
    side = (1 - np.abs(a)) * w < (z - cloak_hem(a)) * 0.62
    p.put(band, TEAM_DARK).put(band & vine(np.where(side, z / 0.085, b * w * 5.5), (off - 0.010) / 0.042), TEAM_LIGHT, 0.95)
    p.put((off < 0.005) | (np.abs(off - 0.059) < 0.0028), TEAM_DARK, 0.9)
    bone = gauss(k * w / BAYS * 2, 0.008) * (np.abs(a) < 0.9)
    p.put(gauss(k * w / BAYS * 2 - 0.013, 0.006) * (np.abs(a) < 0.9), 0x707070, 0.7).put(bone, TEAM_LIGHT, 0.85)
    p.put(bone * gauss((z / 0.31) % 1 - 0.5, 0.05), 0x707070, 0.8)
    cloth(p, P, 0.07)
    return dirt(p, P, 0.26, 0x6a6058, 0.55).c


def cloak_weights(p):
    return drape(p) if p.z < 1.3 else bc.trunk_weights(p, neck=(1.8, 1.9))


add('cloak', cloak, 24, [0, 0.06, 0.16, 0.30, 0.48, 0.66, 0.83, 1.0], (440, 450), paint_cloak, cloak_weights,
    closed=False, team=True, axis=lambda P: np.array([0, 0, 0.8]))

# ================================================================ the collar: two open bat wings
HALF = [  # the bones from the middle of the back round to the front (left side): from root to tip. Wide, not tall: nothing over z 1.84
    [(0.000, 0.148, 1.470), (0.000, 0.158, 1.530), (0.000, 0.174, 1.585), (0.000, 0.190, 1.630)],
    [(0.060, 0.145, 1.472), (0.098, 0.172, 1.560), (0.130, 0.200, 1.640), (0.156, 0.226, 1.706)],
    [(0.115, 0.122, 1.480), (0.190, 0.165, 1.590), (0.252, 0.198, 1.685), (0.302, 0.214, 1.768)],
    [(0.158, 0.070, 1.500), (0.252, 0.095, 1.612), (0.336, 0.108, 1.712), (0.412, 0.100, 1.797)],
    [(0.135, -0.048, 1.530), (0.230, -0.045, 1.566), (0.322, -0.036, 1.606), (0.416, -0.042, 1.656)]]
ROWS = [[(-x, y, z) for x, y, z in b] for b in reversed(HALF[1:])] + HALF
WING = patch([[b[i] for b in ROWS] for i in range(4)])


def collar(inner):
    def fn(u, v, fine):
        b = u * 8
        s = np.abs(np.sin(PI * b))
        L = 1 - 0.27 * s ** 0.8
        P = WING(u, v * L, fine)
        c = np.array([0, 0.0, 1.70])
        out = (P - c) * np.array([1, 1, 0.25])
        out = out / np.linalg.norm(out, axis=-1, keepdims=True)
        d = 0.016 * s * np.sin(PI * np.clip(v, 0, 1)) ** 0.7  # the skin bellies out between the bones
        d = d - 0.006 * inner * np.clip(1.02 - v, 0, 1) ** 0.3
        if fine:
            d = d + 0.0035 * np.cos(np.abs(b - np.round(b)) * 34 + v * 10) * s + 0.002 * noise(P, 40)
        return P + out * d[..., None]
    return fn


def collar_masks(u, v):
    b = u * 8
    k = np.abs(b - np.round(b))
    vein = np.abs(((v * 4.5 - k * 2.6 + 0.3 * noise2(b * 4, v * 6, 8)) % 1) - 0.5) < 0.045 * (1 - k)
    fork = np.abs(((v * 2.0 + k * 5.0 + 0.4 * noise2(b * 7, v * 9, 18)) % 1) - 0.5) < 0.035
    return k, vein, fork


def paint_collar_out(u, v, P, N):
    k, vein, fork = collar_masks(u, v)
    p = Paint(u.shape, 0x43394a)
    p.put(sm(0.5, 0.0, k), 0x5e5268, 0.5).put(vein | fork, 0x776a80, 0.45)
    leather(p, P, 0.6)
    p.put(v < 0.05, SILVER).put((v > 0.05) & (v < 0.13), HIDE_DARK).put((v > 0.05) & (v < 0.13) & knot(u * 34, (v - 0.05) / 0.08), SILVER, 0.75)
    band = (v > 0.86) & (v < 0.965)
    p.put(band, HIDE_DARK).put(band & vine(u * 42, (v - 0.86) / 0.105), SILVER, 0.75)
    return p.put(v > 0.975, SILVER, 0.8).c


def paint_collar_in(u, v, P, N):
    k, vein, fork = collar_masks(u, v)
    p = Paint(u.shape, 0x4c1a2c)
    p.put(sm(0.7, 0.0, v), 0x2c131f, 0.8).put(sm(0.12, 0.5, k) * sm(0.35, 0.9, v), 0x6a2438, 0.55)
    p.put(vein, 0x22101a, 0.8).put(fork, 0x35131f, 0.6)
    p.mul(1 + 0.10 * noise(P, 50) + 0.05 * noise(P, 200))
    return p.put(v > 0.965, SILVER, 0.75).c


CU = np.concatenate([np.array([0, 0.2, 0.5, 0.8]) / 8 + i / 8 for i in range(8)] + [[1.0]])
CV = [0, 0.3, 0.6, 0.82, 1.0]
SPINE = bc.rigid('spine')
add('collar', collar(0), CU, CV, (430, 130), paint_collar_out, SPINE, closed=False, axis=lambda P: P * np.array([0.2, 0.2, 0]) + np.array([0, 0.02, 1.95]))
add('lining', collar(1), CU, CV, (430, 130), paint_collar_in, SPINE, closed=False, axis=lambda P: P * np.array([3.0, 3.0, 0]) + np.array([0, 0, 1.2]), ao=0.7)


def paint_bone(u, v, P, N):
    p = tarnished(Paint(u.shape, 0x6f6a72), P, N)
    return p.put(sm(0.80, 1.0, v), 0xd8d2c4, 0.8).c


for i, (r, over) in enumerate([(0.0085, 1.06), (0.0100, 1.12), (0.0115, 1.10), (0.0165, 1.13), (0.0135, 1.14)]):
    vv = np.array([0.02, 0.3, 0.62, 0.93, over])
    pts = WING(np.full(5, 0.5 + i / 8), vv, False)
    pts = pts - np.array([0.0, 0.002, 0])
    pts[-1] = pts[-1] + (np.array([0.012, 0, 0.0]) if i else 0)
    add(f'bone{i}', tube(pts, [(r * 1.2, r * 1.2), (r, r), (r * 1.15, r * 1.15), (r * 0.9, r * 0.9), (0.0008, 0.0008)], (0, -1, 0.2)), 5, 4, (22, 90),
        paint_bone, SPINE, mirror=i > 0)
# The wing's thumb: a hooked claw on the great bone.
hook = WING(np.array([0.5 + 3 / 8]), np.array([0.78]), False)[0]
add('thumb_claw', tube([hook, hook + [0.030, -0.016, -0.004], hook + [0.062, -0.028, 0.012], hook + [0.076, -0.028, 0.046]], [(0.014, 0.014), (0.014, 0.014), (0.010, 0.010), (0.0008, 0.0008)], (0, -1, 0)),
    5, 4, (24, 40), lambda u, v, P, N: metal(Paint(u.shape, 0xcfc8b8), P, N, 0.6).c, SPINE, mirror=True)

# ================================================================ sleeves: a slashed puff, a fitted arm, a bat-wing flare
SLEEVE = profile([  # x: half depth, half height, z of its middle
    (0.115, 0.050, 0.054, 1.500), (0.17, 0.070, 0.068, 1.508), (0.235, 0.078, 0.072, 1.514), (0.30, 0.068, 0.064, 1.518), (0.345, 0.047, 0.046, 1.520),
    (0.42, 0.049, 0.049, 1.520), (0.50, 0.047, 0.047, 1.520), (0.54, 0.044, 0.044, 1.520)])


def sleeve(u, v, fine):
    x = 0.115 + v * 0.425
    hy, hz, cz = SLEEVE(x)
    a = u * 2 * PI
    puff = sm(0.34, 0.27, x)
    d = 0.006 * puff * np.cos(6 * a)
    if fine:
        d = d + 0.004 * puff * noise2(a * 5, x * 12, 3) + 0.004 * (1 - puff) * noise2(np.cos(a) * 3 + x * 40, np.sin(a) * 3 + 9, 6)
        d = d + 0.004 * gauss(x - 0.345, 0.008)
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    x, a = P[..., 0], u * 2 * PI
    p = Paint(u.shape, GOWN)
    puff = sm(0.33, 0.28, x)
    p.put(sm(0.2, 1.0, np.cos(6 * a)) * puff, GOWN_LIGHT, 0.7)
    slash = (np.cos(6 * a) < -0.62 + 6 * np.abs(x - 0.235) ** 1.2) & (x < 0.32)
    p.put(slash, GARNET).put(slash & (np.cos(6 * a) < -0.93), 0x93303f, 0.7)
    p.put(np.abs(np.cos(6 * a) - (-0.62 + 6 * np.abs(x - 0.235) ** 1.2)) < 0.10 * (x < 0.32), SILVER, 0.6)
    p.put(sm(0.0, 1.0, np.sin(a)) * (1 - puff), GOWN_LIGHT, 0.45)
    p.put(np.abs(x - 0.345) < 0.010, SILVER, 0.85)
    return cloth(p, P, 0.07).c


add('sleeve', sleeve, 12, (np.array([0.115, 0.17, 0.235, 0.30, 0.345, 0.44, 0.54]) - 0.115) / 0.425, (170, 190), paint_sleeve, arm_weights, mirror=True)

FLARE = profile([  # s along it: half depth, top, bottom from the arm's middle
    (0.0, 0.050, 0.050, -0.050), (0.25, 0.056, 0.052, -0.066), (0.6, 0.072, 0.058, -0.125), (1.0, 0.090, 0.066, -0.215)])


def flare(u, v, fine):
    out = v < 0.72
    s = np.where(out, v / 0.72, 1 - (v - 0.72) / 0.28 * 0.75)
    a = u * 2 * PI
    c, sn = np.cos(a), np.sin(a)
    point = 1 - np.abs(np.sin(2.5 * (a + PI / 2))) ** 0.75
    length = 0.125 + 0.075 * point
    hy, top, bot = FLARE(s)
    inset = np.where(out, 0.0, 0.008 * sm(0.72, 0.80, v))
    d = 0.010 * s * (point - 0.5)
    if fine:
        d = d + 0.004 * noise2(a * 3, s * 4, 9) + 0.003 * noise(xyz(s, c, sn), 7) * s
    hy = hy * (1 - 0.45 * sm(0, -1, sn) * s)
    return xyz(0.470 + s * length + 0.02 * s * sn, (hy - inset + d) * c, 1.52 + (top + bot) / 2 + ((top - bot) / 2 - inset + d) * sn)


def paint_flare(u, v, P, N):
    a, s = u * 2 * PI, np.clip(v / 0.72, 0, 1)
    point = 1 - np.abs(np.sin(2.5 * (a + PI / 2))) ** 0.75
    p = Paint(u.shape, GOWN)
    p.put(point, GOWN_LIGHT, 0.7).put(1 - point, GOWN_DARK, 0.4 * 1.0)
    band = (s > 0.72) & (s < 0.93)
    p.put(band, GOWN_DARK).put(band & vine(u * 18, (s - 0.72) / 0.21), SILVER, 0.7)
    cloth(p, P, 0.06)
    p.put(np.abs(v - 0.71) < 0.018, SILVER, 0.8)
    return p.put(v > 0.735, GARNET).put((v > 0.735) * sm(0.78, 1.0, v), GARNET_DARK, 0.8).c


add('flare', flare, 15, [0, 0.36, 0.72, 1.0], (190, 130), paint_flare, bc.rigid('forearm_L'), mirror=True)


def paint_vambrace(u, v, P, N):
    x = P[..., 0]
    p = leather(Paint(u.shape, HIDE), P)
    p.put(N[..., 2] > 0.5, 0x665b6b, 0.4)
    plate = tarnished(Paint(u.shape, STEEL), P, N)
    edge = 0.655 + 0.045 * np.abs(np.sin(u * 2 * PI * 1.0))
    p.put(x > edge, plate.c).put(np.abs(x - edge) < 0.004, 0x1f1a22, 0.9)
    p.put((np.abs((x / 0.028) % 1 - 0.5) < 0.05) & (x > edge), 0x2a262c, 0.8)
    return p.c


add('vambrace', tube([(0.50, 0, 1.52), (0.62, 0, 1.52), (0.70, 0, 1.522), (0.745, 0, 1.524), (0.790, 0, 1.527)],
                     [(0.040, 0.040), (0.037, 0.036), (0.034, 0.032), (0.036, 0.034), (0.046, 0.038)], (0, 0, 1)), 9, 4, (90, 100), paint_vambrace, wrist_weights, mirror=True)

# ---------------------------------------------------------------- hands in clawed steel


def paint_gauntlet(u, v, P, N):
    p = tarnished(Paint(u.shape, 0x9a969c), P, N)
    joint = np.abs((v * 4) % 1 - 0.5) < 0.09
    p.put(joint, 0x26212a, 0.85)
    return p.put(v > 0.86, SILVER_LIGHT, 0.6).c


M.hands(paint_gauntlet, size=1.10, segs=4)
for i, y in enumerate((-0.032, -0.011, 0.011, 0.031)):
    add(f'talon{i}', tube([(0.838, y, 1.553), (0.853, y * 1.1, 1.562), (0.872, y * 1.25, 1.556)], [(0.0085, 0.0085), (0.006, 0.006), (0.0006, 0.0006)], (0, 1, 0)), 4, 2, (14, 22),
        lambda u, v, P, N: metal(Paint(u.shape, SILVER), P, N).c, bc.rigid('hand_L'), mirror=True)

# ---------------------------------------------------------------- the pauldron on her left: a wing folded over the shoulder


def pauldron(x0, x1, r0, r1, tilt):
    def fn(u, v, fine):
        b = u * 4
        s = np.abs(np.sin(PI * b))
        k = v * (1 - 0.26 * s ** 0.8)
        a = (u - 0.5) * math.radians(215)
        x = x0 + (x1 - x0) * k + 0.030 * np.cos(a) * k
        r = r0 + (r1 - r0) * k ** 1.3 + 0.012 * (1 - s) * v
        r = r - 0.030 * sm(0.25, 0.0, v)
        if fine:
            r = r + 0.005 * np.exp(-np.abs(b - np.round(b)) / 0.06) + 0.002 * noise2(b * 3, v * 5, 4)
        return xyz(x, r * np.sin(a) * 0.98, 1.512 + r * np.cos(a) + tilt * k * np.cos(a))
    return fn


def paint_pauldron(u, v, P, N):
    b = u * 4
    k = np.abs(b - np.round(b))
    p = Paint(u.shape, 0x77737c)
    metal(p, P, N, 1.0, rust=0.12)
    p.put(sm(0.3, 0.5, k) * sm(0.2, 0.9, v), 0x3a353f, 0.45)
    p.put(np.abs(((v * 3.5 - k * 2) % 1) - 0.5) < 0.05, 0x332e38, 0.55)
    p.put(sm(0.07, 0.04, k), SILVER_LIGHT, 0.75).put(np.abs(k - 0.085) < 0.018, 0x26212a, 0.7)
    band = (v > 0.86) & (v < 0.965)
    return p.put(v > 0.955, SILVER_LIGHT, 0.8).put(np.abs(v - 0.90) < 0.02, 0x26212a, 0.7).c


def pauldron_weights(p):
    return {'upperArm_L': 0.85, 'spine': 0.15}


PU = np.concatenate([np.array([0, 0.25, 0.5, 0.75]) / 4 + i / 4 for i in range(4)] + [[1.0]])
add('pauldron_low', pauldron(0.150, 0.395, 0.088, 0.112, 0.00), PU, [0, 0.3, 0.65, 1.0], (170, 100), paint_pauldron, pauldron_weights, closed=False, axis=lambda P: P * np.array([1, 0, 0]) + np.array([0, 0, 1.45]))
add('pauldron_top', pauldron(0.125, 0.285, 0.102, 0.132, 0.020), PU, [0, 0.3, 0.65, 1.0], (170, 100), paint_pauldron, pauldron_weights, closed=False, axis=lambda P: P * np.array([1, 0, 0]) + np.array([0, 0, 1.45]))
add('pauldron_claw', tube([(0.205, 0.0, 1.615), (0.262, 0.0, 1.655), (0.318, 0.0, 1.668), (0.362, 0.0, 1.640)], [(0.020, 0.016), (0.016, 0.014), (0.010, 0.009), (0.0008, 0.0008)], (0, 1, 0)),
    6, 5, (30, 60), lambda u, v, P, N: metal(Paint(u.shape, 0xcfc8b8), P, N, 0.7).put(v < 0.2, 0x37323a, 0.8).c, pauldron_weights)

# ================================================================ boots


def paint_boot(u, v, P, N):
    p = leather(Paint(u.shape, 0x3a323d), P)
    p.put(N[..., 2] > 0.4, 0x5d5163, 0.5).put(P[..., 2] < 0.016, 0x17131a)
    p.put(P[..., 1] < -0.175, tarnished(Paint(u.shape, STEEL), P, N).c)
    return dirt(p, P, 0.10).c


M.feet(paint_boot, width=0.86, length=1.08, height=0.95, curl=0.02, size=(80, 80))
add('shaft', tube([(0.1, 0.006, 0.055), (0.1, 0.006, 0.14), (0.1, 0.010, 0.30)], [(0.038, 0.046), (0.038, 0.046), (0.050, 0.056)], (0, 1, 0)), 8, 2, (60, 60), paint_boot, bc.leg_weights, mirror=True)

# ================================================================ the head
HEAD_ROWS = [
    (1.54, 0.034, 0.036, 0.046), (1.590, 0.033, 0.036, 0.046), (1.606, 0.033, 0.046, 0.050), (1.614, 0.025, 0.072, 0.053), (1.622, 0.028, 0.082, 0.058), (1.638, 0.042, 0.0845, 0.070),
    (1.658, 0.0545, 0.085, 0.082), (1.685, 0.0655, 0.086, 0.092), (1.710, 0.0710, 0.087, 0.099), (1.740, 0.0725, 0.089, 0.102), (1.775, 0.068, 0.082, 0.096), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0330, 1.7050)
EYE_SIZE = (0.0185, 0.0118)
TILT, OPEN = 0.17, 0.34
MOUTH = 1.6480


def relief(ax, z, front, fine):
    k = np.clip((1.720 - z) / (1.720 - 1.6765), 0, 1)
    # A small fine nose, its tip a little up; high soft cheekbones, a smooth brow, full lips, a small pointed chin.
    d = (0.0215 * np.where(z > 1.6765, k ** 1.15, sm(1.6670, 1.6765, z)) + 0.0020 * gauss(z - 1.6785, 0.005)) * gauss(ax, 0.0058 + 0.0026 * k)
    d = d + 0.0032 * gauss(ax - 0.0082, 0.0036) * gauss(z - 1.6735, 0.004)
    d = d - 0.0085 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7060, 0.0135)
    d = d + 0.0012 * gauss(z - 1.7340, 0.0100) * sm(0.066, 0.03, ax)
    d = d + 0.0070 * gauss(ax - 0.0470, 0.0130) * gauss(z - 1.6860, 0.0100)
    d = d - 0.0030 * gauss(ax - 0.0390, 0.0120) * gauss(z - 1.6600, 0.0120)
    d = d + 0.0062 * gauss(ax, 0.0150) * gauss(z - MOUTH - 0.0040, 0.0040) + 0.0078 * gauss(ax, 0.0145) * gauss(z - MOUTH + 0.0052, 0.0046)
    d = d - 0.0038 * gauss(ax, 0.012) * gauss(z - 1.6365, 0.0035) + 0.0050 * gauss(ax, 0.0110) * gauss(z - 1.6225, 0.0065)
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0180) ** 2 + ((z - EYE[1]) / 0.0112) ** 2)
        d = d + 0.0050 * sm(1.05, 0.2, e) - 0.0016 * gauss(e - 1.18, 0.12)
        d = d - 0.0030 * gauss(z - MOUTH, 0.0011) * sm(0.021, 0.016, ax)
        d = d - 0.0011 * gauss(ax, 0.0020) * gauss(z - 1.6600, 0.0035)
    return d


HEAD_ZS = np.array([1.56, 1.592, 1.606, 1.6135, 1.622, 1.631, 1.6365, 1.6425, 1.6480, 1.652, 1.659, 1.6665, 1.673, 1.679, 1.692, 1.706, 1.719, 1.735, 1.785])


def paint_head(u, v, P, N):
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = Paint(u.shape, SKIN)
    skin(p, P, 0.4, 0xb08fa0)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.044, 1.664, 0.012, 0.011, 0xa5808f, 0.45)  # under the cheekbones
    shade(0.046, 1.688, 0.011, 0.007, 0xf8efe8, 0.5)
    shade(0.0, 1.698, 0.0028, 0.014, 0xf8efe8, 0.5)
    shade(0.0, 1.6350, 0.011, 0.003, 0xa5889a, 0.5)
    p.put(sm(1.616, 1.600, z), 0x9a8593, 0.65)
    p.put(front & (np.hypot(x - 0.0052, (z - 1.6690) * 1.6) < 0.0020), 0x5b3542, 0.8)
    # Garnet-grey shadow over the whole lid, drawn out to the temples.
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    shade(0.036, 1.7150, 0.019, 0.0080, 0x6b3d4c, 0.80)
    shade(0.054, 1.7180, 0.009, 0.0060, 0x6b3d4c, 0.65)
    shade(0.034, 1.6945, 0.014, 0.0035, 0x8a6070, 0.40)
    p.put(front & (ez > 0) & (ez < 1.12 * lid) & (np.abs(ex) < 1.08), 0x7a4653, 0.75)  # the heavy lid itself
    p.put(front * gauss(ez - 0.80 * lid, 0.13) * (np.abs(ex) < 0.8), 0xb88790, 0.45)
    p.put(front * gauss(ez - 1.16 * lid - 0.03, 0.07) * (np.abs(ex) < 1.0), 0x3a1f2b, 0.8)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0xe0222c, rim=0x4a0810, white=0xeee3dc, lid=0x1b0e16, pupil='slit', tilt=TILT, open_=OPEN)
    ir = np.hypot(x - EYE[0], z - EYE[1])
    p.put(front * gauss(ir, 0.0045) * (ez < 0.18), 0xff5a3c, 0.35)
    # Liner along the upper lashes, thickening outward into a wing, and the lashes on it.
    edge = np.where(ex < 0.80, OPEN * lid, OPEN * (1 - 0.85 * 0.64) + 0.95 * (ex - 0.80))
    thick = np.interp(ex, [-1.10, -0.6, 0.3, 0.95, 1.55], [0.05, 0.16, 0.30, 0.40, 0.0])
    p.put(front & (ex > -1.10) & (ex < 1.55) & (ez > edge - 0.08) & (ez < edge + thick), 0x170c13, 0.97)
    comb = np.abs(((ex * 5.5 - (ez - edge) * 1.3) % 1) - 0.5) * 2
    reach = np.interp(ex, [-0.4, 0.4, 1.0, 1.35], [0.0, 0.42, 0.62, 0.0])
    p.put(front & (ex > -0.4) & (ex < 1.35) & (ez > edge) & (ez < edge + thick + reach * (1 - comb)), 0x170c13, 0.9)
    # Thin, high brows; her left one lifted in amusement.
    lift = np.where(X > 0, 0.0035, 0.0) * sm(0.018, 0.045, x)
    bz = np.interp(x, [0.012, 0.022, 0.034, 0.046, 0.056, 0.068], [1.7330, 1.7375, 1.7422, 1.7450, 1.7425, 1.7340]) + lift
    bw = np.interp(x, [0.0115, 0.015, 0.030, 0.046, 0.068], [0.0, 0.0017, 0.0018, 0.0014, 0.0])
    p.put(front & (np.abs(z - bz) < bw), 0x241a26, 0.95)
    # Full garnet lips, closed, up at her left corner.
    m = MOUTH + 0.16 * np.clip(X - 0.005, 0, 1) + 0.0007 * np.cos(X * 420) * (x < 0.015)
    half = 0.0190
    up = 0.0076 * np.clip(1 - (x / half) ** 1.6, 0, 1) * (1 - 0.24 * gauss(x, 0.0032))
    lo = 0.0100 * np.clip(1 - (x / (half * 0.97)) ** 2.8, 0, 1)
    lips = front & (z < m + up) & (z > m - lo) & (x < half)
    p.put(lips, 0x8a2440).put(lips * sm(m, m + 0.004, z), 0x651428, 0.8).put(lips * gauss(z - m + 0.0048, 0.0018) * gauss(x, 0.0085), 0xd77d90, 0.75)
    p.put(front & (np.abs(z - m) < 0.0009) & (x < 0.0205), 0x1d050c, 0.95)
    return p.c


add('head', skull(HEAD_ROWS, relief), 24, (HEAD_ZS - 1.56) / 0.225, (400, 270), paint_head, bc.rigid('head'), ao=0.30)
add('fang', tube([(0.0074, -0.0900, 1.6490), (0.0074, -0.0930, 1.6470), (0.0073, -0.0940, 1.6425)], [(0.0013, 0.0013), (0.0013, 0.0013), (0.0003, 0.0003)], (0, -1, 0)), 4, 2, (8, 12),
    lambda u, v, P, N: Paint(u.shape, 0xf6efe2).c, bc.rigid('head'), mirror=True, ao=0.0)

# ---------------------------------------------------------------- long pointed ears with garnet drops
EAR = [[(0.066, -0.014, 1.675), (0.072, 0.000, 1.673), (0.072, 0.014, 1.680)],
       [(0.069, -0.018, 1.700), (0.090, -0.002, 1.695), (0.086, 0.026, 1.702)],
       [(0.072, -0.012, 1.727), (0.106, 0.004, 1.722), (0.100, 0.034, 1.726)],
       [(0.100, 0.006, 1.756), (0.130, 0.018, 1.752), (0.124, 0.038, 1.754)],
       [(0.152, 0.046, 1.780), (0.1525, 0.047, 1.780), (0.153, 0.048, 1.780)]]


def paint_ear(u, v, P, N):
    p = skin(Paint(u.shape, SKIN), P, 0.6, 0x9a7f95)
    p.put(gauss(u - 0.45, 0.22) * sm(0.98, 0.7, v) * sm(0.0, 0.2, v), 0x9a6478, 0.7)
    return p.put(gauss(u - 0.92, 0.10), 0xf5ebe2, 0.5).c


add('ear', patch(EAR), 4, 5, (60, 70), paint_ear, bc.rigid('head'), closed=False, mirror=True, axis=lambda P: P + np.array([-0.5, 0.5, 0]), ao=0.4)
add('earring', tube([(0.079, 0.002, 1.679), (0.081, 0.002, 1.662), (0.082, 0.002, 1.645), (0.082, 0.002, 1.622)], [(0.0015, 0.0015), (0.0035, 0.0035), (0.0085, 0.0085), (0.0005, 0.0005)], (0, 1, 0)), 4, [0, 0.4, 0.68, 1], (24, 40),
    lambda u, v, P, N: Paint(u.shape, 0xa82337).put(v < 0.38, SILVER).put(np.abs((u * 5) % 1 - 0.5) < 0.12, 0xe8707a, 0.7).c, bc.rigid('head'), mirror=True, ao=0.3)

# ================================================================ hair: swept up off the brow and back into rolls twisted like horns, the greatest breaking to her right
CAP = profile([(1.56, 0.050, 0.03, 0.070), (1.60, 0.056, 0.06, 0.080), (1.66, 0.070, 0.085, 0.100), (1.71, 0.080, 0.096, 0.112), (1.755, 0.083, 0.101, 0.116), (1.780, 0.079, 0.099, 0.110), (1.803, 0.054, 0.070, 0.082), (1.816, 0.004, 0.004, 0.004)])


def cap(u, v, fine):
    t = turn(u) - 0.55 * np.sin(turn(u))
    at = np.abs(t)
    line = np.interp(at, [0, 0.16, 0.55, 0.95, 1.25, 1.45, 1.80, 2.4, PI], [1.748, 1.766, 1.779, 1.766, 1.735, 1.728, 1.690, 1.632, 1.612])  # the hairline, with a widow's peak
    z = line + v * (1.816 - line)
    w, f, b = CAP(z)
    r = np.where(np.cos(t) > 0, f, b)
    d = -0.010 * sm(0.18, 0.0, v)
    if fine:
        d = d + 0.0035 * strand_noise(u + 0.04 * v, v, 60, 2.0) + 0.004 * np.cos(9 * t) * sm(0.0, 0.3, v)
    return ring(t, w + d, r + d, 0.0, z)


hair_paint = strands(*HAIRS, 3.0, 70, 0.45)
add('cap', cap, 20, [0, 0.12, 0.4, 0.7, 1.0], (260, 110), hair_paint, bc.rigid('head'), ao=0.7)


def roll(path, radii, ref, twist, n, seed, sup=2.0):
    """A thick roll of hair whose strands wind round it."""
    f = tube(path, radii, ref, sup=sup)

    def shape(u, v, fine):
        c = f(np.zeros_like(u), v, fine) * 0.5 + f(np.full_like(u, 0.5), v, fine) * 0.5
        uu = (u + twist * v) % 1.0
        P = f(uu, v, fine)
        k = 1 + 0.075 * np.cos(u * 2 * PI * n) * np.sin(PI * np.clip(v, 0.06, 1))
        if fine:
            k = k + 0.075 * strand_noise(u, v * 0.6, 30, seed)
        return c + (P - c) * k[..., None]
    return shape


def paint_roll(n, seed, colours=HAIRS):
    f = strands(*colours, seed, 46, 0.3)

    def paint(u, v, P, N):
        p = Paint(u.shape, 0)
        p.c = f(u, v * 0.6, P, N)
        p.mul(1 - 0.35 * sm(0.2, -1, np.cos(u * 2 * PI * n)))
        return p.put(sm(0.4, 1.0, N[..., 2]) * sm(-0.2, 0.8, np.cos(u * 2 * PI * n)), 0x857b93, 0.35).c
    return paint


RIGID = bc.rigid('head')
UP = (0, 0, 1)
add('crest', roll([(0.004, -0.050, 1.768), (0.000, 0.000, 1.774), (-0.012, 0.070, 1.768), (-0.036, 0.138, 1.752), (-0.076, 0.186, 1.738), (-0.112, 0.200, 1.706), (-0.118, 0.180, 1.665)],
                  [(0.052, 0.034), (0.078, 0.050), (0.086, 0.058), (0.074, 0.060), (0.054, 0.050), (0.031, 0.031), (0.001, 0.001)], UP, 0.45, 5, 3.0),
    13, [0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.74, 0.87, 1.0], (240, 200), paint_roll(5, 3.0), RIGID, ao=0.7)
add('roll_L', roll([(0.068, -0.050, 1.758), (0.072, -0.010, 1.782), (0.074, 0.050, 1.782), (0.078, 0.115, 1.758), (0.068, 0.170, 1.732), (0.042, 0.196, 1.712), (0.012, 0.196, 1.704)],
                   [(0.010, 0.014), (0.022, 0.026), (0.030, 0.032), (0.036, 0.036), (0.030, 0.030), (0.018, 0.018), (0.001, 0.001)], UP, 0.8, 4, 6.0), 8, 8, (110, 150), paint_roll(4, 6.0), RIGID, ao=0.7)
add('roll_R', roll([(-0.068, -0.050, 1.758), (-0.072, -0.010, 1.780), (-0.074, 0.050, 1.776), (-0.082, 0.110, 1.740), (-0.070, 0.158, 1.704), (-0.020, 0.172, 1.690), (0.020, 0.160, 1.710)],
                   [(0.010, 0.014), (0.022, 0.026), (0.030, 0.032), (0.038, 0.036), (0.036, 0.034), (0.024, 0.024), (0.001, 0.001)], UP, -0.8, 4, 9.0), 8, 8, (110, 150), paint_roll(4, 9.0), RIGID, ao=0.7)
# The silver streak, from the widow's peak back over the crest.
add('streak', roll([(0.008, -0.090, 1.752), (0.019, -0.084, 1.799), (0.014, -0.024, 1.823), (-0.002, 0.050, 1.826), (-0.028, 0.125, 1.814), (-0.070, 0.190, 1.786), (-0.114, 0.222, 1.742), (-0.132, 0.206, 1.680)],
                   [(0.001, 0.001), (0.019, 0.009), (0.025, 0.009), (0.026, 0.010), (0.023, 0.011), (0.017, 0.011), (0.010, 0.009), (0.0008, 0.0008)], (0, -0.4, 1), 0.10, 3, 12.0), 7, 9, (70, 190),
    paint_roll(3, 12.0, SILVER_HAIR), RIGID, ao=0.5)
# Long waves in front of each shoulder.
WAVE = [(0.010, 0.010), (0.013, 0.012), (0.016, 0.013), (0.022, 0.015), (0.024, 0.015), (0.018, 0.013), (0.0006, 0.0006)]
for name, side, low, seed in (('wave_R', -1, 0.0, 20.0), ('wave_L', 1, 0.030, 22.0)):
    path = [(0.066, 0.012, 1.775), (0.087, -0.016, 1.712), (0.086, -0.036, 1.650), (0.106, -0.078, 1.585), (0.088, -0.130, 1.515 + low * 0.4), (0.112, -0.146, 1.440 + low), (0.082, -0.158, 1.360 + low)]
    add(name, roll([(side * x, y, z) for x, y, z in path], WAVE, (0, -1, 0.1), 0.45 * side, 3, seed), 6, 9, (60, 170), paint_roll(3, seed), falling(1.50, 1.65), ao=0.6)

# ================================================================ a phial of blood on a chain at her right hip
VIAL = np.array([-0.158, -0.100, 0.0])
hang = drape
add('chain', tube([(-0.112, -0.072, 1.075), VIAL + [0.004, 0.0, 1.00], VIAL + [-0.004, -0.004, 0.93]], [(0.0045, 0.0045)] * 3, (0, 1, 0)), 4, 3, (14, 60),
    lambda u, v, P, N: Paint(u.shape, 0x4a464a).put((v * 16) % 1 < 0.55, SILVER_LIGHT, 0.9).c, hang)


def paint_vial(u, v, P, N):
    p = Paint(u.shape, 0x8e1326).put(np.abs((u * 6) % 1 - 0.3) < 0.10, 0xe8606a, 0.75).put(N[..., 2] < -0.3, 0x4c0a16, 0.7)
    s = tarnished(Paint(u.shape, SILVER), P, N)
    return p.put((v < 0.30) | (v > 0.86) | (np.abs((u * 3) % 1 - 0.5) < 0.05), s.c).c


add('vial', tube([VIAL + [-0.004, -0.004, 0.940], VIAL + [-0.004, -0.004, 0.915], VIAL + [-0.005, -0.006, 0.885], VIAL + [-0.006, -0.008, 0.855], VIAL + [-0.006, -0.008, 0.815]],
                 [(0.004, 0.004), (0.011, 0.011), (0.021, 0.021), (0.017, 0.017), (0.0008, 0.0008)], (0, 1, 0)), 8, 6, (60, 60), paint_vial, hang, ao=0.4)

result = M.finish()
