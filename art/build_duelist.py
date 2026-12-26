"""
Generates the Duelist Body: a masked swashbuckler, cocky and amused, under a tilted cavalier hat with one giant ostrich plume, a
Team-coloured cape on her left shoulder, Team breeches and bucket-topped thigh boots.

    python art/build_duelist.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('duelist')
add = M.add

# ---- colours (sRGB)
PLUM, PLUM_LIGHT, PLUM_DARK = 0x453b49, 0x7a6b7d, 0x231d27
FELT, FELT_LIGHT, FELT_DARK = 0x3f3742, 0x71667a, 0x231d25
CREAM, CREAM_DARK = 0xe9dcc0, 0xa08a6c
PLUME, PLUME_DARK, PLUME_LIGHT = 0xeee2ca, 0xa88f70, 0xfffaee
BOOT, BOOT_DARK, BOOT_LIGHT = 0x7d5238, 0x442b20, 0xb58359
SUEDE = 0xb39a78
BRASS, BRASS_DARK, BRASS_LIGHT = 0xc09448, 0x5c4122, 0xf2d58c
SKIN = 0xecc6ab
HAIRS = (0x3c2826, 0x211518, 0x74493a)


def brass(p, P, N):
    return metal(p, P, N, 0.9, dents=0.6).put(sm(0.3, 1.1, noise(P, 45)), BRASS_DARK, 0.35)


def paint_brass(u, v, P, N):
    return brass(Paint(u.shape, BRASS), P, N).c


def braid(p, mask, s, t, ground=PLUM_DARK, line=BRASS, alpha=0.9):
    """The cast's trim as she wears it: a scrolling vine in brass thread between two cords."""
    p.put(mask, ground)
    p.put(mask & vine(s, np.clip((t - 0.16) / 0.68, 0, 1)) & (t > 0.16) & (t < 0.84), line, alpha)
    return p.put(mask & ((t < 0.11) | (t > 0.89)), line, alpha)


def lace(p, s, t, mask):
    """Bobbin lace over the cream: a darker net, and worked on it in thread a flower in each figure under a fan (`s` counts figures, t 0..1 to the edge)."""
    x, y = (s % 1) * 2 - 1, t * 2 - 1
    net = (np.abs(((s * 6 + t * 4) % 1) - 0.5) < 0.30) & (np.abs(((s * 6 - t * 4) % 1) - 0.5) < 0.30)
    p.put(mask, 0xcdb795).put(mask & net, 0x9b8468, 0.75)
    a, r = np.arctan2(y + 0.15, x), np.hypot(x, y + 0.15)
    flower = r < 0.30 + 0.28 * np.abs(np.cos(2.5 * a))
    fan = (np.abs(np.hypot(x, y + 0.15) - 0.82) < 0.09) & (y > -0.55)
    p.put(mask & (flower | fan), PLUME_LIGHT).put(mask & (r < 0.13), 0x9b8468, 0.8)
    return p.put(mask & flower & (np.abs(np.sin(2.5 * a)) > 0.93), CREAM_DARK, 0.6)


# ================================================================ the doublet: fitted, buttoned, its skirts cut in tabs over the hips
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.88, 0.226, 0.186, 0.002), (0.94, 0.200, 0.162, 0.001), (1.01, 0.166, 0.130, 0.0), (1.07, 0.129, 0.101, 0.0), (1.13, 0.108, 0.085, 0.0), (1.20, 0.111, 0.088, 0.0),
    (1.29, 0.128, 0.097, 0.0), (1.39, 0.147, 0.102, 0.0), (1.47, 0.153, 0.086, 0.004), (1.525, 0.128, 0.064, 0.008), (1.560, 0.056, 0.047, 0.010), (1.590, 0.034, 0.036, 0.008)])
TABS = 8
Z0, Z1 = 0.885, 1.590


def trunk_at(t, z, fine, tabs=1.0):
    rx, ry, y0 = TRUNK(z)
    front = sm(0.0, 0.5, np.cos(t))
    low = sm(1.02, 0.90, z) * tabs
    tab = np.abs(np.sin(TABS / 2 * t))
    d = 0.010 * low * (tab - 0.4)
    if fine:
        d = d - 0.010 * low * sm(0.22, 0.0, tab)
        d = d + 0.004 * noise2(t * 5 + z * 22, z * 16, 3) * gauss(z - 1.12, 0.08)  # drawn in at the waist
        d = d + 0.0035 * gauss((z / 0.041) % 1 - 0.5, 0.20) * gauss(t * rx, 0.007) * sm(1.40, 1.39, z)  # the buttons
        d = d - 0.0030 * gauss(np.abs(t) - 0.55 - 0.5 * (z - 1.13), 0.022) * sm(1.45, 1.42, z)  # the seams
    P = ring(t, rx + d, ry + d, y0, z)
    x = P[..., 0]
    P[..., 1] -= front * (0.036 * gauss(np.abs(x) - 0.062, 0.044) * gauss(z - 1.388, 0.055) + 0.010 * gauss(x, 0.05) * gauss(z - 1.39, 0.05))
    return P


def trunk(u, v, fine):
    t, z = turn(u), Z0 + v * (Z1 - Z0)
    z = z + sm(0.98, 0.88, z) * (0.026 * (1 - np.abs(np.sin(TABS / 2 * t)) ** 0.6) + 0.030 * np.sin(t) ** 2)
    return trunk_at(t, z, fine)


def paint_trunk(u, v, P, N):
    t, z, x = turn(u), P[..., 2], np.abs(P[..., 0])
    front = P[..., 1] < 0
    p = Paint(u.shape, PLUM)
    # A damask, tone on tone, and a dull shine on the bust and the flare of the skirts.
    s = u * 15
    row = (z / 0.062) % 1
    p.put(vine(s + 0.5 * (np.floor(z / 0.062) % 2), row) & (z < 1.47), PLUM_LIGHT, 0.34)
    p.put(sm(0.05, 0.8, N[..., 2]) * (z < 1.46), PLUM_LIGHT, 0.45)
    p.put(sm(-0.1, -0.7, N[..., 2]) * (z > 1.05), PLUM_DARK, 0.45)
    p.put(gauss(np.abs(t) - 0.55 - 0.5 * (z - 1.13), 0.035) * (z < 1.45), PLUM_DARK, 0.6)
    cloth(p, P, 0.06)
    # The tabs of the skirts, bound in braid.
    tab = np.abs(np.sin(TABS / 2 * t))
    e = v * (Z1 - Z0)
    p.put(sm(0.16, 0.02, tab) * (z < 0.99), PLUM_DARK, 0.9)
    braid(p, (e < 0.030), u * 42, e / 0.030)
    # The button band down the front.
    w = P[..., 0]
    band = front & (x < 0.0135) & (z < 1.41)
    p.put(band, PLUM_DARK, 0.75)
    p.put(front & (np.abs(x - 0.0150) < 0.0020) & (z < 1.41), BRASS, 0.85)
    r = np.hypot(w, ((z / 0.041) % 1 - 0.5) * 0.041)
    k = front & (z < 1.405)
    p.put(k & (r < 0.0095), BRASS_DARK).put(k & (r < 0.0080), BRASS).put(k & (np.hypot(w + 0.0020, ((z / 0.041) % 1 - 0.5) * 0.041 - 0.0022) < 0.0032), BRASS_LIGHT)
    for sgn in (-1, 1):  # corded loops from each button
        p.put(front & (np.abs(((z / 0.041) % 1 - 0.5) * 0.041 - 0.16 * (x - 0.016)) < 0.0016) & (x > 0.016) & (x < 0.046) & (z < 1.36) & (z > 1.10), BRASS, 0.75)
    # The open neck: a shirt's lace edge round bare skin.
    edge = x - (z - 1.425) * 0.62
    bare = (front & (edge < 0)) | (z > 1.545)
    p.put(front & (edge < 0.014) & (z > 1.40), CREAM).put(front & (np.abs(edge - 0.008 - 0.002 * np.cos(z * 700)) < 0.0018) & (z > 1.40), CREAM_DARK, 0.7)
    s = skin(Paint(u.shape, SKIN), P, 0.5, 0xc98570)
    s.put(gauss(x, 0.006) * sm(1.50, 1.44, z), 0xb97f6c, 0.45).put(gauss(z - 1.538 - 0.10 * x, 0.004) * sm(0.012, 0.03, x) * sm(0.09, 0.06, x), 0xfbe3cf, 0.5)
    return p.put(bare, s.c).c


