"""
Generates the Wizard Body: an old wanderer in a grey robe, with a long beard, a
wide hat whose tall crown has folded over, and a Team-coloured cloak.

    python art/build_wizard.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('wizard')
add = M.add

# ---- colours (sRGB)
GREY = 0x85878a
GREY_IN = 0xa9a69c
GREY_DARK = 0x4b4c50
SILVER = 0xc9c6b8
LEATHER = 0x5a3d28
LEATHER_DARK = 0x33231a
BRASS = 0xb58f4a
HAIR = 0xc9c5bb
HAIR_DARK = 0x77736d
HAIR_LIGHT = 0xf0eee7
SKIN = 0xd6a88a


# ================================================================ the robe
ROBE = profile([
    (0.035, 0.262, 0.232, 0.012), (0.16, 0.250, 0.220, 0.012), (0.40, 0.226, 0.194, 0.010), (0.65, 0.204, 0.170, 0.008),
    (0.90, 0.186, 0.148, 0.006), (1.04, 0.170, 0.132, 0.004), (1.135, 0.146, 0.112, 0.002), (1.17, 0.146, 0.112, 0.002),
    (1.23, 0.162, 0.122, 0.002), (1.34, 0.176, 0.126, 0.004), (1.44, 0.180, 0.116, 0.008), (1.50, 0.160, 0.098, 0.010),
    (1.545, 0.098, 0.074, 0.010), (1.59, 0.056, 0.056, 0.008)])
ROBE_Z = [0.035, 0.17, 0.35, 0.55, 0.76, 0.95, 1.08, 1.15, 1.23, 1.36, 1.47, 1.59]
z_of = lambda v: 0.035 + v * (1.59 - 0.035)
v_of = lambda z: (np.asarray(z) - 0.035) / (1.59 - 0.035)
FOLDS = 9


def fold_angle(u):
    """Uneven folds: the mesh's columns are even in `u`, so they still land on every crest and trough."""
    t = turn(u)
    return t + 0.11 * np.sin(2 * t + 0.6) - 0.06 * np.sin(3 * t)


def opening(z):
    """Half the angle the outer robe stands open at in front, showing the pale one under it."""
    return 0.10 + 0.30 * sm(1.12, 0.0, z)


def robe(u, v, fine):
    z = z_of(v)
    t = fold_angle(u)
    rx, ry, y0 = ROBE(z)
    skirt = sm(1.12, 0.35, z)
    amp = 0.034 * skirt * (0.75 + 0.25 * np.sin(3 * t + 1)) * (1 - 0.55 * sm(0.2, -0.8, np.cos(t)))  # flatter under the cloak
    crest = np.cos(FOLDS * 2 * PI * (u - 0.5) + 0.5 * np.sin(z * 4))
    d = amp * (crest * 0.8 + 0.2 * np.cos(2 * t + 5 * z))
    d = d - 0.012 * skirt * gauss(t, 0.35)
    if fine:
        # Gathers above and below the belt, pulled in to it; cross creases on the chest; the step where the outer robe opens.
        belt = gauss(z - 1.22, 0.085) + gauss(z - 1.05, 0.10)
        d = d + 0.0045 * belt * np.cos(34 * t + 3 * np.sin(5 * t) + 9 * (z - 1.15) * np.sin(3 * t))
        d = d + 0.007 * skirt * noise2(turn(u) * 5, z * 2.2, 11) + 0.004 * noise2(t * 3 + z * 14, z * 6, 5) * sm(1.18, 1.3, z)
        gap = sm(opening(z) + 0.02, opening(z) - 0.02, np.abs(t)) * sm(1.14, 1.10, z)
        d = d - 0.011 * gap + 0.005 * gap * np.cos(26 * t)
    # The hem hangs unevenly, clear of the boots.
    zz = z + sm(0.4, 0.035, z) * (0.045 + 0.016 * np.sin(3 * t + 0.5) + 0.010 * crest)
    return ring(t, rx + d, ry + d, y0, zz)


def paint_robe(u, v, P, N):
    z, t = z_of(v), fold_angle(u)
    p = Paint(u.shape, GREY)
    w = opening(z)
    under = (np.abs(t) < w) & (z < 1.13)
    p.put(under, GREY_IN)
    # A trim down both edges of the opening and round the hem, stitched in silver.
    r = ROBE(z)[0]
    off = (np.abs(t) - w) * r
    trim = (off > 0) & (off < 0.026) & (z < 1.13)
    p.put(trim, GREY_DARK)
    p.put(trim & runes(z / 0.030, off / 0.026, 1), SILVER, 0.8)
    hem = ~under & (z > 0.055) & (z < 0.115)
    p.put(hem, GREY_DARK)
    p.put(hem & runes(u * 46, (z - 0.055) / 0.06), SILVER, 0.75)
    # The chest: a crossed-over front.
    cross = P[..., 0] * 0.9 - (z - 1.17) * 0.42
    p.put((z > 1.17) & (N[..., 1] < 0) & (np.abs(cross + 0.06) < 0.013), GREY_DARK)
    cloth(p, P)
    p.mul(1 - 0.30 * sm(1.10, 0.5, z) * sm(0.3, -1.0, np.cos(FOLDS * 2 * PI * (u - 0.5) + 0.5 * np.sin(z * 4))))
    # Mud and wear up from the ground.
    mud = sm(0.34, 0.03, z + 0.09 * noise2(u * 40, z * 9, 2) + 0.05 * noise2(u * 160, z * 20, 8))
    return p.put(mud, 0x54473a, 0.62).c


