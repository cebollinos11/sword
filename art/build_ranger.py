"""
Generates the Ranger Body, the stag warden of the deep wood: a lean, silent man, half forest spirit, behind a long carved mask of
birch and bone. A stag's antlers grow from his hood, one of them broken, and his cape and cloak are cut like layered leaves.

    python art/build_ranger.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('ranger')
add = M.add
head_only = bc.rigid('head')

# ---- colours (sRGB)
MOSS, MOSS_DARK, MOSS_LIGHT = 0x66753f, 0x39431f, 0x98a55a
BARK, LEATHER, LEATHER_DARK = 0x5a4230, 0x7c5534, 0x2c1e14
BUCK = 0x94805c  # the leggings
BONE, BONE_DARK, BONE_LIGHT = 0xd8caa6, 0x7d6b4c, 0xf3e9cc
HORN, HORN_DARK = 0xa58a60, 0x4c3a26
BRASS, BRASS_DARK = 0xb8924a, 0x4c3817
MUD = 0x4a3e2c
INSIDE = lambda P: P * np.array([0.0, 0.0, 1.0])
UP = np.array([0, 0, 1.0])


def at(p):
    """The weights of the clothes at `p`, for something hung there that must not bend."""
    w = bc.drape_weights(Vector(p))
    return lambda q: w


# ================================================================ leaves: the cut of all his Team-coloured cloth


def hem_curve(tips, notch, phases=(0, 0.2, 0.5, 0.8), full=(0, 0.60, 1, 0.60)):
    """A hem cut in leaves, `tips` how far each reaches (and `notch` between them): the mesh columns, and the hem as a function of u."""
    n = len(tips)
    us = np.array([(i + p) / n for i in range(n) for p in phases] + [1.0])
    ls = np.array([notch + (t - notch) * f for t in tips for f in full] + [notch])
    return us, lambda u: np.interp(u, us, ls)


def leaf_width(l):
    """Half the width of a painted leaf at `l` (0 its stem, 1.5 its tip), in leaves."""
    return 0.62 * (1 - np.clip((l - 0.55) / 0.95, 0, 1) ** 1.6)


def shingles(a, b, last):
    """
    Rows of overlapping leaves: `a` counts them across, `b` the rows (growing toward their tips), none after row `last`. Returns
    (on: 0..1, dx: across the leaf, l: along it, tone: -1..1 per leaf, edge: to its rim, shadow: 0..1 under the leaves above).
    """
    on, dx, l, tone, edge, shadow = (np.zeros(np.broadcast(a, b).shape) for _ in range(6))
    edge = edge + 9.0
    for k in (0, -1):
        r = np.floor(b) + k
        x = a + 0.5 * (r % 2)
        c = np.floor(x)
        x, y = x - c - 0.5, b - r
        e = leaf_width(y) - np.abs(x)
        ok = (r >= 0) & (r <= last)
        here = ok & (e > 0)
        shadow = np.where(here, 0, np.maximum(shadow, ok * np.exp(-np.clip(-e, 0, None) / 0.11)))
        t = np.sin(c * 91.7 + r * 47.3)
        on, dx, l, tone, edge = (np.where(here, new, old) for new, old in ((1.0, on), (x, dx), (y, l), (t, tone), (e, edge)))
    return on, dx, l, tone, edge, shadow


def veins(dx, l, n=5.0, slope=1.2, thick=0.030):
    """(midrib, side veins) of a leaf: 0..1 masks."""
    rib = sm(thick, thick * 0.5, np.abs(dx) * (1 + 0.4 * l))
    q = (l - slope * np.abs(dx) + 0.5 * dx * dx) * n
    side = sm(0.13, 0.05, np.abs(q - np.round(q))) * sm(0.50, 0.30, np.abs(dx))
    return rib, side


def leaf_cloth(p, P, dx, l, tone, on=1.0, n=5.0, slope=1.2, thick=0.030, bold=1.0):
    """The veins and shading of a leaf of Team cloth."""
    rib, side = veins(dx, l, n, slope, thick)
    rib2, _ = veins(dx - thick * 1.2, l, n, slope, thick)
    _, side2 = veins(dx, l - 0.16 / n * 1.6, n, slope, thick)
    p.mul(1 + on * (0.10 * tone + 0.05 * np.sign(dx)))
    p.put(on * side2, TEAM_DARK, 0.32 * bold).put(on * side, TEAM_LIGHT, 0.50 * bold)
    return p.put(on * rib2, TEAM_DARK, 0.55).put(on * rib, TEAM_LIGHT, 0.85)


# ================================================================ the trunk every layer lies on
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.58, 0.232, 0.194, 0.0), (0.70, 0.216, 0.177, 0.0), (0.85, 0.192, 0.152, 0.0), (1.00, 0.158, 0.118, 0.0), (1.08, 0.140, 0.104, 0.0), (1.20, 0.146, 0.106, 0.0),
    (1.38, 0.170, 0.114, 0.0), (1.48, 0.150, 0.088, 0.004), (1.545, 0.095, 0.060, 0.008), (1.62, 0.052, 0.052, 0.006), (1.70, 0.048, 0.048, 0.004)])


def surf(t, z, off=0.0):
    rx, ry, y0 = TRUNK(z)
    return ring(t, rx + off, ry + off, y0, z)


# ---------------------------------------------------------------- the jerkin: laced leather, scuffed, a dark yoke
JZ = np.array([1.02, 1.08, 1.15, 1.24, 1.36, 1.46, 1.545, 1.62, 1.70])


def jerkin(u, v, fine):
    z, t = 1.02 + v * 0.68, turn(u)
    d = 0.0
    if fine:
        d = 0.005 * noise2(t * 4 + z * 7, z * 13, 5) + 0.003 * np.cos(z * 150 + 3 * np.sin(t * 3)) * gauss(z - 1.13, 0.05)
        d = d - 0.006 * gauss(t * 0.12, 0.007) - 0.003 * gauss(np.abs(np.abs(t) - 0.85 - 0.5 * (z - 1.1)) * 0.14, 0.004)
    return surf(t, z, d)


def paint_jerkin(u, v, P, N):
    z, t = 1.02 + v * 0.68, turn(u)
    p = leather(Paint(u.shape, LEATHER), P)
    p.put(sm(0.2, 1.1, fbm(P, 15)), BARK, 0.5)
    x = t * 0.125
    seam = np.abs(np.abs(t) - 0.85 - 0.5 * (z - 1.1)) * 0.14
    p.put(gauss(seam, 0.004), LEATHER_DARK, 0.8).put(stitches(z * 75, seam - 0.010, 0.0022), 0xc0a070, 0.6)
    # The front, laced crosswise over the moss-green wool.
    gap = 0.010 + 0.004 * np.sin(z * 60)
    p.put(np.abs(x) < 0.030, LEATHER_DARK, 0.45)
    p.put(np.abs(x) < gap, MOSS_DARK)
    q = (z * 26) % 1
    for s in (1, -1):
        p.put((np.abs(x) < 0.024) & (np.abs(q - 0.5 - s * x * 16) < 0.10), 0xcbb487, 0.95)
    p.put(np.hypot(np.abs(x) - 0.025, (q - 0.5 + 0.40 * np.sign(q - 0.5) * -1) / 26) < 0.0045, 0x1c120b)
    p.put(sm(1.49, 1.53, z), 0x2a231b, 0.95)
    return p.c


add('jerkin', jerkin, 14, (JZ - 1.02) / 0.68, (190, 160), paint_jerkin, bc.drape_weights)

# ---------------------------------------------------------------- the skirt of the tunic: heavy moss-green wool
SZ = np.array([0.585, 0.66, 0.78, 0.90, 1.00, 1.07])
SKIRT_FOLD = lambda t, z: np.cos(9 * t + 0.8 * np.sin(z * 6)) * sm(1.04, 0.70, z)


def skirt(u, v, fine):
    z, t = 0.585 + v * 0.485, turn(u)
    d = 0.007 * SKIRT_FOLD(t, z)
    if fine:
        d = d + 0.006 * noise2(t * 5, z * 5, 21) + 0.003 * np.cos(34 * t) * sm(0.92, 1.03, z)
    return surf(t, z - 0.018 * sm(0.68, 0.585, z) * np.cos(7 * t + 1), d)


def paint_skirt(u, v, P, N):
    z, t = 0.585 + v * 0.485, turn(u)
    p = Paint(u.shape, MOSS)
    cloth(p, P, 0.13)
    p.put(sm(0.2, 1.1, fbm(P, 11)), MOSS_LIGHT, 0.35).put(sm(0.3, 1.1, fbm(P + 5, 14)), MOSS_DARK, 0.45)
    p.mul(1 - 0.28 * sm(0.2, -1.0, SKIRT_FOLD(t, z)))
    band = (z - 0.608) / 0.046
    p.put((band > -0.12) & (band < 1.12), 0x39301f)
    p.put((band > 0) & (band < 1) & vine(t * 3.3, band), 0xc7a96a)
    return p.put(sm(0.72, 0.56, z + 0.08 * noise(P, 18)), MUD, 0.35).c


add('skirt', skirt, 20, (SZ - 0.585) / 0.485, (330, 130), paint_skirt, bc.drape_weights)

# ---------------------------------------------------------------- the front of the skirt (Team colour): three long leaves
TAB_US, TAB_HEM = hem_curve([0.70, 1.0, 0.78], 0.56, (0, 0.18, 0.36, 0.5, 0.64, 0.82), (0, 0.50, 0.86, 1, 0.86, 0.50))
TAB_TOP, TAB_LONG = 1.075, 0.635


def tab_z(u, v):
    return TAB_TOP - v * TAB_LONG * TAB_HEM(u)


def tabard(u, v, fine):
    z = tab_z(u, v)
    a = u * 2 - 1
    t = a * np.interp(z, [0.45, 0.80, 1.07], [0.72, 0.72, 0.74])
    c = np.cos((u * 3 - np.floor(np.clip(u * 3, 0, 2.999)) - 0.5) * 2 * PI)
    low = sm(1.0, 0.72, z)
    d = 0.018 + low * (0.014 + 0.010 * c)
    if fine:
        d = d + 0.004 * noise2(a * 5, z * 6, 4) + 0.002 * np.cos(a * 26) * sm(0.93, 1.03, z)
    return surf(t, z, d)


def paint_tabard(u, v, P, N):
    z = tab_z(u, v)
    q = np.clip(u * 3, 0, 2.999)
    dx = q - np.floor(q) - 0.5
    p = Paint(u.shape, 0xd6d6d6)
    cloth(p, P, 0.07)
    leaf_cloth(p, P, dx, (1.075 - z) * 2.0, np.sin(np.floor(q) * 2 + 1), 1.0, 5.5, 0.55, 0.028)
    p.put(sm(0.42, 0.50, np.abs(dx)) * (u > 0.03) * (u < 0.97), TEAM_DARK, 0.55)
    rim = np.minimum((TAB_HEM(u) * (1 - v)) * TAB_LONG * 0.55, np.minimum(u, 1 - u) * 0.34)
    p.put(rim < 0.012, TEAM_LIGHT, 0.6).put((rim > 0.012) & (rim < 0.017), TEAM_DARK, 0.7)
    p.mul(1 - 0.22 * sm(0.98, 1.05, z))
    return p.put(sm(0.60, 0.42, z + 0.08 * noise(P, 20)), 0x6d6355, 0.40).c


TAB_W = lambda p: bc.drape_weights(p, shins=0.15)
add('tabard', tabard, TAB_US, [0, 0.12, 0.35, 0.58, 0.80, 1.0], (240, 270), paint_tabard, TAB_W, closed=False, team=True, axis=INSIDE)

# ---------------------------------------------------------------- the belt and the strap across


def belt(u, v, fine):
    t = turn(u)
    z = 1.040 + 0.058 * v - 0.010 * np.cos(t) + 0.008 * np.sin(t)
    return surf(t, z, 0.026 + 0.006 * np.sin(PI * v))


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, 0x4a3020), P)
    e = np.minimum(v, 1 - v)
    p.put((e > 0.17) & knot(u * 15, (v - 0.17) / 0.66), 0xb08a52, 0.85)
    p.put(e < 0.10, LEATHER_DARK, 0.8)
    return p.put(np.abs(e - 0.13) < 0.03, 0x9a7044, 0.7).c


add('belt', belt, 18, [0, 0.5, 1], (380, 34), paint_belt, bc.drape_weights, axis=INSIDE)
strap_z = lambda t: 1.235 + 0.165 * np.sin(t) + 0.02 * np.cos(t)


def strap(u, v, fine):
    t = turn(u)
    return surf(t, strap_z(t) + (v - 0.5) * 0.046, 0.011 + 0.004 * np.sin(PI * v))


def paint_strap(u, v, P, N):
    p = leather(Paint(u.shape, 0x3f2a1c), P)
    p.put(np.abs(v - 0.5) > 0.40, LEATHER_DARK, 0.8)
    return p.put(stitches(u * 80, np.abs(v - 0.5) - 0.30, 0.05), 0xc0a070, 0.8).c


add('strap', strap, 20, [0, 1], (300, 26), paint_strap, bc.drape_weights, axis=INSIDE)


def brass(u, v, P, N):
    return metal(Paint(u.shape, BRASS), P, N, 1.0, 0.15).c


def leaf_plate(c, w, h, tilt=0.0, bulge=0.012):
    """A leaf of metal, its face to -Y: v from its middle out to its rim."""
    c, cs, sn = np.array(c, float), math.cos(tilt), math.sin(tilt)

    def fn(u, v, fine):
        a = u * 2 * PI
        x = w * np.sin(a) * (1 - 0.45 * np.abs(np.cos(a)) ** 2.5)
        z = h * np.cos(a)
        r = np.minimum(v / 0.85, 1.0)
        y = -bulge * (1 - v ** 2) - (0.003 * gauss(x * r, 0.003) if fine else 0)
        return c + xyz((x * cs - z * sn) * r, y, (x * sn + z * cs) * r)
    return fn


def paint_plate(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.10)
    a = u * 2 * PI
    x, z = np.sin(a) * v, np.cos(a) * v
    p.put(np.abs(x) < 0.05, BRASS_DARK, 0.8)
    q = (z - np.abs(x) * 0.8) * 4
    p.put((np.abs(q - np.round(q)) < 0.13) & (v < 0.80), BRASS_DARK, 0.7)
    return p.put((v > 0.80) & (v < 0.88), BRASS_DARK, 0.8).c


BUCKLE = tuple(surf(np.array(0.0), np.array(1.060), 0.040))
add('buckle', leaf_plate(BUCKLE, 0.052, 0.050, 0.12), 12, [0, 0.5, 0.85, 1], (80, 60), paint_plate, at(BUCKLE), axis=lambda P: np.array([0, 0, 1.06]))

# ================================================================ legs and boots


def leg_d(u, v, P, fine):
    z = P[..., 2]
    return 0.004 * noise2(u * 6 + z * 9, z * 20, 4) + 0.003 * np.cos(z * 130 + 2 * np.sin(u * 2 * PI)) * gauss(z - 0.53, 0.06) if fine else 0 * u


def paint_leg(u, v, P, N):
    p = Paint(u.shape, BUCK)
    leather(p, P, 0.7)
    p.put(sm(0.2, 1.1, fbm(P, 14)), BARK, 0.45)
    p.put(np.abs(u - 0.5) < 0.012, LEATHER_DARK, 0.6)
    return p.put(sm(0.42, 0.36, P[..., 2]), LEATHER_DARK, 0.7).c


add('leg', displaced(tube([(0.092, 0, 0.98), (0.098, 0, 0.80), (0.1, -0.004, 0.62), (0.1, -0.004, 0.54), (0.1, 0.002, 0.46), (0.1, 0.008, 0.36)],
                          [(0.040, 0.040), (0.068, 0.076), (0.060, 0.064), (0.056, 0.062), (0.052, 0.056), (0.052, 0.058)], (0, 1, 0)), leg_d),
    9, [0, 0.3, 0.52, 0.68, 0.82, 1.0], (120, 150), paint_leg, bc.leg_weights, mirror=True)
BOOT = [(0.1, 0.004, 0.455), (0.1, 0.004, 0.425), (0.1, 0.008, 0.34), (0.1, 0.010, 0.24), (0.1, 0.004, 0.13), (0.1, 0.000, 0.045)]


def boot_d(u, v, P, fine):
    if not fine:
        return 0 * u
    z = P[..., 2]
    return 0.004 * np.cos(z * 110 + 2.5 * np.sin(u * 2 * PI)) * gauss(z - 0.13, 0.05) + 0.003 * noise2(u * 6, z * 22, 7) + 0.005 * gauss(z - 0.225 - 0.012 * np.sin(u * 2 * PI), 0.012)


def paint_boot(u, v, P, N):
    x, z = P[..., 0] - 0.1, P[..., 2]
    p = leather(Paint(u.shape, 0x6a4529), P, 1.2)
    p.put(sm(0.2, 1.1, fbm(P, 15)), LEATHER_DARK, 0.40)
    # Laced up the shin over a tongue, and strapped below the calf.
    front = P[..., 1] < 0.0
    p.put(front & (np.abs(x) < 0.020), LEATHER_DARK, 0.65)
    q = (z * 24) % 1
    for s in (1, -1):
        p.put(front & (z > 0.10) & (np.abs(x) < 0.023) & (np.abs(q - 0.5 - s * x * 17) < 0.10), 0xd0b988, 0.95)
    s = z - 0.225 - 0.012 * np.sin(u * 2 * PI)
    p.put(np.abs(s) < 0.014, 0x3a2618).put(np.abs(np.abs(s) - 0.014) < 0.002, 0x120c08, 0.8)
    return dirt(p, P, 0.22, MUD, 0.6).c


add('boot', displaced(tube(BOOT, [(0.062, 0.068), (0.060, 0.066), (0.061, 0.069), (0.057, 0.066), (0.044, 0.049), (0.043, 0.052)], (0, -1, 0)), boot_d),
    10, [0, 0.12, 0.35, 0.58, 0.8, 1.0], (170, 190), paint_boot, bc.leg_weights, mirror=True)


def boot_top(u, v, fine):
    """The top of the boot turned down: from inside it, over, and to a leaf's point on the outside."""
    a = u * 2 * PI
    w, z = np.interp(v, [0, 0.25, 0.45, 1.0], [0.058, 0.068, 0.076, 0.086]), np.interp(v, [0, 0.25, 0.45, 1.0], [0.445, 0.475, 0.470, 0.395])
    z = z - v ** 3 * 0.050 * np.abs(np.cos(1.5 * a - 0.2)) + (0.003 * noise2(a * 3, v * 5, 2) if fine else 0)
    return xyz(0.1 + w * np.cos(a), 0.004 - (w + 0.006) * np.sin(a), z)