def doublet_weights(p):
    """The trunk, its skirts lifted by the thighs a little more than a robe, for they lie close on them."""
    return bc.drape_weights(p, top=1.06, bottom=0.85, amount=0.88) if p.z < 1.10 else bc.trunk_weights(p)


TV = (np.array([0.885, 0.94, 1.01, 1.07, 1.13, 1.21, 1.29, 1.345, 1.39, 1.435, 1.485, 1.53, 1.56, 1.59]) - Z0) / (Z1 - Z0)
add('trunk', trunk, 24, TV, (400, 300), paint_trunk, doublet_weights)


def round_trunk(t, z, off, across, slope):
    """The point `across` metres up over a band lying round the trunk at (t, z), `off` metres out; `slope` = (metres round, metres up) per step along it."""
    n = np.hypot(*slope)
    rx, ry, _ = TRUNK(z)
    r = np.hypot(rx * np.cos(t), ry * np.sin(t))
    tt, zz = t - slope[1] / n * across / r, z + slope[0] / n * across
    P = trunk_at(tt, zz, False, 0.6)
    n2 = xyz(np.sin(tt), -np.cos(tt), 0.0)
    return P + n2 * np.asarray(off)[..., None]


# ---------------------------------------------------------------- the baldric, from her right shoulder to her left hip


def baldric(u, v, fine):
    s = 2 * PI * u
    t, z = -1.30 + s, 1.290 + 0.235 * np.cos(s) - 0.018 * np.sin(s) ** 2
    slope = (np.full_like(u, 0.125), -0.235 * np.sin(s))
    k = (v - 0.5) * 2
    d = 0.011 * (1 - np.abs(k) ** 4) + 0.002
    if fine:
        d = d + 0.0015 * noise2(u * 30, v * 3, 2) - 0.002 * gauss(np.abs(k) - 0.74, 0.08)
    return round_trunk(t, z, d, k * 0.030, slope)


def paint_baldric(u, v, P, N):
    p = Paint(u.shape, BOOT)
    p.put(sm(0.1, 0.8, N[..., 2]), BOOT_LIGHT, 0.4)
    leather(p, P, 0.8)
    p.put(np.abs(v - 0.5) < 0.31, BOOT_DARK, 0.65)
    p.put((np.abs(v - 0.5) < 0.31) & vine(u * 20, (v - 0.19) / 0.62), BRASS, 0.9)
    p.put(np.abs(np.abs(v - 0.5) - 0.34) < 0.025, BRASS, 0.8)
    return p.put(np.abs(v - 0.5) > 0.465, BOOT_DARK, 0.8).c


add('baldric', baldric, 24, [0, 0.12, 0.88, 1.0], (430, 46), paint_baldric, doublet_weights, axis=lambda P: P * np.array([0, 0, 1]))

# ---------------------------------------------------------------- the sword belt, slung low to her left


def belt(u, v, fine):
    t = turn(u)
    z = 1.062 - 0.030 * np.sin(t) - 0.006 * np.cos(t)
    k = (v - 0.5) * 2
    d = 0.013 * (1 - np.abs(k) ** 4) + 0.002
    if fine:
        d = d + 0.0015 * noise2(t * 6, v * 3, 8)
    return round_trunk(t, z, d, k * 0.024, (np.full_like(u, 1.0), np.zeros_like(u)))


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, BOOT), P, 0.8)
    p.put(np.abs(v - 0.5) > 0.44, BOOT_DARK, 0.8)
    p.put(stitches(u * 110, np.abs(v - 0.5) - 0.35, 0.035), CREAM, 0.7)
    stud = np.hypot(((u * 26) % 1 - 0.5) * 0.030, (v - 0.5) * 0.048) < 0.0055
    return p.put(stud, BRASS).put(np.hypot(((u * 26) % 1 - 0.45) * 0.030, (v - 0.57) * 0.048) < 0.0022, BRASS_LIGHT).c


add('belt', belt, 24, [0, 0.14, 0.86, 1.0], (330, 40), paint_belt, doublet_weights, axis=lambda P: P * np.array([0, 0, 1]))


def paint_buckle(u, v, P, N):
    x, z = (P[..., 0] - BX) / 0.037, (P[..., 2] - BZ) / 0.034
    p = brass(Paint(u.shape, BRASS), P, N)
    q = np.maximum(np.abs(x), np.abs(z))
    p.put((q < 0.60) & (q > 0.0), BOOT_DARK).put((np.abs(z) < 0.12) & (x < 0.72) & (x > -0.72), BRASS_LIGHT)
    p.put(np.abs(q - 0.62) < 0.05, 0x3a2716, 0.8).put(np.hypot(np.abs(x) - 0.80, np.abs(z) - 0.80) < 0.13, BRASS_LIGHT)
    return p.c


BX, BZ = -0.012, 1.056
add('buckle', slab((BX, -0.118, BZ), (0.037, 0.016, 0.034), 5.0, -0.08), 8, SLAB_V, (64, 60), paint_buckle, doublet_weights)

# ---------------------------------------------------------------- her left-hand dagger, across the small of her back
DAG = np.array([(-0.215, 0.105, 1.085), (-0.150, 0.150, 1.055), (-0.095, 0.166, 1.030), (0.060, 0.176, 0.965)])


def paint_dagger(u, v, P, N):
    p = Paint(u.shape, BOOT_DARK)
    p.put(np.abs(((v * 34 + u * 2) % 1) - 0.5) < 0.2, BRASS, 0.8)
    b = brass(Paint(u.shape, BRASS), P, N)
    return p.put((v < 0.14) | (v > 0.86), b.c).c


add('dagger_grip', tube([DAG[0] + (DAG[0] - DAG[1]) * 0.10, DAG[0], DAG[0] * 0.8 + DAG[1] * 0.2, DAG[0] * 0.5 + DAG[1] * 0.5, DAG[1]],
                        [(0.002, 0.002), (0.017, 0.017), (0.009, 0.009), (0.013, 0.011), (0.010, 0.010)], (0, 0, 1)), 6, 5, (30, 60), paint_dagger, doublet_weights)
add('dagger_guard', tube([(-0.170, 0.128, 0.990), (-0.152, 0.146, 1.020), (-0.143, 0.152, 1.055), (-0.130, 0.160, 1.088), (-0.140, 0.152, 1.122)],
                         [(0.002, 0.002), (0.009, 0.009), (0.013, 0.010), (0.009, 0.009), (0.002, 0.002)], (0, 1, 0)), 5, 4, (24, 44), paint_brass, doublet_weights)

# ================================================================ breeches (Team colour): full, paned, drawn in at the knee
BREECH = profile([  # z: half width, half depth, x and y of the middle
    (0.52, 0.052, 0.054, 0.100, 0.0), (0.60, 0.064, 0.068, 0.102, -0.003), (0.68, 0.082, 0.090, 0.104, -0.006), (0.78, 0.092, 0.102, 0.104, -0.004), (0.86, 0.086, 0.092, 0.098, 0.0), (0.92, 0.079, 0.080, 0.092, 0.004), (1.00, 0.050, 0.056, 0.072, 0.008)])