add('robe', robe, 36, v_of(ROBE_Z), (560, 470), paint_robe, lambda p: bc.drape_weights(p) if p.z < 1.10 else bc.trunk_weights(p))

# ================================================================ belt, buckle, pouch


def belt(u, v, fine):
    t = turn(u)
    z = 1.153 + 0.046 * (v - 0.5) - 0.012 * np.cos(t)
    bulge = 0.011 + 0.004 * np.sin(PI * v)
    return ring(t, 0.146 + bulge, 0.112 + bulge, 0.002, z)


def paint_leather(u, v, P, N):
    p = Paint(u.shape, LEATHER)
    p.mul(1 + 0.16 * noise(P, 60) + 0.10 * noise(P, 220))
    return p


def paint_belt(u, v, P, N):
    p = paint_leather(u, v, P, N)
    p.put(np.abs(np.abs(v - 0.5) - 0.40) < 0.05, LEATHER_DARK, 0.8)
    p.put((np.abs(np.abs(v - 0.5) - 0.28) < 0.03) & ((u * 110) % 1 < 0.6), 0xb09468, 0.7)
    return p.c


add('belt', belt, 24, 2, (400, 26), paint_belt, bc.trunk_weights)


BUCKLE = (0.0, -0.127, 1.141)


def paint_buckle(u, v, P, N):
    q = np.maximum(np.abs(P[..., 0]) / 0.030, np.abs(P[..., 2] - BUCKLE[2]) / 0.030)
    p = Paint(u.shape, BRASS)
    p.put((q < 0.62), LEATHER_DARK)
    p.put((q < 0.62) & (np.abs(P[..., 2] - BUCKLE[2]) < 0.004), 0xe0c07a)
    p.put((q > 0.80) & (P[..., 2] > BUCKLE[2]), 0xe0c07a, 0.6)
    return p.c


add('buckle', slab(BUCKLE, (0.031, 0.009, 0.031), 7), 8, SLAB_V, (44, 44), paint_buckle, bc.trunk_weights)
POUCH = (0.128, -0.106, 1.075)


def paint_pouch(u, v, P, N):
    p = paint_leather(u, v, P, N)
    dz = P[..., 2] - POUCH[2]
    side = np.hypot(P[..., 0] - POUCH[0], P[..., 1] - POUCH[1] + 0.02)
    p.put(dz > -0.004 - 0.018 * np.cos(side * 40), 0x6f4d33)
    p.put(np.abs(dz + 0.004 + 0.018 * np.cos(side * 40)) < 0.0035, LEATHER_DARK)
    p.put((side < 0.012) & (np.abs(dz + 0.018) < 0.008), BRASS)
    return p.c


add('pouch', slab(POUCH, (0.044, 0.027, 0.052), 3.2, 0.72), 10, [0.05, 0.3, 0.52, 0.76, 1.0], (72, 72), paint_pouch,
    lambda p: {'hips': 0.75, 'thigh_L': 0.25})

# ================================================================ the cloak (Team colour): a mantle and its back
# How the mantle lies at each heading round the neck (0 in front, 180 behind), from the collar out to its hem: (x, y, z).
MANTLE = [
    (0, [(0, -0.066, 1.590), (0, -0.108, 1.545), (0, -0.142, 1.475), (0, -0.152, 1.405)]),
    (35, [(0.042, -0.056, 1.592), (0.082, -0.100, 1.555), (0.124, -0.136, 1.475), (0.140, -0.146, 1.395)]),
    (58, [(0.062, -0.030, 1.596), (0.126, -0.072, 1.586), (0.206, -0.112, 1.532), (0.252, -0.122, 1.420)]),
    (90, [(0.068, 0.008, 1.600), (0.140, 0.008, 1.610), (0.232, 0.004, 1.612), (0.318, 0.000, 1.596)]),
    (122, [(0.060, 0.044, 1.602), (0.126, 0.080, 1.588), (0.206, 0.118, 1.532), (0.252, 0.130, 1.420)]),
    (145, [(0.040, 0.066, 1.604), (0.080, 0.108, 1.560), (0.124, 0.142, 1.480), (0.142, 0.156, 1.385)]),
    (180, [(0, 0.074, 1.606), (0, 0.118, 1.560), (0, 0.150, 1.485), (0, 0.166, 1.385)])]