def paint_boot_top(u, v, P, N):
    p = leather(Paint(u.shape, 0xa07a4c), P, 1.2)
    p.put(sm(0.2, 1.1, fbm(P, 20)), BARK, 0.35)
    p.put(v < 0.22, LEATHER_DARK, 0.8).put(v > 0.93, LEATHER_DARK, 0.7)
    return p.put(stitches(u * 40, v - 0.86, 0.022), 0x2a1c12, 0.8).c


add('boot_top', boot_top, 12, [0, 0.25, 0.5, 1.0], (150, 56), paint_boot_top, bc.leg_weights, mirror=True)


def paint_foot(u, v, P, N):
    p = leather(Paint(u.shape, 0x6a4529), P, 1.2)
    p.put(sm(0.016, 0.010, P[..., 2]), 0x1a120b, 0.9)
    p.put(np.abs(v - 0.62) < 0.012, LEATHER_DARK, 0.8)
    return dirt(p, P, 0.10, MUD, 0.7).c


M.feet(paint_foot, width=0.98, length=0.98, curl=0.012, size=(100, 90))

# ================================================================ sleeves, bracers, hands


def sleeve_d(u, v, P, fine):
    x = P[..., 0]
    d = 0.004 * np.cos(x * 75 + 1.4 * np.sin(u * 2 * PI)) * sm(0.16, 0.28, x) * sm(0.58, 0.52, x)
    return d + (0.005 * noise2(x * 36 + 2 * np.sin(u * 6.28), 3 * np.cos(u * 6.28), 31) if fine else 0)