def breeches(u, v, fine):
    z = 0.55 + v * 0.45
    rx, ry, cx, cy = BREECH(z)
    t = turn(u)
    d = 0.005 * np.cos(7 * t + 2 * np.sin(z * 9)) * sm(0.55, 0.7, z)
    if fine:
        d = d + 0.005 * noise2(np.sin(t) * 4 + z * 16, np.cos(t) * 4 + z * 5, 13) + 0.004 * np.cos(16 * t) * gauss(z - 0.62, 0.05)
        d = d + 0.003 * noise2(t * 7, z * 7, 15)
    return ring(t, rx + d, ry + d, 0.0, z) + xyz(cx, cy, 0)


def paint_breeches(u, v, P, N):
    t, z = turn(u), P[..., 2]
    p = Paint(u.shape, 0xe2e2e2)
    crease = np.cos(7 * t + 2 * np.sin(z * 9))
    p.put(sm(0.0, -1.0, crease), 0x9a9a9a, 0.55).put(sm(0.3, 1.0, crease), TEAM_LIGHT, 0.5)
    a = np.abs(t - PI / 2) * 0.095  # a band down the outside seam
    band = a < 0.024
    p.put(band, TEAM_DARK).put(band & vine(z / 0.050, (t - PI / 2) * 0.095 / 0.036 + 0.5) & (a < 0.018), TEAM_LIGHT, 0.95)
    p.put(np.abs(a - 0.027) < 0.0025, TEAM_LIGHT, 0.8)
    cloth(p, P, 0.07)
    return p.mul(1 + 0.05 * noise(P, 30)).c


add('breeches', breeches, 14, [0, 0.22, 0.42, 0.62, 0.8, 1.0], (250, 180), paint_breeches, bc.leg_weights, mirror=True, team=True)

# ================================================================ the boots
BUCKET = [  # along it: z, half width, half depth, outward, back
    (0.425, 0.052, 0.060, 0.000, 0.006), (0.500, 0.060, 0.066, 0.000, 0.002), (0.565, 0.088, 0.094, 0.010, 0.0), (0.620, 0.120, 0.128, 0.026, 0.0), (0.672, 0.137, 0.150, 0.036, 0.0),
    (0.676, 0.130, 0.143, 0.036, 0.0), (0.632, 0.108, 0.116, 0.026, 0.0), (0.575, 0.062, 0.066, 0.006, 0.0)]
BK = PchipInterpolator(np.linspace(0, 1, len(BUCKET)), np.array(BUCKET))


def bucket(u, v, fine):
    z, rx, ry, dx, y0 = np.moveaxis(BK(v), -1, 0)
    t = turn(u)
    lip = sm(0.35, 0.62, v) * sm(1.0, 0.72, v)
    d = 0.007 * lip * np.cos(3 * t + 0.6)
    z = z + lip * (0.014 * np.cos(t) + 0.010 * np.cos(2 * t + 0.8))
    if fine:
        d = d + 0.005 * noise2(np.sin(t) * 4 + 9, np.cos(t) * 4 + v * 9, 17) * sm(0, 0.2, v) + 0.005 * np.cos(z * 170 + 2 * np.cos(t)) * sm(0.30, 0.12, v) * (0.6 + 0.4 * np.cos(t))
    P = ring(t, rx + d, ry + d, y0, z)
    P[..., 0] += 0.1 + dx
    return P


def paint_leather(p, u, P, N):
    p.put(sm(0.0, 0.7, N[..., 2]), BOOT_LIGHT, 0.5).put(sm(-0.05, -0.7, N[..., 2]), BOOT_DARK, 0.4)
    return leather(p, P, 0.9)


def paint_bucket(u, v, P, N):
    p = paint_leather(Paint(u.shape, 0x8a5c3e), u, P, N)
    p.put(sm(0.30, 0.55, v) * sm(0.4, 1.0, noise(P, 26)), BOOT_LIGHT, 0.35)
    t = (v - 0.455) / 0.105
    braid(p, (t > 0) & (t < 1), u * 20, np.clip(t, 0, 1), BOOT_DARK)
    p.put(np.abs(v - 0.40) < 0.006, BOOT_DARK, 0.6)
    p.put(np.abs(v - 0.60) < 0.028, BOOT_LIGHT, 0.7)
    q = Paint(u.shape, SUEDE)
    q.mul(1 + 0.12 * noise(P, 50) + 0.06 * noise(P, 200)).mul(1 - 0.45 * sm(0.72, 1.0, v))
    return p.put(v > 0.635, q.c).c


add('bucket', bucket, 18, [0, 1 / 7, 2 / 7, 3 / 7, 4 / 7, 5 / 7, 6 / 7], (330, 190), paint_bucket,
    lambda p: bc.blend({'thigh_L': 1}, {'shin_L': 1}, bc.smooth(0.55, 0.45, p.z)), mirror=True)

SHAFT = tube([(0.1, 0.006, 0.47), (0.1, 0.018, 0.36), (0.1, 0.014, 0.22), (0.1, 0.006, 0.10), (0.1, 0.004, 0.05)],
             [(0.050, 0.056), (0.057, 0.064), (0.046, 0.053), (0.036, 0.044), (0.037, 0.046)], (0, 1, 0))


def shaft(u, v, fine):
    P = SHAFT(u, v, fine)
    if fine:
        z, a = P[..., 2], u * 2 * PI
        fold = np.cos(z * 120 + 2.2 * np.sin(a + 0.5) + 3.0 * noise2(a * 0.8, z * 9, 4)) * (gauss(z - 0.125, 0.035) + 0.5 * gauss(z - 0.43, 0.03)) + 0.25 * noise2(a * 1.5, z * 14, 8)
        c = xyz(0.1, 0.01, z)
        P = P + (P - c) * (0.08 * fold)[..., None]
    return P


def paint_boot(u, v, P, N):
    p = paint_leather(Paint(u.shape, BOOT), u, P, N)
    p.put(P[..., 2] < 0.016, 0x241812)
    p.put((np.abs(P[..., 2] - 0.022) < 0.003), BOOT_LIGHT, 0.6)
    return dirt(p, P, 0.24, 0x4d4034, 0.55).c


add('shaft', shaft, 10, 5, (170, 170), paint_boot, bc.leg_weights, mirror=True)
M.feet(paint_boot, width=0.88, length=1.05, height=0.95, curl=0.012, size=(110, 100))


def paint_flap(u, v, P, N):
    p = paint_leather(Paint(u.shape, 0x6d4a31), u, P, N)
    e = np.minimum(np.minimum(u, 1 - u) * 0.12, np.minimum(v, 1 - v) * 0.09)
    p.put(e < 0.004, BOOT_LIGHT, 0.8).put(np.abs(e - 0.009) < 0.0014, CREAM, 0.6 * 1.0)
    r = np.hypot((u - 0.5) * 0.13, (v - 0.5) * 0.09)
    return p.put(r < 0.016, BRASS).put(r < 0.010, BRASS_DARK).put(r < 0.007, BRASS_LIGHT).c


# The spur leather over the instep, like a butterfly.
add('spur_flap', patch([[(0.060, 0.012, 0.112), (0.070, -0.034, 0.136), (0.1, -0.050, 0.142), (0.130, -0.034, 0.136), (0.140, 0.012, 0.112)],
                        [(0.055, 0.010, 0.084), (0.064, -0.058, 0.104), (0.1, -0.078, 0.112), (0.136, -0.058, 0.104), (0.145, 0.010, 0.084)],
                        [(0.053, 0.004, 0.056), (0.054, -0.066, 0.072), (0.1, -0.108, 0.092), (0.146, -0.066, 0.072), (0.147, 0.004, 0.056)]]),
    6, 2, (80, 50), paint_flap, bc.foot_weights, closed=False, mirror=True, axis=lambda P: np.array([0.1, 0.03, 0.04]))