def _mantle_spline():
    head, rows = [], []
    for deg, pts in MANTLE:
        head.append(deg)
        rows.append(pts)
    for deg, pts in reversed(MANTLE[1:-1]):
        head.append(360 - deg)
        rows.append([(-x, y, z) for x, y, z in pts])
    head.append(360)
    rows.append(MANTLE[0][1])
    return CubicSpline(np.radians(head), np.array(rows, float), bc_type='periodic')


_mantle = _mantle_spline()


def mantle(u, v, fine):
    t = turn(u) % (2 * PI)
    c = _mantle(t)
    # Cubic through the four points of each heading.
    s = v * 3
    l0 = -(s - 1) * (s - 2) * (s - 3) / 6
    l1 = s * (s - 2) * (s - 3) / 2
    l2 = -s * (s - 1) * (s - 3) / 2
    l3 = s * (s - 1) * (s - 2) / 6
    P = c[..., 0, :] * l0[..., None] + c[..., 1, :] * l1[..., None] + c[..., 2, :] * l2[..., None] + c[..., 3, :] * l3[..., None]
    out = xyz(np.sin(t), -np.cos(t), 0.25)
    d = 0.005 * v * np.cos(12 * t + 1.2)
    if fine:
        d = d + 0.007 * v * noise2(np.sin(t) * 7 + 9, np.cos(t) * 7 + v * 1.5, 4) + 0.003 * noise(P, 26)
    return P + out * d[..., None]


def paint_mantle(u, v, P, N):
    p = Paint(u.shape, TEAM)
    band = (v > 0.80) & (v < 0.96)
    p.put(band, TEAM_DARK)
    p.put(band & runes(u * 44, (v - 0.80) / 0.16, 2), TEAM_LIGHT, 0.9)
    p.put(v > 0.975, TEAM_DARK, 0.6)
    return cloth(p, P, 0.06).c


add('mantle', mantle, 32, [0, 0.3, 0.55, 0.8, 1], (500, 120), paint_mantle, mantle_weights, team=True,
    axis=lambda P: np.array([0, 0, 1.40]))

CLOAK = profile([  # z: half width, y in the middle of the back, how far its edges come forward
    (0.09, 0.345, 0.345, 0.165), (0.35, 0.316, 0.312, 0.145), (0.70, 0.274, 0.262, 0.120), (1.00, 0.234, 0.206, 0.088),
    (1.25, 0.206, 0.160, 0.055), (1.42, 0.196, 0.146, 0.040), (1.54, 0.150, 0.112, 0.030)])


def cloak(u, v, fine):
    a = u * 2 - 1
    z = 0.09 + v * 1.45
    w, y, wrap = CLOAK(z)
    skirt = sm(1.45, 0.2, z)
    d = 0.034 * skirt * np.cos(5 * PI * a + 0.35 * np.sin(3 * z)) + 0.004 * np.cos(5 * PI * a)
    if fine:
        d = d + 0.010 * (0.3 + skirt) * noise2(a * 9, z * 1.6, 21) + 0.003 * noise2(a * 24 + z * 3, z * 5, 23)
    # A worn, uneven hem.
    zz = z + sm(0.3, 0.09, z) * (0.018 * np.sin(4 * a + 1) + 0.014 * np.cos(5 * PI * a))
    return xyz(a * w, y - wrap * np.abs(a) ** 2.2 + d, zz)


def paint_cloak(u, v, P, N):
    z = 0.09 + v * 1.45
    a = np.abs(u * 2 - 1)
    p = Paint(u.shape, TEAM)
    w = CLOAK(z)[0]
    edge = (1 - a) * w
    side = (edge > 0.008) & (edge < 0.040) & (z > 0.165)
    hem = (z > 0.115) & (z < 0.165) & (edge > 0.008)
    p.put(side | hem, TEAM_DARK)
    p.put(side & runes(z / 0.036, (edge - 0.008) / 0.032, 1), TEAM_LIGHT, 0.9)
    p.put(hem & runes(u * 17, (z - 0.115) / 0.05), TEAM_LIGHT, 0.9)
    cloth(p, P, 0.06)
    p.mul(1 - 0.28 * sm(1.45, 0.4, z) * sm(0.3, -1.0, np.cos(5 * PI * (u * 2 - 1) + 0.35 * np.sin(3 * z))))
    dirt = sm(0.30, 0.08, z + 0.08 * noise2(u * 18, z * 9, 2) + 0.05 * noise2(u * 70, z * 20, 8))
    return p.put(dirt, 0x5a5148, 0.5).c