def paint_sleeve(u, v, P, N):
    x = P[..., 0]
    p = Paint(u.shape, MOSS)
    cloth(p, P, 0.13)
    p.put(sm(0.2, 1.1, fbm(P, 13)), MOSS_LIGHT, 0.35).put(sm(0.3, 1.1, fbm(P + 5, 14)), MOSS_DARK, 0.45)
    return p.mul(1 - 0.22 * sm(0.0, -1.0, np.cos(x * 75 + 1.4 * np.sin(u * 2 * PI))) * sm(0.16, 0.28, x)).c


add('sleeve', displaced(tube([(0.10, 0.004, 1.500), (0.18, 0, 1.512), (0.30, 0, 1.52), (0.42, 0, 1.52), (0.50, 0, 1.52), (0.59, 0, 1.52)],
                             [(0.036, 0.036), (0.048, 0.046), (0.052, 0.049), (0.050, 0.048), (0.050, 0.050), (0.042, 0.042)], (0, 0, 1)), sleeve_d),
    9, 8, (130, 170), paint_sleeve, arm_weights, mirror=True)


def bracer(u, v, fine):
    """Leather laced round the forearm, flaring to a leaf's point over the elbow."""
    a = u * 2 * PI
    x0 = 0.545 - 0.060 * np.clip(np.sin(a), 0, 1) ** 2  # the point lies along the back of the arm
    x = 0.772 + v * (x0 - 0.772)
    r = np.interp(v, [0, 0.08, 0.5, 0.86, 1.0], [0.036, 0.037, 0.046, 0.058, 0.066])
    if fine:
        r = r + 0.002 * noise2(a * 2, x * 40, 6) - 0.004 * gauss(np.abs(v - 0.80), 0.02)
    return xyz(x, r * np.cos(a), 1.521 + r * 0.95 * np.sin(a))


def paint_bracer(u, v, P, N):
    p = leather(Paint(u.shape, LEATHER), P, 1.2)
    p.put(sm(0.2, 1.1, fbm(P, 20)), BARK, 0.45)
    a = np.sin(u * 2 * PI)
    p.put((v > 0.80), 0x3a2718, 0.8)
    p.put((v > 0.82) & (v < 0.95) & vine(u * 8, (v - 0.82) / 0.13), 0xc09a5c, 0.95)
    for k in (0.14, 0.62):
        p.put(np.abs(v - k) < 0.035, 0x3a2718).put(np.abs(np.abs(v - k) - 0.038) < 0.008, 0x150d08, 0.8)
    # Its lacing, along the inside of the arm.
    x = (u - 0.75) * 0.28
    q = (v * 7) % 1
    p.put((np.abs(x) < 0.012) & (v < 0.8), LEATHER_DARK, 0.8)
    for s in (1, -1):
        p.put((np.abs(x) < 0.020) & (v < 0.8) & (np.abs(q - 0.5 - s * x * 20) < 0.11), 0xcbb487, 0.95)
    # A leaf tooled on its back.
    rib, side = veins((u - 0.25) * 5, v * 2, 3.0, 0.8, 0.05)
    return p.put((a > 0) * (v > 0.2) * (v < 0.58) * (np.abs(u - 0.25) < 0.085 * np.sin(PI * np.clip((v - 0.2) / 0.38, 0, 1))) * np.maximum(rib, side), LEATHER_DARK, 0.8).c


add('bracer', bracer, 10, [0, 0.10, 0.5, 0.86, 1.0], (170, 130), paint_bracer, lambda p: wrist_weights(p), mirror=True)


