"""
Generates the Croc Body, "the River Judge": an ancient crocodile priest of a drowned temple. A long broad snout with interlocking
teeth under a wide striped nemes, a heavy tail with a double row of ridge plates, a layered bead collar, a winged scarab at the belt
and a pleated Team-coloured kilt.

    python art/build_croc.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('croc')
add = M.add

# ---- colours (sRGB)
HIDE, HIDE_DARK, HIDE_LIGHT, HIDE_BROWN = 0x66743c, 0x2d3820, 0x99a061, 0x5b4c2a
CREAM, CREAM_DARK, CREAM_LIGHT = 0xc6b685, 0x7a6a42, 0xe2d6a8
GOLD, GOLD_DARK, GOLD_LIGHT = 0xc4933a, 0x5c3b18, 0xf3d787
TEAL, TEAL_DARK = 0x1f4f52, 0x102c30
TURQ, TURQ_LIGHT = 0x3a9a90, 0x82cfc0
CARNELIAN, CARN_LIGHT = 0xa8402a, 0xd87a50
TOOTH, CLAW, MOUTH = 0xe6dbb2, 0x3a2f1e, 0x5e2824
SILT = 0x5a4c36
head_only = bc.rigid('head')
INSIDE = lambda P: P * np.array([0.0, 0.0, 1.0])


def at(p, weights=bc.drape_weights):
    w = weights(Vector(p))
    return lambda q: w


def cells(a, b, period=None, jitter=0.62, seed=0.0):
    """Irregular scales, one per unit of (a, b), `a` wrapping at `period`: (edge 0..1 at the seams, crown 0..1, a random id)."""
    a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
    ia, ib = np.floor(a), np.floor(b)
    f1, f2, ident = np.full(a.shape, 9.0), np.full(a.shape, 9.0), np.zeros(a.shape)
    h = lambda x, y, k: np.modf(np.abs(np.sin(x * 127.1 + y * 311.7 + k + seed) * 43758.5453))[0]
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            ca, cb = ia + di, ib + dj
            ka = ca % period if period else ca
            d = np.hypot(ca + 0.5 + jitter * (h(ka, cb, 1.3) - 0.5) - a, cb + 0.5 + jitter * (h(ka, cb, 7.7) - 0.5) - b)
            near = d < f1
            f2 = np.where(near, f1, np.minimum(f2, d))
            ident = np.where(near, h(ka, cb, 3.1), ident)
            f1 = np.where(near, d, f1)
    return sm(0.20, 0.03, f2 - f1), sm(0.62, 0.05, f1), ident


def plates(a, b, gap=0.10):
    """Squared belly plates in straight rows: (edge, crown, id)."""
    ca, cb = np.floor(a), np.floor(b)
    x, y = np.abs(a - ca - 0.5) * 2, np.abs(b - cb - 0.5) * 2
    d = (x ** 5 + y ** 5) ** 0.2
    i = np.modf(np.abs(np.sin(ca * 57.1 + cb * 113.7) * 43758.5))[0]
    return sm(1 - gap * 1.6, 1.0, d), sm(1.0, 0.2, d), i


def hide(P, cell, dorsal=0.0):
    """Olive hide of the scales `cell`; `dorsal` 0..1 darkens and browns it toward the back."""
    e, c, i = cell
    p = Paint(e.shape, HIDE)
    p.put(sm(0.45, 1.0, i), HIDE_LIGHT, 0.32).put(sm(0.4, 0.0, i), HIDE_BROWN, 0.35)
    p.put(sm(0.1, 1.1, fbm(P + 3, 11)), HIDE_DARK, 0.40)
    p.put(c, HIDE_LIGHT, 0.30)
    p.put(np.clip(dorsal, 0, 1), HIDE_DARK, 0.45)
    p.put(e, HIDE_DARK, 0.62)
    return p.mul(1 + 0.07 * noise(P, 130) + 0.05 * noise(P, 300))


def cream(P, cell):
    e, c, i = cell
    p = Paint(e.shape, CREAM)
    p.put(sm(0.5, 1.0, i), CREAM_LIGHT, 0.45).put(sm(0.4, 0.0, i), CREAM_DARK, 0.22)
    p.put(sm(0.3, 1.1, fbm(P + 7, 13)), CREAM_DARK, 0.35)
    p.put(e, 0x57492b, 0.50)
    return p.mul(1 + 0.05 * noise(P, 130))


def gold(p, P, N, mask=None):
    """Old beaten gold, laid where `mask` is."""
    g = metal(Paint(p.c.shape[:2], GOLD), P, N, 0.9, 0.0, 1.2)
    g.put(sm(0.3, 1.1, fbm(P, 40)), GOLD_DARK, 0.35)
    return p.put(1.0 if mask is None else mask, g.c)


def limb(path, radii, ref, relief=None, sup=2.0):
    """A `tube` whose radius has `relief(u, v, fine)` metres added."""
    t = np.linspace(0, 1, len(path))
    c, r, ref = CubicSpline(t, np.array(path, float)), PchipInterpolator(t, np.array(radii, float)), np.array(ref, float)

    def fn(u, v, fine):
        a = c(v, 1)
        a = a / np.linalg.norm(a, axis=-1, keepdims=True)
        w = ref - a * (a @ ref)[..., None]
        w = w / np.linalg.norm(w, axis=-1, keepdims=True)
        s = np.cross(w, a)
        cs, sn = np.cos(u * 2 * PI), np.sin(u * 2 * PI)
        q = (np.abs(cs) ** sup + np.abs(sn) ** sup) ** (-1 / sup)
        rr, d = r(v), (relief(u, v, fine) if relief else 0.0)
        return c(v) + s * ((rr[..., 0] + d) * cs * q)[..., None] + w * ((rr[..., 1] + d) * sn * q)[..., None]

    return fn


# ================================================================ trunk: massive, bare, the belly in cream plates
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.96, 0.150, 0.118, 0.0), (1.10, 0.156, 0.124, -0.006), (1.22, 0.170, 0.126, -0.006), (1.36, 0.216, 0.142, 0.0),
    (1.46, 0.224, 0.136, 0.006), (1.55, 0.172, 0.104, 0.012), (1.60, 0.106, 0.092, 0.006), (1.68, 0.088, 0.086, 0.004)])
TRUNK_Z = np.array([1.02, 1.10, 1.17, 1.24, 1.31, 1.37, 1.43, 1.50, 1.56, 1.61, 1.68])
belly_half = lambda z: 0.080 + 0.070 * sm(1.08, 1.36, z) - 0.075 * sm(1.48, 1.60, z)


def trunk_cells(t, z):
    return cells(t / (2 * PI) * 26, z * 27, 26), plates(np.sin(t) * 3.6 + 0.5, z * 19)


def trunk(u, v, fine):
    z, t = 1.02 + v * 0.66, turn(u)
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx, ry, y0, z)
    x, front = np.abs(P[..., 0]), sm(0.0, 0.3, np.cos(t))
    P[..., 1] -= front * (0.030 * gauss(x - 0.090, 0.065) * gauss(z - 1.405, 0.050) + 0.014 * gauss(x, 0.09) * gauss(z - 1.17, 0.07))
    if fine:
        (e, c, _), (e2, c2, _) = trunk_cells(t, z)
        m = front * sm(0.008, -0.008, x - belly_half(z))
        d = (1 - m) * (0.004 * c - 0.002 * e) + m * (0.004 * c2 - 0.004 * e2) - 0.010 * front * gauss(z - 1.345, 0.012) * gauss(x - 0.09, 0.06)
        P[..., 0] += d * np.sin(t)
        P[..., 1] -= d * np.cos(t)
    return P


def paint_trunk(u, v, P, N):
    z, t, x = 1.02 + v * 0.66, turn(u), np.abs(P[..., 0])
    a, b = trunk_cells(t, z)
    front = np.cos(t) > 0
    p = hide(P, a, sm(0.2, -0.6, np.cos(t)))
    m = front * sm(0.010, -0.006, x - belly_half(z) + 0.012 * noise(P, 26))
    p.put(front * gauss(x - belly_half(z) - 0.012, 0.022), HIDE_BROWN, 0.45)
    p.put(m, cream(P, b).c)
    p.put(front * gauss(z - 1.338, 0.016) * sm(0.02, 0.08, x) * sm(0.19, 0.15, x), HIDE_BROWN, 0.6)
    p.put(m * gauss(x, 0.007) * sm(1.45, 1.36, z), CREAM_DARK, 0.5)
    # An old scar over the ribs on his left.
    s = P[..., 2] - 1.24 - 0.5 * (P[..., 0] - 0.10)
    on = front & (P[..., 0] > 0.045) & (P[..., 0] < 0.150)
    p.put(on * gauss(s, 0.007), 0x8a5a42, 0.8).put(on * gauss(s, 0.0025), 0xe0c79a, 0.8)
    return p.c


add('trunk', trunk, 18, (TRUNK_Z - 1.02) / 0.66, (330, 260), paint_trunk, bc.trunk_weights)

# ================================================================ the kilt (Team colour)
KILT = profile([(0.255, 0.272, 0.252, 0.014), (0.45, 0.256, 0.224, 0.010), (0.70, 0.232, 0.190, 0.004), (0.88, 0.206, 0.164, 0.0), (1.03, 0.180, 0.146, 0.0), (1.10, 0.170, 0.138, 0.0)])
KZ0, KZ1 = 0.255, 1.10
PLEATS = 18
PANEL = 0.4189  # half its width as a heading: two and a half columns of the kilt
pleat_of = lambda t: np.cos(PLEATS * (t + PI))


def kilt_at(t, z, off=0.0, fine=False, pleats=1.0):
    rx, ry, y0 = KILT(z)
    k = sm(1.02, 0.50, z) * sm(0.30, 0.50, np.abs(t)) * pleats
    d = off + 0.012 * k * pleat_of(t)
    if fine:
        d = d + k * (0.004 * np.cos(3 * PLEATS * t + 1.0) + 0.006 * noise2(t * 4, z * 3, 5)) + 0.002 * noise2(t * 16, z * 11, 8)
    P = ring(t, rx + d, ry + d, y0, z)
    P[..., 1] -= 0.045 * sm(1.0, 0.26, z) * gauss(t, 0.5)
    P[..., 2] += 0.022 * sm(0.45, KZ0, z) * np.cos(2 * t)
    return P


def paint_kilt(u, v, P, N):
    z, t = KZ1 - v * (KZ1 - KZ0), turn(u)
    p = Paint(u.shape, 0xe8e8e8)
    cloth(p, P, 0.05)
    k = sm(1.06, 0.60, z)
    f = pleat_of(t)
    p.put(k * sm(0.1, -1.0, f), TEAM_DARK, 0.42).put(k * sm(0.35, 1.0, f), 0xffffff, 0.55)
    p.put(k * gauss(np.abs(f), 0.22) * (np.sin(PLEATS * t) > 0), TEAM_DARK, 0.30)
    # The wrap's edge, from under the panel across his right thigh, bound and embroidered.
    e = (t + 0.62 + 0.50 * sm(1.05, 0.30, z)) * KILT(z)[0]
    on = (e > -0.002) & (e < 0.036)
    p.put((e > -0.007) & (e < 0.040), TEAM_DARK, 0.85)
    p.put(on & runes(z / 0.040, np.clip((e - 0.002) / 0.032, 0, 1)), TEAM_LIGHT, 0.95)
    # The hem band.
    h = z - KZ0
    p.put((h > 0.022) & (h < 0.092), TEAM_DARK, 0.9)
    p.put((h > 0.030) & (h < 0.084) & lotus(t * 36 / (2 * PI), (h - 0.030) / 0.054), TEAM_LIGHT, 0.95)
    p.put(np.abs(h - 0.103) < 0.0045, TEAM_DARK, 0.7)
    p.put(sm(0.4, 1.1, fbm(P + 9, 9)), 0x8d8371, 0.30)
    return p.put(sm(0.42, 0.24, z + 0.05 * noise(P, 13) + 0.03 * noise(P, 50)), SILT, 0.45).c


def lotus(s, t):
    """A band of open lotus flowers and buds by turns: `s` counts them, `t` runs 0..1 up the band. A mask."""
    c = np.floor(s)
    x, y = (s - c - 0.5) * 2, t
    a = np.arctan2(x, y + 0.05)
    r = np.hypot(x * 0.95, y + 0.05)
    flower = (r < 0.72 + 0.24 * np.abs(np.cos(a * 3.5))) & (r > 0.22) & (np.abs(a) < 1.15) & (np.abs(np.sin(a * 3.5)) > 0.22)
    bud = (np.abs(x) < 0.34 * np.sin(PI * np.clip(y, 0, 1)) ** 0.8) & (y > 0.05)
    return np.where(c % 2 == 0, flower, bud) | (y < 0.07)


def kilt_weights(p):
    """Hanging cloth, but the back of it, under the tail, stays with the hips."""
    w = bc.drape_weights(p)
    k = bc.smooth(0.20, 0.05, abs(p.x)) * bc.smooth(0.05, 0.14, p.y) * bc.smooth(0.35, 0.80, p.z) * 0.75
    return bc.blend(w, {'hips': 1}, k)


KILT_V = [0, 0.09, 0.22, 0.40, 0.60, 0.80, 1.0]
add('kilt', lambda u, v, fine: kilt_at(turn(u), KZ1 - v * (KZ1 - KZ0), 0.0, fine), 36, KILT_V, (620, 300), paint_kilt, kilt_weights, team=True, bump=0.9)

# ---- its front panel: stiff, beaded, hung from the belt


def panel(u, v, fine):
    a = u * 2 - 1
    z = 1.06 - v * 0.735 - 0.045 * sm(0.88, 1.0, v) * (1 - np.abs(a))
    P = kilt_at(a * PANEL * (0.62 + 0.38 * v), z, 0.017 + 0.006 * (1 - a * a))
    return P


def paint_panel(u, v, P, N):
    a, z = u * 2 - 1, P[..., 2]
    e = 1 - np.abs(a)
    p = Paint(u.shape, TEAL)
    cloth(p, P, 0.08)
    s = v * 17
    row = np.floor(s).astype(int) % 4
    y = s - np.floor(s)
    mid = e > 0.22
    # Feathers in overlapping rows, turquoise and gold and carnelian by turns.
    fe, fc, fi = scales(a * 2.6 + 9.5, (1 - v) * 15)
    r = np.floor((1 - v) * 15).astype(int) % 4
    col = np.where((r == 0)[..., None], rgb(GOLD), np.where((r == 2)[..., None], rgb(CARNELIAN), rgb(TURQ)))
    p.put(mid, col, 1.0).put(mid * fc, 0xffffff, 0.16).put(mid * fe, TEAL_DARK, 0.9)
    p.put(mid & (np.abs((a * 2.6 + 0.5 * (np.floor((1 - v) * 15) % 2)) % 1 - 0.5) < 0.05), TEAL_DARK, 0.4)
    p.put(e < 0.22, TEAL_DARK)
    gold(p, P, N, (e < 0.17) & (e > 0.03))
    p.put((e < 0.17) & (e > 0.03) & (np.abs((v * 34) % 1 - 0.5) < 0.12), GOLD_DARK, 0.8)
    # A sun disc in a clear field, half way down.
    d = np.hypot(P[..., 0], (z - 0.735)) / 0.045
    p.put(d < 1.38, TEAL_DARK)
    gold(p, P, N, d < 1.22)
    p.put(d < 0.90, CARNELIAN).put(gauss(np.hypot(P[..., 0] + 0.012, z - 0.750) / 0.045, 0.45) * (d < 0.9), CARN_LIGHT, 0.8)
    low = v > 0.90
    p.put(low, TEAL_DARK)
    gold(p, P, N, low & (np.abs((a * 5) % 1 - 0.5) < 0.36))
    p.put(np.abs(v - 0.90) < 0.008, GOLD_DARK)
    p.put(sm(0.3, 1.1, fbm(P, 22)), 0x2c2a22, 0.30)
    return p.mul(1 - 0.18 * sm(0.6, 0.35, z)).c


add('panel', panel, 4, [0, 0.08, 0.22, 0.42, 0.64, 0.84, 1.0], (130, 300), paint_panel, kilt_weights, closed=False, axis=INSIDE)

# ================================================================ the belt and its winged scarab
BELT_Z = 1.092


def belt(u, v, fine):
    a = v * 2 - 1
    z = BELT_Z - a * 0.046
    rx, ry, y0 = KILT(np.minimum(z, 1.09))
    d = 0.020 + 0.008 * np.sqrt(np.clip(1 - a * a, 0, 1)) + 0.004 * sm(0.72, 0.84, np.abs(a))
    if fine:
        d = d + 0.003 * sm(0.66, 0.60, np.abs(a)) * sm(0.06, 0.12, np.abs((u * 34) % 1 - 0.5))
    return ring(turn(u), rx + d, ry + d, y0, z)


def paint_belt(u, v, P, N):
    a = np.abs(v * 2 - 1)
    p = gold(Paint(u.shape, GOLD), P, N)
    q = u * 34
    y = np.abs(q % 1 - 0.5)
    inlay = (a < 0.60) & (y < 0.40)
    p.put((a < 0.68) & ~inlay, GOLD_DARK, 0.75)
    k = np.floor(q) % 3
    p.put(inlay & (k == 0), TURQ).put(inlay & (k == 1), TEAL).put(inlay & (k == 2), CARNELIAN)
    p.put(inlay * gauss(v - 0.38, 0.06), 0xffffff, 0.28)
    p.put(np.abs(a - 0.68) < 0.05, GOLD_DARK, 0.8)
    return p.c


add('belt', belt, 20, [0, 0.12, 0.5, 0.88, 1.0], (400, 54), paint_belt, bc.drape_weights)
SC = np.array([0.0, -0.190, 1.090])


def scarab(u, v, fine):
    """A beetle's dome, head up."""
    a, r = u * 2 * PI, np.sin(v * PI / 2)
    x, z = 0.043 * r * np.cos(a), 0.056 * r * np.sin(a)
    x = x * (1 - 0.25 * sm(0.02, 0.055, z))
    y = -0.040 * np.cos(v * PI / 2) ** 0.8
    if fine:
        y = y + 0.004 * gauss(x, 0.0022) * (z < 0.014) + 0.005 * gauss(z - 0.016, 0.0025) + 0.004 * gauss(z - 0.036, 0.002)
    return xyz(SC[0] + x, SC[1] + 0.012 + y, SC[2] + z)