# ================================================================ the sleeves: a slashed puff over cream linen, a fitted arm
SLEEVE = profile([  # x: half depth, half height, z of its middle
    (0.105, 0.046, 0.050, 1.498), (0.165, 0.066, 0.064, 1.508), (0.235, 0.078, 0.072, 1.514), (0.300, 0.070, 0.066, 1.518), (0.350, 0.046, 0.046, 1.520),
    (0.43, 0.046, 0.046, 1.520), (0.52, 0.042, 0.042, 1.520), (0.66, 0.034, 0.033, 1.520)])
PANES = 7


def sleeve(u, v, fine):
    x = 0.105 + v * 0.555
    hy, hz, cz = SLEEVE(x)
    a = u * 2 * PI
    puff = sm(0.345, 0.27, x)
    d = 0.006 * puff * np.cos(PANES * a)
    if fine:
        d = d + 0.004 * puff * noise2(a * 5, x * 12, 3) + 0.004 * (1 - puff) * noise2(np.cos(a) * 3 + x * 40, np.sin(a) * 3 + 9, 6)
        d = d + 0.004 * gauss(x - 0.350, 0.008) + 0.003 * gauss(x - 0.52, 0.03) * np.cos(x * 260 + 2 * np.sin(a))
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    x, a = P[..., 0], u * 2 * PI
    p = Paint(u.shape, PLUM)
    puff = sm(0.34, 0.29, x)
    c = np.cos(PANES * a)
    p.put(sm(0.0, 0.9, np.sin(a)), PLUM_LIGHT, 0.45)
    low = vine(u * 9 + 0.5 * (np.floor(x / 0.05) % 2), (x / 0.05) % 1) & (x > 0.37)
    p.put(low, PLUM_LIGHT, 0.32)
    k = -0.45 + 5.5 * np.abs(x - 0.235) ** 1.15
    slash = (c < k - 0.02) & (x < 0.33) & (c < -0.05)
    p.put(slash, CREAM).put(slash * sm(-0.55, -1.0, c), PLUME_LIGHT, 0.6).put(slash & (np.abs(((x * 60 + 1.5 * c) % 1) - 0.5) < 0.12), CREAM_DARK, 0.45)
    p.put((np.abs(c - k) < 0.10) & (x < 0.33) & (c < 0.1), BRASS, 0.8)
    p.put(np.abs(x - 0.350) < 0.012, PLUM_DARK, 0.9).put(np.abs(np.abs(x - 0.350) - 0.012) < 0.0025, BRASS, 0.9)
    return cloth(p, P, 0.06).c


add('sleeve', sleeve, 14, (np.array([0.105, 0.165, 0.235, 0.30, 0.350, 0.44, 0.53, 0.66]) - 0.105) / 0.555, (220, 230), paint_sleeve, arm_weights, mirror=True, ao=0.55)

# ---------------------------------------------------------------- lace at the cuff, falling out of the gauntlet glove's flared top


def lace_cuff(u, v, fine):
    a = u * 2 * PI
    r = np.interp(v, [0, 1], [0.034, 0.080])
    ruff = np.cos(9 * a)
    r = r + 0.006 * v * ruff + 0.006 * v * (1 - np.abs(np.sin(4.5 * a)))
    x = 0.655 - 0.095 * v - 0.012 * v * np.abs(np.cos(4.5 * a))
    if fine:
        r = r + 0.003 * v * np.cos(27 * a)
    return xyz(x, r * np.cos(a), 1.52 + r * np.sin(a))


def paint_lace_cuff(u, v, P, N):
    p = Paint(u.shape, CREAM)
    p.mul(0.80 + 0.20 * sm(-1, 0.6, np.cos(18 * PI * u))).put(sm(0.45, 0.0, v), CREAM_DARK, 0.8)
    lace(p, u * 9, (v - 0.45) / 0.50, (v > 0.45) & (v < 0.95))
    return p.put(v > 0.95, PLUME_LIGHT).c


add('lace_cuff', lace_cuff, 18, [0, 0.55, 1.0], (180, 56), paint_lace_cuff, bc.rigid('forearm_L'), mirror=True, axis=lambda P: P * np.array([1, 0, 0]) + np.array([0.02, 0, 1.52]), ao=0.7)


def gauntlet(u, v, fine):
    a = u * 2 * PI
    x = np.interp(v, [0, 0.12, 1], [0.628, 0.606, 0.786])
    r = np.interp(v, [0, 0.12, 0.45, 0.72, 0.85, 1.0], [0.040, 0.064, 0.047, 0.032, 0.029, 0.031])
    x = x - 0.016 * sm(0.4, 0.1, v) * np.sin(a)
    if fine:
        r = r + 0.0025 * noise2(np.cos(a) * 3, np.sin(a) * 3 + x * 30, 6) + 0.002 * np.cos(x * 420) * gauss(x - 0.755, 0.02)
    return xyz(x, r * np.cos(a) * 1.02, 1.52 + 0.003 * sm(0.7, 0.78, x) + r * np.sin(a))


GLOVE = 0x9a7048


def paint_glove(u, v, P, N):
    p = Paint(u.shape, GLOVE)
    p.put(sm(0.0, 0.8, N[..., 2]), 0xc79e6c, 0.5).put(sm(0.0, -0.8, N[..., 2]), BOOT_DARK, 0.3)
    return leather(p, P, 0.7)


def paint_gauntlet(u, v, P, N):
    p = paint_glove(u, v, P, N)
    t = (v - 0.13) / 0.22
    braid(p, (t > 0) & (t < 1), u * 11, np.clip(t, 0, 1), BOOT_DARK)
    p.put(v < 0.12, SUEDE, 0.8)
    return p.put(np.abs(v - 0.74) < 0.035, BOOT_DARK, 0.85).put(np.abs(np.abs(v - 0.74) - 0.035) < 0.008, BRASS, 0.7).c


add('gauntlet', gauntlet, 12, [0, 0.12, 0.45, 0.78, 1.0], (150, 110), paint_gauntlet, wrist_weights, mirror=True)


def paint_hand(u, v, P, N):
    p = paint_glove(u, v, P, N)
    p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.05, BOOT_DARK, 0.4)
    return p.c


M.hands(paint_hand, size=1.02, segs=4)

# ================================================================ the lace collar, falling wide over both shoulders and open in front
COLLAR_IN = np.array([(0.018, -0.070, 1.500), (0.044, -0.062, 1.545), (0.060, -0.022, 1.588), (0.056, 0.036, 1.610), (0.032, 0.066, 1.616), (0.0, 0.074, 1.616)])


def collar(side):
    lift = 0.042 if side > 0 else 0.0  # over the cape on her left
    out = np.array([(0.066, -0.158, 1.392), (0.150, -0.128, 1.462), (0.202, -0.030, 1.576 + lift), (0.186, 0.072, 1.574 + lift), (0.108, 0.140, 1.490 + lift / 3), (0.0, 0.150, 1.462)])
    k = np.linspace(0, 1, len(out))
    A, B = CubicSpline(k, COLLAR_IN), CubicSpline(k, out)

    def fn(u, v, fine):
        s = np.abs(np.sin(PI * 9 * u))
        L = v * (1 - 0.085 * (1 - s ** 0.7) * sm(0.5, 1.0, v))
        P = A(u) * (1 - L)[..., None] + B(u) * L[..., None]
        P[..., 2] += 0.020 * np.sin(PI * L)
        if fine:
            P[..., 2] += 0.004 * np.cos(18 * PI * u) * L + 0.003 * noise2(u * 16, v * 3, 5)
        return P * np.array([side, 1, 1])
    return fn


def paint_collar(u, v, P, N):
    p = Paint(u.shape, CREAM)
    p.mul(0.88 + 0.12 * np.cos(18 * PI * u) * v).put(sm(0.30, 0.0, v), CREAM_DARK, 0.7)
    t = (v - 0.52) / 0.40
    band = (t > 0) & (t < 1)
    lace(p, u * 9, np.clip(t, 0, 1), band)
    p.put((np.abs(v - 0.50) < 0.018), 0xb7a282, 0.8).put(v > 0.945, PLUME_LIGHT, 0.9)
    return cloth(p, P, 0.05).c