def paint_hand(u, v, P, N):
    """Fingerless gloves; what shows of him is brown and cracked as bark."""
    p = leather(Paint(u.shape, 0x4a3322), P)
    ang = np.arctan2(P[..., 2] - GRIP[1], P[..., 0] - GRIP[0])
    far = np.hypot(P[..., 0] - GRIP[0], P[..., 2] - GRIP[1]) > 0.02
    bare = (sm(0.30, 0.18, ang) * (ang > -2.6)) * far
    p.put(bare, skin(Paint(u.shape, 0x9d7a58), P, 1.0, 0x6b4a34).c)
    p.put(gauss(ang - 0.30, 0.05) * far, LEATHER_DARK, 0.8)
    p.put(gauss(ang + 0.60, 0.05) * far, 0x54392a, 0.6)
    return p.c


M.hands(paint_hand, size=1.06, segs=4)

# ================================================================ the cape (Team colour): two tiers of leaves over the shoulders
_half = [  # neck, shoulder, the tips, from the front round his left side to the back
    [(0, -0.078, 1.546), (0.040, -0.077, 1.553), (0.072, -0.062, 1.578), (0.094, -0.035, 1.602), (0.104, 0.005, 1.604), (0.094, 0.048, 1.604), (0.072, 0.080, 1.602), (0.040, 0.098, 1.602), (0, 0.106, 1.602)],
    [(0, -0.140, 1.450), (0.070, -0.136, 1.464), (0.130, -0.124, 1.510), (0.195, -0.106, 1.552), (0.232, 0.000, 1.604), (0.190, 0.100, 1.556), (0.130, 0.140, 1.525), (0.070, 0.162, 1.500), (0, 0.170, 1.490)],
    [(0, -0.186, 1.240), (0.085, -0.178, 1.250), (0.170, -0.166, 1.305), (0.290, -0.132, 1.430), (0.415, -0.010, 1.602), (0.290, 0.132, 1.430), (0.180, 0.212, 1.275), (0.090, 0.248, 1.190), (0, 0.262, 1.150)]]
_cape = patch([[(-x, y, z) for x, y, z in r[::-1]] + r[1:] for r in _half], round_=True)


def cape_at(u, s, off=0.0):
    """The cape's lie: u round it from the back over his right (0.25), the front (0.5) and his left (0.75), s from the neck to the tips."""
    P = _cape(u, s, False)
    e = 0.01
    n = np.cross(_cape((u + e) % 1, s, False) - _cape((u - e) % 1, s, False), _cape(u, np.clip(s + e, 0, 1.2), False) - _cape(u, np.clip(s - e, 0, 1.2), False))
    n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    n = n * np.where((n * (P - np.array([0, 0, 1.30]))).sum(-1, keepdims=True) < 0, -1, 1)
    return P + n * np.asarray(off)[..., None]


def cape_weights(p):
    """The leaves over the arms go with them; those on the chest and back stay there."""
    return bc.blend(bc.trunk_weights(p, neck=(1.60, 1.70)), {f"upperArm_{'L' if p.x > 0 else 'R'}": 1}, bc.smooth(0.12, 0.215, abs(p.x)) * 0.92)


def _even():
    """u as a share of the way round the cape's edge, nearly: so its leaves are as wide on the arms as on the chest."""
    u = np.linspace(0, 1, 401)
    P = _cape(u, 0 * u + 0.8, False)
    way = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    return PchipInterpolator(0.75 * way / way[-1] + 0.25 * u, u)


EVEN = _even()


def leaf_tier(name, tips, notch, lift, vs, size, rows, s0=0.0, seed=0.0):
    """A tier of the cape: its hem cut in leaves, painted ones shingled above them."""
    n = len(tips)
    us, hem = hem_curve(tips, notch)

    def coords(u, v):
        s = s0 + v * (hem(u) - s0)
        q = np.clip(u * n, 0, n - 1e-6)
        dx = q - np.floor(q) - 0.5
        on, x2, l2, tone2, edge2, shadow = shingles(u * n + (0.5 if rows % 2 else 0.0), (s - s0) / (notch - s0) * (rows + 0.42), rows - 1)
        return s, dx, on, x2, l2, tone2, edge2, shadow

    def fn(u, v, fine):
        s, dx, on, x2, l2, _, edge2, shadow = coords(u, v)
        low = sm(notch - 0.25, 1.0, s)
        d = lift + 0.010 * low * np.cos(2 * PI * dx) + 0.014 * sm(notch, 1.0, s) * v ** 4
        if fine:
            d = d + on * (0.0045 * sm(0.0, 0.10, edge2) - 0.004 * gauss(x2, 0.05)) - 0.005 * shadow * (1 - on) + 0.002 * noise2(u * 30, s * 9, seed)
            d = d - (1 - on) * 0.004 * gauss(dx, 0.04)
        return cape_at(EVEN(u), s, d)

    def paint(u, v, P, N):
        s, dx, on, x2, l2, tone2, edge2, shadow = coords(u, v)
        p = Paint(u.shape, 0xd2d2d2)
        cloth(p, P, 0.07)
        cell = np.floor(np.clip(u * n, 0, n - 1e-6))
        leaf_cloth(p, P, dx, (s - notch) * 3.2 + 1, np.sin(cell * 7.7 + seed), 1 - on, 4.5, 0.9, 0.034)
        leaf_cloth(p, P, x2, l2, tone2, on, 4.5, 1.0, 0.034)
        p.put(shadow, 0x3a3a3a, 0.62)
        p.put(on * sm(0.050, 0.020, edge2) * (l2 > 0.5), TEAM_LIGHT, 0.55)
        # The cut edge, and the gap between two leaves.
        p.put((1 - on) * sm(0.955, 0.97, v), TEAM_LIGHT, 0.7).put((1 - on) * gauss(v - 0.935, 0.012), TEAM_DARK, 0.5)
        p.put((1 - on) * sm(0.45, 0.50, np.abs(dx)), TEAM_DARK, 0.6)
        return p.put(sm(0.5, 1.2, fbm(P + seed, 12)), 0x8c8a78, 0.35).c

    M.add(name, fn, us, vs, size, paint, cape_weights, team=True, axis=lambda P: np.array([0, 0, 1.30]))


leaf_tier('cape', [1.02, 0.90, 1.0, 0.92, 1.0, 0.94, 0.88, 1.03, 0.90, 0.98, 0.95, 1.0, 0.88], 0.72, 0.0, [0, 0.28, 0.52, 0.76, 1.0], (560, 170), 3, seed=2.0)
leaf_tier('cape_top', [0.60, 0.52, 0.58, 0.55, 0.57, 0.50, 0.60, 0.54, 0.58], 0.40, 0.017, [0, 0.45, 0.72, 1.0], (460, 110), 1, seed=5.0)

# ================================================================ the cloak (Team colour): long leaves side by side, a shorter row over them
CL_RX = lambda z: np.interp(z, [0.05, 0.5, 1.0, 1.25, 1.5], [0.40, 0.325, 0.215, 0.182, 0.150])
CL_RY = lambda z: np.interp(z, [0.05, 0.5, 1.0, 1.5], [0.42, 0.335, 0.215, 0.100])
CL_W = lambda z: np.interp(z, [0.1, 0.5, 1.0, 1.5], [1.85, 1.70, 1.40, 1.30])


def cloak_weights(p):
    """As the other clothes, but passing from one leg to the other all the way across, so that its layers never part between them."""
    w = bc.drape_weights(p)
    left = bc.smooth(-0.24, 0.24, p.x)
    for bone in ('thigh', 'shin'):
        both_legs = w.get(bone + '_L', 0) + w.get(bone + '_R', 0)
        w[bone + '_L'], w[bone + '_R'] = both_legs * left, both_legs * (1 - left)
    return w