add('cloak', cloak, 20, v_of(np.array([0.035, 0.18, 0.38, 0.60, 0.85, 1.1, 1.35, 1.59])), (270, 470), paint_cloak,
    lambda p: bc.drape_weights(p), closed=False, team=True, axis=lambda P: np.array([0, 0, 0.8]))

# ================================================================ sleeves
SLEEVE = profile([  # x: half depth, top, bottom (z from the arm's middle)
    (0.12, 0.048, 0.030, -0.074), (0.20, 0.050, 0.034, -0.072), (0.27, 0.052, 0.042, -0.068), (0.34, 0.056, 0.050, -0.066), (0.46, 0.056, 0.052, -0.064),
    (0.56, 0.062, 0.052, -0.086), (0.66, 0.070, 0.054, -0.138), (0.755, 0.078, 0.058, -0.205)])


def sleeve(u, v, fine):
    # Out along the arm to the cuff (v 0..0.8), then back up inside it.
    out = v < 0.8
    s = np.where(out, v / 0.8, 1 - (v - 0.8) / 0.2 * 0.16)
    x = 0.12 + s * 0.635
    hy, top, bot = SLEEVE(x)
    inset = np.where(out, 0, 0.007 + 0.005 * sm(0.8, 0.9, v))
    ang = u * 2 * PI
    c, sn = np.cos(ang), np.sin(ang)
    mid, half = (top + bot) / 2, (top - bot) / 2
    d = 0.004 * np.cos(5 * ang + 3 * x * 6) * sm(0.45, 0.75, x)
    if fine:
        elbow = gauss(x - 0.49, 0.10) + 0.4
        d = d + 0.0055 * elbow * noise2(x * 42 + 3 * sn, 4 * c + 9, 31) + 0.004 * noise2(ang * 2.5, x * 5, 33) * sm(0.5, 0.7, x)
    # Hanging cloth narrows toward its lower edge.
    hy = hy * (1 - 0.35 * sm(0.0, -1.0, sn) * sm(0.5, 0.75, x))
    slant = 0.030 * sm(0.55, 0.755, x) * sn
    return xyz(x + slant, (hy - inset + d) * c, 1.52 + mid + (half - inset + d) * sn)


def paint_sleeve(u, v, P, N):
    s = v / 0.8
    x = 0.12 + s * 0.635
    p = Paint(u.shape, GREY)
    band = (x > 0.700) & (x < 0.742)
    p.put(band, GREY_DARK)
    p.put(band & runes(u * 15, (x - 0.700) / 0.042), SILVER, 0.8)
    cloth(p, P)
    p.put(v > 0.805, 0x3a3a3f)
    return p.c


SLEEVE_X = np.array([0.12, 0.20, 0.30, 0.40, 0.47, 0.53, 0.61, 0.69, 0.755])
add('sleeve', sleeve, 12, np.concatenate([(SLEEVE_X - 0.12) / 0.635 * 0.8, [0.812, 1.0]]), (190, 300), paint_sleeve, arm_weights, mirror=True)

# The tight sleeve of the shirt under it.


def paint_shirt(u, v, P, N):
    p = Paint(u.shape, 0x5c5550)
    p.mul(1 + 0.22 * np.cos(P[..., 0] * 260) * 0.5)
    p.put(P[..., 0] > 0.772, GREY_DARK)
    return cloth(p, P).c


add('wrist', tube([(0.54, 0, 1.52), (0.64, 0, 1.52), (0.72, 0, 1.522), (0.788, 0, 1.526)],
                  [(0.040, 0.040), (0.037, 0.036), (0.033, 0.030), (0.031, 0.024)], (0, 0, 1)), 8, 3, (72, 72), paint_shirt,
    lambda p: bc.blend({'forearm_L': 1}, {'hand_L': 1}, bc.smooth(0.73, 0.79, p.x)), mirror=True)

# ================================================================ hands: closed on a grip running along Y through GRIP


def paint_hand(u, v, P, N):
    p = Paint(u.shape, SKIN)
    p.mul(1 + 0.06 * noise(P, 90) + 0.05 * noise(P, 300))
    knuckle = gauss(P[..., 0] - (GRIP[0] + 0.012), 0.012) * sm(1.535, 1.55, P[..., 2])
    p.put(knuckle, 0xb87a64, 0.45)
    p.put(noise(P, 130) > 0.72, 0xa87658, 0.4)
    return p.c


M.hands(paint_hand)

# ================================================================ boots and legs


def paint_boot(u, v, P, N):
    p = Paint(u.shape, 0x34271f)
    p.mul(1 + 0.18 * noise(P, 40) + 0.12 * noise(P, 160))
    p.put(P[..., 2] < 0.017, 0x15100d)
    p.put(np.abs(P[..., 2] - 0.019) < 0.0025, 0x7a5f45, 0.6)
    for z in (0.14, 0.27):
        p.put(np.abs(P[..., 2] - z - 0.02 * P[..., 1]) < 0.010, 0x1d1511)
        p.put((np.abs(P[..., 2] - z) < 0.012) & (np.abs(P[..., 0] - 0.142) < 0.02) & (np.abs(P[..., 1]) < 0.016), BRASS)
    p.put(np.abs(P[..., 2] - 0.425) < 0.022, 0x4c3828)
    return p.put(sm(0.13, 0.0, P[..., 2] + 0.03 * noise(P, 50)), 0x5d4d3d, 0.5).c