for side in (1, -1):
    add('collar_L' if side > 0 else 'collar_r', collar(side), np.linspace(0, 1, 15), [0, 0.5, 1.0], (250, 100), paint_collar, mantle_weights, closed=False,
        axis=lambda P: np.array([0, 0, 1.40]), ao=0.7)

# ================================================================ the cape (Team colour), slung from her left shoulder
CAPE = patch([
    [(0.232, 0.030, 1.535), (0.170, 0.096, 1.540), (0.060, 0.122, 1.530), (-0.050, 0.120, 1.510), (-0.128, 0.104, 1.490)],
    [(0.300, 0.080, 1.330), (0.215, 0.150, 1.330), (0.080, 0.158, 1.330), (-0.050, 0.146, 1.330), (-0.150, 0.130, 1.335)],
    [(0.350, 0.090, 1.050), (0.255, 0.200, 1.050), (0.095, 0.222, 1.050), (-0.050, 0.208, 1.050), (-0.160, 0.178, 1.080)],
    [(0.400, 0.080, 0.730), (0.300, 0.250, 0.730), (0.115, 0.295, 0.730), (-0.050, 0.272, 0.740), (-0.165, 0.226, 0.800)],
    [(0.455, 0.060, 0.400), (0.350, 0.300, 0.330), (0.135, 0.365, 0.300), (-0.040, 0.335, 0.360), (-0.160, 0.275, 0.520)]])
PLEATS = 5.0


def cape_fold(u, v):
    return np.cos(2 * PI * PLEATS * u + 0.9 * np.sin(3.2 * v) + 0.7 * np.sin(5 * u))


def cape(u, v, fine):
    P = CAPE(u, v, fine)
    out = (P - np.array([0.10, -0.10, 0])) * np.array([1, 1, 0])
    out = out / np.linalg.norm(out, axis=-1, keepdims=True)
    f = cape_fold(u, v)
    d = (0.003 + 0.034 * v ** 1.2) * f
    if fine:
        d = d + 0.008 * v * noise2(u * 14, v * 3, 21) + 0.003 * noise2(u * 40 + v * 6, v * 9, 23)
    P = P + out * d[..., None]
    P[..., 2] += 0.030 * sm(0.8, 1.0, v) * f * v
    return P


def paint_cape(u, v, P, N):
    p = Paint(u.shape, 0xdadada)
    f = cape_fold(u, v)
    p.put(sm(0.0, -1.0, f) * sm(0.05, 0.5, v), 0x8e8e8e, 0.55).put(sm(0.3, 1.0, f) * sm(0.05, 0.5, v), TEAM_LIGHT, 0.45)
    w = 0.40 + 0.30 * v  # metres across
    off = np.minimum(np.minimum(u, 1 - u) * w, (1 - v) * 1.20)
    side = np.minimum(u, 1 - u) * w < (1 - v) * 1.20
    t = (off - 0.012) / 0.046
    s = np.where(side, v * 1.20 / 0.095, u * w / 0.095)
    band = (t > 0) & (t < 1)
    p.put(band, TEAM_DARK).put(band & vine(s, np.clip(t, 0, 1)), TEAM_LIGHT, 0.95)
    p.put(np.abs(off - 0.066) < 0.003, TEAM_DARK, 0.9).put(off < 0.006, 0x8a8a8a, 0.9)
    cloth(p, P, 0.07)
    return dirt(p, P, 0.50, 0x7a7068, 0.35).c


cape_axis = lambda P: P * np.array([0, 0, 1]) + np.array([0.10, -0.15, 0])
add('cape', cape, 20, [0, 0.10, 0.25, 0.42, 0.58, 0.74, 0.88, 1.0], (380, 400), paint_cape, robe_weights, closed=False, team=True, axis=cape_axis)


def drape(u, v, fine):
    """The cape's fall over the shoulder: a flaring cap round the upper arm, from under the collar halfway to the elbow, open below."""
    a = (u - 0.5) * 2 * 2.25
    f = np.cos(4.5 * a + 0.5)
    r = 0.088 + 0.058 * v ** 1.1 + 0.016 * np.sin(PI * v) * sm(0.0, 0.8, a) + 0.007 * v ** 2 * f  # fuller behind, over the puff of the sleeve
    x = 0.100 + (0.265 + 0.014 * f * v) * v - 0.055 * v * np.abs(u - 0.5) * 2 + 0.020 * v * np.sin(a)
    if fine:
        r = r + 0.004 * v * noise2(a * 4, v * 4, 31) + 0.002 * noise2(a * 10, v * 9, 33)
    return xyz(x, r * np.sin(a) * 1.08, 1.514 + r * np.cos(a))


def paint_drape(u, v, P, N):
    f = np.cos(4.5 * (u - 0.5) * 4.5 + 0.5)
    p = Paint(u.shape, 0xdadada)
    p.put(sm(0.0, -1.0, f) * sm(0.05, 0.6, v), 0x8e8e8e, 0.5).put(sm(0.3, 1.0, f) * sm(0.05, 0.6, v), TEAM_LIGHT, 0.45)
    t = (0.955 - v) / 0.165
    band = (t > 0) & (t < 1)
    p.put(band, TEAM_DARK).put(band & vine(u * 6, np.clip(t, 0, 1)), TEAM_LIGHT, 0.95)
    p.put(np.abs(v - 0.760) < 0.012, TEAM_DARK, 0.9).put(v > 0.975, 0x8a8a8a, 0.9)
    return cloth(p, P, 0.07).c


add('drape', drape, 16, [0, 0.25, 0.5, 0.75, 1.0], (240, 130), paint_drape, arm_weights, closed=False, team=True, axis=lambda P: P * np.array([1, 0, 0]) + np.array([0, 0.0, 1.50]))

# The clasp: a brass sunburst at the point of her left collar, with two cords.
CL = np.array([0.112, -0.132, 1.448])


def clasp(u, v, fine):
    a = turn(u)
    k = np.interp(v, [0, 0.35, 0.6, 1.0], [1.0, 0.95, 0.62, 0.0]) * (1 + 0.10 * np.cos(10 * a) * (v < 0.5))
    h = np.interp(v, [0, 0.35, 0.6, 1.0], [0.010, -0.004, -0.008, -0.018])
    n = np.array([0.42, -0.86, 0.28])
    e1, e2 = np.array([0.90, 0.44, 0.0]), np.array([-0.12, 0.25, 0.96])
    return CL + e1 * (0.031 * k * np.cos(a))[..., None] + e2 * (0.031 * k * np.sin(a))[..., None] - n * (h * 1.0)[..., None]


def paint_clasp(u, v, P, N):
    p = brass(Paint(u.shape, BRASS), P, N)
    p.put((v < 0.55) & (np.cos(turn(u) * 10) < -0.3), BRASS_DARK, 0.7).put(np.abs(v - 0.60) < 0.035, 0x3a2716)
    return p.put(v > 0.64, 0x7a2a3a).put((v > 0.70) & (np.abs(u - 0.70) < 0.12), 0xe89aa0, 0.8).c


add('clasp', clasp, 12, [0, 0.35, 0.6, 1.0], (70, 50), paint_clasp, bc.rigid('spine'), axis=lambda P: np.array([0.05, 0.05, 1.42]), ao=0.4)

# ================================================================ the head
HEAD_ROWS = [
    (1.545, 0.041, 0.038, 0.046), (1.590, 0.038, 0.038, 0.047), (1.606, 0.036, 0.047, 0.050), (1.614, 0.026, 0.073, 0.053), (1.622, 0.029, 0.082, 0.058), (1.638, 0.043, 0.0845, 0.070),
    (1.658, 0.0555, 0.085, 0.082), (1.685, 0.0660, 0.086, 0.092), (1.710, 0.0710, 0.087, 0.096), (1.740, 0.0725, 0.088, 0.098), (1.775, 0.066, 0.080, 0.090), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0325, 1.7060)