def cloak_layer(name, n, tips, notch, top, off, vs, size, seed=0.0, vein=(9.0, 0.35)):
    us, hem = hem_curve(tips, notch, (0, 0.15, 0.5, 0.85), (0, 0.60, 1, 0.60))

    def place(u, v):
        z = top - v * (top - hem(u))
        q = np.clip(u * n, 0, n - 1e-6)
        return z, q - np.floor(q) - 0.5, np.floor(q)

    def fn(u, v, fine):
        z, dx, cell = place(u, v)
        t = PI + (u - 0.5) * 2 * CL_W(z)
        low = sm(1.35, 0.45, z)
        d = off * (0.25 + 0.75 * sm(1.42, 1.12, z)) + low * (0.012 * np.cos(2 * PI * dx) + 0.016 * np.sin(14 * u + 1)) + 0.018 * v ** 5
        if fine:
            d = d + 0.007 * low * noise2(u * 14, z * 2.2, 3 + seed) + 0.0025 * noise2(u * 50, z * 9, seed) - 0.005 * gauss(dx, 0.025)
        return xyz((CL_RX(z) + d) * np.sin(t), -(CL_RY(z) + d) * np.cos(t), z)

    def paint(u, v, P, N):
        z, dx, cell = place(u, v)
        p = Paint(u.shape, 0xe0e0e0)
        cloth(p, P, 0.07)
        leaf_cloth(p, P, dx, (top - z) * 1.0 + 0.13 * np.sin(cell * 3), 0.7 * np.sin(cell * 5.1 + seed), 1.0, vein[0], vein[1], 0.026, 0.55)
        p.mul(1 - 0.24 * sm(0.30, 0.50, np.abs(dx)) * sm(1.5, 1.0, z))
        p.put(sm(0.47, 0.495, np.abs(dx)) * sm(0.98, 0.96, v), TEAM_DARK, 0.6)
        side = np.minimum(u, 1 - u) * 2 * CL_W(z) * CL_RX(z)
        # The hem: a pale cut edge with a dark line inside it.
        rim = np.minimum((1 - v) * (top - hem(u)) * 0.55, side)
        p.put(rim < 0.010, TEAM_LIGHT, 0.75).put((rim > 0.010) & (rim < 0.0155), TEAM_DARK, 0.6)
        p.put(sm(0.5, 1.2, fbm(P + 4 + seed, 9)), 0x8c8a78, 0.35)
        muddy = sm(0.46, 0.06, z + 0.12 * noise(P, 9) + 0.05 * noise(P, 42))
        return p.put(muddy, 0x6a5d4a, 0.62).c

    M.add(name, fn, us, vs, size, paint, cloak_weights, closed=False, team=True, axis=lambda P: np.array([0, -0.25, 0]) + P * np.array([0, 0, 1.0]))
    return fn, us


CLOAK, CLOAK_US = cloak_layer('cloak', 7, [0.36, 0.17, 0.27, 0.07, 0.19, 0.06, 0.24], 0.40, 1.52, 0.0, [0, 0.20, 0.38, 0.54, 0.70, 0.85, 1.0], (560, 420), vein=(15.0, 0.42))
cloak_layer('cloak_top', 5, [0.80, 0.68, 0.60, 0.72, 0.64], 0.90, 1.50, 0.046, [0, 0.28, 0.50, 0.75, 1.0], (440, 200), seed=2.0, vein=(16.0, 0.42))


def lining(u, v, fine):
    P = CLOAK(u, 0.38 + 0.60 * v, fine)
    return P - np.stack([P[..., 0], P[..., 1], 0 * P[..., 0]], -1) / np.maximum(np.hypot(P[..., 0], P[..., 1]), 1e-6)[..., None] * (0.018 + 0.014 * v)[..., None]


def paint_lining(u, v, P, N):
    p = Paint(u.shape, 0x4a4430)
    cloth(p, P, 0.12)
    p.put(sm(0.2, 1.1, fbm(P, 12)), 0x2c2a1e, 0.5)
    return dirt(p, P, 0.45, MUD, 0.5).c


add('lining', lining, CLOAK_US, (np.array([0.38, 0.54, 0.70, 0.85, 1.0]) - 0.38) / 0.62, (170, 90), paint_lining, cloak_weights, closed=False, axis=lambda P: P * np.array([2.0, 2.0, 1.0]))

# ================================================================ the mask: one long piece of birch, carved half man, half stag
MASK = profile([  # z: half width, how far it stands forward
    (1.546, 0.020, 0.104), (1.556, 0.032, 0.116), (1.585, 0.041, 0.121), (1.620, 0.048, 0.115), (1.660, 0.061, 0.106), (1.700, 0.075, 0.102),
    (1.740, 0.082, 0.101), (1.775, 0.080, 0.096), (1.805, 0.066, 0.082)])
MZ0, MZ1 = 1.546, 1.805
EYE = (0.0375, 1.716)


def slit(x, z):
    """(along, across) the eye slit on that side, in its own halves."""
    dx = np.abs(x) - EYE[0]
    dz = z - EYE[1] - 0.30 * dx
    return dx / 0.0235, dz / (0.0088 * np.clip(1 - (dx / 0.0245) ** 2, 0.02, 1) ** 0.6)


def mask(u, v, fine):
    P = mask_long(u, v, fine)
    # The muzzle drawn up a little and forward, so that its tip stands clear of the cape.
    low = np.clip(1.690 - P[..., 2], 0, None)
    return P + xyz(0 * low, -0.10 * low, 0.32 * low)


def mask_long(u, v, fine):
    z = MZ0 + v * (MZ1 - MZ0)
    a = (u * 2 - 1)
    a = np.sign(a) * (0.62 * np.abs(a) + 0.38 * np.abs(a) ** 2.2)
    t = a * math.radians(98)
    w, f = MASK(z)
    x, y = w * np.sin(t), -f * np.sign(np.cos(t)) * np.abs(np.cos(t)) ** 0.85
    ax = np.abs(x)
    front = sm(0.0, 0.5, np.cos(t))
    brow = 1.740 + 0.34 * (ax - 0.036)
    d = 0.017 * gauss(z - brow, 0.012) * sm(0.004, 0.018, ax) * sm(0.082, 0.062, ax)
    d = d - 0.020 * gauss(ax - 0.037, 0.021) * gauss(z - 1.712, 0.018)
    d = d + 0.017 * gauss(ax, 0.0135) * sm(1.768, 1.735, z) * sm(1.555, 1.60, z)  # the long ridge of the nose
    d = d + 0.009 * gauss(ax - 0.056, 0.017) * gauss(z - 1.682, 0.017)  # cheekbones
    d = d - 0.011 * gauss(ax - 0.036, 0.014) * gauss(z - 1.640, 0.026)  # hollow cheeks
    d = d + 0.007 * gauss(ax, 0.030) * gauss(z - 1.582, 0.015)  # the muzzle
    if fine:
        s, c = slit(x, z)
        d = d - 0.009 * sm(1.25, 0.85, np.abs(c)) * (np.abs(s) < 1.05)
        d = d - 0.0035 * carving(x, z) - 0.004 * nostril(x, z)
        d = d - 0.004 * crack(x, z) + 0.0012 * noise(xyz(x, y * 0, z * 0.25), 260) + 0.001 * noise(xyz(x, y, z), 90)
    return xyz(x * (1 + 1.2 * d * front), y - d * front, z)


def nostril(x, z):
    return sm(1.2, 0.7, np.hypot((np.abs(x) - 0.014 - 0.5 * (z - 1.585)) / 0.0045, (z - 1.585) / 0.0095))


def carving(x, z):
    """Lines cut into it: an antler's branches on the brow, three strokes under each eye, the mouth."""
    ax = np.abs(x)
    m = gauss(ax - 0.004 - 1.6 * np.clip(z - 1.757, 0, 1) * (1 - 5 * (z - 1.757)), 0.0016) * (z > 1.757)
    for k, z0 in enumerate((1.767, 1.780)):
        m = np.maximum(m, gauss(z - z0 - 0.55 * (ax - 0.012 - 0.014 * k), 0.0015) * (ax > 0.014 + 0.014 * k) * (ax < 0.040 + 0.012 * k))
    for k in range(3):
        m = np.maximum(m, gauss(z - 1.678 + 0.013 * k - 0.45 * (ax - 0.045), 0.0017) * (ax > 0.030 - 0.002 * k) * (ax < 0.056 - 0.005 * k))
    return np.maximum(m, gauss(z - 1.563 - 0.25 * ax, 0.0018) * (ax < 0.026))