add('shaft', tube([(0.1, 0.006, 0.055), (0.1, 0.006, 0.12), (0.1, 0.010, 0.28), (0.1, 0.006, 0.45)],
                  [(0.043, 0.050), (0.042, 0.050), (0.054, 0.060), (0.060, 0.064)], (0, 1, 0)), 10, 4, (110, 120), paint_boot, bc.leg_weights, mirror=True)


M.feet(paint_boot)
add('leg', tube([(0.098, 0, 0.98), (0.1, 0, 0.78), (0.1, 0, 0.56), (0.1, 0.004, 0.40)], [(0.066, 0.070), (0.062, 0.066), (0.050, 0.054), (0.046, 0.050)], (0, 1, 0)),
    8, 3, (48, 72), lambda u, v, P, N: cloth(Paint(u.shape, 0x3f3b39), P).c, bc.leg_weights, mirror=True)

# ================================================================ the head
HEAD = profile([  # z: half width, front, back
    (1.54, 0.050, 0.030, 0.060), (1.600, 0.050, 0.052, 0.058), (1.625, 0.050, 0.084, 0.064), (1.650, 0.060, 0.090, 0.080), (1.680, 0.068, 0.090, 0.092),
    (1.710, 0.072, 0.089, 0.100), (1.740, 0.073, 0.091, 0.102), (1.775, 0.068, 0.082, 0.096), (1.800, 0.050, 0.062, 0.075)])
HEAD_ZS = np.array([1.56, 1.61, 1.640, 1.655, 1.667, 1.678, 1.690, 1.702, 1.713, 1.724, 1.734, 1.750, 1.785])
EYE = (0.0315, 1.7085)


def head(u, v, fine):
    z = 1.56 + v * (1.785 - 1.56)
    t = face_angle(u)
    w, f, b = HEAD(z)
    y_r = np.where(np.cos(t) > 0, f, b)
    x = w * np.sin(t)
    y = -y_r * np.cos(t)
    ax = np.abs(x)
    front = sm(0.0, 0.5, np.cos(t))
    d = 0.0
    # A long, slightly hooked nose with its wings.
    k = np.clip((1.727 - z) / (1.727 - 1.672), 0, 1)
    length = 0.043 * np.where(z > 1.672, k ** 0.85, sm(1.6605, 1.672, z)) + 0.004 * gauss(z - 1.703, 0.008)
    d = d + length * gauss(ax, 0.0095 + 0.0055 * k)
    d = d + 0.011 * gauss(ax - 0.0145, 0.0060) * gauss(z - 1.674, 0.007)
    d = d - 0.010 * gauss(ax - 0.030, 0.015) * gauss(z - 1.711, 0.0105)  # eye sockets
    d = d + 0.007 * gauss(z - 1.7285, 0.0075) * sm(0.062, 0.03, ax)  # brow ridge
    d = d + 0.007 * gauss(ax - 0.044, 0.013) * gauss(z - 1.690, 0.011)  # cheekbones
    d = d - 0.006 * gauss(ax - 0.044, 0.014) * gauss(z - 1.662, 0.012)  # hollow cheeks
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0135) ** 2 + ((z - EYE[1]) / 0.0085) ** 2)
        d = d + 0.004 * sm(1.0, 0.2, e) - 0.0022 * gauss(e - 1.12, 0.12)
        # Bags under the eyes, crow's feet, a furrowed forehead and the fold from nose to beard.
        d = d - 0.0018 * gauss(z - (1.6955 + 1.6 * (ax - 0.03) ** 2 * 9), 0.0018) * gauss(ax - 0.032, 0.013)
        for g in (-0.5, 0.0, 0.5):
            d = d - 0.0013 * gauss(z - EYE[1] - g * (ax - 0.045), 0.0013) * gauss(ax - 0.054, 0.007)
        for i, zf in enumerate((1.741, 1.749, 1.757)):
            d = d - 0.0015 * gauss(z - zf - 0.003 * np.cos(ax * 90 + i), 0.0016) * sm(0.055, 0.03, ax)
        d = d - 0.0016 * gauss(ax - 0.006, 0.0014) * gauss(z - 1.734, 0.006)
        d = d - 0.0022 * gauss(ax - (0.021 + (1.678 - z) * 0.75), 0.0025) * sm(1.683, 1.676, z)
        d = d + 0.0012 * noise(xyz(x, y, z), 90)
    return xyz(x * (1 + 0.15 * d * front), y - d * front, z)