EYE_SIZE = (0.0185, 0.0125)
TILT, OPEN = 0.16, 0.44
MOUTH = 1.6480


def mask_edge(ax, z):
    """How far inside the domino a point is (metres; under 0 is skin)."""
    top = np.interp(ax, [0, 0.012, 0.034, 0.060, 0.090], [1.7290, 1.7340, 1.7400, 1.7480, 1.7600])
    low = np.interp(ax, [0, 0.010, 0.020, 0.034, 0.050, 0.066, 0.090], [1.6900, 1.6880, 1.6840, 1.6815, 1.6880, 1.7080, 1.7350])
    return np.minimum(top - z, z - low)


def eye_hole(ax, z):
    ex = ((ax - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (ax - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    return ex, ez, np.hypot(ex / 1.28, ez / 1.10 * (1 + 0.25 * np.abs(ex)))


def relief(ax, z, front, fine):
    k = np.clip((1.720 - z) / (1.720 - 1.6765), 0, 1)
    d = (0.0205 * np.where(z > 1.6765, k ** 1.15, sm(1.6600, 1.6775, z)) + 0.0022 * gauss(z - 1.6785, 0.005)) * gauss(ax, 0.0058 + 0.0026 * k)
    d = d + 0.0032 * gauss(ax - 0.0082, 0.0036) * gauss(z - 1.6735, 0.004)
    d = d - 0.0070 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7060, 0.0135)
    d = d + 0.0075 * gauss(ax - 0.0450, 0.0140) * gauss(z - 1.6820, 0.0105)
    d = d - 0.0022 * gauss(ax - 0.0390, 0.0120) * gauss(z - 1.6580, 0.0110)
    d = d + 0.0060 * gauss(ax, 0.0165) * gauss(z - MOUTH - 0.0042, 0.0042) + 0.0080 * gauss(ax, 0.0155) * gauss(z - MOUTH + 0.0056, 0.0048)
    d = d - 0.0038 * gauss(ax, 0.012) * gauss(z - 1.6355, 0.0035) + 0.0050 * gauss(ax, 0.0110) * gauss(z - 1.6225, 0.0065)
    if fine:
        ex, ez, hole = eye_hole(ax, z)
        d = d + 0.0030 * sm(-0.0008, 0.0010, mask_edge(ax, z)) * sm(0.96, 1.06, hole)
        d = d + 0.0045 * sm(1.05, 0.2, np.hypot(ex, ez))
        d = d - 0.0030 * gauss(z - MOUTH - 0.10 * np.clip(ax - 0.008, 0, 1), 0.0011) * sm(0.025, 0.019, ax)
        d = d - 0.0022 * gauss(ax - 0.0265, 0.0022) * gauss(z - 1.6515, 0.0040)  # the dimples of a smile
        d = d - 0.0011 * gauss(ax, 0.0020) * gauss(z - 1.6600, 0.0035)
    return d


def paint_head(u, v, P, N):
    X, z = P[..., 0], P[..., 2]
    x = np.abs(X)
    front = P[..., 1] < -0.02
    p = skin(Paint(u.shape, SKIN), P, 0.45, 0xc98570)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.043, 1.671, 0.013, 0.009, 0xd98873, 0.55)  # a flush on the cheeks
    shade(0.046, 1.656, 0.011, 0.010, 0xb98673, 0.40)
    shade(0.0, 1.680, 0.0030, 0.010, 0xffeedd, 0.55)
    p.put(front * gauss(x, 0.011) * gauss(z - 1.6675, 0.0050), 0xffc9a6, 0.8)  # the underside of the nose, which the game's light leaves dark
    shade(0.0, 1.6345, 0.012, 0.003, 0xb07c69, 0.50)
    shade(0.0, 1.6225, 0.008, 0.005, 0xfbdfca, 0.45)
    shade(0.0265, 1.6515, 0.0020, 0.0040, 0xa86a58, 0.55)
    p.put(sm(1.616, 1.604, z) * sm(1.555, 1.590, z), 0xb48772, 0.55)
    p.put(front & (np.hypot(x - 0.0050, (z - 1.6700) * 1.7) < 0.0016), 0x8a5044, 0.7)
    # The domino: black satin, a dull sheen across it, piped along its edges.
    e = mask_edge(x, z)
    inside = P[..., 1] < 0.03
    ex, ez, hole = eye_hole(x, z)
    p.put(inside & (e > -0.0022) & (e <= 0) , 0x9a6a58, 0.55)
    dom = inside & (e > 0) & (hole > 1)
    p.put(dom, 0x2a2430)
    p.put(dom * gauss(z - 1.7275 - 0.10 * x, 0.0050) * sm(0.062, 0.03, x), 0x6b5f78, 0.65)
    p.put(dom * gauss(x - 0.045, 0.012) * gauss(z - 1.6900, 0.0040), 0x6b5f78, 0.65)
    p.put(dom & (e < 0.0018), 0xa07d48, 0.95)
    p.put(dom & (hole < 1.13), 0x15101a)
    # The eyes in it: pale round the lids, so that they shine out of the mask.
    p.put(inside & (hole <= 1), 0xd2a48e)
    p.put(inside & (hole <= 1) & (ez > 0.3), 0x8c5b56, 0.55)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x5fc08a, rim=0x1f4a3a, white=0xfbf5ea, lid=0x140d12, look=0.0012, tilt=TILT, open_=OPEN)
    lid = 1 - 0.85 * ex ** 2
    edge = np.where(ex < 0.85, OPEN * lid, OPEN * (1 - 0.85 * 0.7225) + 0.8 * (ex - 0.85))
    thick = np.interp(ex, [-1.10, -0.6, 0.3, 0.95, 1.45], [0.05, 0.14, 0.24, 0.34, 0.0])
    p.put(front & (ex > -1.10) & (ex < 1.45) & (ez > edge - 0.06) & (ez < edge + thick), 0x140d12, 0.97)
    # A full mouth, smiling, more on her left.
    curve = 0.140 * np.clip(x - 0.006, 0, 1) + np.where(X > 0, 0.20, 0.0) * np.clip(x - 0.010, 0, 1)
    m = MOUTH + curve + 0.0006 * np.cos(X * 420) * (x < 0.015)
    half = 0.0215
    up = 0.0080 * np.clip(1 - (x / half) ** 1.7, 0, 1) * (1 - 0.24 * gauss(x, 0.0034))
    lo = 0.0104 * np.clip(1 - (x / (half * 0.96)) ** 2.6, 0, 1)
    lips = front & (z < m + up) & (z > m - lo) & (x < half)
    p.put(lips, 0xb83e46).put(lips * sm(m, m + 0.004, z), 0x8e2b38, 0.7).put(lips * gauss(z - m + 0.0050, 0.0018) * gauss(x - 0.002, 0.0085), 0xf0a49c, 0.8)
    p.put(front & (np.abs(z - m) < 0.0009) & (x < half + 0.0022), 0x3a0f16, 0.95)
    p.put(front & (np.hypot(X - 0.0270, z - 1.6400) < 0.0017), 0x3a2220, 0.95)  # the beauty spot
    return p.c


HEAD_ZS = np.array([1.55, 1.592, 1.606, 1.6135, 1.622, 1.631, 1.6365, 1.6425, 1.6480, 1.652, 1.659, 1.6665, 1.673, 1.679, 1.692, 1.706, 1.722, 1.785])
add('head', skull(HEAD_ROWS, relief, 1.55, 1.785), 24, (HEAD_ZS - 1.55) / 0.235, (400, 270), paint_head, bc.rigid('head'), ao=0.22, bump=0.5)