def crack(x, z):
    """A split from the crown down past his right eye."""
    s = x + 0.055 + 0.10 * (z - 1.74) + 0.012 * noise2(z * 45, 0 * z, 3) + 0.003 * noise2(z * 190, 0 * z, 5)
    return gauss(s, 0.0016 * 1.3) * sm(1.640, 1.690, z)


def paint_mask(u, v, P, N):
    x, z = P[..., 0], MZ0 + v * (MZ1 - MZ0)  # painted by its drawn height, as the carving is cut
    ax = np.abs(x)
    p = Paint(u.shape, BONE)
    grain = noise(xyz(x, 0 * x, z * 0.10), 300)
    p.put(sm(0.3, 1.0, grain), BONE_DARK, 0.42).put(sm(0.2, 1.0, noise(P + 2, 26)), 0xb0966a, 0.6).put(sm(0.4, 1.1, fbm(P + 9, 60)), 0x8f7c58, 0.35)
    # The dark flecks of birch bark, lying crosswise at its edges.
    fleck = noise(xyz(x * 0.20, 0 * x, z), 250) + 0.5 * noise(P, 30) + 0.25 * sm(0.03, 0.07, ax)
    p.put(sm(0.92, 1.12, fleck) * sm(0.012, 0.045, ax), 0x4a3b2a, 0.80)
    p.put(gauss(ax - 0.037, 0.026) * gauss(z - 1.716, 0.020), 0x5d4a30, 0.62)
    p.put(gauss(ax - 0.034, 0.013) * gauss(z - 1.640, 0.028), 0x7d6848, 0.45)
    p.put(gauss(ax, 0.007) * sm(1.57, 1.60, z) * sm(1.755, 1.73, z), BONE_LIGHT, 0.75)
    p.put(gauss(z - 1.744 - 0.34 * (ax - 0.036), 0.007) * sm(0.006, 0.02, ax), BONE_LIGHT, 0.6)
    # Green and red-brown pigment, half worn away: the brow, and a stripe down the muzzle.
    worn = sm(0.6, -0.3, noise(P, 55) + 0.4 * noise(P, 150))
    p.put(worn * sm(1.755, 1.780, z + 0.10 * ax), 0x566a38, 0.70)
    p.put(worn * sm(1.625, 1.595, z), 0x54392a, 0.80)
    p.put(worn * gauss(ax - 0.046, 0.013) * sm(1.700, 1.685, z) * sm(1.640, 1.655, z), 0x566a38, 0.55)
    p.put(carving(x, z), 0x35271a, 0.92).put(crack(x, z), 0x20160e, 0.9)
    p.put(nostril(x, z), 0x150e09, 0.95)
    s, c = slit(x, z)
    inside = sm(1.15, 0.9, np.abs(c)) * (np.abs(s) < 1.02)
    p.put(sm(1.9, 1.1, np.abs(c)) * (np.abs(s) < 1.12), 0x33261a, 0.85)
    p.put(inside, 0x0b0806)
    # The glint behind them.
    e = np.hypot((ax - EYE[0] + 0.001) / 0.0068, (z - EYE[1]) / 0.0062)
    p.put(inside * sm(1.5, 0.2, e), 0xa8641c, 0.85).put(inside * sm(0.75, 0.35, e), 0xffd070, 0.95)
    p.put(inside * (np.hypot((ax - EYE[0] + 0.001), z - EYE[1]) < 0.0015), 0x1a0d05)
    # Dark round the rim, where it goes into the hood; moss creeping in from its left.
    p.put(sm(0.90, 1.0, np.abs(u * 2 - 1)), 0x4a3b28, 0.7)
    creep = sm(0.2, 0.8, noise(P + 7, 45) + 0.4 * noise(P, 140)) * sm(0.030, 0.070, x) * sm(1.62, 1.68, z)
    return p.put(creep, 0x6b7a3a, 0.85).c


MASK_V = (np.array([1.546, 1.558, 1.582, 1.608, 1.636, 1.662, 1.684, 1.702, 1.716, 1.730, 1.744, 1.760, 1.783, 1.805]) - MZ0) / (MZ1 - MZ0)
add('mask', mask, 18, MASK_V, (300, 330), paint_mask, head_only, closed=False, axis=lambda P: np.array([0, 0.05, 0]) + P * np.array([0, 0, 1.0]), ao=0.22)

# ================================================================ the hood (Team colour)
both = lambda half: [(-x, y, z) for x, y, z in half[:0:-1]] + list(half)
HOOD = [  # each from the top over his left side down to the collar: the lining, the rim, the crown, the back, the tail
    both([(0, 0.000, 1.790), (0.038, 0.004, 1.780), (0.058, 0.012, 1.725), (0.044, 0.012, 1.640), (0.026, 0.012, 1.575)]),
    both([(0, -0.148, 1.806), (0.060, -0.122, 1.794), (0.106, -0.086, 1.722), (0.096, -0.076, 1.630), (0.076, -0.080, 1.565)]),
    both([(0, -0.090, 1.834), (0.066, -0.070, 1.815), (0.120, -0.046, 1.725), (0.110, -0.040, 1.630), (0.092, -0.045, 1.560)]),
    both([(0, 0.020, 1.836), (0.072, 0.025, 1.808), (0.114, 0.030, 1.720), (0.106, 0.030, 1.630), (0.098, 0.020, 1.560)]),
    both([(0, 0.115, 1.800), (0.052, 0.110, 1.775), (0.084, 0.100, 1.705), (0.086, 0.090, 1.630), (0.086, 0.070, 1.560)]),
    both([(0, 0.205, 1.722), (0.022, 0.198, 1.708), (0.034, 0.182, 1.675), (0.040, 0.150, 1.625), (0.050, 0.100, 1.565)]),
    both([(0, 0.262, 1.625), (0.002, 0.258, 1.620), (0.003, 0.250, 1.612), (0.002, 0.244, 1.606), (0, 0.240, 1.600)])]
_hood = patch(HOOD)


def hood(u, v, fine):
    P = _hood(u, v, fine)
    if fine:
        out = P - np.array([0, 0.02, 1.70])
        out = out / np.linalg.norm(out, axis=-1, keepdims=True)
        d = 0.004 * noise2(u * 9, v * 8, 4) + 0.0035 * np.cos(v * 34 + 3 * np.sin(u * 9)) * sm(0.30, 0.55, v) * sm(0.02, 0.25, np.minimum(u, 1 - u))
        d = d - 0.004 * gauss(u - 0.5, 0.012) * (v > 0.3) + 0.004 * gauss(v - 0.185, 0.02)
        P = P + out * d[..., None]
    return np.stack([P[..., 0], P[..., 1], np.minimum(P[..., 2], 1.8395)], -1)


def paint_hood(u, v, P, N):
    p = Paint(u.shape, 0xd6d6d6)
    cloth(p, P, 0.07)
    # Two great leaves sewn together along the crown: the midrib is the seam, their veins sweep back.
    dx = (u - 0.5) * 1.5
    leaf_cloth(p, P, dx, (1 - v) * 1.6 + 1, 0.0, sm(0.29, 0.32, v), 5.0, -0.9, 0.022)
    band = (v - 0.185) / 0.095
    p.put((v > 0.165) & (v < 0.30), TEAM_DARK)
    p.put((band > 0) & (band < 1) & vine(u * 17, band), TEAM_LIGHT, 0.95)
    p.put(np.abs(v - 0.295) < 0.008, TEAM_LIGHT, 0.6)
    p.put(sm(0.5, 1.2, fbm(P + 1, 14)), 0x8c8a78, 0.35)
    return p.put(sm(0.160, 0.145, v), 0x353230).c