def paint_head(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.02
    p = Paint(u.shape, SKIN)
    p.mul(1 + 0.05 * noise(P, 60) + 0.04 * noise(P, 220))
    flush = lambda cx, cz, rx, rz, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), 0xb9604f, a)
    flush(0.0, 1.674, 0.014, 0.012, 0.42)
    flush(0.046, 1.682, 0.016, 0.012, 0.36)
    p.put(front * gauss(x - 0.030, 0.015) * gauss(z - 1.7105, 0.011), 0x84574a, 0.50)
    p.put(front & (np.hypot(x - 0.0095, (z - 1.6665) * 1.3) < 0.0036), 0x4a2a22, 0.9)  # nostrils
    # Eyes: grey-blue, under heavy lids.
    ex, ez = (x - EYE[0]) / 0.0122, (z - EYE[1]) / 0.0062
    lens = front & (np.abs(ez) < 1 - 0.85 * ex ** 2) & (np.abs(ex) < 1.08)
    p.put(lens, 0xeae4da)
    ir = np.hypot(x - EYE[0] + 0.0004, z - EYE[1] - 0.0008) / 0.0054
    p.put(lens & (ir < 1), 0x35505f)
    p.put(lens & (ir < 0.80), 0x6f97ad)
    p.put(lens & (ir < 0.42), 0x0d0f12)
    p.put(lens & (np.hypot(P[..., 0] - np.sign(P[..., 0]) * EYE[0] - 0.0016, z - EYE[1] - 0.0028) < 0.0013), 0xffffff)
    lid = front & (np.abs(ez - (1 - 0.85 * ex ** 2)) < 0.22) & (np.abs(ex) < 1.12)
    p.put(lid, 0x3d241d, 0.95)
    p.put(front & (np.abs(ez + (1 - 0.85 * ex ** 2)) < 0.14) & (np.abs(ex) < 1.0), 0x8a4f44, 0.8)
    # Stubble where the beard starts.
    p.put(front * sm(1.668, 1.655, z + 0.004 * noise(P, 200) - 0.25 * np.clip(x - 0.04, 0, 1)) * sm(0.012, 0.03, x + (1.668 - z)), HAIR, 0.85)
    return p.c


def head_weights(p):
    return bc.trunk_weights(p, neck=(1.55, 1.63))


add('head', head, 24, (HEAD_ZS - 1.56) / (1.785 - 1.56), (330, 250), paint_head, head_weights, ao=0.30)

# ================================================================ beard, moustache, brows and hair


HAIRS = (HAIR, HAIR_DARK, HAIR_LIGHT)


def paint_hair(u, v, P, N, n=60, seed=0.0, dark=0.0):
    p = hair(u.shape, u, v, *HAIRS, n, seed)
    return p.put(1.0, HAIR_DARK, dark) if dark else p


BEARD = profile([  # v from the jaw down to the tip: z, y, half width, half depth
    (0.0, 1.682, -0.020, 0.0715, 0.060), (0.07, 1.660, -0.030, 0.0750, 0.066), (0.16, 1.625, -0.050, 0.0730, 0.066), (0.28, 1.575, -0.088, 0.0730, 0.060),
    (0.42, 1.510, -0.134, 0.0760, 0.048), (0.58, 1.430, -0.170, 0.0740, 0.040), (0.75, 1.340, -0.176, 0.0600, 0.034),
    (0.90, 1.255, -0.168, 0.0370, 0.025), (1.0, 1.185, -0.160, 0.0060, 0.006)])


def beard(u, v, fine):
    z, y, w, h = BEARD(v)
    t = turn(u)
    sway = 0.010 * np.sin(v * 7) * v
    g = 0.14 * np.cos(9 * t + 2.2 * np.sin(v * 6)) * sm(0.10, 0.45, v)
    if fine:
        g = g + 0.10 * noise2(t * 9 + 2 * np.sin(v * 8), v * 4, 41) + 0.05 * noise2(t * 26 + 3 * np.sin(v * 8), v * 6, 43)
    return xyz(sway + w * (1 + g) * np.sin(t), y - h * (1 + g) * np.cos(t), z)


def paint_beard(u, v, P, N):
    p = paint_hair(u, v, P, N, 80, 1.3)
    p.mul(1 - 0.30 * sm(0.10, 0.45, v) * sm(0.4, -1.0, np.cos(9 * turn(u) + 2.2 * np.sin(v * 6))))
    front = np.cos(turn(u)) > 0
    mouth = gauss(P[..., 0], 0.016) * gauss(P[..., 2] - 1.6440, 0.0040) * front
    p.put(sm(0.3, 0.7, mouth), 0x5a2f2a, 0.9)
    return p.put(sm(0.35, 1.0, v), HAIR_LIGHT, 0.25).c