# A velvet ribbon round her throat, with a drop of brass.
add('choker', lambda u, v, f: ring(turn(u), 0.0445 + 0.0030 * np.sin(PI * v), 0.0475 + 0.0030 * np.sin(PI * v), 0.007, 1.571 + 0.017 * v - 0.006 * np.cos(turn(u))), 12, [0, 0.5, 1.0], (110, 14),
    lambda u, v, P, N: Paint(u.shape, 0x5e2432).put(np.hypot((u - 0.5) * 0.25, (v - 0.5) * 0.016) < 0.0062, BRASS_LIGHT).put(np.abs(v - 0.5) > 0.42, 0x2f121b, 0.8).c, lambda p: bc.trunk_weights(p), ao=0.4)

# ================================================================ dark hair, drawn back over the ears and tied low, curls beside the neck
RIGID = bc.rigid('head')
HAIR_RINGS = profile([(1.592, 0.050, 0.048, 0.058), (1.630, 0.068, 0.076, 0.034), (1.670, 0.079, 0.092, 0.020), (1.720, 0.083, 0.100, 0.012), (1.790, 0.078, 0.094, 0.008)])


def hair_shell(u, v, fine):
    t = 1.02 + u * (2 * PI - 2.04)
    a = np.abs(t - PI)
    low = 1.592 + np.interp(a, [0, 0.9, 1.35, 1.70, 1.95, 2.12], [0.0, 0.004, 0.026, 0.055, 0.085, 0.130])
    z = 1.790 + v * (low - 1.790)
    rx, ry, y0 = HAIR_RINGS(z)
    d = 0.006 * np.cos(9 * t) * v - 0.010 * sm(1.98, 2.12, a)
    if fine:
        d = d + 0.0045 * strand_noise(u + 0.10 * np.abs(u - 0.5) * v, v, 60, 2.0)
    return ring(t, rx + d, ry + d, y0, z)


add('hair', hair_shell, [0, 0.06, 0.14, 0.24, 0.37, 0.5, 0.63, 0.76, 0.86, 0.94, 1.0], [0, 0.4, 0.75, 1.0], (240, 90), strands(*HAIRS, 3.0, 60, 0.3), RIGID, closed=False,
    axis=lambda P: np.array([0, 0.01, 1.70]), ao=0.6)


def curl(path, radii, turns, wide, phase=0.0):
    """A ringlet: a tube winding round `path`, `wide` metres off it."""
    t = np.linspace(0, 1, len(path))
    c = CubicSpline(t, np.array(path, float))
    k = np.linspace(0, 1, 40)
    a = phase + 2 * PI * turns * k
    w = wide * np.sin(PI * np.clip(k * 0.9 + 0.08, 0, 1)) ** 0.6
    pts = c(k) + np.stack([w * np.cos(a), w * np.sin(a), 0 * k], -1)
    return tube(pts, [tuple(r) for r in PchipInterpolator(t, np.array(radii, float))(k)], (0, -1, 0.1), ridges=0.12, n_ridges=3)


def paint_curl(turns, seed, twist=1.0):
    f = strands(*HAIRS, seed, 14, 0.25)

    def paint(u, v, P, N):
        p = Paint(u.shape, 0)
        p.c = f(u, v, P, N)
        return p.put(sm(0.25, 1.0, N[..., 2] * 0.6 - N[..., 1] * 0.7), 0x8f5c48, 0.45).put(sm(0.45, 1.0, np.cos(2 * PI * (v * turns * 4 + u))), 0xa56d54, 0.28 * twist).put(sm(-0.6, -1.0, np.cos(2 * PI * (v * turns * 4 + u))), HAIRS[1], 0.30 * twist).c
    return paint


# Each a pair of strands wound round one another.
R = [(0.006, 0.006), (0.013, 0.012), (0.0145, 0.0135), (0.0145, 0.0135), (0.011, 0.010), (0.0008, 0.0008)]
DOWN_R = [(-0.066, -0.034, 1.735), (-0.074, -0.034, 1.670), (-0.082, -0.050, 1.605), (-0.090, -0.098, 1.535), (-0.090, -0.138, 1.455), (-0.078, -0.152, 1.370)]
DOWN_L = [(0.066, -0.030, 1.735), (0.074, -0.030, 1.675), (0.082, -0.040, 1.625), (0.090, -0.072, 1.575), (0.088, -0.108, 1.530), (0.080, -0.126, 1.475)]
for i in (0, 1):
    add(f'curl_R{i}', curl(DOWN_R, R, 2.6, 0.0105, PI * i), 5, 14, (46, 180), paint_curl(2.6, 5.0 + i), falling(1.50, 1.62), ao=0.5)
    add(f'curl_L{i}', curl(DOWN_L, R, 2.0, 0.0105, 2.0 + PI * i), 5, 11, (46, 130), paint_curl(2.0, 7.0 + i), falling(1.50, 1.62), ao=0.5)
add('tail', curl([(0.0, 0.080, 1.628), (-0.012, 0.135, 1.606), (-0.030, 0.178, 1.530), (-0.044, 0.186, 1.430), (-0.040, 0.176, 1.310)],
                 [(0.022, 0.020), (0.030, 0.028), (0.044, 0.034), (0.036, 0.028), (0.001, 0.001)], 1.5, 0.016, 1.0), 7, 10, (100, 170), paint_curl(1.5, 9.0, 0.0), falling(1.46, 1.62), ao=0.6)
bow = [[(0.0, 0.128, 1.640), (0.040, 0.112, 1.662), (0.082, 0.116, 1.640)], [(0.0, 0.142, 1.618), (0.042, 0.146, 1.622), (0.088, 0.124, 1.606)], [(0.0, 0.134, 1.594), (0.034, 0.122, 1.582), (0.064, 0.112, 1.560)]]
add('bow', patch(bow), 3, 2, (50, 40), lambda u, v, P, N: cloth(Paint(u.shape, 0x7c3140).mul(0.75 + 0.35 * np.sin(v * PI) - 0.3 * gauss(u, 0.25)).put(np.minimum(v, 1 - v) < 0.07, BRASS, 0.7), P).c,
    RIGID, closed=False, mirror=True, axis=lambda P: np.array([0, 0, 1.61]), ao=0.5)

# ================================================================ the cavalier hat: tilted down to her left, the brim pinned up on her right
LEAN = -0.10
HV = [0, 0.18, 0.36, 0.42, 0.56, 0.70, 0.84, 0.92, 1.0]
BRIM = lambda v: np.interp(v, [0, 0.36, 0.42, 0.70], [0.0, 1.0, 1.0, 0.0])
CROWN = profile([(0.70, 1.02, 0.0, 0.0), (0.76, 0.97, 0.026, 0.0), (0.84, 0.94, 0.052, 0.0), (0.90, 0.84, 0.066, 0.0), (0.95, 0.52, 0.066, 0.0), (1.0, 0.0, 0.058, 0.0)])  # of the foot's radius, height


def lean(P, about=1.770):
    x, h = P[..., 0].copy(), P[..., 2] - about
    P[..., 0] = x * math.cos(LEAN) - h * math.sin(LEAN)
    P[..., 2] = about + x * math.sin(LEAN) + h * math.cos(LEAN)
    return P


def around_(t, at, w):
    d = (t - at + PI) % (2 * PI) - PI
    return gauss(d, w)


def brim_at(t, k):
    """Of the brim at angle t, k of the way out: (how far out from the crown, how high)."""
    pin = around_(t, -1.20, 0.72)
    reach = 0.200 + 0.040 * np.sin(t) + 0.025 * around_(t, PI - 0.3, 0.9) - 0.030 * around_(t, 0, 0.7) - 0.075 * pin
    z = pin * (0.062 * k ** 1.7) + k ** 2 * (0.052 * around_(t, 0.85, 0.80) - 0.034 * around_(t, 2.2, 0.8) + 0.010 * np.cos(3 * t + 0.5))
    return reach * k * (1 - 0.25 * pin * k), z - 0.010 * np.sin(PI * k)