add('hood', hood, 16, [0, 0.10, 0.167, 0.24, 0.333, 0.45, 0.58, 0.70, 0.84, 1.0], (380, 250), paint_hood, head_only, closed=False, team=True, axis=lambda P: np.array([0, 0.03, 1.68]), ao=0.45)

# ================================================================ the antlers: out wide and back, the right one broken


def horn_paint(tip, v0=0.0):
    """Grooved brown horn, `tip` how far it is polished pale at its end."""
    def paint(u, v, P, N):
        p = Paint(u.shape, HORN)
        s = noise2(u * 14 + 1.5 * np.sin(v * 6), v * 3, 3) * 0.7 + 0.5 * noise2(u * 34, v * 6, 8)
        p.put(sm(0.0, -0.9, s), HORN_DARK, 0.75).put(sm(0.1, 0.9, s), 0xd2bb8c, 0.6)
        p.put(sm(0.30, 0.0, v + v0), HORN_DARK, 0.35)
        p.put(tip * sm(0.35, 1.0, v), BONE_LIGHT, 0.85)
        moss = sm(0.15, 0.7, noise(P, 32) + 0.4 * noise(P, 120) + 0.7 * N[..., 2] - 0.9 * sm(0.12, 0.42, np.abs(P[..., 0])))
        return p.put(moss, 0x66753a, 0.9).put(moss * sm(0.1, 0.9, noise(P, 170)), 0xa0ab5c, 0.7).c
    return paint


def antler(name, path, radii, sides=5, segs=4, size=(34, 60), tip=1.0, v0=0.5, **k):
    r = [(a, a * 0.9) for a in radii]
    add(name, tube(path, r, (0.1, 1, 0.2), ridges=0.05, n_ridges=4), sides, segs, size, horn_paint(tip, v0), head_only, ao=0.4, **k)


# His left: whole. A beam that dips and climbs, a brow tine, two along it, and a crown of three.
antler('beam_l', [(0.070, 0.004, 1.770), (0.150, 0.020, 1.738), (0.260, 0.064, 1.680), (0.380, 0.122, 1.655), (0.500, 0.180, 1.695), (0.575, 0.222, 1.836)],
       [0.032, 0.029, 0.026, 0.025, 0.020, 0.001], 7, [0, 0.12, 0.26, 0.40, 0.54, 0.66, 0.78, 0.90, 1.0], (80, 210), 1.0, 0.0)
antler('brow_l', [(0.130, 0.016, 1.744), (0.165, -0.040, 1.738), (0.200, -0.095, 1.770), (0.205, -0.110, 1.836)], [0.025, 0.021, 0.016, 0.001])
antler('tine_l1', [(0.215, 0.046, 1.700), (0.285, 0.026, 1.712), (0.325, 0.016, 1.765), (0.318, 0.022, 1.837)], [0.025, 0.021, 0.016, 0.001])
antler('tine_l2', [(0.340, 0.102, 1.660), (0.420, 0.084, 1.678), (0.462, 0.080, 1.745), (0.450, 0.092, 1.838)], [0.025, 0.021, 0.016, 0.001])
antler('tine_l3', [(0.435, 0.148, 1.668), (0.540, 0.166, 1.668), (0.630, 0.180, 1.712), (0.685, 0.188, 1.815)], [0.025, 0.021, 0.016, 0.001])
antler('tine_l4', [(0.390, 0.126, 1.656), (0.480, 0.178, 1.612), (0.570, 0.226, 1.600), (0.650, 0.262, 1.640)], [0.023, 0.019, 0.014, 0.001])
# His right: snapped off past its second tine.
antler('beam_r', [(-0.070, 0.004, 1.770), (-0.150, 0.020, 1.738), (-0.260, 0.064, 1.680), (-0.330, 0.098, 1.662), (-0.385, 0.126, 1.656)],
       [0.032, 0.029, 0.026, 0.025, 0.023], 7, [0, 0.18, 0.40, 0.62, 0.84, 1.0], (80, 150), 0.0, 0.0)
antler('brow_r', [(-0.130, 0.016, 1.744), (-0.165, -0.040, 1.738), (-0.200, -0.095, 1.770), (-0.205, -0.110, 1.836)], [0.025, 0.021, 0.016, 0.001])
antler('tine_r1', [(-0.215, 0.046, 1.700), (-0.285, 0.026, 1.712), (-0.328, 0.016, 1.765), (-0.316, 0.022, 1.837)], [0.025, 0.021, 0.016, 0.001])


def splinter(u, v, fine):
    """The broken end: pale wood-like horn in jagged points, hollow in the middle."""
    a = u * 2 * PI
    c = np.array([-0.383, 0.125, 1.656])
    ax = np.array([-0.88, 0.45, -0.08])
    w = np.array([0.45, 0.88, 0.0])
    jag = np.array([0.030, 0.004, 0.052, 0.010, 0.022, 0.0, 0.036, 0.030])
    j = np.interp(u, np.linspace(0, 1, 8), jag)
    r = 0.0235 * np.interp(v, [0, 0.55, 1.0], [1.0, 0.92, 0.05])
    h = np.interp(v, [0, 0.55, 1.0], [0.0, 1.0, 0.12]) * j
    return c + ax * h[..., None] + w * (r * np.cos(a))[..., None] + UP * (r * np.sin(a))[..., None]


add('splinter', splinter, 7, [0, 0.55, 1.0], (50, 30), lambda u, v, P, N: Paint(u.shape, 0xe2d3a6).put(v < 0.35, HORN, 0.8).put(sm(0.7, 1.0, v), 0x5a432b, 0.9).mul(1 + 0.2 * noise2(u * 30, v * 2, 1)).c, head_only, ao=0.4)

# ---- burrs where they leave the hood


def burr(s):
    a = np.array([0.93, 0.18, -0.34])
    w = np.cross(a, [0, 1, 0]); w = w / np.linalg.norm(w)
    q = np.cross(a, w)

    def fn(u, v, fine):
        t = u * 2 * PI
        r = np.interp(v, [0, 0.35, 0.65, 1], [0.030, 0.045, 0.044, 0.026]) * (1 + 0.12 * np.cos(5 * t) * np.sin(PI * v))
        P = np.array([0.082, 0.006, 1.766]) + a * (0.004 + 0.034 * v)[..., None] + w * (r * np.cos(t))[..., None] + q * (r * np.sin(t))[..., None]
        return P * np.array([s, 1, 1])
    return fn


for s, n in ((1, 'L'), (-1, 'R')):
    add(f'burr{n}', burr(s), 8, 3, (60, 30), horn_paint(0.0, 0.2), head_only, ao=0.5)

# ================================================================ what grows on him, and what he carries


def moss(u, v, P, N):
    p = Paint(u.shape, 0x586a32)
    s = 0.45 * noise(P, 70) + 0.8 * noise(P, 260) + 0.6 * noise(P, 520)
    p.put(sm(0.0, -0.9, s), 0x27321a, 0.8).put(sm(0.2, 1.1, s), 0x96a452, 0.70)
    p.put(sm(0.75, 1.0, v) * 0.6, 0x27321a)
    return p.put(noise(P + 3, 170) > 1.15, 0xd8c98a, 0.8).c


def moss_pad(name, uc, sc, ru, rs, h, seed, size=(130, 74), sides=9):
    """A cushion of moss on the cape."""
    def fn(u, v, fine):
        a = u * 2 * PI
        k = v * (1 + 0.22 * np.sin(3 * a + seed) + 0.14 * np.sin(5 * a + 2 * seed))
        d = 0.020 + h * (1 - v ** 2.2) * (1 + 0.30 * np.sin(2 * a + seed)) + (0.004 * noise2(np.cos(a) * v * 9, np.sin(a) * v * 9, seed) + 0.002 * noise2(np.cos(a) * v * 24, np.sin(a) * v * 24, seed) if fine else 0)
        return cape_at((uc + ru * k * np.cos(a)) % 1, np.clip(sc + rs * k * np.sin(a), 0, 1), d)
    add(name, fn, sides, [0, 0.55, 1.0], size, moss, cape_weights, axis=lambda P: np.array([0, 0, 1.3]))