add('beard', beard, 18, [0, 0.07, 0.16, 0.28, 0.42, 0.58, 0.74, 0.88, 1.0], (270, 270), paint_beard, falling(1.42, 1.64), ao=0.7)


def lock(name, path, radii, ref, **k):
    M.lock(name, path, radii, ref, HAIRS, **k)


lock('moustache', [(0.002, -0.106, 1.660), (0.020, -0.110, 1.657), (0.043, -0.101, 1.636), (0.057, -0.106, 1.595), (0.060, -0.140, 1.535), (0.054, -0.180, 1.470)],
     [(0.008, 0.009), (0.013, 0.012), (0.014, 0.012), (0.013, 0.012), (0.010, 0.010), (0.001, 0.001)], (0, -1, 0.2), segs=6, size=(60, 120), seed=2.0)
lock('brow', [(0.008, -0.099, 1.7265), (0.022, -0.103, 1.7310), (0.040, -0.096, 1.7345), (0.056, -0.083, 1.7290), (0.072, -0.074, 1.7180)],
     [(0.0045, 0.005), (0.0068, 0.0075), (0.0066, 0.0075), (0.0050, 0.006), (0.0006, 0.0006)], (0, -1, 0), sides=5, segs=5, size=(40, 60), weights=bc.rigid('head'), seed=4.0)
lock('beard_side', [(0.056, -0.050, 1.640), (0.066, -0.092, 1.585), (0.068, -0.146, 1.500), (0.060, -0.184, 1.400), (0.044, -0.184, 1.300)],
     [(0.016, 0.014), (0.021, 0.020), (0.021, 0.018), (0.016, 0.014), (0.001, 0.001)], (0, -1, 0.3), seed=6.0)
lock('beard_low', [(0.012, -0.186, 1.420), (0.024, -0.200, 1.340), (0.026, -0.190, 1.260), (0.010, -0.176, 1.175)],
     [(0.010, 0.008), (0.018, 0.014), (0.014, 0.012), (0.001, 0.001)], (0, -1, 0), segs=4, size=(44, 72), seed=8.0)
lock('hair_front', [(0.068, -0.026, 1.750), (0.081, -0.028, 1.690), (0.091, -0.044, 1.630), (0.100, -0.096, 1.570), (0.112, -0.142, 1.500), (0.108, -0.164, 1.405)],
     [(0.016, 0.008), (0.025, 0.010), (0.027, 0.010), (0.024, 0.010), (0.018, 0.009), (0.001, 0.001)], (1, -0.9, 0.3), segs=6, size=(56, 130), seed=10.0, root=0.5, grey=0.32)

HAIR_SHELL = profile([  # v from under the hat down: half width, y in the middle of the back
    (0.0, 0.074, 0.100), (0.25, 0.085, 0.116), (0.5, 0.092, 0.126), (0.7, 0.114, 0.164), (0.85, 0.130, 0.190), (1.0, 0.126, 0.200)])


def hair_shell(u, v, fine):
    a = u * 2 - 1
    t = a * math.radians(112)
    clump = np.cos(6 * PI * a + 0.8 * np.sin(v * 5))
    # It rests on the shoulders at the sides and falls down the back between them, in ragged ends.
    bottom = 1.612 - 0.205 * sm(0.80, 0.42, np.abs(a)) - 0.022 * clump
    z = 1.772 + v * (bottom - 1.772)
    w, y = HAIR_SHELL(np.clip((1.772 - z) / 0.37, 0, 1))
    d = 0.007 * sm(0.1, 0.8, v) * clump
    if fine:
        d = d + 0.005 * noise2(a * 26 + 2 * np.sin(v * 5), v * 4, 51) + 0.003 * noise2(a * 70 + 3 * np.sin(v * 5), v * 6, 53)
    return xyz((w + d) * np.sin(t), 0.004 + (y + d) * np.cos(t), z)


add('hair', hair_shell, 18, 5, (250, 170), lambda u, v, P, N: paint_hair(u, v, P, N, 110, 12.0, 0.32).put(sm(0.3, 0.0, v), HAIR_DARK, 0.6).c,
    falling(1.44, 1.62), closed=False, axis=lambda P: np.array([0, 0, 1.6]))

# ================================================================ the hat
# Along v: under the brim from the head out, round its rim, back in on top, then up the cone.
HAT = profile([  # v: radius, height
    (0.0, 0.072, 0.002), (0.20, 0.318, -0.006), (0.235, 0.332, 0.000), (0.25, 0.334, 0.005), (0.27, 0.326, 0.009), (0.38, 0.185, 0.014), (0.45, 0.137, 0.030),
    (0.52, 0.125, 0.085), (0.62, 0.100, 0.175), (0.72, 0.075, 0.270), (0.82, 0.052, 0.375), (0.92, 0.029, 0.490), (1.0, 0.002, 0.595)])