def hat(u, v, fine):
    t = turn(u)
    k = BRIM(v)
    out, h = brim_at(t, k)
    r, up, _ = CROWN(v)
    r = np.where(v < 0.70, 1.02, r)
    up = np.where(v < 0.70, 0.0, up)
    z = 1.7655 + h + up + np.where(v < 0.39, -0.007 * sm(0, 0.1, v), 0.0)
    if fine:
        z = z + k * (0.003 * noise2(np.sin(t) * 5, np.cos(t) * 5 + k * 3, 61) + 0.004 * k * np.cos(11 * t + 3 * k))
        z = z - 0.003 * gauss(v - 0.72, 0.02)
    z = z - 0.012 * sm(0.88, 1.0, v) * gauss(np.sin(t), 0.5) * (v < 0.99)
    return lean(ring(t, 0.092 * r + out, 0.112 * r + out, 0.006, z))


def paint_hat(u, v, P, N):
    k = BRIM(v)
    p = Paint(u.shape, FELT)
    p.put(sm(0.3, 1.0, N[..., 2]) * (0.5 + 0.5 * noise(P, 12)), FELT_LIGHT, 0.55)
    p.mul(1 + 0.10 * noise(P, 130) + 0.10 * noise(P, 20)).put(sm(0.8, 1.2, noise(P, 28)), 0x9a8b93, 0.35)
    top = v > 0.39
    t = (0.97 - k) / 0.21
    braid(p, top & (v < 0.70) & (t > 0) & (t < 1), u * 34, np.clip(t, 0, 1), FELT_DARK, BRASS)
    under = Paint(u.shape, 0xdcb6a2)  # lined in dusty silk, light, so the face under it is not lost
    under.mul(1 + 0.10 * np.cos(u * 2 * PI * 40) + 0.06 * noise(P, 60)).put(sm(0.35, 0.0, k), 0x8a6660, 0.5)
    p.put(~top, under.c).put((k > 0.965) & (v < 0.72), BRASS, 0.9)
    s = (v - 0.705) / 0.115  # the band
    band = (s > 0) & (s < 1)
    p.put(band, 0x7c3140).put(band & knot(u * 24, np.clip(s, 0, 1)), BRASS, 0.85).put(np.abs(s) < 0.10, FELT_DARK, 0.8).put(np.abs(s - 1) < 0.10, FELT_DARK, 0.8)
    return p.c


add('hat', hat, 26, HV, (430, 220), paint_hat, RIGID, axis=lambda P: P * np.array([0.3, 0.3, 0]) + np.array([0, 0, 1.768]), ao=0.5)

# ================================================================ one giant plume, back and down behind her right shoulder, its edge notched
RIB = CubicSpline(np.linspace(0, 1, 8), np.array([(-0.092, -0.036, 1.800), (-0.175, 0.060, 1.824), (-0.300, 0.165, 1.792), (-0.400, 0.250, 1.690), (-0.448, 0.320, 1.540),
                                                  (-0.425, 0.345, 1.370), (-0.365, 0.325, 1.235), (-0.270, 0.275, 1.190)]))
WIDE = PchipInterpolator([0, 0.08, 0.25, 0.45, 0.65, 0.85, 1.0], [(0.006, 0.006), (0.030, 0.030), (0.078, 0.080), (0.135, 0.110), (0.160, 0.120), (0.125, 0.095), (0.022, 0.022)])
NOTCH = 9
PLANE = np.array([0.55, 0.835, 0.0])


def barbs(v, side):
    """The vane's width: tufts that widen toward the tip and break off."""
    q = v * NOTCH + (0.45 if side > 0 else 0.0)
    f = q - np.floor(q)
    saw = np.where(f < 0.84, f / 0.84, (1 - f) / 0.16)
    return 1 - (0.46 if side > 0 else 0.38) * (1 - saw ** 0.9) * sm(0.06, 0.25, v)


def plume_at(lift, size, turned=0.0):
    c, s_ = math.cos(turned), math.sin(turned)
    def plume(u, v, fine):
        a = RIB(v, 1)
        a = a / np.linalg.norm(a, axis=-1, keepdims=True)
        n = np.cross(PLANE, a)
        n = n / np.linalg.norm(n, axis=-1, keepdims=True)
        b = PLANE * c + n * s_  # turned about the rib
        n = n * c - PLANE * s_
        s = (u - 0.5) * 2
        W = WIDE(v) * (sm(0.04, 0.30, v)[..., None] if turned else 1.0)
        w = np.where(s > 0, W[..., 0] * barbs(v, 1), W[..., 1] * barbs(v, -1)) * size
        k = np.abs(s)
        out = np.sign(s) * w * (k - 0.10 * k ** 3)
        curl_ = 0.60 * w * k ** 1.6  # the barbs curl over at their ends
        if fine:
            curl_ = curl_ + 0.0035 * noise2(v * 150, k * 2.0, 5) * k + 0.006 * np.cos(2 * PI * NOTCH * v) * k * (1 - k)
        P = RIB(v) + n * out[..., None] + b * (curl_ + lift)[..., None] + a * (0.55 * w * k ** 1.3)[..., None]
        P[..., 2] = np.where(P[..., 2] > 1.826, 1.826 + 0.10 * (P[..., 2] - 1.826), P[..., 2])
        return P
    return plume


def paint_plume(u, v, P, N):
    k = np.abs(u - 0.5) * 2
    p = Paint(u.shape, PLUME)
    f = noise2(v * 130, k * 1.6, 7) + 0.6 * noise2(v * 330, k * 3, 9)
    p.put(sm(0.1, 1.1, -f) * sm(0.02, 0.2, k), PLUME_DARK, 0.34).put(sm(0.1, 1.0, f), PLUME_LIGHT, 0.8)
    side = np.where(u > 0.5, 0.45, 0.0)
    q = (v * NOTCH + side) % 1
    p.put(sm(0.72, 1.0, q) * sm(0.15, 0.7, k) + sm(0.12, 0.0, q) * sm(0.15, 0.7, k), PLUME_DARK, 0.30)
    p.put(gauss(k, 0.10), PLUME_DARK, 0.55).put(k < 0.035, 0xfff4da)
    return p.put(sm(0.7, 1.0, k), PLUME_LIGHT, 0.35).c


pv = sorted({0.0, 0.05, 1.0} | {round((i + f) / NOTCH, 4) for i in range(1, NOTCH) for f in (0.0, 0.39, 0.84)} | {round((i + f) / NOTCH, 4) for i in (0,) for f in (0.84,)} | {0.945, 0.975})
add('plume', plume_at(0.0, 1.0), [0, 0.2, 0.5, 0.8, 1.0], pv, (170, 400), paint_plume, RIGID, closed=False, ao=0.35, axis=lambda P: P + PLANE)
add('plume_under', plume_at(0.0, 0.72, 1.15), [0, 0.5, 1.0], [0, 0.08, 0.2, 0.32, 0.40, 0.44, 0.54, 0.60, 0.64, 0.75, 0.80, 0.85, 0.93, 1.0], (110, 260), paint_plume, RIGID, closed=False, ao=0.35, axis=lambda P: P + PLANE)


# The jewel that pins the brim and the plume.
def paint_jewel(u, v, P, N):
    p = brass(Paint(u.shape, BRASS), P, N)
    return p.put(v > 0.80, 0x7a2a3a).put((v > 0.86) & (P[..., 2] > 1.802), 0xf0a0a0, 0.8).c


add('jewel', slab((-0.092, -0.050, 1.800), (0.021, 0.013, 0.021), 2.4, -1.1), 8, SLAB_V, (44, 40), paint_jewel, RIGID, ao=0.2)

result = M.finish()