moss_pad('moss_l', 0.730, 0.34, 0.050, 0.19, 0.034, 1.0)
moss_pad('moss_l2', 0.80, 0.24, 0.035, 0.10, 0.020, 3.0, (80, 54), 7)
moss_pad('moss_r', 0.275, 0.30, 0.036, 0.12, 0.018, 5.0, (80, 54), 7)


def hang(name, path, radii, paint, weights, size=(24, 60), sides=4, segs=3, ref=(0, -1, 0), **k):
    add(name, tube(path, radii, ref), sides, segs, size, paint, weights, **k)


for i, (x, y, z, l, r) in enumerate(((0.185, 0.034, 1.722, 0.085, 0.016), (0.300, 0.084, 1.668, 0.130, 0.019), (0.340, 0.103, 1.660, 0.075, 0.014), (-0.205, 0.042, 1.712, 0.095, 0.016))):
    hang(f'beard{i}', [(x, y, z), (x + 0.006, y, z - l * 0.45), (x - 0.004, y + 0.003, z - l)], [(r, 0.010), (r * 0.8, 0.008), (0.001, 0.001)], moss, head_only, (30, 60), 5, 3)


def feather(name, root, tip, width, colours, weights, side=(1, 0, 0), size=(40, 90)):
    """A feather from `root` to `tip`, barred: a folded leaf-shaped blade."""
    a, b = np.array(root, float), np.array(tip, float)
    sd = np.array(side, float)

    def fn(u, v, fine):
        w = width * np.interp(v, [0, 0.15, 0.5, 0.8, 1.0], [0.12, 0.7, 1.0, 0.75, 0.02]) * (u * 2 - 1)
        return a + (b - a) * v[..., None] + sd * w[..., None] + np.array([0, -1, 0]) * (0.25 * (width - np.abs(w)) + 0.02 * np.sin(PI * v))[..., None]

    def paint(u, v, P, N):
        base, dark, light = colours
        k = np.abs(u * 2 - 1)
        q = (v - 0.18 * k) * 6
        p = Paint(u.shape, base).put(np.abs(q - np.round(q)) < 0.22, dark, 0.85)
        p.put(sm(0.78, 0.86, v - 0.1 * k), dark)
        p.mul(1 + 0.20 * noise2((v - 0.5 * k) * 60, k * 2, 3))
        return p.put(k < 0.10, light).c
    add(name, fn, 2, [0, 0.2, 0.5, 0.8, 1.0], size, paint, weights, closed=False, axis=lambda P: P + np.array([0, 1.0, 0]))


HAWK, JAY = (0xb79a70, 0x43301f, 0xf0e4c4), (0x8c9396, 0x2f3438, 0xe8e4d6)
# Tied to the broken antler with a thong.
add('thong', tube([(-0.300, 0.083, 1.670), (-0.342, 0.104, 1.660)], [(0.031, 0.031), (0.030, 0.030)], (0.1, 1, 0.2)), 7, 1, (60, 24), lambda u, v, P, N: Paint(u.shape, 0x5a3c24).put(np.abs((v * 4) % 1 - 0.5) > 0.36, 0x1a100a).c, head_only)
feather('plume0', (-0.318, 0.080, 1.645), (-0.340, 0.090, 1.480), 0.021, HAWK, head_only)
feather('plume1', (-0.330, 0.085, 1.645), (-0.385, 0.105, 1.520), 0.017, JAY, head_only)

# ---- the horn at his left hip, on its strap


def paint_horn(u, v, P, N):
    p = Paint(u.shape, 0xcdb88a)
    p.put(sm(0.45, 0.95, v), 0x3b2a1b, 0.9)
    s = noise2(u * 10, v * 4, 2)
    p.mul(1 + 0.14 * s)
    for k in (0.10, 0.50):
        p.put(np.abs(v - k) < 0.055, metal(Paint(u.shape, BRASS), P, N, 1.0, 0.1).c)
        p.put(np.abs(np.abs(v - k) - 0.055) < 0.01, BRASS_DARK, 0.8)
    return p.put(v < 0.03, 0x1a120b).c


HP = np.array([0.205, -0.080, 0.975])
hang('horn', [HP + q for q in [(0.050, 0.075, -0.095), (0.052, 0.045, -0.100), (0.046, 0.005, -0.090), (0.026, -0.060, -0.050), (-0.006, -0.105, 0.012), (-0.012, -0.112, 0.045)]],
     [(0.040, 0.040), (0.036, 0.036), (0.030, 0.030), (0.022, 0.022), (0.013, 0.013), (0.010, 0.010)], paint_horn, at(HP), (80, 130), 8, [0, 0.10, 0.30, 0.55, 0.8, 1.0], (1, 0, 0.2))
hang('horn_cap', [HP + q for q in [(0.052, 0.045, -0.100), (0.050, 0.074, -0.095)]], [(0.030, 0.030), (0.001, 0.001)], lambda u, v, P, N: Paint(u.shape, 0x1a120b).c, at(HP), (20, 14), 8, 1, (1, 0, 0.2), ao=0)
for i, (a, b) in enumerate((((0.040, 0.010, -0.075), (-0.012, 0.030, 0.095)), ((0.004, -0.085, -0.015), (-0.034, -0.016, 0.095)))):
    hang(f'horn_thong{i}', [HP + np.array(a), HP + (np.array(a) + np.array(b)) / 2 + np.array([0.010, 0, 0]), HP + np.array(b)], [(0.009, 0.005)] * 3, lambda u, v, P, N: Paint(u.shape, 0x3f2a1c).c, at(HP), (12, 40), 4, 2, (1, 0, 0))

# ---- the knife at his right hip, its handle of antler
KP = np.array([-0.178, -0.098, 1.030])
KN = lambda q: KP + np.array(q)


def paint_sheath(u, v, P, N):
    p = leather(Paint(u.shape, 0x51341f), P)
    p.put(np.abs(u - 0.75) < 0.05, 0xc0a070, 0.6)
    for lo, hi in ((0.0, 0.13), (0.86, 1.0)):
        p.put((v >= lo) & (v <= hi), metal(Paint(u.shape, BRASS), P, N, 1.0, 0.1).c)
    return p.c


hang('sheath', [KN((0, 0, 0)), KN((-0.012, -0.014, -0.10)), KN((-0.030, -0.024, -0.225))], [(0.023, 0.011), (0.021, 0.010), (0.004, 0.004)], paint_sheath, at(KP), (50, 100), 6, 3, (0.5, -1, 0))
hang('hilt', [KN((-0.002, 0, -0.005)), KN((0.004, 0.002, 0.035)), KN((0.006, -0.004, 0.075)), KN((0.004, -0.012, 0.105)), KN((0.004, -0.013, 0.112))], [(0.012, 0.010), (0.014, 0.012), (0.012, 0.011), (0.018, 0.015), (0.001, 0.001)],
     horn_paint(0.3, 0.6), at(KP), (36, 60), 6, 4, (0.5, -1, 0))

# ---- a bundle of herbs, tied up head down, behind his right hip; a pouch beside it
EP = np.array(surf(np.array(-1.78), np.array(1.045), 0.045))
for i, (dx, dy, l, c) in enumerate(((-0.018, -0.026, 0.150, (0x7d8c4a, 0x3b4722, 0xb9c07a)), (-0.030, 0.012, 0.180, (0x5f7040, 0x2c3619, 0x9dac62)), (0.006, 0.034, 0.140, (0x8c7f9c, 0x4a4058, 0xc8bcd6)))):
    M.lock(f'herb{i}', [EP, EP + np.array([dx * 0.3, dy * 0.3, -0.040]), EP + np.array([dx, dy, -l * 0.65]), EP + np.array([dx * 1.4, dy * 1.4, -l])],
           [(0.010, 0.010), (0.009, 0.009), (0.022, 0.019), (0.001, 0.001)], (0, -1, 0), c, sides=5, segs=4, size=(34, 70), weights=at(EP), mirror=False, seed=i)

result = M.finish()