def paint_scarab(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - SC[2]
    p = Paint(u.shape, TURQ)
    p.mul(0.85 + 0.55 * gauss(np.hypot(np.abs(x) - 0.014, z - 0.002), 0.012) + 0.08 * noise(P, 110))
    p.put(sm(0.4, 1.1, noise(P, 90)), TEAL, 0.5)
    p.put((z < 0.014) * gauss(np.sin(np.abs(x) * 520), 0.22), TEAL, 0.5)
    for m in (gauss(x, 0.0022) * (z < 0.014), gauss(z - 0.016, 0.0026), gauss(z - 0.036, 0.0022)):
        gold(p, P, N, m)
    gold(p, P, N, (v > 0.84) | (z > 0.044))
    return p.c


add('scarab', scarab, 12, [0, 0.3, 0.6, 0.85, 1.0], (90, 90), paint_scarab, at(SC), axis=lambda P: SC + np.array([0, 0.05, 0]))


def wing(u, v, fine):
    """Out from the beetle along the belt and up at the tip."""
    x = 0.026 + u * 0.142
    t = np.arcsin(np.clip(x / 0.205, 0, 1))
    mid = 1.088 + 0.030 * u ** 1.6
    half = 0.040 * (1 - 0.35 * u) * (1 - 0.75 * sm(0.82, 1.0, u))
    z = mid + (v * 2 - 1) * half - 0.020 * u * (v < 0.5) * (1 - v * 2)
    rx, ry, y0 = KILT(1.06)
    d = 0.040 + 0.005 * np.sin(PI * v)
    return ring(t, rx + d, ry + d, y0, z)


def paint_wing(u, v, P, N):
    p = Paint(u.shape, TURQ)
    p.put((v > 0.40) & (v < 0.62), CARNELIAN).put(v < 0.40, TEAL)
    p.put(v > 0.80, GOLD)
    q = np.where(v > 0.62, u * 16, np.where(v > 0.40, u * 13, u * 10)) + 0.8 * v
    gold(p, P, N, (np.abs(q % 1 - 0.5) > 0.40) | (np.abs(v - 0.40) < 0.035) | (np.abs(v - 0.62) < 0.035) | (v > 0.86) | (v < 0.07) | (u > 0.95))
    return p.mul(1 + 0.12 * noise(P, 90)).put(sm(0.12, 0.0, u), GOLD_DARK, 0.7).c


add('wing', wing, 5, [0, 0.5, 1.0], (130, 66), paint_wing, bc.drape_weights, closed=False, mirror=True, axis=lambda P: P * np.array([0.5, 0, 1]))

# ---- hung from the belt: an ankh at his left hip, a papyrus case at his right
hang = lambda t, z, off: kilt_at(np.array(t), np.array(z), off)
ANK = hang(0.80, 0.90, 0.032)
ANK_X, ANK_W = np.array([np.cos(0.80), np.sin(0.80), 0.0]), at(ANK)
ank = lambda x, z, o=0.0: tuple(ANK + ANK_X * x + np.array([np.sin(0.8), -np.cos(0.8), 0]) * o + np.array([0, 0, z]))
paint_gold = lambda u, v, P, N: gold(Paint(u.shape, GOLD), P, N).put(sm(0.4, 0.9, noise(P, 60)), GOLD_DARK, 0.4).c
add('ankh_loop', tube([ank(0, 0.018), ank(0.026, 0.050), ank(0.022, 0.082), ank(0, 0.095), ank(-0.022, 0.082), ank(-0.026, 0.050), ank(0, 0.018)], [(0.0075, 0.0065)] * 7, tuple(ANK_X * 0.2 + np.array([0.7, -0.7, 0.01]))), 4, 9, (20, 70), paint_gold, ANK_W, ao=0.6)
add('ankh_bar', tube([ank(-0.044, 0.014), ank(-0.015, 0.014), ank(0.015, 0.014), ank(0.044, 0.014)], [(0.013, 0.007), (0.007, 0.007), (0.007, 0.007), (0.013, 0.007)], (0.7, -0.7, 0)), 4, 3, (18, 40), paint_gold, ANK_W, ao=0.6)
add('ankh_leg', tube([ank(0, 0.022), ank(0, -0.030), ank(0, -0.078)], [(0.007, 0.007), (0.009, 0.007), (0.015, 0.007)], (0.7, -0.7, 0)), 4, 2, (18, 40), paint_gold, ANK_W, ao=0.6)
add('ankh_cord', tube([ank(0, 0.088), ank(0.003, 0.125, 0.002), ank(0, 0.165, 0.006)], [(0.004, 0.004)] * 3, (0.7, -0.7, 0)), 3, 2, (8, 30), lambda u, v, P, N: Paint(u.shape, CARNELIAN).mul(0.8 + 0.3 * np.sin(v * 60)), ANK_W)

CASE = hang(-1.42, 0.985, 0.040)


def paint_case(u, v, P, N):
    p = leather(Paint(u.shape, 0x7a4a2a), P)
    b = np.minimum(np.abs(v - 0.13), np.abs(v - 0.87))
    p.put((np.abs(v - 0.5) < 0.22) & (np.abs((v * 26) % 1 - 0.5) < 0.18), 0xb79a62, 0.8)
    gold(p, P, N, (b < 0.07) | (v < 0.02) | (v > 0.98))
    return p.put(np.abs(b - 0.075) < 0.014, 0x2a1a10, 0.8).c


c0, c1 = CASE + np.array([0.0, -0.085, 0.052]), CASE + np.array([0.0, 0.085, -0.030])
add('case', tube([tuple(c0 + (c1 - c0) * k) for k in (0, 0.02, 0.3, 0.5, 0.7, 0.98, 1)], [(0.001, 0.001), (0.030, 0.030), (0.027, 0.027), (0.026, 0.026), (0.027, 0.027), (0.030, 0.030), (0.001, 0.001)], (0, 0, 1)),
    7, [0, 0.03, 0.25, 0.75, 0.97, 1.0], (80, 90), paint_case, at(CASE))

# ================================================================ legs and great clawed feet


def leg_relief(u, v, fine):
    if not fine:
        return 0.0
    e, c, _ = cells(u * 11, v * 10, 11, seed=4)
    return 0.0035 * c - 0.002 * e


def paint_leg(u, v, P, N):
    p = hide(P, cells(u * 11, v * 10, 11, seed=4), sm(-0.02, 0.05, P[..., 1]))
    p.mul(1 - 0.45 * sm(0.24, 0.36, P[..., 2]))
    return dirt(p, P, 0.16, 0x3f3522, 0.6).c


add('leg', limb([(0.1, 0.010, 0.420), (0.1, 0.016, 0.33), (0.1, 0.020, 0.24), (0.1, 0.012, 0.14), (0.1, 0.004, 0.05)], [(0.058, 0.060), (0.062, 0.066), (0.066, 0.074), (0.048, 0.054), (0.058, 0.060)], (0, 1, 0), leg_relief),
    10, 5, (130, 130), paint_leg, bc.leg_weights, mirror=True)


def band(path, radii, ref, bulge, n=1):
    """A gold ring round a limb: its ends sink into the hide."""
    return limb(path, radii, ref, lambda u, v, fine: bulge * np.sin(PI * np.clip(v, 0, 1)) ** 0.5 - 0.004 + (0.002 * np.cos(v * 2 * PI * n) if fine else 0.0))


def paint_band(k, stones=(TURQ, CARNELIAN), size=0.30):
    def paint(u, v, P, N):
        p = gold(Paint(u.shape, GOLD), P, N)
        a = np.abs(v * 2 - 1)
        q = u * k
        y = (q % 1 - 0.5) * 2
        d = np.maximum(np.abs(y) * 0.75, a / (size * 2) * 0.62)
        p.put(np.abs(a - 0.76) < 0.06, GOLD_DARK, 0.75)
        p.put(d < 0.60, GOLD_DARK, 0.9)
        first = np.floor(q) % 2 == 0
        p.put((d < 0.48) & first, stones[0]).put((d < 0.48) & ~first, stones[1])
        return p.put((d < 0.48) * gauss(v - 0.42, 0.06), 0xffffff, 0.3).c
    return paint


add('anklet', band([(0.1, 0.012, 0.158), (0.1, 0.011, 0.132), (0.1, 0.010, 0.105)], [(0.052, 0.058), (0.051, 0.057), (0.050, 0.056)], (0, 1, 0), 0.013), 8, 3, (120, 26), paint_band(12), bc.leg_weights, mirror=True)
FOOT = profile([  # v from the heel: y, half width, top, x
    (0.0, 0.092, 0.002, 0.030, 0.100), (0.08, 0.086, 0.042, 0.066, 0.100), (0.32, 0.030, 0.053, 0.104, 0.101), (0.62, -0.060, 0.064, 0.078, 0.107),
    (0.85, -0.125, 0.076, 0.054, 0.112), (0.96, -0.160, 0.060, 0.038, 0.114), (1.0, -0.170, 0.002, 0.020, 0.114)])


def foot(u, v, fine):
    y, w, top, x = FOOT(v)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = np.sign(s) * np.abs(s) ** np.where(s < 0, 0.45, 0.9)
    d = 0.0
    if fine:
        e, k, _ = cells(u * 13, v * 10, 13, seed=9)
        d = (0.0035 * k - 0.002 * e) * (s > 0)
    return xyz(x + (w + d) * np.sign(c) * np.abs(c) ** 0.8, y, np.maximum(top / 2 + (top / 2 + d) * q, 0.002))


def paint_foot(u, v, P, N):
    p = hide(P, cells(u * 13, v * 10, 13, seed=9), 0.2)
    return p.put(sm(0.020, 0.003, P[..., 2]), 0x33291a, 0.8).put(sm(0.4, 1.0, fbm(P, 26)), SILT, 0.45)


add('foot', foot, 10, [0, 0.08, 0.34, 0.64, 0.86, 1.0], (120, 110), lambda *a: paint_foot(*a).c, bc.foot_weights, mirror=True)


def paint_toe(u, v, P, N):
    p = hide(P, scales(u * 5, 8 - v * 11), 0.1)
    p.put(sm(0.020, 0.003, P[..., 2]), 0x33291a, 0.7)
    p.put(sm(0.60, 0.64, v), CLAW).put(sm(0.66, 0.96, v), 0x8d7c54, 0.8)
    return p.put((v > 0.64) * sm(0.3, 0.9, N[..., 2]), 0xc9b98a, 0.55).c


for i, (x0, x1, y1, r) in enumerate([(0.064, 0.036, -0.288, 0.0235), (0.113, 0.118, -0.322, 0.0235), (0.160, 0.200, -0.284, 0.0210)]):
    m = lambda k: (x0 + (x1 - x0) * k, -0.120 + (y1 + 0.120) * k)
    add(f'toe{i}', tube([(*m(0), 0.030), (*m(0.30), 0.037), (*m(0.55), 0.028), (*m(0.74), 0.028), (*m(1.0), 0.003)],
                        [(r * 0.9, r * 0.9), (r * 1.12, r * 1.1), (r * 0.95, r * 0.9), (r * 0.62, r * 0.62), (0.001, 0.001)], (0, 0, 1)), 6, 4, (40, 60), paint_toe, bc.foot_weights, mirror=True)

# ================================================================ arms: bare, scaled, heavy; gold rings and bracers


def shoulder_weights(p):
    return bc.blend(arm_weights(p) if p.x > 0.21 else {'upperArm_L': 1}, {'spine': 1}, bc.smooth(0.20, 0.11, p.x) * 0.95)


def arm_relief(u, v, fine):
    a = u * 2 * PI
    x = 0.10 + 0.675 * v
    d = 0.010 * gauss(x - 0.36, 0.06) * np.cos(a) - 0.006 * gauss(x - 0.36, 0.07) * np.cos(a) * -np.cos(a)
    if fine:
        e, c, _ = cells(u * 13, v * 24, 13, seed=2)
        d = d + 0.0035 * c - 0.002 * e
    return d


def paint_arm(u, v, P, N):
    p = hide(P, cells(u * 13, v * 24, 13, seed=2), sm(-0.2, 0.9, N[..., 2]))
    # The inside of the arm (what faces down in the T-pose) is paler.
    p.put(sm(-0.45, -0.95, N[..., 2]), CREAM, 0.35)
    # Knobs in a row down the outside.
    q = (P[..., 0] - 0.24) / 0.052
    d = np.hypot((q % 1 - 0.5) * 0.052, P[..., 1] * 0.8) / 0.021
    on = (N[..., 2] > 0) & (P[..., 0] > 0.24) & (P[..., 0] < 0.56)
    p.put(on * sm(1.15, 0.9, d), HIDE_DARK, 0.85).put(on * sm(0.85, 0.2, d), HIDE_LIGHT, 0.75)
    return p.c


add('arm', limb([(0.10, 0.006, 1.485), (0.19, 0, 1.510), (0.32, 0, 1.52), (0.48, 0, 1.52), (0.58, 0, 1.52), (0.775, 0, 1.524)],
                [(0.066, 0.072), (0.084, 0.084), (0.076, 0.077), (0.058, 0.056), (0.068, 0.066), (0.044, 0.040)], (0, 0, 1), arm_relief), 10, [0, 0.13, 0.25, 0.38, 0.50, 0.60, 0.70, 0.86, 1.0],
    (170, 270), paint_arm, shoulder_weights, mirror=True)
add('armring', band([(0.402, 0, 1.52), (0.425, 0, 1.52), (0.448, 0, 1.52)], [(0.068, 0.068), (0.066, 0.065), (0.064, 0.062)], (0, 0, 1), 0.015), 10, 3, (130, 32), paint_band(12, (CARNELIAN, TURQ)), arm_weights, mirror=True)


def bracer_relief(u, v, fine):
    rim = gauss(v - 0.05, 0.05) + gauss(v - 0.95, 0.05)
    d = 0.010 + 0.007 * rim - 0.02 * (sm(0.02, 0.0, v) + sm(0.98, 1.0, v))
    if fine:
        d = d + 0.002 * np.cos(v * 40) * sm(0.10, 0.16, v) * sm(0.90, 0.84, v)
    return d


def paint_bracer(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    for c, w, col in ((0.24, 0.055, TURQ), (0.38, 0.045, TEAL), (0.76, 0.055, CARNELIAN)):
        m = np.abs(v - c) < w
        p.put(np.abs(v - c) < w + 0.018, GOLD_DARK, 0.85).put(m & (np.abs((u * 20) % 1 - 0.5) < 0.40), col).put(m * gauss(v - c - 0.01, 0.014), 0xffffff, 0.25)
    m = np.abs(v - 0.57) < 0.10
    p.put(m, GOLD_DARK, 0.55).put(m & runes(u * 9, (v - 0.47) / 0.20, 1), GOLD_LIGHT, 0.95)
    return p.c


add('bracer', limb([(0.578, 0, 1.52), (0.64, 0, 1.52), (0.70, 0, 1.521), (0.752, 0, 1.522)], [(0.070, 0.068), (0.065, 0.062), (0.055, 0.052), (0.048, 0.045)], (0, 0, 1), bracer_relief), 10, [0, 0.03, 0.14, 0.86, 0.97, 1.0],
    (210, 110), paint_bracer, lambda p: {'forearm_L': 1}, mirror=True)


def paint_hand(u, v, P, N):
    p = hide(P, cells(u * 7, v * 9, 7, seed=5), 0.0)
    ang = np.arctan2(P[..., 2] - GRIP[1], P[..., 0] - GRIP[0])
    p.put(np.minimum(np.abs(ang - 0.40), np.abs(ang + 0.65)) < 0.05, HIDE_DARK, 0.6)
    tip = (ang < -1.40) & (ang > -2.5) & (P[..., 0] > GRIP[0] - 0.06) & (P[..., 2] < 1.50)
    return p.put(tip, CLAW).put(tip * sm(0.2, 0.9, -N[..., 2]), 0x9a8a60, 0.6).c


M.hands(paint_hand, size=1.45, fingers=[(-0.027, 0.0128, 1.0), (0.0, 0.0138, 1.05), (0.027, 0.0120, 0.95)], texels=1.1)

# ================================================================ the head: the skull and upper jaw in one, v running from the back to the nose
HEAD = profile([  # v: y, half width at the lip, half width above, top, lip
    (0.00, 0.085, 0.080, 0.060, 1.770, 1.655), (0.12, 0.020, 0.106, 0.086, 1.782, 1.654), (0.24, -0.050, 0.117, 0.096, 1.784, 1.660), (0.33, -0.098, 0.114, 0.096, 1.781, 1.670),
    (0.42, -0.145, 0.103, 0.082, 1.765, 1.678), (0.52, -0.200, 0.088, 0.055, 1.740, 1.674), (0.62, -0.265, 0.083, 0.050, 1.731, 1.668), (0.72, -0.330, 0.078, 0.046, 1.727, 1.676),
    (0.82, -0.392, 0.088, 0.056, 1.735, 1.672), (0.90, -0.440, 0.090, 0.060, 1.744, 1.668), (0.96, -0.472, 0.070, 0.046, 1.734, 1.670), (0.99, -0.487, 0.050, 0.034, 1.722, 1.672), (1.0, -0.489, 0.001, 0.001, 1.693, 1.691)])
HEAD_V = [0, 0.12, 0.22, 0.29, 0.35, 0.42, 0.50, 0.58, 0.66, 0.74, 0.81, 0.87, 0.92, 0.96, 0.988, 1.0]
EYE = np.array([0.083, -0.133, 1.760])
LONG = lambda y: y - 0.12 * np.clip(-0.20 - y, 0, None)  # stretches the snout ahead of the eyes


def head_at(u, v, fine):
    """u 0.5 is the ridge of the snout, 0 the middle of the palate."""
    y, wl, wt, top, lip = HEAD(v)
    y = LONG(y)
    a = (u - 0.5) * 2 * PI
    s, c = np.sin(a), np.cos(a)
    up = c > 0
    h = np.where(up, np.abs(c) ** 0.75, 0.0)
    x = np.sign(s) * np.abs(s) ** 0.85 * (wl + (wt * 1.18 - wl) * sm(0.0, 0.85, h))
    z = np.where(up, lip + (top - lip) * h, lip + 0.010 * np.abs(c) * sm(0.985, 0.92, v))
    ax = np.abs(x)
    top_side = sm(0.35, 0.8, h)
    z = z + top_side * (0.010 * gauss(ax - 0.032, 0.013) * sm(0.30, 0.42, v) * sm(0.80, 0.60, v)          # two ridges down the snout
                        + 0.013 * gauss(ax - 0.024, 0.016) * gauss(v - 0.915, 0.035)                        # the nostrils' mounds
                        + 0.010 * gauss(ax - 0.070, 0.022) * gauss(v - 0.33, 0.07)                          # over the eyes
                        - 0.006 * gauss(ax, 0.016) * sm(0.25, 0.4, v) * sm(0.95, 0.85, v))
    d = 0.0
    if fine:
        e, k, _ = snout_cells(u, v)
        d = (0.0032 * k - 0.0022 * e) * sm(-0.02, 0.10, h)
        d = d - 0.004 * gauss(h - 0.10, 0.05) * up  # the crease over the lip
    return xyz(x + d * s, y, z + d * np.maximum(c, 0))


def snout_cells(u, v):
    return cells(np.abs(u - 0.5) * 21 + 0.5, v * 25, jitter=0.7, seed=6)


def paint_head(u, v, P, N):
    ax, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    lip = HEAD(v)[4]
    p = hide(P, snout_cells(u, v), sm(0.4, 1.0, N[..., 2]) * 0.7)
    p.put(sm(0.034, 0.006, z - lip), CREAM, 0.62).put(gauss(z - lip - 0.026, 0.005), HIDE_DARK, 0.35)
    p.put((np.abs(P[..., 0]) > 0) * gauss(z - lip, 0.0045), 0x4a2a20, 0.75)
    d = np.linalg.norm((P * np.array([1, 1, 1])) * np.array([0, 1, 1]) + ax[..., None] * np.array([1, 0, 0]) - EYE, axis=-1)
    p.put(gauss(d, 0.034), 0x1b2114, 0.85)
    # Two slit nostrils on their mounds.
    n = np.hypot((ax - 0.026 + 0.35 * (y + 0.480)) / 0.0055, (y + 0.482) / 0.0125)
    p.put(sm(1.9, 1.1, n) * (N[..., 2] > 0), HIDE_DARK, 0.7).put(sm(1.1, 0.8, n) * (N[..., 2] > 0), 0x14110c)
    # An old white scar across the snout.
    s = (y + 0.312) - 0.7 * (P[..., 0] - 0.01)
    on = (np.abs(P[..., 0] - 0.015) < 0.045) & (z > 1.70)
    p.put(on * gauss(s, 0.008), 0x7a4a38, 0.7).put(on * gauss(s, 0.0028), 0xd8c696, 0.85)
    under = (np.abs(u - 0.5) > 0.256) & (v < 0.982)
    p.put(under, MOUTH).put(under * sm(0.42, 0.5, np.abs(u - 0.5)), 0x2c1212, 0.8)
    return p.c


add('head', head_at, [0, 0.12, 0.215, 0.25, 0.285, 0.32, 0.355, 0.39, 0.425, 0.46, 0.5, 0.54, 0.575, 0.61, 0.645, 0.68, 0.715, 0.75, 0.785, 0.88, 1.0], HEAD_V, (330, 330), paint_head, head_only, ao=0.35, bump=0.75)

JAW = profile([  # v: y, half width, top, bottom
    (0.0, 0.055, 0.082, 1.655, 1.600), (0.12, 0.0, 0.103, 1.652, 1.592), (0.30, -0.085, 0.101, 1.644, 1.592), (0.45, -0.165, 0.084, 1.634, 1.594), (0.62, -0.265, 0.068, 1.628, 1.594),
    (0.78, -0.355, 0.066, 1.626, 1.590), (0.90, -0.425, 0.072, 1.626, 1.588), (0.97, -0.460, 0.046, 1.626, 1.596), (1.0, -0.470, 0.002, 1.620, 1.614)])


def jaw(u, v, fine):
    y, w, top, low = JAW(v)
    y = LONG(y)
    a = (u - 0.5) * 2 * PI
    s, c = np.sin(a), np.cos(a)
    x = w * np.sign(s) * np.abs(s) ** np.where(c > 0, 0.75, 0.55)
    z = np.where(c > 0, top - (top - low) * np.abs(c) ** 0.7, top - 0.006 * np.abs(c) + 0.034 * np.abs(c) * sm(0.40, 0.26, v))  # the back of the tongue closes the throat
    d = 0.0
    if fine:
        e, k, _ = plates((u - 0.5) * 18 + 0.5, v * 15)
        d = (0.003 * k - 0.003 * e) * (c > 0)
    return xyz(x + d * s, y, z - d * np.maximum(c, 0))


def paint_jaw(u, v, P, N):
    top = JAW(v)[2]
    p = cream(P, plates((u - 0.5) * 18 + 0.5, v * 15))
    p.put(sm(0.034, 0.012, top - P[..., 2]) * sm(0.55, 0.15, v), HIDE, 0.7)
    p.put(sm(0.5, 1.1, noise(P, 40)), HIDE_BROWN, 0.35)
    p.put(gauss(top - P[..., 2] - 0.002, 0.004), 0x4a2a20, 0.7)
    q = np.abs(u - 0.5)
    p.put(q > 0.262, MOUTH).put((q > 0.262) * sm(0.40, 0.48, q), 0x9a4a40, 0.7).put((q > 0.262) * sm(0.52, 0.32, v), 0x1c0c0c, 0.9)
    return p.c


add('jaw', jaw, [0, 0.14, 0.235, 0.27, 0.33, 0.41, 0.5, 0.59, 0.67, 0.73, 0.765, 0.86, 1.0], [0, 0.14, 0.30, 0.46, 0.62, 0.78, 0.90, 0.97, 1.0], (170, 190), paint_jaw, head_only, ao=0.45, bump=0.8)


def paint_tooth(u, v, P, N):
    p = Paint(u.shape, TOOTH)
    p.put(sm(0.45, 0.0, v), 0x8a6a3a, 0.75).put(gauss(np.sin(u * 2 * PI * 3), 0.25) * 0.5, 0xb39a68, 0.6)
    return p.c


# Interlocking teeth: the upper ones hang outside the lower jaw, the lower ones stand up in the gaps.
UPPER = [(0.36, 0.030), (0.44, 0.036), (0.52, 0.042), (0.605, 0.048), (0.69, 0.034), (0.79, 0.046), (0.865, 0.056), (0.935, 0.042), (0.980, 0.036), (0.9962, 0.026)]
LOWER = [(0.36, 0.028), (0.50, 0.034), (0.64, 0.036), (0.79, 0.056), (0.90, 0.042), (0.975, 0.036)]
for i, (v, l) in enumerate(UPPER):
    y, wl, _, _, lip = (float(k) for k in HEAD(v))
    y = float(LONG(y))
    x, r = wl * 0.95, 0.0065 + l * 0.085
    add(f'tooth_u{i}', tube([(x - 0.004, y, lip + 0.010), (x + 0.004, y - 0.003, lip - l * 0.45), (x - 0.002, y + 0.002, lip - l)], [(r, r), (r * 0.8, r * 0.8), (0.001, 0.001)], (0, 1, 0)), 4, 2, (16, 20), paint_tooth, head_only, mirror=True, ao=0.2)
for i, (v, l) in enumerate(LOWER):
    y, w, top, _ = (float(k) for k in JAW(v))
    y = float(LONG(y))
    x, r = w * 0.93, 0.0065 + l * 0.08
    add(f'tooth_l{i}', tube([(x - 0.003, y, top - 0.010), (x + 0.005, y - 0.003, top + l * 0.45), (x + 0.004, y + 0.003, top + l)], [(r, r), (r * 0.8, r * 0.8), (0.001, 0.001)], (0, 1, 0)), 4, 2, (16, 20), paint_tooth, head_only, mirror=True, ao=0.2)

# ---- eyes: amber, slit, set deep under heavy ridges
LOOK = np.array([0.50, -0.86, 0.06]) / np.linalg.norm([0.50, -0.86, 0.06])
ACROSS = np.cross(LOOK, [0, 0, 1.0]) / np.linalg.norm(np.cross(LOOK, [0, 0, 1.0]))
RISE = np.cross(ACROSS, LOOK)
ER = 0.0215


def eye(u, v, fine):
    a, b = (u * 2 - 1) * 1.5, (v * 2 - 1) * 1.5
    n = a[..., None] * ACROSS + b[..., None] * RISE + LOOK
    return EYE + ER * n / np.linalg.norm(n, axis=-1, keepdims=True)


def paint_eye(u, v, P, N):
    q = (P - EYE) / ER
    x, z = q @ ACROSS, q @ RISE
    r = np.hypot(x, z)
    p = Paint(u.shape, 0xe39a1c)
    p.put(sm(0.75, 0.15, r), 0xffd84e, 0.9).put(sm(0.1, 0.9, noise2(np.arctan2(z, x) * 7, r * 1.5)), 0xa85a10, 0.4)
    p.put(sm(0.72, 0.92, r), 0x3a1c08, 0.95)
    p.put(np.abs(x) < 0.17 * np.sqrt(np.clip(1 - (z / 0.80) ** 2, 0, 1)), 0x0c0a08)
    return p.put(np.hypot(x + 0.28, z - 0.32) < 0.14, 0xffffff).c


add('eye', eye, 5, 4, (70, 70), paint_eye, head_only, closed=False, mirror=True, ao=0.0, bump=0, axis=lambda P: EYE)


def ridge_paint(u, v, P, N):
    p = hide(P, cells(u * 6, v * 7, 6, seed=8), 0.25)
    return p.put(sm(0.35, 0.9, N[..., 2]), HIDE_LIGHT, 0.22).put(sm(0.0, -0.6, N[..., 2]) * sm(0.25, 0.45, v), 0x1b2114, 0.8).c


def ridge_relief(u, v, fine):
    if not fine:
        return 0.0
    e, c, _ = cells(u * 6, v * 7, 6, seed=8)
    return 0.003 * c - 0.002 * e


add('brow', limb([(0.050, -0.215, 1.716), (0.062, -0.174, 1.749), (0.080, -0.140, 1.775), (0.096, -0.098, 1.780), (0.100, -0.045, 1.762)],
                 [(0.006, 0.006), (0.019, 0.015), (0.025, 0.015), (0.024, 0.017), (0.010, 0.010)], (0, 0, 1), ridge_relief), 8, 6, (80, 100), ridge_paint, head_only, mirror=True, ao=0.3)
add('lid', tube([(0.066, -0.162, 1.746), (0.085, -0.157, 1.736), (0.103, -0.130, 1.738), (0.106, -0.094, 1.750)], [(0.003, 0.003), (0.0075, 0.007), (0.0075, 0.007), (0.003, 0.003)], (0, 0, 1)), 5, 4, (30, 50), ridge_paint, head_only, mirror=True, ao=0.3)

# ================================================================ the nemes: gold and dark teal, spread wide at the sides


def cloth_row(edge, front, side, back, mid):
    half = [edge, front, side, back]
    return half + [mid] + [(-x, y, z) for x, y, z in half[::-1]]


NEMES = patch([
    cloth_row((0, 0.020, 1.829), (0, 0.020, 1.829), (0, 0.020, 1.829), (0, 0.020, 1.829), (0, 0.020, 1.829)),
    cloth_row((0.0, -0.106, 1.808), (0.066, -0.056, 1.813), (0.092, 0.030, 1.813), (0.062, 0.100, 1.809), (0, 0.124, 1.807)),
    cloth_row((0.098, -0.090, 1.786), (0.126, -0.045, 1.785), (0.140, 0.030, 1.774), (0.092, 0.130, 1.766), (0, 0.158, 1.762)),
    cloth_row((0.120, -0.090, 1.738), (0.154, -0.053, 1.740), (0.176, 0.032, 1.735), (0.108, 0.150, 1.706), (0, 0.176, 1.698)),
    cloth_row((0.128, -0.094, 1.680), (0.192, -0.062, 1.690), (0.244, 0.036, 1.686), (0.112, 0.166, 1.636), (0, 0.186, 1.620)),
    cloth_row((0.126, -0.112, 1.628), (0.224, -0.082, 1.632), (0.320, 0.046, 1.632), (0.118, 0.178, 1.572), (0, 0.196, 1.535))])
# The stripes fan out from the nape, where the cloth is gathered, up over the crown and out along the wings.
fan = lambda P: np.arctan2(P[..., 0], P[..., 2] - 1.500) / (2 * PI) * 27 + 0.5


def nemes(u, v, fine):
    P = NEMES(u, v, fine)
    if fine:
        out = xyz(np.sin(turn((u + 0.5) % 1.0)), -np.cos(turn((u + 0.5) % 1.0)), 0.3)
        s = fan(P)
        P = P + out * ((0.0026 * np.cos(s * 2 * PI) + 0.0012 * np.cos(s * 6 * PI)) * sm(0.05, 0.2, v))[..., None]
    return P


def stripes(shape, s, P):
    """Gold thread bands on dark teal cloth, `s` counting them."""
    p = Paint(shape, TEAL)
    cloth(p, P, 0.10)
    y = np.abs(s % 1 - 0.5)
    g = Paint(shape, GOLD).mul(1 + 0.14 * np.sin(s * 2 * PI * 5) + 0.14 * noise(P, 90))
    g.put(sm(0.2, 1.0, fbm(P, 20)), GOLD_DARK, 0.45).put(sm(0.16, 0.0, y), GOLD_LIGHT, 0.35)
    p.put(y < 0.25, g.c).put(np.abs(y - 0.25) < 0.028, TEAL_DARK, 0.85)
    return p


def paint_nemes(u, v, P, N):
    p = stripes(u.shape, fan(P), P)
    p.put(v > 0.925, TEAL_DARK).put((v > 0.940) & (v < 0.985), GOLD).put((v > 0.940) & (v < 0.985) & (np.abs((u * 90) % 1 - 0.5) < 0.14), GOLD_DARK)
    p.put(np.minimum(u, 1 - u) < 0.012, TEAL_DARK)
    p.put(sm(0.5, 1.1, fbm(P + 5, 12)), 0x2c2a22, 0.30)
    return p.c


add('nemes', nemes, 22, [0, 0.10, 0.20, 0.30, 0.42, 0.56, 0.70, 0.85, 1.0], (420, 230), paint_nemes, falling(1.52, 1.66), closed=False, axis=lambda P: np.array([0, 0.02, 1.62]) + 0 * P, ao=0.7)


def paint_queue(u, v, P, N):
    p = stripes(u.shape, v * 7 + 0.4, P)
    gold(p, P, N, (v < 0.16) | (v > 0.90))
    return p.put((np.abs(v - 0.16) < 0.012) | (np.abs(v - 0.90) < 0.012), GOLD_DARK).c


add('queue', tube([(0, 0.176, 1.580), (0, 0.212, 1.545), (0, 0.208, 1.470), (0, 0.200, 1.410), (0, 0.196, 1.365)], [(0.030, 0.020), (0.034, 0.024), (0.027, 0.020), (0.025, 0.017), (0.036, 0.013)], (0, 1, 0.2)),
    6, 5, (70, 130), paint_queue, falling(1.50, 1.66), ao=0.8)
LAPPET = patch([
    [(0.108, -0.092, 1.688), (0.140, -0.082, 1.690), (0.180, -0.066, 1.694)],
    [(0.108, -0.142, 1.612), (0.144, -0.146, 1.618), (0.194, -0.118, 1.640)],
    [(0.096, -0.206, 1.505), (0.133, -0.212, 1.512), (0.176, -0.190, 1.525)],
    [(0.082, -0.226, 1.360), (0.117, -0.232, 1.360), (0.154, -0.220, 1.366)]])


def paint_lappet(u, v, P, N):
    p = stripes(u.shape, v * 9 + 0.35, P)
    p.put(np.minimum(u, 1 - u) < 0.07, TEAL_DARK)
    p.put(v > 0.90, TEAL_DARK)
    return p.put((v > 0.925) & (v < 0.98), GOLD).put(sm(0.5, 1.1, fbm(P + 5, 12)), 0x2c2a22, 0.30).c


add('lappet', LAPPET, 3, 6, (76, 170), paint_lappet, falling(1.50, 1.66), closed=False, mirror=True, axis=lambda P: P * np.array([1, 0, 1]))


def paint_browband(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    q = v * 33
    m = (np.abs(u - 0.25) < 0.13) | (np.abs(u - 0.75) < 0.13)
    p.put(m & (np.abs(q % 1 - 0.5) < 0.36), GOLD_DARK, 0.8)
    return p.put(m & (np.abs(q % 1 - 0.5) < 0.27), np.where((np.floor(q) % 2 == 0)[..., None], rgb(TURQ), rgb(CARNELIAN))).c


half = [(0.124, -0.098, 1.640), (0.127, -0.098, 1.695), (0.119, -0.098, 1.745), (0.096, -0.100, 1.786), (0.052, -0.106, 1.807)]
add('browband', tube(half + [(0, -0.110, 1.812)] + [(-x, y, z) for x, y, z in half[::-1]], [(0.012, 0.006)] * 11, (0, -1, 0.0)), 4, 14, (30, 260), paint_browband, falling(1.52, 1.66), ao=0.5)


def paint_disc(u, v, P, N):
    p = gold(Paint(u.shape, GOLD), P, N)
    return p.put(v > 0.62, GOLD_DARK).put(v > 0.68, CARNELIAN).put(gauss(np.hypot(P[..., 0] + 0.006, P[..., 2] - 1.819), 0.008) * (v > 0.68), CARN_LIGHT, 0.9).c


add('disc', slab((0, -0.114, 1.811), (0.023, 0.012, 0.021), 2.2), 10, SLAB_V, (44, 44), paint_disc, head_only, ao=0.2)

# ================================================================ the bead collar


def collar(u, v, fine):
    t = turn(u)
    side, front = np.abs(np.sin(t)), sm(0.0, 1.0, np.cos(t))
    rx, ry = 0.100 + v * 0.240, 0.088 + v * (0.128 + 0.012 * front)
    z = 1.628 - 0.036 * front - v * (0.150 + 0.030 * front) * (1 - side ** 1.4) - 0.034 * side * v ** 2.5 + 0.012 * np.sin(PI * v)
    if fine:
        b = v * 6
        z = z + 0.004 * np.sin(PI * (b % 1)) ** 0.5 + 0.0015 * np.cos(u * 2 * PI * 84)
    return ring(t, rx, ry, 0.010, z)


def paint_collar(u, v, P, N):
    b = v * 6
    k, y = np.floor(b).astype(int), b % 1
    p = Paint(u.shape, GOLD_DARK)
    beads = np.array([40, 60, 72, 60, 96, 54])[np.clip(k, 0, 5)]
    x = np.abs((u * beads) % 1 - 0.5) * 2
    tubes = (x < 0.80) & (np.abs(y - 0.5) < 0.40)
    drops = np.hypot(x * 0.9, (y - 0.62) * (1.6 + 2.2 * (y < 0.62))) < 0.85
    round_ = np.hypot(x, (y - 0.5) * 2.1) < 0.88
    glint = 0.75 + 0.6 * gauss(x - 0.15, 0.4) * gauss(y - 0.36, 0.25)
    rows = [(None, GOLD), (tubes, TURQ), (round_, CARNELIAN), (tubes, TURQ), (round_, GOLD), (drops, TURQ)]
    alt = np.floor(u * beads) % 2 == 0
    for i, (m, col) in enumerate(rows):
        on = k == i
        if m is None:
            gold(p, P, N, on & (np.abs(y - 0.5) < 0.42))
            continue
        c = Paint(u.shape, col)
        if i == 3:
            c.put(alt, TEAL)
        if i == 5:
            c.put(alt, GOLD).put(~alt & (y > 0.70), CARNELIAN)
        p.put(on & m, c.mul(glint * (1 + 0.10 * noise(P, 160))).c)
    p.put(sm(0.4, 1.1, fbm(P, 15)), 0x2a2015, 0.35)
    return p.c


def collar_weights(p):
    return bc.blend({'spine': 1}, {'upperArm_L' if p.x > 0 else 'upperArm_R': 1}, bc.smooth(0.16, 0.33, abs(p.x)) * 0.30)


add('collar', collar, 26, [0, 0.16, 0.4, 0.7, 1.0], (640, 130), paint_collar, collar_weights, axis=lambda P: np.array([0, 0, 1.2]) + 0 * P, ao=0.8)

# ================================================================ the short back cloth (Team colour), parted over the tail


def cape(u, v, fine):
    a = u * 2 - 1
    w = 0.160 + 0.065 * v
    part = gauss(a, 0.42)
    hem = 0.935 + 0.130 * part + 0.020 * np.sin(a * 9 + 1) + 0.03 * a
    z = 1.545 + v * (hem - 1.545)
    y = 0.150 + 0.012 * v + 0.075 * v ** 2 - 0.050 * a * a * (1 - 0.3 * v) + (0.004 + 0.012 * v) * np.cos(a * 3 * PI)
    if fine:
        y = y + 0.004 * np.cos(a * 25 + 2 * np.sin(v * 3)) * sm(0, 0.4, v) + 0.003 * noise2(a * 9, v * 8, 4)
    return xyz(a * w, y, z)


def paint_cape(u, v, P, N):
    a = u * 2 - 1
    p = Paint(u.shape, 0xe8e8e8)
    cloth(p, P, 0.06)
    f = np.cos(a * 3 * PI)
    p.put(sm(0.2, -1, f) * sm(0, 0.4, v), TEAM_DARK, 0.42).put(sm(0.2, 1, f) * sm(0, 0.4, v), 0xffffff, 0.45)
    e = np.minimum((1 - np.abs(a)) * 0.20, (1 - v) * 0.55)
    p.put(e < 0.052, TEAM_DARK, 0.9)
    along = np.where((1 - np.abs(a)) * 0.20 < (1 - v) * 0.55, v * 11, u * 9)
    p.put((e > 0.010) & (e < 0.046) & lotus(along, 1 - (e - 0.010) / 0.036), TEAM_LIGHT, 0.95)
    # A great sun with rays between the shoulders.
    q, r = P[..., 0], P[..., 2] - 1.215
    d, ang = np.hypot(q, r) / 0.052, np.arctan2(q, r)
    p.put(np.abs(d - 0.82) < 0.16, TEAM_DARK, 0.9).put(d < 0.52, TEAM_DARK, 0.75)
    p.put((d > 1.15) & (d < 1.75) & (np.abs((ang / (2 * PI) * 12) % 1 - 0.5) < 0.17), TEAM_DARK, 0.8)
    return p.put(sm(0.4, 1.1, fbm(P + 9, 10)), 0x8d8371, 0.30).c


def cape_weights(p):
    return bc.blend(bc.trunk_weights(p, waist=(0.95, 1.20)), kilt_weights(p), bc.smooth(1.06, 0.95, p.z) * 0.6)


add('cape', cape, 12, [0, 0.2, 0.45, 0.70, 0.88, 1.0], (230, 250), paint_cape, cape_weights, closed=False, team=True, axis=lambda P: P * np.array([1, 0, 1]))

# ================================================================ the tail
TAIL = [(0, 0.060, 1.010), (0.005, 0.250, 0.935), (0.035, 0.430, 0.780), (0.150, 0.565, 0.662), (0.345, 0.600, 0.610), (0.555, 0.520, 0.650), (0.690, 0.390, 0.745)]
TAIL_R = [(0.120, 0.095), (0.122, 0.106), (0.102, 0.098), (0.080, 0.082), (0.056, 0.060), (0.031, 0.036), (0.001, 0.001)]
TREF = (0.0, 0.75, 1.0)
tail_cells = lambda u, v: cells(u * 14, v * 34, 14, jitter=0.4, seed=12)
under_tail = lambda u: sm(0.34, 0.42, np.abs(((u - 0.25 + 0.5) % 1) - 0.5))


def tail_relief(u, v, fine):
    if not fine:
        return 0.0
    e, c, _ = tail_cells(u, v)
    e2, c2, _ = plates(u * 14, v * 34)
    k = under_tail(u)
    return (1 - k) * (0.005 * c - 0.003 * e) + k * (0.004 * c2 - 0.003 * e2)


def paint_tail(u, v, P, N):
    top = sm(0.24, 0.06, np.abs(((u - 0.25 + 0.5) % 1) - 0.5))
    p = hide(P, tail_cells(u, v), top * 0.9)
    p.put(under_tail(u), cream(P, plates(u * 14, v * 34)).c, 0.9)
    p.put(sm(0.0, 0.9, np.sin(v * 38 + 0.6 * noise(P, 9))) * (1 - under_tail(u)), HIDE_DARK, 0.28)  # broad dark saddles
    return p.c


tail = limb(TAIL, TAIL_R, TREF, tail_relief)
tail_weights = bc.rigid('hips')
add('tail', tail, 10, [0, 0.12, 0.22, 0.32, 0.42, 0.52, 0.62, 0.72, 0.82, 0.92, 1.0], (240, 420), paint_tail, tail_weights)
N_PLATES = 11
P0, P1 = 0.205, 0.955
PLATE_V = sorted({0.0, 1.0} | {(i + k) / N_PLATES for i in range(N_PLATES) for k in (0.0, 0.72)})


def crest(side):
    """One of the two rows of plates down the tail, drawing together toward its tip."""
    tc, tr = np.linspace(0, 1, len(TAIL)), PchipInterpolator(np.linspace(0, 1, len(TAIL)), np.array(TAIL_R))
    c = CubicSpline(tc, np.array(TAIL))
    ref = np.array(TREF)

    def fn(u, v, fine):
        w = P0 + v * (P1 - P0)
        a = c(w, 1)
        a = a / np.linalg.norm(a, axis=-1, keepdims=True)
        up = ref - a * (a @ ref)[..., None]
        up = up / np.linalg.norm(up, axis=-1, keepdims=True)
        s = np.cross(up, a)
        r = tr(w)
        q = v * N_PLATES
        f = np.clip(q - np.floor(q - 1e-9), 0, 1)
        saw = np.where(f < 0.72, f / 0.72, (1 - f) / 0.28)
        tall = np.interp(v, [0, 0.15, 0.5, 1], [0.044, 0.072, 0.064, 0.022]) * saw
        spread = side * (0.50 - 0.16 * v)
        peak = 1 - np.abs(u * 2 - 1)
        ang = spread + (u - 0.5) * np.interp(v, [0, 1], [0.42, 0.62])
        h = r[..., 1] - 0.007 + tall * peak
        return c(w) + s * ((r[..., 0] - 0.007 + tall * peak) * np.sin(ang))[..., None] + up * (h * np.cos(ang))[..., None] + a * (0.35 * tall * peak)[..., None]

    return fn


def paint_crest(u, v, P, N):
    q = v * N_PLATES
    f = q - np.floor(q)
    peak = 1 - np.abs(u * 2 - 1)
    p = Paint(u.shape, 0x4c5a2d)
    p.put(sm(0.3, 1.0, peak) * sm(0.1, 0.7, f), 0xb0a768, 0.75).put(sm(0.35, 0.0, peak), HIDE_DARK, 0.7)
    p.put(sm(0.14, 0.0, np.minimum(f, 1 - f)), 0x1d2416, 0.7)
    return p.mul(1 + 0.16 * np.sin(f * 30) * (1 - peak) + 0.10 * noise(P, 90)).c


for s, n in ((1, 'l'), (-1, 'r')):
    add(f'crest_{n}', crest(s), 2, PLATE_V, (40, 380), paint_crest, tail_weights, closed=False, ao=0.6, axis=lambda P, w=None: np.broadcast_to(CubicSpline(np.linspace(0, 1, len(TAIL)), np.array(TAIL))(P0 + np.linspace(0, 1, P.shape[0])[:, None] * (P1 - P0)), P.shape))


def tail_band(v0, v1, bulge):
    """A gold ring round the tail between v0 and v1 of its length."""
    f = limb(TAIL, TAIL_R, TREF, lambda u, v, fine: bulge * np.sin(PI * np.clip((v - v0) / (v1 - v0), 0, 1)) ** 0.5 - 0.004)
    return lambda u, v, fine: f(u, v0 + v * (v1 - v0), False)


add('tailband', tail_band(0.150, 0.195, 0.020), 12, 3, (190, 36), paint_band(14), tail_weights)
add('tailring', tail_band(0.700, 0.735, 0.013), 9, 3, (90, 26), paint_band(8, (CARNELIAN, TURQ)), tail_weights)

result = M.finish()