HAT_VS = [0.0, 0.1, 0.2, 0.25, 0.31, 0.38, 0.45, 0.53, 0.61, 0.69, 0.76, 0.83, 0.90, 0.955, 1.0]
HAT_BASE = 1.752
SLUMP = profile([  # up the cone: where its middle has sunk to (x, y, z), how far it is tipped to his right (radians), how flat it lies
    (0.03, 0.0, 0.0, 0.024, 0.0, 1.0), (0.085, -0.012, 0.004, 0.038, 0.36, 0.80), (0.175, -0.092, 0.022, 0.042, 1.20, 0.42), (0.27, -0.190, 0.040, 0.040, 1.50, 0.46),
    (0.375, -0.300, 0.062, 0.022, 1.95, 0.62), (0.49, -0.395, 0.092, -0.048, 2.25, 0.85), (0.595, -0.475, 0.120, -0.085, 1.60, 1.0)])


def hat(u, v, fine):
    t = turn(u)
    r, h = HAT(v)
    brim = sm(0.12, 0.32, r) * (v < 0.46)
    h = h + brim * (0.024 * np.cos(2 * t + 0.4) + 0.013 * np.sin(3 * t) - 0.022)
    r = r * (1 + brim * 0.05 * np.sin(2 * t + 1.1))
    cone = sm(0.05, 0.40, h) * (v > 0.44)
    # Slumped folds up the cone, deeper on one side.
    slump = cone * np.sin(h * 43 + 1.4 * np.sin(t + 0.8)) * (0.6 + 0.4 * np.cos(t - 2.2))
    r = r * (1 + 0.13 * slump * sm(0.58, 0.42, h))
    if fine:
        c = xyz(np.sin(t) * 3, np.cos(t) * 3, h * 26)
        r = r + (v > 0.44) * (0.0045 * noise(c, 1.7) + 0.0018 * noise(c, 5)) * sm(0.0, 0.05, r)
        h = h + (v < 0.46) * brim * (0.004 * noise2(np.sin(t) * 5, np.cos(t) * 5 + r * 20, 61))
    # The crown has given way: it folds over to his right, lies across the brim and hangs its crooked tip past the edge, so the hat is no taller than anyone's head.
    cone = v > 0.44
    x, y, z = r * np.sin(t), -1.08 * r * np.cos(t), h
    bx, by, bz, tilt, flat = SLUMP(np.clip(h, 0.03, 0.595))
    x, y, z = np.where(cone, x * flat * np.cos(tilt) + bx, x), np.where(cone, y + by, y), np.where(cone, x * flat * np.sin(tilt) + bz, z)
    a = math.radians(7)  # pushed back off the brow
    return xyz(x, 0.006 + y * math.cos(a) + z * math.sin(a), HAT_BASE + 0.004 - y * math.sin(a) + z * math.cos(a))


def paint_hat(u, v, P, N):
    p = Paint(u.shape, 0x696b71)
    p.put(sm(0.45, 1.0, v), 0x7a7c80, 0.6)
    cloth(p, P, 0.07, 90)
    p.put((v < 0.235), 0x3d3d42)
    p.put(np.abs(v - 0.295) < 0.004, 0x3f4046, 0.8)  # a row of stitching round the brim
    stain = sm(0.35, 0.9, noise(P, 14) + 0.4 * noise(P, 45))
    p.put(stain * (v > 0.25), 0x4e4a45, 0.45)
    # A patch, sewn on where the first fold wore through.
    a, b = (u - 0.60) / 0.045, (v - 0.665) / 0.042
    sq = np.maximum(np.abs(a + 0.15 * b), np.abs(b - 0.1 * a))
    p.put(sq < 1, 0x7d7059)
    p.put((np.abs(sq - 0.86) < 0.06) & (((a + b) * 5) % 1 < 0.55), 0x2f2b28)
    return p.c


add('hat', hat, 26, HAT_VS, (415, 230), paint_hat, bc.rigid('head'))


def band(u, v, fine):
    s = 0.468 + v * 0.058
    r = hat(u, s, False)
    c = r.mean(axis=1, keepdims=True) if r.ndim == 3 else np.array([0, 0.012, 1.8])
    out = r - np.array([0, 0.014, 0])
    out[..., 2] = 0
    out = out / np.maximum(np.linalg.norm(out, axis=-1, keepdims=True), 1e-9)
    return r + out * (0.0045 + 0.003 * np.sin(PI * v))[..., None]


def paint_band(u, v, P, N):
    p = Paint(u.shape, TEAM)
    p.put(np.abs(v - 0.5) > 0.36, TEAM_DARK)
    p.put(runes(u * 22, v, 1), TEAM_LIGHT, 0.8)
    return p.c


add('band', band, 26, [0, 0.5, 1], (300, 24), paint_band, bc.rigid('head'), team=True)

result = M.finish()
